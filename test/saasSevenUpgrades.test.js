const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const path = require('node:path');

process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test_admin_pin_123';

const db = require('../db.js');
const waManager = require('../whatsapp.js');
const {
  toBase64Url,
  fromBase64Url,
  createFastHtmlSender,
  ensureVapidKeys,
  createVapidAuthHeader,
  encryptWebPushPayload,
  buildOrderLifecycleMessage,
  dispatchOrderStatusLifecycleAlert
} = require('../saasPowerUpgrades.js');

test('Upgrade #1: Forgot-License smart phone matching matches multi-number fields, ownerAlertPhone & QR WhatsApp accounts', () => {
  const bizId = 'test_otp_biz_' + Date.now();
  db.saveBusiness({
    id: bizId,
    name: 'Smart OTP Store',
    phone: '0711111111 / 078 153 0827',
    category: 'SOFTWARE'
  });
  if (!db.data.tenantSettings) db.data.tenantSettings = {};
  db.data.tenantSettings[bizId] = {
    ownerAlertPhone: '+94 77 999 8877'
  };
  if (!Array.isArray(db.data.whatsappAccounts)) db.data.whatsappAccounts = [];
  db.data.whatsappAccounts.push({
    id: 'wa_' + bizId,
    businessId: bizId,
    phoneNumber: '94724558842'
  });

  const lic = db.generateLicense({
    plan: '1M_PRO',
    clientName: 'Smart OTP Store',
    clientPhone: '0760001122',
    businessId: bizId
  });

  // 1. Match second number in slash-separated biz.phone
  const m1 = db.findLicensesByPhone('0781530827');
  assert.ok(m1.some(l => l.key === lic.key), 'Should match second number inside multi-number biz.phone');

  // 2. Match tenantSettings.ownerAlertPhone
  const m2 = db.findLicensesByPhone('0779998877');
  assert.ok(m2.some(l => l.key === lic.key), 'Should match tenantSettings.ownerAlertPhone');

  // 3. Match QR-linked whatsappAccounts[].phoneNumber
  const m3 = db.findLicensesByPhone('0724558842');
  assert.ok(m3.some(l => l.key === lic.key), 'Should match QR-connected WhatsApp account phone');
});

test('Upgrade #2: Multi-Tenant Order Lifecycle Alerts send Confirmed+PDF, Dispatched+Tracking, and Delivered+Review scoped to store businessId', async () => {
  const bizId = 'test_ord_biz_' + Date.now();
  db.saveBusiness({ id: bizId, name: 'Ceylon Style Hub', category: 'FASHION' });

  const textCalls = [];
  const docCalls = [];
  const mockWa = {
    async sendTextMessage(to, text, accId, opts) {
      textCalls.push({ to, text, accId, opts });
      return { ok: true };
    },
    async sendDocumentMessage(to, buf, fileName, caption, accId, opts) {
      docCalls.push({ to, byteLen: buf.length, fileName, caption, accId, opts });
      return { ok: true };
    }
  };

  const order = {
    id: 'ORD-7788',
    businessId: bizId,
    customerName: 'Nimal Perera',
    customerPhone: '94771234567',
    totalAmount: 4850,
    address: 'No 12, Galle Road, Colombo 03'
  };

  // Confirmed -> text + PDF invoice scoped strictly to bizId
  const confRes = await dispatchOrderStatusLifecycleAlert({
    order,
    status: 'Confirmed',
    db,
    waEngine: mockWa,
    generateInvoicePdf: async () => Buffer.alloc(512, 0x25)
  });
  assert.equal(confRes.ok, true);
  assert.equal(confRes.invoiceSent, true);
  assert.equal(textCalls[0].accId, 'wa_' + bizId);
  assert.equal(textCalls[0].opts.businessId, bizId);
  assert.equal(docCalls[0].opts.businessId, bizId);
  assert.match(textCalls[0].text, /Order Confirmed/);

  // Dispatched -> tracking number alert
  const dispMsg = buildOrderLifecycleMessage(order, { name: 'Ceylon Style Hub' }, 'Dispatched', 'PRMPT-99210');
  assert.match(dispMsg, /PRMPT-99210/);

  // Delivered -> review request
  const delivMsg = buildOrderLifecycleMessage(order, { name: 'Ceylon Style Hub' }, 'Delivered');
  assert.match(delivMsg, /Order Delivered/);
  assert.match(delivMsg, /1 සිට 5/);
});

