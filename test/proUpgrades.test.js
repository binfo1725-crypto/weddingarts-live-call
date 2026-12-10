const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const PDFDocument = require('pdfkit');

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

test('Upgrade #1: Smart Voice Note OGG Cache hit/miss/clear lifecycle', () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));
  voiceEngine.clearTtsCache();

  const key = voiceEngine.buildTtsCacheKey('ආයුබෝවන් කාසුන්  Rs. 800', 'Leda', 'gemini_first');
  const keySame = voiceEngine.buildTtsCacheKey('ආයුබෝවන්   කාසුන් rs. 800', 'Leda', 'gemini_first');
  assert.equal(key, keySame, 'Whitespace/case normalization should share cache key');

  assert.equal(voiceEngine.getCachedTtsOgg(key), null);

  const fakeOgg = Buffer.concat([Buffer.from('OggS', 'ascii'), Buffer.alloc(64, 0x42)]);
  assert.equal(voiceEngine.setCachedTtsOgg(key, fakeOgg), true);

  const hit = voiceEngine.getCachedTtsOgg(key);
  assert.ok(hit && hit.cached === true);
  assert.equal(hit.mimeType, 'audio/ogg; codecs=opus');
  assert.equal(hit.buffer.slice(0, 4).toString('ascii'), 'OggS');

  const stats = voiceEngine.getTtsCacheStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.ok(stats.entries >= 1);

  const afterClear = voiceEngine.clearTtsCache();
  assert.equal(afterClear.entries, 0);
});

test('Upgrade #2: Backup Neural TTS (Azure si-LK/ta-LK SSML & ElevenLabs owner voice clone)', async () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));

  assert.equal(voiceEngine.selectAzureVoice('මෙය සිංහල පණිවිඩයකි', {}), 'si-LK-ThiliniNeural');
  assert.equal(voiceEngine.selectAzureVoice('வணக்கம் நண்பரே', {}), 'ta-LK-SaranyaNeural');
  assert.equal(voiceEngine.selectAzureVoice('Hello customer', {}), 'en-US-JennyNeural');
  assert.equal(voiceEngine.selectAzureVoice('ආයුබෝවන්', { azureTtsVoice: 'si-LK-SameeraNeural' }), 'si-LK-SameeraNeural');

  const fakeMp3 = Buffer.alloc(128, 0xff);
  let capturedAzureUrl = '';
  let capturedAzureBody = '';
  const azRes = await voiceEngine.synthesizeWithAzureNeural(
    'මිල රු. 800 & <Fast>',
    { azureTtsKey: 'az_dummy_key_123456', azureTtsRegion: 'southeastasia', azureTtsVoice: 'auto' },
    async (url, opts) => {
      capturedAzureUrl = url;
      capturedAzureBody = opts.body;
      return { ok: true, arrayBuffer: async () => fakeMp3.buffer.slice(fakeMp3.byteOffset, fakeMp3.byteOffset + fakeMp3.byteLength) };
    }
  );
  assert.ok(azRes && azRes.provider === 'azure');
  assert.equal(capturedAzureUrl, 'https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1');
  assert.ok(capturedAzureBody.includes("xml:lang='si-LK'"));
  assert.ok(capturedAzureBody.includes('&amp; &lt;Fast&gt;'));

  let capturedElUrl = '';
  let capturedElKey = '';
  const elRes = await voiceEngine.synthesizeWithElevenLabs(
    'Owner custom voice test',
    { elevenlabsApiKey: 'sk_dummy_12345', elevenlabsVoiceId: 'voiceClone99' },
    async (url, opts) => {
      capturedElUrl = url;
      capturedElKey = opts.headers['xi-api-key'];
      return { ok: true, arrayBuffer: async () => fakeMp3.buffer.slice(fakeMp3.byteOffset, fakeMp3.byteOffset + fakeMp3.byteLength) };
    }
  );
  assert.ok(elRes && elRes.provider === 'elevenlabs');
  assert.ok(capturedElUrl.endsWith('/voiceClone99'));
  assert.equal(capturedElKey, 'sk_dummy_12345');
});

