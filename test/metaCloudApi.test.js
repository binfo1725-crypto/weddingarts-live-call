const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');

test('Meta Cloud API #1: GET/POST /api/meta-cloud/config encrypts secrets, verifies Graph v22.0, preserves masks & sends test messages', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  const origFetch = global.fetch;
  db.save = () => {};

  const prevState = {
    staff: JSON.parse(JSON.stringify(db.data.staff || [])),
    staffSessions: JSON.parse(JSON.stringify(db.data.staffSessions || {})),
    businesses: JSON.parse(JSON.stringify(db.data.businesses || []))
  };

  let srv;
  try {
    db.saveBusiness({ id: 'mc_biz_1', name: 'Meta Cloud Store', phone: '0771234567' });
    db.addStaff({
      id: 'stf_mc_1',
      name: 'Meta Owner',
      username: 'meta_owner_1',
      password: 'MetaPass!123',
      role: 'owner',
      businessId: 'mc_biz_1'
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // Unauthenticated access must fail
    const unauth = await origFetch(`${base}/api/meta-cloud/config`);
    assert.equal(unauth.status, 401);

    const tok = (await (await origFetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'meta_owner_1', password: 'MetaPass!123' })
    })).json()).token;
    assert.ok(tok);

    const graphCalls = [];
    global.fetch = async (url, opts = {}) => {
      const urlStr = String(url);
      if (urlStr.startsWith(base)) return origFetch(url, opts);
      graphCalls.push({ url: urlStr, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });

      if (urlStr.includes('graph.facebook.com/v22.0/555000111?fields=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '555000111',
            display_phone_number: '+94 76 210 7803',
            verified_name: 'OmniSix Official Store',
            quality_rating: 'GREEN',
            name_status: 'APPROVED'
          })
        };
      }
      if (urlStr.endsWith('graph.facebook.com/v22.0/555000111/messages')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            messaging_product: 'whatsapp',
            messages: [{ id: 'wamid.HBgLOTQ3NjIxMDc4MDMVAgARGBI123456' }]
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({ error: { message: 'Unexpected URL: ' + urlStr } }) };
    };

    const secretTok = 'EAAG_TEST_PERMANENT_TOKEN_987654321';
    const appSec = 'meta_app_secret_1234567890abcdef';
    const saveRes = await origFetch(`${base}/api/meta-cloud/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tok },
      body: JSON.stringify({
        enabled: true,
        phoneNumberId: '555000111',
        wabaId: '999888777',
        token: secretTok,
        appSecret: appSec,
        verifyToken: 'tenant_custom_verify_2026',
        verifyNow: true
      })
    });
    assert.equal(saveRes.status, 200);
    const saveData = await saveRes.json();
    assert.equal(saveData.ok, true);
    assert.equal(saveData.config.hasToken, true);
    assert.equal(saveData.config.hasAppSecret, true);
    assert.equal(saveData.config.token.includes(secretTok), false, 'Response must never leak raw Meta token');
    assert.equal(saveData.config.appSecret.includes(appSec), false, 'Response must never leak raw App Secret');
    assert.equal(saveData.verification.ok, true);
    assert.equal(saveData.verification.verifiedName, 'OmniSix Official Store');

    // Stored raw value in DB must be encrypted
    const rawMeta = db.getRawTenantSettings('mc_biz_1').metaCloudApi;
    assert.ok(String(rawMeta.token).startsWith('enc:v1:'), 'Token must be AES-256-GCM encrypted at rest');
    assert.ok(String(rawMeta.appSecret).startsWith('enc:v1:'), 'App secret must be encrypted at rest');

    // Partial save sending masked token must preserve real decrypted token
    const saveMaskedRes = await origFetch(`${base}/api/meta-cloud/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tok },
      body: JSON.stringify({
        enabled: true,
        phoneNumberId: '555000111',
        token: saveData.config.token,
        appSecret: saveData.config.appSecret,
        verifyToken: 'tenant_custom_verify_2026',
        verifyNow: false
      })
    });
    assert.equal(saveMaskedRes.status, 200);
    assert.equal(db.getTenantSettings('mc_biz_1').metaCloudApi.token, secretTok);

    // Send live test message (0762107803 -> 94762107803)
    const testSendRes = await origFetch(`${base}/api/meta-cloud/send-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': tok },
      body: JSON.stringify({ toPhone: '0762107803', message: 'Hello from Meta Cloud API!' })
    });
    assert.equal(testSendRes.status, 200);
    const testSendData = await testSendRes.json();
    assert.equal(testSendData.ok, true);
    assert.equal(testSendData.to, '94762107803');
    assert.ok(String(testSendData.id).startsWith('wamid.'));

    const sentMsgCall = graphCalls.find(c => c.url.endsWith('/555000111/messages') && String(c.body || '').includes('Hello from Meta Cloud API!'));
    assert.ok(sentMsgCall, 'Must POST message to Graph API v22.0 /messages');
    assert.equal(sentMsgCall.headers.Authorization, `Bearer ${secretTok}`);

    // GET /api/webhook/meta must verify tenant custom verify_token
    const verifyRes = await origFetch(`${base}/api/webhook/meta?hub.mode=subscribe&hub.verify_token=tenant_custom_verify_2026&hub.challenge=CHALLENGE_9988`);
    assert.equal(verifyRes.status, 200);
    assert.equal(await verifyRes.text(), 'CHALLENGE_9988');

    const badVerify = await origFetch(`${base}/api/webhook/meta?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=123`);
    assert.equal(badVerify.status, 403);
  } finally {
    global.fetch = origFetch;
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.staff = prevState.staff;
    db.data.staffSessions = prevState.staffSessions;
    db.data.businesses = prevState.businesses;
    db.save = origSave;
  }
});

test('Meta Cloud API #2: POST /api/webhook/meta routes by metadata.phone_number_id with HMAC sig verification', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { sanitizeSettingsUpdate } = require(path.join(SERVER_DIR, 'securityHardening.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  const origFetch = global.fetch;
  db.save = () => {};

  const prevState = {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    chats: JSON.parse(JSON.stringify(db.data.chats || []))
  };

  let srv;
  try {
    db.saveBusiness({ id: 'mc_route_biz', name: 'Routed Meta Store', phone: '0770001122', active: false });
    const appSecret = 'route_secret_key_for_hmac_12345';
    db.updateTenantSettings('mc_route_biz', sanitizeSettingsUpdate({
      metaCloudApi: {
        enabled: true,
        phoneNumberId: '777888999',
        token: 'EAAG_ROUTED_TOKEN_1234567890',
        appSecret,
        verifyToken: 'routed_verify_tok'
      }
    }, db.getRawTenantSettings('mc_route_biz')));

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    global.fetch = async (url, opts = {}) => {
      const urlStr = String(url);
      if (urlStr.startsWith(base)) return origFetch(url, opts);
      if (urlStr.includes('graph.facebook.com')) {
        return { ok: true, status: 200, json: async () => ({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.reply1' }] }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const payload = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          value: {
            metadata: {
              display_phone_number: '15550199999',
              phone_number_id: '777888999'
            },
            contacts: [{ profile: { name: 'Kasun Silva' }, wa_id: '94772223344' }],
            messages: [{
              id: 'wamid.in1',
              from: '94772223344',
              type: 'text',
              text: { body: 'Hello store, prices please' }
            }]
          }
        }]
      }]
    });

    const sig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(payload).digest('hex');
    const hookRes = await origFetch(`${base}/api/webhook/meta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': sig },
      body: payload
    });
    assert.equal(hookRes.status, 200);

    const routedChat = (db.data.chats || []).find(c => c && c.businessId === 'mc_route_biz' && String(c.customerPhone).includes('94772223344'));
    assert.ok(routedChat, 'Inbound Meta message must be stored under the store matching metadata.phone_number_id');
  } finally {
    global.fetch = origFetch;
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevState.businesses;
    db.data.chats = prevState.chats;
    db.save = origSave;
  }
});

