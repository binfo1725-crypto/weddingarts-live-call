const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');

function extractHtmlInlineScripts(html) {
  const scripts = [];
  const regex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    scripts.push(match[1]);
  }
  return scripts.join('\n;\n');
}

function snapshotDbState(db) {
  return {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    licenses: JSON.parse(JSON.stringify(db.data.licenses || [])),
    staff: JSON.parse(JSON.stringify(db.data.staff || [])),
    staffSessions: JSON.parse(JSON.stringify(db.data.staffSessions || {})),
    auditLogs: JSON.parse(JSON.stringify(db.data.auditLogs || [])),
    settings: JSON.parse(JSON.stringify(db.data.settings || {}))
  };
}

function restoreDbState(db, prevState) {
  db.data.businesses = prevState.businesses;
  db.data.licenses = prevState.licenses;
  db.data.staff = prevState.staff;
  db.data.staffSessions = prevState.staffSessions;
  db.data.auditLogs = prevState.auditLogs;
  db.data.settings = prevState.settings;
}

test('Portal Auth #1: DB helpers validate reserved/invalid credentials, hash password with scrypt, and prevent cross-tenant collisions', () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevState = snapshotDbState(db);

  try {
    db.data.businesses.push(
      { id: 'biz_p_test_1', name: 'Store One', type: 'SHOP', phone: '94770001111' },
      { id: 'biz_p_test_2', name: 'Store Two', type: 'SHOP', phone: '94770002222' }
    );

    // Initially no owner account
    assert.equal(db.getPortalOwnerAccount('biz_p_test_1'), null);

    // Reserved usernames rejected with 400
    for (const reserved of ['admin', 'support', 'dispatch', 'superadmin', 'root']) {
      assert.throws(
        () => db.setPortalOwnerAccount({
          businessId: 'biz_p_test_1',
          licenseKey: 'LIC-TEST-1111',
          username: reserved,
          password: 'Password123!'
        }),
        err => err.statusCode === 400
      );
    }

    // Invalid username format & short password rejected with 400
    assert.throws(
      () => db.setPortalOwnerAccount({ businessId: 'biz_p_test_1', username: 'ab', password: 'Password123!' }),
      err => err.statusCode === 400
    );
    assert.throws(
      () => db.setPortalOwnerAccount({ businessId: 'biz_p_test_1', username: 'bad user', password: 'Password123!' }),
      err => err.statusCode === 400
    );
    assert.throws(
      () => db.setPortalOwnerAccount({ businessId: 'biz_p_test_1', username: 'storeone', password: '12345' }),
      err => err.statusCode === 400
    );

    // Valid creation hashes password with scrypt$ and sets isPortalOwner
    const created = db.setPortalOwnerAccount({
      businessId: 'biz_p_test_1',
      licenseKey: 'LIC-TEST-1111',
      username: 'StoreOne_Owner',
      password: 'StrongPassword99!'
    });
    assert.equal(created.username, 'storeone_owner');
    assert.equal(created.isPortalOwner, true);
    assert.equal(created.role, 'admin');
    assert.equal(created.businessId, 'biz_p_test_1');

    const rawRecord = db.data.staff.find(s => s.id === created.id);
    assert.ok(rawRecord);
    assert.ok(rawRecord.password.startsWith('scrypt$'), 'Password must be hashed with scrypt$');

    const fetched = db.getPortalOwnerAccount('biz_p_test_1');
    assert.equal(fetched.username, 'storeone_owner');
    assert.equal(fetched.password, undefined, 'getPortalOwnerAccount must not leak password hash');

    // Same username on ANOTHER business throws 409 conflict
    assert.throws(
      () => db.setPortalOwnerAccount({
        businessId: 'biz_p_test_2',
        licenseKey: 'LIC-TEST-2222',
        username: 'storeone_owner',
        password: 'AnotherPassword1!'
      }),
      err => err.statusCode === 409
    );

    // Session creation & revocation
    const tok = db.createStaffSession(created);
    assert.ok(tok.startsWith('stf_'));
    assert.ok(db.validateStaffSession(tok));
    assert.equal(db.revokeStaffSession(tok), true);
    assert.equal(db.validateStaffSession(tok), null);
    assert.equal(db.revokeStaffSession(tok), false);
  } finally {
    restoreDbState(db, prevState);
    db.save = origSave;
  }
});