test('Upgrade #3 & #8: Live AI Logcat Ring Buffer & Masked API Key Health Snapshot', () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));
  const received = [];
  const unsub = voiceEngine.onAiLog((evt) => received.push(evt));

  voiceEngine.recordAiLog({ category: 'stt', model: 'gemini-3.5-flash-lite', provider: 'gemini', summary: 'Customer asked price' });
  voiceEngine.recordAiLog({ category: 'pdf', model: 'gemini-3.5-flash-lite', provider: 'gemini', summary: 'BOC e-receipt verified' });
  unsub();

  assert.equal(received.length, 2);
  const pdfLogs = voiceEngine.getAiLogs({ category: 'pdf', limit: 10 });
  assert.ok(pdfLogs.some(l => l.summary.includes('BOC e-receipt')));

  const cooldowns = new Map([['AIzaSyDummySecretKey1111ABCD', Date.now() + 30000]]);
  const unavail = new Map([['gemini-3.5-transcribe', Date.now() + 60000]]);
  const snap = voiceEngine.getApiHealthSnapshot(
    ['AIzaSyDummySecretKey1111ABCD', 'AIzaSyDummySecretKey2222WXYZ'],
    cooldowns,
    unavail
  );
  assert.equal(snap.totalKeys, 2);
  assert.equal(snap.readyKeys, 1);
  assert.equal(snap.keys[0].masked, '...ABCD');
  assert.equal(snap.keys[0].status, 'cooldown');
  assert.equal(snap.keys[1].masked, '...WXYZ');
  assert.equal(snap.keys[1].status, 'ready');
  assert.equal(snap.unavailableModels[0].model, 'gemini-3.5-transcribe');
});

test('Upgrade #4: PDF Compatibility Parser & Gemini Document Bank Slip Analyzer', async () => {
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));

  const pdfBuf = await new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(14).text('Bank of Ceylon Fund Transfer Receipt');
    doc.text('Amount: LKR 3,500.00 Reference: BOC998877');
    doc.end();
  });

  const extracted = await richMedia.extractPdfTextCompat(pdfBuf);
  assert.ok(extracted.includes('Bank of Ceylon'), 'Expected extracted PDF text to include Bank of Ceylon, got: ' + extracted);

  const docAnalysis = await richMedia.analyzeDocumentWithGemini(
    pdfBuf,
    'application/pdf',
    'boc_receipt.pdf',
    'paid for pro plan',
    'OmniSix AI',
    ['dummy_key'],
    'https://generativelanguage.googleapis.com',
    async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                isBankSlip: true,
                amount: '3500',
                bankName: 'Bank of Ceylon (BOC)',
                referenceNumber: 'BOC998877',
                documentType: 'bank_slip',
                summary: 'BOC transfer receipt for Rs. 3,500',
                customerIntent: 'Confirm Pro plan payment',
                extractedItems: ['Pro Plan']
              })
            }]
          }
        }]
      })
    })
  );
  assert.equal(docAnalysis.isBankSlip, true);
  assert.equal(docAnalysis.amount, '3500');
  assert.equal(docAnalysis.referenceNumber, 'BOC998877');
});

test('Upgrade #5: WhatsApp Quoted / Reply-To Context Extraction', () => {
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));

  const qImg = richMedia.extractQuotedContext({
    extendedTextMessage: {
      text: 'මේකේ ගාණ කීයද?',
      contextInfo: {
        stanzaId: 'MSG_101',
        quotedMessage: {
          imageMessage: { caption: '12x18 Wooden Photo Frame - Black' }
        }
      }
    }
  });
  assert.ok(qImg);
  assert.equal(qImg.quotedType, 'image');
  assert.ok(qImg.promptPrefix.includes('12x18 Wooden Photo Frame'));

  const qDoc = richMedia.extractQuotedContext({
    extendedTextMessage: {
      text: 'Is this in stock?',
      contextInfo: {
        quotedMessage: { documentMessage: { fileName: 'April_Catalog.pdf' } }
      }
    }
  });
  assert.equal(qDoc.quotedType, 'document');
  assert.ok(qDoc.quotedText.includes('April_Catalog.pdf'));
  assert.equal(richMedia.extractQuotedContext({ conversation: 'Hi' }), null);
});

