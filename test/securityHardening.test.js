const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');
const origEnvAdmin = process.env.ADMIN_PASSWORD;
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

function cleanupMedia(id) {
  const dirs = [
    path.join(SERVER_DIR, 'data', 'media'),
    process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'media') : null
  ].filter(Boolean);
  for (const dir of dirs) {
    for (const ext of ['.bin', '.json']) {
      const p = path.join(dir, `${id}${ext}`);
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {}
    }
  }
}

test('Security #2 & #7: Exact-origin CORS validation and SSRF redirect-hop / 2MB cap guard', async () => {
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));

  assert.equal(sec.isAllowedCorsOrigin('https://omnisixai.onrender.com', 'localhost:3000').allowed, true);
  assert.equal(sec.isAllowedCorsOrigin('http://localhost:5173', 'example.com').allowed, true);
  assert.equal(sec.isAllowedCorsOrigin('https://evil.onrender.com', 'omnisixai.onrender.com').allowed, false);
  assert.equal(sec.isAllowedCorsOrigin('https://attacker.github.io', 'omnisixai.onrender.com').allowed, false);
  assert.equal(sec.isAllowedCorsOrigin('https://omnisixai.onrender.com.evil.com', 'omnisixai.onrender.com').allowed, false);

  await assert.rejects(
    richMedia.fetchAndSyncDatasetFromUrl('https://docs.google.com/spreadsheets/d/1TestId/export?format=csv', '', async () => ({
      status: 302,
      ok: false,
      headers: { get: (k) => (k.toLowerCase() === 'location' ? 'http://169.254.169.254/latest/meta-data/' : null) }
    })),
    /Only public HTTPS URLs/i
  );

  await assert.rejects(
    richMedia.fetchAndSyncDatasetFromUrl('https://example.com/huge.csv', '', async () => ({
      status: 200,
      ok: true,
      headers: { get: (k) => (k.toLowerCase() === 'content-length' ? String(3 * 1024 * 1024) : null) },
      text: async () => ''
    })),
    /exceeds 2MB/i
  );
});