test('Portal Auth #2: Dedicated /portal-login, /portal-signup & /login pages compile cleanly and wire Sign Up / Sign In flows', () => {
  const portalSignupHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal-signup.html'), 'utf8');
  assert.ok(portalSignupHtml.includes('id="portal-signup-form"'));
  assert.ok(portalSignupHtml.includes('/api/portal/setup-credentials'));
  assert.ok(portalSignupHtml.includes('/api/auth/license-login'));
  assert.ok(portalSignupHtml.includes('/portal-login'));
  const signupInlineJs = extractHtmlInlineScripts(portalSignupHtml);
  assert.ok(signupInlineJs.length > 200);
  new vm.Script(signupInlineJs, { filename: 'public/portal-signup.html' });

  const portalLoginHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal-login.html'), 'utf8');
  assert.ok(portalLoginHtml.includes('id="portal-userpass-form"'));
  assert.ok(portalLoginHtml.includes('id="portal-key-activated-choice"'));
  assert.ok(portalLoginHtml.includes('/portal-signup'));
  assert.ok(portalLoginHtml.includes('/api/portal/login'));
  assert.ok(portalLoginHtml.includes('/api/auth/license-login'));

  const loginInlineJs = extractHtmlInlineScripts(portalLoginHtml);
  assert.ok(loginInlineJs.length > 200);
  new vm.Script(loginInlineJs, { filename: 'public/portal-login.html' });

  const mainLoginHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'login.html'), 'utf8');
  assert.ok(mainLoginHtml.includes('id="login-post-activate-actions"'));
  assert.ok(mainLoginHtml.includes('/portal-signup'));
  assert.ok(mainLoginHtml.includes('/portal-login'));
  const mainLoginJs = extractHtmlInlineScripts(mainLoginHtml);
  assert.ok(mainLoginJs.length > 200);
  new vm.Script(mainLoginJs, { filename: 'public/login.html' });

  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  assert.ok(portalHtml.includes("window.location.replace('/portal-login')"));
  assert.ok(portalHtml.includes('/api/portal/logout'));
  assert.ok(portalHtml.includes('/api/portal/update-credentials'));
  assert.ok(portalHtml.includes('id="setting-portal-username"'));
  assert.ok(portalHtml.includes('id="setting-portal-password"'));

  const portalInlineJs = extractHtmlInlineScripts(portalHtml);
  new vm.Script(portalInlineJs, { filename: 'public/portal.html' });
});