test('Upgrade #6: Sri Lanka Location Pin District & Delivery Fee Resolution', async () => {
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));
  const customFees = { deliveryFeeColombo: 300, deliveryFeeSuburbs: 380, deliveryFeeOutstation: 490 };

  const cmb = await richMedia.resolveSriLankaLocation(6.9271, 79.8612, 'Colombo 07', '', customFees, null);
  assert.equal(cmb.district, 'Colombo');
  assert.equal(cmb.zone, 'colombo');
  assert.equal(cmb.estimatedFee, 300);

  const gmp = await richMedia.resolveSriLankaLocation(7.0873, 80.0144, '', 'Gampaha Town', customFees, null);
  assert.equal(gmp.district, 'Gampaha');
  assert.equal(gmp.zone, 'suburbs');
  assert.equal(gmp.estimatedFee, 380);

  const kdy = await richMedia.resolveSriLankaLocation(7.2906, 80.6337, 'Peradeniya', 'Kandy', customFees, null);
  assert.equal(kdy.district, 'Kandy');
  assert.equal(kdy.zone, 'outstation');
  assert.equal(kdy.estimatedFee, 490);
});

test('Upgrade #7: Video Keyframe Extraction via ffmpeg-static returns valid JPEG frames', async () => {
  const { extractVideoKeyframes } = require(path.join(SERVER_DIR, 'audioTranscoder.js'));
  const ffmpegPath = require('ffmpeg-static');

  const gen = spawnSync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=green:s=320x240:d=1',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov',
    'pipe:1'
  ], { maxBuffer: 5 * 1024 * 1024 });

  assert.equal(gen.status, 0, 'Synthetic MP4 generation failed');
  assert.ok(gen.stdout && gen.stdout.length > 200);

  const frames = await extractVideoKeyframes(gen.stdout, 2);
  assert.ok(frames.length >= 1, 'Expected at least 1 JPEG keyframe');
  assert.equal(frames[0][0], 0xff);
  assert.equal(frames[0][1], 0xd8);
  assert.equal(frames[0][frames[0].length - 2], 0xff);
  assert.equal(frames[0][frames[0].length - 1], 0xd9);
});

test('Upgrade #9: Google Sheets URL normalization, SSRF block, CSV parsing & delimited merge', async () => {
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));

  const norm = richMedia.normalizeGoogleSheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjK/edit#gid=123456');
  assert.equal(norm, 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjK/export?format=csv&gid=123456');

  assert.equal(richMedia.isSafePublicHttpsUrl('https://127.0.0.1/data.csv'), false);
  assert.equal(richMedia.isSafePublicHttpsUrl('http://docs.google.com/file.csv'), false);
  assert.equal(richMedia.isSafePublicHttpsUrl('https://192.168.1.10/sheet.csv'), false);
  assert.equal(richMedia.isSafePublicHttpsUrl('https://docs.google.com/spreadsheets/d/abc/export?format=csv'), true);

  const baseDataset = 'Bank: BOC 92949122\n\n--- [AUTO-SYNCED CATALOG START] ---\nOld Item: Rs. 100\n--- [AUTO-SYNCED CATALOG END] ---';
  const syncRes = await richMedia.fetchAndSyncDatasetFromUrl(
    'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjK/edit?gid=0',
    baseDataset,
    async () => ({
      ok: true,
      text: async () => 'Product,Price,Stock\n"Starter Pack, Monthly","Rs. 1,500",Available\nPro Pack,"Rs. 3,500",In Stock'
    })
  );
  assert.equal(syncRes.rowCount, 2);
  assert.ok(syncRes.mergedDataset.includes('Bank: BOC 92949122'), 'Manual rules outside markers must stay intact');
  assert.ok(!syncRes.mergedDataset.includes('Old Item: Rs. 100'), 'Old synced block should be replaced');
  assert.ok(syncRes.mergedDataset.includes('Product: Starter Pack, Monthly | Price: Rs. 1,500 | Stock: Available'));
});

