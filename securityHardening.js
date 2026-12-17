// ─── OmniSix AI Security Hardening Suite (Zero-Dep Node Crypto) ───────────────
// 1. Strict Exact-Origin CORS Guard
// 2. AES-256-GCM Secret Encryption at Rest, Masking & Settings Allowlist
// 3. Private Media Auth, Signed Tokens & Stored-XSS Safe MIME Headers
// 4. Zero-Dep RFC-6238 TOTP 2FA (Google Authenticator Compatible)

const crypto = require('crypto');

const EXPLICIT_ALLOWED_ORIGINS = new Set([
  'https://omnisixai.onrender.com',
  'https://omnisix-ai.onrender.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);

function getAllowedCorsOriginsSet() {
  const extra = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const combined = new Set(EXPLICIT_ALLOWED_ORIGINS);
  for (const o of extra) {
    try {
      const u = new URL(o);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        combined.add(u.origin);
      }
    } catch (_) {}
  }
  return combined;
}

function isAllowedCorsOrigin(origin, hostHeader = '') {
  if (!origin) return { allowed: true, allowOrigin: null };
  let parsed;
  try {
    parsed = new URL(String(origin).trim());
  } catch (_) {
    return { allowed: false, allowOrigin: null };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, allowOrigin: null };
  }

  const exactOrigin = parsed.origin;
  const cleanHost = String(hostHeader || '').trim().toLowerCase();
  if (cleanHost && parsed.host.toLowerCase() === cleanHost) {
    return { allowed: true, allowOrigin: exactOrigin };
  }

  // Allow any localhost / 127.0.0.1 dev port over HTTP/HTTPS
  if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
    return { allowed: true, allowOrigin: exactOrigin };
  }

  if (getAllowedCorsOriginsSet().has(exactOrigin)) {
    return { allowed: true, allowOrigin: exactOrigin };
  }

  return { allowed: false, allowOrigin: null };
}

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  const ipv4Mapped = h.startsWith('::ffff:') ? h.slice(7) : h;
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipv4Mapped);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  // IPv6 private/link-local ranges
  if (h.includes(':')) {
    if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:')) {
      return true;
    }
  }
  return false;
}

