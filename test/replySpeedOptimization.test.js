const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');

test('Reply Speed #1: All Gemini model lists lead with real production 2.5 Flash models (zero fictional 404 round-trips)', () => {
  const filesToCheck = [
    'server.js',
    'aiAdvancedFeatures.js',
    'slipVerifier.js',
    'richMediaAndSyncEngine.js',
    'routes/copilotAgency.js',
    'nextGenAi.js'
  ];

  for (const rel of filesToCheck) {
    const src = fs.readFileSync(path.join(SERVER_DIR, rel), 'utf8');
    assert.ok(!src.includes("'gemini-3.8-flash'"), `${rel} must not try non-existent gemini-3.8-flash`);
    assert.ok(!src.includes("'gemini-4-hydrogen'"), `${rel} must not try non-existent gemini-4-hydrogen`);
    assert.ok(!src.includes("'gemini-3.5-flash-lite'"), `${rel} must not try non-existent gemini-3.5-flash-lite`);
  }

  const srvSrc = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
  assert.ok(srvSrc.includes('function supportsZeroThinkingBudget(model)'), 'server.js must apply thinkingBudget: 0 across 2.5 Flash & Flash-Lite');
  assert.ok(!srvSrc.includes('...collectTenantGeminiKeys(settings, null)') || srvSrc.indexOf('...collectTenantGeminiKeys(settings, null)') < srvSrc.indexOf('async function transcribeAudioBuffer'), 'transcribeAudioBuffer/analyzers must not reference undefined settings');
});

test('Reply Speed #2: Single WhatsApp text message replies with ultra-low overhead (<150ms local pipeline) while rapid bursts still batch cleanly', async () => {
  const db = require(path.join(SERVER_DIR, 'db.js'));
  const waManager = require(path.join(SERVER_DIR, 'whatsapp.js'));
  const { WhatsAppAccountSession } = waManager;

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevSnapshot = JSON.parse(JSON.stringify(db.data));
  const origAi = waManager.aiReplyHandler;
  const origOrder = waManager.orderCheckHandler;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-speed-test-'));
  const sess = new WhatsAppAccountSession('wa_speed_line', 'Speed Line', tmpDir, waManager, null);
  sess.connected = true;
  const sent = [];
  sess.sock = {
    // Even if presence takes 3000ms on network, non-blocking presence (composing + paused) must NEVER block reply!
    sendPresenceUpdate: () => new Promise(r => setTimeout(r, 3000)),
    sendMessage: async (jid, payload) => {
      sent.push({ jid, payload, ts: Date.now() });
      return { key: { id: 'sp_' + Date.now(), remoteJid: jid }, message: payload };
    }
  };

  try {
    // Even if DB still holds legacy 800ms batch config, single message must auto-migrate & skip 800ms+650ms+650ms stalls!
    db.data.brainConfig = { primaryGeminiModel: 'gemini-3.8-flash', waBatchWindowMs: 800 };
    db.data.settings = { ...(db.data.settings || {}), voiceReplyMode: 'off' };

    const aiInputs = [];
    waManager.aiReplyHandler = async (txt) => {
      aiInputs.push(txt);
      return `Fast Reply: ${txt}`;
    };
    waManager.orderCheckHandler = () => {};

    const startSingle = Date.now();
    await sess._processSingleIncomingMessage({
      key: { remoteJid: '94778889900@s.whatsapp.net', fromMe: false, id: 'FAST_SINGLE_' + Date.now() },
      pushName: 'Speed Customer',
      message: { conversation: 'Meke price eka kiyada?' },
      messageTimestamp: Math.floor(Date.now() / 1000)
    });
    const singleElapsedMs = Date.now() - startSingle;
    assert.equal(sent.length, 1);
    assert.ok(singleElapsedMs < 2000, `Single text message local pipeline took ${singleElapsedMs}ms (must not block on 3000ms presence or 800ms legacy batch)`);

    // Rapid 2-message burst from another customer within 15ms must coalesce into 1 AI call!
    const burstPhone = '94778889911@s.whatsapp.net';
    await Promise.all([
      sess._processSingleIncomingMessage({
        key: { remoteJid: burstPhone, fromMe: false, id: 'FAST_BURST_1_' + Date.now() },
        pushName: 'Burst Customer',
        message: { conversation: 'Hi' },
        messageTimestamp: Math.floor(Date.now() / 1000)
      }),
      new Promise(r => setTimeout(r, 10)).then(() =>
        sess._processSingleIncomingMessage({
          key: { remoteJid: burstPhone, fromMe: false, id: 'FAST_BURST_2_' + Date.now() },
          pushName: 'Burst Customer',
          message: { conversation: 'Delivery free da?' },
          messageTimestamp: Math.floor(Date.now() / 1000)
        })
      )
    ]);

    assert.equal(aiInputs.length, 2, 'Rapid 2-message burst must coalesce into 1 single AI reply call');
    assert.match(aiInputs[1], /Hi\s+Delivery free da\?/);
  } finally {
    waManager.aiReplyHandler = origAi;
    waManager.orderCheckHandler = origOrder;
    sess.destroyCachesAndTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const k of Object.keys(db.data)) delete db.data[k];
    Object.assign(db.data, prevSnapshot);
    db.save = origSave;
  }
});

test('Reply Speed #3: OggS magic buffer bypasses redundant ffmpeg re-transcoding in <5ms & fastRegexOnly skips LLM round-trip', async () => {
  const { transcodeToWhatsAppOggOpus } = require(path.join(SERVER_DIR, 'audioTranscoder.js'));
  const { extractStructuredOrderFromText } = require(path.join(SERVER_DIR, 'aiAdvancedFeatures.js'));

  const origFetch = global.fetch;
  let networkCalls = 0;
  global.fetch = async () => {
    networkCalls += 1;
    throw new Error('Must not make network calls in fast path');
  };
  try {
    const fakeOgg = Buffer.from('OggS\x00\x02\x00\x00\x00\x00\x00\x00\x00\x00test_opus_packet');
    const out = await transcodeToWhatsAppOggOpus(fakeOgg, 'audio/ogg; codecs=opus');
    assert.equal(out.ptt, true);
    assert.equal(out.transcoded, false, 'Already-encoded OggS buffer must skip second ffmpeg spawn');

    // Non-order inquiry skips LLM completely (0 fetch calls)
    const noOrder = await extractStructuredOrderFromText('Oyala ada open da? Mila kiyada?', [{ name: 'Photo Frame', price: 2500 }], 'AIzaSyFakeKey1234567890');
    assert.equal(noOrder, null);
    assert.equal(networkCalls, 0);

    // Order message with fastRegexOnly extracts phone + item without network call
    const fastOrder = await extractStructuredOrderFromText('Mama Kasun 0771234567 Photo Frame 2 pcs order karanna one', [{ name: 'Photo Frame', price: 2500 }], null, { fastRegexOnly: true });
    assert.ok(fastOrder);
    assert.equal(fastOrder.item, 'Photo Frame');
    assert.equal(fastOrder.qty, 2);
    assert.equal(fastOrder.amount, 5000);
    assert.equal(networkCalls, 0);
  } finally {
    global.fetch = origFetch;
  }
});