test('Meta Cloud API #3: sendMetaCloudAudio uploads OGG Opus to v22.0 /media and sends audio', async () => {
  const waEngine = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const origFetch = global.fetch;

  const calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method, headers: opts.headers, body: opts.body });
    if (String(url).endsWith('/media')) {
      return { ok: true, status: 200, json: async () => ({ id: 'media_ogg_9911' }) };
    }
    if (String(url).endsWith('/messages')) {
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.aud9911' }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  try {
    const sampleRate = 24000;
    const pcm = Buffer.alloc(Math.floor(sampleRate * 0.25) * 2);
    for (let i = 0; i < pcm.length / 2; i++) {
      pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 300 * i) / sampleRate) * 8000), i * 2);
    }

    const res = await waEngine.sendMetaCloudAudio('94771234567', pcm, 'audio/L16;codec=pcm;rate=24000', {
      phoneNumberId: '888777666',
      token: 'EAAG_AUDIO_TEST_TOKEN'
    });
    assert.equal(res.ok, true);
    assert.equal(res.id, 'wamid.aud9911');
    assert.equal(res.mimeType, 'audio/ogg; codecs=opus');
    assert.equal(calls.length, 2);
    assert.ok(calls[0].url.includes('graph.facebook.com/v22.0/888777666/media'));
    assert.ok(calls[1].url.includes('graph.facebook.com/v22.0/888777666/messages'));
    const bodyObj = JSON.parse(calls[1].body);
    assert.equal(bodyObj.type, 'audio');
    assert.equal(bodyObj.audio.id, 'media_ogg_9911');
  } finally {
    global.fetch = origFetch;
  }
});

test('Meta Cloud API #4: Client UI & Admin/Portal/SW wiring compile cleanly', () => {
  const uiPath = path.join(SERVER_DIR, 'public', 'meta-cloud-ui.js');
  const uiCode = fs.readFileSync(uiPath, 'utf8');
  assert.doesNotThrow(() => new vm.Script(uiCode));

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(SERVER_DIR, 'public', 'sw.js'), 'utf8');

  for (const [name, html] of [['admin.html', adminHtml], ['portal.html', portalHtml]]) {
    assert.ok(html.includes("showTab('meta-cloud')"), `${name} must link sidebar button to showTab('meta-cloud')`);
    assert.ok(html.includes('id="tab-meta-cloud"'), `${name} must contain #tab-meta-cloud section`);
    assert.ok(html.includes('/meta-cloud-ui.js'), `${name} must include /meta-cloud-ui.js`);
  }
  assert.ok(swJs.includes("'/meta-cloud-ui.js'"), 'sw.js must cache /meta-cloud-ui.js');
});