function validatePublicHttpsUrl(rawUrl, { allowHttp = false } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'URL is required' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (_) {
    return { valid: false, error: 'Invalid URL format' };
  }
  const allowedProto = allowHttp ? (parsed.protocol === 'https:' || parsed.protocol === 'http:') : (parsed.protocol === 'https:');
  if (!allowedProto) {
    return { valid: false, error: 'Only public HTTPS URLs are allowed' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials in URL are not allowed' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { valid: false, error: 'Private, loopback, and internal network URLs are blocked' };
  }
  return { valid: true, url: parsed.toString(), hostname: parsed.hostname };
}

// ─── 2. AES-256-GCM Secret Encryption at Rest, Masking & Allowlist ────────────
let cachedEncKey = null;
let cachedEncSource = null;
let warnedMissingEncKey = false;

function getEncryptionKey() {
  if (!process.env.ENCRYPTION_KEY && process.env.NODE_ENV === 'production' && !warnedMissingEncKey) {
    warnedMissingEncKey = true;
    console.warn('[security] WARNING: ENCRYPTION_KEY env var is not set in production! Falling back to ADMIN_PASSWORD — rotating ADMIN_PASSWORD without setting ENCRYPTION_KEY will invalidate existing encrypted API keys.');
  }
  const secretSrc = process.env.ENCRYPTION_KEY || process.env.ADMIN_PASSWORD || 'fallback-dev-key';
  if (cachedEncKey && cachedEncSource === secretSrc) return cachedEncKey;
  cachedEncSource = secretSrc;
  cachedEncKey = crypto.scryptSync(secretSrc, 'omnisix-sec-v1', 32);
  return cachedEncKey;
}

function encryptSecret(plaintext) {
  if (plaintext === undefined || plaintext === null) return '';
  const str = String(plaintext).trim();
  if (!str) return '';
  if (str.startsWith('enc:v1:')) return str;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(value) {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (!str) return '';
  if (!str.startsWith('enc:v1:')) return str;
  const parts = str.split(':');
  if (parts.length !== 5) return '';
  try {
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const data = Buffer.from(parts[4], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

function isMaskedSecret(value) {
  return typeof value === 'string' && value.includes('••••');
}

function maskSecret(value) {
  const plain = decryptSecret(value).trim();
  if (!plain) return '';
  if (plain.length > 6) return `••••${plain.slice(-4)}`;
  return '••••••••';
}

function parseGeminiKeysList(input, maxKeys = 25, { deduplicate = true } = {}) {
  const rawItems = Array.isArray(input) ? input : (typeof input === 'string' ? [input] : []);
  const out = [];
  const seen = new Set();
  for (const item of rawItems) {
    if (typeof item !== 'string') continue;
    const parts = item.split(/[\r\n,;\s]+/);
    for (const part of parts) {
      const clean = part.trim();
      if (!clean || (deduplicate && seen.has(clean))) continue;
      if (deduplicate) seen.add(clean);
      out.push(clean);
      if (out.length >= maxKeys) return out;
    }
  }
  return out;
}

function makeGeminiKeyId(plainKey) {
  return crypto.createHash('sha256').update(String(plainKey || '').trim()).digest('hex').slice(0, 12);
}

function maskGeminiKeyPreview(plainKey) {
  const plain = decryptSecret(plainKey).trim();
  if (!plain) return '';
  if (plain.length > 10) return `${plain.slice(0, 6)}••••${plain.slice(-4)}`;
  return maskSecret(plain);
}

const SECRET_TOP_KEYS = ['geminiApiKey', 'elevenlabsApiKey', 'azureTtsKey'];
const SECRET_NESTED_KEYS = [
  ['paymentGateway', 'merchantSecret'],
  ['paymentGateway', 'kokoApiKey'],
  ['courierApi', 'apiKey'],
  ['courierApi', 'webhookSecret'],
  ['metaCloudApi', 'token'],
  ['metaCloudApi', 'appSecret'],
  ['metaOmnichannel', 'pageAccessToken'],
  ['metaOmnichannel', 'appSecret'],
  ['googleSheets', 'secret']
];

const ALLOWED_SETTINGS_KEYS = new Set([
  'aiPersona',
  'aiName',
  'assistantTitle',
  'voiceProfile',
  'voiceStyle',
  'voiceTtsQuality',
  'voiceReplyMode',
  'ttsProvider',
  'ttsCacheEnabled',
  'elevenlabsApiKey',
  'elevenlabsVoiceId',
  'azureTtsKey',
  'azureTtsRegion',
  'azureTtsVoice',
  'deliveryFeeColombo',
  'deliveryFeeSuburbs',
  'deliveryFeeOutstation',
  'typingDelaySeconds',
  'isWorkingHoursEnabled',
  'businessTimezone',
  'openTime',
  'closeTime',
  'weeklySchedule',
  'closedMessage',
  'humanTakeoverDurationMinutes',
  'isAntiBanSpacedBroadcast',
  'isSmartUpsellEnabled',
  'isSmartNegotiationEnabled',
  'isArchetypeProfilingEnabled',
  'isAngryEscalationEnabled',
  'isFollowUpEnabled',
  'followUpDelayHours',
  'followUpMessage',
  'isFollowUpStage2Enabled',
  'followUpStage2DelayHours',
  'followUpStage2Message',
  'isFollowUpStage3Enabled',
  'followUpStage3DelayHours',
  'followUpStage3Message',
  'quietHoursEnabled',
  'quietHoursStart',
  'quietHoursEnd',
  'ownerAlertPhone',
  'isOwnerAlertEnabled',
  'languageReplyMode',
  'isInteractiveButtonsEnabled',
  'agentQuickButtons',
  'isDeliveryDetailsEnabled',
  'isCourierCodEnabled',
  'isBankDepositEnabled',
  'isDeliveryFeesVisible',
  'isAddressCollectionEnabled',
  'deliveryPolicyText',
  'bankDepositDetails',
  'customDeliveryNote',
  'paymentGateway',
  'courierApi',
  'metaCloudApi',
  'metaOmnichannel',
  'googleSheets',
  'widget',
  'geminiApiKey',
  'geminiApiKeys',
  'datasetSyncUrl',
  'datasetAutoSyncEnabled',
  'datasetLastSyncedAt',
  'datasetLastSyncRows'
]);

const FORBIDDEN_OBJ_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function deepCloneClean(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(deepCloneClean);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_OBJ_KEYS.has(k)) continue;
    out[k] = deepCloneClean(v);
  }
  return out;
}

function sanitizeSettingsUpdate(rawBody = {}, existingSettings = {}) {
  const safeExisting = deepCloneClean(existingSettings || {});
  const updates = {};
  if (!rawBody || typeof rawBody !== 'object') return updates;

  const hasGeminiListInput = Object.prototype.hasOwnProperty.call(rawBody, 'geminiApiKeys');

  for (const [key, val] of Object.entries(rawBody)) {
    if (FORBIDDEN_OBJ_KEYS.has(key) || !ALLOWED_SETTINGS_KEYS.has(key)) continue;

    if (key === 'geminiApiKeys') {
      const existingPlain = parseGeminiKeysList([
        ...(Array.isArray(safeExisting.geminiApiKeys) ? safeExisting.geminiApiKeys : []),
        safeExisting.geminiApiKey || ''
      ].map(k => decryptSecret(k).trim()).filter(Boolean), 25);
      const existingByMask = new Map();
      for (const ek of existingPlain) {
        existingByMask.set(maskSecret(ek), ek);
        existingByMask.set(maskGeminiKeyPreview(ek), ek);
      }

      const incomingCandidates = parseGeminiKeysList(val, 25);
      const resolvedPlain = [];
      const seenPlain = new Set();
      for (const cand of incomingCandidates) {
        let actual = cand;
        if (isMaskedSecret(cand)) {
          actual = existingByMask.get(cand) || '';
        }
        actual = String(actual || '').trim();
        if (!actual || actual.length < 15 || seenPlain.has(actual)) continue;
        seenPlain.add(actual);
        resolvedPlain.push(actual);
      }
      updates.geminiApiKeys = resolvedPlain.map(k => encryptSecret(k));
      if (!Object.prototype.hasOwnProperty.call(rawBody, 'geminiApiKey')) {
        updates.geminiApiKey = updates.geminiApiKeys[0] || '';
      }
      continue;
    }

    if (SECRET_TOP_KEYS.includes(key)) {
      if (isMaskedSecret(val)) {
        updates[key] = safeExisting[key] || '';
      } else {
        const cleanVal = String(val || '').trim();
        updates[key] = cleanVal ? encryptSecret(cleanVal) : '';
      }
      continue;
    }

    const nestedMatches = SECRET_NESTED_KEYS.filter(([parent]) => parent === key);
    if (nestedMatches.length > 0 && val && typeof val === 'object' && !Array.isArray(val)) {
      const mergedParent = { ...(safeExisting[key] && typeof safeExisting[key] === 'object' ? safeExisting[key] : {}), ...deepCloneClean(val) };
      const existingParent = (safeExisting[key] && typeof safeExisting[key] === 'object') ? safeExisting[key] : {};
      for (const [, secretKey] of nestedMatches) {
        if (Object.prototype.hasOwnProperty.call(val, secretKey)) {
          if (isMaskedSecret(val[secretKey])) {
            mergedParent[secretKey] = existingParent[secretKey] || '';
          } else {
            const cleanSub = String(val[secretKey] || '').trim();
            mergedParent[secretKey] = cleanSub ? encryptSecret(cleanSub) : '';
          }
        }
      }
      updates[key] = mergedParent;
      continue;
    }

    updates[key] = deepCloneClean(val);
  }

  // Keep single geminiApiKey and multi geminiApiKeys pool synchronized & encrypted
  if (hasGeminiListInput && Object.prototype.hasOwnProperty.call(updates, 'geminiApiKey')) {
    const primaryPlain = decryptSecret(updates.geminiApiKey || '').trim();
    const listPlain = (updates.geminiApiKeys || []).map(k => decryptSecret(k).trim()).filter(Boolean);
    if (primaryPlain && primaryPlain.length >= 15 && !listPlain.includes(primaryPlain)) {
      const merged = [primaryPlain, ...listPlain].slice(0, 25);
      updates.geminiApiKeys = merged.map(k => encryptSecret(k));
    } else if (!primaryPlain && listPlain.length > 0) {
      updates.geminiApiKey = updates.geminiApiKeys[0];
    }
  } else if (!hasGeminiListInput && Object.prototype.hasOwnProperty.call(updates, 'geminiApiKey')) {
    const singlePlain = decryptSecret(updates.geminiApiKey || '').trim();
    const existingListPlain = parseGeminiKeysList(
      (Array.isArray(safeExisting.geminiApiKeys) ? safeExisting.geminiApiKeys : []).map(k => decryptSecret(k).trim()),
      25
    );
    if (singlePlain && singlePlain.length >= 15) {
      const merged = [singlePlain, ...existingListPlain.filter(k => k !== singlePlain)].slice(0, 25);
      updates.geminiApiKeys = merged.map(k => encryptSecret(k));
    } else if (!singlePlain && existingListPlain.length <= 1) {
      updates.geminiApiKeys = [];
    }
  }

  return updates;
}

function decryptSettingsObject(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object') return settingsObj;
  const cloned = deepCloneClean(settingsObj);
  for (const k of SECRET_TOP_KEYS) {
    if (typeof cloned[k] === 'string' && cloned[k].startsWith('enc:v1:')) {
      cloned[k] = decryptSecret(cloned[k]);
    }
  }
  const decryptedPool = [];
  const seen = new Set();
  if (Array.isArray(cloned.geminiApiKeys)) {
    for (const item of cloned.geminiApiKeys) {
      const plain = decryptSecret(item).trim();
      if (plain && !seen.has(plain)) {
        seen.add(plain);
        decryptedPool.push(plain);
      }
    }
  }
  const singlePlain = String(cloned.geminiApiKey || '').trim();
  if (singlePlain && !seen.has(singlePlain)) {
    decryptedPool.unshift(singlePlain);
  }
  cloned.geminiApiKeys = decryptedPool.slice(0, 25);
  if (!cloned.geminiApiKey && cloned.geminiApiKeys.length > 0) {
    cloned.geminiApiKey = cloned.geminiApiKeys[0];
  }
  for (const [parent, child] of SECRET_NESTED_KEYS) {
    if (cloned[parent] && typeof cloned[parent] === 'object' && typeof cloned[parent][child] === 'string') {
      if (cloned[parent][child].startsWith('enc:v1:')) {
        cloned[parent][child] = decryptSecret(cloned[parent][child]);
      }
    }
  }
  return cloned;
}

function maskSettingsForClient(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object') return {};
  const cloned = decryptSettingsObject(settingsObj);
  const hasSecrets = {};
  const rawKeyList = Array.isArray(cloned.geminiApiKeys) ? cloned.geminiApiKeys.filter(k => String(k || '').trim().length > 0) : [];
  hasSecrets.geminiApiKeys = rawKeyList.length > 0;
  cloned.geminiApiKeys = rawKeyList.map(k => maskSecret(k));
  cloned.geminiApiKeyCount = rawKeyList.length;
  for (const k of SECRET_TOP_KEYS) {
    const raw = String(cloned[k] || '').trim();
    hasSecrets[k] = raw.length > 0;
    cloned[k] = maskSecret(raw);
  }
  for (const [parent, child] of SECRET_NESTED_KEYS) {
    if (cloned[parent] && typeof cloned[parent] === 'object') {
      const raw = String(cloned[parent][child] || '').trim();
      hasSecrets[`${parent}.${child}`] = raw.length > 0;
      cloned[parent][child] = maskSecret(raw);
    }
  }
  cloned._hasSecrets = hasSecrets;
  return cloned;
}

// ─── 3. Private Media Access Control & Stored-XSS Safe MIME Headers ──────────
const SAFE_INLINE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp4',
  'audio/webm',
  'video/mp4',
  'application/pdf'
]);

function resolveSafeMediaHeaders(mimeType) {
  const cleanMime = String(mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (SAFE_INLINE_MIMES.has(cleanMime)) {
    const headers = { 'Content-Type': cleanMime };
    if (cleanMime === 'application/pdf') {
      headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
    }
    return { inline: true, mimeType: cleanMime, headers };
  }
  return {
    inline: false,
    mimeType: 'application/octet-stream',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="file.bin"',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff'
    }
  };
}

const PRIVATE_MEDIA_SOURCES = new Set([
  'wa_slip',
  'wa_voice_in',
  'wa_voice_out',
  'wa_image_in',
  'wa_doc_in'
]);

function isPrivateMediaMeta(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.private === true) return true;
  if (meta.source && PRIVATE_MEDIA_SOURCES.has(String(meta.source))) return true;
  if (meta.sender === 'agent') return true;
  return false;
}