test('Security #1–#8 Full HTTP & Auth Hardening Regression Suite', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const mediaStore = require(path.join(SERVER_DIR, 'mediaStore.js'));
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  db.save = () => {};
  const createdMediaIds = [];
  const prevNodeEnv = process.env.NODE_ENV;

  const prevState = {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    licenses: JSON.parse(JSON.stringify(db.data.licenses || [])),
    staff: JSON.parse(JSON.stringify(db.data.staff || [])),
    staffSessions: JSON.parse(JSON.stringify(db.data.staffSessions || {})),
    tenantSettings: JSON.parse(JSON.stringify(db.data.tenantSettings || {})),
    auditLogs: JSON.parse(JSON.stringify(db.data.auditLogs || [])),
    adminSessions: JSON.parse(JSON.stringify(db.data.adminSessions || {})),
    adminSecurity: JSON.parse(JSON.stringify(db.data.adminSecurity || { totpEnabled: false, totpSecret: '', pendingTotpSecret: '' }))
  };

  let srv;
  try {
    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Security #8 (CSP without unsafe-eval & Strict CORS rejection on HTTP)
    const corsPre = await fetch(`${base}/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.onrender.com' }
    });
    assert.equal(corsPre.status, 403);
    assert.equal(corsPre.headers.get('access-control-allow-origin'), null);
    const csp = corsPre.headers.get('content-security-policy') || '';
    assert.ok(csp.length > 0 && !csp.includes("'unsafe-eval'"), 'CSP must disallow unsafe-eval: ' + csp);

    // Setup two businesses & two staff roles for tenant/RBAC tests
    db.saveBusiness({ id: 'sec_biz_a', name: 'Security Shop A' });
    db.saveBusiness({ id: 'sec_biz_b', name: 'Security Shop B' });
    db.addStaff({ id: 'stf_sec_adm', name: 'Sec Admin', username: 'sec_admin_user', password: 'StrongPw!1', role: 'admin', businessId: 'sec_biz_a' });
    db.addStaff({ id: 'stf_sec_sup', name: 'Sec Support', username: 'sec_support_user', password: 'StrongPw!1', role: 'support', businessId: 'sec_biz_a' });

    const admLoginRes = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    const admLogin = await admLoginRes.json();
    assert.equal(admLogin.ok, true);
    const adminToken = admLogin.token;

    // Query-string adminToken must NOT authenticate protected routes
    const qVerify = await fetch(`${base}/api/admin/verify?adminToken=${encodeURIComponent(adminToken)}`);
    assert.equal(qVerify.status, 401);

    // Security #1: Free Trial key takeover prevention
    const uniqPhone = '077' + String(Date.now()).slice(-7);
    const ft1 = await fetch(`${base}/api/auth/free-trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientName: 'Trial Victim Store', clientPhone: uniqPhone })
    });
    const ft1Data = await ft1.json();
    assert.equal(ft1.status, 200);
    assert.ok(ft1Data.license && ft1Data.license.key);

    const ft2 = await fetch(`${base}/api/auth/free-trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientName: 'Attacker Clone', clientPhone: uniqPhone })
    });
    const ft2Data = await ft2.json();
    assert.equal(ft2.status, 403);
    assert.equal(ft2Data.license, undefined, 'Must NEVER return active trial license key on duplicate phone');

    // Security #3: Private Media Protection & Stored-XSS SVG Guard
    const privSlip = await mediaStore.saveMedia(Buffer.from('fake-png-slip'), 'image/png', {
      source: 'wa_slip',
      businessId: 'sec_biz_a'
    });
    createdMediaIds.push(privSlip.id);

    const svgPayload = await mediaStore.saveMedia(Buffer.from('<svg onload="alert(1)"></svg>'), 'image/svg+xml', {
      purpose: 'test_svg'
    });
    createdMediaIds.push(svgPayload.id);

    const unauthSlipRes = await fetch(`${base}${privSlip.url}`);
    assert.equal(unauthSlipRes.status, 401);

    const staffLoginA = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sec_admin_user', password: 'StrongPw!1' })
    });
    const { token: staffTokA } = await staffLoginA.json();
    assert.ok(staffTokA);

    const authSlipRes = await fetch(`${base}${privSlip.url}`, {
      headers: { 'x-staff-token': staffTokA }
    });
    assert.equal(authSlipRes.status, 200);

    const signed = sec.signMediaToken(privSlip.id, 'sec_biz_a', 60);
    const signedSlipRes = await fetch(`${base}${privSlip.url}?sig=${signed.sig}&exp=${signed.exp}`);
    assert.equal(signedSlipRes.status, 200);

    const svgRes = await fetch(`${base}${svgPayload.url}`);
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get('content-type'), 'application/octet-stream');
    assert.ok((svgRes.headers.get('content-disposition') || '').includes('attachment'));

    // Security #4: Encrypted Settings at Rest, Masking on GET, Allowlist & RBAC on POST
    const staffSupLogin = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sec_support_user', password: 'StrongPw!1' })
    });
    const { token: staffSupTok } = await staffSupLogin.json();

    const supWrite = await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': staffSupTok },
      body: JSON.stringify({ aiName: 'Hacked By Support' })
    });
    assert.equal(supWrite.status, 403);

    const admWrite = await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': staffTokA },
      body: JSON.stringify({
        geminiApiKey: 'AIzaSySecretKeyForTesting9876',
        elevenlabsApiKey: 'sk_live_clone_secret_4321',
        evilExtraAdminFlag: true
      })
    });
    assert.equal(admWrite.status, 200);
    const admWriteJson = await admWrite.json();
    assert.equal(admWriteJson.settings.evilExtraAdminFlag, undefined, 'Unknown settings key must be stripped');
    assert.ok(admWriteJson.settings.geminiApiKey.startsWith('••••'), 'API response must mask secret');

    const rawStored = db.getRawTenantSettings('sec_biz_a');
    assert.ok(String(rawStored.geminiApiKey).startsWith('enc:v1:'), 'Secret at rest must be AES-256-GCM encrypted');
    assert.equal(db.getTenantSettings('sec_biz_a').geminiApiKey, 'AIzaSySecretKeyForTesting9876');

    // Re-POST masked placeholder should preserve real secret
    await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': staffTokA },
      body: JSON.stringify({ geminiApiKey: admWriteJson.settings.geminiApiKey })
    });
    assert.equal(db.getTenantSettings('sec_biz_a').geminiApiKey, 'AIzaSySecretKeyForTesting9876');

    // Security #5 & Audit IDOR: Tenant/Staff cannot clear global TTS cache or read global keys or foreign audit logs
    const tenantCacheClear = await fetch(`${base}/api/admin/tts-cache/clear`, {
      method: 'POST',
      headers: { 'x-staff-token': staffTokA }
    });
    assert.equal(tenantCacheClear.status, 401);

    const tenantLogcatRes = await fetch(`${base}/api/admin/ai-logcat`, {
      headers: { 'x-staff-token': staffTokA }
    });
    const tenantLogcat = await tenantLogcatRes.json();
    assert.equal(tenantLogcat.health.totalKeys, 0);

    db.logAuditEvent({ type: 'FOREIGN_BIZ_SECRET_EVENT', businessId: 'sec_biz_b', actor: 'Owner B', status: 'OK' });
    const auditTenantRes = await fetch(`${base}/api/audit-logs?businessId=sec_biz_b`, {
      headers: { 'x-staff-token': staffTokA }
    });
    const auditTenantData = await auditTenantRes.json();
    assert.equal(auditTenantData.logs.some(l => l.type === 'FOREIGN_BIZ_SECRET_EVENT'), false);

    // Security #6: Meta webhook fail-closed in production + Staff brute-force lockout
    process.env.NODE_ENV = 'production';
    const metaNoSecret = await fetch(`${base}/api/webhook/meta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [{ changes: [{ value: { messages: [{ from: '94771112223', text: { body: 'hi' } }] } }] }]
      })
    });
    assert.equal(metaNoSecret.status, 401);
    process.env.NODE_ENV = prevNodeEnv;

    for (let i = 0; i < 5; i += 1) {
      const badStf = await fetch(`${base}/api/staff/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'sec_support_user', password: 'WrongPassword!' })
      });
      assert.equal(badStf.status, 401);
    }
    const lockedStf = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sec_support_user', password: 'StrongPw!1' })
    });
    assert.equal(lockedStf.status, 429);

    // Security #8: Super Admin 2FA TOTP flow & Logout All Devices
    const setup2faRes = await fetch(`${base}/api/admin/2fa/setup`, {
      method: 'POST',
      headers: { 'x-admin-token': adminToken }
    });
    const setup2fa = await setup2faRes.json();
    assert.equal(setup2fa.ok, true);
    assert.ok(setup2fa.secret && setup2fa.qrDataUrl.startsWith('data:image/png;base64,'));

    const validCode = sec.computeTotpAtTime(setup2fa.secret);
    const enable2faRes = await fetch(`${base}/api/admin/2fa/verify-enable`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ code: validCode })
    });
    assert.equal((await enable2faRes.json()).enabled, true);

    const loginNoTotp = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    const loginNoTotpJson = await loginNoTotp.json();
    assert.equal(loginNoTotp.status, 401);
    assert.equal(loginNoTotpJson.requireTotp, true);

    const loginWithTotp = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD, totpCode: sec.computeTotpAtTime(setup2fa.secret) })
    });
    const loginWithTotpJson = await loginWithTotp.json();
    assert.equal(loginWithTotp.status, 200);
    assert.ok(loginWithTotpJson.token);

    const logoutAllRes = await fetch(`${base}/api/admin/logout-all`, {
      method: 'POST',
      headers: { 'x-admin-token': loginWithTotpJson.token }
    });
    assert.equal(logoutAllRes.status, 200);

    const oldTokAfterRevoke = await fetch(`${base}/api/admin/verify`, {
      headers: { 'x-admin-token': adminToken }
    });
    assert.equal(oldTokAfterRevoke.status, 401);

    // Confirm admin.html UI scripts compile with new 2FA/Logout controls
    const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
    assert.ok(adminHtml.includes('id="admin-login-totp"'));
    assert.ok(adminHtml.includes('id="admin-2fa-setup-box"'));
    assert.ok(adminHtml.includes('logoutAllAdminDevices'));
    new vm.Script(extractHtmlInlineScripts(adminHtml), { filename: 'admin.html' });
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (origEnvAdmin === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = origEnvAdmin;
    if (srv) await new Promise(resolve => srv.close(resolve));
    createdMediaIds.forEach(cleanupMedia);
    db.data.businesses = prevState.businesses;
    db.data.licenses = prevState.licenses;
    db.data.staff = prevState.staff;
    db.data.staffSessions = prevState.staffSessions;
    db.data.tenantSettings = prevState.tenantSettings;
    db.data.auditLogs = prevState.auditLogs;
    db.data.adminSessions = prevState.adminSessions;
    db.data.adminSecurity = prevState.adminSecurity;
    db.save = origSave;
  }
});

test('Security #9: Tenant isolation on /api/business/select & /save, persistent webhook nonces, and cart size limit', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevSnap = JSON.parse(JSON.stringify({
    businesses: db.data.businesses || [],
    staff: db.data.staff || [],
    staffSessions: db.data.staffSessions || {},
    orders: db.data.orders || [],
    processedWebhookNonces: db.data.processedWebhookNonces || {}
  }));

  let srv;
  try {
    db.saveBusiness({ id: 'sec9_biz_a', name: 'Store A', subscriptionPlan: 'starter', dataset: 'Safe Dataset A' });
    db.saveBusiness({ id: 'sec9_biz_b', name: 'Victim Store B', subscriptionPlan: 'starter', dataset: 'Protected Dataset B' });
    db.addStaff({ id: 'stf_sec9_a', name: 'Owner A', username: 'sec9_owner_a_' + String(Date.now()).slice(-4), password: 'StrongPw!9', role: 'admin', businessId: 'sec9_biz_a' });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const staffLoginRes = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.91' },
      body: JSON.stringify({ username: db.data.staff.find(s => s.id === 'stf_sec9_a').username, password: 'StrongPw!9' })
    });
    assert.equal(staffLoginRes.status, 200);
    const { token: tenantToken } = await staffLoginRes.json();

    const adminLoginRes = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.92' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    assert.equal(adminLoginRes.status, 200);
    const { token: adminToken } = await adminLoginRes.json();

    // 1. Tenants must NOT switch global active business
    for (const ep of ['/api/business/select', '/api/business/switch']) {
      const selRes = await fetch(`${base}${ep}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-staff-token': tenantToken },
        body: JSON.stringify({ id: 'sec9_biz_b' })
      });
      assert.ok(selRes.status === 401 || selRes.status === 403, `Expected 401/403 for tenant on ${ep}, got ${selRes.status}`);
    }

    // 2. Tenant calling /api/business/save with victim id & enterprise upgrade must NOT touch Store B or upgrade Store A
    const saveRes = await fetch(`${base}/api/business/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tenantToken },
      body: JSON.stringify({
        id: 'sec9_biz_b',
        subscriptionPlan: 'enterprise',
        isTrial: false,
        dataset: 'Own Dataset A'
      })
    });
    assert.equal(saveRes.status, 200);
    const storeB = db.getBusiness('sec9_biz_b');
    const storeA = db.getBusiness('sec9_biz_a');
    assert.equal(storeB.dataset, 'Protected Dataset B', 'Victim store dataset must NOT be overwritten');
    assert.equal(storeA.subscriptionPlan, 'starter', 'Tenant must NOT self-upgrade subscriptionPlan');

    // 3. Cart items cap (max 50)
    const oversizedItems = Array.from({ length: 51 }, (_, i) => ({ name: `Item ${i}`, qty: 1, price: 100 }));
    const cartRes = await fetch(`${base}/api/orders/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tenantToken },
      body: JSON.stringify({ items: oversizedItems, customerPhone: '94770001122' })
    });
    assert.equal(cartRes.status, 400);

    // 4. Persistent webhook replay nonces survive cold memory cache (simulated restart)
    db.data.orders.push({ id: 'ord_sec9_1', businessId: 'sec9_biz_a', amount: '1500', status: 'Pending' });
    db.data.processedWebhookNonces = db.data.processedWebhookNonces || {};
    db.data.processedWebhookNonces['koko:restart_persisted_nonce_99'] = Date.now() - 5000;

    const replayAfterRestartRes = await fetch(`${base}/api/webhook/koko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ orderId: 'ord_sec9_1', status: 'PAID', nonce: 'restart_persisted_nonce_99', amount: 1500 })
    });
    assert.equal(replayAfterRestartRes.status, 409, 'Persisted webhook nonce must block replay even when cold in memory');
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevSnap.businesses;
    db.data.staff = prevSnap.staff;
    db.data.staffSessions = prevSnap.staffSessions;
    db.data.orders = prevSnap.orders;
    db.data.processedWebhookNonces = prevSnap.processedWebhookNonces;
    db.save = origSave;
  }
});

test('Security #10: Stores Hub modal HTML depth = 0 and /api/admin/store-package stop/resume/extend/change_plan', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const getDivDepthBefore = (filePath, marker) => {
    const h = fs.readFileSync(filePath, 'utf8');
    const idx = h.indexOf(marker);
    assert.ok(idx > 0, `Marker ${marker} must exist in ${path.basename(filePath)}`);
    const before = h.slice(0, idx);
    const stack = [];
    const re = /<div\b[^>]*>|<\/div>/g;
    let m;
    while ((m = re.exec(before))) {
      if (m[0].startsWith('</')) stack.pop();
      else stack.push(m[0].slice(0, 60));
    }
    return stack.length;
  };

  // 1. Verify #modal-invoice no longer traps downstream modals inside display:none parents
  assert.equal(getDivDepthBefore(path.join(SERVER_DIR, 'public', 'admin.html'), 'id="modal-edit-store"'), 0);
  assert.equal(getDivDepthBefore(path.join(SERVER_DIR, 'public', 'portal.html'), 'id="modal-add-flow"'), 0);

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  assert.ok(adminHtml.includes('manageStorePackage'));
  assert.ok(adminHtml.includes('quickExtendStorePackage'));
  assert.ok(adminHtml.includes('quickToggleStorePackage'));
  new vm.Script(extractHtmlInlineScripts(adminHtml), { filename: 'public/admin.html' });

  // 2. API tests for /api/admin/store-package & /api/business/update license sync
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevSnap = JSON.parse(JSON.stringify({
    businesses: db.data.businesses || [],
    licenses: db.data.licenses || [],
    staff: db.data.staff || [],
    staffSessions: db.data.staffSessions || {},
    auditLogs: db.data.auditLogs || []
  }));

  let srv;
  try {
    const lic = db.generateLicense({
      plan: '1M_STARTER',
      clientName: 'Pkg Control Shop',
      clientPhone: '0775551234'
    });
    const bizId = lic.businessId;
    db.addStaff({
      id: 'stf_pkg_tenant',
      name: 'Tenant Owner',
      username: 'pkg_tenant_' + String(Date.now()).slice(-4),
      password: 'TenantPassword1!',
      role: 'admin',
      businessId: bizId
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const staffLogin = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.101' },
      body: JSON.stringify({ username: db.data.staff.find(s => s.id === 'stf_pkg_tenant').username, password: 'TenantPassword1!' })
    });
    const { token: tenantToken } = await staffLogin.json();

    const adminLogin = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.102' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    const { token: adminToken } = await adminLogin.json();

    // Non-admin blocked
    const forbiddenRes = await fetch(`${base}/api/admin/store-package`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tenantToken },
      body: JSON.stringify({ businessId: bizId, action: 'extend', days: 30 })
    });
    assert.ok(forbiddenRes.status === 401 || forbiddenRes.status === 403);

    // Stop package -> isBusinessSubscriptionActive must report active: false & isSuspended: true
    const stopRes = await fetch(`${base}/api/admin/store-package`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ businessId: bizId, action: 'stop' })
    });
    assert.equal(stopRes.status, 200);
    const subAfterStop = db.isBusinessSubscriptionActive(bizId);
    assert.equal(subAfterStop.active, false);
    assert.equal(subAfterStop.isSuspended, true);

    // Resume package -> active: true
    const resumeRes = await fetch(`${base}/api/admin/store-package`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ businessId: bizId, action: 'resume' })
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(db.isBusinessSubscriptionActive(bizId).active, true);

    // Extend package by 30 days -> daysLeft increases (~60 days)
    const beforeDays = db.getLicenseByKey(lic.key).daysLeft;
    const extRes = await fetch(`${base}/api/admin/store-package`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ businessId: bizId, action: 'extend', days: 30 })
    });
    assert.equal(extRes.status, 200);
    const afterDays = db.getLicenseByKey(lic.key).daysLeft;
    assert.ok(afterDays >= beforeDays + 29, `Expected extended days >= ${beforeDays + 29}, got ${afterDays}`);

    // Change plan / /api/business/update syncs license planTier
    const planRes = await fetch(`${base}/api/business/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ id: bizId, name: 'Pkg Control Shop VIP', subscriptionPlan: 'enterprise' })
    });
    assert.equal(planRes.status, 200);
    assert.equal(db.getBusiness(bizId).subscriptionPlan, 'enterprise');
    assert.equal(db.getLicenseByKey(lic.key).planTier, 'enterprise');
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevSnap.businesses;
    db.data.licenses = prevSnap.licenses;
    db.data.staff = prevSnap.staff;
    db.data.staffSessions = prevSnap.staffSessions;
    db.data.auditLogs = prevSnap.auditLogs;
    db.save = origSave;
  }
});