test('Upgrade #3: Subscription Bank Slip Request & 1-Click Admin Approval converts Trial to Paid and extends License', () => {
  const bizId = 'test_sub_biz_' + Date.now();
  db.saveBusiness({ id: bizId, name: 'Lanka Gadget Mart', subscriptionPlan: 'starter', isFreeTrial: true });
  const trialLic = db.generateLicense({
    plan: 'TRIAL_3D',
    clientName: 'Lanka Gadget Mart',
    clientPhone: '0775554433',
    businessId: bizId
  });
  // Expire the trial license
  const rawTrial = db.data.licenses.find(l => l.key === trialLic.key);
  rawTrial.expiresAt = new Date(Date.now() - 86400 * 1000).toISOString();

  const reqEntry = db.addSubscriptionRequest({
    businessId: bizId,
    storeName: 'Lanka Gadget Mart',
    planId: 'pro',
    durationDays: 30,
    licenseKey: trialLic.key,
    clientPhone: '0775554433',
    clientName: 'Kasun',
    source: 'expired_renewal',
    slipBase64: Buffer.from('fake-jpeg-bytes').toString('base64'),
    slipMimeType: 'image/jpeg',
    visionVerification: { isBankSlip: true, bankName: 'BOC', amount: 2900, amountMatched: true }
  });
  assert.equal(reqEntry.hasSlip, true);
  assert.equal(reqEntry.status, 'Pending');

  const approved = db.approveSubscriptionRequest(reqEntry.id, { approvedBy: 'SuperAdmin', durationDays: 30 });
  assert.equal(approved.ok, true);
  assert.equal(approved.request.status, 'Approved');
  assert.equal(approved.business.subscriptionPlan, 'pro');
  assert.equal(approved.business.isFreeTrial, false);
  assert.equal(approved.license.status, 'Active');
  assert.ok(approved.license.daysLeft >= 29, 'Approved license should be extended by ~30 days');
});

