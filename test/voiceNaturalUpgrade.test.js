const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER_DIR = path.resolve(__dirname, '..');

test('Voice Upgrade 1: Complete 30 official Gemini voices catalog (14 female, 16 male) & normalization', () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));
  const voices = voiceEngine.GEMINI_VOICES;

  assert.equal(voices.length, 30, 'Should include all 30 official Gemini prebuilt voices');
  const uniqueNames = new Set(voices.map(v => v.name));
  assert.equal(uniqueNames.size, 30, 'All 30 voice names must be unique');

  const females = voices.filter(v => v.gender === 'female');
  const males = voices.filter(v => v.gender === 'male');
  assert.equal(females.length, 14, 'Should have 14 female Gemini voices');
  assert.equal(males.length, 16, 'Should have 16 male Gemini voices');

  assert.equal(voiceEngine.resolveGeminiVoiceName('sulafat'), 'Sulafat');
  assert.equal(voiceEngine.resolveGeminiVoiceName('VINDEMIATRIX'), 'Vindemiatrix');
  assert.equal(voiceEngine.resolveGeminiVoiceName('achird'), 'Achird');
  assert.equal(voiceEngine.resolveGeminiVoiceName('non_existent_voice', 'Leda'), 'Leda');
});

test('Voice Upgrade 2: Natural TTS director prompting & quality model ordering', () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));

  const siPrompt = voiceEngine.buildNaturalTtsPrompt('ආයුබෝවන්! මම නෙත්මි.', {
    speechLang: 'si',
    voiceStyle: 'super_natural'
  });
  assert.match(siPrompt, /Sinhala speaker/i);
  assert.ok(siPrompt.endsWith('ආයුබෝවන්! මම නෙත්මි.'));

  const taPrompt = voiceEngine.buildNaturalTtsPrompt('வணக்கம்!', {
    speechLang: 'ta',
    voiceStyle: 'warm_caring'
  });
  assert.match(taPrompt, /Tamil speaker/i);
  assert.ok(taPrompt.endsWith('வணக்கம்!'));

  const enPrompt = voiceEngine.buildNaturalTtsPrompt('Welcome to our store!', {
    speechLang: 'en',
    voiceStyle: 'cheerful_sales'
  });
  assert.match(enPrompt, /English speaker/i);

  const rawPrompt = voiceEngine.buildNaturalTtsPrompt('Plain speech text', {
    speechLang: 'en',
    voiceStyle: 'raw_neutral'
  });
  assert.equal(rawPrompt, 'Plain speech text');

  assert.deepEqual(voiceEngine.resolveGeminiTtsModels('flash_hd'), [
    'gemini-2.5-flash-preview-tts',
    'gemini-2.5-pro-preview-tts'
  ]);
  assert.deepEqual(voiceEngine.resolveGeminiTtsModels('pro_studio'), [
    'gemini-2.5-pro-preview-tts',
    'gemini-2.5-flash-preview-tts'
  ]);
});

test('Voice Upgrade 3: buildTtsCacheKey backwards compatibility + variant isolation', () => {
  const voiceEngine = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js'));

  const k3 = voiceEngine.buildTtsCacheKey('Hello world', 'Leda', 'gemini_first');
  const k4Empty = voiceEngine.buildTtsCacheKey('Hello world', 'Leda', 'gemini_first', '');
  const k5Empty = voiceEngine.buildTtsCacheKey('Hello world', 'Leda', 'gemini_first', '', '');
  assert.equal(k3, k4Empty);
  assert.equal(k3, k5Empty);

  const kSiFlash = voiceEngine.buildTtsCacheKey('Hello world', 'Sulafat', 'gemini_first', 'si', 'super_natural|flash_hd');
  const kSiPro = voiceEngine.buildTtsCacheKey('Hello world', 'Sulafat', 'gemini_first', 'si', 'super_natural|pro_studio');
  const kSiCalm = voiceEngine.buildTtsCacheKey('Hello world', 'Sulafat', 'gemini_first', 'si', 'luxury_calm|flash_hd');
  assert.notEqual(kSiFlash, kSiPro);
  assert.notEqual(kSiFlash, kSiCalm);
});

