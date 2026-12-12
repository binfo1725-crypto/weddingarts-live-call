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