test('Upgrade #4: Official Meta Cloud API v22.0 PDF Document & Approved Message Templates sync/send', async () => {
  const origFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
    if (String(url).includes('/media')) {
      return { ok: true, status: 200, json: async () => ({ id: 'MEDIA_PDF_991' }) };
    }
    if (String(url).includes('/message_templates')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{
            name: 'order_update_lk',
            status: 'APPROVED',
            category: 'UTILITY',
            language: 'en_US',
            components: [{ type: 'BODY', text: 'Hi {{1}}, your order {{2}} is ready!' }]
          }]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: 'wamid.META_UPGRADE_OK' }] })
    };
  };

  try {
    const metaCfg = { enabled: true, phoneNumberId: '1234567890', wabaId: '9988776655', token: 'EAAG_TEST_TOKEN' };

    const tplList = await waManager.listMetaCloudTemplates(metaCfg);
    assert.equal(tplList.ok, true);
    assert.equal(tplList.templates.length, 1);
    assert.equal(tplList.templates[0].name, 'order_update_lk');
    assert.equal(tplList.templates[0].variableCount, 2);

    const tplSend = await waManager.sendMetaCloudTemplate('0771234567', {
      templateName: 'order_update_lk',
      languageCode: 'en_US',
      bodyParameters: ['Tharindu', '#ORD-900']
    }, metaCfg);
    assert.equal(tplSend.ok, true);
    const sentPayload = JSON.parse(calls[calls.length - 1].body);
    assert.equal(sentPayload.type, 'template');
    assert.equal(sentPayload.template.name, 'order_update_lk');
    assert.equal(sentPayload.template.components[0].parameters[1].text, '#ORD-900');

    const docSend = await waManager.sendMetaCloudDocument('94771234567', Buffer.from('%PDF-1.4 mock'), 'Invoice_900.pdf', 'Receipt', metaCfg);
    assert.equal(docSend.ok, true);
    const docPayload = JSON.parse(calls[calls.length - 1].body);
    assert.equal(docPayload.type, 'document');
    assert.equal(docPayload.document.id, 'MEDIA_PDF_991');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Upgrade #5: Zero-Dep W3C Web Push VAPID ES256 JWT & RFC 8291 aes128gcm payload round-trip decryption', () => {
  const vapid = ensureVapidKeys(db);
  assert.equal(fromBase64Url(vapid.publicKey).length, 65, 'Uncompressed P-256 VAPID public key must be 65 bytes');

  const authHdr = createVapidAuthHeader('https://fcm.googleapis.com/fcm/send/abc123', vapid);
  assert.match(authHdr, /^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=[A-Za-z0-9_-]+$/);

  // Simulate Browser Subscriber ECDH + Auth Secret and verify RFC 8291 decryption!
  const browserEcdh = crypto.createECDH('prime256v1');
  browserEcdh.generateKeys();
  const uaPublic = browserEcdh.getPublicKey();
  const authSecret = crypto.randomBytes(16);

  const originalMsg = JSON.stringify({ title: 'New Order #101', body: 'Rs. 4,500' });
  const packet = encryptWebPushPayload(originalMsg, toBase64Url(uaPublic), toBase64Url(authSecret));

  // Parse RFC 8291 header: salt(16) || rs(4) || idlen(1) || as_public(65) || ciphertext+tag
  const salt = packet.subarray(0, 16);
  const idLen = packet[20];
  assert.equal(idLen, 65);
  const asPublic = packet.subarray(21, 21 + idLen);
  const cipherAndTag = packet.subarray(21 + idLen);
  const ciphertext = cipherAndTag.subarray(0, cipherAndTag.length - 16);
  const tag = cipherAndTag.subarray(cipherAndTag.length - 16);

  const shared = browserEcdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  assert.equal(decrypted[decrypted.length - 1], 0x02, 'Final RFC 8291 delimiter byte must be 0x02');
  assert.equal(decrypted.subarray(0, decrypted.length - 1).toString('utf8'), originalMsg);
});

test('Upgrade #6: 1-Click Store Backup strips secrets by default, restores products, and clones into a new isolated store', () => {
  const srcId = 'test_bkp_src_' + Date.now();
  db.saveBusiness({
    id: srcId,
    name: 'Master Template Store',
    dataset: 'Official dataset v1',
    category: 'ELECTRONICS'
  });
  if (!db.data.tenantSettings) db.data.tenantSettings = {};
  db.data.tenantSettings[srcId] = {
    geminiApiKey: 'AIzaSySecretKeyShouldStrip',
    voiceProfile: 'Sulafat',
    metaCloudApi: { enabled: true, phoneNumberId: '555111', token: 'EAAG_SECRET_SHOULD_STRIP' }
  };
  db.addProduct({ businessId: srcId, name: 'Pro Wireless Earbuds', price: 6500, stock: 25 });

  const backup = db.exportStoreBackup(srcId, { includeSecrets: false });
  assert.equal(backup.schemaVersion, 'omnisix-store-backup-v1');
  assert.equal(backup.tenantSettings.geminiApiKey, undefined, 'Secrets must be stripped in safe store backup');
  assert.equal(backup.tenantSettings.metaCloudApi.token, undefined, 'Meta token must be stripped in safe store backup');
  assert.equal(backup.products.length, 1);

  const cloned = db.cloneStore(srcId, { newName: 'Cloned Branch Store', planTier: 'pro' });
  assert.ok(cloned.business && cloned.business.id !== srcId);
  assert.equal(cloned.business.dataset, 'Official dataset v1');
  const clonedProds = db.getProducts(cloned.business.id);
  assert.equal(clonedProds.length, 1);
  assert.equal(clonedProds[0].name, 'Pro Wireless Earbuds');
});

