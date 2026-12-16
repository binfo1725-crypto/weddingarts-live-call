const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');

test('Granular Delivery #1: Supports Courier/COD Only, Bank Deposit Only, Both, All OFF & manually edited delivery/bank details', () => {
  const dp = require(path.join(SERVER_DIR, 'deliveryPolicyHelper.js'));
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));

  const biz = { name: 'Lanka Shop', phone: '0771234567' };

  // 1. Courier / COD Only (Bank Deposit OFF)
  const codOnly = {
    isDeliveryDetailsEnabled: true,
    isCourierCodEnabled: true,
    isBankDepositEnabled: false,
    isDeliveryFeesVisible: true,
    isAddressCollectionEnabled: true,
    deliveryFeeColombo: 300,
    deliveryFeeSuburbs: 380,
    deliveryFeeOutstation: 480,
    deliveryPolicyText: 'Islandwide express courier 1-2 days',
    bankDepositDetails: 'BOC 123456'
  };
  assert.equal(dp.isDeliveryEnabled(codOnly), true);
  const codPrompt = dp.buildDeliveryEnabledPromptBlock(biz, codOnly);
  assert.match(codPrompt, /Courier \/ Cash on Delivery \(COD\): ENABLED/);
  assert.match(codPrompt, /Bank Deposit \/ Bank Transfer: DISABLED/);
  assert.match(codPrompt, /Islandwide express courier 1-2 days/);
  assert.match(codPrompt, /Colombo Rs\. 300/);
  assert.equal(codPrompt.includes('BOC 123456'), false, 'Bank details must NOT be injected when Bank Deposit is OFF');
  const codOrder = dp.buildQuickOrderReply(biz, codOnly, 'Singlish');
  assert.match(codOrder, /Courier Cash on Delivery \(COD\) magin pamanak/);
  assert.equal(codOrder.includes('BOC 123456'), false);

  // 2. Bank Deposit Only (Courier / COD OFF)
  const bankOnly = {
    isDeliveryDetailsEnabled: true,
    isCourierCodEnabled: false,
    isBankDepositEnabled: true,
    isAddressCollectionEnabled: false,
    bankDepositDetails: 'Commercial Bank - 8001122334 - Lanka Shop',
    customDeliveryNote: 'Send bank slip to confirm'
  };
  assert.equal(dp.isDeliveryEnabled(bankOnly), true);
  const bankPrompt = dp.buildDeliveryEnabledPromptBlock(biz, bankOnly);
  assert.match(bankPrompt, /Courier \/ Cash on Delivery \(COD\): DISABLED/);
  assert.match(bankPrompt, /Bank Deposit \/ Bank Transfer: ENABLED/);
  assert.match(bankPrompt, /Commercial Bank - 8001122334 - Lanka Shop/);
  assert.match(bankPrompt, /Send bank slip to confirm/);
  const bankOrder = dp.buildQuickOrderReply(biz, bankOnly, 'English');
  assert.match(bankOrder, /Bank Deposit \/ Transfer only/);
  assert.match(bankOrder, /Commercial Bank - 8001122334/);
  assert.equal(bankOrder.includes('Delivery Address'), false, 'Address prompt must be hidden when address collection is OFF');

  // 3. Both Courier & Bank OFF -> behaves as delivery disabled (Owner referral)
  assert.equal(dp.isDeliveryEnabled({ isDeliveryDetailsEnabled: true, isCourierCodEnabled: false, isBankDepositEnabled: false }), false);

  // 4. Security sanitizer preserves all new manual editable delivery fields
  const clean = sec.sanitizeSettingsUpdate(bankOnly, {});
  assert.equal(clean.isCourierCodEnabled, false);
  assert.equal(clean.isBankDepositEnabled, true);
  assert.equal(clean.isAddressCollectionEnabled, false);
  assert.equal(clean.bankDepositDetails, 'Commercial Bank - 8001122334 - Lanka Shop');
  assert.equal(clean.customDeliveryNote, 'Send bank slip to confirm');
});

