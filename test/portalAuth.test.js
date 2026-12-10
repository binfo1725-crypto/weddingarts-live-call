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

test('Portal Auth #4: Forgot License Key via Mobile Number + WhatsApp OTP verification, single-use, cooldown & lockout', async () => {
  const forgotHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'forgot-license.html'), 'utf8');
  assert.ok(forgotHtml.includes('id="forgot-phone-form"'));
  assert.ok(forgotHtml.includes('id="forgot-otp-form"'));
  assert.ok(forgotHtml.includes('id="forgot-result-panel"'));
  assert.ok(forgotHtml.includes('/api/auth/forgot-license/request'));
  assert.ok(forgotHtml.includes('/api/auth/forgot-license/verify'));
  new vm.Script(extractHtmlInlineScripts(forgotHtml), { filename: 'public/forgot-license.html' });

  for (const fname of ['portal-login.html', 'portal-signup.html', 'login.html']) {
    const content = fs.readFileSync(path.join(SERVER_DIR, 'public', fname), 'utf8');
    assert.ok(content.includes('/forgot-license'), `${fname} must link to /forgot-license`);
  }

  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waEngine = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const origSave = db.save.bind(db);
  const origSendText = waEngine.sendTextMessage;
  db.save = () => {};
  const prevState = snapshotDbState(db);
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  let srv;
  try {
    const activeKey = 'LIC-REC-ACTIVE-1122';
    const revokedKey = 'LIC-REC-REVOKED-3344';
    const secondPhoneKey = 'LIC-REC-SECOND-5566';
    const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();

    db.data.businesses.push(
      { id: 'biz_rec_1', name: 'Galle Hardware', phone: '94771234567', whatsappPhone: '94771234567' },
      { id: 'biz_rec_2', name: 'Matara Fashion', phone: '94715556666', whatsappPhone: '94715556666' }
    );
    db.data.licenses.push(
      {
        id: 'lic_rec_1',
        key: activeKey,
        clientName: 'Galle Hardware',
        clientPhone: '94771234567',
        plan: '1M_PRO',
        businessId: 'biz_rec_1',
        isActive: true,
        expiresAt: futureExpiry,
        createdAt: new Date().toISOString()
      },
      {
        id: 'lic_rec_2',
        key: revokedKey,
        clientName: 'Galle Hardware Old',
        clientPhone: '94771234567',
        plan: '1M_STARTER',
        businessId: 'biz_rec_1',
        isActive: false,
        expiresAt: futureExpiry,
        createdAt: new Date(Date.now() - 86400000).toISOString()
      },
      {
        id: 'lic_rec_3',
        key: secondPhoneKey,
        clientName: 'Matara Fashion',
        clientPhone: '94715556666',
        plan: '1M_ENTERPRISE',
        businessId: 'biz_rec_2',
        isActive: true,
        expiresAt: futureExpiry,
        createdAt: new Date().toISOString()
      }
    );

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Route aliases return 200
    for (const p of ['/forgot-license', '/forgot-key', '/portal-forgot-key', '/forgot-license.html']) {
      const r = await fetch(`${base}${p}`);
      assert.equal(r.status, 200, `Expected 200 on GET ${p}`);
      const txt = await r.text();
      assert.ok(txt.includes('id="forgot-phone-form"'));
    }

    const sentMessages = [];
    let sendShouldSucceed = false;
    waEngine.sendTextMessage = async (toPhone, text) => {
      sentMessages.push({ toPhone, text });
      if (!sendShouldSucceed) return { ok: false, error: 'WhatsApp offline' };
      return { ok: true };
    };

    // Unregistered phone -> 404 (no leak)
    const unregRes = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0779998888' })
    });
    assert.equal(unregRes.status, 404);

    // Invalid short phone -> 400
    const badPhoneRes = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '123' })
    });
    assert.equal(badPhoneRes.status, 400);

    // WhatsApp offline -> 503 with whatsappOffline: true and NO key/OTP leaked
    const offlineRes = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567' })
    });
    assert.equal(offlineRes.status, 503);
    const offlineBody = await offlineRes.text();
    const offlineJson = JSON.parse(offlineBody);
    assert.equal(offlineJson.whatsappOffline, true);
    assert.equal(offlineBody.includes(activeKey), false);

    // Enable WhatsApp stub -> OTP sent to 94771234567 using 0771234567 local input
    sendShouldSucceed = true;
    sentMessages.length = 0;
    const reqRes = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567' })
    });
    assert.equal(reqRes.status, 200);
    const reqBody = await reqRes.text();
    const reqJson = JSON.parse(reqBody);
    assert.equal(reqJson.ok, true);
    assert.equal(reqBody.includes(activeKey), false, 'Request endpoint must NEVER leak license key');
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].toPhone, '94771234567');
    const otpMatch = sentMessages[0].text.match(/\*(\d{6})\*/);
    assert.ok(otpMatch, 'OTP message must contain 6-digit code');
    const validOtp = otpMatch[1];

    // Immediate resend blocked by 60s cooldown -> 429
    const cooldownRes = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567' })
    });
    assert.equal(cooldownRes.status, 429);
    const cooldownJson = await cooldownRes.json();
    assert.ok(cooldownJson.retryAfterSeconds >= 1);

    // Wrong OTP -> 401
    const wrongOtp = validOtp === '000000' ? '111111' : '000000';
    const badOtpRes = await fetch(`${base}/api/auth/forgot-license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567', otp: wrongOtp })
    });
    assert.equal(badOtpRes.status, 401);

    // Valid OTP -> 200 with active key (never revoked key) + sends backup message
    sentMessages.length = 0;
    const verifyRes = await fetch(`${base}/api/auth/forgot-license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567', otp: validOtp })
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = await verifyRes.json();
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.licenses.length, 1, 'Revoked key must be excluded');
    assert.equal(verifyJson.licenses[0].key, activeKey);
    assert.equal(verifyJson.licenses[0].storeName, 'Galle Hardware');
    assert.ok(sentMessages.some(m => m.toPhone === '94771234567' && m.text.includes(activeKey)));

    // Single-use enforcement: replay same OTP -> 400
    const replayRes = await fetch(`${base}/api/auth/forgot-license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0771234567', otp: validOtp })
    });
    assert.equal(replayRes.status, 400);

    // 5 consecutive wrong OTP attempts invalidate OTP with 429
    sentMessages.length = 0;
    const reqRes2 = await fetch(`${base}/api/auth/forgot-license/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0715556666' })
    });
    assert.equal(reqRes2.status, 200);
    const otp2 = sentMessages[0].text.match(/\*(\d{6})\*/)[1];
    const wrongOtp2 = otp2 === '999999' ? '888888' : '999999';

    for (let i = 1; i <= 4; i++) {
      const r = await fetch(`${base}/api/auth/forgot-license/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '0715556666', otp: wrongOtp2 })
      });
      assert.equal(r.status, 401, `Expected 401 on wrong attempt ${i}`);
    }
    const fifthBadRes = await fetch(`${base}/api/auth/forgot-license/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0715556666', otp: wrongOtp2 })
    });
    assert.equal(fifthBadRes.status, 429, '5th wrong attempt must invalidate OTP with 429');
  } finally {
    waEngine.sendTextMessage = origSendText;
    if (srv) await new Promise(resolve => srv.close(resolve));
    restoreDbState(db, prevState);
    db.save = origSave;
  }
});