test('Upgrade #7: Pre-Compressed Brotli + Gzip Fast HTML Sender serves br/gzip from RAM and instant 304 on matching ETag', () => {
  const publicDir = path.join(__dirname, '..', 'public');
  const { sendFastHtml } = createFastHtmlSender(publicDir);

  function mockReqRes(headers = {}) {
    const resHeaders = {};
    let statusCode = 200;
    let bodyBuf = null;
    const req = { headers };
    const res = {
      setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
      getHeader(k) { return resHeaders[k.toLowerCase()]; },
      status(code) { statusCode = code; return this; },
      end(buf) { bodyBuf = buf || Buffer.alloc(0); return this; },
      sendFile() { throw new Error('Should serve from pre-compressed RAM cache, not fallback sendFile'); }
    };
    return { req, res, getResult: () => ({ statusCode, resHeaders, bodyBuf }) };
  }

  // 1. Cold Brotli hit
  const hit1 = mockReqRes({ 'accept-encoding': 'gzip, deflate, br' });
  sendFastHtml(hit1.req, hit1.res, 'portal.html');
  const r1 = hit1.getResult();
  assert.equal(r1.statusCode, 200);
  assert.equal(r1.resHeaders['content-encoding'], 'br');
  assert.ok(r1.resHeaders['etag']);
  const decompressed = zlib.brotliDecompressSync(r1.bodyBuf).toString('utf8');
  assert.match(decompressed, /OmniSix AI/);

  // 2. Repeat navigation with If-None-Match -> instant 304 Not Modified (0 bytes)
  const hit2 = mockReqRes({ 'accept-encoding': 'gzip, br', 'if-none-match': r1.resHeaders['etag'] });
  sendFastHtml(hit2.req, hit2.res, 'portal.html');
  const r2 = hit2.getResult();
  assert.equal(r2.statusCode, 304);
  assert.equal(r2.bodyBuf.length, 0);
});

test('AI Settings & Behavioral Persona changes take effect strictly in buildSystemPrompt & Voice Style sync', () => {
  const fs = require('node:fs');
  const { buildSystemPrompt } = require('../server.js');
  const bizId = 'test_persona_biz_' + Date.now();
  db.saveBusiness({ id: bizId, name: 'Royal Gem Boutique', dataset: 'Sapphire Ring - Rs. 95,000' });

  db.updateTenantSettings(bizId, {
    aiName: 'Kavindi Concierge',
    aiPersona: 'LUXURY_EXECUTIVE',
    voiceProfile: 'Aoede',
    voiceStyle: 'luxury_calm'
  });

  const luxPrompt = buildSystemPrompt(
    { businessId: bizId, storeName: 'Royal Gem Boutique', customerName: 'Dr. Silva' },
    'Sapphire Ring - Rs. 95,000',
    'si',
    'මිල කීයද?',
    'Sinhala'
  );
  assert.match(luxPrompt, /You are "Kavindi Concierge"/);
  assert.match(luxPrompt, /CONFIGURED AI PERSONA: LUXURY EXECUTIVE CONCIERGE/);
  assert.match(luxPrompt, /ඔබතුමාට/);

  db.updateTenantSettings(bizId, {
    aiName: 'Kasun Quick',
    aiPersona: 'DIRECT_CRISP'
  });
  const crispPrompt = buildSystemPrompt(
    { businessId: bizId, storeName: 'Royal Gem Boutique', customerName: 'Nimal' },
    'Sapphire Ring - Rs. 95,000',
    'en',
    'Price?',
    'English'
  );
  assert.match(crispPrompt, /You are "Kasun Quick"/);
  assert.match(crispPrompt, /CONFIGURED AI PERSONA: DIRECT & CRISP SPECIALIST/);
  assert.match(crispPrompt, /maximum 1–3 short sentences/);

  // Mobile scroll-trap & lag regression assertions
  const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'portal.html'), 'utf8');
  const whatziCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'whatzi_suite.css'), 'utf8');

  assert.ok(!adminHtml.includes('div[style*="max-width:880px"]'), 'Wildcard max-width scroll trap must be removed from admin.html');
  assert.ok(!portalHtml.includes('div[style*="max-width:880px"]'), 'Wildcard max-width scroll trap must be removed from portal.html');
  assert.ok(!whatziCss.includes('div[style*="max-width:880px"]'), 'Wildcard max-width scroll trap must be removed from whatzi_suite.css');
  assert.ok(adminHtml.includes('walkOncePerLang'), 'admin.html tab switch i18n must use cached walkOncePerLang');
  assert.ok(adminHtml.includes("currentTab !== 'agents'"), '3D agent canvas loop must pause when not on agents tab');
});