function getMediaSigningSecret() {
  return process.env.MEDIA_SIGNING_SECRET || process.env.ADMIN_PASSWORD || 'fallback-dev-media-sign';
}

function signMediaToken(mediaId, businessId = '', ttlSec = 3600) {
  const exp = Math.floor(Date.now() / 1000) + Math.max(30, Number(ttlSec) || 3600);
  const sig = crypto
    .createHmac('sha256', getMediaSigningSecret())
    .update(`${String(mediaId)}|${String(businessId || '')}|${exp}`)
    .digest('hex');
  return { sig, exp };
}

function verifyMediaToken(mediaId, sig, exp, businessId = '') {
  if (!mediaId || !sig || !exp) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const tryVerify = (bId) => {
    const expected = crypto
      .createHmac('sha256', getMediaSigningSecret())
      .update(`${String(mediaId)}|${String(bId || '')}|${expNum}`)
      .digest('hex');
    const a = Buffer.from(String(sig));
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  return tryVerify(businessId) || (businessId ? tryVerify('') : false);
}

// ─── 4. Zero-Dep RFC-6238 TOTP Authenticator 2FA ──────────────────────────────
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function buildTotpOtpAuthUri(secretBase32, accountName = 'SuperAdmin', issuer = 'OmniSix AI') {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function computeTotpForCounter(secretBase32, counter) {
  const key = base32Decode(secretBase32);
  if (!key || key.length === 0) return '';
  const buf = Buffer.alloc(8);
  let high = Math.floor(counter / 0x100000000);
  let low = counter >>> 0;
  buf.writeUInt32BE(high, 0);
  buf.writeUInt32BE(low, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1000000).padStart(6, '0');
}

function computeTotpAtTime(secretBase32, epochMs = Date.now()) {
  const counter = Math.floor(Math.floor(epochMs / 1000) / 30);
  return computeTotpForCounter(secretBase32, counter);
}

function verifyTotpCode(secretBase32, codeInput, nowMs = Date.now()) {
  const cleanCode = String(codeInput || '').trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode) || !secretBase32) return false;
  const step = Math.floor(Math.floor(nowMs / 1000) / 30);
  const a = Buffer.from(cleanCode);
  for (let delta = -1; delta <= 1; delta += 1) {
    const candidate = computeTotpForCounter(secretBase32, step + delta);
    const b = Buffer.from(candidate);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

module.exports = {
  isAllowedCorsOrigin,
  isPrivateOrLocalHostname,
  validatePublicHttpsUrl,
  encryptSecret,
  decryptSecret,
  isMaskedSecret,
  maskSecret,
  parseGeminiKeysList,
  makeGeminiKeyId,
  maskGeminiKeyPreview,
  sanitizeSettingsUpdate,
  decryptSettingsObject,
  maskSettingsForClient,
  ALLOWED_SETTINGS_KEYS,
  resolveSafeMediaHeaders,
  isPrivateMediaMeta,
  signMediaToken,
  verifyMediaToken,
  generateTotpSecret,
  buildTotpOtpAuthUri,
  computeTotpAtTime,
  verifyTotpCode
};