test('Portal Auth #5: WhatsApp multi-session failover, @lid -> @s.whatsapp.net fallback, and Username/Password Key Recovery', async () => {
  const forgotHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'forgot-license.html'), 'utf8');
  assert.ok(forgotHtml.includes('id="forgot-creds-form"'));
  assert.ok(forgotHtml.includes('/api/auth/forgot-license/by-credentials'));
  new vm.Script(extractHtmlInlineScripts(forgotHtml), { filename: 'public/forgot-license.html' });

  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waEngine = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const origSave = db.save.bind(db);
  const origSessions = waEngine.sessions;
  db.save = () => {};
  const prevState = snapshotDbState(db);
  const prevChats = JSON.parse(JSON.stringify(db.data.chats || []));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  let srv;
  try {
    // 1. Unit test multi-session failover & @lid -> direct @s.whatsapp.net fallback
    const SessClass = waEngine.WhatsAppAccountSession;
    assert.ok(SessClass, 'WhatsAppAccountSession must be exposed on waEngine');

    // Seed stale @lid chat record for 94781530242 so resolveJid picks @lid first
    if (!db.data.chats) db.data.chats = [];
    db.data.chats.push({
      id: '94781530242',
      customerPhone: '94781530242',
      remoteJid: '123456789012345@lid',
      messages: []
    });

    const attemptsLog = [];
    const sessDefault = new SessClass('default', 'Primary', '', waEngine, 'biz_primary');
    sessDefault.connected = true;
    sessDefault.sock = {
      sendMessage: async (jid, payload) => {
        attemptsLog.push({ acc: 'default', jid, text: payload.text });
        throw new Error('Default line down');
      }
    };

    const sessTenant = new SessClass('wa_store_2', 'Store Two Line', '', waEngine, 'biz_store_2');
    sessTenant.connected = true;
    sessTenant.sock = {
      sendMessage: async (jid, payload) => {
        attemptsLog.push({ acc: 'wa_store_2', jid, text: payload.text });
        if (jid.endsWith('@lid')) throw new Error('Cross-line LID rejected');
        return { key: { id: 'msg_ok' } };
      }
    };

    waEngine.sessions = new Map([
      ['default', sessDefault],
      ['wa_store_2', sessTenant]
    ]);

    const resFailover = await waEngine.sendTextMessage('94781530242', 'OTP Test 123456');
    assert.equal(resFailover.ok, true);
    assert.equal(resFailover.jid, '94781530242@s.whatsapp.net');
    assert.equal(attemptsLog[0].acc, 'default', 'Must try default session first');
    assert.ok(attemptsLog.some(a => a.acc === 'wa_store_2' && a.jid === '123456789012345@lid'));
    assert.ok(attemptsLog.some(a => a.acc === 'wa_store_2' && a.jid === '94781530242@s.whatsapp.net'));

    // Tenant-scoped send with explicit accountId MUST NOT cross into another line
    const strictTenantRes = await waEngine.sendTextMessage('94781530242', 'Scoped', 'wa_nonexistent');
    assert.equal(strictTenantRes.ok, false);

    // 2. HTTP test POST /api/auth/forgot-license/by-credentials
    const activeKey = 'LIC-CREDS-REC-2026';
    const revokedKey = 'LIC-CREDS-REV-2025';
    const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();

    db.data.businesses.push({ id: 'biz_creds_rec', name: 'Kandy Spices', phone: '94781530242', whatsappPhone: '94781530242' });
    db.data.licenses.push(
      {
        id: 'lic_cr_1',
        key: activeKey,
        clientName: 'Kandy Spices',
        clientPhone: '94781530242',
        plan: '1M_PRO',
        businessId: 'biz_creds_rec',
        isActive: true,
        expiresAt: futureExpiry
      },
      {
        id: 'lic_cr_2',
        key: revokedKey,
        clientName: 'Kandy Spices Old',
        clientPhone: '94781530242',
        plan: '1M_STARTER',
        businessId: 'biz_creds_rec',
        isActive: false,
        expiresAt: futureExpiry
      }
    );
    db.setPortalOwnerAccount({
      businessId: 'biz_creds_rec',
      licenseKey: activeKey,
      username: 'kandy_spices_owner',
      password: 'SpicePassword!77',
      ownerName: 'Kandy Spices'
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Wrong password -> 401
    const badCreds = await fetch(`${base}/api/auth/forgot-license/by-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kandy_spices_owner', password: 'WrongPassword!' })
    });
    assert.equal(badCreds.status, 401);

    // Valid username + password -> 200 with active key only (no revoked key)
    const okCreds = await fetch(`${base}/api/auth/forgot-license/by-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kandy_spices_owner', password: 'SpicePassword!77' })
    });
    assert.equal(okCreds.status, 200);
    const okData = await okCreds.json();
    assert.equal(okData.ok, true);
    assert.equal(okData.licenses.length, 1);
    assert.equal(okData.licenses[0].key, activeKey);
    assert.equal(okData.licenses[0].storeName, 'Kandy Spices');
    assert.equal(okData.licenses[0].portalUsername, 'kandy_spices_owner');

    // 3. Startup & graceful shutdown helpers
    assert.equal(typeof db.waitForMongoReady, 'function');
    const readyRes = await db.waitForMongoReady(500);
    assert.equal(typeof readyRes, 'boolean');

    assert.equal(typeof waEngine.shutdownGracefully, 'function');
    let cleanedSocket = false;
    let clearedAuthCalled = false;
    const mockShutdownSess = new SessClass('default', 'Primary', '', waEngine, 'biz_primary');
    mockShutdownSess.connected = true;
    mockShutdownSess.cleanupSocket = () => { cleanedSocket = true; };
    mockShutdownSess.clearAuth = () => { clearedAuthCalled = true; };
    waEngine.sessions = new Map([['default', mockShutdownSess]]);
    waEngine.shutdownGracefully();
    assert.equal(mockShutdownSess.isDestroyed, true);
    assert.equal(mockShutdownSess.connected, false);
    assert.equal(cleanedSocket, true);
    assert.equal(clearedAuthCalled, false, 'Graceful shutdown must NEVER clear stored auth credentials');
  } finally {
    waEngine.sessions = origSessions;
    db.data.chats = prevChats;
    if (srv) await new Promise(resolve => srv.close(resolve));
    restoreDbState(db, prevState);
    db.save = origSave;
  }
});