test('Security #11: Portal Developer API Keys tenant scoping & Portal CRM modal HTML depth = 0', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const getDivDepthBefore = (filePath, marker) => {
    const h = fs.readFileSync(filePath, 'utf8');
    const idx = h.indexOf(marker);
    assert.ok(idx > 0, `Marker ${marker} must exist`);
    const before = h.slice(0, idx);
    const stack = [];
    const re = /<div\b[^>]*>|<\/div>/g;
    let m;
    while ((m = re.exec(before))) {
      if (m[0].startsWith('</')) stack.pop();
      else stack.push(m[0].slice(0, 60));
    }
    return stack.length;
  };

  // 1. Portal CRM modals moved out of .dashboard-container -> depth = 0, warmer nav removed, JS compiles cleanly
  const portalPath = path.join(SERVER_DIR, 'public', 'portal.html');
  const portalHtml = fs.readFileSync(portalPath, 'utf8');
  assert.equal(getDivDepthBefore(portalPath, 'id="modal-add-deal"'), 0);
  assert.equal(getDivDepthBefore(portalPath, 'id="modal-add-contact"'), 0);
  assert.equal(getDivDepthBefore(portalPath, 'id="modal-create-form"'), 0);
  assert.equal(portalHtml.includes("onclick=\"showTab('warmer')\""), false, 'Portal must hide admin-only warmer nav button');
  assert.ok(portalHtml.includes('id="trial-modal-title"'));
  new vm.Script(extractHtmlInlineScripts(portalHtml), { filename: 'public/portal.html' });

  // 2. Developer API Keys CRUD works for Portal tenant & blocks cross-tenant revoke
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevSnap = JSON.parse(JSON.stringify({
    businesses: db.data.businesses || [],
    staff: db.data.staff || [],
    staffSessions: db.data.staffSessions || {},
    apiKeys: db.data.apiKeys || []
  }));

  let srv;
  try {
    db.saveBusiness({ id: 'dev_biz_a', name: 'Dev Store A', subscriptionPlan: 'enterprise' });
    db.saveBusiness({ id: 'dev_biz_b', name: 'Dev Store B', subscriptionPlan: 'enterprise' });
    const staffUserA = 'dev_owner_a_' + String(Date.now()).slice(-4);
    db.addStaff({
      id: 'stf_dev_a',
      name: 'Owner A',
      username: staffUserA,
      password: 'DevPassword1!',
      role: 'admin',
      businessId: 'dev_biz_a'
    });
    const otherKey = db.createApiKey('dev_biz_b', 'Other Store Secret Key');

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const loginRes = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.130' },
      body: JSON.stringify({ username: staffUserA, password: 'DevPassword1!' })
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();

    // Create own store API key -> 200
    const createRes = await fetch(`${base}/api/developer/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': token },
      body: JSON.stringify({ label: 'Portal POS Integration' })
    });
    assert.equal(createRes.status, 200);
    const createData = await createRes.json();
    assert.equal(createData.ok, true);
    assert.equal(createData.key.businessId, 'dev_biz_a');

    // List only own store keys -> Store B key not leaked
    const listRes = await fetch(`${base}/api/developer/keys`, {
      headers: { 'x-staff-token': token }
    });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(listData.keys.some(k => k.id === createData.key.id));
    assert.equal(listData.keys.some(k => k.id === otherKey.id), false);

    // Cross-tenant delete attempt -> 404
    const crossDelRes = await fetch(`${base}/api/developer/keys/${encodeURIComponent(otherKey.id)}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': token }
    });
    assert.equal(crossDelRes.status, 404);

    // Own key delete -> 200
    const delRes = await fetch(`${base}/api/developer/keys/${encodeURIComponent(createData.key.id)}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': token }
    });
    assert.equal(delRes.status, 200);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevSnap.businesses;
    db.data.staff = prevSnap.staff;
    db.data.staffSessions = prevSnap.staffSessions;
    db.data.apiKeys = prevSnap.apiKeys;
    db.save = origSave;
  }
});

test('Security #12: IDOR guards (orders/contacts/deals/forms), scoped blacklist/notes, non-admin staff RBAC, and Admin modal HTML depth = 0', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const getDivDepthBefore = (filePath, marker) => {
    const h = fs.readFileSync(filePath, 'utf8');
    const idx = h.indexOf(marker);
    assert.ok(idx > 0, `Marker ${marker} must exist`);
    const before = h.slice(0, idx);
    const stack = [];
    const re = /<div\b[^>]*>|<\/div>/g;
    let m;
    while ((m = re.exec(before))) {
      if (m[0].startsWith('</')) stack.pop();
      else stack.push(m[0].slice(0, 60));
    }
    return stack.length;
  };

  // 1. Admin CRM modals untrapped (depth = 0) & Portal/Admin scripts compile cleanly
  const adminPath = path.join(SERVER_DIR, 'public', 'admin.html');
  const adminHtml = fs.readFileSync(adminPath, 'utf8');
  assert.equal(getDivDepthBefore(adminPath, 'id="modal-add-deal"'), 0);
  assert.equal(getDivDepthBefore(adminPath, 'id="modal-add-contact"'), 0);
  assert.equal(getDivDepthBefore(adminPath, 'id="modal-create-form"'), 0);
  new vm.Script(extractHtmlInlineScripts(adminHtml), { filename: 'public/admin.html' });

  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  new vm.Script(extractHtmlInlineScripts(portalHtml), { filename: 'public/portal.html' });

  // 2. IDOR, Scoped Blacklist/Notes, and Staff RBAC
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevSnap = JSON.parse(JSON.stringify({
    businesses: db.data.businesses || [],
    staff: db.data.staff || [],
    staffSessions: db.data.staffSessions || {},
    orders: db.data.orders || [],
    contacts: db.data.contacts || [],
    kanbanDeals: db.data.kanbanDeals || [],
    forms: db.data.forms || [],
    blacklist: db.data.blacklist || [],
    customerNotes: db.data.customerNotes || {}
  }));

  let srv;
  try {
    db.saveBusiness({ id: 'sec12_biz_a', name: 'Store A12', subscriptionPlan: 'enterprise' });
    db.saveBusiness({ id: 'sec12_biz_b', name: 'Store B12', subscriptionPlan: 'enterprise' });
    const admA = 'sec12_adm_' + String(Date.now()).slice(-4);
    const supA = 'sec12_sup_' + String(Date.now()).slice(-4);
    db.addStaff({ id: 'stf_s12_adm', name: 'Adm A', username: admA, password: 'Password12!', role: 'admin', businessId: 'sec12_biz_a' });
    db.addStaff({ id: 'stf_s12_sup', name: 'Sup A', username: supA, password: 'Password12!', role: 'support', businessId: 'sec12_biz_a' });

    const bOrder = db.addOrder({ id: 'ord_s12_b', businessId: 'sec12_biz_b', customerName: 'Vic', customerPhone: '94771110099', item: 'Item B', amount: '1000', status: 'Pending' });
    const bContact = db.saveContact({ id: 'cnt_s12_b', businessId: 'sec12_biz_b', name: 'Vic Contact', phone: '94771110099' });
    const bDeal = db.saveKanbanDeal({ id: 'deal_s12_b', businessId: 'sec12_biz_b', title: 'Vic Deal', phone: '94771110099', value: 5000, stage: 'new' });
    const bForm = db.saveForm({ id: 'form_s12_b', businessId: 'sec12_biz_b', title: 'Vic Form', keyword: 'vicform' });

    // Seed Store B blacklist & private note for same phone number
    db.toggleBlacklist('94775558899', 'B-only reason', 'sec12_biz_b');
    db.addCustomerNote('94775558899', 'Secret Store B Note', 'Owner B', 'sec12_biz_b');

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const admLogin = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.141' },
      body: JSON.stringify({ username: admA, password: 'Password12!' })
    });
    const { token: tokAdmA } = await admLogin.json();

    const supLogin = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.142' },
      body: JSON.stringify({ username: supA, password: 'Password12!' })
    });
    const { token: tokSupA } = await supLogin.json();

    // Cross-tenant IDOR checks -> all must return 403
    const delOrd = await fetch(`${base}/api/orders/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokAdmA },
      body: JSON.stringify({ id: bOrder.id })
    });
    assert.equal(delOrd.status, 403);

    const delCnt = await fetch(`${base}/api/contacts/${encodeURIComponent(bContact.id)}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': tokAdmA }
    });
    assert.equal(delCnt.status, 403);

    const updDeal = await fetch(`${base}/api/kanban/deals/${encodeURIComponent(bDeal.id)}/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokAdmA },
      body: JSON.stringify({ stage: 'won' })
    });
    assert.equal(updDeal.status, 403);

    const delDeal = await fetch(`${base}/api/kanban/deals/${encodeURIComponent(bDeal.id)}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': tokAdmA }
    });
    assert.equal(delDeal.status, 403);

    const delForm = await fetch(`${base}/api/forms/${encodeURIComponent(bForm.id)}`, {
      method: 'DELETE',
      headers: { 'x-staff-token': tokAdmA }
    });
    assert.equal(delForm.status, 403);

    // Tenant A cannot see Store B blacklist or private notes
    const blRes = await fetch(`${base}/api/blacklist`, { headers: { 'x-staff-token': tokAdmA } });
    const blData = await blRes.json();
    assert.equal(blData.blacklist.some(x => x.phone === '94775558899'), false);
    assert.equal(db.isBlacklisted('94775558899', 'sec12_biz_a'), false);
    assert.equal(db.isBlacklisted('94775558899', 'sec12_biz_b'), true);

    const notesRes = await fetch(`${base}/api/notes/94775558899`, { headers: { 'x-staff-token': tokAdmA } });
    const notesData = await notesRes.json();
    assert.equal(notesData.notes.length, 0);

    // Non-admin support staff cannot create admin or delete staff -> 403
    const escCreate = await fetch(`${base}/api/staff/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokSupA },
      body: JSON.stringify({ name: 'Hacker', username: 'hack_adm_1', password: 'Password12!', role: 'admin' })
    });
    assert.equal(escCreate.status, 403);

    const escDel = await fetch(`${base}/api/staff/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tokSupA },
      body: JSON.stringify({ id: 'stf_s12_adm' })
    });
    assert.equal(escDel.status, 403);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevSnap.businesses;
    db.data.staff = prevSnap.staff;
    db.data.staffSessions = prevSnap.staffSessions;
    db.data.orders = prevSnap.orders;
    db.data.contacts = prevSnap.contacts;
    db.data.kanbanDeals = prevSnap.kanbanDeals;
    db.data.forms = prevSnap.forms;
    db.data.blacklist = prevSnap.blacklist;
    db.data.customerNotes = prevSnap.customerNotes;
    db.save = origSave;
  }
});
