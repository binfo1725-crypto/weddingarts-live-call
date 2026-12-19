const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WAMessageStubType } = require('@whiskeysockets/baileys');

const SERVER_DIR = path.resolve(__dirname, '..');

test('WhatsApp Resilience #1: CIPHERTEXT stubs do not blacklist msgId so Signal-retried/PDO new-contact messages still get replied', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;

  const prevChats = JSON.parse(JSON.stringify(db.data.chats || []));
  const prevLeads = JSON.parse(JSON.stringify(db.data.leads || []));
  const prevBatch = db.data.brainConfig ? JSON.parse(JSON.stringify(db.data.brainConfig)) : undefined;
  const origAi = waManager.aiReplyHandler;
  const origOrder = waManager.orderCheckHandler;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-cipher-'));
  const sess = new WhatsAppAccountSession('wa_res_test', 'Resilience Line', tmpDir, waManager, null);
  sess.connected = true;
  const sentPayloads = [];
  sess.sock = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, payload) => {
      sentPayloads.push({ jid, payload });
      return { key: { id: 'out_1', remoteJid: jid }, message: { conversation: payload.text || '' } };
    }
  };

  try {
    db.data.brainConfig = { ...(db.data.brainConfig || {}), waBatchWindowMs: 0 };
    db.data.settings = { ...(db.data.settings || {}), voiceReplyMode: 'auto' };
    const msgId = 'NEW_CONTACT_MSG_' + Date.now();
    const remoteJid = '94779998877@s.whatsapp.net';

    let aiCalls = 0;
    waManager.aiReplyHandler = async (text) => {
      aiCalls += 1;
      return `AI Reply (${aiCalls}): ${text}`;
    };
    waManager.orderCheckHandler = () => {};

    // 1. Initial CIPHERTEXT stub arrives (no decrypted message yet) -> must return cleanly WITHOUT blacklisting msgId
    await sess._processSingleIncomingMessage({
      key: { remoteJid, fromMe: false, id: msgId },
      messageStubType: WAMessageStubType.CIPHERTEXT
    });
    assert.equal(waManager.isMessageProcessed(msgId), false, 'CIPHERTEXT stub must NOT mark msgId as processed');
    assert.equal(aiCalls, 0);

    // 2. Retry/PDO decrypted message arrives with SAME msgId -> must be processed & replied to!
    await sess._processSingleIncomingMessage({
      key: { remoteJid, fromMe: false, id: msgId },
      pushName: 'New Customer',
      message: { conversation: 'Price kiyada?' },
      messageTimestamp: Math.floor(Date.now() / 1000)
    });
    assert.equal(waManager.isMessageProcessed(msgId), true, 'Decrypted message must now mark msgId processed');
    assert.equal(aiCalls, 1);
    assert.equal(sentPayloads.length, 1);
    assert.match(sentPayloads[0].payload.text, /AI Reply \(1\): Price kiyada\?/);

    // 3. Replayed identical decrypted message -> must be deduplicated cleanly!
    await sess._processSingleIncomingMessage({
      key: { remoteJid, fromMe: false, id: msgId },
      pushName: 'New Customer',
      message: { conversation: 'Price kiyada?' },
      messageTimestamp: Math.floor(Date.now() / 1000)
    });
    assert.equal(aiCalls, 1, 'Duplicate replay after successful decrypt must be skipped');
  } finally {
    sess.destroyCachesAndTimers();
    waManager.aiReplyHandler = origAi;
    waManager.orderCheckHandler = origOrder;
    db.data.chats = prevChats;
    db.data.leads = prevLeads;
    if (prevBatch === undefined) delete db.data.brainConfig;
    else db.data.brainConfig = prevBatch;
    db.save();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WhatsApp Resilience #2: High-load AsyncSemaphore + runWithCapacity bounds concurrency & preserves per-customer order for 120 bursts', async () => {
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { AsyncSemaphore } = waManager;

  const sem = new AsyncSemaphore(6);
  let active = 0;
  let peak = 0;
  let done = 0;

  await Promise.all(
    Array.from({ length: 120 }, (_, i) =>
      sem.run(async () => {
        active += 1;
        if (active > peak) peak = active;
        await new Promise(r => setTimeout(r, (i % 3) + 2));
        active -= 1;
        done += 1;
      })
    )
  );
  assert.equal(done, 120);
  assert.ok(peak <= 6, `Peak concurrency ${peak} must stay <= 6`);

  // Verify same-customer FIFO ordering
  const order = [];
  await Promise.all([1, 2, 3, 4, 5].map(n =>
    waManager.runWithCapacity('94770001122', async () => {
      await new Promise(r => setTimeout(r, (6 - n) * 4));
      order.push(n);
    })
  ));
  assert.deepEqual(order, [1, 2, 3, 4, 5], 'Same customer turns must run strictly in arrival order');
});

test('WhatsApp Resilience #3: SimpleTtlCache handles set/get/del/TTL expiry/eviction cleanly for retry caches', async () => {
  const { SimpleTtlCache } = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const cache = new SimpleTtlCache({ ttlMs: 500, maxSize: 3 });
  try {
    cache.set('k1', 1);
    cache.set('k2', 2);
    cache.set('k3', 3);
    assert.equal(cache.get('k1'), 1);
    cache.set('k4', 4); // Evicts oldest k1 when cap is 3
    assert.equal(cache.get('k1'), undefined);
    assert.equal(cache.get('k4'), 4);

    cache.del('k2');
    assert.equal(cache.get('k2'), undefined);

    cache.set('short', 'abc', 0.05);
    await new Promise(r => setTimeout(r, 80));
    assert.equal(cache.get('short'), undefined);

    cache.flushAll();
    assert.equal(cache.get('k3'), undefined);
  } finally {
    cache.destroy();
  }
});

