const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = 'test_admin_pin_123';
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

test('Security Audit #1: validatePublicHttpsUrl blocks SSRF (private IPs, localhost, metadata, HTTP, creds)', () => {
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));

  const blocked = [
    'http://example.com/webhook',
    'https://localhost/admin',
    'https://127.0.0.1:3000/api/orders',
    'https://[::1]/secret',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/internal',
    'https://172.16.0.1/internal',
    'https://192.168.1.1/router',
    'https://100.64.0.1/cgnat',
    'https://user:pass@script.google.com/macros/s/abc/exec',
    'https://metadata.google.internal/computeMetadata/v1/',
    'javascript:alert(1)',
    'file:///etc/passwd'
  ];
  for (const u of blocked) {
    const res = sec.validatePublicHttpsUrl(u);
    assert.equal(res.valid, false, `Expected SSRF URL to be blocked: ${u}`);
  }

  const ok = sec.validatePublicHttpsUrl('https://script.google.com/macros/s/AKfycb123/exec');
  assert.equal(ok.valid, true);
  assert.equal(ok.hostname, 'script.google.com');
});

test('Security Audit #2: Frontend XSS sinks fixed & all modified HTML/JS compile cleanly', () => {
  const saasUi = fs.readFileSync(path.join(SERVER_DIR, 'public', 'saas-power-ui.js'), 'utf8');
  assert.doesNotMatch(saasUi, /document\.write\s*\(/, 'saas-power-ui.js must not use document.write()');
  assert.ok(saasUi.includes('data:image\\/(jpeg|png|webp|gif);base64'), 'saas-power-ui.js must strictly validate slipDataUrl');
  assert.doesNotThrow(() => new vm.Script(saasUi, { filename: 'saas-power-ui.js' }));

  const indexHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /getElementById\('store-name-label'\)\.innerHTML\s*=/, 'index.html must not inject STORE_NAME via innerHTML');
  assert.doesNotThrow(() => new vm.Script(extractHtmlInlineScripts(indexHtml), { filename: 'index.html' }));

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  assert.doesNotMatch(adminHtml, /onclick="alert\('Full Transcript:/, 'admin.html must not use inline onclick JSON.stringify for transcripts');
  assert.match(adminHtml, /btn-view-transcript/, 'admin.html must bind transcript viewer via addEventListener');
  assert.match(adminHtml, /EOD Operations Summary \(\$\{escapeHtml\(s\.date\)\}\)/, 'admin.html EOD modal must escape date');
  assert.match(adminHtml, /<b>ORDER ID:<\/b> \$\{escapeHtml\(order\.id\)\}/, 'admin.html Packing Slip must escape order.id');
  assert.match(adminHtml, /<b>CUSTOMER:<\/b> \$\{escapeHtml\(order\.customerName\)\}/, 'admin.html Packing Slip must escape customerName');
  assert.match(adminHtml, /function sanitizeSafeImgUrl\(/, 'admin.html must sanitize product image URLs');
  assert.doesNotThrow(() => new vm.Script(extractHtmlInlineScripts(adminHtml), { filename: 'admin.html' }));

  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  assert.match(portalHtml, /<img src="\$\{escapeHtml\(coverUrl\)\}"/, 'portal.html must escape product coverUrl');
  assert.match(portalHtml, /safeProdImgs\.map\(src => `<img src="\$\{escapeHtml\(src\)\}"/, 'portal.html must escape product gallery URLs');
  assert.doesNotThrow(() => new vm.Script(extractHtmlInlineScripts(portalHtml), { filename: 'portal.html' }));
});

test('Security Audit #3: Live HTTP & WebSocket security regression suite (Auth, IDOR, SSRF, XSS, Rate Limit, CSP)', async () => {
  process.env.OMNISIX_SKIP_AUTOLISTEN = '1';
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { server } = require(path.join(SERVER_DIR, 'server.js'));

  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.listen(0, '127.0.0.1', resolve);
  });

  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Seed isolated test tenants A & B
    db.saveBusiness({ id: 'audit_biz_a', name: 'Audit Store A' });
    db.saveBusiness({ id: 'audit_biz_b', name: 'Audit Store B' });
    const licA = db.generateLicense({ plan: '1M_PRO', clientName: 'Audit A', clientPhone: '0771112221', businessId: 'audit_biz_a' });
    const licB = db.generateLicense({ plan: '1M_PRO', clientName: 'Audit B', clientPhone: '0771112222', businessId: 'audit_biz_b' });
    const orderB = db.addOrder({
      businessId: 'audit_biz_b',
      customerName: 'Victim Customer B',
      customerPhone: '0779998887',
      item: 'Gold Watch',
      qty: 1,
      subtotal: 15000,
      status: 'Pending'
    });

    // 1. CSP Header must include explicit script-src and form-action
    const rootRes = await fetch(`${base}/`);
    const csp = rootRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"), 'CSP must define explicit script-src: ' + csp);
    assert.ok(csp.includes("form-action 'self'"), 'CSP must define form-action: ' + csp);

    // 2. CRITICAL: POST /api/gemini/verify-key must require session auth (401 unauthenticated)
    const unauthVerify = await fetch(`${base}/api/gemini/verify-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'AIzaSyFakeKey123456789012345' })
    });
    assert.equal(unauthVerify.status, 401, 'POST /api/gemini/verify-key must reject unauthenticated callers');

    // 3. HIGH: GET /api/webhook/meta must reject hardcoded 'omnisix_meta_verify_2026' & return text/plain on valid token
    const hardcodedRes = await fetch(`${base}/api/webhook/meta?hub.mode=subscribe&hub.verify_token=omnisix_meta_verify_2026&hub.challenge=<script>alert(1)</script>`);
    assert.equal(hardcodedRes.status, 403, 'Hardcoded Meta verify token must be rejected');

    db.updateTenantSettings('audit_biz_a', { metaCloudApi: { verifyToken: 'audit_verify_secret_99' } });
    const validMetaRes = await fetch(`${base}/api/webhook/meta?hub.mode=subscribe&hub.verify_token=audit_verify_secret_99&hub.challenge=CHALLENGE_SAFE_123`);
    assert.equal(validMetaRes.status, 200);
    assert.ok((validMetaRes.headers.get('content-type') || '').includes('text/plain'), 'GET /api/webhook/meta must return text/plain');
    assert.equal(await validMetaRes.text(), 'CHALLENGE_SAFE_123');

    // 4. HIGH: Cross-tenant order tampering blocked on /api/webhook/courier & /api/webhook/google-sheets
    const courierCross = await fetch(`${base}/api/webhook/courier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ orderId: orderB.id, status: 'Dispatched' })
    });
    assert.equal(courierCross.status, 403, 'Tenant A must NOT update Tenant B order via /api/webhook/courier');

    const sheetsCross = await fetch(`${base}/api/webhook/google-sheets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ orderId: orderB.id, status: 'Dispatched' })
    });
    assert.equal(sheetsCross.status, 403, 'Tenant A must NOT update Tenant B order via /api/webhook/google-sheets');

    // 5. HIGH: SSRF blocked on POST /api/google-sheets/test-sync
    const ssrfRes = await fetch(`${base}/api/google-sheets/test-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ webhookUrl: 'http://127.0.0.1:3000/api/orders' })
    });
    assert.equal(ssrfRes.status, 400, 'SSRF to loopback must be rejected');
    const ssrfMetaRes = await fetch(`${base}/api/google-sheets/test-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ webhookUrl: 'https://169.254.169.254/latest/meta-data/' })
    });
    assert.equal(ssrfMetaRes.status, 400, 'SSRF to cloud metadata IP must be rejected');

    // 6. HIGH: Cross-tenant WhatsApp account access blocked on /api/qr/rest/send_message
    const waCross = await fetch(`${base}/api/qr/rest/send_message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ accountId: 'wa_audit_biz_b', to: '94771234567', text: 'spoofed' })
    });
    assert.equal(waCross.status, 403, 'Tenant A must NOT send via Tenant B WhatsApp accountId');

    const waDefaultCross = await fetch(`${base}/api/qr/rest/send_message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licA.key },
      body: JSON.stringify({ accountId: 'default', to: '94771234567', text: 'spoofed default' })
    });
    assert.equal(waDefaultCross.status, 403, 'Tenant A must NOT send via default Super Admin WhatsApp accountId');

    // 7. CRITICAL: Crafted XSS MIME in /api/subscription/renew-expired is rejected & rate limit triggers at >10 requests
    const xssSlipRes = await fetch(`${base}/api/subscription/renew-expired`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: licA.key,
        planId: 'pro',
        slipDataUrl: 'data:image/jpeg" onerror="alert(1);base64,' + Buffer.alloc(64, 'a').toString('base64')
      })
    });
    assert.equal(xssSlipRes.status, 200);
    const xssSlipJson = await xssSlipRes.json();
    const storedReq = db.getSubscriptionRequests('all').find(r => r && r.id === xssSlipJson.request?.id);
    assert.ok(storedReq);
    assert.equal(storedReq.slipBase64, null, 'Malicious MIME slipDataUrl must be discarded and never stored');

    // Trigger rate limit (>10 attempts in 15 min)
    let got429 = false;
    for (let i = 0; i < 12; i++) {
      const rlRes = await fetch(`${base}/api/subscription/renew-expired`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: 'INVALID-KEY-' + i, planId: 'pro' })
      });
      if (rlRes.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'POST /api/subscription/renew-expired must rate-limit repeated attempts with 429');
  } finally {
    await new Promise(r => server.close(r));
  }
});