test('Upgrade #10a: Sri Lanka Quiet Hours Guard & Stage 3 Follow-Up Drip', () => {
  const richMedia = require(path.join(SERVER_DIR, 'richMediaAndSyncEngine.js'));
  const db = require(path.join(SERVER_DIR, 'db.js'));

  // 22:30 SLT = 17:00 UTC -> inside 21:00-08:00 quiet window
  assert.equal(richMedia.isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: 21, quietHoursEnd: 8 }, new Date('2026-12-08T17:00:00Z')), true);
  // 02:00 SLT = 20:30 UTC (previous day) -> inside 21:00-08:00 quiet window
  assert.equal(richMedia.isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: 21, quietHoursEnd: 8 }, new Date('2026-12-08T20:30:00Z')), true);
  // 10:00 SLT = 04:30 UTC -> allowed
  assert.equal(richMedia.isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: 21, quietHoursEnd: 8 }, new Date('2026-12-08T04:30:00Z')), false);
  assert.equal(richMedia.isWithinQuietHours({ quietHoursEnabled: false, quietHoursStart: 21, quietHoursEnd: 8 }, new Date('2026-12-08T17:00:00Z')), false);

  const origSave = db.save.bind(db);
  db.save = () => {};
  const prevLeads = db.data.leads;
  const biz = db.getActiveBusiness();
  const prevSettings = { ...db.getTenantSettings(biz.id) };

  try {
    db.updateTenantSettings(biz.id, {
      isFollowUpEnabled: true,
      quietHoursEnabled: false,
      followUpDelayHours: 2,
      followUpStage2DelayHours: 24,
      isFollowUpStage2Enabled: true,
      isFollowUpStage3Enabled: true,
      followUpStage3DelayHours: 48
    });
    const now = Date.now();
    db.data.leads = [{
      id: 'lead_stage3_test',
      businessId: biz.id,
      customerPhone: '94779998877',
      customerName: 'Nimal',
      product: 'Starter Package',
      isConfirmed: false,
      isFollowUpSent: true,
      isStage2FollowUpSent: true,
      isStage3FollowUpSent: false,
      lastInquiryTimestamp: now - (80 * 3600 * 1000),
      followUpSentTimestamp: now - (75 * 3600 * 1000),
      stage2SentTimestamp: now - (50 * 3600 * 1000),
      retryCount: 0
    }];
    const due = db.getDueFollowUps(biz.id);
    assert.ok(due.some(l => l.id === 'lead_stage3_test'));
    db.markFollowUpSent('lead_stage3_test', 3);
    assert.equal(db.data.leads[0].isStage3FollowUpSent, true);
    assert.equal(db.getDueFollowUps(biz.id).length, 0);
  } finally {
    db.data.leads = prevLeads;
    db.updateTenantSettings(biz.id, prevSettings);
    db.save = origSave;
  }
});

test('Upgrade #10b & UI: Valid PWA manifest, service worker, and inline scripts compile cleanly', () => {
  const manifestRaw = fs.readFileSync(path.join(SERVER_DIR, 'public', 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.ok(['/admin', '/portal.html'].includes(manifest.start_url));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  assert.ok(adminHtml.includes('id="tab-logcat"'));
  assert.ok(adminHtml.includes('id="inbox-voice-waveform"'));
  assert.ok(adminHtml.includes('id="setting-dataset-sync-url"'));
  assert.ok(adminHtml.includes('href="/manifest.json"'));
  assert.ok(portalHtml.includes('href="/manifest.json"'));

  new vm.Script(extractHtmlInlineScripts(adminHtml), { filename: 'admin.html' });
  new vm.Script(extractHtmlInlineScripts(portalHtml), { filename: 'portal.html' });
});