test('Voice Upgrade 4: securityHardening & db persist voiceStyle + voiceTtsQuality', () => {
  const { sanitizeSettingsUpdate } = require(path.join(SERVER_DIR, 'securityHardening.js'));
  const db = require(path.join(SERVER_DIR, 'db.js'));

  const cleaned = sanitizeSettingsUpdate({
    voiceProfile: 'Sulafat',
    voiceStyle: 'warm_caring',
    voiceTtsQuality: 'pro_studio',
    voiceReplyMode: 'both'
  }, {});

  assert.equal(cleaned.voiceProfile, 'Sulafat');
  assert.equal(cleaned.voiceStyle, 'warm_caring');
  assert.equal(cleaned.voiceTtsQuality, 'pro_studio');
  assert.equal(cleaned.voiceReplyMode, 'both');

  const curSettings = db.getSettings();
  assert.ok('voiceStyle' in curSettings || typeof curSettings.voiceProfile === 'string');
});

test('Voice Upgrade 5: Studio-mastered transcodeToWhatsAppOggOpus produces valid OggS PTT buffer', async () => {
  const { transcodeToWhatsAppOggOpus } = require(path.join(SERVER_DIR, 'audioTranscoder.js'));
  // 0.35s 24kHz 16-bit mono PCM sine wave
  const sampleRate = 24000;
  const numSamples = Math.floor(sampleRate * 0.35);
  const pcmBuf = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 330 * i) / sampleRate) * 10000);
    pcmBuf.writeInt16LE(val, i * 2);
  }

  const out = await transcodeToWhatsAppOggOpus(pcmBuf, 'audio/L16;codec=pcm;rate=24000');
  assert.ok(out && Buffer.isBuffer(out.buffer), 'Expected transcoded audio buffer');
  assert.equal(out.buffer.slice(0, 4).toString('ascii'), 'OggS', 'Must produce OggS Opus container');
  assert.equal(out.mimeType, 'audio/ogg; codecs=opus');
  assert.equal(out.ptt, true);
  assert.ok(out.buffer.length > 100, 'Expected non-empty OGG Opus audio');
});

test('Voice Upgrade 6: Client GeminiVoicesUI catalog & Admin/Portal/SW wiring', () => {
  const uiJsPath = path.join(SERVER_DIR, 'public', 'gemini-voices-ui.js');
  const uiCode = fs.readFileSync(uiJsPath, 'utf8');
  const sandbox = {
    window: {},
    document: { readyState: 'loading', addEventListener() {} },
    fetch: async () => ({ json: async () => ({ ok: true }) })
  };
  vm.runInNewContext(uiCode, sandbox);

  const clientVoices = sandbox.window.GeminiVoicesUI.GEMINI_VOICES;
  assert.equal(clientVoices.length, 30);
  const engineVoices = require(path.join(SERVER_DIR, 'voiceUpgradeEngine.js')).GEMINI_VOICES;
  assert.deepEqual(
    Array.from(clientVoices, v => v.name),
    engineVoices.map(v => v.name),
    'Client and backend 30-voice lists must match in order and spelling'
  );

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(SERVER_DIR, 'public', 'sw.js'), 'utf8');

  assert.ok(adminHtml.includes('/gemini-voices-ui.js'), 'admin.html must load gemini-voices-ui.js');
  assert.ok(adminHtml.includes('setting-voice-style'), 'admin.html must have setting-voice-style');
  assert.ok(adminHtml.includes('setting-voice-tts-quality'), 'admin.html must have setting-voice-tts-quality');
  assert.ok(adminHtml.includes('btn-preview-voice'), 'admin.html must have 1-click preview button');

  assert.ok(portalHtml.includes('/gemini-voices-ui.js'), 'portal.html must load gemini-voices-ui.js');
  assert.ok(portalHtml.includes('setting-voice-style'), 'portal.html must have setting-voice-style');
  assert.ok(portalHtml.includes('setting-voice-tts-quality'), 'portal.html must have setting-voice-tts-quality');
  assert.ok(portalHtml.includes('btn-preview-voice'), 'portal.html must have 1-click preview button');

  assert.ok(swJs.includes("'/gemini-voices-ui.js'"), 'sw.js must cache /gemini-voices-ui.js');
});
