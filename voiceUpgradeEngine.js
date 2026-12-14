// ─── OmniSix AI Voice Upgrade Engine ────────────────────────────────────────
// 1. Smart Voice Note OGG/Opus Cache (In-Memory LRU + Disk Persistence)
// 2. Backup Neural TTS (ElevenLabs Owner Voice Cloning + Azure Neural si-LK/ta-LK)
// 3. Real-Time AI Logcat Ring Buffer & API Health Snapshot

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, 'data', 'tts-cache');
const MAX_MEM_ENTRIES = 150;
const MAX_DISK_FILES = 250;
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_LOG_ENTRIES = 200;

const memCache = new Map(); // cacheKey -> { buffer, createdAt }
const cacheStats = { hits: 0, misses: 0, bytesSaved: 0 };

const aiLogs = [];
const aiLogListeners = new Set();

function ensureCacheDir() {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    return true;
  } catch (_) {
    return false;
  }
}

// ─── Complete Official 30 Gemini 2.5 Studio Voices + Super-Natural Style Engine ──
const GEMINI_VOICES = [
  // Female Studio Voices (14) — Top Super-Natural Conversational Picks First
  { name: 'Sulafat', gender: 'female', style: 'Warm', label: 'Sulafat — Warm & Friendly Natural (⭐ Recommended)', recommended: true },
  { name: 'Leda', gender: 'female', style: 'Youthful', label: 'Leda — Youthful & Soft Natural (⭐ Recommended)', recommended: true },
  { name: 'Vindemiatrix', gender: 'female', style: 'Gentle', label: 'Vindemiatrix — Gentle & Caring (⭐ Recommended)', recommended: true },
  { name: 'Aoede', gender: 'female', style: 'Breezy', label: 'Aoede — Breezy & Conversational (⭐ Recommended)', recommended: true },
  { name: 'Despina', gender: 'female', style: 'Smooth', label: 'Despina — Smooth & Velvet (⭐ Recommended)', recommended: true },
  { name: 'Zephyr', gender: 'female', style: 'Bright', label: 'Zephyr — Bright & Welcoming', recommended: false },
  { name: 'Callirrhoe', gender: 'female', style: 'Easy-going', label: 'Callirrhoe — Easy-going & Relaxed', recommended: false },
  { name: 'Autonoe', gender: 'female', style: 'Bright', label: 'Autonoe — Bright & Expressive', recommended: false },
  { name: 'Kore', gender: 'female', style: 'Firm', label: 'Kore — Firm & Confident', recommended: false },
  { name: 'Erinome', gender: 'female', style: 'Clear', label: 'Erinome — Clear & Articulate', recommended: false },
  { name: 'Laomedeia', gender: 'female', style: 'Upbeat', label: 'Laomedeia — Upbeat & Energetic', recommended: false },
  { name: 'Achernar', gender: 'female', style: 'Soft', label: 'Achernar — Soft & Polite', recommended: false },
  { name: 'Gacrux', gender: 'female', style: 'Mature', label: 'Gacrux — Mature & Trustworthy', recommended: false },
  { name: 'Pulcherrima', gender: 'female', style: 'Forward', label: 'Pulcherrima — Forward & Direct', recommended: false },
  // Male Studio Voices (16) — Top Super-Natural Conversational Picks First
  { name: 'Achird', gender: 'male', style: 'Friendly', label: 'Achird — Friendly & Approachable (⭐ Recommended)', recommended: true },
  { name: 'Puck', gender: 'male', style: 'Upbeat', label: 'Puck — Upbeat & Youthful (⭐ Recommended)', recommended: true },
  { name: 'Algieba', gender: 'male', style: 'Smooth', label: 'Algieba — Smooth & Calm (⭐ Recommended)', recommended: true },
  { name: 'Enceladus', gender: 'male', style: 'Breathy', label: 'Enceladus — Breathy & Warm (⭐ Recommended)', recommended: true },
  { name: 'Umbriel', gender: 'male', style: 'Easy-going', label: 'Umbriel — Easy-going & Calm', recommended: false },
  { name: 'Zubenelgenubi', gender: 'male', style: 'Casual', label: 'Zubenelgenubi — Casual & Chill', recommended: false },
  { name: 'Iapetus', gender: 'male', style: 'Clear', label: 'Iapetus — Clear & Steady', recommended: false },
  { name: 'Charon', gender: 'male', style: 'Informative', label: 'Charon — Informative & Deep', recommended: false },
  { name: 'Fenrir', gender: 'male', style: 'Excitable', label: 'Fenrir — Excitable & Dynamic', recommended: false },
  { name: 'Orus', gender: 'male', style: 'Firm', label: 'Orus — Firm & Authoritative', recommended: false },
  { name: 'Alnilam', gender: 'male', style: 'Firm', label: 'Alnilam — Firm & Confident', recommended: false },
  { name: 'Schedar', gender: 'male', style: 'Even', label: 'Schedar — Even & Balanced', recommended: false },
  { name: 'Rasalgethi', gender: 'male', style: 'Informative', label: 'Rasalgethi — Informative & Crisp', recommended: false },
  { name: 'Sadachbia', gender: 'male', style: 'Lively', label: 'Sadachbia — Lively & Cheerful', recommended: false },
  { name: 'Sadaltager', gender: 'male', style: 'Knowledgeable', label: 'Sadaltager — Knowledgeable Mentor', recommended: false },
  { name: 'Algenib', gender: 'male', style: 'Gravelly', label: 'Algenib — Gravelly & Deep', recommended: false }
];