test('Portal Auth #6: Security Hardening (No default weak staff, /api/metrics auth, X-Forwarded-For bypass block, sanitize biz, session invalidation, audit masking)', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevState = snapshotDbState(db);
  const prevAdminSessions = JSON.parse(JSON.stringify(db.data.adminSessions || {}));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  let srv;
  try {
    // 1. No insecure default staff accounts seeded & legacy pruner works cleanly
    db.initDefaults();
    assert.equal(db.authenticateStaff('admin', 'password123'), null);
    assert.equal(db.authenticateStaff('support', 'support123'), null);
    assert.equal(db.authenticateStaff('dispatch', 'dispatch123'), null);

    // Inject legacy weak staff + active session, verify pruneInsecureDefaultStaff removes both
    const legacyEntry = {
      id: 'staff_admin',
      name: 'Legacy Admin',
      username: 'admin',
      password: 'password123',
      role: 'admin',
      businessId: 'all',
      active: true
    };
    db.data.staff.push(legacyEntry);
    const legacyTok = db.createStaffSession(legacyEntry);
    assert.ok(db.validateStaffSession(legacyTok));
    const prunedCount = db.pruneInsecureDefaultStaff();
    assert.ok(prunedCount >= 1);
    assert.equal(db.authenticateStaff('admin', 'password123'), null);
    assert.equal(db.validateStaffSession(legacyTok), null, 'Pruned default staff session must be invalidated');

    // Setup store with sensitive settings & active license for HTTP tests
    const secKey = 'OMNI-SEC-AUDIT-9988';
    const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();
    const secretGemini = 'AIzaSyFakeSecretGeminiKeyForAuditTest12345';
    const secretMetaTok = 'EAAGFakeSecretMetaToken98765';
    db.data.businesses.push({
      id: 'biz_sec_6',
      name: 'Secure Tea Shop',
      phone: '94772223333',
      isActive: false,
      settings: {
        geminiApiKey: secretGemini,
        metaCloudApi: { enabled: true, phoneNumberId: '123456', token: secretMetaTok }
      }
    });
    db.data.licenses.push({
      id: 'lic_sec_6',
      key: secKey,
      clientName: 'Secure Tea Shop',
      clientPhone: '94772223333',
      plan: '1M_PRO',
      businessId: 'biz_sec_6',
      isActive: true,
      expiresAt: futureExpiry
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Weak admin/password123 rejected at HTTP login too
    const weakHttpRes = await fetch(`${base}/api/portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.77' },
      body: JSON.stringify({ username: 'admin', password: 'password123' })
    });
    assert.equal(weakHttpRes.status, 401);

    // 2. /api/metrics requires Admin authentication
    const metricsUnauth = await fetch(`${base}/api/metrics`);
    assert.equal(metricsUnauth.status, 401);

    const adminLoginOk = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    assert.equal(adminLoginOk.status, 200);
    const adminData = await adminLoginOk.json();
    assert.ok(adminData.token);

    const metricsAuth = await fetch(`${base}/api/metrics`, {
      headers: { 'x-admin-token': adminData.token }
    });
    assert.equal(metricsAuth.status, 200);

    // 3. Spoofed leftmost X-Forwarded-For headers CANNOT bypass adminLoginLimiter (rightmost IP 203.0.113.50 hits 429)
    for (let i = 1; i <= 5; i++) {
      const r = await fetch(`${base}/api/admin/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i}, 203.0.113.50`
        },
        body: JSON.stringify({ password: 'WrongAdminPin!' })
      });
      assert.equal(r.status, 401, `Attempt ${i} expected 401`);
    }
    const spoofedBypassAttempt = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250, 203.0.113.50'
      },
      body: JSON.stringify({ password: 'WrongAdminPin!' })
    });
    assert.equal(spoofedBypassAttempt.status, 429, 'Spoofed leftmost X-Forwarded-For must NOT bypass rate limiter');

    // 4. POST /api/auth/license-login sanitizes business settings (no raw API secrets leaked)
    const licRes = await fetch(`${base}/api/auth/license-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.80' },
      body: JSON.stringify({ licenseKey: secKey })
    });
    assert.equal(licRes.status, 200);
    const licBody = await licRes.text();
    assert.equal(licBody.includes(secretGemini), false, 'license-login must NOT leak raw geminiApiKey');
    assert.equal(licBody.includes(secretMetaTok), false, 'license-login must NOT leak raw metaCloudApi.token');

    // 5 & 6. Credential setup masks audit license key & password change revokes all old sessions
    const setupRes = await fetch(`${base}/api/portal/setup-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.80' },
      body: JSON.stringify({
        licenseKey: secKey,
        username: 'tea_owner_1',
        password: 'InitialPassword!1'
      })
    });
    assert.equal(setupRes.status, 200);
    const setupJson = await setupRes.json();
    const oldToken = setupJson.token;

    const latestAudit = (db.data.auditLogs || []).find(a => a.type === 'PORTAL_CREDENTIALS_CONFIGURED');
    assert.ok(latestAudit);
    assert.ok(String(latestAudit.details?.licenseKey || '').includes('***'));
    assert.equal(String(latestAudit.details?.licenseKey || '').includes(secKey), false, 'Audit log must mask full license key');

    // Update credentials -> oldToken MUST return 401 immediately, newToken returns 200
    const updRes = await fetch(`${base}/api/portal/update-credentials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': oldToken
      },
      body: JSON.stringify({ username: 'tea_owner_1', password: 'NewStrongPassword!2' })
    });
    assert.equal(updRes.status, 200);
    const updJson = await updRes.json();
    const newToken = updJson.token;
    assert.notEqual(newToken, oldToken);

    const oldTokCheck = await fetch(`${base}/api/portal/store`, {
      headers: { 'x-staff-token': oldToken }
    });
    assert.equal(oldTokCheck.status, 401, 'Old session token MUST be revoked after credential update');

    const newTokCheck = await fetch(`${base}/api/portal/store`, {
      headers: { 'x-staff-token': newToken }
    });
    assert.equal(newTokCheck.status, 200);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.adminSessions = prevAdminSessions;
    restoreDbState(db, prevState);
    db.save = origSave;
  }
});
