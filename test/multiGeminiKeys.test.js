const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = 'TestSecurityPin99!';
}

function extractHtmlInlineScripts(html) {
  const scripts = [];
  const regex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    scripts.push(match[1]);
  }
  return scripts.join('\n;\n');
}

test('Multi-Gemini #1: parseGeminiKeysList, encryption at rest, mask preservation & decryption', () => {
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));

  const parsed = sec.parseGeminiKeysList(
    'AIzaSyKeyAlpha11111, AIzaSyKeyBeta222222\nAIzaSyKeyGamma33333\nAIzaSyKeyAlpha11111   AIzaSyKeyDelta44444'
  );
  assert.deepEqual(parsed, [
    'AIzaSyKeyAlpha11111',
    'AIzaSyKeyBeta222222',
    'AIzaSyKeyGamma33333',
    'AIzaSyKeyDelta44444'
  ]);

  const over30 = Array.from({ length: 30 }, (_, i) => `AIzaSyLimitKeyTest${String(i).padStart(3, '0')}`);
  assert.equal(sec.parseGeminiKeysList(over30, 25).length, 25);

  const encrypted = sec.sanitizeSettingsUpdate({ geminiApiKeys: parsed }, {});
  assert.equal(encrypted.geminiApiKeys.length, 4);
  for (const item of encrypted.geminiApiKeys) {
    assert.ok(String(item).startsWith('enc:v1:'), 'Every key in geminiApiKeys must be AES-256-GCM encrypted');
  }
  assert.ok(String(encrypted.geminiApiKey).startsWith('enc:v1:'));

  const decrypted = sec.decryptSettingsObject(encrypted);
  assert.deepEqual(decrypted.geminiApiKeys, parsed);
  assert.equal(decrypted.geminiApiKey, parsed[0]);

  const masked = sec.maskSettingsForClient(encrypted);
  assert.equal(masked.geminiApiKeyCount, 4);
  assert.equal(masked._hasSecrets.geminiApiKeys, true);
  assert.equal(masked.geminiApiKeys.length, 4);
  for (const m of masked.geminiApiKeys) {
    assert.ok(m.startsWith('••••'), 'Masked pool entry must not expose raw key');
  }

  // Re-POSTing masked placeholders + 1 new key must preserve original 4 keys and encrypt the 5th
  const rePost = sec.sanitizeSettingsUpdate({
    geminiApiKeys: [...masked.geminiApiKeys, 'AIzaSyKeyEpsilon555']
  }, encrypted);
  const reDecrypted = sec.decryptSettingsObject(rePost);
  assert.deepEqual(reDecrypted.geminiApiKeys, [...parsed, 'AIzaSyKeyEpsilon555']);
});

test('Multi-Gemini #2: True Round-Robin rotation & automatic 429 cooldown failover across pool', () => {
  const { getOrderedKeys, markKeyCooldown, keyCooldowns } = require(path.join(SERVER_DIR, 'server.js'));
  const k1 = 'AIzaSyMultiRotateAlpha1111';
  const k2 = 'AIzaSyMultiRotateBeta22222';
  const k3 = 'AIzaSyMultiRotateGamma3333';

  try {
    const r1 = getOrderedKeys([k1, k2, k3]).filter(k => [k1, k2, k3].includes(k));
    const r2 = getOrderedKeys([k1, k2, k3]).filter(k => [k1, k2, k3].includes(k));
    const r3 = getOrderedKeys([k1, k2, k3]).filter(k => [k1, k2, k3].includes(k));

    assert.equal(r1.length, 3);
    assert.notEqual(r1[0], r2[0], 'Consecutive requests must rotate to the next ready key');
    assert.notEqual(r2[0], r3[0], 'Consecutive requests must rotate across all 3 ready keys');
    assert.deepEqual(new Set([r1[0], r2[0], r3[0]]), new Set([k1, k2, k3]));

    // Mark k1 on cooldown -> k1 must drop to the end behind k2 & k3 (and env keys)
    markKeyCooldown(k1, 60 * 1000);
    const afterCooldown1 = getOrderedKeys([k1, k2, k3]);
    const afterCooldown2 = getOrderedKeys([k1, k2, k3]);
    assert.ok([k2, k3].includes(afterCooldown1[0]), 'Cooldown key k1 must not be tried first');
    assert.ok([k2, k3].includes(afterCooldown2[0]), 'Second call must also prefer ready keys');
    assert.equal(afterCooldown1[afterCooldown1.length - 1], k1, 'Cooldown key must stay at tail as last-resort backup');
  } finally {
    keyCooldowns.delete(k1);
    keyCooldowns.delete(k2);
    keyCooldowns.delete(k3);
  }
});