test('Deep Audit Fixes: Cross-tenant db.getChat phone collision isolation, biz.settings backup/restore secret preservation, and encrypted key decryption', () => {
  const { encryptSecret } = require('../securityHardening.js');
  const storeA = 'audit_store_a_' + Date.now();
  const storeB = 'audit_store_b_' + Date.now();
  db.saveBusiness({ id: storeA, name: 'Store Alpha' });
  db.saveBusiness({ id: storeB, name: 'Store Beta' });

  const sharedCustomerPhone = '94778889900';
  db.addChatMessage(sharedCustomerPhone, 'customer', 'Private inquiry to Store Alpha', 'Kasun', sharedCustomerPhone, storeA);

  // Store Beta must NOT receive Store Alpha's chat when looking up the same customer phone!
  const betaLookup = db.getChat(sharedCustomerPhone, storeB);
  assert.equal(betaLookup, undefined, 'db.getChat(phone, storeB) must never leak Store A chat');

  // Escalating or setting archetype for Store Beta before chat exists must not mutate Store Alpha's chat
  db.setChatEscalation(sharedCustomerPhone, true, 'Beta test', storeB);
  const alphaChat = db.getChat(sharedCustomerPhone, storeA);
  assert.equal(alphaChat.isEscalated, false, 'Store Beta escalation must not mutate Store Alpha chat');

  // Verify biz.settings (updateTenantSettings) backup strips secrets & restore preserves live encrypted keys
  const encGemini = encryptSecret('AIzaSyLiveEncryptedTenantKey12345');
  const encMeta = encryptSecret('EAAGLiveMetaToken12345');
  db.updateTenantSettings(storeA, {
    aiName: 'Alpha Concierge',
    aiPersona: 'LUXURY_EXECUTIVE',
    geminiApiKey: encGemini,
    geminiApiKeys: [encGemini],
    elevenlabsApiKey: encryptSecret('sk_eleven_secret'),
    azureTtsKey: encryptSecret('az_secret_123'),
    paymentGateway: { enabled: true, merchantId: '1211149', merchantSecret: encryptSecret('payhere_sec') },
    metaCloudApi: { enabled: true, phoneNumberId: '887766', token: encMeta }
  });

  const safeBkp = db.exportStoreBackup(storeA, { includeSecrets: false });
  assert.equal(safeBkp.tenantSettings.aiName, 'Alpha Concierge');
  assert.equal(safeBkp.tenantSettings.geminiApiKey, undefined);
  assert.equal(safeBkp.tenantSettings.elevenlabsApiKey, undefined);
  assert.equal(safeBkp.tenantSettings.azureTtsKey, undefined);
  assert.equal(safeBkp.tenantSettings.paymentGateway.merchantSecret, undefined);
  assert.equal(safeBkp.tenantSettings.metaCloudApi.token, undefined);

  // Modify storeA aiName, then restore safeBkp -> aiName restores AND live encrypted secrets remain intact!
  db.updateTenantSettings(storeA, { aiName: 'Temporary Name' });
  db.restoreStoreBackup(storeA, safeBkp, { mode: 'merge' });
  const restoredDecrypted = db.getTenantSettings(storeA);
  assert.equal(restoredDecrypted.aiName, 'Alpha Concierge');
  assert.equal(restoredDecrypted.geminiApiKey, 'AIzaSyLiveEncryptedTenantKey12345');
  assert.equal(restoredDecrypted.metaCloudApi.token, 'EAAGLiveMetaToken12345');
});