test('WhatsApp Resilience #4: sendWithJidFallback resolves @lid -> @s.whatsapp.net and retries after assertSessions on MAC/session error', async () => {
  const { WhatsAppAccountSession } = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-lid-'));
  const sess = new WhatsAppAccountSession('wa_lid_test', 'LID Test', tmpDir, waManager, null);
  sess.connected = true;

  try {
    let assertCalledWith = null;
    let attempt = 0;
    const prevMinGap = process.env.MIN_WA_SEND_GAP_MS;
    process.env.MIN_WA_SEND_GAP_MS = '10';

    sess.sock = {
      signalRepository: {
        lidMapping: {
          getPNForLID: async (lid) => (lid === '998877665544332@lid' ? '94771234567@s.whatsapp.net' : null)
        }
      },
      assertSessions: async (jids) => {
        assertCalledWith = jids;
      },
      sendMessage: async (jid, payload) => {
        attempt += 1;
        if (attempt === 1) throw new Error('Bad MAC');
        if (jid === '94771234567@s.whatsapp.net') {
          return { key: { id: 'sent_pn', remoteJid: jid }, message: payload };
        }
        throw new Error('No session on LID');
      }
    };

    const res = await sess.sendWithJidFallback('998877665544332@lid', async () => ({ text: 'Hello new contact!' }));
    assert.equal(res.ok, true);
    assert.equal(res.jid, '94771234567@s.whatsapp.net');
    assert.deepEqual(assertCalledWith, ['998877665544332@lid']);

    if (prevMinGap === undefined) delete process.env.MIN_WA_SEND_GAP_MS;
    else process.env.MIN_WA_SEND_GAP_MS = prevMinGap;
  } finally {
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WhatsApp Resilience #5: backupBaileysAuthToMongo performs incremental mtime writes and prunes consumed pre-keys', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-auth-'));

  const prevCol = db.mongoBaileysCol;
  const prevConn = db.isMongoConnected;

  const docs = new Map();
  let bulkCalls = 0;
  let lastBulkCount = 0;

  db.isMongoConnected = true;
  db.mongoBaileysCol = {
    bulkWrite: async (ops) => {
      bulkCalls += 1;
      lastBulkCount = ops.length;
      for (const op of ops) {
        const key = op.updateOne.filter._id;
        docs.set(key, op.updateOne.update.$set);
      }
    },
    deleteMany: async (query) => {
      if (query.filename && Array.isArray(query.filename.$nin)) {
        const keep = new Set(query.filename.$nin);
        for (const [k, v] of docs.entries()) {
          if (v.accountId === query.accountId && !keep.has(v.filename)) {
            docs.delete(k);
          }
        }
      }
    }
  };

  try {
    fs.writeFileSync(path.join(tmpDir, 'creds.json'), '{"me":{"id":"123"}}');
    fs.writeFileSync(path.join(tmpDir, 'pre-key-1.json'), '{"id":1}');
    fs.writeFileSync(path.join(tmpDir, 'pre-key-2.json'), '{"id":2}');

    await db.backupBaileysAuthToMongo('test_inc_acc', tmpDir);
    assert.equal(bulkCalls, 1);
    assert.equal(lastBulkCount, 3);
    assert.equal(docs.size, 3);

    // Second backup with NO file changes must skip all reads/writes (0 bulkWrite calls)
    await db.backupBaileysAuthToMongo('test_inc_acc', tmpDir);
    assert.equal(bulkCalls, 1, 'Unchanged auth files must not trigger redundant MongoDB bulkWrite');

    // Simulate Baileys consuming & deleting pre-key-1.json -> stale key must be pruned from Mongo!
    fs.unlinkSync(path.join(tmpDir, 'pre-key-1.json'));
    await db.backupBaileysAuthToMongo('test_inc_acc', tmpDir);
    assert.equal(docs.has('test_inc_acc:pre-key-1.json'), false, 'Deleted pre-key must be pruned from MongoDB');
    assert.equal(docs.has('test_inc_acc:creds.json'), true);
    assert.equal(docs.has('test_inc_acc:pre-key-2.json'), true);
  } finally {
    db.mongoBaileysCol = prevCol;
    db.isMongoConnected = prevConn;
    if (db._authBackupMtimes) {
      for (const k of db._authBackupMtimes.keys()) {
        if (k.startsWith('test_inc_acc:')) db._authBackupMtimes.delete(k);
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WhatsApp Resilience #6: 3-Day Free Trial unlocks Enterprise VIP features, upgrades legacy TRIAL stores, and allows >1MB product creation', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevDataSnapshot = JSON.parse(JSON.stringify(db.data));

  const { app } = require(path.join(SERVER_DIR, 'server.js'));
  let srv;
  try {
    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // 1. Register a fresh 3-Day Free Trial -> must unlock Enterprise VIP features
    const uniqPhone = '076' + String(Date.now()).slice(-7);
    const ftRes = await fetch(`${base}/api/auth/free-trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientName: 'VIP Trial Store', clientPhone: uniqPhone })
    });
    assert.equal(ftRes.status, 200);
    const ftData = await ftRes.json();
    assert.equal(ftData.ok, true);
    assert.equal(ftData.license.plan, 'TRIAL');
    assert.equal(ftData.license.planTier, 'enterprise');

    const trialKey = ftData.license.key;

    // 2. License login + portal signup -> overview confirms enterprise limits
    const licRes = await fetch(`${base}/api/auth/license-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: trialKey })
    });
    assert.equal(licRes.status, 200);
    const licData = await licRes.json();
    assert.equal(licData.ok, true);
    assert.equal(licData.business.subscriptionPlan, 'enterprise');

    const setupRes = await fetch(`${base}/api/portal/setup-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: trialKey,
        ownerName: 'Trial Owner',
        username: 'vip_trial_' + String(Date.now()).slice(-5),
        password: 'TrialPassword123!'
      })
    });
    assert.equal(setupRes.status, 200);
    const setupData = await setupRes.json();
    assert.equal(setupData.ok, true);
    const ownerToken = setupData.token;

    const overviewRes = await fetch(`${base}/api/portal/store`, {
      headers: { 'x-staff-token': ownerToken }
    });
    assert.equal(overviewRes.status, 200);
    const overviewData = await overviewRes.json();
    assert.equal(overviewData.subscription.active, true);
    assert.equal(overviewData.subscription.planTier, 'enterprise');
    const plansRes = await fetch(`${base}/api/subscription/plans`, {
      headers: { 'x-staff-token': ownerToken }
    });
    assert.equal(plansRes.status, 200);
    const plansData = await plansRes.json();
    assert.equal(plansData.activePlan.id, 'enterprise');
    assert.equal(plansData.activePlan.limits.liveCalls, true);
    assert.equal(plansData.activePlan.limits.voiceNotes, true);
    assert.equal(plansData.activePlan.limits.products, 1000);

    // 3. Add product with >1.2MB multi-image payload -> succeeds cleanly (no 1MB 413 crash)
    const bigImg = 'data:image/jpeg;base64,' + 'A'.repeat(450000);
    const addProdRes = await fetch(`${base}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': ownerToken
      },
      body: JSON.stringify({
        name: 'VIP Trial Diamond Pack',
        category: '',
        price: 14500,
        description: 'Full trial product test',
        images: [bigImg, bigImg, bigImg],
        imageUrl: bigImg
      })
    });
    assert.equal(addProdRes.status, 200);
    const addProdData = await addProdRes.json();
    assert.equal(addProdData.ok, true);
    assert.ok(addProdData.product && addProdData.product.id);

    // 4. Legacy TRIAL store stuck on starter auto-upgrades to enterprise on license-login
    const legacyKey = 'OMNI-LEGACY-TRIAL-9999';
    const legacyBizId = 'biz_legacy_trial_vip';
    db.data.businesses.push({
      id: legacyBizId,
      name: 'Legacy Trial Shop',
      plan: 'TRIAL',
      subscriptionPlan: 'starter',
      licenseKey: legacyKey,
      isTrial: true
    });
    db.data.licenses.push({
      id: 'lic_legacy_trial',
      key: legacyKey,
      clientName: 'Legacy Trial Shop',
      plan: 'TRIAL',
      businessId: legacyBizId,
      isActive: true,
      expiresAt: new Date(Date.now() + 2 * 86400000).toISOString()
    });
    const legLoginRes = await fetch(`${base}/api/auth/license-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: legacyKey })
    });
    assert.equal(legLoginRes.status, 200);
    const legLoginData = await legLoginRes.json();
    assert.equal(legLoginData.business.subscriptionPlan, 'enterprise');
    const subCheck = db.isBusinessSubscriptionActive(legacyBizId);
    assert.equal(subCheck.planTier, 'enterprise');
    assert.equal(db.SUBSCRIPTION_PLANS[subCheck.planTier].limits.liveCalls, true);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevDataSnapshot);
    db.save = origSave;
  }
});

test('WhatsApp Resilience #7: Tenant /api/chats/reply ignores stale default accountId, fails over to store WA line, and flags offline WA failures', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevDataSnapshot = JSON.parse(JSON.stringify(db.data));

  const { app } = require(path.join(SERVER_DIR, 'server.js'));
  const bizId = 'biz_inbox_wa_fix';
  const ownAccId = `wa_${bizId}`;
  const defaultAcc = waManager.sessions.get('default');
  const prevOwnSess = waManager.sessions.get(ownAccId);
  let srv;

  try {
    db.data.businesses.push({
      id: bizId,
      name: 'Inbox Fix Trial Store',
      plan: 'TRIAL',
      planTier: 'enterprise',
      isTrial: true
    });
    const staffUsername = 'inbox_fix_owner_' + String(Date.now()).slice(-4);
    db.addStaff({
      id: 'stf_inbox_fix',
      name: 'Store Owner',
      username: staffUsername,
      password: 'InboxPassword123!',
      role: 'admin',
      businessId: bizId
    });

    const targetPhone = '94771112233';
    db.addChatMessage(targetPhone, 'customer', 'Hi price?', 'Inbox Customer', targetPhone, bizId, {
      accountId: 'default',
      remoteJidAlt: '94771112233@s.whatsapp.net'
    });
    const chatId = targetPhone;

    // Register ONLY the store's own WA session (connected) — even if caller sends accountId:'default'
    let sentTargets = [];
    waManager.sessions.set(ownAccId, {
      accountId: ownAccId,
      businessId: bizId,
      connected: true,
      sendTextMessage: async (toPhone, text) => {
        sentTargets.push({ acc: ownAccId, toPhone, text });
        return { ok: true, id: 'msg_store_delivered' };
      }
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const staffLoginRes = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: staffUsername, password: 'InboxPassword123!' })
    });
    assert.equal(staffLoginRes.status, 200);
    const { token: sessionToken } = await staffLoginRes.json();
    assert.ok(sessionToken);

    // 1. Caller sends accountId: 'default' (legacy bug) -> tenant must route to store's wa_<bizId> and succeed
    const replyRes1 = await fetch(`${base}/api/chats/reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': sessionToken
      },
      body: JSON.stringify({ chatId, text: 'Hello from Trial Store!', accountId: 'default' })
    });
    assert.equal(replyRes1.status, 200);
    const replyData1 = await replyRes1.json();
    assert.equal(replyData1.ok, true);
    assert.equal(replyData1.whatsappDelivered, true);
    assert.equal(sentTargets.length, 1);
    assert.equal(sentTargets[0].acc, ownAccId);

    // 2. When store's own WA session goes offline (even if Super Admin default exists), must NOT leak to default and must return whatsappDelivered:false
    waManager.sessions.set(ownAccId, {
      accountId: ownAccId,
      businessId: bizId,
      connected: false,
      sendTextMessage: async () => ({ ok: false, error: 'Store WhatsApp disconnected' })
    });
    if (defaultAcc) {
      // keep existing default intact without mutating
    }
    const replyRes2 = await fetch(`${base}/api/chats/reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': sessionToken
      },
      body: JSON.stringify({ chatId, text: 'Offline test message', accountId: 'default' })
    });
    assert.equal(replyRes2.status, 200);
    const replyData2 = await replyRes2.json();
    assert.equal(replyData2.ok, true);
    assert.equal(replyData2.whatsappDelivered, false);
    assert.ok(replyData2.whatsappError && replyData2.whatsappError.length > 0);
  } finally {
    if (prevOwnSess) waManager.sessions.set(ownAccId, prevOwnSess);
    else waManager.sessions.delete(ownAccId);
    if (srv) await new Promise(resolve => srv.close(resolve));
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevDataSnapshot);
    db.save = origSave;
  }
});

test('WhatsApp Resilience #8: Auto-reply recovers from AI error and clears composing (typing...) indicator cleanly', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevDataSnapshot = JSON.parse(JSON.stringify(db.data));
  const origAi = waManager.aiReplyHandler;
  const origOrder = waManager.orderCheckHandler;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-typing-'));
  const sess = new WhatsAppAccountSession('wa_typing_test', 'Typing Recover Line', tmpDir, waManager, null);
  sess.connected = true;

  const presenceUpdates = [];
  const sentMessages = [];
  sess.sock = {
    sendPresenceUpdate: async (state, jid) => {
      presenceUpdates.push({ state, jid });
    },
    sendMessage: async (jid, payload) => {
      sentMessages.push({ jid, payload });
      return { key: { id: 'fallback_msg_1', remoteJid: jid }, message: { conversation: payload.text || '' } };
    }
  };

  try {
    db.data.brainConfig = { ...(db.data.brainConfig || {}), waBatchWindowMs: 0 };
    db.data.settings = { ...(db.data.settings || {}), voiceReplyMode: 'auto' };
    waManager.aiReplyHandler = async () => {
      throw new Error('Simulated Gemini timeout');
    };
    waManager.orderCheckHandler = () => {};

    await sess._processSingleIncomingMessage({
      key: { remoteJid: '94775554433@s.whatsapp.net', fromMe: false, id: 'TYPING_TEST_' + Date.now() },
      pushName: 'Typing Test Customer',
      message: { conversation: 'Details ewanna puluwanda?' },
      messageTimestamp: Math.floor(Date.now() / 1000)
    });

    const states = presenceUpdates.map(p => p.state);
    assert.ok(states.includes('composing'), 'Should send composing indicator before generating reply');
    assert.ok(states.includes('paused'), 'Must ALWAYS clear typing indicator with paused even on AI error');
    assert.equal(states[states.length - 1], 'paused');
    assert.ok(sentMessages.length >= 1, 'Must deliver fallback reply so customer is not left waiting after typing...');
    assert.ok(sentMessages[0].payload.text && sentMessages[0].payload.text.length > 0);
  } finally {
    waManager.aiReplyHandler = origAi;
    waManager.orderCheckHandler = origOrder;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevDataSnapshot);
    db.save = origSave;
  }
});

test('WhatsApp Resilience #9: Scoped media (voice/image/doc) never leaks across stores & /api/chats/send-media persists delivery status', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevDataSnapshot = JSON.parse(JSON.stringify(db.data));

  const prevDefault = waManager.sessions.get('default');
  const prevStoreB = waManager.sessions.get('wa_store_b_iso');
  const prevStoreA2 = waManager.sessions.get('acc_store_a_2');
  const createdMediaIds = [];
  let srv;

  try {
    let defaultCalls = 0;
    let storeBCalls = 0;
    let storeA2Calls = 0;

    waManager.sessions.set('default', {
      id: 'default',
      businessId: 'weddingarts',
      connected: true,
      sendVoiceMessage: async () => { defaultCalls += 1; return { ok: true }; },
      sendImageMessage: async () => { defaultCalls += 1; return { ok: true }; },
      sendDocumentMessage: async () => { defaultCalls += 1; return { ok: true }; }
    });
    waManager.sessions.set('wa_store_b_iso', {
      id: 'wa_store_b_iso',
      businessId: 'store_b_iso',
      connected: true,
      sendVoiceMessage: async () => { storeBCalls += 1; return { ok: true }; },
      sendImageMessage: async () => { storeBCalls += 1; return { ok: true }; },
      sendDocumentMessage: async () => { storeBCalls += 1; return { ok: true }; }
    });

    const dummyBuf = Buffer.from('OggS_fake_opus_payload');

    // 1. Store A has NO connected session -> MUST NOT leak to default or store_b_iso!
    const vFail = await waManager.sendVoiceMessage('94770001122', dummyBuf, 'wa_store_a_iso', true, 'audio/ogg; codecs=opus', null, { businessId: 'store_a_iso' });
    const iFail = await waManager.sendImageMessage('94770001122', dummyBuf, 'wa_store_a_iso', 'hi', { businessId: 'store_a_iso' });
    const dFail = await waManager.sendDocumentMessage('94770001122', dummyBuf, 'inv.pdf', '', 'wa_store_a_iso', { businessId: 'store_a_iso' });
    assert.equal(vFail.ok, false);
    assert.equal(iFail.ok, false);
    assert.equal(dFail.ok, false);
    assert.equal(defaultCalls, 0, 'Must NEVER leak media to default line');
    assert.equal(storeBCalls, 0, 'Must NEVER leak media to another store line');

    // 2. When Store A has secondary connected session acc_store_a_2 -> fails over to Store A line cleanly!
    waManager.sessions.set('acc_store_a_2', {
      id: 'acc_store_a_2',
      businessId: 'store_a_iso',
      connected: true,
      sendVoiceMessage: async () => {
        storeA2Calls += 1;
        return { ok: true, id: 'v_a2', mimeType: 'audio/ogg; codecs=opus', preparedBuffer: dummyBuf };
      },
      sendImageMessage: async () => { storeA2Calls += 1; return { ok: true, id: 'i_a2' }; },
      sendDocumentMessage: async () => { storeA2Calls += 1; return { ok: true, id: 'd_a2' }; }
    });

    const vOk = await waManager.sendVoiceMessage('94770001122', dummyBuf, 'wa_store_a_iso', true, 'audio/ogg; codecs=opus', null, { businessId: 'store_a_iso' });
    const iOk = await waManager.sendImageMessage('94770001122', dummyBuf, 'wa_store_a_iso', 'hi', { businessId: 'store_a_iso' });
    const dOk = await waManager.sendDocumentMessage('94770001122', dummyBuf, 'inv.pdf', '', 'wa_store_a_iso', { businessId: 'store_a_iso' });
    assert.equal(vOk.ok, true);
    assert.equal(iOk.ok, true);
    assert.equal(dOk.ok, true);
    assert.equal(storeA2Calls, 3);
    assert.equal(defaultCalls, 0);

    // 3. HTTP /api/chats/send-media persists whatsappDelivered & whatsappError cleanly
    db.saveBusiness({ id: 'store_a_iso', name: 'Store A Voice', subscriptionPlan: 'enterprise' });
    const staffUsername = 'voice_iso_owner_' + String(Date.now()).slice(-4);
    db.addStaff({
      id: 'stf_voice_iso',
      name: 'Voice Owner',
      username: staffUsername,
      password: 'VoicePassword123!',
      role: 'admin',
      businessId: 'store_a_iso'
    });
    db.addChatMessage('94778889900', 'customer', 'Send voice', 'Voice Cust', '94778889900', 'store_a_iso', { accountId: 'default' });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const loginRes = await fetch(`${base}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.120' },
      body: JSON.stringify({ username: staffUsername, password: 'VoicePassword123!' })
    });
    const { token } = await loginRes.json();

    const mediaRes = await fetch(`${base}/api/chats/send-media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-staff-token': token },
      body: JSON.stringify({
        chatId: '94778889900',
        accountId: 'default',
        mediaType: 'audio',
        base64Data: 'data:audio/webm;base64,' + dummyBuf.toString('base64'),
        mimeType: 'audio/webm'
      })
    });
    assert.equal(mediaRes.status, 200);
    const mediaData = await mediaRes.json();
    assert.equal(mediaData.ok, true);
    assert.equal(mediaData.whatsappDelivered, true);

    const savedChat = db.getChat('94778889900');
    const lastMsg = savedChat.messages[savedChat.messages.length - 1];
    assert.equal(lastMsg.whatsappDelivered, true);
    assert.equal(lastMsg.mimeType, 'audio/ogg; codecs=opus');
    if (lastMsg.mediaUrl && lastMsg.mediaUrl.startsWith('/api/media/')) {
      createdMediaIds.push(lastMsg.mediaUrl.split('/').pop());
    }
  } finally {
    if (prevDefault) waManager.sessions.set('default', prevDefault);
    else waManager.sessions.delete('default');
    if (prevStoreB) waManager.sessions.set('wa_store_b_iso', prevStoreB);
    else waManager.sessions.delete('wa_store_b_iso');
    if (prevStoreA2) waManager.sessions.set('acc_store_a_2', prevStoreA2);
    else waManager.sessions.delete('acc_store_a_2');
    for (const id of createdMediaIds) {
      for (const ext of ['.bin', '.json']) {
        try { fs.unlinkSync(path.join(SERVER_DIR, 'data', 'media', `${id}${ext}`)); } catch (_) {}
      }
    }
    if (srv) await new Promise(resolve => srv.close(resolve));
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevDataSnapshot);
    db.save = origSave;
  }
});

test('WhatsApp Resilience #10: Customer-language matching propagates to AI & TTS voice synthesis and Azure/Cache selection', async () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;

  // 1. selectAzureVoice chooses natural voice for Singlish, Tanglish, and English
  assert.equal(voiceEngine.selectAzureVoice('Rs 2500 wenawa', {}, 'Singlish'), 'si-LK-ThiliniNeural');
  assert.equal(voiceEngine.selectAzureVoice('Evlo price?', {}, 'Tanglish'), 'ta-LK-SaranyaNeural');
  assert.equal(voiceEngine.selectAzureVoice('Hello price?', {}, 'English'), 'en-US-JennyNeural');
  assert.equal(voiceEngine.selectAzureVoice('රුපියල් 2500', {}, ''), 'si-LK-ThiliniNeural');
  assert.equal(voiceEngine.selectAzureVoice('ரூபாய் 2500', {}, ''), 'ta-LK-SaranyaNeural');

  // 2. buildTtsCacheKey isolates language codes while preserving backwards-compatible default key
  const compatKey = voiceEngine.buildTtsCacheKey('Hello there', 'Leda', 'gemini_first');
  const enKey = voiceEngine.buildTtsCacheKey('Hello there', 'Leda', 'gemini_first', 'en');
  const siKey = voiceEngine.buildTtsCacheKey('Hello there', 'Leda', 'gemini_first', 'si');
  const taKey = voiceEngine.buildTtsCacheKey('Hello there', 'Leda', 'gemini_first', 'ta');
  assert.notEqual(enKey, siKey);
  assert.notEqual(siKey, taKey);
  assert.notEqual(compatKey, enKey);
  assert.equal(compatKey, voiceEngine.buildTtsCacheKey('Hello there', 'Leda', 'gemini_first'));

  // 3. _processSingleIncomingMessage forwards exact customer language (English, Tamil, Sinhala/Singlish) to voiceSynthesizeHandler
  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevDataSnapshot = JSON.parse(JSON.stringify(db.data));
  const origAi = waManager.aiReplyHandler;
  const origVoice = waManager.voiceSynthesizeHandler;
  const origOrder = waManager.orderCheckHandler;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-lang-voice-'));
  const sess = new WhatsAppAccountSession('wa_lang_voice_test', 'Lang Voice Line', tmpDir, waManager, null);
  sess.connected = true;
  sess.sock = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, payload) => ({ key: { id: 'lv_' + Date.now(), remoteJid: jid }, message: payload })
  };

  try {
    db.data.brainConfig = { ...(db.data.brainConfig || {}), waBatchWindowMs: 0 };
    db.data.settings = { ...(db.data.settings || {}), voiceReplyMode: 'auto' };
    db.data.settings = { ...(db.data.settings || {}), voiceReplyMode: 'always' };

    const capturedVoiceLangs = [];
    const capturedSessLangs = [];
    waManager.aiReplyHandler = async (_txt, s) => {
      capturedSessLangs.push(s.customerLang);
      if (s.customerLang === 'English') return 'The price is 2,500 Rupees.';
      if (s.customerLang === 'Tamil') return 'இதன் விலை 2,500 ரூபாய் ஆகும்.';
      return 'මෙහි මිල රුපියල් 2,500 ක් වෙනවා.';
    };
    waManager.voiceSynthesizeHandler = async (_text, _voice, _keys, _settings, targetLang) => {
      capturedVoiceLangs.push(targetLang);
      return {
        audioBase64: Buffer.from('OggS_test_audio_frame').toString('base64'),
        mimeType: 'audio/ogg; codecs=opus',
        isGemini: true
      };
    };
    waManager.orderCheckHandler = () => {};

    const samples = [
      { phone: '94771110001', text: 'What is the price of this product please?' },
      { phone: '94771110002', text: 'இதன் விலை என்ன? விவரம் சொல்லுங்கள்' },
      { phone: '94771110003', text: 'Meke price eka kiyada?' }
    ];

    for (let i = 0; i < samples.length; i++) {
      await sess._processSingleIncomingMessage({
        key: { remoteJid: `${samples[i].phone}@s.whatsapp.net`, fromMe: false, id: `LANG_VOICE_${i}_${Date.now()}` },
        pushName: `Cust ${i}`,
        message: { conversation: samples[i].text },
        messageTimestamp: Math.floor(Date.now() / 1000)
      });
    }

    assert.equal(capturedSessLangs[0], 'English');
    assert.equal(capturedSessLangs[1], 'Tamil');
    assert.equal(capturedSessLangs[2], 'Singlish');

    assert.equal(capturedVoiceLangs[0], 'English');
    assert.equal(capturedVoiceLangs[1], 'Tamil');
    assert.equal(capturedVoiceLangs[2], 'Singlish');
  } finally {
    waManager.aiReplyHandler = origAi;
    waManager.voiceSynthesizeHandler = origVoice;
    waManager.orderCheckHandler = origOrder;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevDataSnapshot);
    db.save = origSave;
  }
});

test('WhatsApp Resilience #11: Always-on reconnect scheduler, 405 cred preservation, 440 auto-recovery & stale socket guard', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;

  const origSave = db.save.bind(db);
  db.save = () => {};
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-always-on-'));
  const sess = new WhatsAppAccountSession('wa_always_on_test', 'Always On Line', tmpDir, waManager, null);

  try {
    // 1. _hasSavedCreds detects valid paired creds.json cleanly
    assert.equal(sess._hasSavedCreds(), false);
    fs.writeFileSync(path.join(tmpDir, 'creds.json'), JSON.stringify({ me: { id: '94762107803:1@s.whatsapp.net' } }));
    assert.equal(sess._hasSavedCreds(), true);

    // 2. _scheduleReconnect enforces single-flight deduplication and triggers reconnect cleanly
    let startCalls = 0;
    const origStart = sess.start.bind(sess);
    sess.start = async () => {
      startCalls += 1;
    };
    sess._scheduleReconnect(50000, 'dup-1');
    const firstTimer = sess._reconnectTimer;
    assert.ok(firstTimer);
    sess._scheduleReconnect(50000, 'dup-2');
    const secondTimer = sess._reconnectTimer;
    assert.ok(secondTimer);
    assert.notEqual(secondTimer, firstTimer, 'Second reconnect call must cancel previous overlapping timer');

    // Trigger short reconnect and verify start() fires once
    sess._scheduleReconnect(260, 'fast-check');
    await new Promise(r => setTimeout(r, 420));
    assert.equal(startCalls, 1, 'Single-flight reconnect timer must invoke start() once');
    assert.equal(sess._reconnectTimer, null);

    // 3. cleanupSocket cancels any pending reconnect timer and preserves socket teardown safety
    sess._scheduleReconnect(50000, 'cancel-check');
    assert.ok(sess._reconnectTimer);
    sess.cleanupSocket();
    assert.equal(sess._reconnectTimer, null);

    // 4. Restore origStart cleanly without triggering network socket
    sess.start = origStart;
    sess._manualLogout = true;
    sess.replacedRetries = 4;
    sess.cleanupSocket();
    assert.equal(sess._manualLogout, true);

    // 5. Verify 24/7 persistence & resilience invariants in whatsapp.js
    const waSrc = fs.readFileSync(path.join(SERVER_DIR, 'whatsapp.js'), 'utf8');
    assert.ok(waSrc.includes('if (this.sock !== currentSock) return;'), 'Stale socket events must be ignored');
    assert.ok(waSrc.includes('if (this.replacedRetries < 6)'), '440 connectionReplaced must auto-recover regardless of uptime');
    assert.ok(waSrc.includes('statusCode === 405 && !this._hasSavedCreds()'), '405 errors must never wipe paired credentials');
    assert.ok(waSrc.includes("this._scheduleReconnect(retryMs, 'start-error')"), 'Startup exceptions must schedule reconnect retry');
    assert.ok(waSrc.includes("this._scheduleReconnect(2000, 'watchdog-revive')"), 'Watchdog must revive offline paired sessions');
    assert.ok(waSrc.includes('45 * 1000'), 'Health watchdog must run every 45 seconds');
  } finally {
    sess.isDestroyed = true;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    db.save = origSave;
  }
});

test('WhatsApp Resilience #12: Direct-audio voice note fallback resolves TTS language from AI reply when STT placeholder is English', () => {
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-voice-lang-edge-'));
  const sess = new WhatsAppAccountSession('wa_voice_edge_test', 'Voice Edge', tmpDir, waManager, null);

  try {
    const placeholder = 'Please listen directly to my attached WhatsApp voice note and answer my exact spoken question from your official dataset.';

    // 1. Direct audio in Sinhala when STT transcript failed -> must detect Sinhala from AI reply (not English placeholder)
    assert.equal(
      sess._resolveEffectiveReplyLang({
        text: placeholder,
        aiReply: 'ආයුබෝවන්! මේ නිෂ්පාදනයේ මිල රුපියල් 3,500 ක් වෙනවා.',
        isVoiceNote: true,
        isVoiceTranscribed: false,
        chatMessages: []
      }),
      'Sinhala'
    );

    // 2. Direct audio in Tamil when STT transcript failed -> must detect Tamil from AI reply
    assert.equal(
      sess._resolveEffectiveReplyLang({
        text: placeholder,
        aiReply: 'வணக்கம்! இதன் விலை 3,500 ரூபாய் ஆகும்.',
        isVoiceNote: true,
        isVoiceTranscribed: false,
        chatMessages: []
      }),
      'Tamil'
    );

    // 3. Text messages still match customer language & explicit languageReplyMode overrides still win
    assert.equal(
      sess._resolveEffectiveReplyLang({
        text: 'meke price eka kiyada?',
        aiReply: 'Meka Rs. 3,500 wenawa.',
        isVoiceNote: false,
        isVoiceTranscribed: false,
        chatMessages: []
      }),
      'Singlish'
    );
    assert.equal(
      sess._resolveEffectiveReplyLang({
        text: placeholder,
        aiReply: 'Hello there!',
        isVoiceNote: true,
        isVoiceTranscribed: false,
        languageReplyMode: 'sinhala_script_only'
      }),
      'Sinhala'
    );
  } finally {
    sess.isDestroyed = true;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WhatsApp Resilience #13: Signed private voice URLs play in Portal, sendVoiceMessage forwards customerPhone, and STT/AudioMatch use Sinhala-safe models', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const mediaStore = require(path.join(SERVER_DIR, 'mediaStore.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevState = {
    businesses: JSON.parse(JSON.stringify(db.data.businesses || [])),
    licenses: JSON.parse(JSON.stringify(db.data.licenses || [])),
    chats: JSON.parse(JSON.stringify(db.data.chats || []))
  };

  let srv;
  let savedMediaId = null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-signed-voice-'));
  const sess = new WhatsAppAccountSession('wa_voice_dlv_test', 'Voice Dlv', tmpDir, waManager, 'voice_sign_biz');

  try {
    // 1. Private audio media returned in GET /api/chats?scope=store must be signed so <audio> plays without custom headers
    db.data.businesses = [
      ...(db.data.businesses || []),
      { id: 'voice_sign_biz', name: 'Voice Sign Store', subscriptionPlan: 'enterprise', createdAt: new Date().toISOString() }
    ];
    db.data.licenses = [
      ...(db.data.licenses || []),
      {
        key: 'KEY-VOICE-SIGN-1',
        businessId: 'voice_sign_biz',
        isActive: true,
        expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
        plan: 'ENTERPRISE',
        clientName: 'Voice Sign Store'
      }
    ];
    const oggSample = Buffer.from('OggS\x00\x02\x00\x00\x00\x00\x00\x00\x00\x00OpusHead');
    const saved = await mediaStore.saveMedia(oggSample, 'audio/ogg; codecs=opus', {
      source: 'wa_voice_out',
      businessId: 'voice_sign_biz',
      sender: 'agent'
    });
    assert.equal(saved.ok, true);
    savedMediaId = saved.id;

    db.addChatMessage('94774445566', 'ai', '🎙️ ආයුබෝවන්!', 'Nimal', '94774445566', 'voice_sign_biz', {
      accountId: 'wa_voice_sign_biz',
      mediaUrl: saved.url,
      audioBase64: oggSample.toString('base64'),
      mimeType: 'audio/ogg; codecs=opus'
    });

    srv = app.listen(0);
    await new Promise(resolve => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const chatsRes = await fetch(`${base}/api/chats?scope=store`, {
      headers: { 'x-license-key': 'KEY-VOICE-SIGN-1' }
    });
    assert.equal(chatsRes.status, 200);
    const chatsJson = await chatsRes.json();
    const voiceMsg = chatsJson.chats[0]?.messages?.[0];
    assert.ok(voiceMsg && typeof voiceMsg.mediaUrl === 'string');
    assert.ok(voiceMsg.mediaUrl.includes('?sig=') && voiceMsg.mediaUrl.includes('&exp='), 'Private mediaUrl must be HMAC-signed for <audio> playback');

    // Unsigned fetch without headers fails 401, signed fetch succeeds 200
    const unsignedRes = await fetch(`${base}${saved.url}`);
    assert.equal(unsignedRes.status, 401);
    const signedRes = await fetch(`${base}${voiceMsg.mediaUrl}`);
    assert.equal(signedRes.status, 200);

    // 2. sendVoiceMessage forwards { customerPhone } to sendWithJidFallback for @lid -> @s.whatsapp.net safety
    sess.connected = true;
    sess.sock = { sendPresenceUpdate: async () => {} };
    let capturedOpts = null;
    sess.sendWithJidFallback = async (toPhone, _factory, _alt, opts) => {
      capturedOpts = opts;
      return { ok: true, jid: toPhone };
    };
    const sendRes = await sess.sendVoiceMessage('123456789012345@lid', oggSample, true, 'audio/ogg; codecs=opus', null, {
      customerPhone: '94774445566'
    });
    assert.equal(sendRes.ok, true);
    assert.deepEqual(capturedOpts, { customerPhone: '94774445566' });

    // 3. STT uses real Gemini 2.5 Flash first & getGeminiReply uses AudioMatch (never English placeholder)
    const srvSrc = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    assert.ok(srvSrc.includes("const sttModels = Array.from(new Set(['gemini-2.5-flash', 'gemini-2.0-flash'"));
    assert.ok(!srvSrc.includes('gemini-3.5-transcribe'));
    assert.ok(srvSrc.includes("detectedLang === 'AudioMatch'"));
    assert.ok(srvSrc.includes("rawMimeFull.split(';')[0].trim().toLowerCase()"), 'Gemini TTS must lowercase audio/L16 MIME before WAV wrapping');
  } finally {
    sess.isDestroyed = true;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (srv) await new Promise(resolve => srv.close(resolve));
    db.data.businesses = prevState.businesses;
    db.data.licenses = prevState.licenses;
    db.data.chats = prevState.chats;
    db.save = origSave;
    if (savedMediaId) {
      for (const ext of ['.bin', '.json']) {
        const fp = path.join(SERVER_DIR, 'data', 'media', `${savedMediaId}${ext}`);
        try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_) {}
      }
    }
  }
});

test('WhatsApp Resilience #14: Uppercase audio/L16;codec=pcm;rate=24000 transcodes cleanly to WhatsApp OggS Opus PTT', async () => {
  const { transcodeToWhatsAppOggOpus } = require(path.join(SERVER_DIR, 'audioTranscoder.js'));
  // 0.25s of 24kHz mono 16-bit PCM tone
  const numSamples = 6000;
  const pcmBuf = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i++) {
    pcmBuf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 24000) * 6000), i * 2);
  }
  const out = await transcodeToWhatsAppOggOpus(pcmBuf, 'audio/L16;codec=pcm;rate=24000');
  assert.equal(out.ptt, true, 'audio/L16 must transcode to genuine WhatsApp PTT voice note');
  assert.equal(out.mimeType, 'audio/ogg; codecs=opus');
  assert.equal(out.buffer.slice(0, 4).toString('ascii'), 'OggS');
  assert.ok(out.buffer.length > 100);
});

test('WhatsApp Resilience #15: Fast-boot WA version dedup+timeout, parallel boot, isReconnecting status, and parallel Portal overview', async () => {
  const vm = require('node:vm');
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession, resolveLiveWaVersion } = waManager;

  // 1. Single-flight + timeout falls back swiftly when upstream stalls
  let fetchCalls = 0;
  const stallingFetcher = () => {
    fetchCalls += 1;
    return new Promise(() => {}); // never resolves
  };
  const [v1, v2] = await Promise.all([
    resolveLiveWaVersion(true, stallingFetcher, 60),
    resolveLiveWaVersion(false, stallingFetcher, 60)
  ]);
  assert.equal(fetchCalls, 1, 'Concurrent resolveLiveWaVersion calls must share one in-flight lookup');
  assert.ok(Array.isArray(v1) && v1.length === 3);
  assert.deepEqual(v1, v2);

  // 2. getStatus() exposes isReconnecting accurately
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-reconn-flag-'));
  const sess = new WhatsAppAccountSession('wa_reconn_flag_test', 'Reconn Line', tmpDir, waManager, null);
  try {
    assert.equal(sess.getStatus().isReconnecting, false);
    fs.writeFileSync(path.join(tmpDir, 'creds.json'), JSON.stringify({ me: { id: '94762107803:1@s.whatsapp.net' } }));
    assert.equal(sess.getStatus().isReconnecting, true, 'Offline session with paired creds must expose isReconnecting=true');
    sess.connected = true;
    assert.equal(sess.getStatus().isReconnecting, false);
  } finally {
    sess.isDestroyed = true;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. Parallel boot & Portal overview/Reconnecting UI compile cleanly
  const waSrc = fs.readFileSync(path.join(SERVER_DIR, 'whatsapp.js'), 'utf8');
  assert.ok(waSrc.includes('await Promise.allSettled(startJobs)'), 'waEngine.start() must boot all accounts in parallel');

  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  const scripts = [];
  const regex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(portalHtml)) !== null) scripts.push(match[1]);
  assert.doesNotThrow(() => new vm.Script(scripts.join('\n;\n')), 'portal.html must compile cleanly');
  assert.ok(portalHtml.includes("fetch('/api/analytics')") && portalHtml.includes('Promise.all(['), 'Portal fetchOverview must fetch in parallel');
  assert.ok(portalHtml.includes('🔄 Reconnecting...'), 'Portal must show Reconnecting indicator while WA line reconnects');
});

test('WhatsApp Resilience #16: Hung sendMessage, semaphore timeout, and socket cleanup never permanently stall new contacts', async () => {
  const waManager = require('../whatsapp.js');
  const { AsyncSemaphore, WhatsAppAccountSession } = waManager;

  // 1. Semaphore releases slot after timeout so later turns across admin/portal never starve
  const sem = new AsyncSemaphore(1);
  await assert.rejects(
    () => sem.run(() => new Promise(() => {}), 60),
    /timed out/i,
    'Hung semaphore task must reject after timeout'
  );
  assert.strictEqual(sem.active, 0, 'Semaphore active count must return to 0 after timeout');
  const nextResult = await sem.run(async () => 'recovered', 500);
  assert.strictEqual(nextResult, 'recovered', 'Subsequent turn must run cleanly after semaphore timeout');

  // 2. _sendMessagePaced times out a hung new-contact send and keeps _outboundQueue moving
  const mgr = new waManager.constructor();
  const tmpDir = path.join(os.tmpdir(), 'wa_stall_fix_test_' + Date.now());
  const session = new WhatsAppAccountSession('wa_stall_test', 'Stall Test', tmpDir, mgr, 'test_biz');
  let callIdx = 0;
  session.connected = true;
  session.sock = {
    sendMessage: async (jid, payload) => {
      callIdx += 1;
      if (callIdx === 1) {
        return new Promise(() => {}); // Hang first new-contact send
      }
      return { key: { id: 'OK_' + callIdx, remoteJid: jid }, message: payload };
    }
  };

  try {
    await assert.rejects(
      () => session._sendMessagePaced('94770000001@s.whatsapp.net', { text: 'hang' }, { timeoutMs: 1000 }),
      /timed out/i,
      'Hung sendMessage must time out cleanly'
    );
    const second = await session._sendMessagePaced('94770000002@s.whatsapp.net', { text: 'ok' }, { timeoutMs: 1000 });
    assert.strictEqual(second.key.id, 'OK_2', 'Second new-contact send must succeed after first times out');

    // 3. cleanupSocket resets _outboundQueue and advances epoch so stale socket sends abort cleanly
    const epochBefore = session._outboundQueueEpoch;
    session.cleanupSocket();
    assert.ok(session._outboundQueueEpoch > epochBefore, 'cleanupSocket must advance outbound queue epoch');
  } finally {
    session.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