test('Portal Auth #3: End-to-end license activation -> credential setup -> username login -> lockout -> revoke -> update -> logout', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevState = snapshotDbState(db);

  const { app } = require(path.join(SERVER_DIR, 'server.js'));
  let srv;

  try {
    const licKey = 'LIC-PORTAL-E2E-7788';
    const otherLicKey = 'LIC-OTHER-TENANT-9900';
    const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();

    db.data.licenses.push(
      {
        id: 'lic_e2e_1',
        key: licKey,
        clientName: 'Colombo Bakery',
        plan: 'Executive',
        isActive: true,
        expiresAt: futureExpiry
      },
      {
        id: 'lic_e2e_2',
        key: otherLicKey,
        clientName: 'Kandy Cafe',
        plan: 'Starter',
        isActive: true,
        expiresAt: futureExpiry
      }
    );

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;

    // 1. Dedicated route aliases serve portal-login.html and portal-signup.html
    for (const p of ['/portal-login', '/portal/login', '/portal-login.html']) {
      const pageRes = await fetch(`${base}${p}`);
      assert.equal(pageRes.status, 200, `Expected 200 on GET ${p}`);
      const html = await pageRes.text();
      assert.ok(html.includes('id="portal-userpass-form"'));
    }
    for (const p of ['/portal-signup', '/portal/signup', '/signup', '/portal-signup.html']) {
      const pageRes = await fetch(`${base}${p}`);
      assert.equal(pageRes.status, 200, `Expected 200 on GET ${p}`);
      const html = await pageRes.text();
      assert.ok(html.includes('id="portal-signup-form"'));
    }

    // 2. First-time license activation reveals needsCredentialsSetup: true
    const licRes1 = await fetch(`${base}/api/auth/license-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: licKey })
    });
    assert.equal(licRes1.status, 200);
    const licData1 = await licRes1.json();
    assert.equal(licData1.ok, true);
    assert.equal(licData1.hasPortalAccount, false);
    assert.equal(licData1.needsCredentialsSetup, true);
    assert.equal(licData1.portalUsername, null);
    assert.ok(licData1.business && licData1.business.id);
    const targetBizId = licData1.business.id;

    // 3. Setup username, password & custom ownerName with verified license key
    const setupRes = await fetch(`${base}/api/portal/setup-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: licKey,
        ownerName: 'Kasun Perera',
        username: 'colombo_owner',
        password: 'MySecretPassword!1'
      })
    });
    assert.equal(setupRes.status, 200);
    const setupData = await setupRes.json();
    assert.equal(setupData.ok, true);
    assert.ok(setupData.token.startsWith('stf_'));
    assert.equal(setupData.user.username, 'colombo_owner');
    assert.equal(setupData.user.name, 'Kasun Perera');
    assert.equal(setupData.user.isPortalOwner, true);
    const setupCookie = setupRes.headers.get('set-cookie') || '';
    assert.ok(setupCookie.includes('omnisix_staff_token='), 'Should set HttpOnly staff token cookie');

    // 4. Subsequent license-login now reports hasPortalAccount: true
    const licRes2 = await fetch(`${base}/api/auth/license-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: licKey })
    });
    assert.equal(licRes2.status, 200);
    const licData2 = await licRes2.json();
    assert.equal(licData2.hasPortalAccount, true);
    assert.equal(licData2.needsCredentialsSetup, false);
    assert.equal(licData2.portalUsername, 'colombo_owner');

    // 5. Token from setup accesses tenant-scoped /api/portal/store & /api/settings
    const ownerToken = setupData.token;
    const storeRes = await fetch(`${base}/api/portal/store`, {
      headers: { 'x-staff-token': ownerToken }
    });
    assert.equal(storeRes.status, 200);
    const storeData = await storeRes.json();
    assert.equal(storeData.business.id, targetBizId);
    assert.equal(storeData.hasPortalAccount, true);
    assert.equal(storeData.portalUsername, 'colombo_owner');
    assert.equal(storeData.staffUser.isPortalOwner, true);

    const settingsRes = await fetch(`${base}/api/settings`, {
      headers: { 'x-staff-token': ownerToken }
    });
    assert.equal(settingsRes.status, 200);

    // 6. Update credentials while logged in
    const updRes = await fetch(`${base}/api/portal/update-credentials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': ownerToken
      },
      body: JSON.stringify({ username: 'colombo_v2', password: 'UpdatedPassword!2' })
    });
    assert.equal(updRes.status, 200);
    const updData = await updRes.json();
    assert.equal(updData.ok, true);
    assert.equal(updData.user.username, 'colombo_v2');
    const updatedToken = updData.token;

    // Old credentials no longer authenticate; new credentials log in via POST /api/portal/login (#1)
    assert.equal(db.authenticateStaff('colombo_owner', 'MySecretPassword!1'), null);

    const newCredsTry = await fetch(`${base}/api/portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'colombo_v2', password: 'UpdatedPassword!2' })
    });
    assert.equal(newCredsTry.status, 200);
    const newCredsData = await newCredsTry.json();
    assert.equal(newCredsData.business.id, targetBizId);

    // 7. Logout revokes session token immediately
    const logoutRes = await fetch(`${base}/api/portal/logout`, {
      method: 'POST',
      headers: { 'x-staff-token': newCredsData.token }
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutStore = await fetch(`${base}/api/portal/store`, {
      headers: { 'x-staff-token': newCredsData.token }
    });
    assert.equal(afterLogoutStore.status, 401);

    await fetch(`${base}/api/portal/logout`, {
      method: 'POST',
      headers: { 'x-staff-token': updatedToken }
    });

    // 8. Revoked license blocks username/password login with 403 (POST /api/portal/login #2)
    const setupRes2 = await fetch(`${base}/api/portal/setup-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: otherLicKey,
        username: 'kandy_owner',
        password: 'KandyPassword!9'
      })
    });
    assert.equal(setupRes2.status, 200);
    const kandyLic = db.data.licenses.find(l => l.key === otherLicKey);
    kandyLic.isActive = false;

    const revokedLoginRes = await fetch(`${base}/api/portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kandy_owner', password: 'KandyPassword!9' })
    });
    assert.equal(revokedLoginRes.status, 403);

    // 9. Brute-force lockout after 5 failed passwords (calls #3-#7 -> 401 x5, call #8 -> 429 Account locked)
    for (let i = 1; i <= 5; i++) {
      const badRes = await fetch(`${base}/api/portal/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'colombo_v2', password: `wrong-${i}` })
      });
      assert.equal(badRes.status, 401, `Attempt ${i} expected 401`);
    }
    const lockedRes = await fetch(`${base}/api/portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'colombo_v2', password: 'UpdatedPassword!2' })
    });
    assert.equal(lockedRes.status, 429, '6th attempt after 5 failures must trigger lockout 429');
    const lockedData = await lockedRes.json();
    assert.ok(String(lockedData.error || '').toLowerCase().includes('locked'));
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    restoreDbState(db, prevState);
    db.save = origSave;
  }
});
