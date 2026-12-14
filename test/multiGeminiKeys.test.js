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
    licenses: JSON.parse(JSON.stringify(db.data.licenses || [])),
    settings: JSON.parse(JSON.stringify(db.data.settings || {})),
    tenantSettings: JSON.parse(JSON.stringify(db.data.tenantSettings || {})),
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
    db.data.licenses = prevState.licenses;
    db.data.settings = prevState.settings;
    db.data.tenantSettings = prevState.tenantSettings;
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

test('Multi-Gemini #5: Per-model 429 & TTS quota isolation prevent false 15-minute cooldowns and history reads 4 messages', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const srv = require(path.join(SERVER_DIR, 'server.js'));
  const {
    app,
    getGeminiReply,
    synthesizeVoiceAudio,
    keyCooldowns,
    keyModelCooldowns,
    ttsKeyCooldowns,
    keyPreferredModel,
    clearAllKeyCooldownsForKey
  } = srv;

  const origFetch = global.fetch;
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevState = {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    licenses: JSON.parse(JSON.stringify(db.data.licenses || [])),
    settings: JSON.parse(JSON.stringify(db.data.settings || {})),
    tenantSettings: JSON.parse(JSON.stringify(db.data.tenantSettings || {})),
    staff: JSON.parse(JSON.stringify(db.data.staff || [])),
    staffSessions: JSON.parse(JSON.stringify(db.data.staffSessions || {}))
  };

  const k1 = 'AIzaSyCooldownIsoTestKey_111111111';
  const k2 = 'AIzaSyCooldownIsoTestKey_222222222';
  let httpSrv = null;

  try {
    clearAllKeyCooldownsForKey(k1);
    clearAllKeyCooldownsForKey(k2);
    keyPreferredModel.delete(k1);
    keyPreferredModel.delete(k2);

    db.saveBusiness({
      id: 'mg_iso_biz',
      name: 'Cooldown Fix Store',
      dataset: 'Mug Rs. 1,200',
      subscriptionPlan: 'enterprise',
      subscriptionStatus: 'active'
    });
    if (!Array.isArray(db.data.licenses)) db.data.licenses = [];
    db.data.licenses.push({
      id: 'lic_mg_iso',
      key: 'KEY-MG-ISO-TEST',
      businessId: 'mg_iso_biz',
      plan: 'enterprise',
      planTier: 'enterprise',
      status: 'Active',
      isActive: true,
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString()
    });
    db.updateTenantSettings('mg_iso_biz', {
      geminiApiKeys: [k1, k2],
      ttsProvider: 'gemini_first',
      ttsCacheEnabled: false
    });
    db.addStaff({ id: 'stf_iso', name: 'Iso Staff', username: 'iso_staff', password: 'iso_pw_123', role: 'admin', businessId: 'mg_iso_biz' });

    // Mock Gemini: TTS 2.5 preview returns 429 rate-limit; gemini-2.5-flash & 2.5-flash-lite return 429 quota,
    // while gemini-flash-lite-latest succeeds cleanly on the SAME key k1!
    const calls = [];
    global.fetch = async (url, opts) => {
      const urlStr = String(url);
      if (urlStr.startsWith('http://127.0.0.1:')) {
        return origFetch(url, opts);
      }
      calls.push(urlStr);
      if (urlStr.includes('-tts:generateContent')) {
        return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'TTS quota exceeded' } }), { status: 429 });
      }
      if (urlStr.includes('/models/gemini-2.5-flash:') || urlStr.includes('/models/gemini-2.5-flash-lite:')) {
        return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Model quota limit reached' } }), { status: 429 });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Mug eka Rs. 1,200 wenawa!' }] }, finishReason: 'STOP' }]
      }), { status: 200 });
    };

    // 1. TTS 429 must go into ttsKeyCooldowns ONLY, never poisoning keyCooldowns!
    const ttsOut = await synthesizeVoiceAudio('Hello test', 'Leda', [k1, k2], { ttsProvider: 'gemini_first', ttsCacheEnabled: false }, 'en');
    assert.equal(ttsOut.audioBase64, null);
    assert.equal(keyCooldowns.has(k1), false, 'TTS 429 must NOT mark key in global keyCooldowns');
    assert.equal(keyCooldowns.has(k2), false, 'TTS 429 must NOT mark key in global keyCooldowns');
    assert.ok(ttsKeyCooldowns.has(`${k1}::gemini-2.5-flash-preview-tts`));

    // 2. Text reply succeeds on k1 via gemini-flash-lite-latest without poisoning k1 into 15-min cooldown
    const sess = {
      businessId: 'mg_iso_biz',
      storeName: 'Cooldown Fix Store',
      customerName: 'Kasun',
      customerPhone: '94771234567',
      apiKeys: [k1, k2],
      history: []
    };
    const reply1 = await getGeminiReply('Mug price kiyada?', sess);
    assert.match(reply1, /1,200/);
    assert.equal(keyCooldowns.has(k1), false, 'Partial model 429 must NOT mark k1 globally cooled down');
    assert.equal(keyCooldowns.has(k2), false, 'Partial model 429 must NOT mark k2 globally cooled down');
    const usedKey = keyPreferredModel.has(k1) ? k1 : k2;
    assert.ok(keyModelCooldowns.has(`${usedKey}::gemini-2.5-flash`));
    assert.equal(keyPreferredModel.get(usedKey), 'gemini-flash-lite-latest', 'Working model must be remembered for instant next-turn routing');

    // 3. Verify GET /api/gemini/keys reports both keys as READY (not Cooldown 839s!)
    httpSrv = app.listen(0);
    await new Promise(resolve => httpSrv.once('listening', resolve));
    const base = `http://127.0.0.1:${httpSrv.address().port}`;
    const tok = (await (await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'iso_staff', password: 'iso_pw_123' })
    })).json()).token;

    const poolStatus = await (await fetch(`${base}/api/gemini/keys`, { headers: { 'x-staff-token': tok } })).json();
    assert.equal(poolStatus.totalKeys, 2);
    assert.equal(poolStatus.readyKeys, 2);
    assert.equal(poolStatus.cooldownKeys, 0);

    // 4. Verify 4-message history cap in both whatsapp.js and server.js
    const waSrc = fs.readFileSync(path.join(SERVER_DIR, 'whatsapp.js'), 'utf8');
    const srvSrc = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    assert.ok(waSrc.includes('.slice(0, -1).slice(-4).map'), 'whatsapp.js must read 4 prior messages');
    assert.ok(srvSrc.includes('for (const item of sess.history.slice(-4))'), 'server.js getGeminiReply must slice last 4 messages');
  } finally {
    global.fetch = origFetch;
    if (httpSrv) {
      if (typeof httpSrv.closeAllConnections === 'function') httpSrv.closeAllConnections();
      await new Promise(resolve => httpSrv.close(resolve));
    }
    clearAllKeyCooldownsForKey(k1);
    clearAllKeyCooldownsForKey(k2);
    keyPreferredModel.delete(k1);
    keyPreferredModel.delete(k2);
    db.data.businesses = prevState.businesses;
    db.data.licenses = prevState.licenses;
    db.data.settings = prevState.settings;
    db.data.staff = prevState.staff;
    db.data.staffSessions = prevState.staffSessions;
    db.save = origSave;
  }
});