const GEMINI_VOICE_BY_LOWER = new Map(GEMINI_VOICES.map(v => [v.name.toLowerCase(), v]));

const VOICE_STYLE_PRESETS = [
  { id: 'super_natural', label: 'Super-Natural Human (⭐ ස්වභාවික හිතවත් කතා විලාසය)' },
  { id: 'warm_caring', label: 'Warm & Caring (සෙනෙහෙවන්ත හා මෘදු)' },
  { id: 'cheerful_sales', label: 'Cheerful & Energetic (ප්‍රබෝධමත් අලෙවිකරණ)' },
  { id: 'luxury_calm', label: 'Luxury & Refined (උසස් හා සන්සුන්)' },
  { id: 'crisp_clear', label: 'Crisp & Concise (පැහැදිලි හා කෙටි)' },
  { id: 'raw_neutral', label: 'Raw Standard (සාමාන්‍ය කියවීම)' }
];

const VOICE_STYLE_IDS = new Set(VOICE_STYLE_PRESETS.map(s => s.id));

const VOICE_QUALITY_OPTIONS = [
  { id: 'flash_hd', label: 'Gemini 2.5 Flash HD (⚡ වේගවත් + ස්වභාවික)', models: ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'] },
  { id: 'pro_studio', label: 'Gemini 2.5 Pro Studio (✨ උපරිම ස්වභාවික Studio Quality)', models: ['gemini-2.5-pro-preview-tts', 'gemini-2.5-flash-preview-tts'] }
];

function resolveGeminiVoiceName(input, fallback = 'Leda') {
  const clean = String(input || '').trim();
  if (!clean) return fallback;
  const hit = GEMINI_VOICE_BY_LOWER.get(clean.toLowerCase());
  return hit ? hit.name : fallback;
}

function resolveVoiceStylePreset(input, aiPersona = '') {
  const clean = String(input || '').trim().toLowerCase();
  if (clean && VOICE_STYLE_IDS.has(clean)) return clean;
  const persona = String(aiPersona || '').toUpperCase();
  if (persona === 'LUXURY_EXECUTIVE') return 'luxury_calm';
  if (persona === 'ENERGETIC_SALES') return 'cheerful_sales';
  if (persona === 'DIRECT_CRISP') return 'crisp_clear';
  return 'super_natural';
}

function resolveGeminiTtsModels(voiceTtsQuality = 'flash_hd') {
  if (String(voiceTtsQuality || '').trim().toLowerCase() === 'pro_studio') {
    return ['gemini-2.5-pro-preview-tts', 'gemini-2.5-flash-preview-tts'];
  }
  return ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
}

function buildNaturalTtsPrompt(speechText, { speechLang = 'si', voiceStyle = 'super_natural', aiPersona = '' } = {}) {
  const text = String(speechText || '').trim();
  if (!text) return '';
  const style = resolveVoiceStylePreset(voiceStyle, aiPersona);
  if (style === 'raw_neutral') return text;

  const langHint = speechLang === 'si'
    ? 'native Sri Lankan Sinhala speaker'
    : (speechLang === 'ta' ? 'native Sri Lankan Tamil speaker' : 'natural warm English speaker');

  const styleCues = {
    super_natural: `Speak like a real, friendly ${langHint} sending a genuine WhatsApp voice note with warm conversational rhythm, natural micro-pauses at commas, and a gentle welcoming smile`,
    warm_caring: `Speak as a deeply warm, caring, attentive ${langHint} customer support friend with soft reassuring inflection and natural breathing pauses`,
    cheerful_sales: `Speak as an upbeat, smiling, enthusiastically helpful ${langHint} store advisor with lively warmth and smooth natural cadence`,
    luxury_calm: `Speak as a poised, unhurried, refined luxury concierge ${langHint} with smooth velvet resonance and calm warmth`,
    crisp_clear: `Speak as a helpful, polite, articulate ${langHint} specialist at an easy conversational pace with crisp clear pronunciation`
  };

  const cue = styleCues[style] || styleCues.super_natural;
  return `${cue}:\n${text}`;
}

function buildTtsCacheKey(speechText, voiceProfile = 'Leda', provider = 'gemini_first', langCode = '', variantTag = '') {
  const normalized = String(speechText || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const langSuffix = langCode ? `|${String(langCode).trim().toLowerCase()}` : '';
  const varSuffix = variantTag ? `|${String(variantTag).trim().toLowerCase()}` : '';
  return crypto
    .createHash('sha256')
    .update(`${String(provider || 'gemini_first')}|${String(voiceProfile || 'Leda')}|${normalized}${langSuffix}${varSuffix}`)
    .digest('hex');
}

function getCachedTtsOgg(key) {
  if (!key) return null;
  const now = Date.now();

  if (memCache.has(key)) {
    const entry = memCache.get(key);
    if (entry && entry.buffer && (now - entry.createdAt) < CACHE_TTL_MS) {
      // Refresh LRU insertion order
      memCache.delete(key);
      memCache.set(key, entry);
      cacheStats.hits += 1;
      cacheStats.bytesSaved += entry.buffer.length;
      return {
        buffer: entry.buffer,
        audioBase64: entry.buffer.toString('base64'),
        mimeType: 'audio/ogg; codecs=opus',
        cached: true
      };
    }
    memCache.delete(key);
  }

  try {
    const diskPath = path.join(CACHE_DIR, `${key}.ogg`);
    if (fs.existsSync(diskPath)) {
      const stat = fs.statSync(diskPath);
      if ((now - stat.mtimeMs) < CACHE_TTL_MS) {
        const buf = fs.readFileSync(diskPath);
        if (buf && buf.length > 16) {
          if (memCache.size >= MAX_MEM_ENTRIES) {
            const oldestKey = memCache.keys().next().value;
            if (oldestKey) memCache.delete(oldestKey);
          }
          memCache.set(key, { buffer: buf, createdAt: stat.mtimeMs });
          cacheStats.hits += 1;
          cacheStats.bytesSaved += buf.length;
          return {
            buffer: buf,
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/ogg; codecs=opus',
            cached: true
          };
        }
      } else {
        try { fs.unlinkSync(diskPath); } catch (_) {}
      }
    }
  } catch (_) {}

  cacheStats.misses += 1;
  return null;
}

function setCachedTtsOgg(key, oggBuffer) {
  if (!key || !Buffer.isBuffer(oggBuffer) || oggBuffer.length < 16) return false;
  if (memCache.has(key)) memCache.delete(key);
  if (memCache.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memCache.keys().next().value;
    if (oldestKey) memCache.delete(oldestKey);
  }
  memCache.set(key, { buffer: oggBuffer, createdAt: Date.now() });

  if (!ensureCacheDir()) return true;
  try {
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.ogg`), oggBuffer);
    const files = fs.readdirSync(CACHE_DIR)
      .filter(f => f.endsWith('.ogg'))
      .map(f => {
        const full = path.join(CACHE_DIR, f);
        try { return { full, mtimeMs: fs.statSync(full).mtimeMs }; } catch (_) { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => a.mtimeMs - b.mtimeMs);
    if (files.length > MAX_DISK_FILES) {
      const toRemove = files.slice(0, files.length - MAX_DISK_FILES);
      for (const item of toRemove) {
        try { fs.unlinkSync(item.full); } catch (_) {}
      }
    }
  } catch (_) {}
  return true;
}

function getTtsCacheStats() {
  let diskEntries = 0;
  try {
    if (fs.existsSync(CACHE_DIR)) {
      diskEntries = fs.readdirSync(CACHE_DIR).filter(f => f.endsWith('.ogg')).length;
    }
  } catch (_) {}
  const totalLookups = cacheStats.hits + cacheStats.misses;
  const hitRate = totalLookups > 0 ? Math.round((cacheStats.hits / totalLookups) * 100) : 0;
  return {
    hits: cacheStats.hits,
    misses: cacheStats.misses,
    hitRate,
    entries: Math.max(memCache.size, diskEntries),
    memEntries: memCache.size,
    diskEntries,
    bytesSaved: cacheStats.bytesSaved
  };
}

function clearTtsCache() {
  memCache.clear();
  cacheStats.hits = 0;
  cacheStats.misses = 0;
  cacheStats.bytesSaved = 0;
  try {
    if (fs.existsSync(CACHE_DIR)) {
      for (const f of fs.readdirSync(CACHE_DIR)) {
        if (f.endsWith('.ogg')) {
          try { fs.unlinkSync(path.join(CACHE_DIR, f)); } catch (_) {}
        }
      }
    }
  } catch (_) {}
  return getTtsCacheStats();
}

// ─── Backup Neural TTS & Owner Voice Cloning ──────────────────────────────────
function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function selectAzureVoice(speechText, settings = {}, targetLang = '') {
  const configured = String(settings.azureTtsVoice || '').trim();
  if (configured && configured !== 'auto') {
    return configured;
  }
  const s = String(speechText || '');
  if (/[\u0D80-\u0DFF]/.test(s)) return 'si-LK-ThiliniNeural';
  if (/[\u0B80-\u0BFF]/.test(s)) return 'ta-LK-SaranyaNeural';
  const langLower = String(targetLang || '').trim().toLowerCase();
  if (langLower === 'si' || langLower.includes('sinhala') || langLower.includes('singlish')) {
    return 'si-LK-ThiliniNeural';
  }
  if (langLower === 'ta' || langLower.includes('tamil') || langLower.includes('tanglish')) {
    return 'ta-LK-SaranyaNeural';
  }
  if (langLower === 'en' || langLower.includes('english')) {
    return 'en-US-JennyNeural';
  }
  return 'en-US-JennyNeural';
}

function getLangCodeFromAzureVoice(voiceName) {
  const m = String(voiceName || '').match(/^([a-z]{2}-[A-Z]{2})-/);
  return m ? m[1] : 'en-US';
}

async function synthesizeWithElevenLabs(speechText, settings = {}, fetchFn = fetch) {
  const apiKey = String(settings.elevenlabsApiKey || '').trim();
  const voiceId = String(settings.elevenlabsVoiceId || '').trim();
  if (!apiKey || !voiceId || !speechText) return null;

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey,
        Accept: 'audio/mpeg'
      },
      body: JSON.stringify({
        text: speechText,
        model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.45, similarity_boost: 0.78 }
      }),
      signal: AbortSignal.timeout(25000)
    });
    if (!res || !res.ok) {
      const errText = res ? await res.text().catch(() => '') : 'No response';
      console.warn(`[ElevenLabs TTS] Failed (${res ? res.status : 'ERR'}): ${String(errText).slice(0, 120)}`);
      return null;
    }
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    if (buf.length < 32) return null;
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      isGemini: false
    };
  } catch (err) {
    console.warn('[ElevenLabs TTS] Attempt error:', err && err.message ? err.message : err);
    return null;
  }
}

async function synthesizeWithAzureNeural(speechText, settings = {}, fetchFn = fetch, targetLang = '') {
  const apiKey = String(settings.azureTtsKey || '').trim();
  const region = String(settings.azureTtsRegion || 'eastasia').trim() || 'eastasia';
  if (!apiKey || !speechText) return null;

  const voiceName = selectAzureVoice(speechText, settings, targetLang);
  const xmlLang = getLangCodeFromAzureVoice(voiceName);
  const ssml = `<speak version='1.0' xml:lang='${xmlLang}'><voice name='${escapeXml(voiceName)}'>${escapeXml(speechText)}</voice></speak>`;
  const url = `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`;

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': apiKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3'
      },
      body: ssml,
      signal: AbortSignal.timeout(25000)
    });
    if (!res || !res.ok) {
      const errText = res ? await res.text().catch(() => '') : 'No response';
      console.warn(`[Azure Neural TTS] Failed (${res ? res.status : 'ERR'}): ${String(errText).slice(0, 120)}`);
      return null;
    }
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    if (buf.length < 32) return null;
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'azure',
      voiceName,
      isGemini: false
    };
  } catch (err) {
    console.warn('[Azure Neural TTS] Attempt error:', err && err.message ? err.message : err);
    return null;
  }
}

function getTtsProviderOrder(ttsProvider = 'gemini_first') {
  if (ttsProvider === 'elevenlabs_first') return ['elevenlabs', 'gemini', 'azure'];
  if (ttsProvider === 'azure_first') return ['azure', 'gemini', 'elevenlabs'];
  return ['gemini', 'elevenlabs', 'azure'];
}

async function synthesizeBackupNeuralTts(speechText, settings = {}, fetchFn = fetch) {
  const order = getTtsProviderOrder(settings.ttsProvider).filter(p => p !== 'gemini');
  for (const prov of order) {
    if (prov === 'elevenlabs') {
      const r = await synthesizeWithElevenLabs(speechText, settings, fetchFn);
      if (r && r.audioBase64) return r;
    } else if (prov === 'azure') {
      const r = await synthesizeWithAzureNeural(speechText, settings, fetchFn);
      if (r && r.audioBase64) return r;
    }
  }
  return null;
}

// ─── Real-Time AI Logcat Ring Buffer & API Health Snapshot ────────────────────
function recordAiLog(entry = {}) {
  const evt = {
    id: crypto.randomUUID ? crypto.randomUUID() : `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    category: String(entry.category || 'system').toLowerCase(),
    model: entry.model || '-',
    provider: entry.provider || 'gemini',
    status: entry.status || 'ok',
    latencyMs: typeof entry.latencyMs === 'number' ? Math.round(entry.latencyMs) : null,
    businessId: entry.businessId || null,
    phone: entry.phone || null,
    summary: String(entry.summary || '').slice(0, 260),
    detail: entry.detail ? String(entry.detail).slice(0, 600) : ''
  };

  aiLogs.push(evt);
  if (aiLogs.length > MAX_LOG_ENTRIES) {
    aiLogs.splice(0, aiLogs.length - MAX_LOG_ENTRIES);
  }

  for (const listener of aiLogListeners) {
    try { listener(evt); } catch (_) {}
  }
  return evt;
}

function onAiLog(listener) {
  if (typeof listener !== 'function') return () => {};
  aiLogListeners.add(listener);
  return () => aiLogListeners.delete(listener);
}

function getAiLogs({ category = '', limit = 80, businessId = null } = {}) {
  const cleanCat = String(category || '').trim().toLowerCase();
  const max = Math.max(1, Math.min(200, Number(limit) || 80));
  let filtered = aiLogs;
  if (cleanCat && cleanCat !== 'all') {
    filtered = filtered.filter(l => l.category === cleanCat);
  }
  if (businessId && businessId !== 'all') {
    filtered = filtered.filter(l => !l.businessId || l.businessId === businessId);
  }
  return filtered.slice(-max).reverse();
}

function getApiHealthSnapshot(pooledKeys = [], keyCooldowns = new Map(), modelUnavailableUntil = new Map()) {
  const now = Date.now();
  const keys = (Array.isArray(pooledKeys) ? pooledKeys : []).map((k, idx) => {
    const str = String(k || '').trim();
    const masked = str.length >= 6 ? `...${str.slice(-4)}` : '****';
    const until = keyCooldowns instanceof Map ? (keyCooldowns.get(str) || 0) : 0;
    const cooldownRemainingSec = until > now ? Math.ceil((until - now) / 1000) : 0;
    return {
      index: idx + 1,
      masked,
      status: cooldownRemainingSec > 0 ? 'cooldown' : 'ready',
      cooldownRemainingSec
    };
  });

  const unavailableModels = [];
  if (modelUnavailableUntil instanceof Map) {
    for (const [model, until] of modelUnavailableUntil.entries()) {
      if (until > now) {
        unavailableModels.push({
          model,
          remainingSec: Math.ceil((until - now) / 1000)
        });
      }
    }
  }

  return {
    totalKeys: keys.length,
    readyKeys: keys.filter(k => k.status === 'ready').length,
    keys,
    unavailableModels,
    ttsCache: getTtsCacheStats()
  };
}

module.exports = {
  GEMINI_VOICES,
  VOICE_STYLE_PRESETS,
  VOICE_QUALITY_OPTIONS,
  resolveGeminiVoiceName,
  resolveVoiceStylePreset,
  resolveGeminiTtsModels,
  buildNaturalTtsPrompt,
  buildTtsCacheKey,
  getCachedTtsOgg,
  setCachedTtsOgg,
  getTtsCacheStats,
  clearTtsCache,
  escapeXml,
  selectAzureVoice,
  synthesizeWithElevenLabs,
  synthesizeWithAzureNeural,
  getTtsProviderOrder,
  synthesizeBackupNeuralTts,
  recordAiLog,
  onAiLog,
  getAiLogs,
  getApiHealthSnapshot
};
