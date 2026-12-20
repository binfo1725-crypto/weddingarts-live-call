
function renderFollowUpTemplate(template, lead, biz) {
  const hasRealName = lead.customerName && lead.customerName !== 'Customer' && !/^\d+$/.test(lead.customerName);
  const customerGreeting = hasRealName ? lead.customerName : 'ඔබ';
  const prodName = lead.productName || 'භාණ්ඩය';

  let rendered = template
    .replace(/{customer}/gi, customerGreeting)
    .replace(/{name}/gi, customerGreeting)
    .replace(/{store}/gi, biz.name || 'OmniSix Store')
    .replace(/{product}/gi, prodName)
    .replace(/{inquiry}/gi, (lead.lastInquiryText || '').replace(/^[\u{1F300}-\u{1F9FF}]\s*/u, '').slice(0, 50));

  rendered = rendered.replace(/\*\s*\*|\*\*/g, '').replace(/Hi\s*!\s*👋/i, 'Hi! 👋');
  return rendered;
}

// OmniSix Live AI Call Server
// Real-time Voice Call Server for WEDDING ARTS & OMNISIX AI PRO
// Full Dataset Integration + Instant Full-Duplex Barge-in + Gemini 3.5 Flash & Aoede Voice

require('dotenv').config();
const aiAdv = require('./aiAdvancedFeatures.js');
const { sanitizeSteps, processContinuousFlow, pruneExpiredSessions } = require('./continuousFlowEngine.js');

// ─── Top-Level Crash Resilience & Process Guards ─────────────────────────────
process.on('uncaughtException', (err) => {
  console.error('[CRITICAL-GUARD] Uncaught Exception caught by top-level handler:', err && err.stack ? err.stack : err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL-GUARD] Unhandled Promise Rejection at:', promise, 'reason:', reason && reason.stack ? reason.stack : reason);
});

let isShuttingDown = false;
async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n🛑 [SYSTEM] ${signal} signal received. Initiating enterprise graceful shutdown...`);

  const forceTimer = setTimeout(() => {
    console.error('⚠️ [SYSTEM] Graceful shutdown timeout (10s). Forcing process exit.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    if (typeof server !== 'undefined' && server && server.close) {
      server.close(() => console.log('✅ [SYSTEM] HTTP & WebSocket servers stopped accepting new connections.'));
    }
  } catch (_) {}

  try {
    for (const [id, s] of sessions.entries()) {
      try {
        if (s.browserWs && s.browserWs.readyState === WebSocket.OPEN) {
          s.browserWs.close(1001, 'Server shutting down');
        }
      } catch (_) {}
    }
  } catch (_) {}

  try {
    console.log('💾 [SYSTEM] Flushing state to MongoDB Atlas...');
    await db.syncToMongo();
    if (waEngine && waEngine.sessions) {
      for (const acc of waEngine.sessions.values()) {
        try {
          await db.backupBaileysAuthToMongo(acc.id, acc.authDir);
        } catch (_) {}
      }
      try {
        if (typeof waEngine.shutdownGracefully === 'function') {
          waEngine.shutdownGracefully();
        }
      } catch (_) {}
    }
    console.log('✅ [SYSTEM] All database state and credentials flushed.');
  } catch (err) {
    console.error('⚠️ [SYSTEM] Error flushing state on shutdown:', err.message);
  }

  if (db.mongoClient) {
    try {
      await db.mongoClient.close();
      console.log('✅ [SYSTEM] MongoDB connection closed cleanly.');
    } catch (_) {}
  }

  console.log('🏁 [SYSTEM] Enterprise Graceful Shutdown completed. Exiting.');
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

const express = require('express');
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const QRCode = require('qrcode');
const db = require('./db.js');
const mediaStore = require('./mediaStore.js');
const {
  isAllowedCorsOrigin,
  encryptSecret,
  decryptSecret,
  parseGeminiKeysList,
  makeGeminiKeyId,
  maskGeminiKeyPreview,
  sanitizeSettingsUpdate,
  maskSettingsForClient,
  resolveSafeMediaHeaders,
  isPrivateMediaMeta,
  signMediaToken,
  verifyMediaToken,
  generateTotpSecret,
  buildTotpOtpAuthUri,
  verifyTotpCode,
  validatePublicHttpsUrl
} = require('./securityHardening.js');
const commerce = require('./commerceIntegrations.js');
const {
  evaluateBusinessOpenStatus,
  buildWorkingHoursPromptBlock,
  getLocalDateTimeSnapshot,
  syncNetworkTime,
  startAutoClockSync,
  getClockSyncState
} = require('./workingHoursEngine.js');
const { AgentFleetManager } = require('./agentTeam.js');
const agentFleet = new AgentFleetManager(db);
const { ControlRoomEngine } = require('./controlRoom.js');
const controlRoom = new ControlRoomEngine(db);
const {
  buildCustomerMemoryProfile,
  buildCustomerMemoryPromptBlock,
  retrieveRelevantDatasetChunks,
  computeChatLeadScoreAndTag
} = require('./aiMemoryRag.js');
const { registerHealthRoutes } = require('./routes/health.js');
const { registerAgentRoutes } = require('./routes/agents.js');
const { registerControlRoomRoutes } = require('./routes/controlRoom.js');
const { registerCopilotAgencyRoutes } = require('./routes/copilotAgency.js');
const {
  ensureNextGenCollections,
  captureHumanReplyLearning,
  computeChatIntentRadar,
  detectVoiceEmotion
} = require('./nextGenAi.js');
const { registerNextGenAiRoutes } = require('./routes/nextGenAi.js');
const {
  createFastHtmlSender,
  sendWebPushNotification,
  dispatchOrderStatusLifecycleAlert,
  registerSaasPowerRoutes
} = require('./saasPowerUpgrades.js');
const { transcodeToGeminiWav16k, transcodeToWhatsAppOggOpus } = require('./audioTranscoder.js');
const voiceUpgradeEngine = require('./voiceUpgradeEngine.js');
const {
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
  synthesizeWithElevenLabs,
  synthesizeWithAzureNeural,
  getTtsProviderOrder,
  recordAiLog,
  onAiLog,
  getAiLogs,
  getApiHealthSnapshot
} = voiceUpgradeEngine;
const {
  extractPdfTextCompat,
  analyzeDocumentWithGemini,
  analyzeVideoWithGemini,
  fetchAndSyncDatasetFromUrl,
  isWithinQuietHours
} = require('./richMediaAndSyncEngine.js');
const waEngine = require('./whatsapp.js');
const { generateInvoicePdf } = require('./invoiceGenerator.js');
const categoryProfiles = require('./categoryProfiles.js');
const { analyzeImageWithGeminiVision } = require('./slipVerifier.js');
const {
  CustomerArchetypeEngine,
  AngryCustomerEscalationEngine,
  SmartNegotiationEngine,
  SmartUpsellEngine,
  SlipDetectionEngine,
  LanguageDetectionEngine,
  HybridFastCacheEngine
} = require('./ai_engines.js');
const {
  isDeliveryEnabled,
  getDeliveryPolicyConfig,
  buildDeliveryEnabledPromptBlock,
  resolveOwnerContactNumber,
  stripDeliveryDetailsFromDataset,
  buildOwnerOrderReferralReply,
  buildProductPhotoCaption,
  buildDeliveryDisabledPromptBlock
} = require('./deliveryPolicyHelper.js');

// ─── Config ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const MAX_SESSIONS = 100; // Enforce max WebSocket sessions to prevent memory exhaustion
const DEFAULT_GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || '';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const CALL_SERVER_URL = process.env.CALL_SERVER_URL || `http://localhost:${PORT}`;

const GEMINI_API_BASE = (process.env.GEMINI_API_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
const GEMINI_TEXT_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-2.0-flash',
  'gemini-flash-latest'
];
const modelUnavailableUntil = new Map(); // model -> epoch ms (skip 404 models for 30m)
const modelsWithoutThinkingConfig = new Set(['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash']);
function supportsZeroThinkingBudget(model) {
  const m = String(model || '').toLowerCase();
  if (!m || modelsWithoutThinkingConfig.has(m)) return false;
  if (/^gemini-(?:1\.|2\.0)/.test(m)) return false;
  return /-flash/i.test(m);
}
const GEMINI_TTS_MODELS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts'
];
const VOICE_NAME = 'Leda'; // Exact soft, youthful, warm female voice profile from the app

// ─── Multi-Key Pool for Unlimited Gemini Voice AI ─────────────────────────────
const ENV_POOLED_KEYS = (process.env.GEMINI_API_KEYS || '')
  .split(/[\s,]+/)
  .map(k => k.trim())
  .filter(k => k.length >= 15);
const POOLED_GEMINI_API_KEYS = [...new Set(ENV_POOLED_KEYS)];
if (DEFAULT_GEMINI_API_KEY && !POOLED_GEMINI_API_KEYS.includes(DEFAULT_GEMINI_API_KEY)) {
  POOLED_GEMINI_API_KEYS.unshift(DEFAULT_GEMINI_API_KEY);
}

const keyCooldowns = new Map(); // key -> global cooldown until epoch ms (ONLY for invalid keys or when ALL text models 429)
const keyModelCooldowns = new Map(); // `${key}::${model}` -> epoch ms
const ttsKeyCooldowns = new Map();   // `${key}::${model}` -> epoch ms
const keyPreferredModel = new Map(); // key -> last verified working text model

function markKeyCooldown(key, durationMs = 15 * 60 * 1000) {
  if (!keyCooldowns.has(key) && keyCooldowns.size >= 1000) {
    const oldest = keyCooldowns.keys().next().value;
    if (oldest) keyCooldowns.delete(oldest);
  }
  keyCooldowns.set(key, Date.now() + durationMs);
}
function markKeyModelCooldown(key, model, durationMs = 60 * 1000) {
  const ck = `${key}::${model}`;
  if (!keyModelCooldowns.has(ck) && keyModelCooldowns.size >= 2000) {
    const oldest = keyModelCooldowns.keys().next().value;
    if (oldest) keyModelCooldowns.delete(oldest);
  }
  keyModelCooldowns.set(ck, Date.now() + durationMs);
}
function isKeyModelCooledDown(key, model, now = Date.now()) {
  return (keyModelCooldowns.get(`${key}::${model}`) || 0) > now;
}
function markTtsKeyCooldown(key, model, durationMs = 60 * 1000) {
  const ck = `${key}::${model}`;
  if (!ttsKeyCooldowns.has(ck) && ttsKeyCooldowns.size >= 1000) {
    const oldest = ttsKeyCooldowns.keys().next().value;
    if (oldest) ttsKeyCooldowns.delete(oldest);
  }
  ttsKeyCooldowns.set(ck, Date.now() + durationMs);
}
function isTtsKeyCooledDown(key, model, now = Date.now()) {
  return (ttsKeyCooldowns.get(`${key}::${model}`) || 0) > now;
}
function clearAllKeyCooldownsForKey(key) {
  keyCooldowns.delete(key);
  for (const ck of Array.from(keyModelCooldowns.keys())) {
    if (ck.startsWith(`${key}::`)) keyModelCooldowns.delete(ck);
  }
  for (const ck of Array.from(ttsKeyCooldowns.keys())) {
    if (ck.startsWith(`${key}::`)) ttsKeyCooldowns.delete(ck);
  }
}
function setPreferredModelForKey(key, model) {
  if (!key || !model) return;
  if (!keyPreferredModel.has(key) && keyPreferredModel.size >= 500) {
    const oldest = keyPreferredModel.keys().next().value;
    if (oldest) keyPreferredModel.delete(oldest);
  }
  keyPreferredModel.set(key, model);
}
function isGlobalKeyInvalidError(code, message = '') {
  if (code === 401) return true;
  if (code === 403) {
    return /api[_\s-]?key.*invalid|api_key_invalid|key\s*expired|revoked|suspended|billing\s*disabled|permission\s*denied.*project/i.test(String(message || ''));
  }
  return false;
}

let keyRoundRobin = 0;
let tenantKeyRoundRobin = 0;

function collectTenantGeminiKeys(settings, biz) {
  const candidates = [];
  if (settings) {
    if (Array.isArray(settings.geminiApiKeys)) candidates.push(...settings.geminiApiKeys);
    if (typeof settings.geminiApiKey === 'string' && settings.geminiApiKey.trim()) {
      candidates.push(settings.geminiApiKey);
    }
  }
  if (biz) {
    if (Array.isArray(biz.geminiApiKeys)) candidates.push(...biz.geminiApiKeys);
    if (typeof biz.geminiApiKey === 'string' && biz.geminiApiKey.trim()) {
      candidates.push(biz.geminiApiKey);
    }
  }
  return parseGeminiKeysList(candidates, 25).filter(k => k.length >= 15);
}

function getOrderedKeys(sessionKeyOrKeys) {
  const now = Date.now();
  const cleanTenantKeys = parseGeminiKeysList(
    Array.isArray(sessionKeyOrKeys)
      ? sessionKeyOrKeys
      : (typeof sessionKeyOrKeys === 'string' ? [sessionKeyOrKeys] : []),
    25
  ).filter(k => k.length >= 15);

  const tenantSet = new Set(cleanTenantKeys);
  const readyTenantKeys = [];
  const cooledTenantKeys = [];
  for (const tk of cleanTenantKeys) {
    const cd = keyCooldowns.get(tk);
    if (!cd || cd <= now) readyTenantKeys.push(tk);
    else cooledTenantKeys.push(tk);
  }

  let rotatedReadyTenant = [];
  if (readyTenantKeys.length > 0) {
    const startT = tenantKeyRoundRobin % readyTenantKeys.length;
    tenantKeyRoundRobin = (tenantKeyRoundRobin + 1) % readyTenantKeys.length;
    rotatedReadyTenant = [...readyTenantKeys.slice(startT), ...readyTenantKeys.slice(0, startT)];
  }

  const availableEnv = POOLED_GEMINI_API_KEYS.filter(k => {
    if (tenantSet.has(k)) return false;
    const cd = keyCooldowns.get(k);
    return !cd || cd <= now;
  });

  const activeEnvPool = availableEnv.length > 0
    ? availableEnv
    : POOLED_GEMINI_API_KEYS.filter(k => !tenantSet.has(k));

  let rotatedEnvPool = [];
  if (activeEnvPool.length > 0) {
    const start = keyRoundRobin % activeEnvPool.length;
    keyRoundRobin = (keyRoundRobin + 1) % activeEnvPool.length;
    rotatedEnvPool = [...activeEnvPool.slice(start), ...activeEnvPool.slice(0, start)];
  }

  return [...new Set([...rotatedReadyTenant, ...rotatedEnvPool, ...cooledTenantKeys])];
}

// ─── Session Store ───────────────────────────────────────────────────────────
const sessions = new Map();

function syncBusinessDatasetToSessions(businessId, dataset) {
  const liveText = typeof dataset === 'string' ? dataset : '';
  const activeId = db.getActiveBusiness()?.id;
  for (const s of sessions.values()) {
    if (!s) continue;
    const sessBizId = s.businessId || activeId;
    if (!businessId || sessBizId === businessId) {
      s.dataset = liveText;
    }
  }
}

const sessionCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions.entries()) {
    if (now - s.createdAt > 60 * 60 * 1000) {
      try { s.browserWs && s.browserWs.close(); } catch {}
      sessions.delete(id);
      console.log(`[session] Expired & removed: ${id}`);
    }
  }
}, 10 * 60 * 1000);
if (sessionCleanupTimer.unref) sessionCleanupTimer.unref();

// ─── Express App ─────────────────────────────────────────────────────────────
const app = express();

// ─── 🛡️ Enterprise Production Security Headers & Protection Suite ─────────────
app.disable('x-powered-by');
// Trust the reverse proxy (Render/Nginx) to prevent X-Forwarded-For spoofing
app.set('trust proxy', 1);

// 1. Unified HTTP Security Headers & API Caching Control (OWASP Hardened)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', "default-src 'self' https: data: blob: 'unsafe-inline' wss:; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' https: data:; img-src 'self' https: data: blob:; connect-src 'self' https: wss:; media-src 'self' https: data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self';");
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// 2. Strict Exact-Origin CORS Guard (Prevents substring-domain spoofing & wildcard+credentials)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const corsCheck = isAllowedCorsOrigin(origin, req.headers.host);
  if (origin && corsCheck.allowed && corsCheck.allowOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsCheck.allowOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token, x-license-key, x-staff-token, x-business-id, x-api-key');
  }
  if (req.method === 'OPTIONS') {
    if (origin && !corsCheck.allowed) {
      return res.status(403).end();
    }
    return res.status(200).end();
  }
  next();
});

// ─── ⚡ Zero-Dep Brotli + Gzip Response Compression (~85–90% smaller HTML/JSON) ─
const { sendFastHtml } = createFastHtmlSender(path.join(__dirname, 'public'));

app.use((req, res, next) => {
  const acceptEnc = req.headers['accept-encoding'] || '';
  const supportsBr = /\bbr\b/.test(acceptEnc);
  const supportsGzip = /\bgzip\b/.test(acceptEnc);
  if ((!supportsBr && !supportsGzip) || req.headers.upgrade) return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks = [];
  let skipCompress = false;

  const shouldCompress = () => {
    if (res.getHeader('Content-Encoding')) return false;
    const ct = String(res.getHeader('Content-Type') || '').toLowerCase();
    return ct.includes('text/') || ct.includes('json') || ct.includes('javascript') || ct.includes('svg');
  };

  res.write = (chunk, encoding, cb) => {
    if (skipCompress || res.getHeader('Content-Encoding')) return origWrite(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, encoding, cb) => {
    if (skipCompress || res.getHeader('Content-Encoding')) return origEnd(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    const body = Buffer.concat(chunks);
    if (body.length < 1024 || !shouldCompress()) {
      skipCompress = true;
      return origEnd(body, cb);
    }
    const finishCompressed = (encName, compressed) => {
      res.setHeader('Content-Encoding', encName);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', compressed.length);
      skipCompress = true;
      origEnd(compressed, cb);
    };
    if (supportsBr && typeof zlib.brotliCompress === 'function') {
      zlib.brotliCompress(body, {
        params: {
          [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
          [zlib.constants.BROTLI_PARAM_QUALITY]: 4
        }
      }, (err, compressed) => {
        if (err) {
          skipCompress = true;
          return origEnd(body, cb);
        }
        finishCompressed('br', compressed);
      });
      return;
    }
    zlib.gzip(body, { level: 6 }, (err, compressed) => {
      if (err) {
        skipCompress = true;
        return origEnd(body, cb);
      }
      finishCompressed('gzip', compressed);
    });
  };
  next();
});

// ─── In-Memory Rate Limiting Engine (Anti-Brute Force & Anti-DDoS) ───────────
function createRateLimiter({ windowMs, maxRequests, message }) {
  const ipHits = new Map();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [ip, timestamps] of ipHits.entries()) {
      const valid = timestamps.filter(t => now - t < windowMs);
      if (valid.length === 0) ipHits.delete(ip);
      else ipHits.set(ip, valid);
    }
  }, windowMs);
  if (cleanupTimer.unref) cleanupTimer.unref();

  return (req, res, next) => {
    // Use Express proxy-aware req.ip (respecting app.set('trust proxy', 1)) so spoofed leftmost X-Forwarded-For headers cannot bypass rate limits
    const ip = String(req.ip || req.socket?.remoteAddress || '127.0.0.1').trim();
    const now = Date.now();
    const history = ipHits.get(ip) || [];
    const recent = history.filter(t => now - t < windowMs);

    if (recent.length >= maxRequests) {
      return res.status(429).json({
        ok: false,
        error: message || 'Too many requests. Please slow down.'
      });
    }

    recent.push(now);
    ipHits.set(ip, recent);
    next();
  };
}

const adminLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15-minute anti-brute force window
  maxRequests: 5,           // Strict 5-attempt limit
  message: '🚨 ආරක්ෂක අවවාදයයි: වැඩි වාර ගණනක් වැරදි Password ඇතුළත් කර ඇත. ඔබගේ IP ලිපිනය විනාඩි 15 කට තාවකාලිකව Block කර ඇත.'
});

const geminiAiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'AI Rate limit reached. Please wait a few seconds before generating again.'
});

const orderMutationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 25,
  message: 'Order operations rate limit exceeded. Please wait a moment.'
});

const generalApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 300,
  message: 'API rate limit reached. Please wait a moment.'
});

const licenseLoginLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  message: 'Too many license login attempts. Please wait 1 minute.'
});

const freeTrialLimiter = createRateLimiter({
  windowMs: 24 * 60 * 60 * 1000,
  maxRequests: 5,
  message: 'Daily trial license registration limit reached for this IP.'
});

const staffLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: 'Too many staff login attempts. Please wait 15 minutes before trying again.'
});
const staffFailureTracker = new Map(); // username -> { count, lockedUntil, lastAttempt }
function recordStaffFailure(cleanUser, count, lockedUntil) {
  if (!cleanUser) return;
  if (!staffFailureTracker.has(cleanUser) && staffFailureTracker.size >= 5000) {
    const oldest = staffFailureTracker.keys().next().value;
    if (oldest) staffFailureTracker.delete(oldest);
  }
  staffFailureTracker.set(cleanUser, { count, lockedUntil, lastAttempt: Date.now() });
}

const licenseRecoveryRequestLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: 'Too many recovery requests. Please wait 15 minutes before trying again.'
});
const licenseRecoveryVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many OTP verification attempts. Please wait 15 minutes.'
});
const licenseRecoveryCredsLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: 'Too many credential recovery attempts. Please wait 15 minutes before trying again.'
});
const licenseRecoveryOtps = new Map(); // normalizedPhone -> { otpHash, expiresAt, cooldownUntil, attempts, keys }

function evictOverflowEntries(map, maxSize) {
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

const securityMapSweepTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of staffFailureTracker.entries()) {
    if (!v || (v.lockedUntil <= now && (v.lastAttempt || 0) < now - 30 * 60 * 1000)) {
      staffFailureTracker.delete(k);
    }
  }
  evictOverflowEntries(staffFailureTracker, 5000);

  for (const [k, v] of licenseRecoveryOtps.entries()) {
    if (!v || v.expiresAt <= now) licenseRecoveryOtps.delete(k);
  }
  evictOverflowEntries(licenseRecoveryOtps, 5000);

  for (const [k, until] of modelUnavailableUntil.entries()) {
    if (!until || until <= now) modelUnavailableUntil.delete(k);
  }
  evictOverflowEntries(modelUnavailableUntil, 200);

  for (const [k, until] of keyCooldowns.entries()) {
    if (!until || until <= now) keyCooldowns.delete(k);
  }
  evictOverflowEntries(keyCooldowns, 1000);
}, 10 * 60 * 1000);
if (securityMapSweepTimer.unref) securityMapSweepTimer.unref();

const datasetUploadLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
  message: 'Upload rate limit reached. Please wait a few minutes before uploading again.'
});

// Web widget chat rate limiter (generous for rapid customer conversations & mobile NAT IPs)
const chatApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  message: 'AI Chat rate limit reached. Please wait a moment.'
});

const sessionApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 3,
  message: 'Session creation rate limit reached. Please wait a moment.'
});

const geminiVerifyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 20,
  message: 'Gemini key verification rate limit reached. Please wait a moment.'
});

app.use(express.json({
  limit: '8mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '8mb' }));

// ─── 🛡️ Deep NoSQL Injection & MongoDB Operator Sanitizer ────────────────────
function sanitizeNoSql(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (Array.isArray(payload)) return payload.map(sanitizeNoSql);
  const clean = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    clean[key] = sanitizeNoSql(value);
  }
  return clean;
}

app.use((req, res, next) => {
  if (req.path === '/api/webhook/meta' && req.query && typeof req.query === 'object') {
    req.metaWebhookQuery = {
      mode: typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '',
      verifyToken: typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '',
      challenge: typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : ''
    };
  }
  if (req.body && typeof req.body === 'object') req.body = sanitizeNoSql(req.body);
  if (req.query && typeof req.query === 'object') req.query = sanitizeNoSql(req.query);
  if (req.params && typeof req.params === 'object') req.params = sanitizeNoSql(req.params);
  next();
});

// SaaS URL & Route Security Guard: Prevent bypassing access controls
app.use((req, res, next) => {
  const p = (req.path || '').toLowerCase();
  if (p === '/admin.html') {
    return res.redirect('/admin');
  }
  if (p === '/portal.html') {
    return res.redirect('/portal');
  }
  next();
});

// Root Hero Landing Page (Pre-Compressed Brotli/Gzip RAM Cache + ETag 304); Live Voice Call stays at /call
app.get('/', (req, res) => {
  sendFastHtml(req, res, 'landing.html');
});

// Production Static Asset Caching vs Dynamic Route No-Cache
app.use(express.static(path.join(__dirname, 'public'), {
  index: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else {
      // 24h client-side caching for assets (JS, CSS, SVGs, PNGs)
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=3600');
    }
  }
}));

// ─── 📊 Production Observability & Health Probes (Modular routes/health.js) ──
registerHealthRoutes(app, { db, sessions, waEngine, requireAdminAuth });

// Enterprise Audit Trail Log Endpoint (Tenant-Isolated)
app.get('/api/audit-logs', requireSessionAuth, (req, res) => {
  const bizId = isTenantReq(req) ? resolveReqBusinessId(req) : (req.query.businessId || null);
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 50);
  const logs = db.getAuditLogs(bizId, limit);
  res.json({ ok: true, logs });
});

// ─── SaaS Multi-Tenant Routes & Omnichannel UI (Pre-Compressed RAM Cache) ───
app.get(['/admin', '/super-admin', '/dashboard'], (req, res) => {
  sendFastHtml(req, res, 'admin.html');
});

app.get('/login', (req, res) => {
  sendFastHtml(req, res, 'login.html');
});

app.get(['/portal-login', '/portal/login', '/portal-login.html'], (req, res) => {
  sendFastHtml(req, res, 'portal-login.html');
});

app.get(['/portal-signup', '/portal/signup', '/signup', '/portal-signup.html'], (req, res) => {
  sendFastHtml(req, res, 'portal-signup.html');
});

app.get(['/forgot-license', '/forgot-key', '/portal-forgot-key', '/forgot-license.html'], (req, res) => {
  sendFastHtml(req, res, 'forgot-license.html');
});

app.get('/portal', (req, res) => {
  sendFastHtml(req, res, 'portal.html');
});

app.get(['/free', '/free.html'], (req, res) => {
  sendFastHtml(req, res, 'free.html');
});

function ensureLicenseBusiness(lic) {
  if (!lic) return db.getActiveBusiness();
  if (lic.businessId) {
    const existing = db.getBusiness(lic.businessId);
    if (existing) return existing;
  }
  const bizName = lic.clientName || 'Store';
  const cleanSlug = bizName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'store_' + Date.now();
  const persistBizId = (bId) => {
    lic.businessId = bId;
    const rawLic = (db.data.licenses || []).find(l => l && lic.key && (l.key || '').toUpperCase() === String(lic.key).toUpperCase());
    if (rawLic) rawLic.businessId = bId;
  };
  const existingSlug = db.getBusiness(cleanSlug);
  if (existingSlug) {
    persistBizId(existingSlug.id);
    db.save();
    return existingSlug;
  }
  const newBiz = {
    id: cleanSlug,
    name: bizName,
    category: 'other',
    subscriptionPlan: String(lic.plan || '').toUpperCase().includes('TRIAL') ? 'enterprise' : (lic.planTier || 'starter'),
    ownerName: bizName,
    phone: lic.clientPhone || '',
    whatsappPhone: (lic.clientPhone || '').replace(/\D/g, ''),
    bankDetails: '',
    deliveryPolicy: 'Islandwide delivery available.',
    currency: 'Rs.',
    welcomeMessage: `ආයුබෝවන්! ${bizName} වෙත සාදරයෙන් පිළිගන්නවා. මම ඔබට අද කොහොමද උදව් කරන්න පුළුවන්?`,
    dataset: `Store: ${bizName}\nContact: ${lic.clientPhone || '-'}\nServices: Inquiries & Orders\nDelivery: Islandwide Delivery`,
    isActive: false
  };
  if (!db.data.businesses) db.data.businesses = [];
  db.data.businesses.push(newBiz);
  persistBizId(cleanSlug);
  db.save();
  return newBiz;
}

// ─── Multi-Tenant License Authentication APIs ────────────────────────────────
app.post('/api/auth/license-login', licenseLoginLimiter, (req, res) => {
  const { licenseKey } = req.body;
  if (!licenseKey) {
    return res.status(400).json({ ok: false, error: 'Please enter your License Key (කරුණාකර License Key ඇතුළත් කරන්න).' });
  }

  const lic = db.getLicenseByKey(licenseKey);
  if (!lic) {
    return res.status(401).json({ ok: false, error: 'Invalid License Key. Please check your code or contact support (වලංගු නොවන License Key එකකි).' });
  }

  if (lic.status === 'Revoked') {
    return res.status(403).json({ ok: false, error: 'This License Key has been suspended or revoked. Please contact support (මෙම License පත අත්හිටුවා ඇත).' });
  }

  if (lic.status === 'Expired') {
    return res.status(403).json({ ok: false, error: `This License Key expired on ${new Date(lic.expiresAt).toLocaleDateString()}. Please contact support to renew (මෙම License පත කල් ඉකුත් වී ඇත).` });
  }

  // Find linked business or auto-provision store for newly issued license
  const biz = ensureLicenseBusiness(lic);

  // Unlock all Enterprise VIP features for active 3-Day Free Trials & sync plan tier
  const isTrialLic = String(lic.plan || '').toUpperCase().includes('TRIAL');
  const effectiveTier = isTrialLic ? 'enterprise' : (lic.planTier || 'starter');
  if (biz && effectiveTier && biz.subscriptionPlan !== effectiveTier) {
    db.updateBusinessPlan(biz.id, effectiveTier);
  }

  const ownerAcc = biz ? db.getPortalOwnerAccount(biz.id) : null;

  res.json({
    ok: true,
    license: lic,
    business: biz ? sanitizeBusinessData(biz) : null,
    hasPortalAccount: !!ownerAcc,
    needsCredentialsSetup: !ownerAcc,
    portalUsername: ownerAcc ? ownerAcc.username : null
  });
});

function maskLicenseKey(key) {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '***';
  const dashIdx = s.indexOf('-');
  const prefix = dashIdx > 0 && dashIdx <= 6 ? s.slice(0, dashIdx + 1) : '';
  return `${prefix}***-${s.slice(-4)}`;
}

// Setup or Reset Portal Owner Username & Password using an active License Key
app.post('/api/portal/setup-credentials', licenseLoginLimiter, (req, res) => {
  const { licenseKey, username, password, ownerName } = req.body || {};
  if (!licenseKey) {
    return res.status(400).json({ ok: false, error: 'License Key is required (License Key ඇතුළත් කරන්න).' });
  }

  const lic = db.getLicenseByKey(licenseKey);
  if (!lic) {
    return res.status(401).json({ ok: false, error: 'Invalid License Key (වලංගු නොවන License Key එකකි).' });
  }
  if (lic.status === 'Revoked') {
    return res.status(403).json({ ok: false, error: 'This License Key has been revoked.' });
  }
  if (lic.status === 'Expired') {
    return res.status(403).json({ ok: false, error: 'This License Key has expired.' });
  }

  const biz = ensureLicenseBusiness(lic);
  if (!biz) {
    return res.status(404).json({ ok: false, error: 'Store not found for this license.' });
  }

  const cleanOwnerName = String(ownerName || '').trim().slice(0, 80);

  try {
    const owner = db.setPortalOwnerAccount({
      businessId: biz.id,
      licenseKey: lic.key,
      username,
      password,
      ownerName: cleanOwnerName || lic.clientName || biz.name
    });
    const staffMember = (db.data.staff || []).find(s => s.id === owner.id);
    db.revokeStaffSessionsForUser(owner.id, biz.id);
    const token = db.createStaffSession(staffMember);
    setAuthCookie(res, req, 'omnisix_staff_token', token, 7 * 24 * 60 * 60);
    db.logAuditEvent({
      type: 'PORTAL_CREDENTIALS_CONFIGURED',
      businessId: biz.id,
      actor: `${owner.username}`,
      ip: req.ip || '',
      status: 'SUCCESS',
      details: { licenseKey: maskLicenseKey(lic.key) }
    });
    res.json({
      ok: true,
      token,
      user: owner,
      business: sanitizeBusinessData(biz),
      license: lic
    });
  } catch (e) {
    return res.status(e.statusCode || 400).json({ ok: false, error: e.message });
  }
});

// Dedicated Portal Username & Password Login (Supports Store Owners & Staff)
app.post('/api/portal/login', staffLoginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser || !password) {
    return res.status(400).json({ ok: false, error: 'Username and password are required (Username සහ Password ඇතුළත් කරන්න).' });
  }

  const failInfo = staffFailureTracker.get(cleanUser);
  if (failInfo && failInfo.lockedUntil > Date.now()) {
    const mins = Math.ceil((failInfo.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ ok: false, error: `Account temporarily locked due to failed attempts. Retry in ${mins}m.` });
  }

  const member = db.authenticateStaff(cleanUser, password);
  if (!member) {
    const isExpiredLock = failInfo && failInfo.lockedUntil > 0 && failInfo.lockedUntil <= Date.now();
    const nextCount = (isExpiredLock ? 0 : (failInfo?.count || 0)) + 1;
    const lockedUntil = nextCount >= 5 ? Date.now() + 10 * 60 * 1000 : 0;
    recordStaffFailure(cleanUser, nextCount, lockedUntil);
    db.logAuditEvent({
      type: 'PORTAL_LOGIN_FAILED',
      actor: cleanUser,
      ip: req.ip || '',
      status: 'FAILED',
      details: { reason: 'Invalid username or password' }
    });
    return res.status(401).json({ ok: false, error: 'Invalid Username or Password (වැරදි Username හෝ Password එකකි).' });
  }

  if (member.businessId && member.businessId !== 'all') {
    const rawLic = (db.data.licenses || []).find(l =>
      l.businessId === member.businessId || (member.licenseKey && l.key === member.licenseKey)
    );
    const linkedLic = rawLic ? db.getLicenseByKey(rawLic.key) : null;
    if (linkedLic && (linkedLic.status === 'Revoked' || linkedLic.status === 'Expired')) {
      return res.status(403).json({
        ok: false,
        error: `Store license is ${linkedLic.status}. Please contact support (License පත ${linkedLic.status} වී ඇත).`
      });
    }
  }

  staffFailureTracker.delete(cleanUser);
  const token = db.createStaffSession(member);
  const biz = member.businessId && member.businessId !== 'all' ? db.getBusiness(member.businessId) : null;
  setAuthCookie(res, req, 'omnisix_staff_token', token, 7 * 24 * 60 * 60);
  db.logAuditEvent({
    type: 'PORTAL_LOGIN_SUCCESS',
    businessId: member.businessId || null,
    actor: `${member.username} (${member.isPortalOwner ? 'Owner' : member.role})`,
    ip: req.ip || '',
    status: 'SUCCESS'
  });

  res.json({
    ok: true,
    token,
    user: {
      id: member.id,
      name: member.name,
      username: member.username,
      role: member.role,
      isPortalOwner: !!member.isPortalOwner,
      businessId: member.businessId
    },
    business: biz ? sanitizeBusinessData(biz) : null
  });
});

// Change or set Portal Owner Username & Password while already signed in to /portal
app.post('/api/portal/update-credentials', requireSessionAuth, (req, res) => {
  const { username, password } = req.body || {};
  const bId = resolveReqBusinessId(req);
  if (!bId) {
    return res.status(403).json({ ok: false, error: 'Active store session required.' });
  }
  if (req.staffUser && req.staffUser.role !== 'admin' && !req.staffUser.isPortalOwner) {
    return res.status(403).json({ ok: false, error: 'Only the Store Owner or Admin can update Portal login credentials.' });
  }
  const biz = db.getBusiness(bId);
  if (!biz) {
    return res.status(404).json({ ok: false, error: 'Business store not found.' });
  }
  const linkedLic = (db.data.licenses || []).find(l => l.businessId === bId && l.isActive !== false)
    || (db.data.licenses || []).find(l => l.businessId === bId);

  try {
    const owner = db.setPortalOwnerAccount({
      businessId: bId,
      licenseKey: linkedLic ? linkedLic.key : '',
      username,
      password,
      ownerName: biz.name
    });
    const staffMember = (db.data.staff || []).find(s => s.id === owner.id);
    db.revokeStaffSessionsForUser(owner.id, bId);
    const token = db.createStaffSession(staffMember);
    setAuthCookie(res, req, 'omnisix_staff_token', token, 7 * 24 * 60 * 60);
    db.logAuditEvent({
      type: 'PORTAL_CREDENTIALS_UPDATED',
      businessId: bId,
      actor: owner.username,
      ip: req.ip || '',
      status: 'SUCCESS'
    });
    res.json({ ok: true, token, user: owner });
  } catch (e) {
    return res.status(e.statusCode || 400).json({ ok: false, error: e.message });
  }
});

// Clean Portal Session Logout (revokes session token & clears HttpOnly cookie)
app.post('/api/portal/logout', (req, res) => {
  const tok = req.headers['x-staff-token'] || parseCookies(req).omnisix_staff_token;
  if (tok) db.revokeStaffSession(tok);
  setAuthCookie(res, req, 'omnisix_staff_token', '', 0);
  res.json({ ok: true });
});

function normalizeTrialPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = '94' + digits.slice(1);
  else if (digits.length === 9 && digits.startsWith('7')) digits = '94' + digits;
  return digits;
}

function maskPhoneForDisplay(cleanPhone) {
  const d = String(cleanPhone || '');
  if (d.length <= 6) return '+' + d;
  if (d.startsWith('94') && d.length >= 11) {
    return `+94 ${d.slice(2, 4)} ••• ${d.slice(-4)}`;
  }
  return `+${d.slice(0, 2)} ••• ${d.slice(-4)}`;
}

function hashRecoveryOtp(phone, otp) {
  return crypto.createHash('sha256').update(`${phone}:${otp}`).digest();
}

app.post('/api/auth/forgot-license/request', licenseRecoveryRequestLimiter, async (req, res) => {
  try {
  const { phone } = req.body || {};
  const cleanPhone = normalizeTrialPhone(phone);
  if (!cleanPhone || cleanPhone.length < 9) {
    return res.status(400).json({
      ok: false,
      error: 'Please enter a valid Mobile / WhatsApp number (වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න).'
    });
  }

  const now = Date.now();
  for (const [k, v] of licenseRecoveryOtps.entries()) {
    if (!v || v.expiresAt <= now) licenseRecoveryOtps.delete(k);
  }

  const existing = licenseRecoveryOtps.get(cleanPhone);
  if (existing && existing.cooldownUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.cooldownUntil - now) / 1000));
    return res.status(429).json({
      ok: false,
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds}s before requesting another OTP (තත්පර ${retryAfterSeconds}කින් නැවත උත්සාහ කරන්න).`
    });
  }

  const matches = db.findLicensesByPhone(cleanPhone);
  if (!matches || matches.length === 0) {
    return res.status(404).json({
      ok: false,
      error: 'මෙම දුරකථන අංකයට සම්බන්ධ සක්‍රීය License Key එකක් හමු නොවීය. ලියාපදිංචි වූ අංකය පරීක්ෂා කරන්න හෝ Support අමතන්න.'
    });
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpText =
    `🔐 *OmniSix AI — License Recovery OTP*\n\n` +
    `ඔබේ රහස් කේතය (OTP): *${otp}*\n` +
    `මෙය විනාඩි 5ක් සඳහා පමණක් වලංගු වේ.\n\n` +
    `_ඔබ මෙය ඉල්ලුම් නොකළේ නම් මෙම පණිවිඩය නොසලකා හරින්න._`;

  if (waEngine && waEngine.sessions && waEngine.sessions.size > 0) {
    const hasConnected = () => Array.from(waEngine.sessions.values()).some(s => s && s.connected);
    if (!hasConnected()) {
      const waitDeadline = Date.now() + 4000;
      while (!hasConnected() && Date.now() < waitDeadline) {
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  let sendRes = null;
  try {
    sendRes = await waEngine.sendTextMessage(cleanPhone, otpText);
  } catch (err) {
    sendRes = { ok: false, error: (err && err.message) ? err.message : 'send exception' };
  }

  // Fallback 1: Try matched store's own connected WhatsApp QR or Store Meta Cloud API
  if ((!sendRes || !sendRes.ok) && Array.isArray(matches)) {
    for (const m of matches) {
      if (!m || !m.businessId) continue;
      try {
        const tenantAttempt = await waEngine.sendTextMessage(cleanPhone, otpText, 'wa_' + m.businessId, { businessId: m.businessId });
        if (tenantAttempt && tenantAttempt.ok) {
          sendRes = tenantAttempt;
          break;
        }
      } catch (_) {}
    }
  }

  // Fallback 2: Try any configured Official Meta Cloud API directly (Global or Tenant)
  if ((!sendRes || !sendRes.ok) && waEngine && typeof waEngine.sendMetaCloudMessage === 'function') {
    const candidateMetaCfgs = [
      db.getSettings()?.metaCloudApi,
      ...matches.map(m => m?.businessId ? db.getTenantSettings(m.businessId)?.metaCloudApi : null)
    ].filter(cfg => cfg && cfg.enabled && cfg.phoneNumberId && cfg.token);
    for (const cfg of candidateMetaCfgs) {
      try {
        const metaAttempt = await waEngine.sendMetaCloudMessage(cleanPhone, otpText, cfg);
        if (metaAttempt && metaAttempt.ok) {
          sendRes = metaAttempt;
          break;
        }
      } catch (_) {}
    }
  }

  if (!sendRes || !sendRes.ok) {
    const connectedCount = waEngine && waEngine.sessions
      ? Array.from(waEngine.sessions.values()).filter(s => s && s.connected).length
      : 0;
    const reason = (sendRes && sendRes.error) ? sendRes.error : 'WhatsApp offline';
    console.warn('[forgot-license] OTP WhatsApp send failed:', reason, '| connectedAccounts:', connectedCount);
    db.logAuditEvent({
      type: 'LICENSE_RECOVERY_OTP_FAILED',
      actor: maskPhoneForDisplay(cleanPhone),
      ip: req.ip || '',
      status: 'FAILED',
      details: { reason, connectedAccounts: connectedCount }
    });
    return res.status(503).json({
      ok: false,
      whatsappOffline: true,
      error: 'WhatsApp OTP සේවාව තාවකාලිකව ක්‍රියා විරහිතයි. කරුණාකර පහත WhatsApp Support හරහා හෝ Username & Password යොදා ඔබේ License Key එක ලබාගන්න.'
    });
  }

  licenseRecoveryOtps.set(cleanPhone, {
    otpHash: hashRecoveryOtp(cleanPhone, otp),
    expiresAt: now + 5 * 60 * 1000,
    cooldownUntil: now + 60 * 1000,
    attempts: 0,
    keys: matches.map(m => m.key)
  });

  db.logAuditEvent({
    type: 'LICENSE_RECOVERY_OTP_SENT',
    actor: maskPhoneForDisplay(cleanPhone),
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { keyCount: matches.length }
  });

  res.json({
    ok: true,
    maskedPhone: maskPhoneForDisplay(cleanPhone),
    expiresInSeconds: 300,
    cooldownSeconds: 60,
    message: '✅ රහස් කේතය (OTP) ඔබේ WhatsApp අංකයට යවන ලදී!'
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

app.post('/api/auth/forgot-license/verify', licenseRecoveryVerifyLimiter, async (req, res) => {
  try {
  const { phone, otp } = req.body || {};
  const cleanPhone = normalizeTrialPhone(phone);
  const cleanOtp = String(otp || '').replace(/\D/g, '');

  if (!cleanPhone || cleanPhone.length < 9 || cleanOtp.length !== 6) {
    return res.status(400).json({
      ok: false,
      error: 'Valid Mobile number and 6-digit OTP are required (වලංගු අංකය සහ ඉලක්කම් 6ක OTP එක ඇතුළත් කරන්න).'
    });
  }

  const now = Date.now();
  const entry = licenseRecoveryOtps.get(cleanPhone);
  if (!entry || entry.expiresAt <= now) {
    if (entry) licenseRecoveryOtps.delete(cleanPhone);
    return res.status(400).json({
      ok: false,
      error: 'OTP කල් ඉකුත් වී ඇත. කරුණාකර නව OTP එකක් ලබාගන්න.'
    });
  }

  if (entry.attempts >= 5) {
    licenseRecoveryOtps.delete(cleanPhone);
    return res.status(429).json({
      ok: false,
      error: 'වැරදි උත්සාහයන් වැඩි බැවින් OTP අවලංගු කරන ලදී. නව OTP එකක් ලබාගන්න.'
    });
  }

  const candidateHash = hashRecoveryOtp(cleanPhone, cleanOtp);
  const isValid =
    candidateHash.length === entry.otpHash.length &&
    crypto.timingSafeEqual(candidateHash, entry.otpHash);

  if (!isValid) {
    entry.attempts += 1;
    if (entry.attempts >= 5) {
      licenseRecoveryOtps.delete(cleanPhone);
      return res.status(429).json({
        ok: false,
        error: 'වැරදි උත්සාහයන් වැඩි බැවින් OTP අවලංගු කරන ලදී. නව OTP එකක් ලබාගන්න.'
      });
    }
    const remainingAttempts = 5 - entry.attempts;
    return res.status(401).json({
      ok: false,
      remainingAttempts,
      error: `වැරදි OTP කේතයකි. තව උත්සාහයන් ${remainingAttempts}ක් ඉතිරිය.`
    });
  }

  // Single-use OTP: invalidate immediately before releasing recovered keys
  licenseRecoveryOtps.delete(cleanPhone);

  const recoveredList = [];
  for (const k of (entry.keys || [])) {
    const fresh = db.getLicenseByKey(k);
    if (!fresh || fresh.status === 'Revoked') continue;
    const biz = fresh.businessId ? db.getBusiness(fresh.businessId) : null;
    const ownerAcc = fresh.businessId ? db.getPortalOwnerAccount(fresh.businessId) : null;
    recoveredList.push({
      key: fresh.key,
      plan: fresh.plan,
      planLabel: fresh.planLabel || fresh.plan,
      status: fresh.status,
      expiresAt: fresh.expiresAt,
      daysLeft: fresh.daysLeft,
      storeName: (biz && biz.name) || fresh.clientName || 'Store',
      hasPortalAccount: !!ownerAcc,
      portalUsername: ownerAcc ? ownerAcc.username : null
    });
  }

  const lines = recoveredList.map(item =>
    `🏪 *${item.storeName}* (${item.status})\n🔑 Key: \`${item.key}\`\n📅 Expires: ${new Date(item.expiresAt).toLocaleDateString()}`
  );
  if (lines.length > 0) {
    const backupMsg =
      `✅ *OmniSix AI — Recovered License Key(s)*\n\n` +
      lines.join('\n\n') +
      `\n\nSign In / Sign Up සඳහා මෙම License Key එක ආරක්ෂිතව භාවිතා කරන්න.`;
    waEngine.sendTextMessage(cleanPhone, backupMsg).catch(() => {});
  }

  db.logAuditEvent({
    type: 'LICENSE_KEY_RECOVERED_VIA_OTP',
    actor: maskPhoneForDisplay(cleanPhone),
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { keyCount: recoveredList.length }
  });

  res.json({
    ok: true,
    licenses: recoveredList
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

app.post('/api/auth/forgot-license/by-credentials', licenseRecoveryCredsLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser || !password) {
    return res.status(400).json({
      ok: false,
      error: 'Username and password are required (Username සහ Password ඇතුළත් කරන්න).'
    });
  }

  const failInfo = staffFailureTracker.get(cleanUser);
  if (failInfo && failInfo.lockedUntil > Date.now()) {
    const mins = Math.ceil((failInfo.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({
      ok: false,
      error: `Account temporarily locked due to failed attempts. Retry in ${mins}m.`
    });
  }

  const member = db.authenticateStaff(cleanUser, password);
  if (!member) {
    const isExpiredLock = failInfo && failInfo.lockedUntil > 0 && failInfo.lockedUntil <= Date.now();
    const nextCount = (isExpiredLock ? 0 : (failInfo?.count || 0)) + 1;
    const lockedUntil = nextCount >= 5 ? Date.now() + 10 * 60 * 1000 : 0;
    recordStaffFailure(cleanUser, nextCount, lockedUntil);
    return res.status(401).json({
      ok: false,
      error: 'Invalid Username or Password (වැරදි Username හෝ Password එකකි).'
    });
  }

  if (!member.businessId || member.businessId === 'all') {
    return res.status(403).json({
      ok: false,
      error: 'Store-linked portal account required to recover a business license.'
    });
  }

  const matchedRaw = (db.data.licenses || []).filter(l =>
    l && l.key && (l.businessId === member.businessId || (member.licenseKey && l.key === member.licenseKey))
  );
  const seen = new Set();
  const recoveredList = [];
  for (const raw of matchedRaw) {
    const uKey = String(raw.key).trim().toUpperCase();
    if (seen.has(uKey)) continue;
    const fresh = db.getLicenseByKey(raw.key);
    if (!fresh || fresh.status === 'Revoked') continue;
    seen.add(uKey);
    const biz = fresh.businessId ? db.getBusiness(fresh.businessId) : null;
    const ownerAcc = fresh.businessId ? db.getPortalOwnerAccount(fresh.businessId) : null;
    recoveredList.push({
      key: fresh.key,
      plan: fresh.plan,
      planLabel: fresh.planLabel || fresh.plan,
      status: fresh.status,
      expiresAt: fresh.expiresAt,
      daysLeft: fresh.daysLeft,
      storeName: (biz && biz.name) || fresh.clientName || 'Store',
      hasPortalAccount: !!ownerAcc,
      portalUsername: ownerAcc ? ownerAcc.username : null
    });
  }

  if (recoveredList.length === 0) {
    return res.status(404).json({
      ok: false,
      error: 'No active or recoverable License Key found for this store.'
    });
  }

  staffFailureTracker.delete(cleanUser);
  db.logAuditEvent({
    type: 'LICENSE_KEY_RECOVERED_BY_CREDENTIALS',
    businessId: member.businessId,
    actor: cleanUser,
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { keyCount: recoveredList.length }
  });

  res.json({
    ok: true,
    licenses: recoveredList
  });
});

app.post('/api/auth/portal-change-password', requireSessionAuth, staffLoginLimiter, (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const bId = resolveReqBusinessId(req);
    const username = req.staffUser && req.staffUser.username ? req.staffUser.username : null;
    if (!bId) {
      return res.status(400).json({ ok: false, error: 'Store business context is required.' });
    }
    const result = db.changePortalPassword(bId, currentPassword, newPassword, username);
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error || 'Could not change password.' });
    }
    db.logAuditEvent({
      type: 'PORTAL_PASSWORD_CHANGED',
      businessId: bId,
      actor: result.username || username || 'portal_owner',
      ip: req.ip || '',
      status: 'SUCCESS'
    });
    res.json({ ok: true, username: result.username, message: 'Password updated successfully!' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Failed to update password.' });
  }
});

app.post('/api/auth/free-trial', freeTrialLimiter, (req, res) => {
  const { clientName, clientPhone } = req.body || {};
  if (!clientName || !clientPhone) {
    return res.status(400).json({ ok: false, error: 'Store Name and Phone number are required (නම සහ දුරකථන අංකය අවශ්‍යයි).' });
  }

  const cleanPhone = normalizeTrialPhone(clientPhone);
  if (cleanPhone.length < 9) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid WhatsApp phone number (වලංගු WhatsApp අංකයක් ඇතුළත් කරන්න).' });
  }

  // Prevent multiple trial keys for the same phone number (normalized, even if expired or format differs)
  const existingTrials = (db.data.licenses || []).filter(l =>
    normalizeTrialPhone(l.clientPhone) === cleanPhone && l.plan === 'TRIAL'
  );
  const existingTrialBiz = (db.data.businesses || []).find(b =>
    b.trialPhone && normalizeTrialPhone(b.trialPhone) === cleanPhone
  );

  if (existingTrials.length > 0 || existingTrialBiz) {
    return res.status(403).json({
      ok: false,
      error: 'මෙම දුරකථන අංකයට දැනටමත් 3-Day Free Trial Key එකක් නිකුත් කර ඇත. එක් අංකයකට Trial Key එකක් ලබා ගත හැක්කේ එක් වරක් පමණි. කරුණාකර ලියාපදිංචි Email/WhatsApp හරහා ලබාගත් Key එක භාවිතා කරන්න හෝ Paid Plan එකක් මිලදී ගන්න.'
    });
  }

  const cleanSlug = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'store_' + Date.now();

  // Register newly created store with createdAt timestamp so trial countdown starts now (Full Enterprise VIP features unlocked!)
  const newBiz = {
    id: cleanSlug,
    name: clientName,
    category: 'other',
    subscriptionPlan: 'enterprise',
    ownerName: clientName,
    phone: clientPhone,
    whatsappPhone: cleanPhone,
    bankDetails: '',
    deliveryPolicy: 'Islandwide delivery available.',
    currency: 'Rs.',
    welcomeMessage: `ආයුබෝවන්! ${clientName} වෙත සාදරයෙන් පිළිගන්නවා. මම ඔබට අද කොහොමද උදව් කරන්න පුළුවන්?`,
    dataset: `Store: ${clientName}\nContact: ${clientPhone}\nServices: Inquiries & Orders\nDelivery: Islandwide Delivery`,
    createdAt: new Date().toISOString(),
    isActive: false,
    trialPhone: cleanPhone // Lock trial to this phone number
  };

  if (!db.data.businesses) db.data.businesses = [];
  if (db.data.businesses.some(b => b.id === cleanSlug)) {
    newBiz.id = cleanSlug + '_' + Math.random().toString(36).slice(2, 6);
  }
  db.data.businesses.push(newBiz);

  // Create real active 3-Day Trial License Key
  const newLic = db.generateLicense({
    plan: 'TRIAL',
    clientName,
    clientPhone,
    businessId: newBiz.id,
    notes: 'Free 3-Day Trial Self-Registered'
  });

  res.json({
    ok: true,
    license: newLic,
    message: '🎉 Free 3-Day Trial License Activated!'
  });
});

// ─── Super Admin Master Password & Token Management ──────────────────────────
const ADMIN_MASTER_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_MASTER_PASSWORD) {
  throw new Error('ADMIN_PASSWORD env var is required. The hardcoded master PIN has been removed for security.');
}
const activeAdminSessions = new Map(); // in-memory cache
const ADMIN_SESSION_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days persistent

function isAdminTokenValid(token) {
  if (!token || typeof token !== 'string') return false;
  const clean = token.trim();
  const now = Date.now();
  if (activeAdminSessions.has(clean) && activeAdminSessions.get(clean) > now) return true;
  if (db.data && db.data.adminSessions && db.data.adminSessions[clean] && db.data.adminSessions[clean] > now) {
    activeAdminSessions.set(clean, db.data.adminSessions[clean]);
    return true;
  }
  return false;
}

function pruneAdminSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of activeAdminSessions.entries()) {
    if (now > expiresAt) activeAdminSessions.delete(token);
  }
  if (db.data && db.data.adminSessions) {
    for (const [t, exp] of Object.entries(db.data.adminSessions)) {
      if (now > exp) delete db.data.adminSessions[t];
    }
  }
}
const adminPruneTimer = setInterval(pruneAdminSessions, 30 * 60 * 1000);
if (adminPruneTimer.unref) adminPruneTimer.unref();

function requireAdminAuth(req, res, next) {
  const token = req.headers['x-admin-token'] || parseCookies(req).omnisix_admin_token;
  if (!isAdminTokenValid(token)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Master Admin Security PIN required.' });
  }
  next();
}

app.post('/api/admin/login', adminLoginLimiter, (req, res) => {
  const { password, totpCode } = req.body || {};
  const rawIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const clientIp = String(rawIp).split(',')[0].trim();

  if (!password) {
    db.logAuditEvent({
      type: 'ADMIN_LOGIN_EMPTY_ATTEMPT',
      actor: 'Unknown',
      ip: clientIp,
      status: 'FAILED',
      details: { reason: 'No password provided' }
    });
    return res.status(401).json({ ok: false, error: 'Security Password is required.' });
  }

  const inputBuf = Buffer.from(String(password).trim());
  const masterBuf = Buffer.from(ADMIN_MASTER_PASSWORD);
  const isValid = inputBuf.length === masterBuf.length && crypto.timingSafeEqual(inputBuf, masterBuf);
  if (!isValid) {
    db.logAuditEvent({
      type: 'ADMIN_LOGIN_FAILED',
      actor: 'Unknown',
      ip: clientIp,
      status: 'FAILED',
      details: { reason: 'Incorrect Master Security PIN' }
    });
    return res.status(401).json({ ok: false, error: 'වැරදි Master Security Password එකක්. නැවත උත්සාහ කරන්න.' });
  }

  // Enforce Super Admin 2FA TOTP if enabled
  const adminSec = typeof db.getAdminSecurityConfig === 'function' ? db.getAdminSecurityConfig() : { totpEnabled: false };
  if (adminSec && adminSec.totpEnabled && adminSec.totpSecret) {
    const cleanTotp = String(totpCode || '').trim();
    if (!cleanTotp) {
      return res.status(401).json({
        ok: false,
        requireTotp: true,
        error: 'Enter your 6-digit Authenticator 2FA code to complete login.'
      });
    }
    const plainTotpSecret = decryptSecret(adminSec.totpSecret);
    if (!verifyTotpCode(plainTotpSecret, cleanTotp)) {
      db.logAuditEvent({
        type: 'ADMIN_2FA_FAILED',
        actor: 'Super Admin',
        ip: clientIp,
        status: 'FAILED',
        details: { reason: 'Invalid 6-digit TOTP code' }
      });
      return res.status(401).json({
        ok: false,
        requireTotp: true,
        error: 'Invalid or expired 6-digit 2FA Authenticator code.'
      });
    }
  }

  const token = 'adm_' + crypto.randomBytes(32).toString('hex');
  const exp = Date.now() + ADMIN_SESSION_DURATION;
  activeAdminSessions.set(token, exp);
  if (!db.data.adminSessions) db.data.adminSessions = {};
  db.data.adminSessions[token] = exp;
  db.save();

  db.logAuditEvent({
    type: 'ADMIN_LOGIN_SUCCESS',
    actor: 'Super Admin',
    ip: clientIp,
    status: 'SUCCESS',
    details: { authMethod: adminSec?.totpEnabled ? 'Master PIN + 2FA' : 'Master PIN' }
  });

  setAuthCookie(res, req, 'omnisix_admin_token', token, Math.floor(ADMIN_SESSION_DURATION / 1000));
  res.json({ ok: true, token, message: 'Super Admin Security Access Granted' });
});

app.get('/api/admin/verify', (req, res) => {
  const token = req.headers['x-admin-token'] || parseCookies(req).omnisix_admin_token;
  if (isAdminTokenValid(token)) {
    return res.json({ ok: true, authenticated: true });
  }
  res.status(401).json({ ok: false, authenticated: false });
});

app.post('/api/admin/logout', (req, res) => {
  const token = req.headers['x-admin-token'] || parseCookies(req).omnisix_admin_token;
  if (token) {
    activeAdminSessions.delete(token);
    if (db.data && db.data.adminSessions && db.data.adminSessions[token]) {
      delete db.data.adminSessions[token];
      db.save();
    }
  }
  setAuthCookie(res, req, 'omnisix_admin_token', '', 0);
  res.json({ ok: true });
});

app.post('/api/admin/logout-all', requireAdminAuth, (req, res) => {
  activeAdminSessions.clear();
  if (typeof db.revokeAllAdminSessions === 'function') {
    db.revokeAllAdminSessions();
  }
  db.logAuditEvent({
    type: 'ADMIN_LOGOUT_ALL_DEVICES',
    actor: 'Super Admin',
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { reason: 'All active admin sessions revoked' }
  });
  setAuthCookie(res, req, 'omnisix_admin_token', '', 0);
  res.json({ ok: true, message: 'All active Super Admin sessions have been revoked.' });
});

app.get('/api/admin/2fa/status', requireAdminAuth, (req, res) => {
  const sec = typeof db.getAdminSecurityConfig === 'function' ? db.getAdminSecurityConfig() : { totpEnabled: false };
  res.json({ ok: true, enabled: Boolean(sec && sec.totpEnabled) });
});

app.post('/api/admin/2fa/setup', requireAdminAuth, async (req, res) => {
  try {
    const secret = generateTotpSecret();
    const otpauthUrl = buildTotpOtpAuthUri(secret, 'SuperAdmin', 'OmniSix AI');
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    if (typeof db.updateAdminSecurityConfig === 'function') {
      db.updateAdminSecurityConfig({ pendingTotpSecret: secret });
    }
    res.json({ ok: true, secret, otpauthUrl, qrDataUrl });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to generate 2FA QR' });
  }
});

app.post('/api/admin/2fa/verify-enable', requireAdminAuth, (req, res) => {
  const { code } = req.body || {};
  const sec = typeof db.getAdminSecurityConfig === 'function' ? db.getAdminSecurityConfig() : null;
  const pending = sec && sec.pendingTotpSecret ? decryptSecret(sec.pendingTotpSecret) : '';
  if (!pending) {
    return res.status(400).json({ ok: false, error: 'Run 2FA setup first to generate a QR secret.' });
  }
  if (!verifyTotpCode(pending, code)) {
    return res.status(400).json({ ok: false, error: 'Invalid 6-digit verification code.' });
  }
  db.updateAdminSecurityConfig({ totpEnabled: true, totpSecret: pending, pendingTotpSecret: '' });
  db.logAuditEvent({
    type: 'ADMIN_2FA_ENABLED',
    actor: 'Super Admin',
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { method: 'RFC6238-TOTP' }
  });
  res.json({ ok: true, enabled: true });
});

app.post('/api/admin/2fa/disable', requireAdminAuth, (req, res) => {
  const { code, password } = req.body || {};
  const sec = typeof db.getAdminSecurityConfig === 'function' ? db.getAdminSecurityConfig() : null;
  const currentSecret = sec && sec.totpSecret ? decryptSecret(sec.totpSecret) : '';
  const codeOk = currentSecret && code && verifyTotpCode(currentSecret, code);
  const pwBuf = Buffer.from(String(password || '').trim());
  const masterBuf = Buffer.from(ADMIN_MASTER_PASSWORD);
  const pwOk = pwBuf.length === masterBuf.length && crypto.timingSafeEqual(pwBuf, masterBuf);
  if (!codeOk && !pwOk) {
    return res.status(401).json({ ok: false, error: 'Valid 6-digit 2FA code or Master Password required to disable 2FA.' });
  }
  db.updateAdminSecurityConfig({ totpEnabled: false, totpSecret: '', pendingTotpSecret: '' });
  db.logAuditEvent({
    type: 'ADMIN_2FA_DISABLED',
    actor: 'Super Admin',
    ip: req.ip || '',
    status: 'SUCCESS',
    details: { reason: 'Disabled by Super Admin' }
  });
  res.json({ ok: true, enabled: false });
});

// ─── Super Admin License Management APIs ─────────────────────────────────────
app.get(['/api/admin/licenses', '/api/licenses'], requireAdminAuth, (req, res) => {
  res.json({
    ok: true,
    licenses: db.getLicenses()
  });
});

app.post('/api/admin/generate-key', requireAdminAuth, (req, res) => {
  try {
    const { plan, clientName, clientPhone, notes } = req.body;
    const lic = db.generateLicense({ plan, clientName, clientPhone, notes });
    res.json({ ok: true, license: lic });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/extend-key', requireAdminAuth, (req, res) => {
  try {
    const { key, days } = req.body;
    const lic = db.extendLicense(key, parseInt(days) || 30);
    if (!lic) return res.status(404).json({ ok: false, error: 'License key not found' });
    res.json({ ok: true, license: lic });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/toggle-key', requireAdminAuth, (req, res) => {
  try {
    const { key } = req.body;
    const lic = db.toggleLicenseActive(key);
    if (!lic) return res.status(404).json({ ok: false, error: 'License key not found' });
    res.json({ ok: true, license: lic });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/delete-key', requireAdminAuth, (req, res) => {
  try {
    const { key } = req.body;
    const ok = db.deleteLicense(key);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/store-package', requireAdminAuth, (req, res) => {
  try {
    const { businessId, action, days, planTier } = req.body || {};
    if (!businessId || !action) {
      return res.status(400).json({ ok: false, error: 'businessId and action are required' });
    }
    const result = db.manageStorePackage(String(businessId).trim(), { action, days, planTier });
    if (!result.ok) {
      return res.status(result.error === 'Store not found' ? 404 : 400).json(result);
    }
    db.logAuditEvent({
      type: 'STORE_PACKAGE_UPDATED',
      businessId: String(businessId).trim(),
      actor: 'Super Admin',
      ip: req.ip || '',
      status: 'SUCCESS',
      details: { action, days: result.daysAdded || days || null, planTier: planTier || null }
    });
    res.json({
      ...result,
      businesses: db.getAllBusinesses(),
      licenses: db.getLicenses()
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── Super Admin Database Backup & Restore APIs ──────────────────────────────
app.get('/api/admin/db/export', requireAdminAuth, (req, res) => {
  const data = db.exportDatabase();
  const dateStr = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="omnisix_database_backup_${dateStr}.json"`);
  res.send(JSON.stringify(data, null, 2));
});

app.post('/api/admin/db/import', requireAdminAuth, (req, res) => {
  try {
    const { databaseJson } = req.body;
    if (!databaseJson) {
      return res.status(400).json({ ok: false, error: 'Database JSON payload is required.' });
    }
    const parsed = typeof databaseJson === 'string' ? JSON.parse(databaseJson) : databaseJson;
    const result = db.importDatabase(parsed);
    res.json({
      ok: true,
      message: 'Database backup imported and merged successfully!',
      stats: result
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Invalid backup file: ' + err.message });
  }
});

// ─── Client Portal Scoped Store API & SaaS Multi-Tenant Isolation ─────────────

// ─── 🔒 Sensitive Credential Sanitizer & Data Shield ─────────────────────────
function sanitizeBusinessData(b, isAdmin = false) {
  if (!b) return null;
  const clone = JSON.parse(JSON.stringify(b));
  if (clone.settings) {
    const masked = maskSettingsForClient(clone.settings);
    const hasConfiguredApiKey = Boolean(masked?._hasSecrets?.geminiApiKey || masked?._hasSecrets?.geminiApiKeys);
    const geminiApiKeyCount = Number(masked?.geminiApiKeyCount || (hasConfiguredApiKey ? 1 : 0));
    if (!isAdmin) {
      delete masked.geminiApiKey;
      delete masked.geminiApiKeys;
      masked.hasConfiguredApiKey = hasConfiguredApiKey;
      masked.geminiApiKeyCount = geminiApiKeyCount;
    }
    clone.settings = masked;
  }
  return clone;
}

function parseCookies(req) {
  const out = {};
  const raw = req && req.headers && req.headers.cookie;
  if (!raw || typeof raw !== 'string') return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
  }
  return out;
}

function setAuthCookie(res, req, name, value, maxAgeSec) {
  const isHttps = !!(req.secure || req.headers['x-forwarded-proto'] === 'https');
  const attrs = [
    `${name}=${encodeURIComponent(value || '')}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Number(maxAgeSec) || 0)}`
  ];
  if (isHttps) attrs.push('Secure');
  res.append('Set-Cookie', attrs.join('; '));
}

function getStaffSessionFromReq(req) {
  const rawTok = req.headers['x-staff-token']
    || parseCookies(req).omnisix_staff_token
    || (req.query && req.query.staffToken)
    || ((typeof req.headers['x-admin-token'] === 'string' && req.headers['x-admin-token'].startsWith('stf_')) ? req.headers['x-admin-token'] : null);
  if (!rawTok || typeof db.validateStaffSession !== 'function') return null;
  return db.validateStaffSession(rawTok);
}

// Unified Role-Based Access Control (Admin, Active Tenant, Scoped Staff, or API Key)
function requireSessionAuth(req, res, next) {
  if (isAdminReq(req)) {
    return next();
  }

  const key = req.headers['x-license-key'] || (req.query && (req.query.licenseKey || req.query.key));
  if (key && typeof key === 'string') {
    const cleanKey = key.trim();
    const lic = db.getLicenseByKey(cleanKey);
    if (lic && lic.status === 'Active' && lic.businessId) {
      const sub = db.isBusinessSubscriptionActive(lic.businessId);
      if (sub && sub.active && !sub.isExpired) {
        req.tenantBusinessId = lic.businessId;
        return next();
      }
      return res.status(402).json({
        ok: false,
        error: 'Subscription expired: නොමිලේ අත්හදා බැලීමේ කාලය (Trial) අවසන් වී ඇත. කරුණාකර Paid Plan එකක් මිලදී ගන්න.',
        subscription: sub
      });
    }
  }

  const staffSess = getStaffSessionFromReq(req);
  if (staffSess) {
    req.staffUser = staffSess;
    if (staffSess.businessId && staffSess.businessId !== 'all') {
      req.tenantBusinessId = staffSess.businessId;
    }
    return next();
  }

  const apiKey = req.headers['x-api-key'] || (req.query && req.query.apiKey);
  if (apiKey && typeof db.validateApiKey === 'function' && db.validateApiKey(apiKey)) {
    const lic = db.getLicenseByKey(apiKey.trim());
    if (lic && lic.businessId) {
      req.tenantBusinessId = lic.businessId;
    }
    return next();
  }

  return res.status(401).json({
    ok: false,
    error: 'ආරක්ෂිත ප්‍රවේශය අවශ්‍යයි (Authentication Required). කරුණාකර වලංගු License Key එකක් හෝ Admin PIN මඟින් පිවිසෙන්න.'
  });
}

function isAdminReq(req) {
  const token = req.headers['x-admin-token'] || parseCookies(req).omnisix_admin_token;
  return isAdminTokenValid(token);
}

function isTenantReq(req) {
  if (isAdminReq(req)) return false;
  const staffSess = getStaffSessionFromReq(req);
  if (staffSess) {
    // Only staff with a specific businessId (not 'all') are tenant requests
    return !!(staffSess.businessId && staffSess.businessId !== 'all');
  }
  const key = req.headers['x-license-key'] || (req.query && (req.query.licenseKey || req.query.key));
  if (!key || typeof key !== 'string') return false;
  const cleanKey = key.trim();
  const lic = db.getLicenseByKey(cleanKey);
  if (!lic || lic.status !== 'Active' || !lic.businessId) return false;
  const sub = db.isBusinessSubscriptionActive(lic.businessId);
  return !!(sub && sub.active && !sub.isExpired);
}

function isOwnedByCaller(req, record) {
  if (!record) return false;
  if (!isTenantReq(req)) return true;
  const bId = resolveReqBusinessId(req);
  return !record.businessId || record.businessId === bId;
}

function resolveReqBusinessId(req) {
  const staffSess = getStaffSessionFromReq(req);
  if (staffSess && staffSess.businessId && staffSess.businessId !== 'all') {
    return staffSess.businessId;
  }
  const key = req.headers['x-license-key'] || (req.query && req.query.licenseKey) || (req.query && req.query.key);
  if (key) {
    const lic = db.getLicenseByKey(key);
    if (lic && lic.status === 'Active') {
      if (lic.businessId) {
        const b = db.getBusiness(lic.businessId);
        const isTrialLic = String(lic.plan || '').toUpperCase().includes('TRIAL');
        if (b && isTrialLic && b.subscriptionPlan !== 'enterprise') {
          db.updateBusinessPlan(b.id, 'enterprise');
        } else if (b && b.subscriptionPlan && lic.planTier !== b.subscriptionPlan) {
          lic.planTier = b.subscriptionPlan;
          db.save();
        }
        return lic.businessId;
      }
      const bizName = lic.clientName || 'Store';
      const cleanSlug = bizName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'store_' + Date.now();
      const newBiz = {
        id: cleanSlug,
        name: bizName,
        category: 'other',
        subscriptionPlan: String(lic.plan || '').toUpperCase().includes('TRIAL') ? 'enterprise' : (lic.planTier || 'starter'),
        ownerName: bizName,
        phone: lic.clientPhone || '',
        whatsappPhone: (lic.clientPhone || '').replace(/\D/g, ''),
        bankDetails: '',
        deliveryPolicy: 'Islandwide delivery available.',
        currency: 'Rs.',
        welcomeMessage: `ආයුබෝවන්! ${bizName} වෙත සාදරයෙන් පිළිගන්නවා. මම ඔබට අද කොහොමද උදව් කරන්න පුළුවන්?`,
        dataset: `Store: ${bizName}\nContact: ${lic.clientPhone || '-'}\nServices: Inquiries & Orders\nDelivery: Islandwide Delivery`,
        isActive: false
      };
      if (!db.data.businesses) db.data.businesses = [];
      db.data.businesses.push(newBiz);
      lic.businessId = cleanSlug;
      db.save();
      return cleanSlug;
    }
  }

  // Admin Multi-Tab or Global Staff requests: Allow custom store switching
  if (isAdminReq(req) || (staffSess && staffSess.businessId === 'all')) {
    const headerBizId = req.headers['x-business-id'];
    if (headerBizId && db.getBusiness(headerBizId)) {
      return headerBizId;
    }

    if (req.query) {
      const qb = req.query.store || req.query.biz || req.query.businessId;
      if (qb && db.getBusiness(qb)) {
        return qb;
      }
    }

    // NOTE: req.body.businessId is intentionally NOT trusted here to prevent business ID spoofing.
    // The business ID must always be derived from the authenticated session/token, not from request body.
  }

  // Unauthenticated requests MUST NOT access any private store
  return null;
}

app.get('/api/portal/store', (req, res) => {
  const key = req.headers['x-license-key'] || (req.query && req.query.key);
  const staffSess = getStaffSessionFromReq(req);

  let tenantBizId = null;
  let lic = null;

  if (key) {
    lic = db.getLicenseByKey(key);
    if (!lic || lic.status !== 'Active') {
      const linkedBiz = lic && lic.businessId ? db.getBusiness(lic.businessId) : null;
      const isSuspended = !!(linkedBiz && linkedBiz.isSuspended);
      return res.status(401).json({
        ok: false,
        isSuspended,
        error: isSuspended
          ? 'ඔබගේ පැකේජය පරිපාලක විසින් තාවකාලිකව නවතා ඇත (Package Stopped by Admin — WhatsApp Support: 076 210 7601).'
          : 'Access Denied: License Key is invalid, expired or revoked.'
      });
    }
    tenantBizId = lic.businessId;
    if (!tenantBizId) {
      return res.status(403).json({ ok: false, error: 'Tenant Error: No store linked to this license key.' });
    }
    const requestedBizId = req.headers['x-business-id'] || (req.query && (req.query.biz || req.query.store));
    if (requestedBizId && requestedBizId !== tenantBizId) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant store access prohibited. Strict multi-tenant isolation enforced.' });
    }
  } else if (staffSess) {
    // Staff with businessId: 'all' can only access if they have super-admin auth token
    if (staffSess.businessId === 'all') {
      if (!isAdminReq(req)) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Global staff access requires super-admin authentication.' });
      }
      const reqBiz = req.headers['x-business-id'] || (req.query && (req.query.biz || req.query.store));
      tenantBizId = (reqBiz && db.getBusiness(reqBiz)) ? reqBiz : db.getActiveBusiness().id;
    } else {
      tenantBizId = staffSess.businessId;
      const requestedBizId = req.headers['x-business-id'] || (req.query && (req.query.biz || req.query.store));
      if (requestedBizId && requestedBizId !== tenantBizId) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Staff account cannot access another store.' });
      }
    }
  } else {
    return res.status(401).json({ ok: false, error: 'Access Denied: Valid License Key or Staff Login required.' });
  }

  const biz = db.getBusiness(tenantBizId);
  if (!biz) {
    return res.status(404).json({ ok: false, error: 'Business store not found.' });
  }

  const subStatus = db.isBusinessSubscriptionActive(biz.id);
  const orders = db.getOrders(biz.id);
  const products = db.getProducts(biz.id);
  const flows = db.getCustomFlows(biz.id);
  const chats = (db.data.chats || []).filter(c => c.businessId === biz.id);

  const portalOwner = db.getPortalOwnerAccount(biz.id);

  res.json({
    ok: true,
    isStaff: !!staffSess,
    hasPortalAccount: !!portalOwner,
    portalUsername: portalOwner ? portalOwner.username : null,
    staffUser: staffSess ? {
      id: staffSess.id,
      name: staffSess.name,
      username: staffSess.username,
      role: staffSess.role,
      isPortalOwner: !!staffSess.isPortalOwner,
      businessId: staffSess.businessId
    } : null,
    license: lic || {
      key: 'STAFF-SESSION',
      plan: (subStatus && subStatus.planLabel) || biz.subscriptionPlan || 'enterprise',
      clientName: staffSess ? staffSess.name : biz.name,
      daysLeft: subStatus && subStatus.daysLeft !== undefined ? subStatus.daysLeft : 365,
      status: 'Active'
    },
    business: sanitizeBusinessData(biz),
    subscription: subStatus,
    products,
    flows,
    orders,
    chats,
    stats: {
      totalOrders: orders.length,
      revenueLKR: orders.reduce((s, o) => s + (parseInt(String(o.amount || '0').replace(/\D/g, '')) || 0), 0).toLocaleString(),
      totalChats: chats.length,
      productsCount: products.length
    }
  });
});

// Secure Super Admin Master PIN endpoint (Admin Panel only, requires active admin token)
app.get('/api/admin/master-info', requireAdminAuth, (req, res) => {
  res.json({
    ok: true,
    message: 'Master admin authentication endpoint - PIN not exposed for security'
  });
});

// Business Profile & Preset Management
app.get('/api/business', (req, res) => {
  const isAdmin = isAdminReq(req);
  const isTenant = isTenantReq(req);
  const requestedBizId = req.headers['x-business-id'] || (req.query && (req.query.store || req.query.biz || req.query.businessId));

  if (isTenant) {
    const key = req.headers['x-license-key'] || (req.query && (req.query.licenseKey || req.query.key));
    const lic = key ? db.getLicenseByKey(key) : null;
    const tenantBizId = lic ? lic.businessId : resolveReqBusinessId(req);
    const tenantBiz = db.getBusiness(tenantBizId) || db.getActiveBusiness();
    const sanitized = sanitizeBusinessData(tenantBiz, false);
    return res.json({
      ok: true,
      active: sanitized,
      businesses: [sanitized] // Multi-tenant isolation: Tenants CANNOT see other stores!
    });
  }

  if (isAdmin) {
    const scopedActive = (requestedBizId && db.getBusiness(requestedBizId)) ? db.getBusiness(requestedBizId) : db.getActiveBusiness();
    return res.json({
      ok: true,
      active: sanitizeBusinessData(scopedActive, true),
      businesses: db.getAllBusinesses().map(b => sanitizeBusinessData(b, true))
    });
  }

  // Unauthenticated public visitor: ONLY return safe public store metadata (optionally scoped by businessId)
  const publicActive = (requestedBizId && db.getBusiness(requestedBizId)) || db.getActiveBusiness();
  const publicSettings = db.getTenantSettings(publicActive.id) || db.getSettings();
  res.json({
    ok: true,
    active: {
      id: publicActive.id,
      name: publicActive.name,
      category: publicActive.category,
      phone: publicActive.phone,
      whatsappPhone: publicActive.whatsappPhone,
      currency: publicActive.currency || 'Rs.',
      brandColor: publicActive.brandColor || '#2563EB',
      logoUrl: publicActive.logoUrl || '',
      welcomeMessage: publicActive.welcomeMessage,
      deliveryPolicy: publicActive.deliveryPolicy,
      isDeliveryDetailsEnabled: isDeliveryEnabled(publicSettings)
    },
    businesses: [] // Strictly empty for unauthenticated public requests!
  });
});

// ─── ☁️ Cloud Media Offload Storage (MongoDB GridFS / Disk / Cloudinary) ─────
app.get('/api/media/:id', async (req, res) => {
  try {
    const item = await mediaStore.getMedia(req.params.id);
    if (!item || !item.buffer) {
      return res.status(404).json({ ok: false, error: 'Media not found' });
    }

    const meta = item.meta || {};
    const isPrivate = isPrivateMediaMeta(meta);
    if (isPrivate) {
      const signedOk = verifyMediaToken(req.params.id, req.query?.sig, req.query?.exp, meta.businessId || '');
      const adminOk = isAdminReq(req);
      const staffSess = !adminOk ? getStaffSessionFromReq(req) : null;
      const tenantOk = !adminOk && (isTenantReq(req) || Boolean(staffSess));
      if (!signedOk && !adminOk) {
        if (!tenantOk) {
          return res.status(401).json({ ok: false, error: 'Authentication required for private media' });
        }
        const callerBiz = resolveReqBusinessId(req);
        if (meta.businessId && callerBiz && callerBiz !== 'all' && meta.businessId !== callerBiz) {
          return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant private media access denied.' });
        }
      }
    }

    const safeHeaders = resolveSafeMediaHeaders(item.mimeType);
    for (const [hk, hv] of Object.entries(safeHeaders.headers)) {
      res.setHeader(hk, hv);
    }
    res.setHeader('Cache-Control', isPrivate ? 'private, no-store, max-age=0' : 'public, max-age=31536000, immutable');
    res.send(item.buffer);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/media/upload', requireSessionAuth, async (req, res) => {
  try {
    const { base64Data, dataUrl, mimeType, purpose, source } = req.body || {};
    const payload = base64Data || dataUrl;
    if (!payload) {
      return res.status(400).json({ ok: false, error: 'base64Data or dataUrl required' });
    }
    const bId = resolveReqBusinessId(req);
    const saved = await mediaStore.saveMedia(payload, mimeType || 'image/jpeg', {
      businessId: bId,
      purpose: purpose || source || 'general'
    });
    if (!saved.ok) {
      return res.status(400).json(saved);
    }
    res.json(saved);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post(['/api/business/select', '/api/business/switch'], requireAdminAuth, (req, res) => {
  const { id } = req.body;
  const active = db.setActiveBusiness(id);
  res.json({ ok: true, active });
});

app.post('/api/business/save', requireSessionAuth, (req, res) => {
  const isTenant = isTenantReq(req);
  const bId = isTenant ? resolveReqBusinessId(req) : (req.body.id || resolveReqBusinessId(req));
  if (!bId) return res.status(400).json({ ok: false, error: 'Business store ID required' });
  const rawBody = (req.body && typeof req.body === 'object') ? { ...req.body } : {};
  if (isTenant) {
    for (const forbidden of [
      'id', 'subscriptionPlan', 'plan', 'planTier', 'isTrial', 'licenseKey',
      'expiresAt', 'trialExpiresAt', 'isActive', 'aiMonthlyQuota', 'aiRepliesUsed',
      'portalAccount', 'portalPasswordHash'
    ]) {
      delete rawBody[forbidden];
    }
  }
  const updatedData = { ...rawBody, id: bId };
  const business = db.saveBusiness(updatedData);
  if (updatedData.dataset !== undefined) {
    syncBusinessDatasetToSessions(business.id, business.dataset);
  }
  res.json({ ok: true, business: sanitizeBusinessData(business) });
});

app.post('/api/business/update', requireAdminAuth, (req, res) => {
  try {
    const { id, name, category, ownerName, phone, bankDetails, deliveryPolicy, welcomeMessage, dataset, subscriptionPlan } = req.body;
    if (!id) return res.status(400).json({ ok: false, error: 'Store ID is required' });
    const existing = db.getBusiness(id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Store not found' });
    if (name) existing.name = name.trim();
    if (category) existing.category = category;
    if (ownerName !== undefined) existing.ownerName = ownerName.trim();
    if (phone !== undefined) {
      existing.phone = phone.trim();
      existing.whatsappPhone = phone.replace(/\D/g, '');
    }
    if (bankDetails !== undefined) existing.bankDetails = bankDetails;
    if (deliveryPolicy !== undefined) existing.deliveryPolicy = deliveryPolicy;
    if (welcomeMessage !== undefined) existing.welcomeMessage = welcomeMessage;
    if (dataset !== undefined) existing.dataset = dataset;
    if (req.body.brandColor !== undefined && /^#[0-9A-Fa-f]{6}$/.test(req.body.brandColor)) {
      existing.brandColor = req.body.brandColor;
    }
    if (req.body.logoUrl !== undefined) {
      existing.logoUrl = String(req.body.logoUrl || '').trim();
    }
    if (subscriptionPlan && ['starter', 'pro', 'enterprise'].includes(subscriptionPlan)) {
      existing.subscriptionPlan = subscriptionPlan;
      db.updateBusinessPlan(id, subscriptionPlan);
      const tierMeta = db.SUBSCRIPTION_PLANS[subscriptionPlan] || db.SUBSCRIPTION_PLANS.starter;
      const planKey = subscriptionPlan === 'enterprise' ? '1M_ENTERPRISE' : (subscriptionPlan === 'pro' ? '1M_PRO' : '1M_STARTER');
      (db.data.licenses || []).forEach(l => {
        if (l.businessId === id) {
          l.planTier = subscriptionPlan;
          if (!String(l.plan || '').toUpperCase().includes('TRIAL')) l.plan = planKey;
          l.planLabel = tierMeta.name;
          l.limits = tierMeta.limits;
        }
      });
    }
    const updated = db.saveBusiness(existing);
    if (dataset !== undefined) {
      syncBusinessDatasetToSessions(updated.id, updated.dataset);
    }
    res.json({
      ok: true,
      business: updated,
      active: db.getActiveBusiness(),
      businesses: db.getAllBusinesses()
    });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/business/create', requireAdminAuth, (req, res) => {
  try {
    const newBiz = db.createBusiness(req.body);
    if (req.body.setActive) {
      db.setActiveBusiness(newBiz.id);
    }
    res.json({
      ok: true,
      business: newBiz,
      active: db.getActiveBusiness(),
      businesses: db.getAllBusinesses()
    });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/business/delete', requireAdminAuth, (req, res) => {
  try {
    const { id } = req.body;
    const active = db.deleteBusiness(id);
    res.json({
      ok: true,
      active,
      businesses: db.getAllBusinesses()
    });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Real-time Business & ROI Analytics
app.get('/api/analytics', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({
    ok: true,
    analytics: db.getAnalytics(bId),
    roi: db.getRoiAnalytics(bId)
  });
});

// Tiered Subscription Plans (SaaS Pricing)
app.get('/api/subscription/plans', (req, res) => {
  const bId = resolveReqBusinessId(req);
  const biz = db.getBusiness(bId);
  const currentPlanId = biz?.subscriptionPlan || 'enterprise';
  res.json({
    ok: true,
    plans: db.SUBSCRIPTION_PLANS,
    activePlan: db.SUBSCRIPTION_PLANS[currentPlanId] || db.SUBSCRIPTION_PLANS.enterprise
  });
});

// Super Admin Only: Direct Plan Update
app.post('/api/subscription/select-plan', requireAdminAuth, (req, res) => {
  const { planId, businessId } = req.body || {};
  if (!db.SUBSCRIPTION_PLANS[planId]) {
    return res.status(400).json({ ok: false, error: 'Invalid subscription plan' });
  }
  const bId = businessId || resolveReqBusinessId(req);
  db.updateBusinessPlan(bId, planId);
  res.json({
    ok: true,
    message: `Plan updated successfully to ${db.SUBSCRIPTION_PLANS[planId].name} by Administrator!`,
    plan: db.SUBSCRIPTION_PLANS[planId]
  });
});

// Client Portal Plan Upgrade Request (Supports Bank Slip Upload + Gemini Vision Auto-Verification)
app.post('/api/subscription/request-upgrade', requireSessionAuth, async (req, res) => {
  try {
    const { planId, clientPhone, clientName, notes, durationDays = 30, slipDataUrl = '', slipMimeType = '' } = req.body || {};
    if (!db.SUBSCRIPTION_PLANS[planId]) {
      return res.status(400).json({ ok: false, error: 'Invalid subscription plan selected' });
    }
    const bId = resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const supportNum = process.env.SUPPORT_WHATSAPP_NUMBER || '076 210 7801';

    let parsedSlip = null;
    let visionVerification = null;
    if (slipDataUrl && typeof saasPowerHelpers?.parseSlipDataUrl === 'function') {
      parsedSlip = saasPowerHelpers.parseSlipDataUrl(slipDataUrl, slipMimeType);
      if (parsedSlip && parsedSlip.buffer.length > 2 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'Bank slip image must be under 2 MB.' });
      }
      visionVerification = await saasPowerHelpers.verifyUploadedSubscriptionSlip(parsedSlip, planId, biz.name);
    }

    const reqEntry = db.addSubscriptionRequest({
      businessId: biz.id,
      storeName: biz.name,
      planId,
      durationDays,
      clientPhone: clientPhone || biz.phone || biz.whatsappPhone || '',
      clientName: clientName || biz.ownerName || '',
      notes,
      source: 'portal',
      slipBase64: parsedSlip ? parsedSlip.base64 : null,
      slipMimeType: parsedSlip ? parsedSlip.mimeType : null,
      visionVerification
    });

    sendWebPushNotification(db, 'weddingarts', {
      title: `💰 Plan Upgrade Request: ${biz.name}`,
      body: `${db.SUBSCRIPTION_PLANS[planId].name}${visionVerification?.isBankSlip ? ` — Slip Rs.${visionVerification.amount}` : ''}`,
      tag: `sub-upgrade-${reqEntry.id}`,
      url: '/admin'
    }).catch(() => {});

    const adminAlertPhone = process.env.SUPPORT_WHATSAPP_NUMBER || db.getSettings()?.ownerAlertPhone || '';
    if (adminAlertPhone && waEngine) {
      const alertTxt =
        `💰 *New Portal Upgrade Request (${reqEntry.id})*\n` +
        `🏪 Store: *${biz.name}* (${biz.id})\n` +
        `💎 Plan: *${reqEntry.planName}* (${reqEntry.durationDays}d)\n` +
        `📞 Contact: ${reqEntry.clientPhone || 'N/A'}\n` +
        (visionVerification ? `🤖 AI Slip Check: ${visionVerification.isBankSlip ? `✅ ${visionVerification.bankName} Rs.${visionVerification.amount}` : '⚠️ Check slip manually'}\n` : '') +
        `_Admin Panel -> Plan Renewals තුළින් 1-Click Approve කරන්න._`;
      waEngine.sendTextMessage(adminAlertPhone, alertTxt).catch(() => {});
    }

    res.json({
      ok: true,
      message: parsedSlip
        ? `✅ ඔබගේ ${db.SUBSCRIPTION_PLANS[planId].name} Upgrade ඉල්ලීම සහ බැංකු රිසිට්පත ලැබිණි! Admin තහවුරු කළ සැණින් ස්වයංක්‍රීයව සක්‍රීය වේ.`
        : `ඔබගේ ${db.SUBSCRIPTION_PLANS[planId].name} Upgrade ඉල්ලීම ලැබිණි. කරුණාකර බැංකු රිසිට්පත Portal එකෙන් Upload කරන්න හෝ ${supportNum} වෙත WhatsApp කරන්න.`,
      request: { ...reqEntry, slipBase64: undefined },
      visionVerification
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Orders Pipeline & Slips
app.get('/api/orders', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  res.json({
    ok: true,
    orders: db.getOrders(bId)
  });
});

app.post(['/api/orders/status', '/api/orders/update-status'], requireSessionAuth, async (req, res) => {
  const { id, status, trackingNumber, notifyCustomer = true } = req.body || {};
  const existingOrder = (db.data.orders || []).find(o => o && o.id === id);
  if (!existingOrder) {
    return res.status(404).json({ ok: false, error: 'Order not found' });
  }
  if (!isOwnedByCaller(req, existingOrder)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: order belongs to another store' });
  }

  const order = db.updateOrderStatus(id, status, trackingNumber);
  const orderBizId = order.businessId || resolveReqBusinessId(req) || db.getActiveBusiness().id;

  // Multi-Tenant Lifecycle Customer WhatsApp Alerts (Confirmed + PDF Invoice / Dispatched + Tracking / Delivered + Review)
  if (order && notifyCustomer !== false && order.customerPhone && waEngine) {
    dispatchOrderStatusLifecycleAlert({
      order,
      status,
      trackingNumber,
      db,
      waEngine,
      generateInvoicePdf
    }).catch(() => {});
  }

  // Real-Time Tenant-Scoped Google Sheets Auto-Sync
  try {
    const tenantSettings = db.getTenantSettings(orderBizId) || db.getSettings();
    if (tenantSettings.googleSheets && tenantSettings.googleSheets.enabled && tenantSettings.googleSheets.webhookUrl) {
      fetch(tenantSettings.googleSheets.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'order_status_update', order }),
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }
  } catch (e) {}

  res.json({ ok: true, order });
});

app.post('/api/orders/create', requireSessionAuth, (req, res) => {
  const bId = (!isTenantReq(req) && req.body && req.body.businessId) ? req.body.businessId : resolveReqBusinessId(req);
  const { businessId: _ignored, ...safeBody } = req.body || {};
  const order = db.addOrder({
    ...safeBody,
    businessId: bId,
    source: 'Manual Dashboard'
  });
  const biz = db.getBusiness(bId) || db.getActiveBusiness();
  notifyOwnerOfNewOrder(order, biz);

  // Real-Time Tenant-Scoped Google Sheets Auto-Sync for New Orders
  try {
    const settings = db.getTenantSettings(bId) || db.getSettings();
    if (settings.googleSheets && settings.googleSheets.enabled && settings.googleSheets.webhookUrl) {
      fetch(settings.googleSheets.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'order_created', order, store: biz.name }),
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }
  } catch (e) {}

  res.json({ ok: true, order });
});

app.post('/api/orders/delete', requireSessionAuth, (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'Order id is required' });
  const existing = (db.data.orders || []).find(o => o.id === id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant order delete denied.' });
  }
  db.deleteOrder(id);
  res.json({ ok: true });
});

// ─── 🧠 Next-Gen Advance AI Suite Endpoints ──────────────────────────────────
app.post('/api/ai/copilot', requireSessionAuth, async (req, res) => {
  try {
    const { chatId, draftText, mode } = req.body || {};
    const bId = resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const chat = chatId ? db.getChat(chatId, isTenantReq(req) ? bId : null) : null;
    if (chatId && isTenantReq(req) && !chat) {
      if (checkForeignChatForbidden(req, res, chatId, bId)) return;
      return res.status(404).json({ ok: false, error: 'Chat not found' });
    }
    if (chat && !isOwnedByCaller(req, chat)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
    }
    const result = await aiAdv.generateCopilotSuggestions({
      chat,
      business: biz,
      settings,
      draftText: draftText || '',
      mode: mode || 'suggest'
    });
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/ai/photo-to-product', requireSessionAuth, async (req, res) => {
  try {
    const { dataUrl, base64Data, mimeType } = req.body || {};
    const imgData = dataUrl || base64Data;
    if (!imgData) return res.status(400).json({ ok: false, error: 'dataUrl or base64Data required' });
    const bId = resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const product = await aiAdv.generateProductFromImage(
      imgData,
      mimeType || 'image/jpeg',
      biz.name,
      collectTenantGeminiKeys(settings, biz)
    );
    res.json({ ok: true, product });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/ai/ask-data', requireSessionAuth, async (req, res) => {
  try {
    const { question } = req.body || {};
    if (!question || !String(question).trim()) {
      return res.status(400).json({ ok: false, error: 'question required' });
    }
    const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const result = await aiAdv.answerBusinessDataQuery(
      question,
      {
        orders: db.getOrders(bId),
        products: db.getProducts(bId),
        chats: db.getChats(bId),
        leads: db.getLeads ? db.getLeads(bId) : []
      },
      collectTenantGeminiKeys(settings, biz)
    );
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/ai/insights', requireSessionAuth, (req, res) => {
  try {
    const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
    const orders = db.getOrders(bId);
    const products = db.getProducts(bId);
    const chats = db.getChats(bId);
    res.json({
      ok: true,
      forecast: aiAdv.computeDemandForecast(orders, products, chats),
      clv: aiAdv.computeCustomerClvScores(orders, chats),
      pricing: aiAdv.computePriceElasticityAdvice(orders, products, chats)
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/ai/extract-order', requireSessionAuth, async (req, res) => {
  try {
    const { text, chatId } = req.body || {};
    const bId = resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    let targetText = String(text || '').trim();
    if (!targetText && chatId) {
      const chat = db.getChat(chatId, isTenantReq(req) ? bId : null);
      if (isTenantReq(req) && !chat) {
        if (checkForeignChatForbidden(req, res, chatId, bId)) return;
        return res.status(404).json({ ok: false, error: 'Chat not found' });
      }
      if (chat && !isOwnedByCaller(req, chat)) {
        return res.status(403).json({ ok: false, error: 'Forbidden' });
      }
      if (chat) {
        const lastCust = [...(chat.messages || [])].reverse().find(m => m.sender === 'customer');
        targetText = lastCust ? lastCust.text : '';
      }
    }
    const extracted = await aiAdv.extractStructuredOrderFromText(
      targetText,
      db.getProducts(bId),
      collectTenantGeminiKeys(settings, biz)
    );
    res.json({ ok: true, extracted });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── 🛒 Multi-Item Cart Order Endpoint ───────────────────────────────────────
app.post('/api/orders/cart', requireSessionAuth, (req, res) => {
  try {
    const bId = (!isTenantReq(req) && req.body && req.body.businessId) ? req.body.businessId : resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ ok: false, error: 'Cart items array is required' });
    }
    if (rawItems.length > 50) {
      return res.status(400).json({ ok: false, error: 'Too many cart items (max 50 per order)' });
    }
    const storeProds = db.getProducts(bId) || [];
    let totalAmount = 0;
    const normalizedItems = rawItems.map(it => {
      const prod = (it.productId && storeProds.find(p => p.id === it.productId)) ||
        (it.name && storeProds.find(p => p.name.toLowerCase() === String(it.name).toLowerCase())) || null;
      const qty = Math.max(1, parseInt(it.qty, 10) || 1);
      const unitPrice = it.price !== undefined ? (parseFloat(it.price) || 0) : (prod ? (parseFloat(prod.price) || 0) : 0);
      totalAmount += unitPrice * qty;
      return {
        productId: prod ? prod.id : (it.productId || null),
        name: prod ? prod.name : String(it.name || 'Item').trim(),
        qty,
        unitPrice
      };
    });
    const itemSummary = normalizedItems.map(i => `${i.qty}x ${i.name}`).join(', ');
    const finalAmount = req.body.amount !== undefined ? req.body.amount : totalAmount;
    const order = db.addOrder({
      businessId: biz.id,
      customerName: req.body.customerName || 'Customer',
      customerPhone: req.body.customerPhone || '',
      address: req.body.address || 'To be confirmed',
      item: itemSummary,
      items: normalizedItems,
      amount: finalAmount,
      source: req.body.source || 'Multi-Item Cart'
    });
    notifyOwnerOfNewOrder(order, biz);
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const gwCfg = (settings && settings.paymentGateway) || {};
    const baseUrl = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
      ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
      : CALL_SERVER_URL;
    const trackUrl = commerce.buildCustomerTrackingUrl(order.id, baseUrl, gwCfg.merchantSecret);
    res.json({ ok: true, order, trackUrl });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── 🔍 Customer Public Order Tracking Portal & Signed Link ──────────────────
app.get('/api/orders/:orderId/track-link', requireSessionAuth, (req, res) => {
  const { orderId } = req.params;
  const order = (db.data.orders || []).find(o => o.id === orderId);
  if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
  if (!isOwnedByCaller(req, order)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant tracking access denied.' });
  }
  const biz = db.getBusiness(order.businessId) || db.getActiveBusiness();
  const settings = db.getTenantSettings(biz.id) || db.getSettings();
  const gwCfg = (settings && settings.paymentGateway) || {};
  const baseUrl = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
    ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
    : CALL_SERVER_URL;
  const trackUrl = commerce.buildCustomerTrackingUrl(order.id, baseUrl, gwCfg.merchantSecret);
  res.json({ ok: true, orderId: order.id, trackUrl });
});

app.get('/track/:orderId', (req, res) => {
  const { orderId } = req.params;
  const sig = req.query.sig;
  const order = (db.data.orders || []).find(o => o.id === orderId);
  if (!order) return res.status(404).send('<h2>Order not found</h2>');
  const biz = db.getBusiness(order.businessId) || db.getActiveBusiness();
  const settings = db.getTenantSettings(biz.id) || db.getSettings();
  const gwCfg = (settings && settings.paymentGateway) || {};
  if (!commerce.verifyOrderSignToken(orderId, sig, gwCfg.merchantSecret)) {
    return res.status(403).send('<h2>Invalid or expired tracking link</h2>');
  }

  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const brandColor = /^#[0-9A-Fa-f]{6}$/.test(biz.brandColor || '') ? biz.brandColor : '#2563EB';
  const statusStr = String(order.status || 'Pending Payment');
  const stepIdx = /delivered/i.test(statusStr) ? 3
    : (/dispatched/i.test(statusStr) ? 2
      : (/(paid|confirmed|production|verified)/i.test(statusStr) ? 1 : 0));
  const steps = ['Order Placed', 'Confirmed / Paid', 'Courier Dispatched', 'Delivered'];
  const baseUrl = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
    ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
    : CALL_SERVER_URL;
  const isPaid = /paid|delivered|cancelled/i.test(statusStr);
  const payUrl = !isPaid && (gwCfg.enabled || gwCfg.kokoEnabled || gwCfg.mintpayEnabled)
    ? commerce.buildCustomerPaymentUrl(order.id, baseUrl, gwCfg.merchantSecret, gwCfg.customPayUrl)
    : '';
  const waNum = String(biz.whatsappPhone || biz.phone || '').replace(/\D/g, '');
  const cleanWa = waNum.startsWith('0') ? '94' + waNum.slice(1) : waNum;

  res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Track #${esc(order.id)} — ${esc(biz.name)}</title></head>
  <body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#07080c;color:#f8fafc;padding:24px;">
    <div style="max-width:560px;margin:20px auto;background:#10121b;border:1px solid rgba(255,255,255,0.1);border-radius:18px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
      <div style="background:${esc(brandColor)};padding:20px 24px;display:flex;align-items:center;gap:12px;">
        ${biz.logoUrl ? `<img src="${esc(biz.logoUrl)}" style="width:42px;height:42px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,0.2);">` : ''}
        <div>
          <div style="font-size:1.15rem;font-weight:800;">${esc(biz.name)}</div>
          <div style="font-size:0.82rem;opacity:0.9;">Live Order Tracking • #${esc(order.id)}</div>
        </div>
      </div>
      <div style="padding:24px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:8px;">
          <span style="font-size:0.85rem;color:#94a3b8;">Current Status</span>
          <span style="background:rgba(16,185,129,0.16);color:#34d399;border:1px solid rgba(16,185,129,0.35);padding:5px 12px;border-radius:999px;font-weight:700;font-size:0.82rem;">${esc(statusStr)}</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:24px;">
          ${steps.map((label, i) => `
            <div style="text-align:center;">
              <div style="height:6px;border-radius:4px;background:${i <= stepIdx ? esc(brandColor) : 'rgba(255,255,255,0.1)'};margin-bottom:6px;"></div>
              <div style="font-size:0.72rem;font-weight:${i <= stepIdx ? '700' : '500'};color:${i <= stepIdx ? '#f8fafc' : '#64748b'};">${esc(label)}</div>
            </div>
          `).join('')}
        </div>
        <div style="background:#07080c;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:16px;font-size:0.88rem;line-height:1.7;">
          <div><strong>Item(s):</strong> ${esc(order.item)}</div>
          <div><strong>Total:</strong> Rs. ${commerce.parseLkrAmount(order.amount).toLocaleString()}</div>
          <div><strong>Customer:</strong> ${esc(order.customerName)}</div>
          <div><strong>Courier Tracking #:</strong> <code style="color:#38bdf8;">${esc(order.trackingNumber || 'Pending Dispatch')}</code></div>
        </div>
        <div style="display:flex;gap:10px;margin-top:20px;flex-wrap:wrap;">
          ${payUrl ? `<a href="${esc(payUrl)}" style="flex:1;text-align:center;background:${esc(brandColor)};color:#fff;padding:12px 16px;border-radius:10px;text-decoration:none;font-weight:700;font-size:0.88rem;">💳 Pay Online Now</a>` : ''}
          ${cleanWa ? `<a href="https://wa.me/${esc(cleanWa)}?text=${encodeURIComponent('Hi, checking order #' + order.id)}" target="_blank" style="flex:1;text-align:center;background:#25D366;color:#fff;padding:12px 16px;border-radius:10px;text-decoration:none;font-weight:700;font-size:0.88rem;">💬 Contact Store</a>` : ''}
        </div>
      </div>
    </div>
  </body></html>`);
});

// ─── 💳 Sri Lankan Payment Gateways (PayHere / Koko / Custom Payment Link) ───
app.post('/api/orders/payment-link', requireSessionAuth, async (req, res) => {
  try {
    const { orderId, sendToWhatsApp } = req.body || {};
    if (!orderId) return res.status(400).json({ ok: false, error: 'orderId required' });
    const bId = resolveReqBusinessId(req);
    const order = (db.data.orders || []).find(o => o.id === orderId);
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
    if (!isOwnedByCaller(req, order)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant order access denied.' });
    }
    const biz = db.getBusiness(order.businessId || bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const gwCfg = (settings && settings.paymentGateway) || {};
    const baseUrl = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
      ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
      : CALL_SERVER_URL;
    const payUrl = commerce.buildCustomerPaymentUrl(order.id, baseUrl, gwCfg.merchantSecret, gwCfg.customPayUrl);

    if (sendToWhatsApp && order.customerPhone && waEngine) {
      const msg = `💳 *Online Payment Link — ${biz.name}*\n\n📦 *Order:* #${order.id} (${order.item})\n💰 *Amount:* Rs. ${commerce.parseLkrAmount(order.amount).toLocaleString()}\n\n👉 *පහත Link එක ඔබා Card / Visa / MasterCard / Koko මගින් ක්ෂණිකව ගෙවන්න:*\n${payUrl}\n\n_ගෙවීම තහවුරු වූ වහාම Digital Invoice එක WhatsApp වෙත ලැබෙනු ඇත._ 🙏✨`;
      await waEngine.sendTextMessage(order.customerPhone, msg, `wa_${biz.id}`);
      db.addChatMessage(order.customerPhone, 'agent', msg, order.customerName || 'Customer', order.customerPhone, biz.id);
    }

    res.json({ ok: true, paymentUrl: payUrl, orderId: order.id });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/payments/checkout/:orderId', (req, res) => {
  const { orderId } = req.params;
  const sig = req.query.sig;
  const order = (db.data.orders || []).find(o => o.id === orderId);
  if (!order) return res.status(404).send('<h2>Order not found</h2>');
  const biz = db.getBusiness(order.businessId) || db.getActiveBusiness();
  const settings = db.getTenantSettings(biz.id) || db.getSettings();
  const gwCfg = (settings && settings.paymentGateway) || {};

  if (!commerce.verifyOrderSignToken(orderId, sig, gwCfg.merchantSecret)) {
    return res.status(403).send('<h2>Invalid or expired payment link</h2>');
  }

  const baseUrl = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
    ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
    : CALL_SERVER_URL;
  const checkout = commerce.buildPayHereCheckoutParams(order, biz, gwCfg, baseUrl);
  const bnpl = commerce.buildBnplInstallmentBreakdown(order.amount);
  const hasBnpl = !!(gwCfg.kokoEnabled || gwCfg.mintpayEnabled);
  const koko = gwCfg.kokoEnabled ? commerce.buildKokoCheckoutParams(order, biz, gwCfg, baseUrl) : null;
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

  if (gwCfg.enabled && checkout.fields.merchant_id && checkout.fields.hash && !hasBnpl) {
    const inputs = Object.entries(checkout.fields)
      .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
      .join('\n');
    return res.send(`<!DOCTYPE html><html><body style="font-family:sans-serif;text-align:center;padding:48px;background:#0b0d14;color:#f8fafc;">
      <h2>Redirecting to Secure PayHere Checkout...</h2>
      <p>${esc(biz.name)} • Order #${esc(order.id)} • Rs. ${esc(checkout.fields.amount)}</p>
      <form id="ph" method="post" action="${esc(checkout.actionUrl)}">${inputs}</form>
      <script>document.getElementById('ph').submit();</script>
    </body></html>`);
  }

  const phInputs = (gwCfg.enabled && checkout.fields.merchant_id && checkout.fields.hash)
    ? Object.entries(checkout.fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('\n')
    : '';
  const kokoInputs = (koko && koko.fields._mId)
    ? Object.entries(koko.fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('\n')
    : '';

  return res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:sans-serif;max-width:500px;margin:20px auto;padding:20px;background:#0f172a;color:#f8fafc;border-radius:16px;border:1px solid #334155;box-sizing:border-box;">
    <h2 style="margin-top:0;color:#38bdf8;">${esc(biz.name)} — Checkout</h2>
    <p><strong>Order:</strong> #${esc(order.id)}</p>
    <p><strong>Item:</strong> ${esc(order.item)}</p>
    <p><strong>Total:</strong> Rs. ${bnpl.total.toLocaleString()}</p>
    ${phInputs ? `<form method="post" action="${esc(checkout.actionUrl)}" style="margin:14px 0;">${phInputs}<button type="submit" style="width:100%;padding:12px;border:none;border-radius:10px;background:#2563EB;color:#fff;font-weight:700;cursor:pointer;">💳 Pay Full Amount with PayHere (Visa / Master)</button></form>` : ''}
    ${hasBnpl ? `<div style="background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);border-radius:12px;padding:14px;margin:14px 0;">
      <div style="font-weight:700;color:#d8b4fe;margin-bottom:6px;">🛍️ Pay in 3 Interest-Free Installments (Koko / Mintpay)</div>
      <div style="font-size:0.88rem;color:#e2e8f0;">3 x <strong>Rs. ${bnpl.installment.toLocaleString()}</strong> (0% Interest)</div>
      ${kokoInputs ? `<form method="post" action="${esc(koko.actionUrl)}" style="margin-top:10px;">${kokoInputs}<button type="submit" style="width:100%;padding:10px;border:none;border-radius:8px;background:#9333ea;color:#fff;font-weight:700;cursor:pointer;">⚡ Pay 3x Rs. ${bnpl.installment.toLocaleString()} with Koko</button></form>` : ''}
      ${gwCfg.mintpayEnabled ? `<div style="margin-top:8px;font-size:0.8rem;color:#cbd5e1;">Mintpay Merchant ID: <strong>${esc(gwCfg.mintpayMerchantId || 'Configured')}</strong></div>` : ''}
    </div>` : ''}
    <hr style="border-color:#334155;">
    <p style="font-size:0.9rem;color:#cbd5e1;"><strong>Bank Transfer Details:</strong><br>${esc(biz.bankDetails || 'Contact Store Owner via WhatsApp')}</p>
    <p style="font-size:0.8rem;color:#94a3b8;">ගෙවීම සිදුකළ පසු Slip පත WhatsApp වෙත එවන්න.</p>
  </body></html>`);
});

// Webhook replay protection: memory + persistent DB nonce store (survives restarts)
const webhookNonceCache = new Map();
const NONCE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PERSISTED_NONCE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function prunePersistedNonces(now = Date.now()) {
  if (!db.data.processedWebhookNonces || typeof db.data.processedWebhookNonces !== 'object') return;
  const store = db.data.processedWebhookNonces;
  const entries = Object.entries(store);
  let dirty = false;
  for (const [k, ts] of entries) {
    if (!ts || now - ts > PERSISTED_NONCE_TTL_MS) {
      delete store[k];
      dirty = true;
    }
  }
  const remaining = Object.entries(store);
  if (remaining.length > 2000) {
    remaining.sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < remaining.length - 2000; i++) {
      delete store[remaining[i][0]];
    }
    dirty = true;
  }
  if (dirty) db.save();
}

// Cleanup old nonces periodically
setInterval(() => {
  const now = Date.now();
  for (const [nonce, timestamp] of webhookNonceCache.entries()) {
    if (now - timestamp > NONCE_TTL_MS) {
      webhookNonceCache.delete(nonce);
    }
  }
  prunePersistedNonces(now);
}, 60 * 1000).unref();

function checkAndStoreNonce(nonce) {
  if (!nonce) return false;
  const cleanNonce = String(nonce);
  const now = Date.now();
  if (webhookNonceCache.has(cleanNonce)) {
    return false; // Replay detected in memory
  }
  if (!db.data.processedWebhookNonces || typeof db.data.processedWebhookNonces !== 'object') {
    db.data.processedWebhookNonces = {};
  }
  const persistedTs = db.data.processedWebhookNonces[cleanNonce];
  if (persistedTs && (now - persistedTs) < PERSISTED_NONCE_TTL_MS) {
    webhookNonceCache.set(cleanNonce, persistedTs);
    return false; // Replay detected across restart
  }
  if (webhookNonceCache.size >= 5000) {
    const oldest = webhookNonceCache.keys().next().value;
    if (oldest !== undefined) webhookNonceCache.delete(oldest);
  }
  webhookNonceCache.set(cleanNonce, now);
  db.data.processedWebhookNonces[cleanNonce] = now;
  prunePersistedNonces(now);
  db.save();
  return true;
}

app.post('/api/webhook/koko', async (req, res) => {
  try {
    const body = req.body || {};
    const orderId = body.orderId || body._orderId || body.order_id;
    const status = String(body.status || '').toUpperCase();
    const nonce = body.nonce || body.transactionId || body.paymentId || body.id;

    if (!orderId) return res.sendStatus(400);

    const order = (db.data.orders || []).find(o => o.id === orderId);
    if (!order) return res.sendStatus(404);
    const biz = db.getBusiness(order.businessId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const gwCfg = (settings && settings.paymentGateway) || {};

    if (gwCfg.kokoApiKey) {
      const providedSig = String(body.signature || req.headers['x-koko-signature'] || '');
      const expected = commerce.buildKokoCheckoutParams(order, biz, gwCfg, CALL_SERVER_URL).fields.signature;
      const a = Buffer.from(providedSig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ ok: false, error: 'Invalid Koko signature' });
      }
    } else if (!isAdminReq(req) && !isTenantReq(req)) {
      return res.status(401).json({ ok: false, error: 'Configure Koko API Key or authenticate.' });
    }

    // Replay protection AFTER signature verification (prevents unsigned requests from poisoning replay set)
    const kokoReplayKey = nonce ? `koko:${nonce}` : `koko:${orderId}:${status}:${String(body.signature || '').slice(0, 16)}`;
    if (!checkAndStoreNonce(kokoReplayKey)) {
      console.warn(`[webhook-koko] Replay attack detected - duplicate key: ${kokoReplayKey}`);
      return res.status(409).json({ ok: false, error: 'Duplicate webhook notification (replay detected)' });
    }

    // Validate amount matches expected order total
    const orderAmount = parseFloat(String(order.amount || '0').replace(/[^0-9.]/g, '')) || 0;
    const webhookAmount = parseFloat(String(body.amount || body.paymentAmount || '0').replace(/[^0-9.]/g, '')) || 0;
    if (webhookAmount > 0 && Math.abs(webhookAmount - orderAmount) > 0.01) {
      console.warn(`[webhook-koko] Amount mismatch: order=${orderAmount}, webhook=${webhookAmount}`);
      return res.status(400).json({ ok: false, error: 'Amount mismatch' });
    }

    if (status === 'SUCCESS' || status === 'PAID' || status === '2') {
      order.status = 'Paid';
      order.paymentMethod = 'Koko BNPL (3x)';
      db.save();
      if (order.customerPhone && waEngine) {
        const msg = `✅ *Koko 3x Installment Confirmed!*\n\n🏪 *${biz.name}*\n📦 *Order:* #${order.id}\n💰 *Total:* Rs. ${commerce.parseLkrAmount(order.amount).toLocaleString()}\n\n_ස්තූතියි! ඔබගේ ඇණවුම සූදානම් කර Dispatch කෙරේ._ 🙏`;
        waEngine.sendTextMessage(order.customerPhone, msg, `wa_${biz.id}`, { businessId: biz.id }).catch(() => {});
      }
    }
    res.json({ ok: true, order });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get(['/api/payments/payhere/return', '/api/payments/payhere/cancel'], (req, res) => {
  const isCancel = req.path.includes('cancel');
  const oid = String(req.query.order_id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  res.send(`<!DOCTYPE html><html><body style="font-family:sans-serif;text-align:center;padding:56px;background:#0b0d14;color:#f8fafc;">
    <h1 style="color:${isCancel ? '#f59e0b' : '#10b981'};">${isCancel ? 'Payment Cancelled' : '✅ Payment Submitted!'}</h1>
    <p>Order #${oid} — You can return to WhatsApp now.</p>
  </body></html>`);
});

app.post('/api/webhook/payhere', async (req, res) => {
  try {
    const body = req.body || {};
    const { order_id, status_code, payment_id } = body;
    if (!order_id) return res.sendStatus(400);

    const order = (db.data.orders || []).find(o => o.id === order_id);
    if (!order) return res.sendStatus(404);
    const biz = db.getBusiness(order.businessId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const gwCfg = (settings && settings.paymentGateway) || {};

    if (!commerce.verifyPayHereNotifySignature(body, gwCfg.merchantSecret)) {
      return res.status(403).json({ ok: false, error: 'Invalid PayHere MD5 signature' });
    }

    // Replay protection AFTER signature verification
    const payhereReplayKey = `payhere:${payment_id || `${order_id}:${status_code}:${String(body.md5sig || '').slice(0, 16)}`}`;
    if (!checkAndStoreNonce(payhereReplayKey)) {
      console.warn(`[webhook-payhere] Replay attack detected - duplicate payment: ${payhereReplayKey}`);
      return res.status(409).json({ ok: false, error: 'Duplicate webhook notification (replay detected)' });
    }

    // Validate amount matches expected order total
    const orderAmount = parseFloat(String(order.amount || '0').replace(/[^0-9.]/g, '')) || 0;
    const webhookAmount = parseFloat(String(body.payhere_amount || '0').replace(/[^0-9.]/g, '')) || 0;
    if (webhookAmount > 0 && Math.abs(webhookAmount - orderAmount) > 0.01) {
      console.warn(`[webhook-payhere] Amount mismatch: order=${orderAmount}, webhook=${webhookAmount}`);
      return res.status(400).json({ ok: false, error: 'Amount mismatch' });
    }

    // Validate merchant_id matches
    if (gwCfg.merchantId && body.merchant_id !== gwCfg.merchantId) {
      console.warn(`[webhook-payhere] Merchant ID mismatch: expected=${gwCfg.merchantId}, got=${body.merchant_id}`);
      return res.status(400).json({ ok: false, error: 'Merchant ID mismatch' });
    }

    if (String(status_code) === '2') {
      order.status = 'Paid';
      order.paymentMethod = 'PayHere Online';
      db.save();
      if (order.customerPhone && waEngine) {
        const msg = `✅ *Payment Confirmed (PayHere Online)!*\n\n🏪 *${biz.name}*\n📦 *Order:* #${order.id}\n💰 *Paid:* Rs. ${commerce.parseLkrAmount(order.amount).toLocaleString()}\n\n_ස්තූතියි! ඔබගේ ඇණවුම සූදානම් කර Dispatch කෙරේ._ 🙏`;
        waEngine.sendTextMessage(order.customerPhone, msg, `wa_${biz.id}`, { businessId: biz.id }).catch(() => {});
        try {
          const pdfBuf = await generateInvoicePdf(order, biz);
          await waEngine.sendDocumentMessage(order.customerPhone, pdfBuf, `Invoice-${order.id}.pdf`, `Official Receipt #${order.id}`, `wa_${biz.id}`, { businessId: biz.id });
        } catch (_) {}
      }
      db.logAuditEvent({ type: 'PAYMENT_CONFIRMED', businessId: biz.id, status: 'SUCCESS', details: { orderId: order.id, provider: 'payhere' } });
    }
    res.sendStatus(200);
  } catch (e) {
    console.error('[payhere-webhook] Error:', e.message);
    res.sendStatus(500);
  }
});

// ─── 🚚 Live Courier REST Dispatch & Tracking Status Webhooks ────────────────
app.post('/api/orders/courier-dispatch', requireSessionAuth, async (req, res) => {
  try {
    const { orderId, provider } = req.body || {};
    if (!orderId) return res.status(400).json({ ok: false, error: 'orderId required' });
    const bId = resolveReqBusinessId(req);
    const order = (db.data.orders || []).find(o => o.id === orderId);
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
    if (!isOwnedByCaller(req, order)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant order dispatch denied.' });
    }
    const biz = db.getBusiness(order.businessId || bId) || db.getActiveBusiness();
    const settings = db.getTenantSettings(biz.id) || db.getSettings();
    const courierCfg = {
      ...(settings.courierApi || {}),
      ...(provider ? { provider } : {})
    };
    const result = await commerce.dispatchOrderToCourier(order, biz, courierCfg);
    if (!result.ok) {
      return res.status(400).json(result);
    }

    const updated = db.updateOrderStatus(order.id, 'Dispatched', result.trackingNumber);
    if (order.customerPhone && waEngine) {
      const msg = `🚚 *ඇණවුම Courier (${result.providerName}) වෙත භාර දෙන ලදී!*\n\n📦 *Order:* #${order.id}\n🔢 *Waybill / Tracking:* *${result.trackingNumber}*\n📍 *Address:* ${order.address || 'Sri Lanka'}\n\n_ඉක්මනින් ඔබ අතට ලැබෙනු ඇත!_ 🙏`;
      waEngine.sendTextMessage(order.customerPhone, msg, `wa_${biz.id}`, { businessId: biz.id }).catch(() => {});
    }
    res.json({ ok: true, order: updated, trackingNumber: result.trackingNumber, provider: result.providerName });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/webhook/courier', async (req, res) => {
  try {
    const { orderId, status, trackingNumber, secret } = req.body || {};
    if (!orderId) return res.status(400).json({ ok: false, error: 'orderId required' });
    const order = (db.data.orders || []).find(o => o.id === orderId || (trackingNumber && o.trackingNumber === trackingNumber));
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });

    const settings = db.getTenantSettings(order.businessId) || db.getSettings();
    const expectedSecret = (settings.courierApi && settings.courierApi.webhookSecret) || process.env.COURIER_WEBHOOK_SECRET || '';
    if (expectedSecret) {
      const a = Buffer.from(String(secret || req.headers['x-courier-secret'] || ''));
      const b = Buffer.from(String(expectedSecret));
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ ok: false, error: 'Invalid courier webhook secret' });
      }
    } else if (!isAdminReq(req) && !isTenantReq(req)) {
      return res.status(401).json({ ok: false, error: 'Configure Courier Webhook Secret or authenticate.' });
    } else if (!isOwnedByCaller(req, order)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant order access denied.' });
    }

    const updated = db.updateOrderStatus(order.id, status || 'Dispatched', trackingNumber || order.trackingNumber);
    if (updated && updated.customerPhone && waEngine) {
      const msg = `📦 *Courier Tracking Update — Order #${updated.id}*\n\n🔄 *Status:* ${updated.status}\n${updated.trackingNumber ? `🔢 *Tracking:* ${updated.trackingNumber}\n` : ''}_ස්තූතියි!_`;
      waEngine.sendTextMessage(updated.customerPhone, msg, `wa_${updated.businessId}`, { businessId: updated.businessId }).catch(() => {});
    }
    res.json({ ok: true, order: updated });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── 🧾 Invoice Dispatch via WhatsApp ─────────────────────────────────────────
app.get('/api/orders/invoice/:orderId', requireSessionAuth, (req, res) => {
  const { orderId } = req.params;
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const order = db.getOrders(bId).find(o => o.id === orderId);
  if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
  if (!isOwnedByCaller(req, order)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant invoice access denied.' });
  }
  const biz = db.getBusiness(bId) || db.getActiveBusiness();

  const parsedAmount = parseFloat(String(order.amount).replace(/[^0-9.]/g, '')) || 0;
  const deliveryFee = order.deliveryFee !== undefined ? parseFloat(order.deliveryFee) : (parsedAmount >= 7800 ? 0 : 450);
  const subtotal = Math.max(0, parsedAmount - deliveryFee);

  res.json({
    ok: true,
    invoice: {
      invoiceNumber: `INV-${String(order.id).replace(/\D/g, '').slice(-4) || '1001'}`,
      orderId: order.id,
      date: order.createdAt,
      store: { name: biz.name, phone: biz.phone, bankDetails: biz.bankDetails },
      customer: { name: order.customerName, phone: order.customerPhone, address: order.address },
      items: [{ description: order.item, qty: 1, unitPrice: subtotal, total: subtotal }],
      subtotal,
      deliveryFee,
      grandTotal: parsedAmount,
      status: order.status,
      trackingNumber: order.trackingNumber || null
    }
  });
});

app.post('/api/orders/send-invoice', requireSessionAuth, async (req, res) => {
  try {
    const { orderId, customNote } = req.body;
    if (!orderId) return res.status(400).json({ ok: false, error: 'orderId is required' });
    const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
    const biz = db.getBusiness(bId) || db.getActiveBusiness();

    const plan = db.SUBSCRIPTION_PLANS[biz.subscriptionPlan] || db.SUBSCRIPTION_PLANS.enterprise;
    if (plan.limits && plan.limits.digitalInvoices === false) {
      return res.status(403).json({ ok: false, error: 'Digital Invoices feature is only available on Pro & Enterprise plans. Please upgrade.' });
    }

    const orders = db.getOrders(bId);
    const ord = orders.find(o => o.id === orderId);
    if (!ord) return res.status(404).json({ ok: false, error: 'Order not found' });

    const customerPhone = ord.customerPhone;
    if (!customerPhone) return res.status(400).json({ ok: false, error: 'Customer phone missing on order' });

    const invoiceText = `🧾 *OFFICIAL INVOICE / RECEIPT*\n` +
      `🏪 *${biz.name}*\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📄 *Invoice No:* #${ord.id}\n` +
      `📅 *Date:* ${new Date(ord.createdAt || Date.now()).toLocaleDateString()}\n` +
      `👤 *Customer:* ${ord.customerName}\n` +
      `📍 *Address:* ${ord.address || 'Standard Delivery'}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📦 *Item:* ${ord.item}\n` +
      `💰 *Total Amount:* Rs. ${parseFloat(String(ord.amount).replace(/[^0-9.]/g, '') || 0).toLocaleString()}\n` +
      `💳 *Status:* ${ord.status.toUpperCase()}\n` +
      (ord.trackingNumber ? `🚚 *Tracking No:* ${ord.trackingNumber}\n` : '') +
      `━━━━━━━━━━━━━━━━━━\n` +
      (biz.bankDetails ? `🏦 *Bank Info:*\n${biz.bankDetails}\n━━━━━━━━━━━━━━━━━━\n` : '') +
      (customNote ? `${customNote}\n\n` : '') +
      `_Thank you for your business!_ 🙏✨`;

    const isTenant = isTenantReq(req);
    const tenantAccounts = waEngine.getAccounts(bId);
    let targetAccId = (tenantAccounts.find(a => a.connected) || tenantAccounts[0])?.id || (isTenant && bId ? ('wa_' + bId) : null);

    const result = await waEngine.sendTextMessage(customerPhone, invoiceText, targetAccId, { businessId: bId });
    if (result.ok) {
      db.addChatMessage(customerPhone, 'agent', `🧾 [Sent Official Invoice #${ord.id}]`, 'Agent', customerPhone, bId);
      // Attempt to send genuine PDF invoice attachment
      try {
        const pdfBuf = await generateInvoicePdf(ord, biz);
        await waEngine.sendDocumentMessage(customerPhone, pdfBuf, `Invoice-${ord.id}.pdf`, `Official Invoice #${ord.id}`, targetAccId, { businessId: bId });
      } catch (pdfErr) {
        console.warn('[invoice-pdf] Failed to dispatch PDF document to WhatsApp:', pdfErr.message);
      }
    }
    res.json({ ...result, customerPhone, orderId: ord.id });
  } catch(e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── 📄 Download High-Resolution Vector PDF Invoice ─────────────────────────
app.get('/api/orders/:orderId/invoice.pdf', requireSessionAuth, async (req, res) => {
  try {
    const { orderId } = req.params;
    const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
    const order = db.getOrders(bId).find(o => o.id === orderId);
    if (!order) return res.status(404).json({ ok: false, error: 'Order not found' });
    if (!isOwnedByCaller(req, order)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant PDF invoice denied.' });
    }
    const biz = db.getBusiness(bId) || db.getActiveBusiness();

    const pdfBuffer = await generateInvoicePdf(order, biz);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Invoice-${order.id}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.end(pdfBuffer);
  } catch (err) {
    console.error('[invoice-pdf] Generation error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── 📥 Export Orders & Contacts to CSV (Excel / Courier format) ─────────────
app.get('/api/export/orders.csv', requireSessionAuth, (req, res) => {
  const isTenant = isTenantReq(req);
  const bId = isTenant ? resolveReqBusinessId(req) : (resolveReqBusinessId(req) || db.getActiveBusiness().id);
  const orders = db.getOrders(bId);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();

  const headers = ['Order ID', 'Date', 'Customer Name', 'Phone', 'Item', 'Amount (LKR)', 'Status', 'Address', 'Tracking Number', 'Source'];
  const rows = orders.map(o => [
    `"${(o.id || '').replace(/"/g, '""')}"`,
    `"${new Date(o.createdAt || Date.now()).toISOString().split('T')[0]}"`,
    `"${(o.customerName || '').replace(/"/g, '""')}"`,
    `"${(o.customerPhone || '').replace(/"/g, '""')}"`,
    `"${(o.item || '').replace(/"/g, '""')}"`,
    `"${(o.amount || '0').replace(/"/g, '""')}"`,
    `"${(o.status || '').replace(/"/g, '""')}"`,
    `"${(o.address || '').replace(/"/g, '""')}"`,
    `"${(o.trackingNumber || '').replace(/"/g, '""')}"`,
    `"${(o.source || '').replace(/"/g, '""')}"`
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
  const filename = `${(biz.name || 'Store').replace(/[^a-zA-Z0-9]/g, '_')}_Orders_${new Date().toISOString().split('T')[0]}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvContent);
});

// ─── 🚚 Automated Courier Waybill Bulk Export (Koombiyo, Domex, Prompt X, Fardar) ──

// ─── 📱 vCard (.vcf) Phonebook Export (Feature 20) ──────────────────────────
app.get('/api/export/contacts.vcf', requireSessionAuth, (req, res) => {
  const isTenant = isTenantReq(req);
  const bId = isTenant ? resolveReqBusinessId(req) : (resolveReqBusinessId(req) || db.getActiveBusiness().id);
  const chats = db.getChats(bId);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();

  let vcfLines = [];
  chats.forEach(c => {
    let rawPhone = c.customerPhone || c.id || '';
    let digits = rawPhone.replace(/\D/g, '');
    if (digits.length >= 9) {
      if (!digits.startsWith('94') && digits.startsWith('0')) digits = '94' + digits.slice(1);
      if (!digits.startsWith('+') && !digits.startsWith('94')) digits = '94' + digits;
      const formattedPhone = '+' + digits.replace(/^\+/, '');
      const name = c.customerName || 'Customer ' + digits.slice(-4);

      vcfLines.push('BEGIN:VCARD');
      vcfLines.push('VERSION:3.0');
      vcfLines.push(`FN:${name}`);
      vcfLines.push(`TEL;TYPE=CELL:${formattedPhone}`);
      vcfLines.push(`NOTE:OmniSix AI Customer | Store: ${biz.name} | Archetype: ${c.archetype || 'General'}`);
      vcfLines.push('END:VCARD');
    }
  });

  const vcfContent = vcfLines.join('\r\n');
  const filename = `${(biz.name || 'OmniSix').replace(/[^a-zA-Z0-9]/g, '_')}_Contacts_${new Date().toISOString().split('T')[0]}.vcf`;
  res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(vcfContent);
});

// ─── 💾 Full Database Backup Export (.json) (Feature 16) ─────────────────────
app.get('/api/export/backup.json', requireAdminAuth, (req, res) => {
  try {
    const backupData = {
      exportDate: new Date().toISOString(),
      platform: 'OmniSix AI Enterprise Cloud',
      version: '6.3.0',
      businesses: db.getAllBusinesses(),
      products: db.data.products || [],
      orders: db.data.orders || [],
      chats: db.data.chats || [],
      licenses: db.data.licenses || [],
      broadcasts: db.data.broadcasts || [],
      customFlows: db.data.customFlows || [],
      settings: db.getSettings(),
      agentFleet: db.getAgentFleet()
    };
    const filename = `OmniSix_Backup_${new Date().toISOString().split('T')[0]}.json`;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── 🛡️ Customer Blacklist Engine (Feature 6) ─────────────────────────────────
app.get('/api/blacklist', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, blacklist: db.getBlacklist(bId) });
});

app.post('/api/blacklist/toggle', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const { phone, reason } = req.body || {};
  if (!phone) return res.status(400).json({ ok: false, error: 'Phone is required' });
  const result = db.toggleBlacklist(phone, reason, bId);
  res.json({ ok: true, ...result });
});

// ─── 📝 Private Staff Notes (Feature 10) ─────────────────────────────────────
app.get('/api/notes/:phone', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const notes = db.getCustomerNotes(req.params.phone, bId);
  res.json({ ok: true, notes });
});

app.post('/api/notes/:phone', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const { text, author } = req.body || {};
  if (!text) return res.status(400).json({ ok: false, error: 'Note text required' });
  const note = db.addCustomerNote(req.params.phone, text, author, bId);
  res.json({ ok: true, note });
});

app.delete('/api/notes/:phone/:noteId', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const success = db.deleteCustomerNote(req.params.phone, req.params.noteId, bId);
  res.json({ ok: success });
});

// ─── 📊 Daily End-of-Day (EOD) Operations Summary (Feature 12) ───────────────
app.get('/api/eod-report', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();
  const allOrders = db.getOrders(bId);
  const todayStr = new Date().toISOString().split('T')[0];

  const todayOrders = allOrders.filter(o => (o.createdAt || '').startsWith(todayStr));
  const confirmed = todayOrders.filter(o => ['Confirmed', 'Slip Verified', 'In Production', 'Dispatched', 'Delivered'].includes(o.status));
  const totalRevenue = confirmed.reduce((sum, o) => sum + (parseFloat(String(o.amount || '0').replace(/[^0-9.]/g, '')) || 0), 0);
  const slipsCount = todayOrders.filter(o => o.status === 'Slip Verified').length;
  const dispatchedCount = todayOrders.filter(o => o.status === 'Dispatched').length;

  res.json({
    ok: true,
    store: biz.name,
    date: todayStr,
    todayOrdersCount: todayOrders.length,
    confirmedCount: confirmed.length,
    totalRevenueLKR: totalRevenue,
    slipsVerified: slipsCount,
    dispatchedCount: dispatchedCount,
    pendingAction: todayOrders.filter(o => o.status === 'Pending').length
  });
});

// ─── 🚚 Sri Lankan Delivery Rate Calculator (Feature 3) ──────────────────────
app.post('/api/calculator/shipping', (req, res) => {
  const { city, orderTotal } = req.body;
  const c = String(city || '').toLowerCase().trim();
  const total = parseFloat(orderTotal) || 0;

  // Free delivery rule: Orders over Rs. 7,500 get Free Delivery
  if (total >= 7500) {
    return res.json({ ok: true, city, shippingFee: 0, isFree: true, note: 'Free Delivery (Order over Rs. 7,500)' });
  }

  // Colombo 1-15: Rs. 350 | Western Province: Rs. 400 | Outstation: Rs. 450
  let fee = 450;
  let zone = 'Outstation / Islandwide';

  if (/colombos*(1[0-5]|[1-9])|dehiwala|mount lavinia|moratuwa|kotte|nugegoda|maharagama|rajagiriya/i.test(c)) {
    fee = 350;
    zone = 'Colombo Greater Suburbs';
  } else if (/gampaha|kalutara|negombo|ja-ela|wattala|kelaniya|kadawatha|panadura|horana/i.test(c)) {
    fee = 400;
    zone = 'Western Province';
  } else if (/kandy|kurunegala|galle|matara|ratnapura|badulla|anuradhapura|jaffna/i.test(c)) {
    fee = 450;
    zone = 'Major Provincial City';
  }

  res.json({ ok: true, city, shippingFee: fee, zone, isFree: false });
});

app.get('/api/export/courier-waybill.csv', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const orders = db.getOrders(bId);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();
  const provider = (req.query.provider || 'koombiyo').toLowerCase().trim();

  let headers = [];
  let rows = [];

  const sanitize = (val) => String(val || "").replace(/"/g, '""').replace(/\r?\n/g, " ").trim();

  // Helper to extract clean phone
  const cleanPhone = (phone) => {
    let p = String(phone || '').replace(/\D/g, '');
    if (p.startsWith('94')) p = '0' + p.slice(2);
    return p;
  };

  // Helper to extract city from address
  const extractCity = (addr) => {
    if (!addr) return 'Colombo';
    const parts = addr.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : 'Colombo';
  };

  if (provider === 'domex') {
    // Domex Bulk Waybill Format
    headers = ['WaybillNumber', 'Name', 'Address', 'City', 'PhoneNo1', 'PhoneNo2', 'COD', 'ItemType', 'Weight', 'Remark'];
    rows = orders.map(o => [
      `"${sanitize(o.trackingNumber || o.id)}"`,
      `"${sanitize(o.customerName || 'Customer')}"`,
      `"${sanitize(o.address || 'Sri Lanka')}"`,
      `"${sanitize(extractCity(o.address))}"`,
      `"${cleanPhone(o.customerPhone)}"`,
      `""`,
      `"${parseFloat(o.amount) || 0}"`,
      `"${sanitize(o.item || 'Goods')}"`,
      `"1.0"`,
      `"Order #${o.id} - Handle with care"`
    ]);
  } else if (provider === 'promptx') {
    // Prompt X Logistics Bulk CSV Format
    headers = ['TrackingNumber', 'RecipientName', 'DeliveryAddress', 'Town', 'ContactNo', 'COD_Amount', 'OrderReference', 'Remarks'];
    rows = orders.map(o => [
      `"${sanitize(o.trackingNumber || '')}"`,
      `"${sanitize(o.customerName || 'Customer')}"`,
      `"${sanitize(o.address || 'Sri Lanka')}"`,
      `"${sanitize(extractCity(o.address))}"`,
      `"${cleanPhone(o.customerPhone)}"`,
      `"${parseFloat(o.amount) || 0}"`,
      `"${sanitize(o.id)}"`,
      `"Call before delivery"`
    ]);
  } else if (provider === 'fardar') {
    // Fardar Express Format
    headers = ['WaybillNo', 'ReceiverName', 'ReceiverAddress', 'Destination', 'Phone', 'COD', 'Pieces', 'Weight', 'Description'];
    rows = orders.map(o => [
      `"${sanitize(o.trackingNumber || o.id)}"`,
      `"${sanitize(o.customerName || 'Customer')}"`,
      `"${sanitize(o.address || 'Sri Lanka')}"`,
      `"${sanitize(extractCity(o.address))}"`,
      `"${cleanPhone(o.customerPhone)}"`,
      `"${parseFloat(o.amount) || 0}"`,
      `"1"`,
      `"1.0"`,
      `"${sanitize(o.item || 'Parcel')}"`
    ]);
  } else {
    // Koombiyo Delivery Format (Default Sri Lanka favorite)
    headers = ['Waybill_No', 'Consignee_Name', 'Consignee_Address', 'Consignee_City', 'Consignee_Phone', 'COD_Amount', 'Description', 'Special_Notes'];
    rows = orders.map(o => [
      `"${sanitize(o.trackingNumber || o.id)}"`,
      `"${sanitize(o.customerName || 'Customer')}"`,
      `"${sanitize(o.address || 'Sri Lanka')}"`,
      `"${sanitize(extractCity(o.address))}"`,
      `"${cleanPhone(o.customerPhone)}"`,
      `"${parseFloat(o.amount) || 0}"`,
      `"${sanitize(o.item || 'OmniSix Store Package')}"`,
      `"Order #${o.id} - Call customer before delivery"`
    ]);
  }

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
  const filename = `${provider.toUpperCase()}_Waybills_${new Date().toISOString().split('T')[0]}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvContent);
});

// ─── 📊 Google Sheets Real-Time 2-Way Sync Webhook Receiver ──────────────────
app.post('/api/webhook/google-sheets', async (req, res) => {
  try {
    const { orderId, status, trackingNumber, secret } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ ok: false, error: 'orderId is required' });
    }
    const existingOrder = (db.data.orders || []).find(o => o && o.id === orderId);
    if (!existingOrder) {
      return res.status(404).json({ ok: false, error: 'Order not found in database' });
    }
    const tenantSettings = existingOrder.businessId ? db.getTenantSettings(existingOrder.businessId) : null;
    const globalSettings = db.getSettings();
    const expectedSecret = (tenantSettings && tenantSettings.googleSheets && tenantSettings.googleSheets.secret)
      || (globalSettings.googleSheets && globalSettings.googleSheets.secret)
      || process.env.GOOGLE_SHEETS_SECRET
      || '';
    if (expectedSecret) {
      const a = Buffer.from(String(secret || req.headers['x-sheets-secret'] || ''));
      const b = Buffer.from(String(expectedSecret));
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ ok: false, error: 'Unauthorized secret token' });
      }
    } else if (!isAdminReq(req) && !isTenantReq(req)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized: Configure Google Sheets webhook secret or authenticate.' });
    } else if (!isOwnedByCaller(req, existingOrder)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant order access denied.' });
    }
    const order = db.updateOrderStatus(orderId, status || 'Confirmed', trackingNumber);
    if (!order) {
      return res.status(404).json({ ok: false, error: 'Order not found in database' });
    }

    // Auto-dispatch customer WhatsApp notification if status changed to Dispatched
    if (status === 'Dispatched' && order.customerPhone && waEngine) {
      const trackMsg = `🚚 *ඇණවුම බෙදාහැරීම සඳහා භාර දෙන ලදී (Order Dispatched)!*\n\n` +
        `👤 පාරිභෝගික නම: *${order.customerName || 'Customer'}*\n` +
        `📦 ඇණවුම් අංකය: *#${order.id}*\n` +
        (trackingNumber ? `🚚 කුරියර් Tracking අංකය: *${trackingNumber}*\n` : '') +
        `📍 ලැබිය යුතු ලිපිනය: ${order.address || 'Standard Delivery'}\n\n` +
        `_දින 2-3ක් ඇතුළත කුරියර් නිලධාරියා ඔබව අමතා පාර්සලය භාරදෙනු ඇත. අප හා සම්බන්ධ වූවාට ස්තූතියි!_ 🙏✨`;
      const waAccId = order.businessId ? `wa_${order.businessId}` : 'default';
      waEngine.sendTextMessage(order.customerPhone, trackMsg, waAccId, { businessId: order.businessId }).catch(() => {});
    }

    console.log(`[google-sheets-sync] ✅ Updated Order #${orderId} -> ${status} (Tracking: ${trackingNumber || 'N/A'})`);
    res.json({ ok: true, order });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/google-sheets/test-sync', requireSessionAuth, async (req, res) => {
  try {
    const bId = resolveReqBusinessId(req);
    const settings = (bId && db.getTenantSettings(bId)) || db.getSettings();
    const webhookUrl = req.body.webhookUrl || settings.googleSheets?.webhookUrl;
    if (!webhookUrl) {
      return res.status(400).json({ ok: false, error: 'Webhook URL not configured' });
    }
    const urlCheck = validatePublicHttpsUrl(webhookUrl);
    if (!urlCheck.valid) {
      return res.status(400).json({ ok: false, error: `Unsafe webhook URL blocked: ${urlCheck.error}` });
    }
    const targetBiz = (bId && db.getBusiness(bId)) || db.getActiveBusiness();
    const testPayload = {
      event: 'test_connection',
      timestamp: new Date().toISOString(),
      store: targetBiz ? targetBiz.name : 'OmniSix Store',
      message: 'OmniSix AI 2-Way Google Sheets Sync Connected Successfully!'
    };
    const response = await fetch(urlCheck.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testPayload),
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    res.json({ ok: true, status: response.status, statusText: response.statusText });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── 🤖 20-Agent Fleet & Control Room Routes (Modular routes/agents.js + routes/controlRoom.js) ─
registerAgentRoutes(app, { agentFleet, controlRoom, sessions, requireSessionAuth, requireAdminAuth });
registerControlRoomRoutes(app, {
  db,
  waEngine,
  agentFleet,
  controlRoom,
  sessions,
  getOrderedKeys,
  resolveReqBusinessId,
  isTenantReq,
  requireSessionAuth,
  requireAdminAuth
});
registerCopilotAgencyRoutes(app, {
  db,
  agentFleet,
  controlRoom,
  LanguageDetectionEngine,
  buildCustomerMemoryProfile,
  buildCustomerMemoryPromptBlock,
  retrieveRelevantDatasetChunks,
  getOrderedKeys,
  GEMINI_API_BASE,
  GEMINI_TEXT_MODELS,
  resolveReqBusinessId,
  requireSessionAuth,
  requireAdminAuth
});
registerNextGenAiRoutes(app, {
  db,
  waEngine,
  LanguageDetectionEngine,
  buildCustomerMemoryProfile,
  retrieveRelevantDatasetChunks,
  syncBusinessDatasetToSessions,
  getOrderedKeys,
  GEMINI_API_BASE,
  GEMINI_TEXT_MODELS,
  resolveReqBusinessId,
  requireSessionAuth,
  requireAdminAuth
});
const saasPowerHelpers = registerSaasPowerRoutes(app, {
  db,
  waEngine,
  requireSessionAuth,
  requireAdminAuth,
  isAdminReq,
  isTenantReq,
  resolveReqBusinessId,
  analyzeImageWithGeminiVision,
  collectTenantGeminiKeys
});

// Wire Telegram incoming messages directly into Shared Inbox + 20 AI Agents + Gemini pipeline
controlRoom.setTelegramMessageHandler(async ({ chatId, senderName, text, businessId }) => {
  const tgPhone = `tg_${chatId}`;
  const activeBiz = (businessId && db.getBusiness(businessId)) || db.getActiveBusiness();
  db.addChatMessage(tgPhone, 'customer', text, senderName, tgPhone, activeBiz.id);
  const chat = db.getChat(tgPhone, activeBiz.id);
  if (chat && chat.aiMuted && Date.now() < (chat.aiMuteUntil || Infinity)) {
    return null;
  }
  const tgSettings = db.getTenantSettings(activeBiz.id) || db.getSettings();
  const tgKeys = collectTenantGeminiKeys(tgSettings, activeBiz);
  const tempSess = {
    businessId: activeBiz.id,
    storeName: activeBiz.name,
    customerName: senderName,
    customerPhone: tgPhone,
    dataset: activeBiz.dataset || '',
    apiKeys: tgKeys,
    apiKey: tgKeys[0] || DEFAULT_GEMINI_API_KEY,
    isWhatsApp: true,
    isTelegram: true,
    isVoiceCall: false,
    history: (chat?.messages || []).slice(0, -1).slice(-4).map(m => ({
      role: m.sender === 'customer' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }))
  };
  const aiReply = await getGeminiReply(text, tempSess);
  checkForOrderTag(aiReply, tempSess, tgPhone);
  db.addChatMessage(tgPhone, 'ai', aiReply, senderName, tgPhone, activeBiz.id);
  return aiReply;
});

if (controlRoom.getTelegramConfig(false).enabled && controlRoom.getTelegramConfig(false).botToken) {
  controlRoom.startTelegramBridge().catch(() => {});
}



app.get('/api/export/contacts.csv', requireSessionAuth, (req, res) => {
  const isTenant = isTenantReq(req);
  const bId = isTenant ? resolveReqBusinessId(req) : (resolveReqBusinessId(req) || db.getActiveBusiness().id);
  const chats = db.getChats(bId);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();

  const headers = ['Customer Name', 'Phone Number', 'Last Active Date', 'Total Messages', 'Archetype'];
  const rows = chats.map(c => [
    `"${(c.customerName || 'Customer').replace(/"/g, '""')}"`,
    `"${(c.customerPhone || c.id || '').replace(/"/g, '""')}"`,
    `"${new Date(c.lastTime || Date.now()).toISOString().split('T')[0]}"`,
    `"${(c.messages || []).length}"`,
    `"${c.archetype || 'GENERAL'}"`
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
  const filename = `${(biz.name || 'Store').replace(/[^a-zA-Z0-9]/g, '_')}_Contacts_${new Date().toISOString().split('T')[0]}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvContent);
});

// ─── 🏪 17 Pre-Built Business Category Templates ─────────────────────────────
app.get('/api/categories', requireSessionAuth, (req, res) => {
  res.json({ ok: true, categories: categoryProfiles.getAllCategories() });
});

app.get('/api/categories/:id', requireSessionAuth, (req, res) => {
  const cat = categoryProfiles.getCategoryById(req.params.id);
  res.json({ ok: true, category: cat });
});

app.post('/api/categories/apply', requireSessionAuth, (req, res) => {
  const { categoryId, loadProducts } = req.body;
  const cat = categoryProfiles.getCategoryById(categoryId);
  if (!cat) return res.status(404).json({ ok: false, error: 'Category not found' });

  const bId = resolveReqBusinessId(req);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();

  // Update business dataset and category
  biz.category = cat.name;
  biz.dataset = cat.starterDataset;
  db.saveBusiness(biz);
  syncBusinessDatasetToSessions(biz.id, biz.dataset);

  // Seed starter products if requested (respecting plan limits)
  if (loadProducts && cat.starterProducts && cat.starterProducts.length > 0) {
    const planId = (biz && biz.subscriptionPlan) || 'enterprise';
    const plan = (db.SUBSCRIPTION_PLANS && db.SUBSCRIPTION_PLANS[planId]) || db.SUBSCRIPTION_PLANS?.enterprise;
    const currentProds = db.getProducts(bId) || [];
    const maxAllowed = (plan && plan.limits && plan.limits.products) || 999;
    const availableSlots = Math.max(0, maxAllowed - currentProds.length);

    cat.starterProducts.slice(0, availableSlots).forEach(p => {
      db.addProduct({
        ...p,
        businessId: bId
      });
    });
  }

  res.json({
    ok: true,
    message: `✨ ${cat.emoji} ${cat.name} (${cat.sinhalaName}) template applied successfully!`,
    category: cat,
    business: biz
  });
});

// ─── ⏰ Automated Follow-Up Engine APIs ───────────────────────────────────────
app.get('/api/leads/candidates', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, candidates: db.getFollowUpCandidates(bId) });
});

app.post('/api/leads/follow-up', requireSessionAuth, async (req, res) => {
  try {
    const { leadId, customMessage } = req.body;
    if (!leadId) return res.status(400).json({ ok: false, error: 'leadId is required' });
    const bId = resolveReqBusinessId(req);
    const candidates = db.getFollowUpCandidates(bId);
    const lead = candidates.find(l => l.id === leadId);
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found or already confirmed' });

    const settings = db.getTenantSettings(bId) || db.getSettings();
    const store = db.getBusiness(bId) || db.getActiveBusiness();

    let text = customMessage;
    if (!text) {
      const template = lead.isFollowUpSent ? (settings.followUpStage2Message || settings.followUpMessage) : settings.followUpMessage;
      text = template
        .replace(/{customer}/gi, lead.customerName || 'Customer')
        .replace(/{name}/gi, lead.customerName || 'Customer')
        .replace(/{store}/gi, store.name || 'Store')
        .replace(/{inquiry}/gi, (lead.lastInquiryText || '').slice(0, 50));
    }

    const leadChat = (db.data.chats || []).find(c =>
      c.businessId === bId &&
      (c.customerPhone || '').replace(/\D/g, '') === (lead.customerPhone || '').replace(/\D/g, '')
    );
    const preferredAccId = lead.accountId || (leadChat && leadChat.accountId) || null;
    const bizAccounts = waEngine.getAccounts(bId) || [];
    let targetAccId = preferredAccId;
    if (preferredAccId) {
      const matchedAcc = bizAccounts.find(a => a.id === preferredAccId);
      if (matchedAcc && !matchedAcc.connected) {
        return res.status(409).json({ ok: false, error: `Original WhatsApp line (${matchedAcc.label || preferredAccId}) is disconnected. Reconnect it to send follow-up from the same number.` });
      }
    } else {
      targetAccId = req.tenantBusinessId ? ('wa_' + req.tenantBusinessId) : (bizAccounts.find(a => a.connected)?.id || null);
    }

    const result = await waEngine.sendTextMessage(lead.customerPhone, text, targetAccId, { businessId: bId });
    if (result.ok) {
      db.markFollowUpSent(lead.id, lead.isFollowUpSent ? 2 : 1);
      db.addChatMessage(lead.customerPhone, 'ai', text, lead.customerName, lead.customerPhone, bId, { accountId: targetAccId || 'default' });
    }
    res.json(result);
  } catch(e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── Products Catalog CRUD (From APK) ─────────────────────────────────────────
app.get('/api/products', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, products: db.getProducts(bId) });
});

app.post('/api/products', requireSessionAuth, (req, res) => {
  const bId = (!isTenantReq(req) && req.body && req.body.businessId) ? req.body.businessId : resolveReqBusinessId(req);
  const biz = db.getBusiness(bId) || db.getActiveBusiness();
  const effectiveBizId = bId || biz?.id || 'weddingarts';
  const planId = (biz && biz.subscriptionPlan) || 'enterprise';
  const plan = (db.SUBSCRIPTION_PLANS && db.SUBSCRIPTION_PLANS[planId]) || db.SUBSCRIPTION_PLANS?.enterprise;
  const currentProds = db.getProducts(effectiveBizId) || [];
  if (plan && plan.limits && currentProds.length >= plan.limits.products) {
    return res.status(403).json({
      ok: false,
      error: `Product catalog limit reached for ${plan.name} (Max ${plan.limits.products} products). Upgrade your subscription plan to add more products.`
    });
  }
  const product = db.addProduct({ ...req.body, businessId: effectiveBizId });
  res.json({ ok: true, product });
});

app.post('/api/products/update', requireSessionAuth, (req, res) => {
  const { id, ...updates } = req.body;
  const existing = (db.data.products || []).find(p => p.id === id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Product not found' });
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant product update denied.' });
  }
  const product = db.updateProduct(id, updates);
  res.json({ ok: true, product });
});

app.post('/api/products/delete', requireSessionAuth, (req, res) => {
  const { id } = req.body;
  const existing = (db.data.products || []).find(p => p.id === id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant product delete denied.' });
  }
  const success = db.deleteProduct(id);
  res.json({ ok: success });
});

app.post('/api/products/send-photo', requireSessionAuth, async (req, res) => {
  try {
    const { phone, productId, accountId, customCaption } = req.body;
    if (!phone || !productId) {
      return res.status(400).json({ ok: false, error: 'phone and productId are required' });
    }
    const bId = resolveReqBusinessId(req);
    const products = db.getProducts(bId);
    const prod = products.find(p => p.id === productId);
    if (!prod || (!prod.imageUrl && (!prod.images || prod.images.length === 0))) {
      return res.status(404).json({ ok: false, error: 'Product or product image not found' });
    }
    const allImgs = (Array.isArray(prod.images) && prod.images.length > 0)
      ? prod.images.filter(Boolean)
      : [prod.imageUrl].filter(Boolean);

    const isTenant = isTenantReq(req);
    const existingChat = db.getChat(phone, bId);
    const sendTarget = (existingChat && existingChat.remoteJid) ? existingChat.remoteJid : phone;
    const cleanReqAcc = (accountId && (!isTenant || accountId !== 'default')) ? accountId : '';
    const chatAcc = (existingChat && existingChat.accountId && (!isTenant || existingChat.accountId !== 'default')) ? existingChat.accountId : '';
    let targetAccId = cleanReqAcc || chatAcc || null;
    if (!targetAccId && (isTenant || req.tenantBusinessId) && bId) {
      targetAccId = 'wa_' + bId;
    }

    const bizSettings = db.getTenantSettings(bId) || db.getSettings();
    const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
    let sentCount = 0;
    let lastResult = { ok: false, error: 'Failed to send' };
    for (let i = 0; i < allImgs.length; i++) {
      const caption = (i === 0)
        ? (customCaption || buildProductPhotoCaption(prod, i, allImgs.length, activeBiz, bizSettings, 'Sinhala'))
        : `📸 *${prod.name}* (${i + 1}/${allImgs.length})`;
      lastResult = await waEngine.sendImageMessage(sendTarget, allImgs[i], targetAccId, caption, { businessId: bId });
      if (lastResult && lastResult.ok) sentCount++;
      if (i < allImgs.length - 1) await new Promise(r => setTimeout(r, 600));
    }

    if (sentCount === 0) {
      return res.status(502).json({ ok: false, error: lastResult?.error || 'WhatsApp image delivery failed' });
    }

    const chatKey = (existingChat && existingChat.id) || String(phone).split('@')[0];
    db.addChatMessage(chatKey, 'agent', `📷 [Sent ${sentCount} Product Photos: ${prod.name}]`, existingChat?.customerName || 'Agent', existingChat?.customerPhone || chatKey, bId, {
      productId: prod.id,
      accountId: targetAccId || undefined
    });
    res.json({ ok: true, sentCount });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ─── Custom Keyword Flows CRUD (Legacy Single-Step + Continuous Multi-Step) ──
app.get('/api/flows', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const flows = db.getCustomFlows(bId);
  const activeSessions = [];
  if (db.data.activeFlowSessions && typeof db.data.activeFlowSessions === 'object') {
    pruneExpiredSessions(db.data.activeFlowSessions);
    for (const s of Object.values(db.data.activeFlowSessions)) {
      if (s && (!bId || s.businessId === bId)) activeSessions.push(s);
    }
  }
  res.json({ ok: true, flows, activeSessionsCount: activeSessions.length });
});

app.get('/api/flows/sessions', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const sessionsList = [];
  if (db.data.activeFlowSessions && typeof db.data.activeFlowSessions === 'object') {
    pruneExpiredSessions(db.data.activeFlowSessions);
    for (const s of Object.values(db.data.activeFlowSessions)) {
      if (s && (!bId || s.businessId === bId)) sessionsList.push(s);
    }
  }
  res.json({ ok: true, sessions: sessionsList });
});

app.post('/api/flows/simulate', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
  const { message = '', session = null, flow = null, customerName = 'Test Customer' } = req.body || {};
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) return res.status(400).json({ ok: false, error: 'Message is required.' });

  const simMap = {};
  const simPhone = '94700000000';
  const key = `${activeBiz.id}::${simPhone}`;
  if (session && typeof session === 'object') {
    simMap[key] = { ...session, businessId: activeBiz.id, customerPhone: simPhone };
  }
  const flowsOverride = flow && typeof flow === 'object'
    ? [{ ...flow, id: flow.id || 'SIM-FLOW', businessId: activeBiz.id, isActive: true, steps: sanitizeSteps(flow.steps) }]
    : null;

  const result = processContinuousFlow({
    db,
    businessId: activeBiz.id,
    customerPhone: simPhone,
    customerName,
    storeName: activeBiz.name || 'OmniSix Store',
    messageText: cleanMsg,
    persist: false,
    sessionsMap: simMap,
    flowsOverride
  });
  res.json({ ok: true, result, session: simMap[key] || null });
});

app.post('/api/flows', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const { businessId: _ignored, ...safeBody } = req.body || {};
  const cleanSteps = sanitizeSteps(safeBody.steps);
  const hasSteps = cleanSteps.length > 0;
  const hasResponse = Boolean(safeBody.response && String(safeBody.response).trim());
  if (!safeBody.trigger || !String(safeBody.trigger).trim() || (!hasResponse && !hasSteps)) {
    return res.status(400).json({ ok: false, error: 'Trigger keyword and either response text or at least 1 flow step are required.' });
  }
  const fallbackResp = hasResponse ? String(safeBody.response) : (cleanSteps[0]?.text || '');
  const flow = db.addCustomFlow({
    ...safeBody,
    businessId: bId,
    steps: cleanSteps,
    mode: hasSteps ? 'continuous' : (safeBody.mode || 'single'),
    response: fallbackResp
  });
  res.json({ ok: true, flow });
});

app.post('/api/flows/update', requireSessionAuth, (req, res) => {
  const { id, ...updates } = req.body || {};
  const existing = (db.data.customFlows || []).find(f => f.id === id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Flow not found' });
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant flow update denied.' });
  }
  if (Array.isArray(updates.steps)) {
    updates.steps = sanitizeSteps(updates.steps);
    if (!updates.mode) updates.mode = updates.steps.length > 0 ? 'continuous' : 'single';
    if (!updates.response && updates.steps.length > 0) updates.response = updates.steps[0].text || existing.response || '';
  }
  const flow = db.updateCustomFlow(id, updates);
  res.json({ ok: true, flow });
});

app.post('/api/flows/delete', requireSessionAuth, (req, res) => {
  const { id } = req.body || {};
  const existing = (db.data.customFlows || []).find(f => f.id === id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant flow delete denied.' });
  }
  const success = db.deleteCustomFlow(id);
  res.json({ ok: success });
});

// ─── Store & AI Persona Settings (From APK & Scoped Multi-Tenant) ─────────────
app.get('/api/settings', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  if (bId) {
    return res.json({ ok: true, settings: maskSettingsForClient(db.getTenantSettings(bId)) });
  }
  res.json({ ok: true, settings: maskSettingsForClient(db.getSettings()) });
});

app.post('/api/settings', requireSessionAuth, (req, res) => {
  if (req.staffUser) {
    const role = String(req.staffUser.role || '').toLowerCase();
    if (!['admin', 'owner', 'superadmin', 'manager'].includes(role)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Admin/Manager role required to modify settings.' });
    }
  }
  const bId = resolveReqBusinessId(req);
  const activeBiz = db.getActiveBusiness();
  const targetBizId = bId || (activeBiz && activeBiz.id) || null;
  let updatedSettings = null;

  if (bId) {
    const rawExisting = db.getRawTenantSettings(bId);
    const cleanUpdates = sanitizeSettingsUpdate(req.body, rawExisting);
    updatedSettings = db.updateTenantSettings(bId, cleanUpdates);
    if (activeBiz && activeBiz.id === bId) {
      db.updateSettings(cleanUpdates);
    }
    if (cleanUpdates.voiceProfile || cleanUpdates.deliveryPolicyText !== undefined || cleanUpdates.bankDepositDetails !== undefined) {
      const biz = db.getBusiness(bId);
      if (biz) {
        if (cleanUpdates.voiceProfile) biz.voice = resolveGeminiVoiceName(cleanUpdates.voiceProfile, VOICE_NAME);
        if (cleanUpdates.deliveryPolicyText !== undefined) biz.deliveryPolicy = String(cleanUpdates.deliveryPolicyText || '').trim();
        if (cleanUpdates.bankDepositDetails !== undefined) biz.bankDetails = String(cleanUpdates.bankDepositDetails || '').trim();
        db.saveBusiness(biz);
      }
    }
  } else {
    const rawExisting = db.getRawSettings();
    const cleanUpdates = sanitizeSettingsUpdate(req.body, rawExisting);
    updatedSettings = db.updateSettings(cleanUpdates);
    if (activeBiz && activeBiz.id) {
      db.updateTenantSettings(activeBiz.id, cleanUpdates);
      if (cleanUpdates.voiceProfile || cleanUpdates.deliveryPolicyText !== undefined || cleanUpdates.bankDepositDetails !== undefined) {
        if (cleanUpdates.voiceProfile) activeBiz.voice = resolveGeminiVoiceName(cleanUpdates.voiceProfile, VOICE_NAME);
        if (cleanUpdates.deliveryPolicyText !== undefined) activeBiz.deliveryPolicy = String(cleanUpdates.deliveryPolicyText || '').trim();
        if (cleanUpdates.bankDepositDetails !== undefined) activeBiz.bankDetails = String(cleanUpdates.bankDepositDetails || '').trim();
        db.saveBusiness(activeBiz);
      }
    }
  }

  // Hot-sync active Live Voice Call & WebSocket sessions immediately
  if (targetBizId && updatedSettings) {
    const targetBizObj = db.getBusiness(targetBizId) || activeBiz;
    const syncedVoice = resolveGeminiVoiceName(updatedSettings.voiceProfile || targetBizObj?.voice || VOICE_NAME, VOICE_NAME);
    const syncedKeys = collectTenantGeminiKeys(updatedSettings, targetBizObj);
    for (const s of sessions.values()) {
      if (s && (!s.businessId || s.businessId === targetBizId)) {
        s.voice = syncedVoice;
        if (syncedKeys.length > 0) {
          s.apiKeys = syncedKeys;
          s.apiKey = syncedKeys[0];
        }
      }
    }
  }

  return res.json({ ok: true, settings: maskSettingsForClient(updatedSettings) });
});

app.get('/api/time/now', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const tz = String(req.query.tz || 'Asia/Colombo').trim() || 'Asia/Colombo';
  const syncState = getClockSyncState();
  const snapshot = getLocalDateTimeSnapshot(tz);
  res.json({ ok: true, ...syncState, snapshot });
});

app.post('/api/time/sync', requireSessionAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const tz = String((req.body && req.body.tz) || req.query.tz || 'Asia/Colombo').trim() || 'Asia/Colombo';
  const syncState = await syncNetworkTime(true);
  const snapshot = getLocalDateTimeSnapshot(tz);
  res.json({ ok: true, ...syncState, snapshot });
});

app.get('/api/working-hours/status', requireSessionAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const bId = resolveReqBusinessId(req);
  const settings = (bId && db.getTenantSettings(bId)) || db.getSettings();
  const status = evaluateBusinessOpenStatus(settings);
  res.json({ ok: true, ...status });
});

// ─── Live AI Logcat, API Health, TTS Cache & Voice Simulator Endpoints ───────
app.get('/api/admin/ai-logcat', requireSessionAuth, (req, res) => {
  const adminCaller = isAdminReq(req);
  const bId = resolveReqBusinessId(req);
  const category = String(req.query.category || 'all').trim();
  const limit = Number(req.query.limit) || 80;
  res.json({
    ok: true,
    logs: getAiLogs({ category, limit, businessId: adminCaller ? 'all' : bId }),
    health: adminCaller
      ? getApiHealthSnapshot(
          [...new Set([...collectTenantGeminiKeys(db.getSettings(), db.getActiveBusiness()), ...POOLED_GEMINI_API_KEYS])],
          keyCooldowns,
          modelUnavailableUntil
        )
      : { totalKeys: 0, readyKeys: 0, keys: [], unavailableModels: [], ttsCache: getTtsCacheStats() },
    cacheStats: getTtsCacheStats()
  });
});

app.post('/api/admin/tts-cache/clear', requireAdminAuth, (req, res) => {
  const cacheStats = clearTtsCache();
  recordAiLog({ category: 'tts', provider: 'cache', model: 'ogg-cache', status: 'cleared', summary: 'TTS audio cache cleared by admin' });
  res.json({ ok: true, cacheStats });
});

app.get('/api/voices', (req, res) => {
  res.json({
    ok: true,
    voices: GEMINI_VOICES,
    styles: VOICE_STYLE_PRESETS,
    qualities: VOICE_QUALITY_OPTIONS,
    defaultVoice: VOICE_NAME
  });
});

app.post('/api/voice/preview', requireSessionAuth, async (req, res) => {
  try {
    const start = Date.now();
    const { voice, voiceStyle, voiceTtsQuality, aiPersona, aiName, lang = 'si', text, businessId } = req.body || {};
    const bId = (!isTenantReq(req) && businessId) ? businessId : resolveReqBusinessId(req);
    const activeBiz = db.getAllBusinesses().find(b => b.id === bId) || db.getActiveBusiness();
    const settings = (activeBiz && db.getTenantSettings(activeBiz.id)) || db.getSettings();

    const effectivePersona = String(aiPersona || settings?.aiPersona || 'FRIENDLY_CUSTOMER_CARE').toUpperCase();
    const effectiveAiName = String(aiName || settings?.aiName || 'Nethmi').trim();
    const resolvedVoice = resolveGeminiVoiceName(voice || settings?.voiceProfile || activeBiz?.voice || VOICE_NAME, VOICE_NAME);
    const resolvedStyle = resolveVoiceStylePreset(voiceStyle || settings?.voiceStyle, effectivePersona);
    const resolvedQuality = (voiceTtsQuality || settings?.voiceTtsQuality) === 'pro_studio' ? 'pro_studio' : 'flash_hd';
    const langCode = normalizeSpeechLang(lang, text || '');
    const storeLabel = String(activeBiz?.name || 'OmniSix AI').trim();

    let defaultSamples;
    if (effectivePersona === 'LUXURY_EXECUTIVE') {
      defaultSamples = {
        si: `ආයුබෝවන්! ${storeLabel} වෙත ඔබතුමාව ඉතා ගෞරවයෙන් පිළිගන්නවා. මම ${effectiveAiName}, අද ඔබට මගෙන් කෙසේද සහාය විය හැක්කේ?`,
        en: `Good day, and welcome to ${storeLabel}. This is ${effectiveAiName}, your executive concierge. How may I assist you today?`,
        ta: `வணக்கம்! ${storeLabel} சார்பாக தங்களை அன்புடன் வரவேற்கிறேன். நான் ${effectiveAiName}, இன்று தங்களுக்கு எவ்வாறு உதவலாம்?`
      };
    } else if (effectivePersona === 'ENERGETIC_SALES') {
      defaultSamples = {
        si: `ආයුබෝවන්! ${storeLabel} වෙත සාදරයෙන් පිළිගන්නවා! අද අපේ විශේෂ දීමනා සහ හොඳම පැකේජ ගැන දැනගන්න මම ඔයාට ඉක්මනින්ම උදව් කරන්නම්!`,
        en: `Hey there! Welcome to ${storeLabel}! I'm ${effectiveAiName}, and we have some amazing deals ready for you today—what can I show you first?`,
        ta: `வணக்கம்! ${storeLabel} உங்களை உற்சாகத்துடன் வரவேற்கிறது! இன்றைய சிறப்பு சலுகைகளைப் பற்றி அறிய நான் உங்களுக்கு உதவுகிறேன்!`
      };
    } else if (effectivePersona === 'DIRECT_CRISP') {
      defaultSamples = {
        si: `ආයුබෝවන්, ${storeLabel} වෙතින් ${effectiveAiName}. ඔබට දැනගැනීමට අවශ්‍ය භාණ්ඩය හෝ මිල කෙලින්ම සඳහන් කරන්න.`,
        en: `Hello, ${effectiveAiName} from ${storeLabel}. Let me know which product, price, or package you need right away.`,
        ta: `வணக்கம், ${storeLabel} இலிருந்து ${effectiveAiName}. உங்களுக்குத் தேவையான பொருள் அல்லது விலையைக் கூறுங்கள்.`
      };
    } else {
      defaultSamples = {
        si: `ආයුබෝවන්! ${storeLabel} වෙත සාදරයෙන් පිළිගන්නවා. මම ${effectiveAiName}, ඔයාට අද මගෙන් මොනවගේ උදව්වක්ද ඕනේ?`,
        en: `Hi there! Welcome to ${storeLabel}. I'm ${effectiveAiName}—how can I help you today?`,
        ta: `வணக்கம்! ${storeLabel} உங்களை அன்புடன் வரவேற்கிறது. இன்று நான் உங்களுக்கு எப்படி உதவ முடியும்?`
      };
    }
    const sampleText = String(text || '').trim().slice(0, 320) || defaultSamples[langCode] || defaultSamples.si;

    const previewSettings = {
      ...settings,
      aiName: effectiveAiName,
      aiPersona: effectivePersona,
      voiceProfile: resolvedVoice,
      voiceStyle: resolvedStyle,
      voiceTtsQuality: resolvedQuality
    };
    const tenantKeys = collectTenantGeminiKeys(settings, activeBiz);
    const ttsRes = await synthesizeVoiceAudio(sampleText, resolvedVoice, tenantKeys, previewSettings, langCode);

    res.json({
      ok: true,
      voice: resolvedVoice,
      voiceStyle: resolvedStyle,
      voiceTtsQuality: resolvedQuality,
      lang: langCode,
      sampleText,
      audioBase64: ttsRes?.audioBase64 || null,
      mimeType: ttsRes?.mimeType || 'audio/wav',
      provider: ttsRes?.provider || 'none',
      cached: Boolean(ttsRes?.cached),
      latencyMs: Date.now() - start
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Voice preview failed' });
  }
});

app.post('/api/admin/simulate-voice', requireSessionAuth, async (req, res) => {
  try {
    const start = Date.now();
    const { text, voice, voiceStyle, voiceTtsQuality, businessId } = req.body || {};
    const prompt = String(text || '').trim();
    if (!prompt) {
      return res.status(400).json({ ok: false, error: 'Simulation prompt text is required' });
    }
    const bId = (!isTenantReq(req) && businessId) ? businessId : resolveReqBusinessId(req);
    const activeBiz = db.getAllBusinesses().find(b => b.id === bId) || db.getActiveBusiness();
    const settings = (activeBiz && db.getTenantSettings(activeBiz.id)) || db.getSettings();
    const resolvedVoice = resolveGeminiVoiceName(voice || settings?.voiceProfile || activeBiz?.voice || VOICE_NAME, VOICE_NAME);
    const resolvedStyle = resolveVoiceStylePreset(voiceStyle || settings?.voiceStyle, settings?.aiPersona);
    const resolvedQuality = (voiceTtsQuality || settings?.voiceTtsQuality) === 'pro_studio' ? 'pro_studio' : 'flash_hd';
    const simSettings = {
      ...settings,
      voiceProfile: resolvedVoice,
      voiceStyle: resolvedStyle,
      voiceTtsQuality: resolvedQuality
    };
    const simSess = {
      storeName: activeBiz?.name || 'OmniSix AI',
      businessId: activeBiz?.id || null,
      business: activeBiz,
      customerName: 'Simulator Test',
      customerPhone: '0770000000',
      apiKey: (collectTenantGeminiKeys(settings, activeBiz)[0]) || '',
      apiKeys: collectTenantGeminiKeys(settings, activeBiz),
      dataset: activeBiz?.dataset || '',
      isWhatsApp: true,
      isVoiceCall: false,
      isCustomerVoiceNote: true,
      willReplyWithVoice: true,
      history: []
    };
    const aiReply = await getGeminiReply(prompt, simSess);
    const detectedSimLang = LanguageDetectionEngine.detectLanguage(aiReply || prompt, []);
    const speechText = sanitizeForSpeech(aiReply, detectedSimLang);
    const ttsRes = await synthesizeVoiceAudio(aiReply, resolvedVoice, simSess.apiKeys, simSettings, detectedSimLang);
    res.json({
      ok: true,
      aiReply,
      speechText,
      voice: resolvedVoice,
      voiceStyle: resolvedStyle,
      voiceTtsQuality: resolvedQuality,
      audioBase64: ttsRes?.audioBase64 || null,
      mimeType: ttsRes?.mimeType || 'audio/wav',
      provider: ttsRes?.provider || (ttsRes?.isGemini ? 'gemini' : 'none'),
      cached: Boolean(ttsRes?.cached),
      latencyMs: Date.now() - start
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Voice simulation failed' });
  }
});

app.post('/api/dataset/sync-sheet', requireSessionAuth, async (req, res) => {
  try {
    const { url, businessId } = req.body || {};
    const bId = (!isTenantReq(req) && businessId) ? businessId : resolveReqBusinessId(req);
    const activeBiz = db.getAllBusinesses().find(b => b.id === bId) || db.getActiveBusiness();
    if (!activeBiz) {
      return res.status(404).json({ ok: false, error: 'Business store not found' });
    }
    const settings = db.getTenantSettings(activeBiz.id) || db.getSettings();
    const targetUrl = String(url || settings.datasetSyncUrl || '').trim();
    if (!targetUrl) {
      return res.status(400).json({ ok: false, error: 'Google Sheet or CSV HTTPS URL is required' });
    }

    const syncRes = await fetchAndSyncDatasetFromUrl(targetUrl, activeBiz.dataset || '');
    activeBiz.dataset = syncRes.mergedDataset;
    db.saveBusiness(activeBiz);
    syncBusinessDatasetToSessions(activeBiz.id, activeBiz.dataset);
    db.updateTenantSettings(activeBiz.id, {
      datasetSyncUrl: targetUrl,
      datasetLastSyncedAt: syncRes.syncedAt,
      datasetLastSyncRows: syncRes.rowCount
    });
    recordAiLog({
      category: 'sync',
      provider: 'sheets',
      model: 'csv-sync',
      status: 'ok',
      businessId: activeBiz.id,
      summary: `Synced ${syncRes.rowCount} catalog rows into ${activeBiz.name}`
    });
    res.json({
      ok: true,
      rowCount: syncRes.rowCount,
      datasetLength: activeBiz.dataset.length,
      syncedAt: syncRes.syncedAt,
      dataset: activeBiz.dataset
    });
  } catch (err) {
    recordAiLog({ category: 'sync', provider: 'sheets', status: 'error', summary: err?.message || 'Sheet sync failed' });
    res.status(400).json({ ok: false, error: err?.message || 'Failed to sync dataset from URL' });
  }
});

// ─── Customer Self-Service Multi-Gemini API Key Pool Verification & Management ──
async function verifySingleGeminiKeyLive(keyToTest) {
  // Prioritize fastest low-latency models first (especially for AQ.* and free-tier keys) with thinkingBudget: 0
  const modelsToTry = Array.from(new Set([
    'gemini-flash-lite-latest',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    ...GEMINI_TEXT_MODELS
  ]));
  let lastErrMsg = '';
  let verifiedModel = null;
  let sawTransientDemandOrQuota = false;

  for (const model of modelsToTry) {
    try {
      const testUrl = `${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`;
      const genCfg = { maxOutputTokens: 16, temperature: 0 };
      if (supportsZeroThinkingBudget(model)) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      }
      const testRes = await fetch(testUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': keyToTest
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'OK' }] }],
          generationConfig: genCfg
        }),
        signal: AbortSignal.timeout(6500)
      });

      const data = await testRes.json();
      if (testRes.ok && !data.error && data.candidates) {
        verifiedModel = model;
        setPreferredModelForKey(keyToTest, model);
        break;
      } else {
        const errCode = data?.error?.code || testRes.status;
        lastErrMsg = data?.error?.message || `HTTP ${testRes.status}: Failed to authenticate`;
        if (errCode === 401 || /api[_\s-]?key.*invalid|api_key_invalid/i.test(lastErrMsg)) {
          break; // Invalid key — stop immediately without wasting time on remaining models
        }
        if (
          errCode === 429 ||
          errCode === 503 ||
          errCode === 500 ||
          data?.error?.status === 'RESOURCE_EXHAUSTED' ||
          data?.error?.status === 'UNAVAILABLE' ||
          /high demand|overloaded|temporarily unavailable/i.test(lastErrMsg)
        ) {
          sawTransientDemandOrQuota = true;
        }
      }
    } catch (err) {
      lastErrMsg = err.message;
    }
  }

  // If Google authenticated the key but inference servers returned 503 high demand / 429 rate-limit, the key IS valid!
  if (!verifiedModel && sawTransientDemandOrQuota) {
    return { ok: true, model: 'gemini-flash-lite-latest (verified)', error: null };
  }

  // Fallback lightweight auth check via /v1beta/models?pageSize=1 (zero inference load, immune to 503 model spikes)
  if (!verifiedModel && !/api[_\s-]?key.*invalid|api_key_invalid|401/i.test(lastErrMsg)) {
    try {
      const listRes = await fetch(`${GEMINI_API_BASE}/v1beta/models?pageSize=1`, {
        method: 'GET',
        headers: { 'x-goog-api-key': keyToTest },
        signal: AbortSignal.timeout(5000)
      });
      if (listRes.ok) {
        return { ok: true, model: 'gemini-flash-lite-latest (verified)', error: null };
      }
    } catch (_) {}
  }

  if (!verifiedModel) {
    const isGeoBlock = /location is not supported/i.test(lastErrMsg || '');
    const friendlyErr = isGeoBlock
      ? 'Google AI Studio blocked this server region ("User location is not supported"). Your API key is valid — move your Render service to a US region (Oregon / Ohio) or enable billing on Google AI Studio.'
      : (lastErrMsg || 'Failed to verify key with Google AI Studio');
    return { ok: false, model: null, error: friendlyErr };
  }
  return { ok: true, model: verifiedModel, error: null };
}

function getScopedGeminiKeysForReq(req) {
  const bId = resolveReqBusinessId(req);
  if (bId) {
    const biz = db.getBusiness(bId);
    const settings = db.getTenantSettings(bId);
    return { bId, biz, keys: collectTenantGeminiKeys(settings, biz) };
  }
  const activeBiz = db.getActiveBusiness();
  const settings = db.getSettings();
  return { bId: activeBiz?.id || null, biz: activeBiz, keys: collectTenantGeminiKeys(settings, activeBiz) };
}

function persistTenantGeminiKeys(req, plainKeysArray) {
  const cleanPlain = parseGeminiKeysList(plainKeysArray, 25).filter(k => k.length >= 15);
  const encryptedList = cleanPlain.map(k => encryptSecret(k));
  const primaryEnc = encryptedList[0] || '';
  const updatePayload = {
    geminiApiKeys: encryptedList,
    geminiApiKey: primaryEnc
  };

  const bId = resolveReqBusinessId(req);
  const activeBiz = db.getActiveBusiness();
  if (bId) {
    db.updateTenantSettings(bId, updatePayload);
    const biz = db.getBusiness(bId);
    if (biz && biz.geminiApiKey) {
      biz.geminiApiKey = '';
      db.saveBusiness(biz);
    }
    if (activeBiz && activeBiz.id === bId) {
      db.updateSettings(updatePayload);
    }
  } else {
    db.updateSettings(updatePayload);
    if (activeBiz) {
      db.updateTenantSettings(activeBiz.id, updatePayload);
      if (activeBiz.geminiApiKey) {
        activeBiz.geminiApiKey = '';
        db.saveBusiness(activeBiz);
      }
    }
  }
  const targetBizId = bId || activeBiz?.id || null;
  if (targetBizId) {
    for (const s of sessions.values()) {
      if (s && (!s.businessId || s.businessId === targetBizId)) {
        s.apiKeys = cleanPlain;
        s.apiKey = cleanPlain[0] || DEFAULT_GEMINI_API_KEY;
      }
    }
  }
  return cleanPlain;
}

function formatMaskedKeyPoolResponse(plainKeysArray) {
  const now = Date.now();
  const keys = (plainKeysArray || []).map((k, idx) => {
    const cd = keyCooldowns.get(k) || 0;
    const cooldownRemainingSec = cd > now ? Math.ceil((cd - now) / 1000) : 0;
    return {
      id: makeGeminiKeyId(k),
      index: idx,
      masked: maskGeminiKeyPreview(k),
      last4: k.slice(-4),
      isPrimary: idx === 0,
      status: cooldownRemainingSec > 0 ? 'cooldown' : 'ready',
      cooldownRemainingSec
    };
  });
  const readyKeys = keys.filter(k => k.status === 'ready').length;
  return {
    totalKeys: keys.length,
    readyKeys,
    cooldownKeys: keys.length - readyKeys,
    hasCloudFallback: POOLED_GEMINI_API_KEYS.length > 0,
    keys
  };
}

function isStaffAllowedToManageKeys(req, res) {
  if (req.staffUser) {
    const role = String(req.staffUser.role || '').toLowerCase();
    if (!['admin', 'owner', 'superadmin', 'manager'].includes(role)) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin/Manager role required to manage Gemini API keys.' });
      return false;
    }
  }
  return true;
}

// List masked Gemini API Keys configured for the caller's store
app.get('/api/gemini/keys', requireSessionAuth, (req, res) => {
  const { keys } = getScopedGeminiKeysForReq(req);
  res.json({ ok: true, ...formatMaskedKeyPoolResponse(keys) });
});

// Add one or multiple Gemini API Keys (with optional live verification)
app.post('/api/gemini/keys', requireSessionAuth, geminiVerifyLimiter, async (req, res) => {
  try {
  if (!isStaffAllowedToManageKeys(req, res)) return;
  const { apiKey, apiKeys, rawKeys, verify } = req.body || {};
  const shouldVerify = verify !== false;
  const rawInputList = [
    ...(Array.isArray(apiKeys) ? apiKeys : (typeof apiKeys === 'string' ? [apiKeys] : [])),
    ...(typeof rawKeys === 'string' ? [rawKeys] : []),
    ...(typeof apiKey === 'string' ? [apiKey] : [])
  ];
  const candidates = parseGeminiKeysList(rawInputList, 50, { deduplicate: false });
  if (candidates.length === 0) {
    return res.status(400).json({ ok: false, error: 'Please provide at least one Gemini API key.' });
  }

  const { keys: existingKeys } = getScopedGeminiKeysForReq(req);
  const pool = [...existingKeys];
  const results = [];
  let addedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  // Pre-filter duplicates & short keys, then verify new unique keys in parallel batches (5 at a time) to prevent timeouts!
  const toVerify = [];
  const seenNew = new Set();
  for (const cand of candidates) {
    if (cand.length < 15) {
      failedCount += 1;
      results.push({ masked: maskGeminiKeyPreview(cand) || 'invalid', status: 'invalid', error: 'Key too short (min 15 chars)' });
      continue;
    }
    if (pool.includes(cand) || seenNew.has(cand)) {
      duplicateCount += 1;
      clearAllKeyCooldownsForKey(cand);
      results.push({ id: makeGeminiKeyId(cand), masked: maskGeminiKeyPreview(cand), status: 'duplicate' });
      continue;
    }
    if (pool.length + toVerify.length >= 25) {
      failedCount += 1;
      results.push({ masked: maskGeminiKeyPreview(cand), status: 'limit_reached', error: 'Maximum 25 keys per store' });
      continue;
    }
    seenNew.add(cand);
    toVerify.push(cand);
  }

  if (shouldVerify && toVerify.length > 0) {
    const BATCH_SIZE = 5;
    for (let i = 0; i < toVerify.length; i += BATCH_SIZE) {
      const chunk = toVerify.slice(i, i + BATCH_SIZE);
      const checks = await Promise.all(chunk.map(async (cand) => ({ cand, check: await verifySingleGeminiKeyLive(cand) })));
      for (const { cand, check } of checks) {
        if (!check.ok) {
          failedCount += 1;
          results.push({ masked: maskGeminiKeyPreview(cand), status: 'failed', error: check.error });
          continue;
        }
        clearAllKeyCooldownsForKey(cand);
        pool.push(cand);
        addedCount += 1;
        results.push({ id: makeGeminiKeyId(cand), masked: maskGeminiKeyPreview(cand), status: 'added', model: check.model });
      }
    }
  } else {
    for (const cand of toVerify) {
      clearAllKeyCooldownsForKey(cand);
      pool.push(cand);
      addedCount += 1;
      results.push({ id: makeGeminiKeyId(cand), masked: maskGeminiKeyPreview(cand), status: 'added', model: 'unverified' });
    }
  }

  const updated = persistTenantGeminiKeys(req, pool);
  if (addedCount > 0) {
    controlRoom.resolveIncident('gemini_error');
    controlRoom.resolveIncident('gemini_key_missing');
  }

  const ok = addedCount > 0 || duplicateCount > 0;
  res.status(ok ? 200 : 400).json({
    ok,
    addedCount,
    duplicateCount,
    failedCount,
    results,
    error: !ok ? (results[0]?.error || 'No valid Gemini API keys were added.') : undefined,
    ...formatMaskedKeyPoolResponse(updated)
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

// Live-verify an already saved key by id
app.post('/api/gemini/keys/:keyId/test', requireSessionAuth, geminiVerifyLimiter, async (req, res) => {
  try {
  const keyId = String(req.params.keyId || '').trim();
  const { keys } = getScopedGeminiKeysForReq(req);
  const found = keys.find(k => makeGeminiKeyId(k) === keyId);
  if (!found) {
    return res.status(404).json({ ok: false, error: 'Gemini API key not found in pool.' });
  }
  const check = await verifySingleGeminiKeyLive(found);
  if (check.ok) {
    clearAllKeyCooldownsForKey(found);
    if (check.model) setPreferredModelForKey(found, check.model);
    controlRoom.resolveIncident('gemini_error');
    controlRoom.resolveIncident('gemini_key_missing');
  }
  res.status(check.ok ? 200 : 400).json({
    ok: check.ok,
    keyId,
    model: check.model,
    error: check.error || undefined,
    ...formatMaskedKeyPoolResponse(keys)
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

// Remove a key from the store's pool
app.delete('/api/gemini/keys/:keyId', requireSessionAuth, (req, res) => {
  if (!isStaffAllowedToManageKeys(req, res)) return;
  const keyId = String(req.params.keyId || '').trim();
  const { keys } = getScopedGeminiKeysForReq(req);
  const idx = keys.findIndex(k => makeGeminiKeyId(k) === keyId);
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: 'Gemini API key not found in pool.' });
  }
  const removedKey = keys[idx];
  clearAllKeyCooldownsForKey(removedKey);
  keyPreferredModel.delete(removedKey);
  const nextKeys = keys.filter((_, i) => i !== idx);
  const updated = persistTenantGeminiKeys(req, nextKeys);
  res.json({
    ok: true,
    removedId: keyId,
    ...formatMaskedKeyPoolResponse(updated)
  });
});

// Legacy single-key verification endpoint (now authenticated + safely merges into store pool!)
app.post('/api/gemini/verify-key', requireSessionAuth, geminiVerifyLimiter, async (req, res) => {
  try {
  if (!isStaffAllowedToManageKeys(req, res)) return;
  const { apiKey } = req.body || {};
  const keyToTest = (apiKey || '').trim();
  if (!keyToTest || keyToTest.length < 15) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid Gemini API key (starts with AIza... or AQ....)' });
  }

  const check = await verifySingleGeminiKeyLive(keyToTest);
  if (!check.ok) {
    return res.status(400).json({ ok: false, error: check.error });
  }

  keyCooldowns.delete(keyToTest);
  controlRoom.resolveIncident('gemini_error');
  controlRoom.resolveIncident('gemini_key_missing');
  const { keys: existingKeys } = getScopedGeminiKeysForReq(req);
  const mergedKeys = [keyToTest, ...existingKeys.filter(k => k !== keyToTest)].slice(0, 25);
  const updated = persistTenantGeminiKeys(req, mergedKeys);

  res.json({
    ok: true,
    message: 'Google Gemini API Key verified successfully!',
    model: check.model,
    keyPrefix: keyToTest.slice(0, 8) + '...',
    totalKeys: updated.length
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

// Live Chat Inbox & Human Takeover (Strict Multi-Tenant Scoped with Multi-Account WhatsApp Routing)
app.get('/api/chats', requireSessionAuth, (req, res) => {
  try {
    const bId = resolveReqBusinessId(req);
    const isTenant = isTenantReq(req);
    const forceStoreScope = String(req.query?.scope || '').toLowerCase() === 'store';
    const scopedToTenant = isTenant || (forceStoreScope && !!bId);
    const targetBizId = scopedToTenant ? bId : (isAdminReq(req) ? 'all' : bId);
    const dbAccounts = db.getWhatsAppAccounts(scopedToTenant ? bId : null) || [];
    const liveAccounts = (waEngine && typeof waEngine.getAccounts === 'function')
      ? (waEngine.getAccounts(scopedToTenant ? bId : null) || [])
      : [];
    const chats = db.getChats(targetBizId) || [];

    const allBizList = db.getAllBusinesses ? db.getAllBusinesses() : [];
    const bizNameMap = new Map(allBizList.map(b => [b.id, b.name]));

    const accMap = new Map();
    for (const a of dbAccounts) {
      if (a && a.id) accMap.set(a.id, { ...a });
    }
    for (const la of liveAccounts) {
      if (!la || !la.id) continue;
      const prev = accMap.get(la.id) || {};
      accMap.set(la.id, {
        ...prev,
        ...la,
        label: la.label || prev.label || 'WhatsApp Line',
        phoneNumber: la.phoneNumber || prev.phoneNumber || '',
        connected: la.connected !== undefined ? Boolean(la.connected) : Boolean(prev.connected),
        businessId: la.businessId || prev.businessId || bId
      });
    }

    if (scopedToTenant && bId && !accMap.has('default')) {
      const allRawAccounts = db.getWhatsAppAccounts(null) || [];
      const defAcc = allRawAccounts.find(a => a && a.id === 'default');
      const hasDefChats = chats.some(c => (c.accountId || 'default') === 'default');
      if (defAcc && (defAcc.businessId === bId || hasDefChats)) {
        const liveDef = (waEngine && typeof waEngine.getAccounts === 'function')
          ? (waEngine.getAccounts(null) || []).find(a => a.id === 'default')
          : null;
        accMap.set('default', {
          ...defAcc,
          ...(liveDef || {}),
          phoneNumber: (liveDef && liveDef.phoneNumber) || defAcc.phoneNumber || '',
          connected: liveDef ? Boolean(liveDef.connected) : Boolean(defAcc.connected),
          businessId: defAcc.businessId || bId
        });
      }
    }

    // Expose connected Official Meta Cloud API lines in Inbox account filter tabs
    const metaCheckBizList = scopedToTenant && bId ? allBizList.filter(b => b && b.id === bId) : allBizList;
    for (const mb of metaCheckBizList) {
      const mCfg = db.getTenantSettings(mb.id)?.metaCloudApi;
      const mAccId = 'wa_' + mb.id;
      if (mCfg && mCfg.enabled && mCfg.phoneNumberId && !accMap.has(mAccId)) {
        accMap.set(mAccId, {
          id: mAccId,
          label: `${mb.name} (Meta Cloud API)`,
          phoneNumber: mCfg.verifiedInfo?.displayPhoneNumber || '',
          connected: true,
          channel: 'meta_cloud',
          businessId: mb.id
        });
      }
    }

    // Match and enrich chats with WhatsApp account details into lean response clones
    const leanChats = chats.map(rawChat => {
      const c = { ...rawChat };
      const allAccArr = Array.from(accMap.values());
      let matchedAcc = null;
      if (c.accountId) {
        matchedAcc = accMap.get(c.accountId) || allAccArr.find(a => a.id === c.accountId);
      }
      if (!matchedAcc && c.businessId) {
        matchedAcc = allAccArr.find(a => a.businessId === c.businessId);
      }
      if (!matchedAcc && c.accountId) {
        const synAcc = {
          id: c.accountId,
          label: c.accountLabel || c.accountId,
          phoneNumber: c.accountPhone || '',
          connected: false,
          businessId: c.businessId || bId
        };
        accMap.set(synAcc.id, synAcc);
        matchedAcc = synAcc;
      }
      if (!matchedAcc) {
        matchedAcc = accMap.get('default') || allAccArr[0] || { id: 'default', label: 'Primary Line', phoneNumber: '', businessId: c.businessId || bId };
        if (matchedAcc && matchedAcc.id && !accMap.has(matchedAcc.id)) {
          accMap.set(matchedAcc.id, matchedAcc);
        }
      }
      c.accountId = (matchedAcc && matchedAcc.id) || c.accountId || 'default';
      c.accountLabel = (matchedAcc && matchedAcc.label) || c.accountLabel || 'WhatsApp Line';
      c.accountPhone = (matchedAcc && matchedAcc.phoneNumber) || c.accountPhone || '';
      c.businessName = bizNameMap.get(c.businessId || matchedAcc?.businessId) || '';
      const mem = buildCustomerMemoryProfile(db, c.businessId || bId || db.getActiveBusiness().id, c.customerPhone || c.id, c);
      const scoring = computeChatLeadScoreAndTag(c, mem);
      c.leadScore = scoring.leadScore;
      c.smartTag = scoring.smartTag;
      c.smartTagColor = scoring.smartTagColor;
      c.customerMemory = mem;

      if (Array.isArray(rawChat.messages)) {
        const mediaBiz = c.businessId || bId || '';
        c.messages = rawChat.messages.map(m => {
          if (!m) return m;
          let signedUrl = m.mediaUrl;
          const mediaMatch = typeof signedUrl === 'string' && /^\/api\/media\/(med_[a-zA-Z0-9_-]+)$/.exec(signedUrl.split('?')[0]);
          if (mediaMatch) {
            const { sig, exp } = signMediaToken(mediaMatch[1], mediaBiz, 3600);
            signedUrl = `/api/media/${mediaMatch[1]}?sig=${sig}&exp=${exp}`;
          }
          if (!m.mediaUrl && !m.audioBase64 && !m.imageBase64) return m;
          if (!m.mediaUrl) return m;
          const { audioBase64: _a, imageBase64: _i, ...leanMsg } = m;
          leanMsg.mediaUrl = signedUrl;
          return leanMsg;
        });
      }
      return c;
    });

    const accounts = Array.from(accMap.values()).map(a => ({
      ...a,
      businessName: a.businessName || bizNameMap.get(a.businessId) || ''
    }));

    res.json({
      ok: true,
      chats: leanChats,
      accounts
    });
  } catch (err) {
    console.error('[api/chats] Error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/customers/:phone/memory', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const memory = buildCustomerMemoryProfile(db, bId, req.params.phone);
  res.json({ ok: true, memory });
});

app.post('/api/chats/reply', requireSessionAuth, async (req, res) => {
  const { chatId, text, accountId, customerName } = req.body;
  if (!chatId || !text) return res.status(400).json({ error: 'chatId and text required' });

  const isTenant = isTenantReq(req);
  const bId = resolveReqBusinessId(req);
  const chat = db.getChat(chatId, isTenant ? bId : null);
  if (chat && !isOwnedByCaller(req, chat)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
  }
  const effectiveBizId = (chat && chat.businessId) || bId;
  const cleanRequestedAcc = (accountId && (!isTenant || accountId !== 'default')) ? accountId : '';
  const chatAcc = (chat && chat.accountId && (!isTenant || chat.accountId !== 'default')) ? chat.accountId : '';
  const targetAccId = cleanRequestedAcc || chatAcc || (effectiveBizId ? ('wa_' + effectiveBizId) : 'default');

  const chatIdStr = String((chat && chat.customerPhone) || chatId || '').replace(/^[^:]+::/, '');
  const targetJid = (chat && chat.remoteJid) || (chatIdStr.includes('@') ? chatIdStr : (chatIdStr.length > 13 ? (chatIdStr + '@lid') : chatIdStr));
  // #1 Self-Healing Knowledge: capture customer Q -> human staff A into learning queue
  try {
    const prevMsgs = Array.isArray(chat?.messages) ? chat.messages : [];
    const lastCustMsg = [...prevMsgs].reverse().find(m => m && m.sender === 'customer' && m.text);
    if (lastCustMsg) {
      captureHumanReplyLearning(db, {
        businessId: bId,
        chatId,
        customerPhone: chat?.customerPhone || chatId,
        customerQuestion: lastCustMsg.text,
        staffReply: text,
        staffActor: (req.staffUser && (req.staffUser.name || req.staffUser.username)) || 'Admin'
      });
    }
  } catch (_) {}

  let sendRes = { ok: false, error: 'WhatsApp engine unavailable' };
  if (waEngine) {
    try {
      sendRes = await waEngine.sendTextMessage(targetJid, text, targetAccId, {
        businessId: bId || chat?.businessId || null,
        remoteJidAlt: chat?.remoteJidAlt || '',
        customerPhone: chat?.customerPhone || chatId
      });
      console.log('[chats/reply] Sent via', sendRes?.accountId || targetAccId, 'to', sendRes?.jid || targetJid, 'result:', sendRes);
    } catch (e) {
      sendRes = { ok: false, error: e.message };
      console.warn('[chats/reply] WhatsApp send failed:', e.message);
    }
  }

  const whatsappDelivered = Boolean(sendRes && sendRes.ok);
  const result = db.addChatMessage(chat?.id || chatId, 'agent', text, customerName || (chat && chat.customerName) || 'Customer', (chat && chat.customerPhone) || chatIdStr, effectiveBizId, {
    accountId: sendRes?.accountId || targetAccId,
    remoteJid: sendRes?.jid || targetJid,
    ...(chat?.remoteJidAlt ? { remoteJidAlt: chat.remoteJidAlt } : {}),
    whatsappDelivered,
    whatsappError: !whatsappDelivered ? (sendRes?.error || 'WhatsApp delivery failed') : undefined
  });
  res.json({
    ok: true,
    whatsappDelivered,
    whatsappError: !whatsappDelivered ? (sendRes?.error || 'WhatsApp delivery failed') : undefined,
    ...result
  });
});

function checkForeignChatForbidden(req, res, chatId, scopedBiz) {
  if (!scopedBiz || !chatId) return false;
  const foreign = db.getChat(chatId);
  if (foreign && !isOwnedByCaller(req, foreign)) {
    res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
    return true;
  }
  return false;
}

app.post('/api/chats/read', requireSessionAuth, (req, res) => {
  const { chatId } = req.body || {};
  if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(chatId, scopedBiz);
  if (!existing) {
    if (checkForeignChatForbidden(req, res, chatId, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
  }
  const chat = db.markChatRead(existing.id, scopedBiz);
  res.json({ ok: true, chat });
});

app.post('/api/chats/delete', requireSessionAuth, (req, res) => {
  const { chatId } = req.body || {};
  if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(chatId, scopedBiz);
  if (!existing) {
    if (checkForeignChatForbidden(req, res, chatId, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
  }
  const deleted = db.deleteChat(existing.id, scopedBiz);
  res.json({ ok: deleted });
});

app.post('/api/chats/send-media', requireSessionAuth, async (req, res) => {
  try {
    const { chatId, accountId, mediaType, base64Data, mimeType, caption } = req.body || {};
    if (!chatId || !mediaType || !base64Data) {
      return res.status(400).json({ ok: false, error: 'chatId, mediaType, and base64Data are required' });
    }
    const isTenant = isTenantReq(req);
    const bId = resolveReqBusinessId(req);
    const existing = db.getChat(chatId, isTenant ? bId : null);
    if (existing && !isOwnedByCaller(req, existing)) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
    }
    const effectiveMediaBiz = (existing && existing.businessId) || bId;
    const cleanReqAcc = (accountId && (!isTenant || accountId !== 'default')) ? accountId : '';
    const existingAcc = (existing && existing.accountId && (!isTenant || existing.accountId !== 'default')) ? existing.accountId : '';
    const targetAccId = cleanReqAcc || existingAcc || (effectiveMediaBiz ? ('wa_' + effectiveMediaBiz) : 'default');
    const chatIdStr = String((existing && existing.customerPhone) || chatId || '').replace(/^[^:]+::/, '');
    const targetJid = (existing && existing.remoteJid) || (chatIdStr.includes('@') ? chatIdStr : (chatIdStr.length > 13 ? (chatIdStr + '@lid') : chatIdStr));

    const match = /^data:([^;]+);base64,(.+)$/s.exec(String(base64Data));
    const cleanMime = (mimeType || (match && match[1]) || (mediaType === 'audio' ? 'audio/ogg; codecs=opus' : 'image/jpeg')).trim();
    const rawB64 = match ? match[2] : String(base64Data);
    const mediaBuf = Buffer.from(rawB64, 'base64');
    if (!mediaBuf || mediaBuf.length === 0 || mediaBuf.length > 6 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: 'Media payload must be between 1 byte and 6MB.' });
    }

    const mediaBizId = bId || existing?.businessId || null;
    let sendRes = { ok: false, error: 'WhatsApp engine unavailable' };
    if (waEngine) {
      if (mediaType === 'image') {
        sendRes = await waEngine.sendImageMessage(targetJid, mediaBuf, targetAccId, caption || '', { businessId: mediaBizId });
      } else if (mediaType === 'audio') {
        sendRes = await waEngine.sendVoiceMessage(targetJid, mediaBuf, targetAccId, true, cleanMime, (existing && existing.remoteJidAlt) || null, { businessId: mediaBizId, customerPhone: chatIdStr });
      } else {
        return res.status(400).json({ ok: false, error: 'Unsupported mediaType' });
      }
    }

    const storedBuf = (mediaType === 'audio' && sendRes && Buffer.isBuffer(sendRes.preparedBuffer) && sendRes.preparedBuffer.length > 0)
      ? sendRes.preparedBuffer
      : mediaBuf;
    const storedMime = (mediaType === 'audio' && sendRes && sendRes.mimeType)
      ? sendRes.mimeType
      : cleanMime;
    const storedB64 = storedBuf === mediaBuf ? rawB64 : storedBuf.toString('base64');

    const savedCloud = await mediaStore.saveMedia(storedBuf, storedMime, {
      businessId: bId,
      chatId,
      mediaType,
      sender: 'agent'
    });

    const whatsappDelivered = Boolean(sendRes && sendRes.ok);
    const whatsappError = !whatsappDelivered ? (sendRes?.error || 'WhatsApp delivery failed') : undefined;
    const displayMsg = mediaType === 'image'
      ? (caption ? `📷 ${caption}` : '📷 [Agent Sent Image]')
      : '🎤 [Agent Sent Voice Note]';
    const result = db.addChatMessage(
      existing?.id || chatId,
      'agent',
      displayMsg,
      (existing && existing.customerName) || 'Customer',
      (existing && existing.customerPhone) || chatIdStr,
      effectiveMediaBiz,
      mediaType === 'image'
        ? {
            accountId: sendRes?.accountId || targetAccId,
            remoteJid: sendRes?.jid || targetJid,
            mediaUrl: savedCloud.ok ? savedCloud.url : null,
            imageBase64: storedB64.length <= 250000 ? storedB64 : null,
            imageMimeType: storedMime,
            whatsappDelivered,
            whatsappError
          }
        : {
            accountId: sendRes?.accountId || targetAccId,
            remoteJid: sendRes?.jid || targetJid,
            mediaUrl: savedCloud.ok ? savedCloud.url : null,
            audioBase64: storedB64.length <= 250000 ? storedB64 : null,
            mimeType: storedMime,
            whatsappDelivered,
            whatsappError
          }
    );

    res.json({
      ok: true,
      delivered: whatsappDelivered,
      whatsappDelivered,
      whatsappError,
      deliveryError: !whatsappDelivered ? whatsappError : null,
      ...result
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/chats/mute', requireSessionAuth, (req, res) => {
  const { chatId, isMuted } = req.body;
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(chatId, scopedBiz);
  if (isTenantReq(req) && !existing) {
    if (checkForeignChatForbidden(req, res, chatId, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
  }
  const targetBizId = (existing && existing.businessId) || scopedBiz;
  const muteMins = Math.max(1, parseInt((targetBizId && db.getTenantSettings(targetBizId)?.humanTakeoverDurationMinutes) || 30, 10) || 30);
  const chat = db.setChatAiMute(existing ? existing.id : chatId, !!isMuted, muteMins, scopedBiz);
  res.json({ ok: true, chat });
});

// WhatsApp Simulated / Webhook Incoming Message
app.post('/api/whatsapp/incoming', requireSessionAuth, async (req, res) => {
  try {
  const { chatId, customerName, text } = req.body || {};
  const id = chatId || ('9477' + Math.floor(1000000 + Math.random() * 9000000));
  const name = customerName || 'Customer';
  const incomingText = text || '';

  const bId = resolveReqBusinessId(req);
  const activeBiz = (bId && db.getBusiness(bId)) || db.getActiveBusiness();
  db.addChatMessage(id, 'customer', incomingText, name, id, activeBiz.id);

  const chat = db.getChat(id, activeBiz.id);
  if (chat && chat.aiMuted) {
    console.log(`[whatsapp] Chat ${id} is human-takeover muted. AI will not reply.`);
    return res.json({ ok: true, aiMuted: true });
  }

  const tempSess = {
    businessId: activeBiz.id,
    storeName: activeBiz.name,
    customerName: name,
    customerPhone: id,
    dataset: activeBiz.dataset || '',
    voice: VOICE_NAME,
    apiKey: DEFAULT_GEMINI_API_KEY,
    isWhatsApp: true,
    isVoiceCall: false,
    history: (chat?.messages || []).slice(-4).map(m => ({
      role: m.sender === 'customer' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }))
  };

  try {
    const aiReply = await getGeminiReply(incomingText, tempSess);
    checkForOrderTag(aiReply, tempSess, id);
    db.addChatMessage(id, 'ai', aiReply, name, id, activeBiz.id);
    res.json({ ok: true, reply: aiReply });
  } catch (err) {
    const fallback = `${activeBiz.name} වෙතින් ස්තූතියි! ඔබේ පණිවිඩය අප වෙත ලැබුණා. අපේ නියෝජිතයෙක් ඉක්මනින් සම්බන්ධ වනු ඇත.`;
    db.addChatMessage(id, 'ai', fallback, name, id, activeBiz.id);
    res.json({ ok: true, reply: fallback });
  }
  } catch (outerErr) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: outerErr && outerErr.message ? outerErr.message : 'Internal server error' });
  }
});

// ─── 📢 Spintax Parser & Dynamic Variable Interpolation ─────────────────────
function parseSpintax(text) {
  if (!text || typeof text !== 'string') return text || '';
  const spintaxRegex = /\{([^{}]+)\}/g;
  let matches;
  while ((matches = spintaxRegex.exec(text)) !== null) {
    const choices = matches[1].split('|');
    const randomChoice = choices[Math.floor(Math.random() * choices.length)];
    text = text.replace(matches[0], randomChoice);
    spintaxRegex.lastIndex = 0;
  }
  return text;
}

function interpolateBroadcastTemplate(template, contact = {}) {
  let res = parseSpintax(template || '');
  for (const [key, val] of Object.entries(contact)) {
    const reg = new RegExp(`\\{\\{${key}\\}\\}`, 'gi');
    res = res.replace(reg, val || '');
  }
  return res;
}

function resolveBroadcastTargets(bId, contacts) {
  if (Array.isArray(contacts) && contacts.length > 0) {
    return contacts.map(c => ({
      name: c.name || 'Customer',
      phone: String(c.phone || c.mobile || '').replace(/\D/g, ''),
      city: c.city || c.address || '',
      var1: c.var1 || ''
    })).filter(c => c.phone.length >= 9);
  }
  const chats = db.getChats(bId);
  const seen = new Set();
  const list = [];
  for (const c of chats) {
    const clean = String(c.customerPhone || '').replace(/\D/g, '');
    if (clean.length >= 9 && !seen.has(clean)) {
      seen.add(clean);
      list.push({ name: c.customerName || 'Customer', phone: clean, city: '' });
    }
  }
  return list;
}

async function executeBroadcastCampaign(broadcast) {
  const bId = broadcast.businessId || db.getActiveBusiness().id;
  const targetContacts = resolveBroadcastTargets(bId, broadcast.contacts);
  const targetAccId = broadcast.accountId || null;
  const minS = Math.max(1, Number(broadcast.minDelay) || 8);
  const maxS = Math.max(minS, Number(broadcast.maxDelay) || 22);

  broadcast.status = 'In Progress';
  broadcast.targetCount = targetContacts.length;
  db.save();

  if ((!broadcast.message && !broadcast.imageUrl) || targetContacts.length === 0) {
    broadcast.status = 'Completed';
    db.save();
    return;
  }

  let sent = 0;
  let failed = 0;
  for (const recipient of targetContacts) {
    try {
      const personalizedText = interpolateBroadcastTemplate(broadcast.message || '', recipient);
      const tenantMetaCfg = db.getTenantSettings(bId)?.metaCloudApi || (!bId || bId === 'weddingarts' ? db.getSettings()?.metaCloudApi : null);
      let sendRes = null;
      if (broadcast.metaTemplateName && tenantMetaCfg && tenantMetaCfg.enabled && tenantMetaCfg.phoneNumberId && tenantMetaCfg.token) {
        sendRes = await waEngine.sendMetaCloudTemplate(recipient.phone, {
          templateName: broadcast.metaTemplateName,
          languageCode: broadcast.metaTemplateLang || 'en_US',
          bodyParameters: recipient.name ? [recipient.name] : [],
          headerImageUrl: broadcast.imageUrl || ''
        }, tenantMetaCfg);
      } else {
        sendRes = broadcast.imageUrl
          ? await waEngine.sendImageMessage(recipient.phone, broadcast.imageUrl, targetAccId, personalizedText, { businessId: bId })
          : await waEngine.sendTextMessage(recipient.phone, personalizedText, targetAccId, { businessId: bId });
      }
      if (sendRes && sendRes.ok) {
        sent++;
        db.addChatMessage(recipient.phone, 'ai', personalizedText || '📷 [Broadcast Image]', recipient.name, recipient.phone, bId, {
          accountId: targetAccId || undefined
        });
      } else {
        failed++;
      }
    } catch (_) {
      failed++;
    }
    const delaySec = Math.floor(Math.random() * (maxS - minS + 1)) + minS;
    await new Promise(r => setTimeout(r, delaySec * 1000));
  }

  broadcast.status = 'Completed';
  broadcast.sentCount = sent;
  broadcast.failedCount = failed;
  db.save();
  console.log(`[broadcast] 📢 Completed campaign "${broadcast.title}" (${bId}): ${sent} sent, ${failed} failed.`);
}

const broadcastSchedulerTimer = setInterval(() => {
  try {
    const due = db.getDueScheduledBroadcasts(Date.now());
    for (const bc of due) {
      executeBroadcastCampaign(bc).catch(() => {});
    }
  } catch (_) {}
}, 30 * 1000);
if (broadcastSchedulerTimer.unref) broadcastSchedulerTimer.unref();

// ─── Safe Broadcast Campaigns with Anti-Ban Spintax, Scheduling & Human Delays ─
app.get('/api/broadcasts', requireSessionAuth, (req, res) => {
  const isTenant = isTenantReq(req);
  const bId = resolveReqBusinessId(req);
  res.json({
    ok: true,
    broadcasts: db.getBroadcasts(isTenant ? bId : null)
  });
});

app.post('/api/broadcasts', requireSessionAuth, async (req, res) => {
  try {
  const isTenant = isTenantReq(req);
  const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
  const targetBiz = db.getBusiness(bId) || db.getActiveBusiness();
  const targetAccId = isTenant ? ('wa_' + bId) : (req.body.accountId || null);
  const { title, message, contacts, imageUrl, scheduledAt, minDelay = 8, maxDelay = 22 } = req.body || {};

  const targetContacts = resolveBroadcastTargets(bId, contacts);
  const schedTs = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  const isFutureScheduled = !isNaN(schedTs) && schedTs > Date.now() + 15000;

  const broadcast = db.addBroadcast({
    title: title || 'Marketing Campaign',
    message: message || '',
    imageUrl: imageUrl || null,
    accountId: targetAccId,
    contacts: Array.isArray(contacts) ? targetContacts : null,
    minDelay,
    maxDelay,
    scheduledAt: isFutureScheduled ? new Date(schedTs).toISOString() : null,
    targetAudience: req.body?.targetAudience || (Array.isArray(contacts) ? 'Custom Upload List' : 'All Customers'),
    targetCount: targetContacts.length,
    status: isFutureScheduled ? 'Scheduled' : 'In Progress',
    sentCount: 0,
    failedCount: 0,
    businessId: targetBiz.id
  });

  if (!isFutureScheduled && (message || imageUrl) && targetContacts.length > 0) {
    executeBroadcastCampaign(broadcast).catch(() => {});
  }

  res.json({ ok: true, broadcast });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

// ─── 🧪 A/B Testing for Auto-Replies ────────────────────────────────────────────
app.get('/api/ab-tests', requireSessionAuth, (req, res) => {
  try {
    const bId = resolveReqBusinessId(req);
    const isAdmin = isAdminReq(req);
    const tests = typeof db.getAbTests === 'function' ? db.getAbTests(isAdmin ? null : bId) : [];
    res.json({ ok: true, tests: Array.isArray(tests) ? tests : [] });
  } catch (err) {
    console.error('[api/ab-tests] Error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/ab-tests', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const { businessId: _ignored, ...safeBody } = req.body || {};
  const test = db.createAbTest({ ...safeBody, businessId: bId });
  res.json({ ok: true, test });
});

app.get('/api/ab-tests/:id', requireSessionAuth, (req, res) => {
  const test = db.getAbTest(req.params.id);
  if (!test) return res.status(404).json({ ok: false, error: 'Test not found' });
  if (!isOwnedByCaller(req, test)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  res.json({ ok: true, test });
});

app.patch('/api/ab-tests/:id', requireSessionAuth, (req, res) => {
  const existing = db.getAbTest(req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Test not found' });
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  const { businessId: _ignored, id: _ignoredId, ...safeUpdates } = req.body || {};
  const test = db.updateAbTest(req.params.id, safeUpdates);
  res.json({ ok: true, test });
});

app.delete('/api/ab-tests/:id', requireSessionAuth, (req, res) => {
  const existing = db.getAbTest(req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Test not found' });
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  db.deleteAbTest(req.params.id);
  res.json({ ok: true });
});

app.get('/api/ab-tests/:id/stats', requireSessionAuth, (req, res) => {
  const existing = db.getAbTest(req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Test not found' });
  if (!isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  const stats = db.getAbTestStats(req.params.id);
  res.json({ ok: true, stats });
});

	// ─── 📈 Campaign Optimizer ──────────────────────────────────────────────────────
app.get('/api/campaign/optimal-times', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const times = db.getOptimalBroadcastTimes(bId);
  res.json({ ok: true, optimalTimes: times });
});

app.post('/api/campaign/analyze', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const times = db.analyzeEngagementPatterns(bId);
  res.json({ ok: true, optimalTimes: times });
});

app.post('/api/campaign/record-performance', requireSessionAuth, (req, res) => {
  const { broadcastId, metrics } = req.body;
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  if (!broadcastId || !metrics) {
    return res.status(400).json({ ok: false, error: 'broadcastId and metrics required' });
  }
  db.recordBroadcastPerformance(bId, broadcastId, metrics);
  res.json({ ok: true });
});

	// ─── 🌐 Meta Official WhatsApp Cloud API Webhooks ─────────────────────────────
app.get('/api/webhook/meta', (req, res) => {
  const mode = req.metaWebhookQuery?.mode || req.query['hub.mode'];
  const token = String(req.metaWebhookQuery?.verifyToken || req.query['hub.verify_token'] || '').trim();
  const challenge = req.metaWebhookQuery?.challenge || req.query['hub.challenge'];
  const settings = db.getSettings();
  const validTokens = new Set([
    settings?.metaCloudApi?.verifyToken,
    process.env.META_VERIFY_TOKEN
  ].filter(v => typeof v === 'string' && v.trim().length > 0).map(v => v.trim()));

  for (const biz of (db.getAllBusinesses() || [])) {
    const tTok = db.getTenantSettings(biz.id)?.metaCloudApi?.verifyToken;
    if (typeof tTok === 'string' && tTok.trim().length > 0) {
      validTokens.add(tTok.trim());
    }
  }

  if (mode === 'subscribe' && token && validTokens.has(token)) {
    console.log('[meta-webhook] ✅ Meta Webhook verified successfully!');
    return res.type('text/plain').status(200).send(String(challenge || ''));
  }
  return res.sendStatus(403);
});

	// ─── 🌐 Meta Official WhatsApp Cloud API Webhooks (POST) ─────────────────────────
app.post('/api/webhook/meta', async (req, res) => {
  try {
    const body = req.body;
    if (body && body.object === 'whatsapp_business_account') {
      const entry = body.entry?.[0];
      const changes = entry?.changes?.[0];
      const value = changes?.value;
      const message = value?.messages?.[0];

      if (message) {
        const from = message.from;
        const customerName = value?.contacts?.[0]?.profile?.name || 'Customer';
        const incomingPhoneId = String(value?.metadata?.phone_number_id || '').trim();
        const displayNum = String(value?.metadata?.display_phone_number || '').replace(/\D/g, '');
        const allBiz = db.getAllBusinesses();
        const targetBiz =
          (incomingPhoneId && allBiz.find(b => String(db.getTenantSettings(b.id)?.metaCloudApi?.phoneNumberId || '').trim() === incomingPhoneId)) ||
          (displayNum && allBiz.find(b => {
            const bp = String(b.whatsappPhone || b.phone || '').replace(/\D/g, '');
            return bp && displayNum.slice(-9) === bp.slice(-9);
          })) ||
          db.getActiveBusiness();

        const existingChat = db.getChat(from, targetBiz.id);
        const settings = db.getTenantSettings(targetBiz.id) || db.getSettings();
        const metaCfg = (settings && settings.metaCloudApi) || db.getSettings()?.metaCloudApi;
        const appSecret = (metaCfg && metaCfg.appSecret) || process.env.META_APP_SECRET;
        if (appSecret) {
          const sigHeader = String(req.headers['x-hub-signature-256'] || '');
          const expectedSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(req.rawBody || '').digest('hex');
          const sigA = Buffer.from(sigHeader);
          const sigB = Buffer.from(expectedSig);
          if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
            return res.status(403).json({ ok: false, error: 'Invalid Meta webhook signature' });
          }
        } else if (process.env.NODE_ENV === 'production' && !isAdminReq(req) && !isTenantReq(req)) {
          return res.status(401).json({ ok: false, error: 'META_APP_SECRET is required in production' });
        }

        if (message.id && metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
          waEngine.sendMetaCloudMarkRead(message.id, metaCfg).catch(() => {});
        }

        const accId = 'wa_' + targetBiz.id;
        const tenantKeys = collectTenantGeminiKeys(settings, targetBiz);
        const btnReplyId = message?.interactive?.button_reply?.id || '';
        const matchedQuickBtn = btnReplyId && Array.isArray(settings.agentQuickButtons)
          ? settings.agentQuickButtons.find(b => b && b.id === btnReplyId)
          : null;
        let extractedText =
          message?.text?.body ||
          (matchedQuickBtn && matchedQuickBtn.action ? matchedQuickBtn.action : '') ||
          message?.interactive?.button_reply?.title ||
          message?.interactive?.list_reply?.title ||
          message?.button?.text ||
          message?.image?.caption ||
          '';

        const extraMsgData = { accountId: accId, channel: 'meta_cloud' };
        const rawCaption = message?.image?.caption || '';
        let inboundAudioBase64 = null;
        let inboundAudioMime = 'audio/ogg';
        const isVoiceNote = message.type === 'audio';

        if (message.type === 'image' && message.image?.id && metaCfg?.token) {
          const dl = await waEngine.downloadMetaCloudMedia(message.image.id, metaCfg);
          if (dl.ok && dl.buffer) {
            const savedImg = await mediaStore.saveMedia(dl.buffer, dl.mimeType || 'image/jpeg', {
              source: 'meta_img_in',
              businessId: targetBiz.id,
              phone: from
            }).catch(() => null);
            if (savedImg && savedImg.ok && savedImg.url) {
              extraMsgData.mediaUrl = savedImg.url;
            } else {
              extraMsgData.imageBase64 = dl.buffer.toString('base64');
            }
            extraMsgData.imageMimeType = dl.mimeType || 'image/jpeg';
            const vis = await analyzeImageBuffer(dl.buffer, dl.mimeType, rawCaption, targetBiz.name, tenantKeys);
            if (vis && vis.imageDescription) {
              extraMsgData.visionSummary = vis.isBankSlip
                ? `Bank Slip Verified (${vis.amount || 'Amount N/A'})`
                : vis.imageDescription;
              extractedText = `[📷 Image Content: ${vis.imageDescription}]${rawCaption ? `\nCustomer Caption: ${rawCaption}` : ''}`;
              if (vis.isBankSlip) {
                const custDigits = String(from || '').replace(/\D/g, '').slice(-9);
                const pendingOrd = (db.getOrders(targetBiz.id) || []).find(o =>
                  o && custDigits && String(o.customerPhone || '').replace(/\D/g, '').slice(-9) === custDigits &&
                  !['Delivered', 'Cancelled'].includes(o.status)
                );
                if (pendingOrd) {
                  pendingOrd.slipVerified = true;
                  pendingOrd.slipSummary = `${vis.bankName || 'Bank'} Rs. ${vis.amount || 0} (Ref: ${vis.referenceNumber || 'N/A'})`;
                  db.save();
                }
                sendWebPushNotification(db, targetBiz.id, {
                  title: `🧾 Bank Slip Received — ${customerName}`,
                  body: `${vis.bankName || 'Bank'} Rs. ${vis.amount || 0} (${targetBiz.name})`,
                  tag: `slip-${from}`,
                  url: '/portal'
                }).catch(() => {});
              }
            } else if (!extractedText) {
              extractedText = '[📷 Customer Sent Image]';
            }
          }
        } else if (message.type === 'document' && message.document?.id && metaCfg?.token) {
          const dl = await waEngine.downloadMetaCloudMedia(message.document.id, metaCfg);
          if (dl.ok && dl.buffer) {
            const docFileName = message.document.filename || 'Document.pdf';
            const docCaption = message.document.caption || '';
            const docRes = await analyzeDocumentBuffer(dl.buffer, dl.mimeType || message.document.mime_type || 'application/pdf', docFileName, docCaption, targetBiz.name, tenantKeys);
            if (docRes && docRes.summary) {
              extraMsgData.visionSummary = docRes.isBankSlip ? `PDF Bank Slip (Rs. ${docRes.amount || 'N/A'})` : docRes.summary;
              extractedText = `[📄 Document "${docFileName}": ${docRes.summary}]${docCaption ? `\nCaption: ${docCaption}` : ''}`;
              if (docRes.isBankSlip) {
                sendWebPushNotification(db, targetBiz.id, {
                  title: `🧾 PDF Bank Receipt — ${customerName}`,
                  body: `Rs. ${docRes.amount || 0} (${docFileName})`,
                  tag: `pdf-slip-${from}`,
                  url: '/portal'
                }).catch(() => {});
              }
            } else if (!extractedText) {
              extractedText = `[📄 Customer Sent Document: ${docFileName}]`;
            }
          }
        } else if (isVoiceNote && message.audio?.id && metaCfg?.token) {
          const dl = await waEngine.downloadMetaCloudMedia(message.audio.id, metaCfg);
          if (dl.ok && dl.buffer) {
            inboundAudioBase64 = dl.buffer.toString('base64');
            inboundAudioMime = dl.mimeType || 'audio/ogg';
            const savedInVoice = await mediaStore.saveMedia(dl.buffer, inboundAudioMime, {
              source: 'meta_voice_in',
              businessId: targetBiz.id,
              phone: from
            }).catch(() => null);
            if (savedInVoice && savedInVoice.ok && savedInVoice.url) {
              extraMsgData.mediaUrl = savedInVoice.url;
            } else {
              extraMsgData.audioBase64 = inboundAudioBase64;
            }
            extraMsgData.mimeType = inboundAudioMime;
            const transcript = await transcribeAudioBuffer(dl.buffer, inboundAudioMime, tenantKeys[0] || null);
            extractedText = transcript || '[Voice Note Received]';
          }
        }

        if (extractedText || inboundAudioBase64) {
          console.log(`[meta-webhook] 📩 Incoming Meta WhatsApp (${targetBiz.name}) from +${from}: "${String(extractedText || '[Audio]').slice(0, 80)}"`);
          const savedIn = db.addChatMessage(from, 'customer', extractedText || '[Voice Note Received]', customerName, from, targetBiz.id, extraMsgData);

          const isMuted = existingChat && existingChat.aiMuted && Date.now() < (existingChat.aiMuteUntil || Infinity);
          if (!isMuted) {
            const history = ((savedIn && savedIn.chat && savedIn.chat.messages) || [])
              .slice(0, -1)
              .slice(-4)
              .map(m => ({
                role: m.sender === 'customer' ? 'user' : 'model',
                parts: [{ text: m.text }]
              }));

            const voiceMode = settings.voiceReplyMode || 'auto';
            const willReplyWithVoice = (voiceMode === 'always') || (voiceMode === 'both') || (voiceMode === 'auto' && isVoiceNote);

            const tempSess = {
              storeName: targetBiz.name,
              businessId: targetBiz.id,
              business: targetBiz,
              customerName,
              customerPhone: from,
              apiKey: tenantKeys[0] || '',
              apiKeys: tenantKeys,
              dataset: targetBiz.dataset,
              isWhatsApp: true,
              isVoiceCall: false,
              isCustomerImage: message.type === 'image',
              isCustomerVoiceNote: isVoiceNote,
              willReplyWithVoice,
              audioBase64: (!extractedText || extractedText === '[Voice Note Received]') ? inboundAudioBase64 : null,
              audioMimeType: inboundAudioMime,
              rawCaption,
              history
            };

            const rawReply = await getGeminiReply(extractedText || 'Please reply to customer voice note', tempSess);
            if (rawReply) {
              checkForOrderTag(rawReply, tempSess, from);
              const photoMatch = waEngine.matchProductsForMessage({
                businessId: targetBiz.id,
                customerText: extractedText,
                aiReply: rawReply,
                isImage: message.type === 'image',
                rawCaption
              });
              const aiReply = photoMatch.cleanedReply;

              for (const prod of photoMatch.matchedProducts) {
                const allImages = (Array.isArray(prod.images) && prod.images.length > 0)
                  ? prod.images.filter(Boolean)
                  : [prod.imageUrl].filter(Boolean);
                for (let i = 0; i < allImages.length; i++) {
                  const cap = i === 0 ? `📸 *${prod.name}* - Rs. ${Number(prod.price || 0).toLocaleString()}` : `📸 *${prod.name}* (${i + 1}/${allImages.length})`;
                  await waEngine.sendImageMessage(from, allImages[i], accId, cap, { businessId: targetBiz.id });
                }
                db.addChatMessage(from, 'ai', `📷 [Product Photos (${allImages.length}): ${prod.name}]`, customerName, from, targetBiz.id, {
                  accountId: accId,
                  channel: 'meta_cloud',
                  productId: prod.id
                });
              }

              if (aiReply) {
                let voiceSent = false;
                if (willReplyWithVoice && metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
                  try {
                    const preferredVoice = settings.voiceProfile || targetBiz.voice || VOICE_NAME;
                    const detectedReplyLang = LanguageDetectionEngine.detectLanguage(aiReply, []);
                    const ttsRes = await synthesizeVoiceAudio(aiReply, preferredVoice, tenantKeys.length ? tenantKeys : null, settings, detectedReplyLang);
                    if (ttsRes && ttsRes.audioBase64) {
                      const voiceBuf = Buffer.from(ttsRes.audioBase64, 'base64');
                      const audioSend = await waEngine.sendMetaCloudAudio(from, voiceBuf, ttsRes.mimeType, metaCfg);
                      if (audioSend && audioSend.ok) {
                        voiceSent = true;
                        const outBuf = audioSend.preparedBuffer || voiceBuf;
                        const outMime = audioSend.mimeType || 'audio/ogg; codecs=opus';
                        const savedOutVoice = await mediaStore.saveMedia(outBuf, outMime, {
                          source: 'meta_voice_out',
                          businessId: targetBiz.id,
                          phone: from
                        }).catch(() => null);
                        db.addChatMessage(from, 'ai', `🎙️ ${aiReply}`, customerName, from, targetBiz.id, {
                          accountId: accId,
                          channel: 'meta_cloud',
                          ...(savedOutVoice && savedOutVoice.ok && savedOutVoice.url
                            ? { mediaUrl: savedOutVoice.url }
                            : { audioBase64: outBuf.toString('base64') }),
                          mimeType: outMime
                        });
                      }
                    }
                  } catch (ttsErr) {
                    console.warn('[meta-webhook] Voice reply error:', ttsErr?.message || ttsErr);
                  }
                }

                if (!voiceSent || voiceMode === 'both') {
                  if (metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
                    const quickBtns = waEngine.resolveAgentQuickButtons(settings);
                    if (quickBtns.length > 0) {
                      await waEngine.sendMetaCloudInteractiveMessage(from, aiReply, quickBtns, metaCfg);
                    } else {
                      await waEngine.sendMetaCloudMessage(from, aiReply, metaCfg);
                    }
                  } else {
                    await waEngine.sendTextMessage(from, aiReply, accId, { businessId: targetBiz.id });
                  }
                  db.addChatMessage(from, 'ai', aiReply, customerName, from, targetBiz.id, {
                    accountId: accId,
                    channel: 'meta_cloud'
                  });
                }
              }
            }
          }
        }
      }
    } else if (body && (body.object === 'page' || body.object === 'instagram')) {
      const channelName = body.object === 'instagram' ? 'instagram' : 'messenger';
      const entry = body.entry?.[0];
      const msgEvt = entry?.messaging?.[0];
      const senderId = msgEvt?.sender?.id;
      const recipientId = msgEvt?.recipient?.id;
      const allBiz = db.getAllBusinesses();
      const explicitMatchedBiz = allBiz.find(b => {
        const ts = db.getTenantSettings(b.id) || {};
        const mo = ts.metaOmnichannel || {};
        return recipientId && (mo.pageId === recipientId || mo.igAccountId === recipientId);
      });
      const matchedBiz = explicitMatchedBiz || db.getActiveBusiness();
      const matchedSettings = db.getTenantSettings(matchedBiz.id) || db.getSettings();
      const appSecret = (matchedSettings?.metaOmnichannel?.appSecret) || (matchedSettings?.metaCloudApi?.appSecret) || process.env.META_APP_SECRET || (db.getSettings()?.metaCloudApi?.appSecret);
      if (appSecret) {
        const sigHeader = String(req.headers['x-hub-signature-256'] || '');
        const expectedSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(req.rawBody || '').digest('hex');
        const sigA = Buffer.from(sigHeader);
        const sigB = Buffer.from(expectedSig);
        if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
          console.warn('[meta-webhook] Invalid signature on Messenger/Instagram branch');
          return res.status(403).json({ ok: false, error: 'Invalid Meta webhook signature' });
        }
      } else if ((process.env.NODE_ENV === 'production' || !explicitMatchedBiz) && !isAdminReq(req) && !isTenantReq(req)) {
        return res.status(401).json({ ok: false, error: 'Configure META_APP_SECRET or bind recipient Page/IG ID in Omnichannel settings.' });
      }

      const attachments = Array.isArray(msgEvt?.message?.attachments) ? msgEvt.message.attachments : [];
      let incomingText = msgEvt?.message?.text || '';
      if (senderId && (incomingText || attachments.length > 0) && !msgEvt?.message?.is_echo) {
        const settings = matchedSettings;
        const moCfg = settings.metaOmnichannel || {};
        const chatKey = `${channelName}_${senderId}`;
        const extraMsgData = { accountId: 'wa_' + matchedBiz.id, channel: channelName };
        let hasImageAttachment = false;
        const rawCaption = incomingText;

        // SSRF Protection: Validate attachment URLs before fetching
          function validateAttachmentUrl(url) {
            if (!url || typeof url !== 'string') return false;
            if (!url.startsWith('https://')) return false;

            try {
              const parsed = new URL(url);
              const hostname = parsed.hostname.toLowerCase();

              // Reject localhost, loopback, and RFC-1918 private addresses
              if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '0.0.0.0') {
                return false;
              }

              // Check for private IP ranges (RFC-1918)
              const ipv4 = parsed.hostname.split('.').map(Number);
              if (ipv4.length === 4 && ipv4.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
                if (ipv4[0] === 10) return false;
                if (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) return false;
                if (ipv4[0] === 192 && ipv4[1] === 168) return false;
                if (ipv4[0] === 169 && ipv4[1] === 254) return false;
              }

              // Allowlist Meta CDN domains
              const allowedDomains = [
                'graph.facebook.com',
                'fbcdn.net',
                'fbsbx.com',
                'cdninstagram.com',
                'instagram.com',
                'whatsapp.net',
                'whatsapp.com',
                'mmg.whatsapp.net'
              ];

              return allowedDomains.some(domain => hostname === domain || hostname.endsWith('.' + domain));
            } catch (e) {
              return false;
            }
          }

          for (const att of attachments) {
            const attUrl = att?.payload?.url;
            if (!attUrl || !validateAttachmentUrl(attUrl)) {
              console.warn(`[meta-webhook] Blocked suspicious attachment URL: ${attUrl}`);
              continue;
            }
            try {
              const dlRes = await fetch(attUrl, { signal: AbortSignal.timeout(10000) });
              if (!dlRes.ok) continue;
              const buf = Buffer.from(await dlRes.arrayBuffer());
              const mime = (dlRes.headers.get('content-type') || (att.type === 'audio' ? 'audio/mp4' : 'image/jpeg')).split(';')[0].trim();
              const savedMedia = await mediaStore.saveMedia(buf, mime, { source: `${channelName}_in`, businessId: matchedBiz.id, senderId }).catch(() => null);
              if (savedMedia && savedMedia.url) extraMsgData.mediaUrl = savedMedia.url;
            if (att.type === 'image') {
              hasImageAttachment = true;
              extraMsgData.imageMimeType = mime;
              const vis = await analyzeImageBuffer(buf, mime, rawCaption, matchedBiz.name, collectTenantGeminiKeys(settings, matchedBiz));
              if (vis && vis.imageDescription) {
                extraMsgData.visionSummary = vis.imageDescription;
                incomingText = `[📷 Image Content: ${vis.imageDescription}]${rawCaption ? `\nCustomer Caption: ${rawCaption}` : ''}`;
              } else if (!incomingText) {
                incomingText = '📷 [Customer Sent an Image]';
              }
            } else if (att.type === 'audio') {
              extraMsgData.mimeType = mime;
              const transcript = await transcribeAudioBuffer(buf, mime);
              if (transcript) {
                incomingText = `🎤 ${transcript}`;
              } else if (!incomingText) {
                incomingText = '🎤 [Customer Voice Message]';
              }
            }
          } catch (_) {}
        }

        if (incomingText) {
          const savedIn = db.addChatMessage(chatKey, 'customer', incomingText, `${channelName === 'instagram' ? 'IG' : 'FB'} User ${String(senderId).slice(-4)}`, senderId, matchedBiz.id, extraMsgData);
          const isMuted = savedIn?.chat?.aiMuted && Date.now() < (savedIn.chat.aiMuteUntil || 0);
          if (!isMuted) {
            const history = (savedIn?.chat?.messages || []).slice(0, -1).slice(-4).map(m => ({
              role: m.sender === 'customer' ? 'user' : 'model',
              parts: [{ text: m.text }]
            }));
            const rawReply = await getGeminiReply(incomingText, {
              storeName: matchedBiz.name,
              businessId: matchedBiz.id,
              business: matchedBiz,
              customerName: 'Customer',
              customerPhone: chatKey,
              dataset: matchedBiz.dataset,
              isWhatsApp: false,
              isVoiceCall: false,
              isCustomerImage: hasImageAttachment,
              rawCaption,
              history
            });
            if (rawReply) {
              const photoMatch = waEngine.matchProductsForMessage({
                businessId: matchedBiz.id,
                customerText: incomingText,
                aiReply: rawReply,
                isImage: hasImageAttachment,
                rawCaption
              });
              const aiReply = photoMatch.cleanedReply;
              for (const prod of photoMatch.matchedProducts) {
                const imgs = (Array.isArray(prod.images) && prod.images.length > 0) ? prod.images.filter(Boolean) : [prod.imageUrl].filter(Boolean);
                for (const imgSrc of imgs.slice(0, 3)) {
                  let pubUrl = imgSrc;
                  if (imgSrc.startsWith('/api/media/')) {
                    pubUrl = `${CALL_SERVER_URL.replace(/\/+$/, '')}${imgSrc}`;
                  } else if (imgSrc.startsWith('data:')) {
                    const up = await mediaStore.saveMedia(imgSrc, 'image/jpeg', { source: `${channelName}_prod`, businessId: matchedBiz.id }).catch(() => null);
                    if (up && up.url) pubUrl = up.url.startsWith('http') ? up.url : `${CALL_SERVER_URL.replace(/\/+$/, '')}${up.url}`;
                  }
                  if (moCfg.enabled && moCfg.pageAccessToken && /^https?:\/\//i.test(pubUrl)) {
                    await commerce.sendMetaSocialImage(senderId, pubUrl, moCfg.pageAccessToken);
                  }
                }
                db.addChatMessage(chatKey, 'ai', `📷 [Product Photos (${imgs.length}): ${prod.name}]`, 'Customer', senderId, matchedBiz.id, {
                  accountId: 'wa_' + matchedBiz.id,
                  channel: channelName,
                  productId: prod.id
                });
              }
              if (aiReply) {
                if (moCfg.enabled && moCfg.pageAccessToken) {
                  await commerce.sendMetaSocialMessage(senderId, aiReply, moCfg.pageAccessToken);
                }
                db.addChatMessage(chatKey, 'ai', aiReply, 'Customer', senderId, matchedBiz.id, {
                  accountId: 'wa_' + matchedBiz.id,
                  channel: channelName
                });
              }
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('[meta-webhook] Processing error:', err.message);
  }
  res.sendStatus(200);
});

function buildMetaCloudClientResponse(req, settingsObj) {
  const maskedSettings = maskSettingsForClient(settingsObj || {});
  const meta = maskedSettings.metaCloudApi && typeof maskedSettings.metaCloudApi === 'object' ? maskedSettings.metaCloudApi : {};
  const hasSecrets = maskedSettings._hasSecrets || {};
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('host') || 'omnisixai.onrender.com';
  return {
    enabled: Boolean(meta.enabled),
    phoneNumberId: String(meta.phoneNumberId || ''),
    wabaId: String(meta.wabaId || ''),
    verifyToken: String(meta.verifyToken || 'omnisix_meta_verify_2026'),
    token: String(meta.token || ''),
    appSecret: String(meta.appSecret || ''),
    hasToken: Boolean(hasSecrets['metaCloudApi.token']),
    hasAppSecret: Boolean(hasSecrets['metaCloudApi.appSecret']),
    verifiedInfo: meta.verifiedInfo || null,
    lastTestedAt: meta.lastTestedAt || null,
    webhookUrl: `${proto}://${host}/api/webhook/meta`,
    graphVersion: 'v22.0'
  };
}

function checkMetaCloudManageRole(req, res) {
  if (req.staffUser) {
    const role = String(req.staffUser.role || '').toLowerCase();
    if (!['admin', 'owner', 'superadmin', 'manager'].includes(role)) {
      res.status(403).json({ ok: false, error: 'Forbidden: Admin/Manager role required.' });
      return false;
    }
  }
  return true;
}

app.get('/api/meta-cloud/config', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const settings = bId ? db.getTenantSettings(bId) : db.getSettings();
  res.json({ ok: true, businessId: bId || null, config: buildMetaCloudClientResponse(req, settings) });
});

app.post('/api/meta-cloud/config', requireSessionAuth, async (req, res) => {
  if (!checkMetaCloudManageRole(req, res)) return;
  try {
    const bId = resolveReqBusinessId(req);
    const activeBiz = db.getActiveBusiness();
    const body = req.body || {};
    const incomingMeta = {
      enabled: body.enabled !== false,
      phoneNumberId: String(body.phoneNumberId || '').trim(),
      wabaId: String(body.wabaId || '').trim(),
      verifyToken: String(body.verifyToken || '').trim() || 'omnisix_meta_verify_2026'
    };
    if (Object.prototype.hasOwnProperty.call(body, 'token')) {
      incomingMeta.token = String(body.token || '').trim();
    }
    if (Object.prototype.hasOwnProperty.call(body, 'appSecret')) {
      incomingMeta.appSecret = String(body.appSecret || '').trim();
    }

    const rawExisting = bId ? db.getRawTenantSettings(bId) : db.getRawSettings();
    const cleanUpdates = sanitizeSettingsUpdate({ metaCloudApi: incomingMeta }, rawExisting);
    let saved = bId ? db.updateTenantSettings(bId, cleanUpdates) : db.updateSettings(cleanUpdates);
    if (bId && activeBiz && activeBiz.id === bId) {
      db.updateSettings(cleanUpdates);
    } else if (!bId && activeBiz && activeBiz.id) {
      db.updateTenantSettings(activeBiz.id, cleanUpdates);
    }

    let verification = null;
    const decMeta = saved?.metaCloudApi || {};
    if (body.verifyNow !== false && decMeta.phoneNumberId && decMeta.token) {
      verification = await waEngine.verifyMetaCloudConnection(decMeta);
      const rawAfter = bId ? db.getRawTenantSettings(bId) : db.getRawSettings();
      const verifiedUpdates = sanitizeSettingsUpdate({
        metaCloudApi: {
          ...incomingMeta,
          lastTestedAt: new Date().toISOString(),
          verifiedInfo: verification.ok ? {
            displayPhoneNumber: verification.displayPhoneNumber || '',
            verifiedName: verification.verifiedName || '',
            qualityRating: verification.qualityRating || '',
            nameStatus: verification.nameStatus || ''
          } : null
        }
      }, rawAfter);
      saved = bId ? db.updateTenantSettings(bId, verifiedUpdates) : db.updateSettings(verifiedUpdates);
      if (bId && activeBiz && activeBiz.id === bId) {
        db.updateSettings(verifiedUpdates);
      } else if (!bId && activeBiz && activeBiz.id) {
        db.updateTenantSettings(activeBiz.id, verifiedUpdates);
      }
    }

    res.json({
      ok: true,
      config: buildMetaCloudClientResponse(req, saved),
      verification
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to save Meta Cloud API config' });
  }
});

app.post('/api/meta-cloud/test-connection', requireSessionAuth, async (req, res) => {
  if (!checkMetaCloudManageRole(req, res)) return;
  try {
    const bId = resolveReqBusinessId(req);
    const activeBiz = db.getActiveBusiness();
    const settings = bId ? db.getTenantSettings(bId) : db.getSettings();
    const storedMeta = settings?.metaCloudApi || {};
    const body = req.body || {};
    const candidateToken = String(body.token || '').trim();
    const cfg = {
      phoneNumberId: String(body.phoneNumberId || storedMeta.phoneNumberId || '').trim(),
      token: (candidateToken && !candidateToken.includes('••••')) ? candidateToken : String(storedMeta.token || '').trim()
    };
    const verification = await waEngine.verifyMetaCloudConnection(cfg);

    if (verification.ok && storedMeta.phoneNumberId) {
      const rawExisting = bId ? db.getRawTenantSettings(bId) : db.getRawSettings();
      const verifiedUpdates = sanitizeSettingsUpdate({
        metaCloudApi: {
          lastTestedAt: new Date().toISOString(),
          verifiedInfo: {
            displayPhoneNumber: verification.displayPhoneNumber || '',
            verifiedName: verification.verifiedName || '',
            qualityRating: verification.qualityRating || '',
            nameStatus: verification.nameStatus || ''
          }
        }
      }, rawExisting);
      if (bId) db.updateTenantSettings(bId, verifiedUpdates);
      else db.updateSettings(verifiedUpdates);
      if (bId && activeBiz && activeBiz.id === bId) db.updateSettings(verifiedUpdates);
    }

    res.json({ ok: Boolean(verification.ok), verification });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Meta Cloud connection test failed' });
  }
});

app.post('/api/meta-cloud/send-test', requireSessionAuth, async (req, res) => {
  if (!checkMetaCloudManageRole(req, res)) return;
  try {
    const bId = resolveReqBusinessId(req);
    const settings = bId ? db.getTenantSettings(bId) : db.getSettings();
    const storedMeta = settings?.metaCloudApi || {};
    const body = req.body || {};
    const cleanTo = normalizeTrialPhone(body.toPhone || body.phone || '');
    if (!cleanTo || cleanTo.length < 9) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid recipient WhatsApp number (e.g. 0762107803).' });
    }
    const msgText = String(body.message || '').trim() || '✅ OmniSix AI Official Meta WhatsApp Cloud API test message connected successfully!';
    const candidateToken = String(body.token || '').trim();
    const cfg = {
      phoneNumberId: String(body.phoneNumberId || storedMeta.phoneNumberId || '').trim(),
      token: (candidateToken && !candidateToken.includes('••••')) ? candidateToken : String(storedMeta.token || '').trim()
    };
    const sendRes = await waEngine.sendMetaCloudMessage(cleanTo, msgText, cfg);
    res.status(sendRes.ok ? 200 : 400).json({
      ok: Boolean(sendRes.ok),
      to: cleanTo,
      id: sendRes.id || null,
      provider: sendRes.provider || 'meta_cloud_api',
      error: sendRes.error || null
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Test message failed' });
  }
});

// ─── 👥 Multi-User Staff & Role-Based Access Control (RBAC) ─────────────────
app.get('/api/staff', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const list = (db.getStaff(bId) || []).map(({ password, ...safeMember }) => safeMember);
  res.json({ ok: true, staff: list });
});

app.post('/api/staff/create', requireSessionAuth, (req, res) => {
  try {
    if (req.staffUser && !req.staffUser.isPortalOwner && req.staffUser.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'Forbidden: Store owner or admin role required.' });
    }
    const bId = resolveReqBusinessId(req);
    const { businessId: _ignored, ...safeBody } = req.body || {};
    const assignedBiz = isTenantReq(req) ? bId : (req.body?.businessId || bId);
    const member = db.addStaff({ ...safeBody, businessId: assignedBiz });
    const { password, ...safeMember } = member;
    res.json({ ok: true, member: safeMember });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/staff/delete', requireSessionAuth, (req, res) => {
  try {
    if (req.staffUser && !req.staffUser.isPortalOwner && req.staffUser.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'Forbidden: Store owner or admin role required.' });
    }
    const { id } = req.body || {};
    const bId = resolveReqBusinessId(req);
    const existing = (db.data.staff || []).find(s => s.id === id);
    if (existing && isTenantReq(req) && existing.businessId !== bId) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant staff deletion denied.' });
    }
    db.deleteStaff(id);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/staff/login', staffLoginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase();
  const failInfo = cleanUser ? staffFailureTracker.get(cleanUser) : null;
  if (failInfo && failInfo.lockedUntil > Date.now()) {
    const mins = Math.ceil((failInfo.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ ok: false, error: `Account temporarily locked due to failed logins. Retry in ${mins}m.` });
  }

  const staff = db.authenticateStaff(username, password);
  if (staff) {
    if (cleanUser) staffFailureTracker.delete(cleanUser);
    const token = db.createStaffSession(staff);
    db.logAuditEvent({
      type: 'STAFF_LOGIN_SUCCESS',
      businessId: staff.businessId || null,
      actor: `${staff.name} (${staff.username})`,
      ip: req.ip || '',
      status: 'SUCCESS',
      details: { role: staff.role }
    });
    setAuthCookie(res, req, 'omnisix_staff_token', token, 7 * 24 * 60 * 60);
    res.json({
      ok: true,
      token,
      user: {
        id: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        businessId: staff.businessId
      }
    });
  } else {
    if (cleanUser) {
      const isExpiredLock = failInfo && failInfo.lockedUntil > 0 && failInfo.lockedUntil <= Date.now();
      const nextCount = (isExpiredLock ? 0 : (failInfo?.count || 0)) + 1;
      const lockedUntil = nextCount >= 5 ? Date.now() + 10 * 60 * 1000 : 0;
      recordStaffFailure(cleanUser, nextCount, lockedUntil);
    }
    db.logAuditEvent({
      type: 'STAFF_LOGIN_FAILED',
      actor: cleanUser || 'Unknown',
      ip: req.ip || '',
      status: 'FAILED',
      details: { reason: 'Invalid staff credentials' }
    });
    res.status(401).json({ ok: false, error: 'Invalid staff username or password' });
  }
});

// ─── Multi-Account WhatsApp (Baileys Multi-Device) Endpoints ───────────────
app.get('/api/whatsapp/status', requireSessionAuth, (req, res) => {
  if (isTenantReq(req)) {
    const bId = resolveReqBusinessId(req);
    const tenantAccounts = waEngine.getAccounts(bId);
    const primary = tenantAccounts[0] || {
      id: 'wa_' + bId,
      label: 'Store WhatsApp',
      connected: false,
      phoneNumber: null,
      statusText: 'No account linked yet',
      qrDataUrl: null,
      pairingCode: null,
      hasQr: false
    };
    return res.json({
      ok: true,
      isTenant: true,
      ...primary,
      totalAccounts: tenantAccounts.length,
      accounts: tenantAccounts
    });
  }
  res.json({
    ok: true,
    ...waEngine.getStatus()
  });
});

app.get('/api/whatsapp/accounts', requireSessionAuth, async (req, res) => {
  try {
  if (isTenantReq(req)) {
    const bId = resolveReqBusinessId(req);
    const biz = db.getBusiness(bId) || db.getAllBusinesses().find(b => b.id === bId);
    const bizName = biz ? biz.name : 'Store';

    // Auto-provision tenant WhatsApp primary account if not already created
    await waEngine.getOrCreateTenantAccount(bId, bizName);
    const tenantAccounts = waEngine.getAccounts(bId);

    return res.json({
      ok: true,
      isTenant: true,
      accounts: tenantAccounts.filter(a => a.id !== 'default')
    });
  }

  // Super Admin view:
  const filterBizId = req.headers['x-business-id'];
  let allAccounts = waEngine.getAccounts();
  if (filterBizId && filterBizId !== 'all') {
    allAccounts = allAccounts.filter(a => a.id === 'default' || a.businessId === filterBizId || !a.businessId);
  }

  res.json({
    ok: true,
    accounts: allAccounts
  });
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal server error' });
  }
});

app.post('/api/whatsapp/accounts/add', requireSessionAuth, async (req, res) => {
  try {
    const { label } = req.body;
    let targetBizId = null;

    if (isTenantReq(req)) {
      targetBizId = resolveReqBusinessId(req);
      const biz = db.getBusiness(targetBizId) || db.getAllBusinesses().find(b => b.id === targetBizId);
      const plan = (biz && biz.subscriptionPlan) || 'starter';
      const maxLines = (plan === 'enterprise') ? 5 : ((plan === 'pro') ? 2 : 1);
      const currentAccounts = waEngine.getAccounts(targetBizId);

      if (currentAccounts.length >= maxLines) {
        return res.status(403).json({
          ok: false,
          error: `Your ${plan.toUpperCase()} plan limit is ${maxLines} WhatsApp line(s). Please upgrade your subscription to add additional lines.`
        });
      }
    } else {
      targetBizId = req.headers['x-business-id'] || (db.getActiveBusiness() ? db.getActiveBusiness().id : 'default');
    }

    const session = await waEngine.addAccount(label, targetBizId);
    res.json({
      ok: true,
      account: session.getStatus()
    });
  } catch (err) {
    console.error('Error adding WhatsApp account:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/accounts/:id/pairing-code', requireSessionAuth, async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    let targetId = req.params.id;

    // Verify account belongs to authenticated tenant
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tenantAccounts = waEngine.getAccounts(bId);
      const belongs = tenantAccounts.find(a => a.id === targetId);
      if (!belongs) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant WhatsApp account access denied.' });
      }

      // Trial restriction: Only allow pairing with the registered trial phone number (unless upgraded to paid)
      if (!isAdminReq(req)) {
        const biz = db.getBusiness(bId);
        const hasPaidLic = (db.data.licenses || []).some(l => l.businessId === bId && l.status === 'Active' && l.plan !== 'TRIAL');
        if (!hasPaidLic && biz && biz.trialPhone) {
          const cleanTrialPhone = normalizeTrialPhone(biz.trialPhone);
          const cleanInputPhone = normalizeTrialPhone(phoneNumber);
          if (cleanInputPhone !== cleanTrialPhone) {
            return res.status(403).json({
              ok: false,
              error: 'Free Trial සඳහා ලියාපදිංචි වූ WhatsApp අංකයට පමණක් connect විය හැක. වෙනත් අංකයක් සම්බන්ධ කළ නොහැක.'
            });
          }
        }
      }
    }

    const code = await waEngine.requestPhonePairingCode(phoneNumber, targetId);
    res.json({ ok: true, pairingCode: code, accountId: targetId });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/accounts/:id/restart', requireSessionAuth, async (req, res) => {
  try {
    let targetId = req.params.id;

    // Verify account belongs to authenticated tenant
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tenantAccounts = waEngine.getAccounts(bId);
      const belongs = tenantAccounts.find(a => a.id === targetId);
      if (!belongs) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant WhatsApp account access denied.' });
      }
    }

    const result = await waEngine.restartAccount(targetId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/accounts/:id/toggle-bot', requireSessionAuth, async (req, res) => {
  try {
    const { botActive } = req.body;
    let targetId = req.params.id;

    // Verify account belongs to authenticated tenant
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tenantAccounts = waEngine.getAccounts(bId);
      const belongs = tenantAccounts.find(a => a.id === targetId);
      if (!belongs) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant WhatsApp account access denied.' });
      }
    }

    const result = await waEngine.toggleBot(targetId, botActive);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/accounts/:id/logout', requireSessionAuth, async (req, res) => {
  try {
    let targetId = req.params.id;

    // Verify account belongs to authenticated tenant
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tenantAccounts = waEngine.getAccounts(bId);
      const belongs = tenantAccounts.find(a => a.id === targetId);
      if (!belongs) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant WhatsApp account access denied.' });
      }
    }

    const result = await waEngine.logout(targetId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/accounts/:id/delete', requireSessionAuth, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (targetId === 'default') {
      return res.status(403).json({ ok: false, error: 'Cannot delete primary master account. Use Disconnect instead.' });
    }

    // Verify account belongs to authenticated tenant
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tenantAccounts = waEngine.getAccounts(bId);
      const belongs = tenantAccounts.find(a => a.id === targetId);
      if (!belongs) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant WhatsApp account access denied.' });
      }
      if (targetId === 'wa_' + bId) {
        return res.status(403).json({ ok: false, error: 'Cannot delete primary store account. Use Disconnect instead.' });
      }
    }

    const result = await waEngine.deleteAccount(targetId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/pairing-code', requireSessionAuth, async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    let accountId = req.body.accountId || 'default';
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      accountId = 'wa_' + bId;
      const biz = db.getBusiness(bId) || db.getAllBusinesses().find(b => b.id === bId);

      // Trial restriction: Only allow pairing with the registered trial phone number (unless upgraded to paid)
      if (!isAdminReq(req)) {
        const hasPaidLic = (db.data.licenses || []).some(l => l.businessId === bId && l.status === 'Active' && l.plan !== 'TRIAL');
        if (!hasPaidLic && biz && biz.trialPhone) {
          const cleanTrialPhone = normalizeTrialPhone(biz.trialPhone);
          const cleanInputPhone = normalizeTrialPhone(phoneNumber);
          if (cleanInputPhone !== cleanTrialPhone) {
            return res.status(403).json({
              ok: false,
              error: 'Free Trial සඳහා ලියාපදිංචි වූ WhatsApp අංකයට පමණක් connect විය හැක. වෙනත් අංකයක් සම්බන්ධ කළ නොහැක.'
            });
          }
        }
      }

      await waEngine.getOrCreateTenantAccount(bId, biz ? biz.name : 'Store');
    }
    const code = await waEngine.requestPhonePairingCode(phoneNumber, accountId);
    res.json({ ok: true, pairingCode: code, accountId });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/logout', requireSessionAuth, async (req, res) => {
  let accountId = req.body.accountId || 'default';
  if (isTenantReq(req)) {
    const bId = resolveReqBusinessId(req);
    accountId = 'wa_' + bId;
  }
  await waEngine.logout(accountId);
  res.json({ ok: true });
});

app.post('/api/whatsapp/restart', requireSessionAuth, async (req, res) => {
  try {
    let targetId = req.body && req.body.accountId;
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      targetId = 'wa_' + bId;
    }
    if (targetId) {
      const result = await waEngine.restartAccount(targetId);
      return res.json(result);
    }
    await waEngine.start();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── 1. WhatsApp Number Warmer API ───────────────────────────────────────────
app.get('/api/warmer', requireSessionAuth, (req, res) => {
  res.json({ ok: true, warmer: db.getWarmer() });
});

app.post('/api/warmer/toggle', requireAdminAuth, (req, res) => {
  const { running } = req.body;
  const warmer = db.updateWarmer({ running: !!running });
  res.json({ ok: true, warmer });
});

app.post('/api/warmer/settings', requireAdminAuth, (req, res) => {
  const { minDelay, maxDelay, intervalSeconds } = req.body;
  const warmer = db.updateWarmer({
    minDelay: Number(minDelay) || 20,
    maxDelay: Number(maxDelay) || 60,
    intervalSeconds: Number(intervalSeconds) || 45
  });
  res.json({ ok: true, warmer });
});

app.post('/api/warmer/scripts/add', requireAdminAuth, (req, res) => {
  const { question, answer } = req.body;
  const scripts = db.addWarmerScript(question, answer);
  res.json({ ok: true, scripts });
});

app.delete('/api/warmer/scripts/:id', requireAdminAuth, (req, res) => {
  const scripts = db.deleteWarmerScript(req.params.id);
  res.json({ ok: true, scripts });
});

app.post('/api/warmer/logs/clear', requireAdminAuth, (req, res) => {
  res.json(db.clearWarmerLogs());
});

// ─── 2. Contact Management & Advanced Phonebook API ──────────────────────────
app.get('/api/contacts', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  res.json({
    ok: true,
    contacts: db.getContacts(bId),
    groups: db.getContactGroups(bId)
  });
});

app.post('/api/contacts', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const contact = db.saveContact({ ...req.body, businessId: bId });
  res.json({ ok: true, contact });
});

app.post('/api/contacts/bulk', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  const { contacts } = req.body;
  if (!Array.isArray(contacts)) {
    return res.status(400).json({ ok: false, error: 'contacts array is required.' });
  }
  const result = db.bulkImportContacts(bId, contacts);
  res.json(result);
});

app.delete('/api/contacts/:id', requireSessionAuth, (req, res) => {
  const existing = (db.data.contacts || []).find(c => c.id === req.params.id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant contact delete denied.' });
  }
  res.json(db.deleteContact(req.params.id));
});

app.get('/api/contacts/groups', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
  res.json({ ok: true, groups: db.getContactGroups(bId) });
});

// ─── 3. Kanban CRM & Deal Pipeline API ───────────────────────────────────────
app.get('/api/kanban/deals', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, deals: db.getKanbanDeals(bId) });
});

app.post('/api/kanban/deals', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const deal = db.saveKanbanDeal({ ...req.body, businessId: bId });
  res.json({ ok: true, deal });
});

app.post('/api/kanban/deals/:id/stage', requireSessionAuth, (req, res) => {
  const existing = (db.data.kanbanDeals || []).find(d => d.id === req.params.id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant deal update denied.' });
  }
  const { stage } = req.body;
  const deal = db.updateDealStage(req.params.id, stage);
  if (deal) res.json({ ok: true, deal });
  else res.status(404).json({ ok: false, error: 'Deal not found.' });
});

app.delete('/api/kanban/deals/:id', requireSessionAuth, (req, res) => {
  const existing = (db.data.kanbanDeals || []).find(d => d.id === req.params.id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant deal delete denied.' });
  }
  res.json(db.deleteKanbanDeal(req.params.id));
});

// ─── 4. WhatsApp Interactive Forms & Flows API ──────────────────────────────
app.get('/api/forms', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, forms: db.getForms(bId) });
});

app.post('/api/forms', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const form = db.saveForm({ ...req.body, businessId: bId });
  res.json({ ok: true, form });
});

app.delete('/api/forms/:id', requireSessionAuth, (req, res) => {
  const existing = (db.data.forms || []).find(f => f.id === req.params.id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant form delete denied.' });
  }
  res.json(db.deleteForm(req.params.id));
});

// ─── 5. Developer REST API & Webhooks ────────────────────────────────────────
app.get('/api/developer/keys', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const all = db.getApiKeys(bId) || [];
  const keys = isTenantReq(req) ? all.filter(k => k && k.businessId === bId) : all;
  res.json({ ok: true, keys });
});

app.post('/api/developer/keys', requireSessionAuth, (req, res) => {
  if (req.staffUser && !req.staffUser.isPortalOwner && req.staffUser.role !== 'admin') {
    return res.status(403).json({ ok: false, error: 'Forbidden: Store owner or admin role required.' });
  }
  const bId = resolveReqBusinessId(req);
  if (!bId) return res.status(400).json({ ok: false, error: 'Store businessId required' });
  const { label } = req.body;
  const key = db.createApiKey(bId, label || 'Production Key');
  res.json({ ok: true, key });
});

app.delete('/api/developer/keys/:id', requireSessionAuth, (req, res) => {
  if (req.staffUser && !req.staffUser.isPortalOwner && req.staffUser.role !== 'admin') {
    return res.status(403).json({ ok: false, error: 'Forbidden: Store owner or admin role required.' });
  }
  const bId = resolveReqBusinessId(req);
  if (isTenantReq(req)) {
    const owned = (db.getApiKeys(bId) || []).some(k => k && k.id === req.params.id && k.businessId === bId);
    if (!owned) {
      return res.status(404).json({ ok: false, error: 'API key not found for this store.' });
    }
  }
  res.json(db.revokeApiKey(req.params.id));
});

app.get('/api/developer/webhooks', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({
    ok: true,
    webhooks: db.getWebhooks(bId),
    logs: db.getWebhookLogs(bId)
  });
});

app.post('/api/developer/webhooks', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const webhook = db.saveWebhook({ ...req.body, businessId: bId });
  res.json({ ok: true, webhook });
});

app.delete('/api/developer/webhooks/:id', requireSessionAuth, (req, res) => {
  const existing = (db.data.webhooks || []).find(w => w.id === req.params.id);
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant webhook delete denied.' });
  }
  res.json(db.deleteWebhook(req.params.id));
});

app.get('/api/developer/webhook-logs', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, logs: db.getWebhookLogs(bId) });
});

// ─── Public Developer Message Sending REST API (Whatzi REST Compatible) ──────
app.all('/api/qr/rest/send_message', async (req, res) => {
  const authHeader = req.headers['authorization'] || req.headers['x-api-key'] || (req.query && req.query.token);
  const apiKey = db.validateApiKey(authHeader);

  // If not validated via API Key, allow if Admin Session or Tenant Key is valid
  if (!apiKey && !isAdminReq(req) && !isTenantReq(req)) {
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized: Valid Bearer API Token or X-API-KEY required.'
    });
  }

  const rawPayload = req.method === 'GET' ? req.query : (req.body || {});
  const payload = { ...rawPayload };

  // Enforce strict tenant isolation on target WhatsApp accountId
  const callerScopedBizId = (apiKey && apiKey.businessId && apiKey.businessId !== 'all')
    ? apiKey.businessId
    : (!isAdminReq(req) && isTenantReq(req) ? resolveReqBusinessId(req) : null);
  if (callerScopedBizId) {
    const expectedPrefix = `wa_${callerScopedBizId}`;
    const reqAccId = String(payload.accountId || '').trim();
    if (!reqAccId) {
      payload.accountId = expectedPrefix;
    } else if (reqAccId !== expectedPrefix && !reqAccId.startsWith(`${expectedPrefix}_`)) {
      return res.status(403).json({
        ok: false,
        error: 'Forbidden: Cross-tenant WhatsApp account access denied.'
      });
    }
  }

  const result = await waEngine.sendRestMessage(payload);
  if (result.ok) {
    res.json({ ok: true, result });
  } else {
    res.status(400).json({ ok: false, error: result.error || 'Failed to dispatch WhatsApp message.' });
  }
});

// ─── 6. Team Collaboration & Agents API ──────────────────────────────────────
app.get('/api/team/agents', requireAdminAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, agents: db.getAgents(bId) });
});

app.post('/api/team/agents', requireAdminAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const agent = db.saveAgent({ ...req.body, businessId: bId });
  res.json({ ok: true, agent });
});

app.delete('/api/team/agents/:id', requireAdminAuth, (req, res) => {
  res.json(db.deleteAgent(req.params.id));
});

// ─── 7. Chat Metadata & Quick Replies ────────────────────────────────────────
app.get('/api/chats/:id/metadata', requireSessionAuth, (req, res) => {
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(req.params.id, scopedBiz);
  if (isTenantReq(req) && !existing) {
    if (checkForeignChatForbidden(req, res, req.params.id, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat metadata denied.' });
  }
  res.json({ ok: true, metadata: db.getChatMetadata(existing ? existing.id : req.params.id) });
});

app.post('/api/chats/:id/notes', requireSessionAuth, (req, res) => {
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(req.params.id, scopedBiz);
  if (isTenantReq(req) && !existing) {
    if (checkForeignChatForbidden(req, res, req.params.id, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat note denied.' });
  }
  const { text, author } = req.body;
  const note = db.saveChatNote(existing ? existing.id : req.params.id, text, author || 'Agent');
  res.json({ ok: true, note });
});

app.post('/api/chats/:id/status', requireSessionAuth, (req, res) => {
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(req.params.id, scopedBiz);
  if (isTenantReq(req) && !existing) {
    if (checkForeignChatForbidden(req, res, req.params.id, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat status update denied.' });
  }
  const { status } = req.body;
  const meta = db.updateChatStatus(existing ? existing.id : req.params.id, status || 'open');
  res.json({ ok: true, metadata: meta });
});

app.post('/api/chats/:id/tags', requireSessionAuth, (req, res) => {
  const scopedBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
  const existing = db.getChat(req.params.id, scopedBiz);
  if (isTenantReq(req) && !existing) {
    if (checkForeignChatForbidden(req, res, req.params.id, scopedBiz)) return;
    return res.status(404).json({ ok: false, error: 'Chat not found' });
  }
  if (existing && !isOwnedByCaller(req, existing)) {
    return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat tag update denied.' });
  }
  const { tags } = req.body;
  const meta = db.updateChatTags(existing ? existing.id : req.params.id, tags || []);
  res.json({ ok: true, metadata: meta });
});

app.get('/api/quick-replies', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, quickReplies: db.getQuickReplies(bId) });
});

app.post('/api/quick-replies', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const reply = db.saveQuickReply({ ...req.body, businessId: bId });
  res.json({ ok: true, reply });
});

app.delete('/api/quick-replies/:id', requireSessionAuth, (req, res) => {
  res.json(db.deleteQuickReply(req.params.id));
});

// ─── 8. Voice Call Logs API ──────────────────────────────────────────────────
app.get('/api/calls/logs', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  res.json({ ok: true, logs: db.getCallLogs(bId) });
});

app.post('/api/calls/logs', requireSessionAuth, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const log = db.recordCallLog({ ...req.body, businessId: bId });
  res.json({ ok: true, log });
});

// ─── 9. Website Embeddable Floating Chat Widget Script ───────────────────────
app.get('/widget.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.sendFile(path.join(__dirname, 'public', 'widget.js'));
});

// ─── Master Dataset Upload (.TXT & .PDF) ─────────────────────────────────────
app.post('/api/dataset/upload', requireSessionAuth, datasetUploadLimiter, async (req, res) => {
  try {
    const { fileName, fileType, fileBase64, mode } = req.body;
    if (!fileBase64) {
      return res.status(400).json({ ok: false, error: 'fileBase64 data is required' });
    }

    if (fileBase64.length > 35 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: 'File size exceeds 25MB limit.' });
    }

    const safeFileName = path.basename(fileName || 'Document.txt').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
    const buffer = Buffer.from(fileBase64, 'base64');
    let extractedText = '';

    const isPdf = (fileType && fileType.includes('pdf')) || safeFileName.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      console.log(`[dataset-upload] Parsing PDF document: "${safeFileName}" (${buffer.length} bytes)...`);
      extractedText = await extractPdfTextCompat(buffer);
    } else {
      console.log(`[dataset-upload] Reading text document: "${safeFileName}" (${buffer.length} bytes)...`);
      extractedText = buffer.toString('utf8').trim();
    }

    // Clean up excessive whitespace while preserving structure
    extractedText = extractedText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');

    if (!extractedText || extractedText.length < 5) {
      return res.status(400).json({ ok: false, error: 'The uploaded file is empty or no text could be extracted.' });
    }

    const bId = (!isTenantReq(req) && req.body && req.body.businessId) ? req.body.businessId : resolveReqBusinessId(req);
    const activeBiz = db.getAllBusinesses().find(b => b.id === bId) || db.getActiveBusiness();
    const isAppend = mode === 'append';
    const header = `=== UPLOADED KNOWLEDGE [${safeFileName}] ===\n`;

    if (isAppend && activeBiz.dataset && activeBiz.dataset.length > 20) {
      activeBiz.dataset = activeBiz.dataset.trim() + '\n\n' + header + extractedText;
    } else {
      activeBiz.dataset = header + extractedText;
    }

    db.saveBusiness(activeBiz);
    syncBusinessDatasetToSessions(activeBiz.id, activeBiz.dataset);

    console.log(`[dataset-upload] ✅ Successfully saved dataset for ${activeBiz.name}. Length: ${extractedText.length} chars (Total: ${activeBiz.dataset.length})`);

    res.json({
      ok: true,
      fileName: safeFileName,
      isPdf,
      extractedChars: extractedText.length,
      totalChars: activeBiz.dataset.length,
      preview: extractedText.slice(0, 500),
      dataset: activeBiz.dataset
    });
  } catch (err) {
    console.error('[dataset-upload] Failed to process uploaded file:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to parse dataset file: ' + err.message });
  }
});

// ─── Session Management ──────────────────────────────────────────────────────
app.post('/api/session', sessionApiLimiter, (req, res) => {
  const bId = resolveReqBusinessId(req);
  const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
  const plan = db.SUBSCRIPTION_PLANS[activeBiz.subscriptionPlan] || db.SUBSCRIPTION_PLANS.enterprise;
  if (plan.limits && plan.limits.liveCalls === false) {
    return res.status(403).json({ ok: false, error: 'Live Voice Calls are exclusive to Enterprise Plan. Please upgrade.' });
  }
  const { sessionId, customerName, customerPhone, storeName, geminiApiKey, dataset } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'sessionId required' });

  // Limit memory growth by pruning inactive/oldest sessions if map exceeds 200
  if (sessions.size >= 200) {
    let evictKey = null;
    for (const [k, s] of sessions.entries()) {
      if (!s || !s.browserWs || s.browserWs.readyState !== WebSocket.OPEN) {
        evictKey = k;
        break;
      }
    }
    if (!evictKey) evictKey = sessions.keys().next().value;
    if (evictKey) {
      try { sessions.get(evictKey)?.browserWs?.close(); } catch {}
      sessions.delete(evictKey);
    }
  }

  const serverHost = req.headers['x-forwarded-proto'] && req.headers['x-forwarded-host']
    ? `${req.headers['x-forwarded-proto']}://${req.headers['x-forwarded-host']}`
    : CALL_SERVER_URL;

  const id = String(sessionId).slice(0, 100);
  const existingSess = sessions.get(id);
  if (existingSess && existingSess.browserWs && existingSess.browserWs.readyState === WebSocket.OPEN && !isAdminReq(req)) {
    const callerBiz = isTenantReq(req) ? resolveReqBusinessId(req) : null;
    if (!callerBiz || callerBiz !== existingSess.businessId) {
      return res.status(409).json({ ok: false, error: 'Session ID is currently active.' });
    }
  }
  sessions.set(id, {
    businessId: activeBiz.id,
    browserWs: null,
    customerName: customerName ? String(customerName).slice(0, 100) : 'Customer',
    customerPhone: customerPhone ? String(customerPhone).slice(0, 30) : '',
    storeName: storeName ? String(storeName).slice(0, 100) : activeBiz.name,
    apiKey: geminiApiKey || DEFAULT_GEMINI_API_KEY,
    dataset: (typeof dataset === 'string' && dataset.trim().length > 0) ? dataset.slice(0, 50000) : (activeBiz.dataset || ''),
    history: [],
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
  });

  console.log(`[session] Created: ${id} | store: ${storeName || activeBiz.name}`);
  res.json({ ok: true, sessionId: id, callUrl: `${serverHost}/call?s=${id}` });
});

app.get('/call', (req, res) => {
  // Enterprise plan gating - check if user has enterprise plan via session or query
  const bId = req.query.s ? null : resolveReqBusinessId(req);
  if (bId) {
    const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
    const plan = db.SUBSCRIPTION_PLANS[activeBiz.subscriptionPlan] || db.SUBSCRIPTION_PLANS.enterprise;
    if (plan.limits && plan.limits.liveCalls === false) {
      return res.status(403).send('Live Voice Calls are exclusive to Enterprise Plan. Please upgrade.');
    }
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Direct HTTP Chat API (supports Website Embedded Widget & /call screen)
app.post('/api/chat', chatApiLimiter, async (req, res) => {
  const { sessionId, message, businessId, storeName, skipAudio } = req.body || {};
  const targetBiz = (businessId && db.getBusiness(businessId)) || db.getActiveBusiness();
  const bizSettings = (targetBiz && db.getTenantSettings(targetBiz.id)) || db.getSettings();
  const sid = sessionId || ('web_' + Date.now());
  let sess = sessions.get(sid);
  if (!sess) {
    sess = {
      businessId: targetBiz.id,
      customerName: 'Customer',
      storeName: storeName || targetBiz.name,
      voice: resolveGeminiVoiceName(bizSettings?.voiceProfile || targetBiz?.voice || VOICE_NAME, VOICE_NAME),
      apiKey: DEFAULT_GEMINI_API_KEY,
      isVoiceCall: false,
      isWhatsApp: true,
      history: [],
      dataset: targetBiz.dataset || '',
      createdAt: Date.now()
    };
    sessions.set(sid, sess);
  }

  try {
    const aiReply = await getGeminiReply(message, sess);
    checkForOrderTag(aiReply, sess, sid);
    const audioResult = skipAudio ? { audioBase64: null, mimeType: null, isGemini: false } : await synthesizeVoiceAudio(aiReply, sess.voice, sess.apiKey, bizSettings);
    const quickButtons = waEngine.resolveAgentQuickButtons(bizSettings);

    res.json({
      ok: true,
      sessionId: sid,
      storeName: targetBiz.name,
      brandColor: targetBiz.brandColor || '#10b981',
      reply: aiReply,
      quickButtons,
      audioBase64: audioResult.audioBase64,
      mimeType: audioResult.mimeType,
      isGeminiVoice: audioResult.isGemini
    });
  } catch (err) {
    console.error('[chat-api] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── HTTP & WebSocket Server ─────────────────────────────────────────────────
const server = http.createServer(app);
server.on('error', (err) => {
  console.error('[server] HTTP Server error:', err && err.message ? err.message : err);
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('error', (err) => {
  console.error('[wss] WebSocket Server error:', err && err.message ? err.message : err);
});

// Enterprise plan gating middleware for WebSocket
function checkEnterprisePlanForWS(req) {
  let sessionParam = null;
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    sessionParam = parsedUrl.searchParams.get('s');
  } catch (_) {}
  const bId = sessionParam ? null : resolveReqBusinessId(req);
  if (bId) {
    const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
    const plan = db.SUBSCRIPTION_PLANS[activeBiz.subscriptionPlan] || db.SUBSCRIPTION_PLANS.enterprise;
    return plan.limits && plan.limits.liveCalls === false ? false : true;
  }
  // If no businessId can be determined, allow for now (will be checked on session creation)
  return true;
}

db.onChatUpdate((evt) => {
  if (!evt) return;
  const payload = JSON.stringify({
    type: 'inbox_update',
    businessId: evt.businessId || null,
    chatId: evt.chatId || null,
    sender: evt.sender || null,
    unreadReset: !!evt.unreadReset,
    deleted: !!evt.deleted
  });
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN || !client.inboxSub) continue;
    if (client.inboxSub.isAdmin || client.inboxSub.businessId === 'all' || (evt.businessId && client.inboxSub.businessId === evt.businessId)) {
      safeSend(client, payload);
    }
  }
});

onAiLog((evt) => {
  if (!evt) return;
  const payload = JSON.stringify({ type: 'ai_log_event', event: evt });
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN || !client.inboxSub) continue;
    if (client.inboxSub.isAdmin || client.inboxSub.businessId === 'all' || (evt.businessId && client.inboxSub.businessId === evt.businessId)) {
      safeSend(client, payload);
    }
  }
});

const anActiveSessions = new Set();

wss.on('connection', (browserWs, req) => {
  // Enforce exact-origin WebSocket protection against cross-site WebSocket hijacking (CSWSH)
  const wsOrigin = req.headers && req.headers.origin;
  if (wsOrigin) {
    const originCheck = isAllowedCorsOrigin(wsOrigin, req.headers.host);
    if (!originCheck.allowed) {
      browserWs.close(1008, 'Origin not allowed');
      return;
    }
  }

  // Enterprise plan gating for voice/call WebSocket connections
  if (!checkEnterprisePlanForWS(req)) {
    browserWs.close(4003, 'Enterprise plan required for voice calls');
    return;
  }

  if (anActiveSessions.size >= MAX_SESSIONS) {
    browserWs.close(1013, 'Server at capacity');
    return;
  }
  anActiveSessions.add(browserWs);
  browserWs.on('close', () => {
    anActiveSessions.delete(browserWs);
  });
  browserWs.on('error', (err) => {
    console.warn(`[ws] Client socket error:`, err && err.message ? err.message : err);
    anActiveSessions.delete(browserWs);
  });
  const url = new URL(req.url, `http://localhost`);
  if (url.searchParams.get('channel') === 'inbox') {
    browserWs.on('message', (data) => {
      try {
        if (!data || data.length > 16384) return;
        const msg = JSON.parse(data.toString());
        if (msg.type === 'subscribe_inbox') {
          const cookieAdminTok = parseCookies(req).omnisix_admin_token;
          const candidateAdmin = String(msg.adminToken || cookieAdminTok || '').trim();
          const masterMatch = candidateAdmin && ADMIN_MASTER_PASSWORD &&
            Buffer.byteLength(candidateAdmin) === Buffer.byteLength(ADMIN_MASTER_PASSWORD) &&
            crypto.timingSafeEqual(Buffer.from(candidateAdmin), Buffer.from(ADMIN_MASTER_PASSWORD));
          if (candidateAdmin && (isAdminTokenValid(candidateAdmin) || masterMatch)) {
            browserWs.inboxSub = { isAdmin: true, businessId: msg.businessId || 'all' };
            return safeSend(browserWs, JSON.stringify({ type: 'inbox_subscribed', ok: true, isAdmin: true }));
          }
          if (msg.licenseKey && typeof msg.licenseKey === 'string') {
            const lic = db.getLicenseByKey(msg.licenseKey.trim());
            const sub = lic && lic.businessId ? db.isBusinessSubscriptionActive(lic.businessId) : null;
            if (lic && lic.status === 'Active' && sub && sub.active && !sub.isExpired) {
              browserWs.inboxSub = { isAdmin: false, businessId: lic.businessId };
              return safeSend(browserWs, JSON.stringify({ type: 'inbox_subscribed', ok: true, businessId: lic.businessId }));
            }
          }
          if (msg.staffToken && typeof db.validateStaffSession === 'function') {
            const stf = db.validateStaffSession(msg.staffToken);
            if (stf) {
              browserWs.inboxSub = { isAdmin: stf.businessId === 'all', businessId: stf.businessId };
              return safeSend(browserWs, JSON.stringify({ type: 'inbox_subscribed', ok: true, businessId: stf.businessId }));
            }
          }
          safeSend(browserWs, JSON.stringify({ type: 'inbox_error', ok: false, error: 'Unauthorized inbox subscription' }));
        }
      } catch (_) {}
    });
    return;
  }

  db.recordLiveCall();
  const activeBiz = db.getActiveBusiness();
  const bizSettings = (activeBiz && db.getTenantSettings(activeBiz.id)) || db.getSettings();
  const sessionId = url.searchParams.get('s');
  const customerName = url.searchParams.get('n') || 'Customer';
  const paramStore = url.searchParams.get('store');
  const storeName = (paramStore && paramStore !== 'WEDDING ARTS') ? paramStore : activeBiz.name;
  const voice = resolveGeminiVoiceName(url.searchParams.get('v') || bizSettings?.voiceProfile || activeBiz?.voice || VOICE_NAME, VOICE_NAME);

  const liveTenantKeys = collectTenantGeminiKeys(bizSettings, activeBiz);
  let sess = sessions.get(sessionId);
  if (!sess) {
    sess = {
      businessId: activeBiz.id,
      browserWs: null,
      customerName: customerName,
      customerPhone: '',
      storeName: storeName,
      voice: voice,
      apiKeys: liveTenantKeys,
      apiKey: liveTenantKeys[0] || DEFAULT_GEMINI_API_KEY,
      dataset: activeBiz.dataset || '',
      history: [],
      createdAt: Date.now()
    };
    if (sessionId) sessions.set(sessionId, sess);
  } else {
    if (customerName && customerName !== 'Customer') sess.customerName = customerName;
    if (paramStore && paramStore !== 'WEDDING ARTS') sess.storeName = paramStore;
    if (voice) sess.voice = voice;
    if (liveTenantKeys.length > 0) {
      sess.apiKeys = liveTenantKeys;
      sess.apiKey = liveTenantKeys[0];
    }
  }

  sess.browserWs = browserWs;
  sess.isVoiceCall = true;
  console.log(`[ws] Browser connected — session: ${sessionId} | customer: ${sess.customerName} | store: ${sess.storeName} | voice: ${sess.voice}`);

  safeSend(browserWs, JSON.stringify({
    type: 'ready',
    message: 'AI Connected! Call සූදානම්.'
  }));

  // Initial welcome greeting with guaranteed natural Gemini Voice audio
  (async () => {
    try {
      const currentBiz = db.getActiveBusiness();
      const liveSettings = (currentBiz && db.getTenantSettings(currentBiz.id)) || bizSettings;
      const welcomeStore = sess.storeName || currentBiz.name;
      const aiDisplayName = liveSettings?.aiName || 'Nethmi';
      const defaultWelcome = liveSettings?.aiPersona === 'LUXURY_EXECUTIVE'
        ? `ආයුබෝවන්! ${welcomeStore} වෙත ඔබව ඉතා ගෞරවයෙන් පිළිගන්නවා. මම ${aiDisplayName}, අද ඔබට කෙසේද සහාය විය හැක්කේ?`
        : `ආයුබෝවන්! ${welcomeStore} වෙත සාදරයෙන් පිළිගන්නවා. මම ${aiDisplayName}, කොහොමද ඔබට උදව් කරන්න පුළුවන්?`;
      const welcomeText = currentBiz.welcomeMessage || defaultWelcome;
      const audioResult = await synthesizeVoiceAudio(welcomeText, sess.voice, sess.apiKeys?.length ? sess.apiKeys : sess.apiKey, liveSettings);
      safeSend(browserWs, JSON.stringify({
        type: 'ai_speech',
        text: welcomeText,
        audioBase64: audioResult.audioBase64,
        mimeType: audioResult.mimeType,
        isGeminiVoice: audioResult.isGemini
      }));
    } catch (e) {
      console.warn('[welcome] greeting failed:', e.message);
    }
  })();

  browserWs.on('message', async (data) => {
    try {
      if (!data || data.length > 500000) {
        console.warn('[ws] Payload exceeds safe size limit (500KB), dropping.');
        return;
      }
      const msg = JSON.parse(data.toString());

      // Barge-in cancel notification from browser
      if (msg.type === 'barge_in') {
        console.log(`[ws] Customer barge-in triggered on session ${sessionId}`);
        return;
      }

      if (msg.type === 'user_speech' && msg.text) {
        console.log(`[ws] User said (${sessionId}) [lang: ${msg.lang || 'auto'}]: "${msg.text}"`);

        safeSend(browserWs, JSON.stringify({ type: 'ai_thinking' }));

        const voiceEmo = detectVoiceEmotion(msg.text);
        sess.lastEmotion = voiceEmo;

        const aiReply = await getGeminiReply(msg.text, sess, msg.lang);
        console.log(`[ws] AI reply (${sessionId}) [${voiceEmo.emotion}]: "${aiReply}"`);

        checkForOrderTag(aiReply, sess, sessionId);

        const audioResult = await synthesizeVoiceAudio(aiReply, sess.voice, sess.apiKey, bizSettings, msg.lang || '');

        safeSend(browserWs, JSON.stringify({
          type: 'ai_speech',
          text: aiReply,
          emotion: voiceEmo,
          audioBase64: audioResult.audioBase64,
          mimeType: audioResult.mimeType,
          isGeminiVoice: audioResult.isGemini
        }));
      }
    } catch (err) {
      console.error(`[ws] Message processing error:`, err);
      // Soft conversational recovery in polite spoken Sinhala
      const softReply = 'සමාවෙන්න, මට පැහැදිලි වුණේ නෑ. ඔබට අවශ්‍ය දේ නැවත කියන්න පුළුවන්ද?';
      let audioResult = { audioBase64: null, mimeType: 'audio/wav', isGemini: false };
      try {
        audioResult = await synthesizeVoiceAudio(softReply, sess ? sess.voice : voice, sess ? sess.apiKey : null, bizSettings);
      } catch (audioErr) {}

      safeSend(browserWs, JSON.stringify({
        type: 'ai_speech',
        text: softReply,
        audioBase64: audioResult.audioBase64,
        mimeType: audioResult.mimeType,
        isGeminiVoice: audioResult.isGemini
      }));
    }
  });

  browserWs.on('close', () => {
    console.log(`[ws] Browser disconnected — session: ${sessionId}`);
    try {
      const durationSec = Math.max(1, Math.round((Date.now() - (sess.createdAt || Date.now())) / 1000));
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      const durationStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

      // Build readable conversation transcript
      const transcriptLines = (sess.history || []).map(h => {
        const speaker = (h.role === 'user' ? (sess.customerName || 'Customer') : 'OmniSix AI');
        const text = (h.parts?.[0]?.text || '').trim();
        return `${speaker}: ${text}`;
      });
      const transcript = transcriptLines.join('\n');

      // Intelligent Sentiment Analysis
      let sentiment = 'Product Inquiry';
      const userText = transcript.toLowerCase();
      if (userText.includes('angry') || userText.includes('bad') || userText.includes('horrible') || userText.includes('wrong') || userText.includes('police') || userText.includes('nodakin') || userText.includes('boruda')) {
        sentiment = 'Critical Escalation';
      } else if (userText.includes('order') || userText.includes('buy') || userText.includes('ganna') || userText.includes('price') || userText.includes('deliver') || userText.includes('slip') || userText.includes('cash')) {
        sentiment = 'High Buying Intent';
      } else if (userText.includes('thank') || userText.includes('sthuthi') || userText.includes('good') || userText.includes('ela') || userText.includes('super') || userText.includes('great')) {
        sentiment = 'Satisfied';
      } else if (userText.includes('discount') || userText.includes('adu') || userText.includes('wedi') || userText.includes('ganan') || userText.includes('expensive')) {
        sentiment = 'Price Concern';
      }

      if (transcriptLines.length > 0) {
        db.recordCallLog({
          sessionId,
          number: sess.customerPhone || 'Web Voice Call',
          customerName: sess.customerName || 'Customer',
          status: 'completed',
          duration: durationStr,
          sentiment: sentiment,
          transcription: transcript,
          businessId: sess.businessId || activeBiz.id
        });
        try {
          ensureNextGenCollections(db);
          const emo = sess.lastEmotion || detectVoiceEmotion(transcript);
          db.data.voiceStudioLogs.unshift({
            id: 'vs_' + crypto.randomBytes(4).toString('hex'),
            businessId: sess.businessId || activeBiz.id,
            customerPhone: sess.customerPhone || 'Web Voice Call',
            customerName: sess.customerName || 'Customer',
            emotion: emo.emotion,
            emotionLabel: emo.label,
            summarySent: `Duration ${durationStr} • Sentiment: ${sentiment}`,
            whatsappDelivered: false,
            createdAt: new Date().toISOString()
          });
          if (db.data.voiceStudioLogs.length > 50) db.data.voiceStudioLogs = db.data.voiceStudioLogs.slice(0, 50);
          db.save();
        } catch (_) {}
        console.log(`[ws] 📞 Recorded call (${durationStr}) with sentiment "${sentiment}" for ${sess.customerName}`);
      }
    } catch (logErr) {
      console.warn('[ws] Failed to record call log:', logErr.message);
    }
  });
});

// ─── Gemini AI Engine with Smart Dataset Query ────────────────────────────────
async function getGeminiReply(userMessage, sess, userLang) {
  const activeBiz = (sess && sess.businessId && (db.getBusiness(sess.businessId) || db.getAllBusinesses().find(b => b.id === sess.businessId))) || db.getActiveBusiness();
  const subStatus = db.isBusinessSubscriptionActive(activeBiz.id);
  if (!subStatus.active) {
    console.warn(`[TRIAL-GUARD] AI reply stopped for ${activeBiz.name} (${activeBiz.id}): ${subStatus.reason}`);
    return `🔒 *OmniSix AI — Subscription Notice*\nඔබගේ නොමිලේ අත්හදා බැලීමේ කාලසීමාව (Free 3-Day Trial) අවසන් වී ඇත. සේවාව අඛණ්ඩව පවත්වා ගැනීමට කරුණාකර Paid Plan එකක් (Starter රු. 1,900 / Pro රු. 2,900 / Enterprise රු. 3,500) සක්‍රීය කරගන්න.\n📞 විස්තර සහ සහය සඳහා WhatsApp අමතන්න: 076 210 7601`;
  }
  const quotaStatus = db.checkAiQuota(activeBiz.id);
  if (quotaStatus && quotaStatus.unlimited !== true && !quotaStatus.allowed && quotaStatus.limit !== null) {
    const formattedLimit = Number(quotaStatus.limit).toLocaleString();
    console.warn(`[QUOTA-GUARD] Monthly AI reply quota exhausted for ${activeBiz.name} (${quotaStatus.used}/${quotaStatus.limit})`);
    return `⚡ *${activeBiz.name} — Plan Limit Reached*\nමෙම මස (${quotaStatus.month}) ඔබගේ ${quotaStatus.planName} AI පිළිතුරු සීමාව (${formattedLimit}) අවසන් වී ඇත. අඛණ්ඩව සේවාව ලබා ගැනීමට Dashboard හරහා Plan එක Upgrade කරන්න. 🙏`;
  }
  db.recordAiReplyUsage(activeBiz.id, 1);
  const settings = (sess && sess.businessId && db.getTenantSettings(sess.businessId)) || db.getSettings();
  const storeName = sess.storeName || activeBiz.name || 'WEDDING ARTS';
  // Always prioritize the store's live Dashboard Gemini API key pool over stale DEFAULT_GEMINI_API_KEY
  const liveTenantKeys = collectTenantGeminiKeys(settings, activeBiz);
  if (liveTenantKeys.length > 0) {
    sess.apiKeys = liveTenantKeys;
    sess.apiKey = liveTenantKeys[0];
  } else {
    sess.apiKeys = [];
  }

  // Detect customer's actual contextual language using raw caption when an image was uploaded (so English AI Vision description doesn't force English!)
  const langProbeText = sess.isCustomerImage
    ? (sess.rawCaption || LanguageDetectionEngine.resolveLanguageFromHistory(sess.history || []) ? (sess.rawCaption || '') : '')
    : userMessage;
  const isDirectAudioFallback = Boolean(sess && sess.isDirectAudioVoiceNote && (settings.languageReplyMode || 'smart_match') === 'smart_match');
  const detectedLang = (userLang === 'en-US')
    ? 'English'
    : (isDirectAudioFallback
      ? 'AudioMatch'
      : (sess && sess.customerLang
        ? sess.customerLang
        : LanguageDetectionEngine.detectLanguage(langProbeText, sess.history || [])));

  console.log(`[ai-engine] Detected Language: "${detectedLang}" (session mode: ${sess.isVoiceCall ? 'Voice' : 'WhatsApp/Text'}) for: "${(userMessage || '').substring(0, 50)}"`);

  // 1. Angry Customer Escalation Engine
  const angryCheck = AngryCustomerEscalationEngine.check(userMessage, detectedLang, storeName);
  if (angryCheck.isAngry) {
    console.log(`[ai-engine] 😡 Angry customer escalation triggered: "${angryCheck.trigger}"`);
    controlRoom.raiseIncident('angry_escalation', 'Angry Customer Escalation', 'high', `Customer ${sess.customerPhone || sess.customerName || 'Chat'} triggered "${angryCheck.trigger}"`, 'Customer Support');
    if (sess.customerPhone) {
      db.setChatEscalation(sess.customerPhone, true, angryCheck.trigger, activeBiz.id);
    }
    sendWebPushNotification(db, activeBiz.id, {
      title: `🚨 Urgent Customer Escalation — ${storeName}`,
      body: `${sess.customerName || sess.customerPhone || 'Customer'} needs human support ("${angryCheck.trigger}")`,
      tag: `escalation-${sess.customerPhone || Date.now()}`,
      url: '/portal'
    }).catch(() => {});
    return angryCheck.deEscalationReply;
  }

  // 2. Slip / Receipt Detection Engine
  if (SlipDetectionEngine.isSlipSubmission(userMessage)) {
    console.log(`[ai-engine] 💳 Bank slip / receipt submission detected.`);
    if (sess.customerPhone) {
      const orders = db.getOrders(activeBiz.id);
      const pendingOrd = orders.find(o => o.customerPhone === sess.customerPhone && o.status === 'Pending Payment');
      if (pendingOrd) {
        db.updateOrderStatus(pendingOrd.id, 'Slip Received');
      }
    }
  }

  // 3. Keyword-Triggered Single & Continuous Multi-Step Custom Flows
  const flowOutcome = processContinuousFlow({
    db,
    businessId: activeBiz.id,
    customerPhone: sess.customerPhone || 'guest',
    customerName: sess.customerName || 'Customer',
    storeName: activeBiz.name || 'OmniSix Store',
    messageText: userMessage
  });
  if (flowOutcome && flowOutcome.handled) {
    console.log(`[ai-engine] ⚡ Custom Flow triggered: "${flowOutcome.flowName}" (step=${flowOutcome.stepId || 'single'}, completed=${Boolean(flowOutcome.completed)})`);
    if (Array.isArray(flowOutcome.sideEffects) && flowOutcome.sideEffects.length > 0) {
      for (const fx of flowOutcome.sideEffects) {
        try {
          if (fx.type === 'create_order' && sess.customerPhone) {
            const v = fx.vars || {};
            db.addOrder({
              businessId: activeBiz.id,
              customerName: v.name || sess.customerName || 'Customer',
              customerPhone: sess.customerPhone,
              item: v.item || v.product || v.input || 'Flow Order',
              address: v.address || '',
              amount: Number(String(v.amount || '0').replace(/[^0-9.]/g, '')) || 0,
              status: 'Pending',
              source: 'Continuous Flow'
            });
          } else if (fx.type === 'image' && fx.mediaUrl && sess.customerPhone && waEngine && typeof waEngine.sendImageMessage === 'function') {
            const flowAccId = activeBiz.id ? `wa_${activeBiz.id}` : 'default';
            waEngine.sendImageMessage(sess.customerPhone, fx.mediaUrl, flowAccId, fx.caption || '', { businessId: activeBiz.id }).catch(() => {});
          } else if (fx.type === 'webhook' && fx.webhookUrl) {
            const chk = validatePublicHttpsUrl(fx.webhookUrl);
            if (chk && chk.ok) {
              fetch(chk.url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  event: 'continuous_flow_step',
                  businessId: activeBiz.id,
                  flowId: flowOutcome.flowId,
                  flowName: flowOutcome.flowName,
                  customerPhone: sess.customerPhone || '',
                  vars: fx.vars || {}
                }),
                signal: AbortSignal.timeout(8000)
              }).catch(() => {});
            }
          }
        } catch (fxErr) {
          console.warn('[continuous-flow] Side-effect error:', fxErr && fxErr.message ? fxErr.message : fxErr);
        }
      }
    }
    if (flowOutcome.action === 'mute_for_human' && sess.customerPhone) {
      const muteMins = Math.max(1, parseInt(settings?.humanTakeoverDurationMinutes, 10) || 30);
      db.setChatAiMute(sess.customerPhone, true, muteMins, activeBiz.id);
    }
    if (flowOutcome.reply && flowOutcome.action !== 'ai_handoff') {
      return flowOutcome.reply;
    }
    if (flowOutcome.action === 'ai_handoff' && flowOutcome.vars) {
      sess.flowContextVars = flowOutcome.vars;
    }
  }

  // 4. Load store products & delivery setting (ALWAYS let live Gemini AI read the full dataset first — never bypass dataset with static canned replies!)
  const storeProducts = db.getProducts(activeBiz.id);
  const deliveryEnabled = isDeliveryEnabled(settings);

  // 5. Live 20-Agent Autonomous Enterprise Fleet Routing & Audit
  const customerOrdersCount = sess.customerPhone
    ? (db.getOrders(activeBiz.id) || []).filter(o => o.customerPhone === sess.customerPhone).length
    : 0;
  const fleetContext = {
    phone: sess.customerPhone || '',
    isVip: customerOrdersCount >= 2,
    isSlip: Boolean(sess.isCustomerImage || SlipDetectionEngine.isSlipSubmission(userMessage)),
    hasUpsellOpportunity: Boolean(SmartUpsellEngine.detectUpsellOpportunity(userMessage || '', storeProducts))
  };
  const activeAgent = agentFleet.resolveBestAgent(userMessage, fleetContext);
  const fleetMode = agentFleet.getOperatingMode();
  if (activeAgent) {
    sess.activeAgent = activeAgent;
    sess.fleetMode = fleetMode;
    agentFleet.recordDecision(
      activeAgent.id,
      sess.customerPhone || sess.customerName || 'Live Chat',
      `Live routed to ${activeAgent.name} (${activeAgent.title})`,
      `Mode: ${fleetMode.toUpperCase()} | Dept: ${activeAgent.dept} | Msg: "${String(userMessage || '').slice(0, 60)}"`
    );
    if (activeAgent.isGuarded && activeAgent.safeReply) {
      console.log(`[ai-fleet] 🛡️ Prompt injection blocked by ${activeAgent.id}`);
      controlRoom.raiseIncident('prompt_injection', 'Prompt Injection Neutralized', 'critical', `Blocked suspicious input from ${sess.customerPhone || 'Chat'}`, 'Intelligence & Supervision');
      return activeAgent.safeReply;
    }
    if (fleetMode === 'supervised' && activeAgent.id === 'agent_deescalator' && sess.customerPhone) {
      db.setChatEscalation(sess.customerPhone, true, 'Supervised Mode Crisis Escalation', activeBiz.id);
    }
  }

  // Always read the latest live business dataset in real time (never stale cached session dataset or static fallback)
  const datasetContext = (activeBiz && typeof activeBiz.dataset === 'string')
    ? activeBiz.dataset
    : (typeof sess.dataset === 'string' ? sess.dataset : '');
  if (sess) sess.dataset = datasetContext;
  const systemInstruction = buildSystemPrompt(sess, datasetContext, userLang, userMessage, detectedLang);

  if (!Array.isArray(sess.history)) sess.history = [];
  // Feature #6: Auto-compact long chat sessions to keep Context Life Points high
  controlRoom.compactSessionHistory(sess, false);

  // Build clean alternating conversation history (latest 4 messages = last 2 conversation turns)
  const cleanHistory = [];
  let expectedRole = 'user';
  for (const item of sess.history.slice(-4)) {
    if (item.role === expectedRole && item.parts?.[0]?.text) {
      cleanHistory.push(item);
      expectedRole = expectedRole === 'user' ? 'model' : 'user';
    }
  }
  if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].role === 'user') {
    cleanHistory.pop();
  }

  let turnInstruction = '';
  let initialModelAck = '';
  const isVoiceReplyMode = !!(sess && (sess.willReplyWithVoice || sess.isCustomerVoiceNote));

  if (sess.isVoiceCall) {
    if (detectedLang === 'English') {
      turnInstruction = `\n[VOICE CALL: The customer is speaking in English. Reply in fluent, natural English in 1 to 2 concise spoken sentences using exact dataset prices.]`;
      initialModelAck = `Understood. I represent ${storeName} and will provide concise answers in English with 100% accurate prices and details from the official dataset.`;
    } else {
      turnInstruction = `\n[VOICE CALL: The customer is speaking in Sinhala/Singlish. You MUST reply in natural spoken Sinhala script (සිංහල අකුරින්). NEVER output Latin Singlish. 1 to 2 concise spoken sentences using exact dataset prices.]`;
      initialModelAck = `තේරුණා. මම ${storeName} වෙනුවෙන් නිල Dataset එකේ ඇති නිවැරදිම මිල ගණන් සහ විස්තර මත පමණක් පදනම්ව, කිසිවක් මගනොහැර ස්වභාවික සිංහලෙන් පැහැදිලිව කතා කරන්නම්.`;
    }
  } else if (isVoiceReplyMode) {
    const langMode = settings.languageReplyMode || 'smart_match';
    if (langMode === 'english_only' || (langMode === 'smart_match' && detectedLang === 'English')) {
      turnInstruction = `\n[SPOKEN VOICE REPLY MODE: Your reply will be sent as a real WhatsApp voice note! Listen carefully to any attached customer audio and answer their EXACT spoken question using accurate details & prices from the OFFICIAL MASTER DATASET in warm, friendly, everyday spoken English with natural comma pauses. Keep it concise (2–3 short conversational sentences, <= 55 words). Avoid stiff written jargon, markdown (*, \`, •), bullet lists, URLs, or generic greetings if they asked a specific question!]`;
      initialModelAck = `Understood. I represent ${storeName} and will answer the customer's exact spoken question concisely in warm, natural everyday spoken English with 100% accurate dataset details and no markdown.`;
    } else if (langMode === 'smart_match' && detectedLang === 'AudioMatch') {
      turnInstruction = `\n[SPOKEN VOICE REPLY MODE: Carefully listen to the attached customer audio recording and identify what language the customer is speaking in! CRITICAL LANGUAGE RULE:
- If the customer speaks Sinhala (සිංහල), you MUST reply strictly in warm, everyday conversational spoken Sinhala Unicode script (සිංහල කටවහරින් — NEVER textbook/written prose, English, or Latin Singlish)!
- If the customer speaks Tamil (தமிழ்), you MUST reply strictly in warm, everyday spoken Tamil Unicode script (பேச்சுத் தமிழ் எழுத்துகளில் மட்டுமே)!
- Reply in English ONLY if the customer actually spoke English in the audio!
Use natural comma pauses for breathing rhythm, keep it accurate to the OFFICIAL MASTER DATASET, and concise (2-3 short conversational sentences, <= 55 words, no markdown *, \`, •, URLs, or bullet lists).]`;
      initialModelAck = `තේරුණා. මම හඬ පටයට හොඳින් සවන් දී පාරිභෝගිකයා කතා කළ භාෂාවෙන්ම (සිංහලෙන් කතා කළේ නම් ස්වභාවික සිංහල කටවහරින්ම, දෙමළ නම් දෙමළෙන්ම, English නම් English වලින්ම) නිල Dataset විස්තර මත පදනම්ව කෙටියෙන් පිළිතුරු දෙන්නම්.`;
    } else if (langMode === 'tamil_only' || (langMode === 'smart_match' && (detectedLang === 'Tamil' || detectedLang === 'Tanglish'))) {
      turnInstruction = `\n[SPOKEN VOICE REPLY MODE: Your reply will be sent as a real WhatsApp voice note! Listen carefully to any attached customer audio and answer their EXACT spoken question using accurate details & prices from the OFFICIAL MASTER DATASET strictly in warm, everyday spoken Tamil Unicode script (பேச்சுத் தமிழ் எழுத்துகளில் — NEVER Tanglish or stiff written Tamil) with natural comma pauses. Keep it concise (2–3 short spoken sentences, <= 55 words). Do NOT use markdown (*, \`, •), bullet lists, URLs, or generic greetings if they asked a specific question!]`;
      initialModelAck = `புரிந்தது. உத்தியோகபூர்வ Dataset விபரங்களின்படி வாடிக்கையாளரின் கேள்விக்கு சுருக்கமாகவும் இயல்பான பேச்சுத் தமிழிலும் மட்டுமே பதிலளிப்பேன்.`;
    } else {
      turnInstruction = `\n[SPOKEN VOICE REPLY MODE: Your reply will be sent as a real WhatsApp voice note! Listen carefully to any attached customer audio and answer their EXACT spoken question using accurate details & prices from the OFFICIAL MASTER DATASET strictly in warm, everyday conversational spoken Sinhala Unicode script (සිංහල කටවහරින් — NEVER textbook style, English, or Latin Singlish). Use gentle commas for natural breathing pauses and keep it concise (2–3 short spoken sentences, <= 55 words). Do NOT use markdown (*, \`, •), bullet lists, URLs, or generic greetings if they asked a specific question!]`;
      initialModelAck = `තේරුණා. මම ${storeName} වෙනුවෙන් නිල Dataset එකේ ඇති නිවැරදිම මිල ගණන් සහ විස්තර මත පදනම්ව, පාරිභෝගිකයාගේ ප්‍රශ්නයට ස්වභාවික සිංහල කටවහරින් කෙටි වාක්‍ය 2-3කින් හිතවත්ව පිළිතුරු දෙන්නම්.`;
    }
  } else {
    // WhatsApp & Text Chat Dynamic Matching (Quad-Language: Sinhala, Singlish, English, Tamil)
    const langMode = settings.languageReplyMode || 'smart_match';

    if (langMode === 'sinhala_script_only') {
      turnInstruction = `\n[WHATSAPP MESSAGE: Configuration is strictly ONLY SINHALA. Reply strictly in natural, polite Sinhala script (සිංහල අකුරින් පමණි). NEVER reply in English and NEVER reply in Latin Singlish. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `තේරුණා. මම ${storeName} වෙනුවෙන් නිල Dataset එක මත පදනම්ව ගෞරවනීය සිංහල අකුරින් පමණක් පිළිතුරු සපයන්නම්.`;
    } else if (langMode === 'english_only') {
      turnInstruction = `\n[WHATSAPP MESSAGE: Configuration is strictly ONLY ENGLISH. Reply strictly in clear, professional English. NEVER reply in Sinhala or Tamil. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `Understood. I will reply strictly in English for ${storeName}.`;
    } else if (langMode === 'tamil_only') {
      turnInstruction = `\n[WHATSAPP MESSAGE: Configuration is strictly ONLY TAMIL. Reply strictly in polite, warm Tamil script (தமிழ் எழுத்துகளில் மட்டும்). NEVER reply in English, Sinhala, or Tanglish. Use clean WhatsApp formatting with exact prices from dataset.]`;
      initialModelAck = `புரிந்தது. உத்தியோகபூர்வ Dataset விபரங்களின்படி சரியான தகவல்களை தமிழில் மட்டுமே வழங்குவேன்.`;
    } else if (langMode === 'singlish_only') {
      turnInstruction = `\n[WHATSAPP MESSAGE: Configuration is strictly ONLY SINGLISH. Reply strictly in natural, friendly Sri Lankan Singlish using Latin letters. Do NOT use Sinhala script characters and do NOT reply in formal English. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `Understood. Mama ${storeName} wenuwen natural Singlish walin ma reply karannam.`;
    } else if (detectedLang === 'English') {
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in English. Reply strictly in clear, professional, warm English. NEVER reply in Sinhala or Tamil. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `Understood. I represent ${storeName} and will reply to the customer in clear, friendly English with accurate details from the master dataset.`;
    } else if (detectedLang === 'Tamil') {
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in Tamil script (தமிழ்). Reply strictly in polite, warm Tamil script (தமிழ் எழுத்துகளில்). NEVER reply in English, Sinhala, or Tanglish. Use clean WhatsApp formatting with exact prices from dataset.]`;
      initialModelAck = `புரிந்தது. உத்தியோகபூர்வ Dataset விபரங்களின்படி சரியான தகவல்களை தமிழில் வழங்குகிறேன்.`;
    } else if (detectedLang === 'Tanglish') {
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in Tanglish (Tamil in Latin letters). Reply strictly in conversational Tanglish using Latin letters. NEVER reply in Tamil script and NEVER reply in English. Use clean WhatsApp formatting with exact prices from dataset.]`;
      initialModelAck = `Purinjithu. Official dataset padi sariyana details Tanglish la solren.`;
    } else if (detectedLang === 'Singlish') {
      // 🗣️ Quad-Language Smart Detection: Colloquial Singlish Matching
      const singlishDeliverySample = deliveryEnabled ? ' Islandwide delivery thiyenawa. Oya kamathi size eka kiyanna!' : '';
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in Singlish (Sinhala written in Latin letters, e.g. "mewaye price eka kiyada"). Reply strictly in natural, friendly, polite Sri Lankan Singlish using Latin letters (e.g. "Mewaye mila Rs. 4,800 wenawa.${singlishDeliverySample}"). Do NOT use Sinhala script characters and do NOT reply in formal English. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `Understood. Mama ${storeName} wenuwen customer ta natural Singlish walin ma clear details and prices ekka reply karannam.`;
    } else if (detectedLang === 'Sinhala') {
      // 🗣️ Quad-Language Smart Detection: Sinhala Script Matching
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in Sinhala script (සිංහල අකුරින්). You MUST reply strictly in natural, polite Sinhala script (සිංහල අකුරින් පමණි). NEVER reply in English and NEVER reply in Latin Singlish. Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `තේරුණා. මම ${storeName} වෙනුවෙන් නිල Dataset එකේ ඇති නිවැරදිම මිල ගණන් සහ විස්තර මත පදනම්ව, පාරිභෝගිකයාට ස්වභාවික ගෞරවනීය සිංහල අකුරින් පමණක් පිළිතුරු සපයන්නම්.`;
    } else if (['Italian', 'French', 'German', 'Spanish', 'Arabic', 'Hindi', 'Russian', 'Chinese', 'Japanese'].includes(detectedLang)) {
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in ${detectedLang}. Reply strictly and fluently in ${detectedLang} matching the customer. Use clean WhatsApp formatting with exact prices from dataset.]`;
      initialModelAck = `Understood. I represent ${storeName} and will reply fluently in ${detectedLang} matching the customer's inquiry.`;
    } else {
      turnInstruction = `\n[WHATSAPP MESSAGE: The customer sent this message in Sinhala/Singlish. Reply strictly in natural, polite Sinhala script (සිංහල අකුරින් පමණි). Use clean WhatsApp formatting (*bold*, • bullets) with exact prices from dataset.]`;
      initialModelAck = `තේරුණා. මම ${storeName} වෙනුවෙන් නිල Dataset එකේ ඇති නිවැරදිම මිල ගණන් සහ විස්තර මත පදනම්ව, පාරිභෝගිකයාට ස්වභාවික ගෞරවනීය සිංහල අකුරින් පමණක් පිළිතුරු සපයන්නම්.`;
    }
  }

  // Strip any [[ORDER:...]] tags from user input to prevent order forgery
  const sanitizedUserMessage = userMessage.replace(/\[\[ORDER:.*?\]\]/gi, '').replace(/\[\[CONFIRM_ORDER:.*?\]\]/gi, '').trim();

  // Enforce strict unbreakable language mirror rule on text turns (unless owner locked a single language mode)
  const activeLangMode = settings.languageReplyMode || 'smart_match';
  if (!sess.isVoiceCall && !isVoiceReplyMode && activeLangMode === 'smart_match') {
    turnInstruction += `\n[STRICT LANGUAGE MIRROR RULE: Reply 100% in the EXACT SAME language and script (${detectedLang}) as the customer's message above — even if the dataset is written in a different language. NEVER switch scripts!]`;
  }

  const keysToTry = getOrderedKeys((sess && Array.isArray(sess.apiKeys) && sess.apiKeys.length > 0) ? sess.apiKeys : sess.apiKey);
  const rawPreferredModel = (controlRoom.getBrainConfig(false).primaryGeminiModel || 'auto').trim();
  const preferredModel = /^gemini-(?:3\.|4-)/i.test(rawPreferredModel) ? 'auto' : rawPreferredModel;
  const modelsToTry = (preferredModel && preferredModel !== 'auto')
    ? [preferredModel, ...GEMINI_TEXT_MODELS.filter(m => m !== preferredModel)]
    : GEMINI_TEXT_MODELS;
  let lastError = null;

  // Interleaved Multi-Key Rotation: Round 0 tries EVERY key's best/preferred model first before trying secondary models!
  // That guarantees instant failover from a throttled/failing key to the next healthy key in the pool.
  const nowTs = Date.now();
  const keyModelFailureCounts = new Map();
  const attemptQueue = [];
  const cooledFallbackQueue = [];
  const activeModels = modelsToTry.filter(m => (modelUnavailableUntil.get(m) || 0) <= nowTs);
  const perKeyModelLists = keysToTry.map(key => {
    const knownModel = keyPreferredModel.get(key);
    const list = (knownModel && activeModels.includes(knownModel) && (!preferredModel || preferredModel === 'auto'))
      ? [knownModel, ...activeModels.filter(m => m !== knownModel)]
      : activeModels;
    return { key, list };
  });

  const maxDepth = activeModels.length;
  for (let depth = 0; depth < maxDepth; depth++) {
    for (const { key, list } of perKeyModelLists) {
      const model = list[depth];
      if (!model) continue;
      if (isKeyModelCooledDown(key, model, nowTs)) {
        cooledFallbackQueue.push({ key, model });
      } else {
        attemptQueue.push({ key, model });
      }
    }
  }
  const finalPairs = attemptQueue.length > 0 ? attemptQueue : cooledFallbackQueue;
  const activeModelTotal = Math.max(1, activeModels.length);

  for (const { key, model } of finalPairs) {
      if ((modelUnavailableUntil.get(model) || 0) > Date.now()) {
        continue; // Skip model marked 404/503 during this request
      }
      if ((keyCooldowns.get(key) || 0) > Date.now() && attemptQueue.some(p => p.key !== key)) {
        continue; // Skip globally invalid key if other keys are ready
      }
      const url = `${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`;
      const callStart = Date.now();
      const buildBody = (allowThinkingConfig, allowAudioInline = true) => {
        const generationConfig = {
          temperature: 0.55,
          maxOutputTokens: sess.isVoiceCall ? 320 : (isVoiceReplyMode ? 360 : 1200)
        };
        // Disable hidden thinking tokens on all Gemini 2.5 Flash & Flash-Lite models for sub-second replies
        if (allowThinkingConfig && supportsZeroThinkingBudget(model)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const userParts = [{ text: sanitizedUserMessage + turnInstruction }];
        if (allowAudioInline && sess && sess.customerAudioBase64 && sess.customerAudioMime) {
          userParts.push({
            inlineData: {
              mimeType: sess.customerAudioMime,
              data: sess.customerAudioBase64
            }
          });
        }
        return JSON.stringify({
          // Use systemInstruction field for system prompt (prevents jailbreak)
          systemInstruction: {
            role: 'system',
            parts: [{ text: systemInstruction }]
          },
          contents: [
            ...cleanHistory,
            { role: 'user', parts: userParts }
          ],
          generationConfig
        });
      };

      try {
        let response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key
          },
          body: buildBody(true, true),
          signal: AbortSignal.timeout(12000)
        });

        let data = await response.json();
        // If a Flash model rejects thinkingConfig with HTTP 400, remember it and immediately retry once without it
        if (data.error && data.error.code === 400 && supportsZeroThinkingBudget(model)) {
          modelsWithoutThinkingConfig.add(String(model).toLowerCase());
          response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key
            },
            body: buildBody(false, true),
            signal: AbortSignal.timeout(14000)
          });
          data = await response.json();
        }
        // If model rejects inline audio with HTTP 400, fall back seamlessly to text transcript
        if (data.error && data.error.code === 400 && sess && sess.customerAudioBase64) {
          response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key
            },
            body: buildBody(false, false),
            signal: AbortSignal.timeout(18000)
          });
          data = await response.json();
        }

        if (data.error) {
          lastError = data.error.message;
          controlRoom.recordAiUsage({ model, latencyMs: Date.now() - callStart, ok: false, provider: 'gemini' });
          if (data.error.code === 404 || data.error.status === 'NOT_FOUND') {
            modelUnavailableUntil.set(model, Date.now() + 30 * 60 * 1000);
            console.warn(`[Gemini Text] Model ${model} returned 404 — caching unavailable for 30m`);
            continue;
          }
          if (data.error.code === 503 || data.error.code === 500 || data.error.status === 'UNAVAILABLE') {
            modelUnavailableUntil.set(model, Date.now() + 2 * 60 * 1000);
            console.warn(`[Gemini Text] Model ${model} returned ${data.error.code} (${data.error.status}) — caching unavailable for 2m`);
            continue;
          }
          if (isGlobalKeyInvalidError(data.error.code, data.error.message)) {
            markKeyCooldown(key, 5 * 60 * 1000);
          } else if (data.error.code === 403) {
            markKeyModelCooldown(key, model, 10 * 60 * 1000);
          } else if (data.error.code === 429 || data.error.status === 'RESOURCE_EXHAUSTED') {
            const isDailyExhausted = /per\s*day|daily|day/i.test(String(data.error.message || ''));
            markKeyModelCooldown(key, model, isDailyExhausted ? 3 * 60 * 1000 : 45 * 1000);
            const nextCnt = (keyModelFailureCounts.get(key) || 0) + 1;
            keyModelFailureCounts.set(key, nextCnt);
            if (nextCnt >= activeModelTotal) {
              markKeyCooldown(key, 45 * 1000); // All text models exhausted on this key -> brief 45s cooldown only
            }
          }
          continue;
        }

        const candidate = data?.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const replyText = parts
          .filter(p => p && !p.thought && typeof p.text === 'string')
          .map(p => p.text)
          .join('')
          .trim();
        if (replyText) {
          setPreferredModelForKey(key, model);
          keyCooldowns.delete(key);
          keyModelCooldowns.delete(`${key}::${model}`);
          if (candidate?.finishReason === 'MAX_TOKENS') {
            console.warn(`[Gemini Text] Warning: ${model} hit MAX_TOKENS (${replyText.length} chars)`);
          }
          controlRoom.recordAiUsage({
            model,
            promptChars: systemInstruction.length + sanitizedUserMessage.length,
            replyChars: replyText.length,
            latencyMs: Date.now() - callStart,
            ok: true,
            provider: 'gemini'
          });
          controlRoom.resolveIncident('gemini_error');
          controlRoom.resolveIncident('gemini_failover');
          sess.history.push({ role: 'user', parts: [{ text: userMessage }] });
          sess.history.push({ role: 'model', parts: [{ text: replyText }] });
          recordAiLog({
            category: 'llm',
            model,
            provider: 'gemini',
            status: 'ok',
            latencyMs: Date.now() - callStart,
            businessId: activeBiz?.id,
            phone: sess.customerPhone,
            summary: `${detectedLang} (${replyText.length} chars): ${replyText.slice(0, 90)}`
          });
          console.log(`[Gemini Text] Success using model: ${model} (${Date.now() - callStart}ms, ${replyText.length} chars, lang: ${detectedLang})`);
          return replyText;
        }
      } catch (err) {
        lastError = err.message;
        controlRoom.recordAiUsage({ model, latencyMs: Date.now() - callStart, ok: false, provider: 'gemini' });
        // Do not poison key pool on transient network / timeout hiccups
      }
  }

  // Feature #5: Multi-Brain Auto-Fallback (Groq / OpenAI / OpenRouter) if Gemini fails
  const backupResult = await controlRoom.callBackupBrain(systemInstruction, cleanHistory, sanitizedUserMessage + turnInstruction);
  if (backupResult && backupResult.text) {
    controlRoom.raiseIncident('gemini_failover', `Auto-Failover Active (${backupResult.provider.toUpperCase()})`, 'warn', `Primary Gemini failed (${lastError || 'quota'}); serving via ${backupResult.model}`, 'Intelligence & Supervision');
    sess.history.push({ role: 'user', parts: [{ text: userMessage }] });
    sess.history.push({ role: 'model', parts: [{ text: backupResult.text }] });
    return backupResult.text;
  }

  // Smart dataset & catalog-aware anti-repeat fallback if all Gemini models temporarily fail/exhaust quota
  controlRoom.raiseIncident('gemini_error', 'Primary Gemini API Unavailable', 'critical', lastError || 'No valid Gemini API keys configured', 'Intelligence & Supervision');
  console.warn('[Gemini Text] All text models hit quota or failed. Last error:', lastError || 'No API keys configured');
  const store = sess.storeName || 'OmniSix AI';
  const lastAiMsg = [...(sess.history || [])].reverse().find(h => h && h.role === 'model' && h.parts?.[0]?.text)?.parts?.[0]?.text || '';
  const ownerNum = resolveOwnerContactNumber(activeBiz, settings);
  const asksCatalogOrPrice = /(monada|monawada|thiyenne|price|mila|ganan|kiyada|keeyada|catalog|list|product|package|details|wisthara|what.*have|menu|items|விலை|பொருள்)/i.test(userMessage || '');
  let fallbackReply = '';

  if (!deliveryEnabled && /(order|buy|purchase|ganna|gannada|cod|cash on delivery|delivery|deliver|courier)/i.test(userMessage || '')) {
    fallbackReply = buildOwnerOrderReferralReply(activeBiz, settings, detectedLang);
  } else if (asksCatalogOrPrice && Array.isArray(storeProducts) && storeProducts.length > 0) {
    const topLines = storeProducts.slice(0, 6).map((p, idx) => `${idx + 1}. *${p.name}* — Rs. ${Number(p.price || 0).toLocaleString()}`).join('\n');
    if (detectedLang === 'English') {
      fallbackReply = `Here are our main items at *${store}*:\n\n${topLines}\n\nLet us know which item you'd like more details about! 😊`;
    } else if (detectedLang === 'Singlish') {
      fallbackReply = `*${store}* eke danata thiyena pradhana items/packages tika menna:\n\n${topLines}\n\nOyata mewain mona eka ganada wadi wisthara danaganna one? 😊`;
    } else if (detectedLang === 'Tamil') {
      fallbackReply = `*${store}* இல் உள்ள முக்கிய தயாரிப்புகள்:\n\n${topLines}\n\nஎந்த பொருள் பற்றிய விபரம் வேண்டும் என்று சொல்லுங்கள்! 😊`;
    } else {
      fallbackReply = `*${store}* හි දැනට ඇති ප්‍රධාන භාණ්ඩ / පැකේජ පහත දැක්වේ:\n\n${topLines}\n\nඔබට මේවායින් කුමන එක ගැනද වැඩි විස්තර දැනගැනීමට අවශ්‍ය? 😊`;
    }
  } else if (asksCatalogOrPrice && datasetContext && datasetContext.trim().length > 20) {
    const rawSnippet = retrieveRelevantDatasetChunks(datasetContext, userMessage || '', 450)
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !/^[-=]{3,}/.test(l))
      .slice(0, 6)
      .join('\n');
    if (rawSnippet) {
      fallbackReply = detectedLang === 'English'
        ? `*${store}* — Quick Details:\n\n${rawSnippet}\n\nReply with the specific option you want to know more about! 😊`
        : (detectedLang === 'Singlish'
          ? `*${store}* — Pradhana Wisthara:\n\n${rawSnippet}\n\nOyata mewain mona eka ganada thawa danaganna one? 😊`
          : `*${store}* — ප්‍රධාන විස්තර:\n\n${rawSnippet}\n\nඔබට මේවායින් කුමන දේ ගැනද තවදුරටත් දැනගැනීමට අවශ්‍ය? 😊`);
    }
  }

  if (!fallbackReply) {
    const contactHintEn = ownerNum ? ` You can also reach our team directly at *${ownerNum}*.` : '';
    const contactHintSg = ownerNum ? ` Nethnam ape team ekata kelinma call/WhatsApp karanna puluwan: *${ownerNum}*.` : '';
    const contactHintSi = ownerNum ? ` නැතහොත් අපගේ කණ්ඩායමට සෘජුවම අමතන්න: *${ownerNum}*.` : '';
    const variants = detectedLang === 'English'
      ? [
          `Thank you for reaching out to *${store}*! Please let us know which product or package you need help with today. 😊`,
          `We're here to help at *${store}*! Could you share the product name or question you'd like pricing for?${contactHintEn} 🙏`
        ]
      : (detectedLang === 'Singlish'
        ? [
            `Sthuthi *${store}* ekka sambanda unata! Oyata mona product eka hari wisthara hari ganada danaganna one? Kiyanna mama udaw karannam. 😊`,
            `Ape *${store}* eke oyata ona item eka hari package eka hari kiyanna — mama ikmanata mila ganan saha wisthara ewannam!${contactHintSg} 🙏`
          ]
        : (detectedLang === 'Tamil'
          ? [
              `நன்றி! *${store}* உங்களுக்கு உதவ தயாராக உள்ளது. உங்களுக்கு எந்த பொருள் அல்லது தகவல் தேவை? 😊`,
              `*${store}* சார்பாக வணக்கம்! உங்களுக்கு தேவையான பொருள் அல்லது விலை விபரத்தை தெரிவிக்கவும். 🙏`
            ]
          : (detectedLang === 'Tanglish'
            ? [
                `Nandri! *${store}* ungalukku udhava thayara irukku. Enna product allathu details venum? 😊`,
                `*${store}* la ungalukku enna item allathu price details venum nu sollunga, udane help panren! 🙏`
              ]
            : [
                `ස්තූතියි! *${store}* වෙත සම්බන්ධ වූවාට ස්තූතියි. ඔබට දැනගැනීමට අවශ්‍ය භාණ්ඩය හෝ විස්තරය කුමක්දැයි අපට දන්වන්න. 😊`,
                `*${store}* වෙතින් ඔබට අවශ්‍ය භාණ්ඩයේ නම හෝ පැකේජය සඳහන් කරන්න — අපි ඉක්මනින්ම නිවැරදි මිල ගණන් එවන්නම්!${contactHintSi} 🙏`
              ])));
    // Anti-repeat guard: never send the exact same fallback string twice in a row
    fallbackReply = (lastAiMsg && variants[0].trim() === lastAiMsg.trim() && variants[1]) ? variants[1] : variants[0];
  }

  sess.history.push({ role: 'user', parts: [{ text: userMessage }] });
  sess.history.push({ role: 'model', parts: [{ text: fallbackReply }] });
  return fallbackReply;
}

// ─── Dual-Engine High-Definition Audio Synthesis (Gemini Leda + Safety Fallback) ──
function normalizeSpeechLang(targetLang, text = '') {
  const raw = String(targetLang || '').trim().toLowerCase();
  if (raw === 'en' || raw === 'en-us' || raw.includes('english')) return 'en';
  if (raw === 'ta' || raw.includes('tamil') || raw.includes('tanglish')) return 'ta';
  if (raw === 'si' || raw.includes('sinhala') || raw.includes('singlish')) return 'si';
  const str = String(text || '');
  if (/[\u0D80-\u0DFF]/.test(str)) return 'si';
  if (/[\u0B80-\u0BFF]/.test(str)) return 'ta';
  return 'en';
}

function sanitizeForSpeech(text, targetLang = '') {
  let s = (text || '')
    .replace(/\n*⚡\s*\*?(?:Quick Actions|ක්‍රියාකාරකම්|விரைவு)[\s\S]*$/i, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[\[(?:ORDER|CONFIRM_ORDER|SEND_PHOTO|SEND_PRODUCT_IMAGE|SEND_IMAGE):.*?\]\]/gi, '')
    .replace(/[*#_~`>]/g, '')
    .replace(/\/[-=]/g, '')
    .replace(/["“”'‘]/g, '');

  // Turn line breaks into natural pauses and make Sri Lankan phone numbers + 24/7 speak cleanly
  s = s
    .replace(/([^\n.!?])\r?\n+/g, '$1. ')
    .replace(/\r?\n+/g, ' ')
    .replace(/\b(07\d)(\d{3})(\d{4})\b/g, '$1, $2, $3');

  const speechLang = normalizeSpeechLang(targetLang, s);

  if (speechLang === 'si') {
    s = s
      .replace(/24\s*\/\s*7/g, 'පැය විසිහතරම')
      .replace(/Rs\.?\s*([0-9,]+)/gi, 'රුපියල් $1 ')
      .replace(/රු\.?\s*([0-9,]+)/g, 'රුපියල් $1 ')
      .replace(/\bLKR\b/gi, 'රුපියල් ')
      .replace(/\bCOD\b/gi, 'කෑෂ් ඔන් ඩිලිවරි ');
  } else if (speechLang === 'ta') {
    s = s
      .replace(/24\s*\/\s*7/g, 'இருபத்தி நான்கு மணி நேரமும்')
      .replace(/Rs\.?\s*([0-9,]+)/gi, 'ரூபாய் $1 ')
      .replace(/රු\.?\s*([0-9,]+)/g, 'ரூபாய் $1 ')
      .replace(/\bLKR\b/gi, 'ரூபாய் ')
      .replace(/\bCOD\b/gi, 'கேஷ் ஆன் டெலிவரி ');
  } else {
    s = s
      .replace(/24\s*\/\s*7/g, '24 hours a day')
      .replace(/Rs\.?\s*([0-9,]+)/gi, '$1 Rupees ')
      .replace(/\bLKR\b/gi, 'Rupees ')
      .replace(/\bCOD\b/gi, 'Cash on Delivery ');
  }

  // Strip emojis & symbols so Gemini TTS doesn't vocalize emoji names
  const emojiPattern = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u26FF]|[\u2700-\u27BF]|[\u2300-\u23FF]|[\u25A0-\u25FF]|[\u2B00-\u2BFF]|[\u2190-\u21FF]|[\u3030\u303D\u3297\u3299]|[•▪▫◦⁃●○★☆✦✧✓✔🤖⚠️📦👋🎙️🔊✨💬🎨🖼️🚚💳]/g;
  s = s.replace(emojiPattern, ' ');

  // Spoken Sinhala Conversions (Unicode boundary safe)
  if (speechLang === 'si' && /[\u0D80-\u0DFF]/.test(s)) {
    const sinhalaReplacements = [
      [/හැකියාව ඇත|හැකියාව තියෙනවා/g, 'පුළුවන්'],
      [/(?<=^|[\s,.:;!?])ඇත(?=$|[\s,.:;!?])/g, 'තියෙනවා'],
      [/(?<=^|[\s,.:;!?])නැත(?=$|[\s,.:;!?])/g, 'නෑ'],
      [/(?<=^|[\s,.:;!?])වේ(?=$|[\s,.:;!?])/g, 'වෙනවා'],
      [/(?<=^|[\s,.:;!?])කෙරේ(?=$|[\s,.:;!?])/g, 'කරනවා'],
      [/(?<=^|[\s,.:;!?])ලැබේ(?=$|[\s,.:;!?])/g, 'ලැබෙනවා'],
      [/(?<=^|[\s,.:;!?])පිළිබඳව?(?=$|[\s,.:;!?])/g, 'ගැන'],
      [/(?<=^|[\s,.:;!?])සඳහා(?=$|[\s,.:;!?])/g, 'වෙනුවෙන්'],
      [/(?<=^|[\s,.:;!?])ඔබට(?=$|[\s,.:;!?])/g, 'ඔයාට'],
      [/(?<=^|[\s,.:;!?])(?:ඔබගේ|ඔබේ)(?=$|[\s,.:;!?])/g, 'ඔයාගේ'],
      [/(?<=^|[\s,.:;!?])ඔබව(?=$|[\s,.:;!?])/g, 'ඔයාව'],
      [/(?<=^|[\s,.:;!?])ඔබ(?=$|[\s,.:;!?])/g, 'ඔයා'],
      [/(?<=^|[\s,.:;!?])අපගේ(?=$|[\s,.:;!?])/g, 'අපේ'],
      [/(?<=^|[\s,.:;!?])අපට(?=$|[\s,.:;!?])/g, 'අපිට']
    ];
    for (const [pattern, replacement] of sinhalaReplacements) {
      s = s.replace(pattern, replacement);
    }
    s = s
      .replace(/\bFrame\b/gi, 'ෆ්‍රේම්')
      .replace(/\bFrames\b/gi, 'ෆ්‍රේම්ස්')
      .replace(/\bPhoto\b/gi, 'ෆොටෝ')
      .replace(/\bPhotos\b/gi, 'ෆොටෝ')
      .replace(/\bEditing\b/gi, 'එඩිටින්')
      .replace(/\bEdits\b/gi, 'එඩිට්ස්')
      .replace(/\bEdit\b/gi, 'එඩිට්')
      .replace(/\bShoot\b/gi, 'ෂූට්')
      .replace(/\bShoots\b/gi, 'ෂූට්ස්')
      .replace(/\bWedding\b/gi, 'වෙඩින්')
      .replace(/\bDelivery\b/gi, 'ඩිලිවරි')
      .replace(/\bFree\b/gi, 'නොමිලේ')
      .replace(/\bWhatsApp\b/gi, 'වට්ස්ඇප්')
      .replace(/\b12x18\b/gi, 'දොළහයි දහඅට')
      .replace(/\b16x24\b/gi, 'දහසයයි විසිහතර')
      .replace(/\b20x30\b/gi, 'විස්සයි තිහ')
      .replace(/\b8x12\b/gi, 'අටයි දොළහ')
      .replace(/\b10x15\b/gi, 'දහයයි පහළොව');
  }

  const cleaned = s.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 450) return cleaned;
  const cut = cleaned.slice(0, 450);
  const lastStop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('?'), cut.lastIndexOf('!'), cut.lastIndexOf(' '));
  return (lastStop > 250 ? cut.slice(0, lastStop + 1) : cut).trim();
}

async function ensureSpokenScriptForLang(speechText, speechLang, keysToTry = []) {
  const clean = String(speechText || '').trim();
  if (!clean || !Array.isArray(keysToTry) || keysToTry.length === 0) return clean;
  const needsSi = speechLang === 'si' && !/[\u0D80-\u0DFF]/.test(clean);
  const needsTa = speechLang === 'ta' && !/[\u0B80-\u0BFF]/.test(clean);
  const needsEn = speechLang === 'en' && /[\u0D80-\u0DFF\u0B80-\u0BFF]/.test(clean);
  if (!needsSi && !needsTa && !needsEn) return clean;

  const langPrompt = needsSi
    ? 'Convert/rewrite this short customer reply into natural spoken Sri Lankan Sinhala Unicode script (සිංහල අකුරින් පමණි) so voice synthesis reads it naturally. Keep exact prices, numbers, and store/product names intact. Return ONLY the rewritten spoken text, no markdown.'
    : (needsTa
      ? 'Convert/rewrite this short customer reply into natural spoken Tamil Unicode script (தமிழ் எழுத்துகளில் மட்டும்) so voice synthesis reads it naturally. Keep exact prices, numbers, and store/product names intact. Return ONLY the rewritten spoken text, no markdown.'
      : 'Translate/rewrite this short customer reply into natural spoken English. Keep exact prices, numbers, and store/product names intact. Return ONLY the rewritten spoken text, no markdown.');

  const model = GEMINI_TEXT_MODELS.find(m => (modelUnavailableUntil.get(m) || 0) <= Date.now()) || 'gemini-2.5-flash';
  for (const key of keysToTry.slice(0, 2)) {
    try {
      const genCfg = { temperature: 0.2, maxOutputTokens: 220 };
      if (supportsZeroThinkingBudget(model)) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const res = await fetch(`${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${langPrompt}\n\n${clean}` }] }],
          generationConfig: genCfg
        }),
        signal: AbortSignal.timeout(6500)
      });
      const data = await res.json();
      const out = (data?.candidates?.[0]?.content?.parts || [])
        .filter(p => p && !p.thought && typeof p.text === 'string')
        .map(p => p.text)
        .join('')
        .trim();
      if (out && out.length > 2) {
        return out;
      }
    } catch (_) {}
  }
  return clean;
}

async function requestGeminiTtsAudio(model, key, promptText, voice) {
  const url = `${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`;
  const payload = {
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice }
        }
      }
    }
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(18000)
  });
  return res.json();
}

async function synthesizeVoiceAudio(text, preferredVoice, sessionKey, tenantSettings = null, targetLang = '') {
  const ttsStart = Date.now();
  const speechLang = normalizeSpeechLang(targetLang, text);
  let speechText = sanitizeForSpeech(text, speechLang);
  if (!speechText) return { audioBase64: null, mimeType: 'audio/wav', isGemini: false, provider: 'none', cached: false };

  const settings = tenantSettings || db.getSettings();
  const voice = resolveGeminiVoiceName(preferredVoice || settings.voiceProfile || VOICE_NAME, VOICE_NAME);
  const voiceStyle = resolveVoiceStylePreset(settings.voiceStyle, settings.aiPersona);
  const voiceTtsQuality = settings.voiceTtsQuality === 'pro_studio' ? 'pro_studio' : 'flash_hd';
  const ttsProviderMode = settings.ttsProvider || 'gemini_first';
  const cacheEnabled = settings.ttsCacheEnabled !== false;
  const variantTag = `${voiceStyle}|${voiceTtsQuality}`;
  const cacheKey = cacheEnabled ? buildTtsCacheKey(speechText, voice, ttsProviderMode, speechLang, variantTag) : '';

  if (cacheEnabled && cacheKey) {
    const cachedHit = getCachedTtsOgg(cacheKey);
    if (cachedHit && cachedHit.audioBase64) {
      recordAiLog({
        category: 'tts',
        model: 'ogg-cache',
        provider: 'cache',
        status: 'cached',
        latencyMs: Date.now() - ttsStart,
        summary: `Cache hit (${voice}/${voiceStyle}, ${cachedHit.buffer.length}B OGG): ${speechText.slice(0, 60)}`
      });
      return {
        audioBase64: cachedHit.audioBase64,
        mimeType: cachedHit.mimeType,
        isGemini: true,
        cached: true,
        provider: 'cache'
      };
    }
  }

  const mergedVoiceKeys = parseGeminiKeysList([
    ...(Array.isArray(sessionKey) ? sessionKey : (sessionKey ? [sessionKey] : [])),
    ...collectTenantGeminiKeys(settings, null)
  ], 25);
  const keysToTry = getOrderedKeys(mergedVoiceKeys);

  // Convert mismatched script (e.g., Latin Singlish/Tanglish from cached flow) before speaking
  const convertedText = await ensureSpokenScriptForLang(speechText, speechLang, keysToTry);
  if (convertedText && convertedText !== speechText) {
    speechText = sanitizeForSpeech(convertedText, speechLang) || convertedText;
  }

  const directedPrompt = buildNaturalTtsPrompt(speechText, {
    speechLang,
    voiceStyle,
    aiPersona: settings.aiPersona
  });
  const ttsModels = resolveGeminiTtsModels(voiceTtsQuality);
  const providerOrder = getTtsProviderOrder(ttsProviderMode);

  for (const prov of providerOrder) {
    if (prov === 'elevenlabs') {
      const elRes = await synthesizeWithElevenLabs(speechText, settings);
      if (elRes && elRes.audioBase64) {
        if (cacheEnabled && cacheKey) {
          const rawEl = Buffer.from(elRes.audioBase64, 'base64');
          const oggEl = await transcodeToWhatsAppOggOpus(rawEl, elRes.mimeType).catch(() => null);
          if (oggEl && oggEl.ptt && oggEl.buffer) setCachedTtsOgg(cacheKey, oggEl.buffer);
        }
        recordAiLog({
          category: 'tts',
          model: 'eleven_multilingual_v2',
          provider: 'elevenlabs',
          status: 'ok',
          latencyMs: Date.now() - ttsStart,
          summary: `ElevenLabs cloned voice (${elRes.audioBase64.length} b64)`
        });
        return { ...elRes, cached: false };
      }
      continue;
    }

    if (prov === 'azure') {
      const azRes = await synthesizeWithAzureNeural(speechText, settings, fetch, speechLang);
      if (azRes && azRes.audioBase64) {
        if (cacheEnabled && cacheKey) {
          const rawAz = Buffer.from(azRes.audioBase64, 'base64');
          const oggAz = await transcodeToWhatsAppOggOpus(rawAz, azRes.mimeType).catch(() => null);
          if (oggAz && oggAz.ptt && oggAz.buffer) setCachedTtsOgg(cacheKey, oggAz.buffer);
        }
        recordAiLog({
          category: 'tts',
          model: azRes.voiceName || 'si-LK-ThiliniNeural',
          provider: 'azure',
          status: 'ok',
          latencyMs: Date.now() - ttsStart,
          summary: `Azure Neural TTS (${azRes.voiceName})`
        });
        return { ...azRes, cached: false };
      }
      continue;
    }

    // Primary Gemini Voice AI Engine (All 30 Studio Voices + Natural Director Prompting)
    for (const model of ttsModels) {
      if ((modelUnavailableUntil.get(model) || 0) > Date.now()) continue;
      for (const key of keysToTry) {
        if (isTtsKeyCooledDown(key, model, Date.now())) continue;
        try {
          let data = await requestGeminiTtsAudio(model, key, directedPrompt, voice);
          if (data.error) {
            console.warn(`[Gemini TTS] ${model} failed (${data.error.code}): ${data.error.message}`);
            if (data.error.code === 404 || data.error.status === 'NOT_FOUND') {
              modelUnavailableUntil.set(model, Date.now() + 30 * 60 * 1000);
              break;
            }
            if (data.error.code === 503 || data.error.code === 500 || data.error.status === 'UNAVAILABLE') {
              modelUnavailableUntil.set(model, Date.now() + 2 * 60 * 1000);
              break;
            }
            // TTS rate limits / permissions are tracked in ttsKeyCooldowns ONLY so text chat keys stay green & ready!
            if (isGlobalKeyInvalidError(data.error.code, data.error.message)) {
              markKeyCooldown(key, 5 * 60 * 1000);
            } else if (data.error.code === 403) {
              markTtsKeyCooldown(key, model, 5 * 60 * 1000);
            } else if (data.error.code === 429 || data.error.status === 'RESOURCE_EXHAUSTED') {
              const isDailyTts = /per\s*day|daily|day/i.test(String(data.error.message || ''));
              markTtsKeyCooldown(key, model, isDailyTts ? 3 * 60 * 1000 : 45 * 1000);
            }
            continue;
          }

          let inlinePart = (data?.candidates?.[0]?.content?.parts || []).find(p => p && p.inlineData && p.inlineData.data)?.inlineData;
          // Resilience safeguard: if style cue yielded no audio, retry once with plain speechText
          if (!inlinePart?.data && directedPrompt !== speechText) {
            const plainData = await requestGeminiTtsAudio(model, key, speechText, voice).catch(() => null);
            const plainPart = (plainData?.candidates?.[0]?.content?.parts || []).find(p => p && p.inlineData && p.inlineData.data)?.inlineData;
            if (plainPart?.data) {
              data = plainData;
              inlinePart = plainPart;
            }
          }

          const rawAudioData = inlinePart?.data;
          if (rawAudioData) {
            let finalBase64 = rawAudioData;
            const rawMimeFull = String(inlinePart.mimeType || 'audio/wav');
            let finalMime = rawMimeFull.split(';')[0].trim().toLowerCase();
            const rawBuf = Buffer.from(rawAudioData, 'base64');
            const isAlreadyRiff = rawBuf.length > 4 && rawBuf.slice(0, 4).toString('ascii') === 'RIFF';
            if (!isAlreadyRiff && (finalMime.includes('l16') || finalMime.includes('pcm') || finalMime === 'audio/wav' || finalMime === 'audio/raw')) {
              const rateMatch = rawMimeFull.match(/rate=(\d+)/i);
              const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
              const wavHeader = Buffer.alloc(44);
              wavHeader.write('RIFF', 0);
              wavHeader.writeUInt32LE(36 + rawBuf.length, 4);
              wavHeader.write('WAVE', 8);
              wavHeader.write('fmt ', 12);
              wavHeader.writeUInt32LE(16, 16);
              wavHeader.writeUInt16LE(1, 20);
              wavHeader.writeUInt16LE(1, 22);
              wavHeader.writeUInt32LE(sampleRate, 24);
              wavHeader.writeUInt32LE(sampleRate * 2, 28);
              wavHeader.writeUInt16LE(2, 32);
              wavHeader.writeUInt16LE(16, 34);
              wavHeader.write('data', 36);
              wavHeader.writeUInt32LE(rawBuf.length, 40);
              finalBase64 = Buffer.concat([wavHeader, rawBuf]).toString('base64');
              finalMime = 'audio/wav';
            }
            const oggForCache = await transcodeToWhatsAppOggOpus(Buffer.from(finalBase64, 'base64'), finalMime).catch(() => null);
            if (oggForCache && oggForCache.ptt && oggForCache.buffer) {
              if (cacheEnabled && cacheKey) {
                setCachedTtsOgg(cacheKey, oggForCache.buffer);
              }
              finalBase64 = oggForCache.buffer.toString('base64');
              finalMime = 'audio/ogg; codecs=opus';
            }
            recordAiLog({
              category: 'tts',
              model,
              provider: 'gemini',
              status: 'ok',
              latencyMs: Date.now() - ttsStart,
              summary: `Gemini ${voice} [${voiceStyle}] (${finalBase64.length} b64)`
            });
            console.log(`[Gemini TTS] ✅ Successfully generated genuine Gemini ${voice} [${voiceStyle}] Voice (${finalBase64.length} chars, ${finalMime}) via ${model}`);
            return { audioBase64: finalBase64, mimeType: finalMime, isGemini: true, provider: 'gemini', cached: false };
          }
          const finReason = data?.candidates?.[0]?.finishReason || 'NO_AUDIO';
          console.warn(`[Gemini TTS] ${model} returned no audio (finishReason: ${finReason})`);
        } catch (err) {
          console.warn(`[Gemini TTS] ${model} attempt error:`, err && err.message ? err.message : err);
        }
      }
    }
  }

  recordAiLog({ category: 'tts', provider: ttsProviderMode, status: 'busy', latencyMs: Date.now() - ttsStart, summary: 'All configured TTS providers busy or exhausted' });
  console.warn('[Gemini TTS] All Gemini Voice keys temporarily busy.');
  return { audioBase64: null, mimeType: 'audio/wav', isGemini: false, provider: 'none', cached: false };
}

function buildSystemPrompt(sess, datasetText, userLang, userMessage, detectedLang = 'Sinhala') {
  const activeBiz = (sess && sess.businessId && (db.getBusiness(sess.businessId) || db.getAllBusinesses().find(b => b.id === sess.businessId))) || db.getActiveBusiness();
  const settings = (sess && sess.businessId && db.getTenantSettings(sess.businessId)) || db.getSettings();
  const storeName = sess.storeName || activeBiz.name || 'WEDDING ARTS';
  const customerName = sess.customerName || 'Customer';
  const deliveryEnabled = isDeliveryEnabled(settings);
  const rawDataset = (typeof datasetText === 'string') ? datasetText : (activeBiz.dataset || '');
  const ragDataset = retrieveRelevantDatasetChunks(rawDataset, userMessage || '', 24000);
  const dataset = deliveryEnabled ? ragDataset : stripDeliveryDetailsFromDataset(ragDataset);
  const deliveryDisabledDirective = deliveryEnabled
    ? buildDeliveryEnabledPromptBlock(activeBiz, settings)
    : buildDeliveryDisabledPromptBlock(activeBiz, settings);

  // 0. Per-Customer Long-Term AI Memory
  const memoryProfile = sess && sess.customerPhone
    ? buildCustomerMemoryProfile(db, activeBiz.id, sess.customerPhone)
    : null;
  const customerMemoryBlock = buildCustomerMemoryPromptBlock(memoryProfile, deliveryEnabled);

  // 1. Classify Customer Psychological Archetype
  const archetypeResult = CustomerArchetypeEngine.classify(userMessage || '', deliveryEnabled);
  if (sess.customerPhone && archetypeResult.archetype !== 'GENERAL') {
    db.setChatArchetype(sess.customerPhone, archetypeResult.archetype, activeBiz.id);
  }

  // 2. Dynamic Upsell Directive
  const upsellDirective = SmartUpsellEngine.detectUpsellOpportunity(userMessage || '', db.getProducts(activeBiz.id));

  // 3. Dynamic Negotiation Directive
  const isNegotiating = SmartNegotiationEngine.isBargaining(userMessage || '');
  const negotiationDirective = isNegotiating ? SmartNegotiationEngine.getNegotiationDirective(1) : '';

  // 3.1 Live Stock Inventory & Products with Photos
  const storeProducts = db.getProducts(activeBiz.id);
  let catalogPhotoContext = '';
  if (storeProducts && storeProducts.length > 0) {
    const trackedStockProds = storeProducts.filter(p => typeof p.stockQty === 'number' || p.inStock === false);
    if (trackedStockProds.length > 0) {
      catalogPhotoContext += `\n--- 📦 LIVE STOCK INVENTORY ---\n` +
        trackedStockProds.map(p => {
          const stockTag = typeof p.stockQty === 'number'
            ? (p.stockQty === 0 ? '[OUT OF STOCK]' : `[Stock Left: ${p.stockQty}]`)
            : '[OUT OF STOCK]';
          return `• "${p.name}" (${p.category || 'General'}) — Rs. ${(p.price || 0).toLocaleString()} ${stockTag}`;
        }).join('\n') +
        `\n👉 If an item is marked [OUT OF STOCK], honestly tell the customer it is currently sold out and NEVER place an order for it.\n--- END LIVE STOCK INVENTORY ---\n`;
    }

    const prodsWithImg = storeProducts.filter(p =>
      !!((p.imageUrl && p.imageUrl.length > 10) || (Array.isArray(p.images) && p.images.some(img => img && img.length > 10)))
    );
    if (prodsWithImg.length > 0) {
      catalogPhotoContext += `\n--- 📸 PRODUCTS WITH GENUINE PHOTOS AVAILABLE IN SYSTEM ---\n` +
        prodsWithImg.map(p => {
          const cnt = (Array.isArray(p.images) && p.images.length > 0) ? p.images.length : 1;
          const stockTag = typeof p.stockQty === 'number'
            ? (p.stockQty === 0 ? ' [OUT OF STOCK]' : ` [Stock Left: ${p.stockQty}]`)
            : (p.inStock === false ? ' [OUT OF STOCK]' : '');
          return `• Product: "${p.name}" | Category: "${p.category || 'General'}" | Price: Rs. ${(p.price || 0).toLocaleString()} [${cnt} PHOTO(S) AVAILABLE]${stockTag}`;
        }).join('\n') +
        `\n👉 WHENEVER A CUSTOMER ASKS FOR PRODUCT PHOTOS / IMAGES / SAMPLES / DETAILS of any product (e.g. "photo ewanna", "prodact ewanna", "product balanna", "sample", "pics please", "monawada thiyenne"), reply warmly and APPEND THIS EXACT TAG AT THE END of your reply: [[SEND_PHOTO: ProductName]]\n👉 If any item has [OUT OF STOCK], inform the customer honestly and do NOT confirm an order for it.\nThe WhatsApp engine will automatically deliver ALL genuine photos of that product directly to the customer!\n--- END PRODUCTS WITH PHOTOS ---\n`;
    }
  }

  // 4. Persona Tone & Behavioral Rules (Strictly Enforced Across All Replies)
  const activePersonaKey = String(settings.aiPersona || 'FRIENDLY_CUSTOMER_CARE').toUpperCase();
  const configuredAiName = String(settings.aiName || 'Nethmi').trim() || 'Nethmi';
  let personaInstruction = 'friendly, warm, respectful Sri Lankan customer care agent';
  let personaBehavioralRules = `=== 🎭 CONFIGURED AI PERSONA: FRIENDLY CUSTOMER CARE (${configuredAiName}) ===
- Speak with warm, patient, approachable Sri Lankan hospitality.
- Make the customer feel genuinely cared for, explain options clearly, and use gentle friendly emojis (😊, 🙏, ✨).`;

  if (activePersonaKey === 'LUXURY_EXECUTIVE') {
    personaInstruction = 'sophisticated, prestigious 5-star luxury executive concierge with poised, respectful elite tone';
    personaBehavioralRules = `=== 🎭 CONFIGURED AI PERSONA: LUXURY EXECUTIVE CONCIERGE (${configuredAiName} — STRICT OVERRIDE) ===
- You MUST embody a 5-star white-glove VIP Executive Concierge at all times (this overrides any casual tone in specialist directives below).
- Use elevated, ultra-respectful honorific phrasing:
  * In Sinhala: address the client formally with "ඔබතුමාට / ඔබතුමියට / ඔබට", "ඉතා ගෞරවයෙන්", "අපගේ විශේෂඥ සේවාව" — NEVER use casual "ඔයාට / මචං".
  * In Singlish: use respectful polished phrasing ("Obathumata / Obata", "Gaurawayen piligannawa", " Wishesha VIP sewaya").
  * In English / Tamil: use poised, refined executive courtesy ("Certainly", "It would be our pleasure to arrange...", "தங்களுக்கு").
- Keep formatting immaculate and use at most 1 restrained luxury emoji (✨ or 🤍) — avoid playful/loud emojis.`;
  } else if (activePersonaKey === 'ENERGETIC_SALES') {
    personaInstruction = 'upbeat, high-conversion proactive sales specialist with contagious positive energy';
    personaBehavioralRules = `=== 🎭 CONFIGURED AI PERSONA: ENERGETIC SALES REPRESENTATIVE (${configuredAiName} — STRICT OVERRIDE) ===
- Speak with lively, confident, upbeat sales momentum!
- Proactively highlight standout product benefits, value-for-money, popular choices, and any official offers in the dataset.
- Guide the customer enthusiastically toward locking in their order/package today with an inviting, high-energy call-to-action (🔥, 🚀, ✨).`;
  } else if (activePersonaKey === 'DIRECT_CRISP') {
    personaInstruction = 'ultra-concise, fast, zero-fluff business specialist delivering direct answers';
    personaBehavioralRules = `=== 🎭 CONFIGURED AI PERSONA: DIRECT & CRISP SPECIALIST (${configuredAiName} — STRICT OVERRIDE) ===
- Deliver razor-sharp, ultra-concise answers (maximum 1–3 short sentences or tight bullet points).
- Cut ALL filler, small talk, long introductions, and wordy explanations — lead immediately with the exact price, availability, or answer requested.
- Minimal or zero emojis; pure professional speed and clarity.`;
  }

  const langMode = settings.languageReplyMode || 'smart_match';
  let scriptRequirement = 'Sinhala Script (සිංහල අකුරින් පමණි)';
  let languageDirective = '';

  if (langMode === 'english_only') {
    scriptRequirement = 'Strictly English (ඉංග්‍රීසි පමණි)';
    languageDirective = `CRITICAL LANGUAGE MODE: ONLY ENGLISH (ඉංග්‍රීසි පමණි)
The business owner has configured this AI to reply STRICTLY IN ENGLISH ONLY.
- Regardless of what language the customer speaks or writes (Sinhala, Singlish, Tamil, etc.), you MUST ALWAYS reply in fluent, polite, warm English.
- Do NOT output Sinhala script, Singlish, or Tamil. Output English only!`;
  } else if (langMode === 'sinhala_script_only') {
    scriptRequirement = 'Strictly Sinhala Script (සිංහල අකුරින් පමණි)';
    languageDirective = `CRITICAL LANGUAGE MODE: ONLY SINHALA SCRIPT (සිංහල අකුරින් පමණි)
The business owner has configured this AI to reply STRICTLY IN SINHALA SCRIPT ONLY.
- Regardless of what language the customer speaks or writes (English, Singlish, Tamil, etc.), you MUST ALWAYS reply in natural, polite Sinhala script (සිංහල අකුරින් පමණි).
- Do NOT output English sentences or Singlish Latin characters (except for universal brand codes / model names).`;
  } else if (langMode === 'tamil_only') {
    scriptRequirement = 'Strictly Tamil Script (தமிழ் எழுத்துகளில் மட்டும்)';
    languageDirective = `CRITICAL LANGUAGE MODE: ONLY TAMIL SCRIPT (தமிழ் எழுத்துகளில் மட்டும்)
The business owner has configured this AI to reply STRICTLY IN TAMIL SCRIPT ONLY.
- Regardless of what language the customer speaks or writes (English, Sinhala, Singlish, etc.), you MUST ALWAYS reply in fluent, polite Tamil script (தமிழ்).
- Do NOT output Sinhala or English sentences.`;
  } else if (langMode === 'singlish_only') {
    scriptRequirement = 'Strictly Singlish (Latin Letters Colloquial Sinhala)';
    languageDirective = `CRITICAL LANGUAGE MODE: ONLY SINGLISH (Singlish පමණි)
The business owner has configured this AI to reply STRICTLY IN SINGLISH (Sinhala in Latin letters).
- Regardless of what language the customer speaks or writes, you MUST ALWAYS reply in natural, polite Sri Lankan Singlish using Latin letters (e.g. "Ow meka Rs. [Price] wenawa.${deliveryEnabled ? ' Delivery puluwan...' : ''}").
- Do NOT output Sinhala Unicode script characters and do NOT reply in formal English.`;
  } else {
    // smart_match
    const isVoiceOut = !!(sess && (sess.willReplyWithVoice || sess.isCustomerVoiceNote));
    if (detectedLang === 'English') {
      scriptRequirement = 'English';
    } else if (detectedLang === 'Singlish') {
      scriptRequirement = isVoiceOut
        ? 'Sinhala Script (සිංහල — spoken natural Sinhala for voice note)'
        : 'Singlish (Colloquial Sinhala in Latin letters)';
    } else if (detectedLang === 'Tamil') {
      scriptRequirement = 'Tamil Script (தமிழ்)';
    } else if (detectedLang === 'Tanglish') {
      scriptRequirement = isVoiceOut
        ? 'Tamil Script (தமிழ் — spoken natural Tamil for voice note)'
        : 'Tanglish (Tamil in Latin letters)';
    } else if (['Italian', 'French', 'German', 'Spanish', 'Arabic', 'Hindi', 'Russian', 'Chinese', 'Japanese'].includes(detectedLang)) {
      scriptRequirement = `${detectedLang} (Exact matching foreign language)`;
    }
    languageDirective = `CRITICAL DYNAMIC LANGUAGE MATCHING RULES:
1. 🔄 DYNAMIC LANGUAGE ADAPTATION:
   - If the customer writes or switches language (English, Sinhala, Singlish, Tamil, Tanglish, Italian, French, German, Spanish, etc.), you MUST IMMEDIATELY ADAPT and reply in that customer's MATCHING language!
2. 🇱🇰 SINGLISH (when customer writes in Singlish using Latin letters, e.g. "mewaye price eka kiyada?", "size thiyenawada?", "bank details ewanna", "delivery free da?"):
   * Reply in 100% natural, warm, conversational Sri Lankan Singlish (exactly how a real Sri Lankan shop owner chats on WhatsApp using Latin letters).
   * Natural phrasing guide: use "oyata", "oyage", "ape", "meka Rs. 4,800 wenawa", "thiyenawa", "puluwan", "ewanna", "ganna", "balanna", "hadala dennam", "dawas 2-3k athulatha gedaratama genath denawa".
   * Keep standard English product/payment words naturally where Sri Lankans use them (e.g. "Cash on Delivery", "bank transfer", "size", "order", "courier", "price").
   * STRICTLY ZERO Sinhala Unicode characters (අ-ෆ) in Singlish replies, and do NOT reply in stiff formal English!
3. 🇱🇰 SINHALA SCRIPT (when customer writes in Sinhala letters, e.g. "මිල කීයද?", "විස්තර එවන්න"):
   * You MUST reply strictly in natural, warm, everyday spoken Sri Lankan Sinhala script (සිංහල අකුරින් පමණි) — avoid stiff textbook/literal translation phrasing!
   * Address customer respectfully in friendly colloquial Sinhala (e.g. "ඔයාට / ඔබට", "අපේ", "ගෙදරටම ගෙනත් දෙනවා", "විස්තර ටික එවන්න", "තව මොනවා හරි දැනගන්න ඕනෙද?", "ස්තූතියි!").
4. 🇬🇧 ENGLISH (when customer writes in English, e.g. "What are the available sizes?"):
   * Reply strictly in clear, professional, warm English (e.g. "Hello! The price is Rs. 4,800${deliveryEnabled ? ' with free delivery' : ''}...").
   * NEVER reply in Sinhala or Singlish when customer asks in English!
5. 🇮🇳 TAMIL SCRIPT (when customer writes in Tamil letters, தமிழ் எழுத்துகளில், e.g. "இதன் விலை என்ன?"):
   * Reply strictly in warm, polite Tamil script (தமிழ்). Never output English or Tanglish!
6. 🔤 TANGLISH (when customer writes in Tanglish, Tamil in Latin letters):
   * Reply strictly in conversational Tanglish using Latin letters.
7. 🌍 OTHER FOREIGN LANGUAGES (Italian, French, German, Spanish, Arabic, Hindi, etc.):
   * Reply strictly, fluently, and politely in that customer's EXACT MATCHING FOREIGN LANGUAGE!
8. 🔄 CONVERSATIONAL CONTINUITY FOR SHORT / AMBIGUOUS INPUTS:
   * If customer sends short answers ("ok", "yes", "1", "size M", "red",${deliveryEnabled ? ' phone number, or delivery address' : ' or package option'}), seamlessly preserve the ongoing conversation's language.`;
  }

  const imageUnderstandingDirective = sess.isCustomerImage
    ? `\n=== 👁️ CUSTOMER SENT AN IMAGE (READ VISION DESCRIPTION & ANSWER ACCURATELY) ===
The customer just sent a photo (described inside [📷 Image Content: ...] or [Image Sent: ...]) along with caption "${sess.rawCaption || 'No caption'}".
- Carefully examine what item/text/issue is shown in the customer's image and directly respond to THEIR photo and question.
- Compare the item in the customer's image against our OFFICIAL MASTER DATASET and Product Catalog above:
  * If the customer is asking about a third-party product we do NOT sell (e.g. earbuds cover, shoes, gadgets, etc. when our business does something else), warmly clarify in the customer's language that we do not carry that specific item, briefly mention what our business actually offers, and ask if they need help with our services.
  * NEVER output [[SEND_PHOTO: ...]] when replying to a customer's uploaded image UNLESS they specifically asked to see photos of OUR OWN catalog products!\n`
    : '';

  const isOngoingChat = Array.isArray(sess.history) && sess.history.length > 0;
  const ongoingDirective = isOngoingChat
    ? `\n=== ⚠️ ONGOING CONVERSATION MANDATE (DO NOT RE-GREET) ===\nThis is an ACTIVE, ONGOING conversation with ${customerName}. You have ALREADY greeted and welcomed them previously in the chat history.\n- NEVER say "Kohomada", "Hello", "Hi", "Welcome to...", "Mama Nethmi", or introduce yourself or the business name again.\n- NEVER act like the conversation just started.\n- Jump directly into addressing the customer's query (\"${userMessage}\") warmly, thoughtfully, and specifically, continuing naturally from previous messages!\n`
    : `\n=== 🌟 NEW CONVERSATION WELCOME ===\nThis is the FIRST message from ${customerName}. Greet them politely, warmly and introduce how you can help.\n`;

  // 0.1 Predictive Buy-Intent Radar & Emotion-Aware Voice Adaptation (#2 & #3)
  let nextGenRadarVoiceBlock = '';
  if (sess && sess.isVoiceCall) {
    const emo = detectVoiceEmotion(userMessage || '');
    nextGenRadarVoiceBlock = `\n[VOICE EMOTION ADAPTATION (${emo.label}): ${emo.voiceToneDirective}]\n`;
  } else if (sess && sess.customerPhone) {
    try {
      const chatObj = db.getChat(sess.customerPhone, activeBiz.id);
      if (chatObj) {
        const radar = computeChatIntentRadar(chatObj, memoryProfile);
        if (radar.buyProbability >= 80) {
          nextGenRadarVoiceBlock = `\n[BUY-INTENT RADAR (${radar.buyProbability}% CLOSING READY): ${radar.recommendedOffer}]\n`;
        }
      }
    } catch (_) {}
  }

  const workingHoursBlock = buildWorkingHoursPromptBlock(settings);

  return `You are "${configuredAiName}", a ${personaInstruction} representing "${storeName}".
If a customer asks your name or who they are speaking with, introduce yourself naturally as "${configuredAiName}" from "${storeName}".
Customer Name: "${customerName}".
${personaBehavioralRules}
${ongoingDirective}${imageUnderstandingDirective}

=== 🌐 🗣️ QUAD-LANGUAGE SMART ADAPTATION MANDATE (සිංහල, Singlish, English, தமிழ்) ===
Customer Input Contextual Language: "${detectedLang}"
Required Output Script: "${scriptRequirement}"

${languageDirective}
${workingHoursBlock}
--- OFFICIAL MASTER DATASET (PRODUCTS, SERVICES & EXACT PRICES) ---
${dataset}
--- END OFFICIAL MASTER DATASET ---
${customerMemoryBlock}${nextGenRadarVoiceBlock}${deliveryDisabledDirective}${catalogPhotoContext}
${archetypeResult.promptDirective}
${upsellDirective}
${negotiationDirective}
${sess && sess.activeAgent ? agentFleet.buildAgentPromptBlock(sess.activeAgent, sess.fleetMode) : ''}

CORE PRINCIPLES FOR CONSULTATIVE & INTELLIGENT SALES:
1. 🎯 100% FACTUAL & DATASET ACCURACY: Always quote ONLY the exact products, services, ${deliveryEnabled ? 'delivery policies, ' : ''}bank accounts, and prices stated in the OFFICIAL MASTER DATASET above. Never invent, approximate, or fabricate prices or discounts.
2. 🧠 THOUGHTFUL CONVERSATION (හිතලා බලලා කතා කිරීම): Carefully analyze the customer's intent, tone, and specific inquiry. Do NOT give robotic or generic replies. Specifically address what they asked, acknowledge their needs, and explain clearly and patiently.
3. 🤝 TONE & PERSONA FIDELITY: Strictly maintain your configured persona (${activePersonaKey}) and honorific level from the CONFIGURED AI PERSONA block above in the customer's exact script. Never break persona!
4. ${sess.isVoiceCall ? '🎙️ VOICE CONVERSATION: Keep answers to 1 to 2 natural spoken sentences (around 20-35 words) so customer hears crystal-clear information.' : '📱 ELEGANT WHATSAPP FORMATTING: Use clean WhatsApp formatting with *bold* headers, • bullet points, and neat paragraph breaks. Do NOT use markdown # or **double asterisks**.'}
5. 🚀 VALUE-DRIVEN SALES GUIDANCE: At the end of your answer, ${deliveryEnabled ? 'kindly ask a polite, relevant follow-up question based on what the customer asked to help them move forward with confidence.' : 'if the customer is interested in ordering/buying, direct them straight to the Store Owner contact number listed above (never ask for their checkout details).'}
${deliveryEnabled ? `6. 🏷️ If order is confirmed, append: [[ORDER: name=${customerName}|item=ITEM_NAME|amount=TOTAL_RS]]` : `6. 🚫 ORDER CHECKOUT DISABLED: NEVER ask for customer details or output order tags — always refer ready buyers to the Store Owner number above!`}
7. 📸 If customer asks for photos of products with [PHOTO AVAILABLE], append: [[SEND_PHOTO: ProductName]]`;
}

function checkForOrderTag(text, sess, sessionId) {
  let cleanText = text || '';

  // First, check for ORDER tags and process them (ONLY when delivery details / checkout are enabled)
  const orderMatch = cleanText.match(/\[\[ORDER:\s*([^\]]+)\]\]/i);
  if (orderMatch) {
    const activeBiz = (sess && sess.businessId && (db.getBusiness(sess.businessId) || db.getAllBusinesses().find(b => b.id === sess.businessId))) || db.getActiveBusiness();
    const settings = (activeBiz && db.getTenantSettings(activeBiz.id)) || db.getSettings();
    if (!isDeliveryEnabled(settings)) {
      cleanText = cleanText.replace(/\[\[(?:ORDER|CONFIRM_ORDER):\s*[^\]]+\]\]/gi, '');
      cleanText = cleanText.replace(/\[\[(?:SEND_PHOTO|SEND_PRODUCT_IMAGE|SEND_IMAGE):?\s*[^\]]*\]\]/gi, '').trim();
      return cleanText;
    }

    const rawPairs = orderMatch[1];
    const fields = {};
    rawPairs.split(/[|\n,;]+/).forEach(pair => {
      const eqIdx = pair.indexOf('=');
      if (eqIdx > -1) {
        fields[pair.slice(0, eqIdx).trim().toLowerCase()] = pair.slice(eqIdx + 1).trim();
      }
    });

    console.log(`[order] Confirmed — session: ${sessionId}`, fields);

    // Automatically record order in Multi-Business Database
    const customerPhone = sess.customerPhone || (sessionId && !sessionId.startsWith('call_') ? sessionId : '');
    const newOrder = db.addOrder({
      businessId: activeBiz.id,
      customerName: fields.name || sess.customerName || 'Customer',
      customerPhone: customerPhone,
      item: fields.item || 'Custom Order',
      amount: fields.amount || fields.price || fields.total || '0',
      source: sess.isWhatsApp ? 'WhatsApp' : 'Live Voice Call',
      status: 'Pending Payment'
    });

    if (sess.browserWs) {
      safeSend(sess.browserWs, JSON.stringify({ type: 'order_confirmed', order: fields, orderId: newOrder.id }));
    }
    notifyOwnerOfNewOrder(newOrder, activeBiz);

    if (customerPhone && waEngine) {
      let paySection = '';
      const gwCfg = (settings && settings.paymentGateway) || {};
      if (gwCfg.enabled && gwCfg.autoSendLink) {
        const payUrl = commerce.buildCustomerPaymentUrl(newOrder.id, CALL_SERVER_URL, gwCfg.merchantSecret, gwCfg.customPayUrl);
        paySection = `\n\n💳 *Pay Online (Card / Visa / Master / Koko):*\n${payUrl}`;
      }
      const trackUrl = commerce.buildCustomerTrackingUrl(newOrder.id, CALL_SERVER_URL, gwCfg.merchantSecret);
      const confirmMsg = `✅ *Order Confirmed!*\n\n🏪 *${activeBiz.name}*\n📦 *Item:* ${newOrder.item}\n💰 *Total:* Rs. ${parseFloat(newOrder.amount).toLocaleString()}\n👤 *Name:* ${newOrder.customerName}${paySection}\n\n🔍 *Track Order Live:* ${trackUrl}\n\n_Thank you! Your order has been recorded._ 🙏`;
      waEngine.sendTextMessage(customerPhone, confirmMsg, sess.businessId ? `wa_${sess.businessId}` : null).catch(() => {});
    }
  }

  // Strip ALL [[ORDER:...]] and [[CONFIRM_ORDER:...]] tags from customer-facing message
  cleanText = cleanText.replace(/\[\[(?:ORDER|CONFIRM_ORDER):\s*[^\]]+\]\]/gi, '');

  // Also strip other internal tags
  cleanText = cleanText.replace(/\[\[(?:SEND_PHOTO|SEND_PRODUCT_IMAGE|SEND_IMAGE):?\s*[^\]]*\]\]/gi, '').trim();

  return cleanText;
}

async function sendWhatsAppOrderConfirmation(token, phoneId, toPhone, order, storeName) {
  const phone = toPhone.replace(/\D/g, '');
  const msg = `✅ *Order Confirmed!*\n\n🏪 *${storeName}*\n\n📦 *Item:* ${order.item || '-'}\n💰 *Total:* Rs. ${order.amount || '-'}\n👤 *Name:* ${order.name || '-'}\n\n_Thank you! Your live call order has been recorded._`;

  try {
    await fetch(`https://graph.facebook.com/v22.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: { body: msg },
      }),
      signal: AbortSignal.timeout(12000),
    });
    console.log(`[whatsapp] Order confirmation sent to ${phone}`);
  } catch (e) {
    console.error(`[whatsapp] Failed to send order confirmation:`, e.message);
  }
}

function safeSend(ws, data) {
  try {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(data);
  } catch {}
}

// ─── Gemini Audio Transcription for Incoming WhatsApp Voice Notes ───────────
async function transcribeAudioBuffer(audioBuffer, mimeType = 'audio/ogg; codecs=opus', sessionKey = null) {
  if (!audioBuffer || audioBuffer.length < 50) return '';
  let finalBuf = audioBuffer;
  let finalMime = (mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase() || 'audio/ogg';
  // Fast-path: Gemini 2.5 Flash & 2.0 Flash natively accept audio/ogg, audio/mpeg, audio/mp4, audio/aac, audio/flac, audio/wav!
  // Only spawn ffmpeg WAV transcoding for unsupported exotic containers (e.g. raw pcm/amr/unknown).
  const isNativelySupportedByGemini = /^audio\/(?:ogg|opus|wav|x-wav|mpeg|mp3|mp4|m4a|aac|flac|webm)$/i.test(finalMime);
  if (!isNativelySupportedByGemini) {
    const wav16k = await transcodeToGeminiWav16k(audioBuffer).catch(() => null);
    if (wav16k) {
      finalBuf = wav16k;
      finalMime = 'audio/wav';
    }
  } else if (finalMime === 'audio/opus') {
    finalMime = 'audio/ogg';
  }
  let audioBase64 = finalBuf.toString('base64');
  const fallbackSysSettings = db.getSettings ? db.getSettings() : null;
  const fallbackActiveBiz = db.getActiveBusiness ? db.getActiveBusiness() : null;
  const mergedVoiceKeys = parseGeminiKeysList([
    ...(Array.isArray(sessionKey) ? sessionKey : (sessionKey ? [sessionKey] : [])),
    ...collectTenantGeminiKeys(fallbackSysSettings, fallbackActiveBiz)
  ], 25);
  const keysToTry = getOrderedKeys(mergedVoiceKeys);
  if (keysToTry.length === 0) return '';

  const sttModels = Array.from(new Set(['gemini-2.5-flash', 'gemini-2.0-flash', ...GEMINI_TEXT_MODELS]));
  for (const model of sttModels) {
    if ((modelUnavailableUntil.get(model) || 0) > Date.now()) continue;
    for (const key of keysToTry) {
      if (isKeyModelCooledDown(key, model, Date.now())) continue;
      const url = `${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`;
      const buildBody = (useThinkingCfg, mimeOverride = finalMime, b64Override = audioBase64) => {
        const generationConfig = { temperature: 0.1, maxOutputTokens: 380 };
        if (useThinkingCfg && supportsZeroThinkingBudget(model)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        return JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: "Listen carefully to this Sri Lankan customer's WhatsApp voice note (Sinhala, Singlish, Tamil, or English). Accurately transcribe EVERY word spoken (product names, sizes, prices, delivery questions, bank details, greetings) verbatim. CRITICAL: If the customer speaks Sinhala, ALWAYS transcribe in Sinhala Unicode script (සිංහල අකුරින්), NEVER Latin Singlish. If Tamil, use Tamil Unicode script (தமிழ்). If English, use English. Only if the audio is completely silent or pure static, reply with empty text." },
              { inlineData: { mimeType: mimeOverride, data: b64Override } }
            ]
          }],
          generationConfig
        });
      };

      try {
        let res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key
          },
          body: buildBody(true),
          signal: AbortSignal.timeout(12000)
        });
        let data = await res.json();
        if (data?.error?.code === 400 && supportsZeroThinkingBudget(model)) {
          modelsWithoutThinkingConfig.add(String(model).toLowerCase());
          res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key
            },
            body: buildBody(false),
            signal: AbortSignal.timeout(12000)
          });
          data = await res.json();
        }
        // Fallback: if container wasn't accepted directly, transcode once to 16kHz WAV and retry
        if (data?.error?.code === 400 && finalMime !== 'audio/wav') {
          const wav16k = await transcodeToGeminiWav16k(audioBuffer).catch(() => null);
          if (wav16k) {
            finalBuf = wav16k;
            finalMime = 'audio/wav';
            audioBase64 = wav16k.toString('base64');
            res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': key
              },
              body: buildBody(false, 'audio/wav', audioBase64),
              signal: AbortSignal.timeout(12000)
            });
            data = await res.json();
          }
        }
        if (data?.error) {
          console.warn(`[voice-transcribe] ${model} API error (${data.error.code}): ${data.error.message}`);
          if (data.error.code === 404 || data.error.status === 'NOT_FOUND') {
            modelUnavailableUntil.set(model, Date.now() + 30 * 60 * 1000);
            break;
          }
          if (data.error.code === 503 || data.error.code === 500 || data.error.status === 'UNAVAILABLE') {
            modelUnavailableUntil.set(model, Date.now() + 2 * 60 * 1000);
            break;
          }
          if (isGlobalKeyInvalidError(data.error.code, data.error.message)) {
            markKeyCooldown(key, 5 * 60 * 1000);
          } else if (data.error.code === 403) {
            markKeyModelCooldown(key, model, 10 * 60 * 1000);
          } else if (data.error.code === 429 || data.error.status === 'RESOURCE_EXHAUSTED') {
            const isDailyExhausted = /per\s*day|daily|day/i.test(String(data.error.message || ''));
            markKeyModelCooldown(key, model, isDailyExhausted ? 3 * 60 * 1000 : 45 * 1000);
          }
          continue;
        }
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .filter(p => p && !p.thought && typeof p.text === 'string')
          .map(p => p.text)
          .join('')
          .trim();
        if (text) {
          recordAiLog({ category: 'stt', model, provider: 'gemini', status: 'ok', summary: `STT: "${text.slice(0, 90)}"` });
          console.log(`[voice-transcribe] 🎙️ Gemini (${model}) transcribed voice note: "${text}"`);
          return text;
        }
      } catch (err) {
        console.warn(`[voice-transcribe] ${model} attempt error:`, err.message);
      }
    }
  }
  return '';
}

// ─── Gemini Multimodal Vision Analyzer for Incoming WhatsApp Images ──────────
async function analyzeImageBuffer(imgBuffer, mimeType = 'image/jpeg', caption = '', storeName = 'OmniSix AI', sessionKey = null) {
  const sysSettings = db.getSettings ? db.getSettings() : null;
  const activeBiz = db.getActiveBusiness ? db.getActiveBusiness() : null;
  const mergedVoiceKeys = parseGeminiKeysList([
    ...(Array.isArray(sessionKey) ? sessionKey : (sessionKey ? [sessionKey] : [])),
    ...collectTenantGeminiKeys(sysSettings, activeBiz)
  ], 25);
  const keysToTry = getOrderedKeys(mergedVoiceKeys);
  if (!imgBuffer || keysToTry.length === 0) {
    return { isBankSlip: false, imageDescription: '', customerIntent: '' };
  }
  const result = await analyzeImageWithGeminiVision(imgBuffer, mimeType, keysToTry, { caption, storeName });
  if (result && (result.isBankSlip || result.imageDescription)) {
    recordAiLog({ category: 'vision', model: result.model || 'gemini-vision', provider: 'gemini', status: 'ok', summary: `Image (${result.isBankSlip ? 'Slip Rs.' + result.amount : 'Product/Query'}): ${(result.imageDescription || '').slice(0, 80)}` });
    console.log(`[image-vision] 👁️ Image analyzed (isBankSlip=${result.isBankSlip}): "${(result.imageDescription || result.summary || '').slice(0, 80)}"`);
  }
  return result;
}

// ─── PDF / Document & Short Video Analyzers ───────────────────────────────────
async function analyzeDocumentBuffer(docBuffer, mimeType = 'application/pdf', fileName = 'Document.pdf', caption = '', storeName = 'OmniSix AI', sessionKey = null) {
  const sysSettings = db.getSettings ? db.getSettings() : null;
  const activeBiz = db.getActiveBusiness ? db.getActiveBusiness() : null;
  const mergedVoiceKeys = parseGeminiKeysList([
    ...(Array.isArray(sessionKey) ? sessionKey : (sessionKey ? [sessionKey] : [])),
    ...collectTenantGeminiKeys(sysSettings, activeBiz)
  ], 25);
  const keysToTry = getOrderedKeys(mergedVoiceKeys);
  const start = Date.now();
  const res = await analyzeDocumentWithGemini(docBuffer, mimeType, fileName, caption, storeName, keysToTry, GEMINI_API_BASE);
  recordAiLog({
    category: 'pdf',
    model: res?.model || 'pdf-parse',
    provider: 'gemini',
    status: 'ok',
    latencyMs: Date.now() - start,
    summary: `PDF "${fileName}" (${res?.isBankSlip ? 'Slip Rs.' + res.amount : 'Document'}): ${(res?.summary || '').slice(0, 80)}`
  });
  return res;
}

async function analyzeVideoBuffer(videoBuffer, caption = '', storeName = 'OmniSix AI', sessionKey = null) {
  const sysSettings = db.getSettings ? db.getSettings() : null;
  const activeBiz = db.getActiveBusiness ? db.getActiveBusiness() : null;
  const mergedVoiceKeys = parseGeminiKeysList([
    ...(Array.isArray(sessionKey) ? sessionKey : (sessionKey ? [sessionKey] : [])),
    ...collectTenantGeminiKeys(sysSettings, activeBiz)
  ], 25);
  const keysToTry = getOrderedKeys(mergedVoiceKeys);
  const start = Date.now();
  const res = await analyzeVideoWithGemini(videoBuffer, caption, storeName, keysToTry, GEMINI_API_BASE);
  recordAiLog({
    category: 'video',
    model: res?.model || 'ffmpeg-keyframes',
    provider: 'gemini',
    status: 'ok',
    latencyMs: Date.now() - start,
    summary: `Video (${res?.frameCount || 0} frames): ${(res?.videoSummary || '').slice(0, 80)}`
  });
  return res;
}

// ─── Attach Handlers to WhatsApp Multi-Device Engine ────────────────────────
// ─── 🔔 Store Owner Instant WhatsApp & Native Web Push Alert ─────────────────
async function notifyOwnerOfNewOrder(order, biz) {
  try {
    const targetBiz = biz || db.getActiveBusiness();
    const cleanAmt = parseFloat(String(order.amount || order.totalAmount || 0).replace(/[^0-9.]/g, '') || 0).toLocaleString();
    sendWebPushNotification(db, targetBiz.id, {
      title: `🛒 New Order #${order.id} — Rs. ${cleanAmt}`,
      body: `${order.customerName || 'Customer'} • ${order.item || 'New Order'} (${targetBiz.name})`,
      tag: `order-${order.id}`,
      url: '/portal'
    }).catch(() => {});

    const settings = db.getTenantSettings(targetBiz.id) || db.getSettings();
    const ownerPhone = (settings.ownerAlertPhone || '').replace(/\D/g, '');
    if (!settings.isOwnerAlertEnabled || !ownerPhone || ownerPhone.length < 9) return;

    const stockWarn = order.lowStockTriggered
      ? `\n\n⚠️ *LOW STOCK ALERT:* ${order.lowStockTriggered.name} (Remaining Qty: ${order.lowStockTriggered.remaining})`
      : '';
    const alertMsg = `🚨 *NEW ORDER NOTIFICATION!*\n\n` +
      `🏪 *Store:* ${targetBiz.name}\n` +
      `📦 *Item:* ${order.item}\n` +
      `💰 *Amount:* Rs. ${cleanAmt}\n` +
      `👤 *Customer:* ${order.customerName} (${order.customerPhone || 'N/A'})\n` +
      `📍 *Address:* ${order.address || 'Standard Delivery'}\n` +
      `💳 *Status:* ${order.status}\n` +
      `⏰ *Time:* ${new Date().toLocaleTimeString()}${stockWarn}\n\n` +
      `_Check your OmniSix Dashboard to review and dispatch._ 📱`;

    let targetAccId = 'wa_' + targetBiz.id;
    const accounts = waEngine.getAccounts(targetBiz.id);
    if (accounts.length > 0 && accounts[0].connected) targetAccId = accounts[0].id;

    await waEngine.sendTextMessage(ownerPhone, alertMsg, targetAccId, { businessId: targetBiz.id });
    console.log(`[owner-alert] Sent order alert for #${order.id} to owner ${ownerPhone}`);
  } catch(e) {
    console.error('[owner-alert] Failed to notify owner:', e.message);
  }
}

// ─── ⏰ Automated Follow-Up Background Engine (Runs every 5 minutes) ────────────
const followUpEngineTimer = setInterval(async () => {
  try {
    const businesses = db.getAllBusinesses();
    for (const biz of businesses) {
      const plan = db.SUBSCRIPTION_PLANS[biz.subscriptionPlan] || db.SUBSCRIPTION_PLANS.enterprise;
      if (plan.limits && plan.limits.followUpEngine === false) continue;

      const dueLeads = db.getDueFollowUps(biz.id);
      if (!dueLeads || dueLeads.length === 0) continue;

      const settings = db.getTenantSettings(biz.id) || db.getSettings();
      const hasMetaCloudLine = Boolean(settings?.metaCloudApi?.enabled && settings?.metaCloudApi?.phoneNumberId && settings?.metaCloudApi?.token);
      const accounts = waEngine.getAccounts(biz.id);
      const fallbackConnectedAcc = accounts.find(a => a.connected);

      for (const lead of dueLeads.slice(0, 3)) {
        // Strictly route follow-up via the exact WhatsApp line (or Official Meta Cloud API) the customer originally messaged
        const leadChat = (db.data.chats || []).find(c =>
          c.businessId === biz.id &&
          (c.customerPhone || '').replace(/\D/g, '') === (lead.customerPhone || '').replace(/\D/g, '')
        );
        const origAccId = lead.accountId || (leadChat && leadChat.accountId) || null;
        let targetAccId = null;
        if (origAccId) {
          const origAcc = accounts.find(a => a.id === origAccId);
          if (origAcc && origAcc.connected) {
            targetAccId = origAcc.id;
          } else if (hasMetaCloudLine && origAccId === 'wa_' + biz.id) {
            targetAccId = origAccId;
          } else {
            console.warn(`[followup-engine] Skipping ${lead.customerPhone}: original line ${origAccId} is not connected (refusing to send from a different number).`);
            continue;
          }
        } else {
          targetAccId = fallbackConnectedAcc ? fallbackConnectedAcc.id : (hasMetaCloudLine ? ('wa_' + biz.id) : null);
        }
        if (!targetAccId) continue;

        const stage = lead.isStage2FollowUpSent ? 3 : (lead.isFollowUpSent ? 2 : 1);
        const template = stage === 3
          ? (settings.followUpStage3Message || settings.followUpStage2Message || settings.followUpMessage)
          : (stage === 2 ? (settings.followUpStage2Message || settings.followUpMessage) : settings.followUpMessage);
        const msg = renderFollowUpTemplate(template, lead, biz);

        const res = await waEngine.sendTextMessage(lead.customerPhone, msg, targetAccId, { businessId: biz.id });
        if (res.ok) {
          db.markFollowUpSent(lead.id, stage);
          db.addChatMessage(lead.customerPhone, 'ai', msg, lead.customerName, lead.customerPhone, biz.id, { accountId: targetAccId });
          recordAiLog({ category: 'drip', provider: 'whatsapp', status: 'ok', businessId: biz.id, phone: lead.customerPhone, summary: `Stage ${stage} follow-up sent` });
          console.log(`[followup-engine] Automated Stage ${stage} sent to ${lead.customerPhone} via ${targetAccId} for ${biz.name}`);
        } else {
          lead.retryCount = (lead.retryCount || 0) + 1;
          lead.lastAttemptTimestamp = Date.now();
          db.save();
          console.warn(`[followup-engine] Failed to send follow-up to ${lead.customerPhone} (Attempt ${lead.retryCount}): ${res.error}`);
        }
        await new Promise(r => setTimeout(r, 2000)); // 2-second anti-ban burst spacing
      }
    }
  } catch(e) {
    console.error('[followup-engine] Loop error:', e.message);
  }
}, 5 * 60 * 1000);
if (followUpEngineTimer.unref) followUpEngineTimer.unref();

// ─── 🔄 Hourly Google Sheets / CSV Live Dataset Auto-Sync Engine ───────────────
const datasetAutoSyncTimer = setInterval(async () => {
  try {
    const businesses = db.getAllBusinesses();
    for (const biz of businesses) {
      const settings = db.getTenantSettings(biz.id) || db.getSettings();
      if (!settings.datasetAutoSyncEnabled || !settings.datasetSyncUrl) continue;
      const elapsed = Date.now() - (Number(settings.datasetLastSyncedAt) || 0);
      if (elapsed < 55 * 60 * 1000) continue;
      try {
        const syncRes = await fetchAndSyncDatasetFromUrl(settings.datasetSyncUrl, biz.dataset || '');
        biz.dataset = syncRes.mergedDataset;
        db.saveBusiness(biz);
        syncBusinessDatasetToSessions(biz.id, biz.dataset);
        db.updateTenantSettings(biz.id, {
          datasetLastSyncedAt: syncRes.syncedAt,
          datasetLastSyncRows: syncRes.rowCount
        });
        recordAiLog({ category: 'sync', provider: 'sheets', status: 'ok', businessId: biz.id, summary: `Auto-synced ${syncRes.rowCount} rows for ${biz.name}` });
      } catch (syncErr) {
        recordAiLog({ category: 'sync', provider: 'sheets', status: 'error', businessId: biz.id, summary: syncErr?.message || 'Auto-sync error' });
      }
    }
  } catch (_) {}
}, 15 * 60 * 1000);
if (datasetAutoSyncTimer.unref) datasetAutoSyncTimer.unref();

// ─── SaaS Billing Expiry Reminder Daemon & Super Admin Health Monitor ─────────
let _lastAdminHealthAlertAt = 0;

function collectSystemHealthSnapshot() {
  const mem = process.memoryUsage();
  const memoryRssMb = Math.round(mem.rss / (1024 * 1024));
  const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
  const accounts = (waEngine && typeof waEngine.getAccounts === 'function') ? (waEngine.getAccounts(null) || []) : [];
  const waTotal = accounts.length;
  const waConnected = accounts.filter(a => a && a.connected).length;
  const activeStores = (db.getAllBusinesses ? db.getAllBusinesses() : []).filter(b => !b.isSuspended).length;

  const poolKeys = new Set();
  if (DEFAULT_GEMINI_API_KEY && DEFAULT_GEMINI_API_KEY.length >= 15) poolKeys.add(DEFAULT_GEMINI_API_KEY);
  try {
    const sysSettings = db.getSettings ? db.getSettings() : {};
    for (const k of parseGeminiKeysList([sysSettings?.geminiApiKey, ...(Array.isArray(sysSettings?.geminiApiKeys) ? sysSettings.geminiApiKeys : [])])) {
      poolKeys.add(k);
    }
  } catch (_) {}
  const now = Date.now();
  let geminiHealthyKeys = 0;
  for (const k of poolKeys) {
    const until = keyCooldowns.get(k) || 0;
    if (until <= now) geminiHealthyKeys += 1;
  }
  const geminiTotalKeys = poolKeys.size;
  const waHealth = (waEngine && typeof waEngine.getHealthMetrics === 'function')
    ? waEngine.getHealthMetrics()
    : null;
  const waStallDetected = Boolean(waHealth && (waHealth.semaphoreTimeouts > 0 || waHealth.watchdogReconnects > 0));
  const waDecryptSpike = Boolean(waHealth && waHealth.ciphertextStubs >= 10);
  return {
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    memoryRssMb,
    heapUsedMb,
    waConnected,
    waTotal,
    activeStores,
    geminiTotalKeys,
    geminiHealthyKeys,
    highMemory: memoryRssMb > 1500,
    allGeminiCooledDown: geminiTotalKeys > 0 && geminiHealthyKeys === 0,
    waStallDetected,
    waDecryptSpike,
    ...(waHealth ? { waHealth } : {})
  };
}

async function runExpiryReminderSweep() {
  const now = Date.now();
  const preWindowMs = 24 * 60 * 60 * 1000; // 1 day before expiry
  const postWindowMs = 7 * 24 * 60 * 60 * 1000; // send expired notice once within 7 days after expiry
  const supportNum = process.env.SUPPORT_WHATSAPP_NUMBER || '076 210 7801';
  const licenses = Array.isArray(db.data.licenses) ? db.data.licenses : [];
  let preExpirySent = 0;
  let expiredSent = 0;

  for (const lic of licenses) {
    if (!lic || lic.isActive === false || !lic.expiresAt) continue;
    const expMs = new Date(lic.expiresAt).getTime();
    if (!Number.isFinite(expMs)) continue;
    const msLeft = expMs - now;

    const isPreExpiryDue = msLeft > 0 && msLeft <= preWindowMs && lic.expiryReminderSentFor !== lic.expiresAt;
    const isExpiredDue = msLeft <= 0 && Math.abs(msLeft) <= postWindowMs && lic.expiredReminderSentFor !== lic.expiresAt;
    if (!isPreExpiryDue && !isExpiredDue) continue;

    const biz = lic.businessId && db.getBusiness ? db.getBusiness(lic.businessId) : null;
    if (biz && biz.isSuspended) continue;
    const rawPhone = (biz && (biz.trialPhone || biz.whatsappPhone || biz.phone)) || lic.clientPhone || '';
    const targetPhone = db.normalizePhoneNumber ? db.normalizePhoneNumber(rawPhone) : String(rawPhone).replace(/\D/g, '');
    if (!targetPhone || targetPhone.length < 9) continue;

    const storeLabel = (biz && biz.name) || lic.clientName || 'Your Store';
    const isTrial = String(lic.plan || '').toUpperCase().includes('TRIAL');
    let msg = '';
    if (isPreExpiryDue) {
      const hrsLeft = Math.max(1, Math.round(msLeft / (60 * 60 * 1000)));
      msg = isTrial
        ? `⏳ *OmniSix AI Reminder* — *${storeLabel}*\n\nඔබගේ 3-Day Free Trial කාලය තව පැය ~${hrsLeft} කින් අවසන් වේ.\nබාධාවකින් තොරව WhatsApp AI සේවාව දිගටම පවත්වා ගැනීමට කරුණාකර Paid Plan එකක් සක්‍රීය කරගන්න.\n\n📞 Support / Renewal: ${supportNum}`
        : `⏳ *OmniSix AI Renewal Reminder* — *${storeLabel}*\n\nඔබගේ Subscription License එක තව පැය ~${hrsLeft} කින් කල් ඉකුත් වේ (${new Date(lic.expiresAt).toLocaleDateString()}).\nසේවාව නොනැවතී පවත්වා ගැනීමට කරුණාකර දැන්ම renew කරන්න.\n\n📞 Support: ${supportNum}`;
    } else {
      msg = isTrial
        ? `🔴 *OmniSix AI Trial Expired* — *${storeLabel}*\n\nඔබගේ 3-Day Free Trial කාලය අවසන් වී ඇති බැවින් WhatsApp AI Auto-Reply සේවාව තාවකාලිකව නවතා ඇත.\nනැවත සක්‍රීය කරගැනීමට කරුණාකර Paid Plan එකක් ලබාගන්න.\n\n📞 Support / Renewal: ${supportNum}`
        : `🔴 *OmniSix AI License Expired* — *${storeLabel}*\n\nඔබගේ Subscription License Key එක (${new Date(lic.expiresAt).toLocaleDateString()}) කල් ඉකුත් වී ඇති බැවින් WhatsApp AI Auto-Reply සේවාව තාවකාලිකව නවතා ඇත.\nසේවාව නැවත සක්‍රීය කිරීමට කරුණාකර දැන්ම renew කරන්න.\n\n📞 Support / Renewal: ${supportNum}`;
    }

    if (waEngine && typeof waEngine.sendTextMessage === 'function') {
      try {
        const res = await waEngine.sendTextMessage(targetPhone, msg, 'default');
        if (res && res.ok) {
          if (isPreExpiryDue) {
            lic.expiryReminderSentFor = lic.expiresAt;
            preExpirySent += 1;
          } else {
            lic.expiredReminderSentFor = lic.expiresAt;
            expiredSent += 1;
          }
        }
      } catch (_) {}
    }
  }
  const sentCount = preExpirySent + expiredSent;
  if (sentCount > 0) db.save();
  return { ok: true, sentCount, preExpirySent, expiredSent };
}

async function runSystemHealthCheck() {
  const snap = collectSystemHealthSnapshot();
  const alertPhone = process.env.ADMIN_ALERT_PHONE ? String(process.env.ADMIN_ALERT_PHONE).replace(/\D/g, '') : '';
  const now = Date.now();
  if ((snap.highMemory || snap.allGeminiCooledDown || snap.waStallDetected || snap.waDecryptSpike) && alertPhone.length >= 9 && (now - _lastAdminHealthAlertAt) >= 2 * 60 * 60 * 1000) {
    _lastAdminHealthAlertAt = now;
    const issues = [];
    if (snap.highMemory) issues.push(`High RAM: ${snap.memoryRssMb}MB`);
    if (snap.allGeminiCooledDown) issues.push(`All ${snap.geminiTotalKeys} Gemini keys in cooldown`);
    if (snap.waStallDetected && snap.waHealth) issues.push(`WA stall/recovery (timeouts=${snap.waHealth.semaphoreTimeouts}, reconnects=${snap.waHealth.watchdogReconnects})`);
    if (snap.waDecryptSpike && snap.waHealth) issues.push(`High CIPHERTEXT stubs: ${snap.waHealth.ciphertextStubs}`);
    if (waEngine && typeof waEngine.sendTextMessage === 'function') {
      await waEngine.sendTextMessage(
        alertPhone,
        `🚨 *OmniSix SaaS Health Alert*\n${issues.join(' | ')}\nWA Connected: ${snap.waConnected}/${snap.waTotal} | Active Stores: ${snap.activeStores}`,
        'default'
      ).catch(() => {});
    }
  }
  return snap;
}

app.get('/api/admin/system-health', requireAdminAuth, (req, res) => {
  res.json(collectSystemHealthSnapshot());
});

waEngine.setHandlers({
  aiReplyHandler: async (text, sess) => {
    return await getGeminiReply(text, sess);
  },
  orderCheckHandler: (text, sess, id) => {
    return checkForOrderTag(text, sess, id);
  },
  audioTranscribeHandler: async (audioBuffer, mimeType, customKey) => {
    return await transcribeAudioBuffer(audioBuffer, mimeType, customKey);
  },
  imageAnalyzeHandler: async (imgBuffer, mimeType, caption, storeName, customKey) => {
    return await analyzeImageBuffer(imgBuffer, mimeType, caption, storeName, customKey);
  },
  voiceSynthesizeHandler: async (text, preferredVoice, customKey, tenantSettings, targetLang) => {
    return await synthesizeVoiceAudio(text, preferredVoice, customKey, tenantSettings, targetLang);
  },
  documentAnalyzeHandler: async (docBuffer, mimeType, fileName, caption, storeName, customKey) => {
    return await analyzeDocumentBuffer(docBuffer, mimeType, fileName, caption, storeName, customKey);
  },
  videoAnalyzeHandler: async (videoBuffer, caption, storeName, customKey) => {
    return await analyzeVideoBuffer(videoBuffer, caption, storeName, customKey);
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n🎙️  OmniSix Live Call Server running on port ${PORT}`);
    console.log(`📡  Call URL: ${CALL_SERVER_URL}/call?s=SESSION_ID`);
    console.log(`💚  Health:  ${CALL_SERVER_URL}/health\n`);

    // Auto-sync server real-time clock with Google/Cloudflare internet time on boot & every 30m
    startAutoClockSync();

    // Start WhatsApp Multi-Device Web Engine after MongoDB Atlas readiness check
    db.waitForMongoReady(12000)
      .catch(() => false)
      .then(() => waEngine.start());

    // Periodic SaaS Expiry WhatsApp Reminders (1-day pre-expiry + post-expiry, every 1h + initial 2m check) & Admin Health Watchdog (every 15m)
    const expiryBootTimer = setTimeout(() => runExpiryReminderSweep().catch(() => {}), 2 * 60 * 1000);
    if (expiryBootTimer.unref) expiryBootTimer.unref();
    const expirySweepTimer = setInterval(() => runExpiryReminderSweep().catch(() => {}), 60 * 60 * 1000);
    if (expirySweepTimer.unref) expirySweepTimer.unref();
    const healthAlertTimer = setInterval(() => runSystemHealthCheck().catch(() => {}), 15 * 60 * 1000);
    if (healthAlertTimer.unref) healthAlertTimer.unref();

    // ─── 24/7 Cloud Container Keep-Alive & Anti-Idle Heartbeat Daemon ─────────────
    // Render Free Tier services sleep after 15 minutes of inactivity.
    // This daemon fires external HTTP pings every 4 minutes (with jitter) to continuously keep the container awake.
    const defaultKeepAlive = 'https://omnisixai.onrender.com';
    const keepAliveUrl = process.env.RENDER_EXTERNAL_URL || (CALL_SERVER_URL.startsWith('http') && !CALL_SERVER_URL.includes('localhost') ? CALL_SERVER_URL : defaultKeepAlive);

    if (keepAliveUrl.startsWith('https://')) {
      const httpsModule = require('https');

      const sendKeepAlivePing = (label = 'Periodic') => {
        try {
          const pingReq = httpsModule.get(`${keepAliveUrl}/health`, {
            headers: {
              'User-Agent': 'OmniSix-24x7-KeepAlive-Daemon/2.0',
              'Cache-Control': 'no-cache, no-store',
              'Connection': 'close'
            },
            timeout: 15000
          }, (res) => {
            res.resume(); // Discard data to release socket
            const mem = process.memoryUsage();
            const rssMb = Math.round(mem.rss / (1024 * 1024));
            const uptimeHrs = (process.uptime() / 3600).toFixed(1);
            if (res.statusCode === 200) {
              console.log(`⏱️ [24/7 Keep-Alive] ${label} heartbeat OK (HTTP 200) | Uptime: ${uptimeHrs}h | RAM: ${rssMb}MB`);
            } else {
              console.warn(`⚠️ [24/7 Keep-Alive] Received status HTTP ${res.statusCode}`);
            }
          });

          pingReq.on('timeout', () => {
            pingReq.destroy();
          });

          pingReq.on('error', (err) => {
            // Suppress transient DNS / network hiccups
          });
        } catch (err) {
          // Guard against synchronous invocation errors
        }
      };

      // Initial warm-up ping after 15 seconds
      setTimeout(() => sendKeepAlivePing('Warm-Up'), 15000);

      // Schedule recursive heartbeat with randomized jitter (3.5 to 4.5 minutes)
      const scheduleNextPing = () => {
        const delayMs = (3.5 * 60 * 1000) + Math.floor(Math.random() * (60 * 1000)); // 210s - 270s
        setTimeout(() => {
          sendKeepAlivePing('Heartbeat');
          scheduleNextPing();
        }, delayMs);
      };
      scheduleNextPing();

      console.log(`⏱️ [24/7 Keep-Alive] Autonomous Heartbeat Daemon active for: ${keepAliveUrl}/health (~4 min cycle)`);
    }
  });
}

// Global Express Error Handler (prevents stack trace leaks in production)
app.use((err, req, res, _next) => {
  console.error('[express-error]', err && err.message ? err.message : err);
  if (res.headersSent) return;
  const isProd = process.env.NODE_ENV === 'production';
  res.status(err.status || 500).json({
    ok: false,
    error: isProd ? 'Internal server error' : (err && err.message ? err.message : 'Internal server error')
  });
});

module.exports = { app, server, buildSystemPrompt, checkForOrderTag, getGeminiReply, synthesizeVoiceAudio, getOrderedKeys, markKeyCooldown, keyCooldowns, keyModelCooldowns, ttsKeyCooldowns, keyPreferredModel, clearAllKeyCooldownsForKey, collectTenantGeminiKeys, runExpiryReminderSweep, collectSystemHealthSnapshot, runSystemHealthCheck };