test('Granular Delivery #2: delivery-settings-ui.js compiles cleanly & is wired into Admin and Portal HTML', () => {
  const uiSrc = fs.readFileSync(path.join(SERVER_DIR, 'public', 'delivery-settings-ui.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(uiSrc), 'public/delivery-settings-ui.js must compile cleanly');
  assert.ok(uiSrc.includes('setting-courier-cod-enabled'));
  assert.ok(uiSrc.includes('setting-bank-deposit-enabled'));
  assert.ok(uiSrc.includes('setting-delivery-policy-text'));
  assert.ok(uiSrc.includes('setting-bank-deposit-details'));

  for (const page of ['admin.html', 'portal.html']) {
    const html = fs.readFileSync(path.join(SERVER_DIR, 'public', page), 'utf8');
    assert.ok(html.includes('delivery-settings-editor-root'), `${page} must include delivery-settings-editor-root`);
    assert.ok(html.includes('/delivery-settings-ui.js'), `${page} must load delivery-settings-ui.js`);
    assert.ok(html.includes('populateDeliverySettingsUI'), `${page} must call populateDeliverySettingsUI`);
    assert.ok(html.includes('collectDeliverySettingsPayload'), `${page} must call collectDeliverySettingsPayload`);
  }
});

test('Granular Delivery #3: Interleaved multi-key rotation tries Key #2 immediately on Key #1 failure & anti-repeat fallback answers catalog questions', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const { getGeminiReply, clearAllKeyCooldownsForKey, keyPreferredModel } = require(path.join(SERVER_DIR, 'server.js'));

  const origFetch = global.fetch;
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevBiz = JSON.parse(JSON.stringify(db.data.businesses || []));
  const prevLic = JSON.parse(JSON.stringify(db.data.licenses || []));
  const prevProd = JSON.parse(JSON.stringify(db.data.products || []));
  const prevTenant = JSON.parse(JSON.stringify(db.data.tenantSettings || {}));

  const k1 = 'AIzaSyInterleaveKeyOne111111111';
  const k2 = 'AIzaSyInterleaveKeyTwo222222222';
  const attemptedKeysOrder = [];

  try {
    clearAllKeyCooldownsForKey(k1);
    clearAllKeyCooldownsForKey(k2);
    keyPreferredModel.delete(k1);
    keyPreferredModel.delete(k2);

    db.saveBusiness({
      id: 'interleave_biz',
      name: 'Interleave Store',
      phone: '0779998888',
      dataset: 'Starter Plan Rs. 1,900\nPro Plan Rs. 2,900',
      subscriptionPlan: 'enterprise',
      subscriptionStatus: 'active'
    });
    if (!Array.isArray(db.data.licenses)) db.data.licenses = [];
    db.data.licenses.push({
      id: 'lic_interleave',
      key: 'KEY-INTERLEAVE-1',
      businessId: 'interleave_biz',
      plan: 'enterprise',
      planTier: 'enterprise',
      status: 'Active',
      isActive: true,
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString()
    });
    db.updateTenantSettings('interleave_biz', { geminiApiKeys: [k1, k2] });

    // Key #1 fails with 429; Key #2 succeeds on its very first attempt (interleaved round 0!)
    global.fetch = async (_url, opts) => {
      const k = opts?.headers?.['x-goog-api-key'] || '';
      attemptedKeysOrder.push(k);
      if (k === k1) {
        return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'RPM limit' } }), { status: 429 });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Starter Plan eka Rs. 1,900 wenawa!' }] }, finishReason: 'STOP' }]
      }), { status: 200 });
    };

    const sess = {
      businessId: 'interleave_biz',
      storeName: 'Interleave Store',
      customerName: 'Nimal',
      customerPhone: '94771234567',
      apiKeys: [k1, k2],
      history: []
    };

    const reply = await getGeminiReply('Price kiyada?', sess);
    assert.match(reply, /1,900/);
    assert.ok(attemptedKeysOrder.length <= 2, `Interleaved rotation must switch to healthy Key #2 immediately (took ${attemptedKeysOrder.length} calls)`);

    // Now simulate ALL keys failing -> must give dataset-aware reply for "Monada thiyenne" and NEVER repeat same generic message twice!
    global.fetch = async () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'All busy' } }), { status: 429 });
    const catFallback = await getGeminiReply('Monada thiyenne', sess);
    assert.match(catFallback, /1,900|Starter Plan/i, 'Fallback for "Monada thiyenne" must return real dataset/catalog info');

    const generic1 = await getGeminiReply('hi there', sess);
    const generic2 = await getGeminiReply('hello again', sess);
    assert.notEqual(generic1.trim(), generic2.trim(), 'Fallback must never repeat the exact same static message twice in a row');
  } finally {
    global.fetch = origFetch;
    clearAllKeyCooldownsForKey(k1);
    clearAllKeyCooldownsForKey(k2);
    keyPreferredModel.delete(k1);
    keyPreferredModel.delete(k2);
    db.data.businesses = prevBiz;
    db.data.licenses = prevLic;
    db.data.products = prevProd;
    db.data.tenantSettings = prevTenant;
    db.save = origSave;
  }
});