test('Multi-Gemini #3: HTTP Pool APIs (bulk add, duplicate skip, remove, RBAC, tenant isolation & no key leak)', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app, keyCooldowns } = require(path.join(SERVER_DIR, 'server.js'));

  const prevState = {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    settings: JSON.parse(JSON.stringify(db.data.settings || {})),
    staff: JSON.parse(JSON.stringify(db.data.staff || [])),
    staffSessions: JSON.parse(JSON.stringify(db.data.staffSessions || {}))
  };

  let srv;
  const kA1 = 'AIzaSyStoreAKeyOne11111111';
  const kA2 = 'AIzaSyStoreAKeyTwo22222222';
  const kA3 = 'AIzaSyStoreAKeyThree333333';
  const kB1 = 'AIzaSyStoreBKeyOne44444444';

  try {
    db.createBusiness({ id: 'mg_biz_a', name: 'Multi Key Store A', subscriptionPlan: 'enterprise' });
    db.createBusiness({ id: 'mg_biz_b', name: 'Multi Key Store B', subscriptionPlan: 'enterprise' });
    db.addStaff({ id: 'stf_mg_a', name: 'Manager A', username: 'mg_adm_a', password: 'mg_pw_a', role: 'admin', businessId: 'mg_biz_a' });
    db.addStaff({ id: 'stf_mg_sup_a', name: 'Support A', username: 'mg_sup_a', password: 'mg_pw_sup', role: 'support', businessId: 'mg_biz_a' });
    db.addStaff({ id: 'stf_mg_b', name: 'Manager B', username: 'mg_adm_b', password: 'mg_pw_b', role: 'admin', businessId: 'mg_biz_b' });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Unauthenticated blocked
    const unauthRes = await fetch(`${base}/api/gemini/keys`);
    assert.equal(unauthRes.status, 401);

    // Login staff sessions
    const loginA = await fetch(`${base}/api/staff/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mg_adm_a', password: 'mg_pw_a' })
    }).then(r => r.json());
    const loginSupA = await fetch(`${base}/api/staff/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mg_sup_a', password: 'mg_pw_sup' })
    }).then(r => r.json());
    const loginB = await fetch(`${base}/api/staff/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mg_adm_b', password: 'mg_pw_b' })
    }).then(r => r.json());

    const tokA = loginA.token;
    const tokSupA = loginSupA.token;
    const tokB = loginB.token;

    // Support role cannot add/delete keys -> 403
    const supAddRes = await fetch(`${base}/api/gemini/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokSupA },
      body: JSON.stringify({ rawKeys: kA1, verify: false })
    });
    assert.equal(supAddRes.status, 403);

    // Bulk add 2 keys + 1 duplicate + 1 short invalid key (verify: false for deterministic unit testing)
    const addRes = await fetch(`${base}/api/gemini/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokA },
      body: JSON.stringify({ rawKeys: `${kA1}\n${kA2}, ${kA1}\nshort`, verify: false })
    });
    assert.equal(addRes.status, 200);
    const addBody = await addRes.text();
    assert.equal(addBody.includes(kA1), false, 'Response must NOT leak raw kA1');
    assert.equal(addBody.includes(kA2), false, 'Response must NOT leak raw kA2');
    const addJson = JSON.parse(addBody);
    assert.equal(addJson.addedCount, 2);
    assert.equal(addJson.duplicateCount, 1);
    assert.equal(addJson.failedCount, 1);
    assert.equal(addJson.totalKeys, 2);
    assert.equal(addJson.keys[0].isPrimary, true);
    assert.equal(addJson.keys[0].last4, '1111');
    assert.equal(addJson.keys[1].last4, '2222');

    // Add 3rd key individually without overwriting existing 2
    const add3Res = await fetch(`${base}/api/gemini/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokA },
      body: JSON.stringify({ apiKey: kA3, verify: false })
    }).then(r => r.json());
    assert.equal(add3Res.totalKeys, 3);
    assert.equal(add3Res.addedCount, 1);

    // Verify encrypted at rest in DB
    const rawSettingsA = db.getRawTenantSettings('mg_biz_a');
    assert.equal(rawSettingsA.geminiApiKeys.length, 3);
    for (const enc of rawSettingsA.geminiApiKeys) {
      assert.ok(String(enc).startsWith('enc:v1:'));
    }
    assert.deepEqual(db.getTenantSettings('mg_biz_a').geminiApiKeys, [kA1, kA2, kA3]);

    // Store B isolation: Store B has 0 keys and cannot delete Store A's key
    const listB = await fetch(`${base}/api/gemini/keys`, { headers: { 'x-staff-token': tokB } }).then(r => r.json());
    assert.equal(listB.totalKeys, 0);

    const key1Id = addJson.keys[0].id;
    const crossDelRes = await fetch(`${base}/api/gemini/keys/${key1Id}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': tokB }
    });
    assert.equal(crossDelRes.status, 404);

    // Store B adds its own key independently
    const addB = await fetch(`${base}/api/gemini/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokB },
      body: JSON.stringify({ apiKey: kB1, verify: false })
    }).then(r => r.json());
    assert.equal(addB.totalKeys, 1);

    // Store A deletes key #1 -> key #2 promotes to Primary #1
    const delRes = await fetch(`${base}/api/gemini/keys/${key1Id}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': tokA }
    }).then(r => r.json());
    assert.equal(delRes.ok, true);
    assert.equal(delRes.totalKeys, 2);
    assert.equal(delRes.keys[0].isPrimary, true);
    assert.equal(delRes.keys[0].last4, '2222');
    assert.deepEqual(db.getTenantSettings('mg_biz_a').geminiApiKeys, [kA2, kA3]);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    for (const k of [kA1, kA2, kA3, kB1]) keyCooldowns.delete(k);
    db.data.businesses = prevState.businesses;
    db.data.settings = prevState.settings;
    db.data.staff = prevState.staff;
    db.data.staffSessions = prevState.staffSessions;
    db.save();
  }
});

test('Multi-Gemini #4: Portal & Admin UI include Multi-Key Pool controls and compile cleanly', () => {
  for (const page of ['portal.html', 'admin.html']) {
    const html = fs.readFileSync(path.join(SERVER_DIR, 'public', page), 'utf8');
    const js = extractHtmlInlineScripts(html);
    assert.doesNotThrow(() => new vm.Script(js), `${page} inline scripts must compile cleanly`);

    for (const token of [
      'gemini-keys-list',
      'setting-gemini-bulk-keys',
      'setting-gemini-bulk-verify',
      'loadGeminiKeysPool',
      'renderGeminiKeysPool',
      'addBulkGeminiKeys',
      'testSavedGeminiKey',
      'removeSavedGeminiKey'
    ]) {
      assert.ok(html.includes(token), `${page} missing expected Multi-Gemini token: ${token}`);
    }
  }
});
