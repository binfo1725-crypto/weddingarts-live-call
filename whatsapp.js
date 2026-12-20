// ─── Real WhatsApp Multi-Account Engine (Multi-Device Protocol) ──────────────
// Powered by @whiskeysockets/baileys — Supports Multiple Accounts Simultaneously
// Each account has independent QR scan, 8-digit Pairing Code, and Bot On/Off switch.

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  WAMessageStubType,
  delay,
  Browsers,
  downloadMediaMessage,
  normalizeMessageContent
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const db = require('./db.js');
const { LanguageDetectionEngine, PromptInjectionShield } = require('./ai_engines.js');
const { verifyBankSlipWithGeminiVision } = require('./slipVerifier.js');
const mediaStore = require('./mediaStore.js');
const { extractStructuredOrderFromText } = require('./aiAdvancedFeatures.js');
const { evaluateWorkflowsForEvent, computeChatIntentRadar } = require('./nextGenAi.js');
const { transcodeToWhatsAppOggOpus, transcodeToGeminiWav16k } = require('./audioTranscoder.js');
const { extractQuotedContext, resolveSriLankaLocation } = require('./richMediaAndSyncEngine.js');
const { recordAiLog } = require('./voiceUpgradeEngine.js');
const META_GRAPH_VERSION = 'v22.0';

const {
  isDeliveryEnabled,
  buildQuickOrderReply,
  buildQuickCatalogReply,
  buildProductPhotoCaption,
  buildQuickActionsMenu
} = require('./deliveryPolicyHelper.js');

function resolveStoreGeminiKeys(settings, biz) {
  const candidates = [
    ...(Array.isArray(settings?.geminiApiKeys) ? settings.geminiApiKeys : []),
    settings?.geminiApiKey,
    ...(Array.isArray(biz?.geminiApiKeys) ? biz.geminiApiKeys : []),
    biz?.geminiApiKey,
    process.env.GEMINI_API_KEY
  ];
  const out = [];
  const seen = new Set();
  for (const item of candidates) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(/[\r\n,;\s]+/)) {
      const k = part.trim();
      if (k.length >= 15 && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

// ─── Bounded TTL Cache (Baileys msgRetryCounterCache & userDevicesCache) ──────
class SimpleTtlCache {
  constructor({ ttlMs = 15 * 60 * 1000, maxSize = 2000 } = {}) {
    this.ttlMs = ttlMs;
    this.maxSize = maxSize;
    this.store = new Map();
    this._timer = setInterval(() => this._pruneExpired(), Math.max(30000, Math.min(ttlMs, 5 * 60 * 1000)));
    if (this._timer.unref) this._timer.unref();
  }
  _pruneExpired() {
    const now = Date.now();
    for (const [k, entry] of this.store.entries()) {
      if (!entry || entry.expiresAt <= now) this.store.delete(k);
    }
  }
  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }
  set(key, value, customTtlSec = null) {
    const ttl = customTtlSec ? Number(customTtlSec) * 1000 : this.ttlMs;
    if (!this.store.has(key) && this.store.size >= this.maxSize) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttl });
    return true;
  }
  del(key) {
    return this.store.delete(key);
  }
  flushAll() {
    this.store.clear();
  }
  destroy() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    this.store.clear();
  }
}

// ─── Bounded Timeout Helper (prevents permanent hangs in queues/watchdogs) ────
function withTimeout(promise, timeoutMs, label = 'operation') {
  const ms = Number(timeoutMs) || 0;
  if (ms <= 0) return Promise.resolve(promise);
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    if (timer && timer.unref) timer.unref();
  });
  return Promise.race([
    Promise.resolve(promise),
    timeoutPromise
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// ─── Bounded Concurrency Semaphore (High-Load 1,000+ msg/hr Anti-OOM) ────────
class AsyncSemaphore {
  constructor(maxConcurrent = 6) {
    this.max = Math.max(1, Number(maxConcurrent) || 6);
    this.active = 0;
    this.queue = [];
  }
  async run(fn, timeoutMs = 0) {
    if (this.active >= this.max) {
      await new Promise(resolve => this.queue.push(resolve));
    }
    this.active += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      if (this.queue.length > 0) {
        const next = this.queue.shift();
        if (typeof next === 'function') next();
      }
    };
    const ms = Number(timeoutMs) || 0;
    if (ms <= 0) {
      try {
        return await fn();
      } finally {
        release();
      }
    }
    let timer = null;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          release();
          reject(new Error(`Semaphore task timed out after ${ms}ms`));
        }, ms);
        if (timer && timer.unref) timer.unref();
        Promise.resolve()
          .then(() => fn())
          .then(resolve, reject);
      });
    } finally {
      if (timer) clearTimeout(timer);
      release();
    }
  }
}

const AUTH_BASE = path.join(__dirname, 'data');
const DEFAULT_AUTH_DIR = path.join(AUTH_BASE, 'baileys_auth');
const MULTI_AUTH_DIR = path.join(AUTH_BASE, 'baileys_auth_multi');

if (!fs.existsSync(DEFAULT_AUTH_DIR)) {
  try { fs.mkdirSync(DEFAULT_AUTH_DIR, { recursive: true }); } catch (e) {}
}
if (!fs.existsSync(MULTI_AUTH_DIR)) {
  try { fs.mkdirSync(MULTI_AUTH_DIR, { recursive: true }); } catch (e) {}
}

const FALLBACK_WA_VERSION = [2, 3000, 1057578925];
let _cachedWaVersion = null;
let _cachedWaVersionAt = 0;
let _waVersionPromise = null;

async function resolveLiveWaVersion(forceRefresh = false, fetcher = fetchLatestWaWebVersion, timeoutMs = 4000) {
  const now = Date.now();
  if (!forceRefresh && _cachedWaVersion && (now - _cachedWaVersionAt) < 30 * 60 * 1000) {
    return _cachedWaVersion;
  }
  if (!forceRefresh && _waVersionPromise) {
    return _waVersionPromise;
  }

  _waVersionPromise = (async () => {
    let timer = null;
    try {
      const fetchPromise = fetcher({
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': '*/*'
        }
      });
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`WA Web version lookup timed out after ${timeoutMs}ms`)), timeoutMs);
        if (timer && timer.unref) timer.unref();
      });
      const live = await Promise.race([fetchPromise, timeoutPromise]);
      if (live && Array.isArray(live.version) && live.version.length === 3 && live.isLatest) {
        _cachedWaVersion = live.version;
        _cachedWaVersionAt = Date.now();
        console.log(`[whatsapp] Resolved live WA Web version: [${live.version.join(', ')}]`);
        return live.version;
      }
    } catch (e) {
      console.warn('[whatsapp] fetchLatestWaWebVersion warning:', e.message);
    } finally {
      if (timer) clearTimeout(timer);
      _waVersionPromise = null;
    }
    console.warn(`[whatsapp] Using verified fallback WA Web version: [${FALLBACK_WA_VERSION.join(', ')}]`);
    _cachedWaVersion = _cachedWaVersion || FALLBACK_WA_VERSION;
    _cachedWaVersionAt = Date.now();
    return _cachedWaVersion;
  })();

  return _waVersionPromise;
}

// ─── Individual WhatsApp Account Session ─────────────────────────────────────
class WhatsAppAccountSession {
  constructor(id, label, authDir, manager, businessId = null) {
    this.id = id;
    this.label = label || `Account (${id})`;
    this.authDir = authDir;
    this.manager = manager;
    this.businessId = businessId;

    this.sock = null;
    this.state = null;
    this.saveCreds = null;
    this.qrDataUrl = null;
    this.rawQr = null;
    this.pairingCode = null;
    this.connected = false;
    this.phoneNumber = null;
    this.botActive = true;
    this.statusText = 'Initializing account session...';
    this.reconnectAttempts = 0;
    this.replacedRetries = 0;
    this.isStarting = false;
    this.isStartingSince = 0;
    this.recentMessages = new Map();
    this.msgRetryCounterCache = new SimpleTtlCache({ ttlMs: 15 * 60 * 1000, maxSize: 2500 });
    this.userDevicesCache = new SimpleTtlCache({ ttlMs: 5 * 60 * 1000, maxSize: 2500 });
    this._outboundQueue = Promise.resolve();
    this._outboundQueueEpoch = 0;
    this._lastOutboundSentAt = 0;
    this._healthTimer = null;
    this._healthRunning = false;
    this._watchdogFailCount = 0;
    this.watchdogReconnectCount = 0;
    this.ciphertextStubCount = 0;
    this._cloudBackupFirstQueuedAt = 0;
    this._reconnectTimer = null;
    this._stableResetTimer = null;
    this._lastConnectedAt = 0;
    this._lastPreKeyCheckAt = 0;
    this._lastKeepAliveAt = 0;
    this._hasRestoredFromCloud = false;
    this._manualLogout = false;
  }

  _resolveEffectiveReplyLang({ text = '', aiReply = '', isVoiceNote = false, isVoiceTranscribed = false, chatMessages = [], languageReplyMode = 'smart_match' } = {}) {
    const langMode = languageReplyMode || 'smart_match';
    if (langMode === 'english_only') return 'English';
    if (langMode === 'sinhala_script_only') return 'Sinhala';
    if (langMode === 'tamil_only') return 'Tamil';
    if (langMode === 'singlish_only') return 'Singlish';
    // When direct audio fallback runs without STT transcript, `text` is an English placeholder;
    // detect from the AI's actual spoken-audio response instead so TTS uses the matching language.
    const langSource = (isVoiceNote && !isVoiceTranscribed && aiReply) ? String(aiReply) : String(text || '');
    return LanguageDetectionEngine.detectLanguage(langSource, chatMessages || []);
  }

  _hasSavedCreds() {
    try {
      const credsPath = path.join(this.authDir, 'creds.json');
      if (!fs.existsSync(credsPath)) return false;
      const stat = fs.statSync(credsPath);
      if (!stat || stat.size < 20) return false;
      const raw = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
      return Boolean(raw && raw.me && raw.me.id);
    } catch (_) {
      return false;
    }
  }

  _cancelReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._stableResetTimer) {
      clearTimeout(this._stableResetTimer);
      this._stableResetTimer = null;
    }
  }

  _scheduleReconnect(delayMs = 2000, reason = '') {
    if (this.isDestroyed) return false;
    this._cancelReconnectTimer();
    const safeDelay = Math.max(250, Number(delayMs) || 2000);
    if (reason) {
      console.log(`[whatsapp-acc:${this.id}] 🔁 Scheduling reconnect in ${safeDelay}ms (${reason})`);
    }
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this.isDestroyed) return;
      this.isStarting = false;
      this.start().catch(() => {});
    }, safeDelay);
    if (this._reconnectTimer.unref) this._reconnectTimer.unref();
    return true;
  }

  _rememberMessage(key, message) {
    if (!key || !key.id || !message) return;
    if (this.recentMessages.size >= 1500) {
      const oldest = this.recentMessages.keys().next().value;
      if (oldest !== undefined) this.recentMessages.delete(oldest);
    }
    const idKey = String(key.id);
    const fullKey = `${key.remoteJid || ''}:${idKey}`;
    this.recentMessages.set(fullKey, message);
    this.recentMessages.set(idKey, message);
  }

  _getStoredMessage(key) {
    if (!key || !key.id) return undefined;
    const idKey = String(key.id);
    const fullKey = `${key.remoteJid || ''}:${idKey}`;
    return this.recentMessages.get(fullKey) || this.recentMessages.get(idKey) || undefined;
  }

  _startHealthWatchdog() {
    if (this._healthTimer) return;
    this._healthTimer = setInterval(async () => {
      if (this.isDestroyed || this._healthRunning) return;
      this._healthRunning = true;
      const now = Date.now();
      try {
        // Recover stuck startup lock (> 90s)
        if (this.isStarting && this.isStartingSince && (now - this.isStartingSince) > 90000) {
          console.warn(`[whatsapp-acc:${this.id}] ⚠️ Startup lock exceeded 90s — resetting & reconnecting...`);
          this.isStarting = false;
          this._scheduleReconnect(1000, 'stuck-startup');
          return;
        }
        // Monitor connected socket health, keep-alive, and Signal pre-keys
        if (this.connected) {
          const ws = this.sock && this.sock.ws;
          const isWsOpen = Boolean(ws && (ws.isOpen || ws.readyState === 1));
          if (!isWsOpen) {
            console.warn(`[whatsapp-acc:${this.id}] ⚠️ Silent zombie socket detected — reconnecting cleanly...`);
            this.connected = false;
            this.statusText = 'Reconnecting session...';
            this.syncDb();
            this.isStarting = false;
            this._scheduleReconnect(1500, 'zombie-socket');
            return;
          }
          // Non-intrusive 5-minute presence keep-alive so cloud/NAT firewalls do not drop idle sockets
          if ((now - (this._lastKeepAliveAt || 0)) >= 5 * 60 * 1000) {
            this._lastKeepAliveAt = now;
            if (this.sock && typeof this.sock.sendPresenceUpdate === 'function') {
              try {
                await withTimeout(this.sock.sendPresenceUpdate('unavailable'), 10000, 'presence-keepalive');
                this._watchdogFailCount = 0;
              } catch (kaErr) {
                this._watchdogFailCount = (this._watchdogFailCount || 0) + 1;
                console.warn(`[whatsapp-acc:${this.id}] ⚠️ Keep-alive failure (${this._watchdogFailCount}/3): ${kaErr.message}`);
              }
            }
          }
          // Proactively top up Signal Pre-Keys every 10 mins so new contacts NEVER stall after hours of runtime
          if ((now - (this._lastPreKeyCheckAt || 0)) >= 10 * 60 * 1000) {
            this._lastPreKeyCheckAt = now;
            if (this.sock && typeof this.sock.uploadPreKeysToServerIfRequired === 'function') {
              try {
                await withTimeout(this.sock.uploadPreKeysToServerIfRequired(), 25000, 'prekey-check');
                this._watchdogFailCount = 0;
              } catch (pkErr) {
                this._watchdogFailCount = (this._watchdogFailCount || 0) + 1;
                console.warn(`[whatsapp-acc:${this.id}] ⚠️ Pre-key check failure (${this._watchdogFailCount}/3): ${pkErr.message}`);
              }
            }
          }
          // Self-heal unresponsive sockets after 3 consecutive keep-alive/pre-key failures
          if ((this._watchdogFailCount || 0) >= 3) {
            console.warn(`[whatsapp-acc:${this.id}] ⚠️ Socket unresponsive after ${this._watchdogFailCount} watchdog failures — reconnecting cleanly...`);
            this._watchdogFailCount = 0;
            this.watchdogReconnectCount = (this.watchdogReconnectCount || 0) + 1;
            this.connected = false;
            this.statusText = 'Reconnecting unresponsive session...';
            this.syncDb();
            this.isStarting = false;
            this._scheduleReconnect(1500, 'watchdog-unresponsive');
          }
          return;
        }
        // Self-heal disconnected paired sessions that have saved credentials on disk
        if (!this.connected && !this.isStarting && !this._reconnectTimer && !this._manualLogout && !this.qrDataUrl && this._hasSavedCreds()) {
          if (this.replacedRetries < 6) {
            console.warn(`[whatsapp-acc:${this.id}] 🛠️ Paired session offline — auto-reviving via watchdog...`);
            this._scheduleReconnect(2000, 'watchdog-revive');
          }
        }
      } catch (_) {
      } finally {
        this._healthRunning = false;
      }
    }, 45 * 1000);
    if (this._healthTimer.unref) this._healthTimer.unref();
  }

  cleanupSocket() {
    this._cancelReconnectTimer();
    this._outboundQueueEpoch = (this._outboundQueueEpoch || 0) + 1;
    this._outboundQueue = Promise.resolve();
    this._watchdogFailCount = 0;
    if (this.sock) {
      try {
        if (this.sock.ev) {
          this.sock.ev.removeAllListeners('creds.update');
          this.sock.ev.removeAllListeners('connection.update');
          this.sock.ev.removeAllListeners('messages.upsert');
          this.sock.ev.removeAllListeners('messages.update');
        }
        this.sock.end(new Error('Socket cleanup'));
      } catch (e) {}
      this.sock = null;
    }
  }

  destroyCachesAndTimers() {
    this._cancelReconnectTimer();
    if (this._healthTimer) {
      clearInterval(this._healthTimer);
      this._healthTimer = null;
    }
    if (this._cloudBackupTimer) {
      clearTimeout(this._cloudBackupTimer);
      this._cloudBackupTimer = null;
    }
    try { this.msgRetryCounterCache.destroy(); } catch (_) {}
    try { this.userDevicesCache.destroy(); } catch (_) {}
    this.recentMessages.clear();
    if (this._msgBatchBuffer) this._msgBatchBuffer.clear();
    if (this._lastInboundAtBySender) this._lastInboundAtBySender.clear();
  }

  async start() {
    if (this.isDestroyed) return;
    if (this.isStarting) return;
    this.isStarting = true;
    this.isStartingSince = Date.now();
    this._cancelReconnectTimer();
    this._startHealthWatchdog();

    // Clean up any existing socket and listeners before creating a new connection
    this.cleanupSocket();

    try {
      if (!fs.existsSync(this.authDir)) {
        fs.mkdirSync(this.authDir, { recursive: true });
      }

      // 1. Restore persistent Baileys credentials from MongoDB Atlas cloud if missing or first startup
      if (!this._hasRestoredFromCloud || !this._hasSavedCreds()) {
        try {
          await db.restoreBaileysAuthFromMongo(this.id, this.authDir);
          this._hasRestoredFromCloud = true;
        } catch (restErr) {
          console.warn(`[whatsapp-acc:${this.id}] Cloud auth restore warning:`, restErr.message);
        }
      }

      console.log(`[whatsapp-acc:${this.id}] Initializing session in: ${this.authDir}`);
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      const waLogger = pino({ level: process.env.WA_LOG_LEVEL || 'warn' });
      const cachedKeys = typeof makeCacheableSignalKeyStore === 'function'
        ? makeCacheableSignalKeyStore(state.keys, waLogger)
        : state.keys;
      this.state = { creds: state.creds, keys: cachedKeys };
      this.saveCreds = saveCreds;

      const version = await resolveLiveWaVersion();

      const currentSock = makeWASocket({
        version,
        auth: this.state,
        printQRInTerminal: false,
        logger: waLogger,
        browser: ['OmniSix AI (' + this.id + ')', 'Chrome', '128.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 20000,
        retryRequestDelayMs: 2000,
        emitOwnEvents: false,
        msgRetryCounterCache: this.msgRetryCounterCache,
        userDevicesCache: this.userDevicesCache,
        getMessage: async (key) => this._getStoredMessage(key)
      });
      this.sock = currentSock;

      currentSock.ev.on('creds.update', async () => {
        if (this.sock !== currentSock) return;
        try {
          await this.saveCreds();
        } catch (e) {}
        this.scheduleCloudAuthBackup();
      });

      currentSock.ev.on('connection.update', async (update) => {
        if (this.sock !== currentSock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.isStarting = false;
          this.rawQr = qr;
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, {
              margin: 2,
              scale: 8,
              color: { dark: '#000000', light: '#ffffff' }
            });
            this.statusText = 'QR Code Ready — Please scan from WhatsApp > Linked Devices';
            console.log(`[whatsapp-acc:${this.id}] ✅ New genuine QR Code generated!`);
            this.syncDb();
          } catch (qrErr) {
            console.error(`[whatsapp-acc:${this.id}] QR generation error:`, qrErr.message);
          }
        }

        if (connection === 'close') {
          this.connected = false;
          this.qrDataUrl = null;
          this.isStarting = false;
          if (this.isDestroyed) return;
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          if (statusCode === 405) {
            _cachedWaVersion = null; // Force fresh WA Web version fetch on HTTP 405
          }
          const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
          const isReplaced = statusCode === DisconnectReason.connectionReplaced || statusCode === 440;
          const shouldReconnect = !isLoggedOut && !isReplaced;
          console.warn(`[whatsapp-acc:${this.id}] Connection closed (${statusCode}). Reconnecting: ${shouldReconnect}`);

          if (isReplaced) {
            if (this.replacedRetries < 6) {
              this.replacedRetries += 1;
              const waitReplacedMs = (this.replacedRetries === 1 && process.uptime() < 120)
                ? 3500
                : Math.min(45000, 12000 * this.replacedRetries);
              this.statusText = `Connection overlap detected — auto-reconnecting in ${Math.max(1, Math.round(waitReplacedMs / 1000))}s (${this.replacedRetries}/6)...`;
              this.syncDb();
              this._scheduleReconnect(waitReplacedMs, `connectionReplaced-${this.replacedRetries}`);
              return;
            }
            this.statusText = 'Session replaced by another device. Click Refresh Barcode to reconnect.';
            this.syncDb();
            return;
          }

          this.statusText = shouldReconnect
            ? `Disconnected (code ${statusCode || 'network'}). Reconnecting automatically...`
            : 'Logged out. Generating new QR code...';

          this.syncDb();

          if (shouldReconnect) {
            if (statusCode === 405 && !this._hasSavedCreds() && this.reconnectAttempts >= 3) {
              await resolveLiveWaVersion(true).catch(() => {});
              this.clearAuth();
            }
            const baseWaitMs = statusCode === 515
              ? 1000
              : Math.min(30000, 2000 * Math.pow(1.5, this.reconnectAttempts++));
            const jitterMs = statusCode === 515 ? 0 : Math.floor(Math.random() * 1000);
            this._scheduleReconnect(baseWaitMs + jitterMs, `close-${statusCode || 'net'}`);
          } else {
            this.clearAuth();
            this._scheduleReconnect(3000, 'logged-out');
          }
        } else if (connection === 'open') {
          this.isStarting = false;
          this._manualLogout = false;
          const userJid = currentSock.user?.id || '';
          const connectedPhone = userJid.split(':')[0] || userJid.split('@')[0];

          const normalizePhone = (raw) => {
            let d = String(raw || '').replace(/\D/g, '');
            if (d.startsWith('00')) d = d.slice(2);
            if (d.startsWith('0') && d.length === 10) d = '94' + d.slice(1);
            else if (d.length === 9 && d.startsWith('7')) d = '94' + d;
            return d;
          };

          // Enforce Trial Phone Lock on QR Code connections too
          const storeBiz = this.businessId ? (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId)) : null;
          const hasPaidLic = storeBiz ? (db.data.licenses || []).some(l => l.businessId === storeBiz.id && l.status === 'Active' && l.plan !== 'TRIAL') : false;
          if (!hasPaidLic && storeBiz && storeBiz.trialPhone) {
            const expectedTrialPhone = normalizePhone(storeBiz.trialPhone);
            const actualConnectedPhone = normalizePhone(connectedPhone);
            if (actualConnectedPhone && expectedTrialPhone && actualConnectedPhone !== expectedTrialPhone) {
              console.warn(`[WA-TRIAL-LOCK] Blocked QR/session connect: +${connectedPhone} does not match trialPhone +${storeBiz.trialPhone} for store ${storeBiz.id}`);
              this.connected = false;
              this.phoneNumber = null;
              this.qrDataUrl = null;
              this.rawQr = null;
              this.statusText = `Blocked: Trial සඳහා ලියාපදිංචි වූ (+${expectedTrialPhone}) අංකය පමණක් link කළ හැක.`;
              try { await currentSock.logout(); } catch (_) {}
              this.clearAuth();
              this.syncDb();
              return;
            }
          }

          this.connected = true;
          this.reconnectAttempts = 0;
          this._watchdogFailCount = 0;
          this._lastConnectedAt = Date.now();
          this._lastKeepAliveAt = Date.now();
          this._lastPreKeyCheckAt = Date.now();
          try { this.userDevicesCache.flushAll(); } catch (_) {}
          this.qrDataUrl = null;
          this.rawQr = null;

          if (this._stableResetTimer) clearTimeout(this._stableResetTimer);
          this._stableResetTimer = setTimeout(() => {
            this._stableResetTimer = null;
            if (this.connected && !this.isDestroyed) {
              this.replacedRetries = 0;
            }
          }, 2 * 60 * 1000);
          if (this._stableResetTimer.unref) this._stableResetTimer.unref();

          this.phoneNumber = connectedPhone;
          this.statusText = `Connected as +${this.phoneNumber}`;

          console.log(`[whatsapp-acc:${this.id}] 🚀 Connected successfully as +${this.phoneNumber}!`);
          this.syncDb();
          db.backupBaileysAuthToMongo(this.id, this.authDir).catch(() => {});
          this.scheduleCloudAuthBackup();
        }
      });

      // ─── Incoming Messages & Routing ─────────────────────────────────────────
      currentSock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (this.sock !== currentSock) return;
        if (!messages || messages.length === 0) return;

        // Ignore historical sync bursts unless recent (< 5 mins)
        const nowSec = Math.floor(Date.now() / 1000);
        const liveMessages = messages.filter(m => {
          if (!m || !m.key || m.key.fromMe) return false;
          if (!type || type === 'notify') return true;
          const ts = Number(m.messageTimestamp || 0);
          return ts > 0 && (nowSec - ts) <= 300;
        });

        // Process each message without blocking sibling messages on debounce timers
        for (const msg of liveMessages) {
          this._processSingleIncomingMessage(msg).catch((msgErr) => {
            console.error(`[whatsapp-acc:${this.id}] Message handling error:`, msgErr && msgErr.stack ? msgErr.stack : msgErr);
          });
        }
      });

      // Handle decrypted Placeholder / Retry (PDO) message updates (critical for new contacts!)
      currentSock.ev.on('messages.update', (updates) => {
        if (this.sock !== currentSock) return;
        if (!Array.isArray(updates) || updates.length === 0) return;
        for (const u of updates) {
          if (!u || !u.key || u.key.fromMe || !u.update || !u.update.message) continue;
          const msgId = u.key.id;
          if (msgId && this.manager && this.manager.isMessageProcessed(msgId)) continue;
          this._processSingleIncomingMessage({
            key: u.key,
            message: u.update.message,
            messageTimestamp: u.update.messageTimestamp || Math.floor(Date.now() / 1000),
            pushName: u.update.pushName
          }).catch((msgErr) => {
            console.error(`[whatsapp-acc:${this.id}] Message update handling error:`, msgErr && msgErr.stack ? msgErr.stack : msgErr);
          });
        }
      });

    } catch (err) {
      console.error(`[whatsapp-acc:${this.id}] Failed to start session:`, err.message);
      this.statusText = 'Init error: ' + err.message + ' — retrying...';
      this.syncDb();
      if (!this.isDestroyed) {
        const retryMs = Math.min(30000, 3000 * Math.pow(1.5, this.reconnectAttempts++));
        this._scheduleReconnect(retryMs, 'start-error');
      }
    } finally {
      this.isStarting = false;
    }
  }

  async _processSingleIncomingMessage(msg) {
    try {
      if (msg.key.fromMe) return;
      const remoteJid = msg.key.remoteJid;
      const remoteJidAlt = msg.key.remoteJidAlt || msg.key.senderPn || '';
      if (!remoteJid || remoteJid.includes('@g.us') || remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) return;

      // [WA-TRIAL-GUARD] Stop all WhatsApp automation if trial or subscription is expired
      const storeBiz = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
      const subStatus = db.isBusinessSubscriptionActive(storeBiz.id);
      if (!subStatus.active) {
        console.warn(`[WA-TRIAL-GUARD] Trial or Subscription expired for store ${storeBiz.name} (${storeBiz.id}). Stopping AI auto-reply.`);
        return;
      }

      // Skip empty/undecrypted CIPHERTEXT stubs WITHOUT blacklisting msgId so Signal-retried or PDO-decrypted delivery still runs!
      const isCiphertextStub = typeof WAMessageStubType !== 'undefined' && msg.messageStubType === WAMessageStubType.CIPHERTEXT;
      if (!msg.message || isCiphertextStub) {
        if (isCiphertextStub) {
          this.ciphertextStubCount = (this.ciphertextStubCount || 0) + 1;
          console.warn(`[whatsapp-acc:${this.id}] ⏳ Encrypted/CIPHERTEXT placeholder from ${remoteJid} (id=${msg.key?.id}, count=${this.ciphertextStubCount}) — awaiting Signal retry/PDO without blacklisting.`);
        }
        return;
      }

      this._rememberMessage(msg.key, msg.message);

      // WhatsApp Message Deduplication (only drops already-processed or currently in-flight decrypted messages)
      const msgId = msg.key?.id;
      if (msgId && this.manager && (this.manager.isMessageProcessed(msgId) || this.manager.isMessageInFlight(msgId))) {
        return;
      }
      if (msgId && this.manager) this.manager.markMessageInFlight(msgId);

      // Unwrap ephemeral / disappearing / viewOnce / edited / documentWithCaption wrappers (Baileys v7)
      const unwrappedMsg = (typeof normalizeMessageContent === 'function' ? normalizeMessageContent(msg.message) : msg.message) || msg.message || {};

      const audioMsg = unwrappedMsg?.audioMessage;
      const isVoiceNote = !!audioMsg;
      let rawAudioBuffer = null;

      let text = unwrappedMsg?.conversation ||
                   unwrappedMsg?.extendedTextMessage?.text ||
                   unwrappedMsg?.imageMessage?.caption ||
                   unwrappedMsg?.videoMessage?.caption ||
                   unwrappedMsg?.documentMessage?.caption ||
                   unwrappedMsg?.buttonsResponseMessage?.selectedButtonId ||
                   unwrappedMsg?.buttonsResponseMessage?.selectedDisplayText ||
                   unwrappedMsg?.templateButtonReplyMessage?.selectedId ||
                   unwrappedMsg?.templateButtonReplyMessage?.selectedDisplayText ||
                   unwrappedMsg?.listResponseMessage?.singleSelectReply?.selectedRowId ||
                   unwrappedMsg?.listResponseMessage?.title ||
                   unwrappedMsg?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
                   '';

      // Download & inspect ANY incoming image via Gemini Multimodal Vision (Bank slips, product photos, screenshots, etc.)
      const mediaMsgObj = (msg.message !== unwrappedMsg) ? { ...msg, message: unwrappedMsg } : msg;
      const quotedCtx = extractQuotedContext(unwrappedMsg);
      const imgMsg = unwrappedMsg?.imageMessage;
            const isImage = !!imgMsg;
            let slipResult = null;
            let rawImgBase64 = null;
            let rawImgMime = (imgMsg?.mimetype || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
            let imageVisionDescription = '';
            let customerOriginalCaption = text ? text.trim() : '';

            if (isImage) {
              console.log(`[whatsapp-acc:${this.id}] 📷 Received WhatsApp Image from ${remoteJid}`);
              try {
                const imgBuffer = await withTimeout(
                  downloadMediaMessage(
                    mediaMsgObj,
                    'buffer',
                    {},
                    { logger: pino({ level: 'silent' }), reuploadRequest: this.sock.updateMediaMessage }
                  ),
                  20000,
                  'wa-downloadImage'
                );
                if (imgBuffer) {
                  if (imgBuffer.length <= 580 * 1024) {
                    rawImgBase64 = imgBuffer.toString('base64');
                  }
                  const activeBiz = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
                  const settings = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();
                  const geminiKeys = resolveStoreGeminiKeys(settings, activeBiz);
                  if (this.manager.imageAnalyzeHandler) {
                    slipResult = await this.manager.imageAnalyzeHandler(imgBuffer, rawImgMime, customerOriginalCaption, activeBiz.name, geminiKeys.length > 0 ? geminiKeys : null);
                  } else if (geminiKeys.length > 0) {
                    slipResult = await verifyBankSlipWithGeminiVision(imgBuffer, rawImgMime, geminiKeys[0]);
                  }
                  if (slipResult && slipResult.imageDescription) {
                    imageVisionDescription = slipResult.imageDescription + (slipResult.customerIntent ? ` — ${slipResult.customerIntent}` : '');
                  } else if (slipResult && slipResult.summary) {
                    imageVisionDescription = slipResult.summary;
                  }
                }
              } catch (imgErr) {
                console.error(`[whatsapp-acc:${this.id}] Image vision error:`, imgErr.message);
              }

              if (slipResult && slipResult.isBankSlip) {
                text = `[Bank Payment Slip - Rs. ${slipResult.amount}]`;
              } else if (imageVisionDescription) {
                text = customerOriginalCaption
                  ? `${customerOriginalCaption} [📷 Image Content: ${imageVisionDescription}]`
                  : `📷 [Image Sent: ${imageVisionDescription}]`;
              } else if (!text || text.trim().length === 0) {
                text = `📷 [Customer Sent an Image]`;
              }
            }

            // Download and transcribe audio if voice note received
            let isVoiceTranscribed = false;
            let voiceWavBase64 = null;
            if (isVoiceNote) {
              console.log(`[whatsapp-acc:${this.id}] 🎙️ Received WhatsApp Voice Note (${audioMsg.seconds || 0}s) from ${remoteJid}`);
              try {
                const buffer = await withTimeout(
                  downloadMediaMessage(
                    mediaMsgObj,
                    'buffer',
                    {},
                    { logger: pino({ level: 'silent' }), reuploadRequest: this.sock.updateMediaMessage }
                  ),
                  20000,
                  'wa-downloadAudio'
                );
                console.log(`[whatsapp-acc:${this.id}] 🎙️ Downloaded voice buffer: ${buffer ? buffer.length : 0} bytes (${audioMsg.mimetype || 'audio/ogg'})`);
                if (buffer && buffer.length > 0) {
                  rawAudioBuffer = buffer;
                  // Fast-path: send native WhatsApp OGG/Opus directly to Gemini 2.5 Flash STT (0ms ffmpeg overhead!)
                  if (this.manager.audioTranscribeHandler) {
                    const activeBizV = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
                    const settingsV = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();
                    const voiceGeminiKeys = resolveStoreGeminiKeys(settingsV, activeBizV);
                    const transcribed = await this.manager.audioTranscribeHandler(buffer, audioMsg.mimetype || 'audio/ogg; codecs=opus', voiceGeminiKeys.length > 0 ? voiceGeminiKeys : null);
                    if (transcribed && transcribed.trim().length > 0) {
                      text = transcribed.trim();
                      isVoiceTranscribed = true;
                      console.log(`[whatsapp-acc:${this.id}] 📝 Transcribed Voice Note: "${text}"`);
                    }
                  }
                  // Only spawn ffmpeg 16kHz WAV transcoding if direct OGG STT did not produce a transcript
                  if (!isVoiceTranscribed) {
                    const wav16 = await transcodeToGeminiWav16k(buffer).catch(() => null);
                    if (wav16) {
                      voiceWavBase64 = wav16.toString('base64');
                    }
                  }
                }
              } catch (audioErr) {
                console.error(`[whatsapp-acc:${this.id}] Voice note transcribe error:`, audioErr.message);
              }

              if (!text || text.trim().length === 0) {
                text = voiceWavBase64
                  ? 'Please listen directly to my attached WhatsApp voice note and answer my exact spoken question from your official dataset.'
                  : `[Voice Note (${audioMsg.seconds || 0}s) — Could not transcribe clearly]`;
              }
            }
            const isVoiceUnclear = isVoiceNote && !isVoiceTranscribed && !voiceWavBase64;

            // Download & analyze PDF / Document attachments (bank e-receipts, catalogs, quotations)
            const docMsg = unwrappedMsg?.documentMessage;
            const isDocument = !!docMsg;
            let docFileName = docMsg?.fileName || 'Document.pdf';
            let docSummary = '';
            if (isDocument) {
              console.log(`[whatsapp-acc:${this.id}] 📄 Received WhatsApp Document "${docFileName}" (${docMsg.mimetype || 'application/pdf'}) from ${remoteJid}`);
              try {
                const docBuffer = await withTimeout(
                  downloadMediaMessage(
                    mediaMsgObj,
                    'buffer',
                    {},
                    { logger: pino({ level: 'silent' }), reuploadRequest: this.sock.updateMediaMessage }
                  ),
                  20000,
                  'wa-downloadDoc'
                );
                if (docBuffer && docBuffer.length > 0 && docBuffer.length <= 6 * 1024 * 1024) {
                  const activeBizD = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
                  const settingsD = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();
                  const docKeys = resolveStoreGeminiKeys(settingsD, activeBizD);
                  if (this.manager.documentAnalyzeHandler) {
                    const docRes = await this.manager.documentAnalyzeHandler(
                      docBuffer,
                      docMsg.mimetype || 'application/pdf',
                      docFileName,
                      customerOriginalCaption,
                      activeBizD.name,
                      docKeys.length > 0 ? docKeys : null
                    );
                    if (docRes && docRes.isBankSlip) {
                      slipResult = docRes;
                    }
                    if (docRes && docRes.summary) {
                      docSummary = docRes.summary + (docRes.customerIntent ? ` — ${docRes.customerIntent}` : '');
                    }
                  }
                }
              } catch (docErr) {
                console.error(`[whatsapp-acc:${this.id}] Document analyze error:`, docErr.message);
              }
              if (slipResult && slipResult.isBankSlip) {
                text = `[PDF Bank Payment Slip - Rs. ${slipResult.amount}]`;
              } else {
                const docTag = docSummary
                  ? `[📄 Document "${docFileName}": ${docSummary}]`
                  : `[📄 Customer Sent Document: "${docFileName}"]`;
                text = customerOriginalCaption ? `${customerOriginalCaption} ${docTag}` : docTag;
              }
            }

            // Resolve WhatsApp GPS Location Pin -> District, Zone & Sri Lanka Courier Fee
            const locMsg = unwrappedMsg?.locationMessage || unwrappedMsg?.liveLocationMessage;
            let locationData = null;
            if (locMsg && (locMsg.degreesLatitude !== undefined || locMsg.degreesLongitude !== undefined)) {
              try {
                const activeBizL = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
                const settingsL = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();
                locationData = await resolveSriLankaLocation(
                  locMsg.degreesLatitude,
                  locMsg.degreesLongitude,
                  locMsg.name || '',
                  locMsg.address || '',
                  settingsL
                );
                if (locationData) {
                  const delivOn = isDeliveryEnabled(settingsL);
                  const locNote = `[📍 Customer Shared Location Pin: ${locationData.formattedAddress} | District: ${locationData.district} | Zone: ${locationData.zone}${delivOn ? ` | Estimated Courier Fee: Rs. ${locationData.estimatedFee}` : ''}]`;
                  text = text && text.trim() ? `${text.trim()} ${locNote}` : locNote;
                  recordAiLog({
                    category: 'location',
                    provider: 'nominatim',
                    status: 'ok',
                    businessId: activeBizL?.id,
                    phone: remoteJid.split('@')[0],
                    summary: `Pin resolved: ${locationData.district} (${locationData.zone}) Rs. ${locationData.estimatedFee}`
                  });
                }
              } catch (locErr) {
                console.warn(`[whatsapp-acc:${this.id}] Location resolve error:`, locErr.message);
              }
            }

            // Extract & understand short WhatsApp Videos via ffmpeg keyframes + Gemini Vision
            const vidMsg = unwrappedMsg?.videoMessage;
            const isVideo = !!vidMsg;
            let videoSummary = '';
            if (isVideo) {
              console.log(`[whatsapp-acc:${this.id}] 🎬 Received WhatsApp Video (${vidMsg.seconds || 0}s) from ${remoteJid}`);
              try {
                const vidBuffer = await withTimeout(
                  downloadMediaMessage(
                    mediaMsgObj,
                    'buffer',
                    {},
                    { logger: pino({ level: 'silent' }), reuploadRequest: this.sock.updateMediaMessage }
                  ),
                  25000,
                  'wa-downloadVideo'
                );
                if (vidBuffer && vidBuffer.length > 0 && vidBuffer.length <= 12 * 1024 * 1024 && this.manager.videoAnalyzeHandler) {
                  const activeBizVid = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
                  const settingsVid = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();
                  const vidKeys = resolveStoreGeminiKeys(settingsVid, activeBizVid);
                  const vidRes = await this.manager.videoAnalyzeHandler(vidBuffer, customerOriginalCaption, activeBizVid.name, vidKeys.length > 0 ? vidKeys : null);
                  if (vidRes && vidRes.videoSummary) {
                    videoSummary = vidRes.videoSummary + (vidRes.customerIntent ? ` — ${vidRes.customerIntent}` : '');
                  }
                }
              } catch (vidErr) {
                console.warn(`[whatsapp-acc:${this.id}] Video analyze error:`, vidErr.message);
              }
              const vidTag = videoSummary
                ? `[🎬 Customer Video Content: ${videoSummary}]`
                : `[🎬 Customer Sent Short Video (${vidMsg.seconds || 0}s)]`;
              text = customerOriginalCaption ? `${customerOriginalCaption} ${vidTag}` : vidTag;
            }

            // Strip ORDER tags from customer input to prevent order forgery via prompt injection
            const sanitizedText = text.replace(/\[\[ORDER:.*?\]\]/gi, '').replace(/\[\[CONFIRM_ORDER:.*?\]\]/gi, '').trim();
            if (!sanitizedText) return;

            // Mark decrypted message ID processed ONLY after confirming real content exists
            if (msgId && this.manager) {
              this.manager.markMessageProcessed(msgId);
            }

            // Baileys v7 LID resolution: prefer real phone number from remoteJidAlt when remoteJid is @lid
            const pnSource = (remoteJid.endsWith('@lid') && remoteJidAlt && remoteJidAlt.includes('@s.whatsapp.net'))
              ? remoteJidAlt
              : remoteJid;
            const senderPhone = pnSource.split('@')[0].split(':')[0];
            const senderName = msg.pushName || 'Customer';
            const accountTag = this.phoneNumber ? `Line: +${this.phoneNumber}` : this.label;

            console.log(`[whatsapp-acc:${this.id}] 📩 Incoming from ${senderPhone} (${senderName}) [${isVoiceNote ? 'Voice Note' : 'Text'}]: "${sanitizedText}"`);

            // Resolve store / business scoped to this specific WhatsApp account
            const activeBiz = (this.businessId && (db.getBusiness(this.businessId) || db.getAllBusinesses().find(b => b.id === this.businessId))) || db.getActiveBusiness();
            const settings = (this.businessId && db.getTenantSettings(this.businessId)) || db.getSettings();

            // If Gemini Vision verified this as a genuine Bank Transfer Slip
            if (slipResult && slipResult.isBankSlip) {
              console.log(`[whatsapp-acc:${this.id}] 🧾 Bank Slip Verified via Gemini Vision: Rs. ${slipResult.amount} (${slipResult.bankName})`);
              const allOrders = db.getOrders(activeBiz.id);
              const cleanSender = senderPhone.replace(/\D/g, '');
              const matchedOrder = allOrders.find(o => 
                (o.status === 'Pending' || o.status === 'Pending Payment') &&
                o.customerPhone && (o.customerPhone.includes(cleanSender) || cleanSender.includes(o.customerPhone.replace(/\D/g, '')))
              );

              if (matchedOrder) {
                db.updateOrderStatus(matchedOrder.id, 'Slip Verified');
                console.log(`[whatsapp-acc:${this.id}] ✅ Order #${matchedOrder.id} status updated to 'Slip Verified'`);
              }

              const confirmText = `🧾 *ස්තූතියි! ඔබගේ බැංකු ගෙවීම් රිසිට්පත තහවුරු විය (Payment Slip Verified)*\n\n` +
                `🏦 බැංකුව: *${slipResult.bankName || 'Bank of Sri Lanka'}*\n` +
                `💰 ගෙවූ මුදල: *Rs. ${Number(slipResult.amount || 0).toLocaleString()}*\n` +
                `🔖 යොමු අංකය: *${slipResult.referenceNumber || 'N/A'}*\n` +
                (matchedOrder ? `📦 අදාළ ඇණවුම: *#${matchedOrder.id}*\n\n` : `\n`) +
                `අපගේ කාර්ය මණ්ඩලය විසින් ඔබගේ ඇණවුම සූදානම් කර කඩිනමින් කුරියර් වෙත භාරදෙනු ඇත. ඔබට ස්තූතියි! 🙏✨`;

              let savedSlipMedia = null;
              if (rawImgBase64) {
                savedSlipMedia = await mediaStore.saveMedia(Buffer.from(rawImgBase64, 'base64'), rawImgMime || 'image/jpeg', {
                  source: 'wa_slip',
                  businessId: activeBiz.id,
                  phone: senderPhone
                }).catch(() => null);
              }
              const slipInlineB64 = (rawImgBase64 && (!savedSlipMedia || rawImgBase64.length <= 250000)) ? rawImgBase64 : null;

              await this.sendWithJidFallback(remoteJid, async () => ({ text: confirmText }), remoteJidAlt);
              db.addChatMessage(senderPhone, 'customer', isDocument ? `📄 [PDF Bank Slip Attached: Rs. ${slipResult.amount}]` : `📷 [Bank Slip Attached: Rs. ${slipResult.amount}]`, senderName, senderPhone, activeBiz.id, {
                accountId: this.id, accountPhone: this.phoneNumber || '', accountLabel: this.label || '', remoteJid: remoteJid, remoteJidAlt: remoteJidAlt || undefined, channel: 'whatsapp',
                ...(savedSlipMedia ? { mediaUrl: savedSlipMedia.url } : {}),
                ...(slipInlineB64 ? { imageBase64: slipInlineB64, imageMimeType: rawImgMime } : (rawImgBase64 ? { imageMimeType: rawImgMime } : {})),
                ...(rawImgBase64 ? { visionSummary: imageVisionDescription || `Bank Slip Verified: Rs. ${slipResult.amount}` } : {}),
                ...(isDocument ? { docFileName, docSummary: docSummary || `Bank Slip Verified: Rs. ${slipResult.amount}` } : {})
              });
              db.addChatMessage(senderPhone, 'ai', confirmText, senderName, senderPhone, activeBiz.id, { accountId: this.id, accountPhone: this.phoneNumber || '', accountLabel: this.label || '', remoteJid: remoteJid, remoteJidAlt: remoteJidAlt || undefined, channel: 'whatsapp' });
              return;
            }

            // Store message in unified database with receiving account tag, Cloud Media offload & AI Vision summary
            const cleanAudioMime = isVoiceNote ? ((audioMsg.mimetype || 'audio/ogg').split(';')[0].trim() || 'audio/ogg') : null;
            let savedInboundMedia = null;
            if (isVoiceNote && rawAudioBuffer) {
              savedInboundMedia = await mediaStore.saveMedia(rawAudioBuffer, cleanAudioMime, {
                source: 'wa_voice_in',
                businessId: activeBiz.id,
                phone: senderPhone
              }).catch(() => null);
            } else if (isImage && rawImgBase64) {
              savedInboundMedia = await mediaStore.saveMedia(Buffer.from(rawImgBase64, 'base64'), rawImgMime || 'image/jpeg', {
                source: 'wa_image_in',
                businessId: activeBiz.id,
                phone: senderPhone
              }).catch(() => null);
            }
            const inlineAudioB64 = (isVoiceNote && rawAudioBuffer && (!savedInboundMedia || rawAudioBuffer.length <= 250000))
              ? rawAudioBuffer.toString('base64')
              : null;
            const inlineImgB64 = (isImage && rawImgBase64 && (!savedInboundMedia || rawImgBase64.length <= 250000))
              ? rawImgBase64
              : null;
            const storedText = isVoiceNote
              ? `🎤 ${text.trim()}`
              : (isImage ? (customerOriginalCaption ? `📷 ${customerOriginalCaption}` : '📷 [Customer Sent an Image]') : text.trim());
            const voiceExtractedOrder = (isVoiceNote && isVoiceTranscribed && !isVoiceUnclear)
              ? await extractStructuredOrderFromText(text.trim(), db.getProducts(activeBiz.id), null, { fastRegexOnly: true }).catch(() => null)
              : null;
            db.addChatMessage(
              senderPhone,
              'customer',
              storedText,
              senderName,
              senderPhone,
              activeBiz.id,
              {
                accountId: this.id,
                accountPhone: this.phoneNumber || '',
                accountLabel: this.label || '',
                remoteJid: remoteJid,
                ...(remoteJidAlt ? { remoteJidAlt } : {}),
                channel: 'whatsapp',
                ...(savedInboundMedia ? { mediaUrl: savedInboundMedia.url } : {}),
                ...(voiceExtractedOrder ? { extractedOrder: voiceExtractedOrder } : {}),
                ...(quotedCtx ? { quotedPreview: quotedCtx.quotedText } : {}),
                ...(isDocument ? { docFileName, ...(docSummary ? { docSummary } : {}) } : {}),
                ...(locationData ? { locationData } : {}),
                ...(isVideo && videoSummary ? { videoSummary } : {}),
                ...(isVoiceNote ? { mimeType: cleanAudioMime, ...(inlineAudioB64 ? { audioBase64: inlineAudioB64 } : {}) } : {}),
                ...(isImage && rawImgBase64 ? { imageMimeType: rawImgMime, ...(inlineImgB64 ? { imageBase64: inlineImgB64 } : {}), visionSummary: imageVisionDescription || null } : {})
              }
            );

            // Check if AI Bot is disabled for this specific account
            if (!this.botActive) {
              console.log(`[whatsapp-acc:${this.id}] ⏸️ Bot disabled on this line. Human manual mode active.`);
              return;
            }

            // Check Human Takeover Mode (Strictly Tenant-Scoped)
            const chat = db.getChat(senderPhone, activeBiz.id);
            if (chat && chat.aiMuted && Date.now() < (chat.aiMuteUntil || Infinity)) {
              console.log(`[whatsapp-acc:${this.id}] 🛑 Chat ${senderPhone} is Human-Takeover Muted. Skipping AI.`);
              return;
            }

            // 💬 Feature #4: Smart Instant-First WhatsApp Message Batching / Debounce Queue
            // Single messages pass with ultra-low latency (<=60ms); rapid consecutive bursts coalesce cleanly into 1 AI reply.
            const rawCfgBatchMs = (db.data && db.data.brainConfig && typeof db.data.brainConfig.waBatchWindowMs === 'number')
              ? db.data.brainConfig.waBatchWindowMs
              : 120;
            const batchWindowMs = (rawCfgBatchMs === 800 || rawCfgBatchMs === 2500) ? 120 : rawCfgBatchMs;
            if (!isImage && !isVoiceNote && batchWindowMs > 0) {
              if (!this._msgBatchBuffer) this._msgBatchBuffer = new Map();
              if (!this._lastInboundAtBySender) this._lastInboundAtBySender = new Map();
              const nowInTs = Date.now();
              const prevSeenAt = this._lastInboundAtBySender.get(senderPhone) || 0;
              this._lastInboundAtBySender.set(senderPhone, nowInTs);
              if (this._lastInboundAtBySender.size > 2000) {
                const oldestK = this._lastInboundAtBySender.keys().next().value;
                if (oldestK) this._lastInboundAtBySender.delete(oldestK);
              }
              const hasActiveBatch = this._msgBatchBuffer.has(senderPhone);
              const isRapidFollowup = hasActiveBatch || ((nowInTs - prevSeenAt) < 2200);
              const effectiveWaitMs = isRapidFollowup ? Math.min(Math.max(batchWindowMs, 150), 450) : Math.min(batchWindowMs, 35);

              const prevEntry = this._msgBatchBuffer.get(senderPhone) || { texts: [], gen: 0 };
              const myGen = prevEntry.gen + 1;
              prevEntry.texts.push(text.trim());
              prevEntry.gen = myGen;
              this._msgBatchBuffer.set(senderPhone, prevEntry);
              if (effectiveWaitMs > 0) {
                await new Promise(r => setTimeout(r, effectiveWaitMs));
              }
              const latest = this._msgBatchBuffer.get(senderPhone);
              if (!latest || latest.gen !== myGen) {
                return; // Newer message arrived within batch window; let the latest handler reply once for all
              }
              text = latest.texts.join('\n');
              this._msgBatchBuffer.delete(senderPhone);
              if (latest.texts.length > 1) {
                console.log(`[whatsapp-acc:${this.id}] 📦 Batched ${latest.texts.length} rapid messages from ${senderPhone} into 1 unified AI turn.`);
              }
            }

            const executeAiTurn = async () => {
            let composingSent = false;
            try {
            let aiReply = '';
            let isQuickActionHandled = false;
            const cleanText = text.trim();
            const lowerText = cleanText.toLowerCase();

            // 🛡️ Security Shield: Block Prompt Injections & Jailbreak Attempts
            if (typeof PromptInjectionShield !== 'undefined') {
              const injectionCheck = PromptInjectionShield.inspect(cleanText);
              if (injectionCheck.isSuspicious) {
                aiReply = injectionCheck.safeReply;
                isQuickActionHandled = true;
                console.warn(`🚨 [SECURITY SENTINEL] Prompt injection neutralized from ${senderPhone}: ${injectionCheck.pattern}`);
                try {
                  db.logAuditEvent({
                    type: 'PROMPT_INJECTION_DEFENSE',
                    businessId: activeBiz.id,
                    actor: `WhatsApp User (+${senderPhone})`,
                    ip: senderPhone,
                    status: 'BLOCKED',
                    details: { pattern: injectionCheck.pattern, preview: cleanText.slice(0, 80) }
                  });
                } catch (_) {}
              }
            }

            // 🔘 Fast-Track Interactive Quick Actions (Buttons & Number Replies)
            const bizSettings = (db.getTenantSettings && db.getTenantSettings(activeBiz.id)) || db.getSettings();
            const quickLang = LanguageDetectionEngine.detectLanguage(cleanText, chat?.messages || []);
            const resolvedQuickBtns = this.manager && typeof this.manager.resolveAgentQuickButtons === 'function'
              ? this.manager.resolveAgentQuickButtons(bizSettings, quickLang)
              : [];
            const numChoiceIdx = ['1', '2', '3'].indexOf(cleanText.trim());
            const matchedCustomBtn = (numChoiceIdx >= 0 && resolvedQuickBtns[numChoiceIdx])
              ? resolvedQuickBtns[numChoiceIdx]
              : resolvedQuickBtns.find(b => b && b.label && b.label.toLowerCase() === lowerText);

            const isDefaultAction = (btn, defAct) => !btn || !btn.action || btn.action === defAct;

            if ((matchedCustomBtn && matchedCustomBtn.id === 'ACTION_CATALOG' && isDefaultAction(matchedCustomBtn, 'Show product catalog & prices')) || lowerText === 'action_catalog' || lowerText === 'catalog' || lowerText === 'menu' || lowerText === 'භාණ්ඩ' || lowerText === 'මිල ගණන්') {
              const storeProds = db.getProducts(activeBiz.id) || [];
              if (storeProds.length > 0) {
                aiReply = buildQuickCatalogReply(activeBiz, storeProds, bizSettings, quickLang);
                isQuickActionHandled = true;
              }
            } else if ((matchedCustomBtn && matchedCustomBtn.id === 'ACTION_ORDER' && isDefaultAction(matchedCustomBtn, 'I want to place an order')) || lowerText === 'action_order' || lowerText === 'order' || lowerText === 'order now' || lowerText === 'ඇණවුම්' || lowerText === 'buy') {
              aiReply = buildQuickOrderReply(activeBiz, bizSettings, quickLang);
              isQuickActionHandled = true;
            } else if ((matchedCustomBtn && matchedCustomBtn.id === 'ACTION_AGENT' && isDefaultAction(matchedCustomBtn, 'Connect me with a human agent')) || lowerText === 'action_agent' || lowerText === 'agent' || lowerText === 'human' || lowerText === 'talk to agent' || lowerText === 'මිනිසෙකු') {
              const muteMins = Math.max(1, parseInt(bizSettings?.humanTakeoverDurationMinutes, 10) || 30);
              aiReply = `👤 *Human Agent Connection:*\n\nඅපගේ පාරිභෝගික සේවා නිලධාරියෙකු (Human Support Agent) සුළු මොහොතකින් ඔබ හා සෘජුව සම්බන්ධ වනු ඇත. කරුණාකර රැඳී සිටින්න. 🙏`;
              db.setChatAiMute(senderPhone, true, muteMins, activeBiz.id);
              if (bizSettings?.isOwnerAlertEnabled && bizSettings?.ownerAlertPhone) {
                const alertText = `🚨 *Human Agent Requested!*\n\nCustomer: *${senderName}* (+${senderPhone})\nStore: *${activeBiz.name}*\nStatus: AI Muted for ${muteMins}m. Please take over this chat now.`;
                this.manager.sendTextMessage(bizSettings.ownerAlertPhone, alertText, this.id, { businessId: activeBiz.id }).catch(() => {});
              }
              isQuickActionHandled = true;
            } else if (matchedCustomBtn && matchedCustomBtn.action) {
              text = matchedCustomBtn.action;
            }

            if (isVoiceUnclear) {
              const histLang = LanguageDetectionEngine.resolveLanguageFromHistory(chat?.messages || []) || 'Sinhala';
              aiReply = histLang === 'English'
                ? `Sorry, I couldn't hear that voice note clearly 🙏 Could you please resend it or type your message briefly?`
                : (histLang === 'Tamil' || histLang === 'Tanglish'
                  ? `மன்னிக்கவும், உங்கள் குரல் பதிவு தெளிவாகக் கேட்கவில்லை 🙏 தயவுசெய்து மீண்டும் தெளிவாகப் பேசி அனுப்பவும் அல்லது சுருக்கமாக type செய்து அனுப்பவும்.`
                  : (histLang === 'Singlish'
                    ? `Samawenna, oyage voice note eka pahadiliwa ahune naha 🙏 Karunakara ayeth pahadiliwa kiyala ewanna hari ketiyen type karala ewanna!`
                    : `සමාවෙන්න, ඔබ එවූ Voice Note එක පැහැදිලිව ඇසුණේ නැහැ 🙏 කරුණාකර නැවත පැහැදිලිව කියලා එවන්න හෝ කෙටියෙන් Type කරලා එවන්න!`));
              isQuickActionHandled = true;
            }

            if (!isQuickActionHandled) {
              if (this.manager.aiReplyHandler) {
                const freshChat = db.getChat(senderPhone, activeBiz.id) || chat;
                const planIdPre = (activeBiz && activeBiz.subscriptionPlan) || 'enterprise';
                const activePlanPre = (db.SUBSCRIPTION_PLANS && db.SUBSCRIPTION_PLANS[planIdPre]) || db.SUBSCRIPTION_PLANS?.enterprise;
                const isVoiceAllowedPre = !activePlanPre || (activePlanPre.limits && activePlanPre.limits.voiceNotes !== false);
                const voiceModePre = settings.voiceReplyMode || 'auto';
                const willReplyWithVoice = isVoiceAllowedPre && (
                  voiceModePre === 'always' ||
                  voiceModePre === 'both' ||
                  (voiceModePre === 'auto' && isVoiceNote)
                );
                  const resolvedStoreKeys = resolveStoreGeminiKeys(bizSettings, activeBiz);
                  const isDirectAudioVoiceNote = Boolean(isVoiceNote && !isVoiceTranscribed && voiceWavBase64);
                  const tempSess = {
                  storeName: activeBiz.name,
                  businessId: activeBiz.id,
                  business: activeBiz,
                  customerName: senderName,
                  customerPhone: senderPhone,
                  customerLang: isDirectAudioVoiceNote ? null : quickLang,
                  apiKey: resolvedStoreKeys[0] || '',
                  apiKeys: resolvedStoreKeys,
                  dataset: activeBiz.dataset,
                  isWhatsApp: true,
                  isVoiceCall: false,
                  isCustomerImage: isImage,
                  isCustomerVoiceNote: isVoiceNote,
                  isDirectAudioVoiceNote,
                  willReplyWithVoice,
                  customerAudioBase64: voiceWavBase64 || null,
                  customerAudioMime: voiceWavBase64 ? 'audio/wav' : null,
                  rawCaption: customerOriginalCaption,
                  history: (freshChat?.messages || []).slice(0, -1).slice(-4).map(m => ({
                    role: m.sender === 'customer' ? 'user' : 'model',
                    parts: [{ text: m.text }]
                  }))
                };
                try {
                  if (this.sock && this.connected) {
                    const presenceType = willReplyWithVoice ? 'recording' : 'composing';
                    Promise.resolve(this.sock.sendPresenceUpdate(presenceType, remoteJid)).catch(() => {});
                    composingSent = true;
                  }
                } catch (_) {}
                const aiInputText = quotedCtx ? `${quotedCtx.promptPrefix}\n${text.trim()}` : text.trim();
                try {
                  aiReply = await this.manager.aiReplyHandler(aiInputText, tempSess);
                } catch (aiErr) {
                  console.error(`[whatsapp-acc:${this.id}] AI reply handler error for ${senderPhone}:`, aiErr && aiErr.message ? aiErr.message : aiErr);
                }
                if (!aiReply || !String(aiReply).trim()) {
                  aiReply = quickLang === 'English'
                    ? `Thank you for contacting *${activeBiz.name}*! Please let us know how we can assist you today. 😊`
                    : (quickLang === 'Tamil' || quickLang === 'Tanglish'
                      ? `வணக்கம்! *${activeBiz.name}* உங்களை வரவேற்கிறது. உங்களுக்கு என்ன விபரம் அல்லது ஆர்டர் தேவை என்று தயவுசெய்து தெரிவிக்கவும். 😊`
                      : ((quickLang === 'Singlish' && !willReplyWithVoice)
                        ? `Sthuthi *${activeBiz.name}* ekka sambanda unata! Oyata mona wistharada danaganna one? 😊`
                        : `ආයුබෝවන්! *${activeBiz.name}* වෙත සාදරයෙන් පිළිගන්නවා. ඔබට අවශ්‍ය විස්තර හෝ ඇණවුම අපට දන්වන්න. 😊`));
                }
                if (this.manager.orderCheckHandler) {
                  try { this.manager.orderCheckHandler(aiReply, tempSess, senderPhone); } catch (_) {}
                }
              } else {
                aiReply = `ස්තූතියි! ${activeBiz.name} වෙතින් සාදරයෙන් පිළිගන්නවා. ඔබට අවශ්‍ය ඕනෑම විස්තරයක් හෝ ඇණවුමක් ලබා දෙන්න.`;
              }
            }

            // Check if any store product photo(s) should be sent (via tag, keyword/category tokens, or photo/product inquiry)
            const photoMatch = this.manager.matchProductsForMessage({
              businessId: activeBiz.id,
              customerText: text,
              aiReply,
              isImage,
              rawCaption: customerOriginalCaption
            });
            aiReply = photoMatch.cleanedReply;
            const matchedProductsToSend = photoMatch.matchedProducts;

            // Deliver genuine multi-image & video product gallery directly to remoteJid (supports both @lid and @s.whatsapp.net)
            for (const matchedProductToSend of matchedProductsToSend) {
              const allImages = (Array.isArray(matchedProductToSend.images) && matchedProductToSend.images.length > 0)
                ? matchedProductToSend.images.filter(Boolean)
                : [matchedProductToSend.imageUrl].filter(Boolean);
              const allVideos = (Array.isArray(matchedProductToSend.videos) && matchedProductToSend.videos.length > 0)
                ? matchedProductToSend.videos.filter(Boolean)
                : [matchedProductToSend.videoUrl].filter(Boolean);

              if (allImages.length === 0 && allVideos.length === 0) continue;

              let sentImgCount = 0;
              for (let i = 0; i < allImages.length; i++) {
                const imgUrl = allImages[i];
                const photoCaption = buildProductPhotoCaption(matchedProductToSend, i, allImages.length, activeBiz, bizSettings, quickLang);
                const sendRes = await this.sendImageMessage(remoteJid, imgUrl, photoCaption);
                if (sendRes && sendRes.ok) sentImgCount++;
                if (i < allImages.length - 1) await delay(700);
              }

              if (sentImgCount > 0) {
                db.addChatMessage(senderPhone, 'ai', `📷 [Product Photos (${sentImgCount}): ${matchedProductToSend.name}]`, senderName, senderPhone, activeBiz.id, {
                  accountId: this.id,
                  accountPhone: this.phoneNumber || '',
                  accountLabel: this.label || '',
                  remoteJid: remoteJid,
                  productId: matchedProductToSend.id
                });
                await delay(500);
              }

              let sentVidCount = 0;
              for (let i = 0; i < allVideos.length; i++) {
                const vidUrl = allVideos[i];
                const vidCaption = allImages.length === 0 && i === 0
                  ? buildProductPhotoCaption(matchedProductToSend, 0, allVideos.length, activeBiz, bizSettings, quickLang)
                  : `🎬 *${matchedProductToSend.name}*${allVideos.length > 1 ? ` (${i + 1}/${allVideos.length})` : ''}`;
                const sendVidRes = await this.sendVideoMessage(remoteJid, vidUrl, vidCaption);
                if (sendVidRes && sendVidRes.ok) sentVidCount++;
                if (i < allVideos.length - 1) await delay(900);
              }

              if (sentVidCount > 0) {
                db.addChatMessage(senderPhone, 'ai', `🎬 [Product Videos (${sentVidCount}): ${matchedProductToSend.name}]`, senderName, senderPhone, activeBiz.id, {
                  accountId: this.id,
                  accountPhone: this.phoneNumber || '',
                  accountLabel: this.label || '',
                  remoteJid: remoteJid,
                  productId: matchedProductToSend.id
                });
                await delay(500);
              }
            }

            if (aiReply) {
              const effectiveLang = this._resolveEffectiveReplyLang({
                text,
                aiReply,
                isVoiceNote,
                isVoiceTranscribed,
                chatMessages: chat?.messages || [],
                languageReplyMode: settings.languageReplyMode || 'smart_match'
              });

              // 🤖 #6 Visual No-Code AI Agent Workflows Trigger Evaluation
              try {
                const freshChatForWf = db.getChat(senderPhone, activeBiz.id) || chat;
                const radarForWf = computeChatIntentRadar(freshChatForWf, null);
                const wfActions = evaluateWorkflowsForEvent(db, {
                  businessId: activeBiz.id,
                  trigger: radarForWf.buyProbability >= 80 ? 'high_intent' : 'message_received',
                  text: cleanText,
                  detectedLang: effectiveLang,
                  intentScore: radarForWf.buyProbability,
                  isVip: false,
                  customerPhone: senderPhone
                });
                // Also run message_received workflows even when high_intent fired
                const baseMsgActions = radarForWf.buyProbability >= 80
                  ? evaluateWorkflowsForEvent(db, {
                      businessId: activeBiz.id,
                      trigger: 'message_received',
                      text: cleanText,
                      detectedLang: effectiveLang,
                      intentScore: radarForWf.buyProbability,
                      isVip: false,
                      customerPhone: senderPhone
                    })
                  : [];
                for (const act of [...wfActions, ...baseMsgActions]) {
                  if (act.action === 'mute_for_human') {
                    const wfMuteMins = Math.max(1, parseInt(bizSettings?.humanTakeoverDurationMinutes, 10) || 30);
                    db.setChatAiMute(senderPhone, true, wfMuteMins, activeBiz.id);
                  } else if (act.action === 'tag_crm_hot') {
                    db.setChatEscalation(senderPhone, true, `Workflow: ${act.workflowName}`, activeBiz.id);
                  } else if (act.action === 'alert_owner' && bizSettings?.ownerAlertPhone) {
                    const alertTxt = `🤖 *Workflow Triggered (${act.workflowName})*\nCustomer: *${senderName}* (+${senderPhone})\nIntent: ${radarForWf.buyProbability}%\nMsg: ${cleanText.slice(0, 120)}`;
                    this.manager.sendTextMessage(bizSettings.ownerAlertPhone, alertTxt, this.id, { businessId: activeBiz.id }).catch(() => {});
                  } else if (act.action === 'send_whatsapp_reply' && act.actionValue && !aiReply.includes(act.actionValue)) {
                    aiReply += `\n\n${act.actionValue}`;
                  }
                }
              } catch (_) {}

              const cleanSpokenReply = aiReply;

              // 🔘 Interactive Quick Action Buttons & Menus (Feature 8)
              const priorAiMsgs = (chat?.messages || []).filter(m => m.sender === 'ai');
              const isFirstConversationTurn = priorAiMsgs.length === 0;
              const isMenuReq = /^(menu|help|options|actions|list|1|2|3)$/i.test(text.trim());
              if ((isFirstConversationTurn || isMenuReq) && settings.isInteractiveButtonsEnabled !== false && !isQuickActionHandled) {
                const quickMenu = buildQuickActionsMenu(effectiveLang, isDeliveryEnabled(settings));
                if (!aiReply.includes('1️⃣') && !aiReply.includes('Quick Actions') && !aiReply.includes('ක්‍රියාකාරකම්')) {
                  aiReply += quickMenu;
                }
              }

              // 🧪 Auto-Reply A/B Testing Integration
              try {
                if (typeof db.getAbTests === 'function' && typeof db.selectAbVariant === 'function') {
                  const runningTests = db.getAbTests(activeBiz.id).filter(t => t.status === 'running');
                  const lowerMsg = (cleanText || '').toLowerCase();
                  for (const ab of runningTests) {
                    const trig = (ab.trigger || 'general').toLowerCase().trim();
                    const matchesTrigger = trig === 'general' || trig === '*' || lowerMsg.includes(trig);
                    if (!matchesTrigger) continue;

                    const variantKey = db.selectAbVariant(ab.id, senderPhone);
                    if (!variantKey) continue;
                    const variantObj = variantKey === 'A' ? ab.variantA : ab.variantB;
                    if (variantObj && variantObj.text && variantObj.text.trim()) {
                      if (trig !== 'general' && trig !== '*') {
                        aiReply = variantObj.text.trim();
                      } else {
                        aiReply += `\n\n${variantObj.text.trim()}`;
                      }
                    }
                    // Track reply if customer previously had an impression
                    const prevImpressions = (db.data.abTestResults || []).filter(r => r.testId === ab.id && r.userId === senderPhone);
                    if (prevImpressions.some(r => r.event === 'impression') && !prevImpressions.some(r => r.event === 'reply')) {
                      db.recordAbTestResult(ab.id, senderPhone, variantKey, 'reply');
                    }
                    db.recordAbTestResult(ab.id, senderPhone, variantKey, 'impression');
                    break;
                  }
                }
              } catch (abErr) {
                console.warn('[ab-test] WhatsApp integration error:', abErr.message);
              }

              const planId = (activeBiz && activeBiz.subscriptionPlan) || 'enterprise';
              const activePlanObj = (db.SUBSCRIPTION_PLANS && db.SUBSCRIPTION_PLANS[planId]) || db.SUBSCRIPTION_PLANS?.enterprise;
              const isVoiceAllowedByPlan = !activePlanObj || (activePlanObj.limits && activePlanObj.limits.voiceNotes !== false);

              const voiceMode = settings.voiceReplyMode || 'auto';
              const shouldReplyVoice = isVoiceAllowedByPlan && (
                                       (voiceMode === 'always') ||
                                       (voiceMode === 'both') ||
                                       (voiceMode === 'auto' && isVoiceNote));

              let voiceAudioBase64 = null;
              let voiceMimeType = 'audio/wav';
              if (shouldReplyVoice && this.manager.voiceSynthesizeHandler) {
                try {
                  if (this.sock && this.connected) {
                    Promise.resolve(this.sock.sendPresenceUpdate('recording', remoteJid)).catch(() => {});
                    composingSent = true;
                  }
                  const preferredVoice = settings.voiceProfile || activeBiz.voice || 'Leda';
                  const customKeys = resolveStoreGeminiKeys(settings, activeBiz);
                  const voiceRes = await this.manager.voiceSynthesizeHandler(cleanSpokenReply || aiReply, preferredVoice, customKeys.length > 0 ? customKeys : null, settings, effectiveLang);
                  if (voiceRes && voiceRes.audioBase64) {
                    voiceAudioBase64 = voiceRes.audioBase64;
                    voiceMimeType = voiceRes.mimeType || 'audio/wav';
                  }
                } catch (ttsErr) {
                  console.warn(`[whatsapp-acc:${this.id}] Voice synthesis error:`, ttsErr.message);
                }
              }

              if (voiceAudioBase64) {
                let voiceSendRes = { ok: false, error: 'Voice send failed' };
                try {
                  await this._waitForConnectionReady(5500);
                  try {
                    if (this.sock) {
                      Promise.resolve(this.sock.sendPresenceUpdate('paused', remoteJid)).catch(() => {});
                      composingSent = false;
                    }
                  } catch (_) {}

                  const rawVoiceBuf = Buffer.from(voiceAudioBase64, 'base64');
                  const preparedVoice = await transcodeToWhatsAppOggOpus(rawVoiceBuf, voiceMimeType);
                  if (!preparedVoice.ptt && /(l16|pcm|webm)/i.test(preparedVoice.mimeType || '')) {
                    throw new Error(`Audio transcode produced unplayable format (${preparedVoice.mimeType})`);
                  }
                  voiceSendRes = await this.sendWithJidFallback(remoteJid, async () => ({
                    audio: preparedVoice.buffer,
                    mimetype: preparedVoice.mimeType,
                    ptt: preparedVoice.ptt
                  }), remoteJidAlt, { customerPhone: senderPhone });
                  console.log(`[whatsapp-acc:${this.id}] 🎙️ Sent Gemini Voice Note (${preparedVoice.mimeType}, ptt=${preparedVoice.ptt}, transcoded=${preparedVoice.transcoded}, bytes=${preparedVoice.buffer.length}, ok=${Boolean(voiceSendRes?.ok)}) to ${senderPhone}!`);

                  let textFallbackRes = null;
                  if (!voiceSendRes || !voiceSendRes.ok || voiceMode === 'both' || !isVoiceNote) {
                    textFallbackRes = await this.sendInteractiveMessage(remoteJid, aiReply, effectiveLang, settings, remoteJidAlt, { customerPhone: senderPhone });
                  }

                  const savedAiVoice = await mediaStore.saveMedia(preparedVoice.buffer, preparedVoice.mimeType, {
                    source: 'wa_voice_out',
                    businessId: activeBiz.id,
                    phone: senderPhone
                  }).catch(() => null);
                  const hasSavedVoice = Boolean(savedAiVoice && savedAiVoice.ok && savedAiVoice.url);
                  const outVoiceB64 = preparedVoice.buffer.toString('base64');
                  const inlineAiVoiceB64 = (!hasSavedVoice || preparedVoice.buffer.length <= 250000) ? outVoiceB64 : null;
                  const anyDelivered = Boolean((voiceSendRes && voiceSendRes.ok) || (textFallbackRes && textFallbackRes.ok));

                  db.addChatMessage(senderPhone, 'ai', `🎙️ ${aiReply}`, senderName, senderPhone, activeBiz.id, {
                    accountId: this.id, accountPhone: this.phoneNumber || '', accountLabel: this.label || '', remoteJid: remoteJid, ...(remoteJidAlt ? { remoteJidAlt } : {}), channel: 'whatsapp',
                    ...(hasSavedVoice ? { mediaUrl: savedAiVoice.url } : {}),
                    ...(inlineAiVoiceB64 ? { audioBase64: inlineAiVoiceB64 } : {}),
                    mimeType: preparedVoice.mimeType,
                    whatsappDelivered: anyDelivered,
                    ...(!anyDelivered ? { whatsappError: textFallbackRes?.error || voiceSendRes?.error || 'Delivery failed' } : {})
                  });
                } catch (voiceSendErr) {
                  console.warn(`[whatsapp-acc:${this.id}] Voice reply failed (${voiceSendErr.message}) — falling back to text delivery.`);
                  const fallbackTxtRes = await this.sendInteractiveMessage(remoteJid, aiReply, effectiveLang, settings, remoteJidAlt, { customerPhone: senderPhone });
                  db.addChatMessage(senderPhone, 'ai', aiReply, senderName, senderPhone, activeBiz.id, {
                    accountId: this.id, accountPhone: this.phoneNumber || '', accountLabel: this.label || '', remoteJid: remoteJid, ...(remoteJidAlt ? { remoteJidAlt } : {}), channel: 'whatsapp',
                    whatsappDelivered: Boolean(fallbackTxtRes && fallbackTxtRes.ok),
                    ...(!(fallbackTxtRes && fallbackTxtRes.ok) ? { whatsappError: fallbackTxtRes?.error || voiceSendErr.message } : {})
                  });
                }
              } else {
                try {
                  if (composingSent && this.sock) {
                    Promise.resolve(this.sock.sendPresenceUpdate('paused', remoteJid)).catch(() => {});
                    composingSent = false;
                  }
                } catch (_) {}

                let sendRes = await this.sendInteractiveMessage(remoteJid, aiReply, effectiveLang, settings, remoteJidAlt, { customerPhone: senderPhone });
                if (!sendRes || !sendRes.ok) {
                  // Retry briefly after allowing any active socket reconnect to settle, or fail over within store
                  await delay(1200);
                  await this._waitForConnectionReady(5000);
                  sendRes = await this.sendInteractiveMessage(remoteJid, aiReply, effectiveLang, settings, remoteJidAlt, { customerPhone: senderPhone });
                  if ((!sendRes || !sendRes.ok) && this.manager && typeof this.manager.sendTextMessage === 'function') {
                    sendRes = await this.manager.sendTextMessage(remoteJid, aiReply, this.id, {
                      businessId: activeBiz.id,
                      remoteJidAlt,
                      customerPhone: senderPhone
                    });
                  }
                }

                if (sendRes && sendRes.ok) {
                  console.log(`[whatsapp-acc:${this.id}] 🤖 Replied [${effectiveLang}] to ${senderPhone}: "${aiReply.slice(0, 50)}..."`);
                } else {
                  console.error(`[whatsapp-acc:${this.id}] ❌ Failed to deliver reply to ${senderPhone} (${remoteJid}):`, sendRes?.error);
                }

                db.addChatMessage(senderPhone, 'ai', aiReply, senderName, senderPhone, activeBiz.id, {
                  accountId: this.id,
                  accountPhone: this.phoneNumber || '',
                  accountLabel: this.label || '',
                  remoteJid: remoteJid,
                  ...(remoteJidAlt ? { remoteJidAlt } : {}),
                  channel: 'whatsapp',
                  whatsappDelivered: Boolean(sendRes && sendRes.ok),
                  ...(!(sendRes && sendRes.ok) ? { whatsappError: sendRes?.error || 'WhatsApp delivery failed' } : {})
                });
              }
            }
            } finally {
              if (composingSent && this.sock) {
                try { Promise.resolve(this.sock.sendPresenceUpdate('paused', remoteJid)).catch(() => {}); } catch (_) {}
              }
            }
            }; // end executeAiTurn

            if (this.manager && typeof this.manager.runWithCapacity === 'function') {
              await this.manager.runWithCapacity(senderPhone, executeAiTurn);
            } else {
              await executeAiTurn();
            }
    } catch (msgErr) {
      console.error(`[whatsapp-acc:${this.id}] Message handling error:`, msgErr && msgErr.stack ? msgErr.stack : msgErr);
    } finally {
      if (msg && msg.key && msg.key.id && this.manager && typeof this.manager.clearMessageInFlight === 'function') {
        this.manager.clearMessageInFlight(msg.key.id);
      }
    }
  }

  // Request 8-Digit Pairing Code for this specific account
  async requestPhonePairingCode(phoneNumber) {
    if (!this.sock) throw new Error(`WhatsApp engine for account ${this.id} is not initialized.`);
    const cleanNumber = (phoneNumber || '').replace(/\D/g, '');
    if (!cleanNumber || cleanNumber.length < 9) {
      throw new Error('Valid phone number with country code is required (e.g. 94771234567)');
    }

    try {
      console.log(`[whatsapp-acc:${this.id}] Requesting pairing code for: ${cleanNumber}`);
      const code = await this.sock.requestPairingCode(cleanNumber);
      this.pairingCode = code;
      this.phoneNumber = cleanNumber;
      this.statusText = `Pairing Code: ${code} — Enter in WhatsApp > Linked Devices`;
      this.syncDb();
      return code;
    } catch (e) {
      console.error(`[whatsapp-acc:${this.id}] Failed to request pairing code:`, e.message);
      throw e;
    }
  }

  async _waitForConnectionReady(timeoutMs = 5500) {
    if (this.sock && this.connected) return true;
    // Do not sleep in offline unit tests or destroyed sessions where no reconnect is active
    if (this.isDestroyed || (!this.isStarting && !this.reconnectAttempts && !this.sock)) {
      return Boolean(this.sock && this.connected);
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && !this.isDestroyed) {
      if (this.sock && this.connected) return true;
      await delay(350);
    }
    return Boolean(this.sock && this.connected);
  }

  async sendInteractiveMessage(remoteJid, text, detectedLang = 'Sinhala', settings = null, remoteJidAlt = '', extraMeta = {}) {
    const isReady = await this._waitForConnectionReady(5500);
    if (!this.sock || !isReady) return { ok: false, error: 'Not connected' };
    const jid = remoteJid.includes('@') ? remoteJid : `${remoteJid.replace(/\D/g, '')}@s.whatsapp.net`;

    const resolved = this.manager && typeof this.manager.resolveAgentQuickButtons === 'function'
      ? this.manager.resolveAgentQuickButtons(settings, detectedLang)
      : [];
    let finalMsg = String(text || '');
    if (resolved.length > 0 && !finalMsg.includes('1️⃣') && !finalMsg.includes('Quick Actions') && !finalMsg.includes('ක්‍රියාකාරකම්') && !finalMsg.includes('விரைவு தேர்வுகள்') && !finalMsg.includes('Quick Options')) {
      const nums = ['1️⃣', '2️⃣', '3️⃣'];
      const lines = resolved.map((b, idx) => `${nums[idx] || (idx + 1) + '.'} *${b.label}*`);
      const optHeader = detectedLang === 'English'
        ? '⚡ *Quick Options (Reply 1-3):*'
        : (detectedLang === 'Singlish'
          ? '⚡ *Quick Options (1-3 reply karanna):*'
          : ((detectedLang === 'Tamil' || detectedLang === 'Tanglish')
            ? '⚡ *விரைவு தேர்வுகள் (1-3 அனுப்பவும்):*'
            : '⚡ *ක්ෂණික තේරීම් (අංක 1-3 එවන්න):*'));
      finalMsg += `\n\n━━━━━━━━━━━━━━━\n${optHeader}\n${lines.join('\n')}`;
    }

    return await this.sendWithJidFallback(jid, async () => ({ text: finalMsg }), remoteJidAlt, extraMeta);
  }

    async sendMessage(toPhone, text) {
    return await this.sendTextMessage(toPhone, text);
  }

  resolveJid(toPhoneOrJid) {
    const target = String(toPhoneOrJid || '').trim();
    if (!target) return '';
    if (target.includes('@')) return target;
    const digitsOnly = target.replace(/\D/g, '');
    const scopedChat = db.getChat(target, this.businessId) || db.getChat(digitsOnly, this.businessId);
    const legacyChat = !scopedChat ? (db.getChat(target) || db.getChat(digitsOnly)) : null;
    const chat = scopedChat || (legacyChat && !legacyChat.businessId ? legacyChat : null);
    if (chat && chat.remoteJid) return chat.remoteJid;
    if (digitsOnly.length > 13) return `${digitsOnly}@lid`;
    let clean = digitsOnly;
    if (clean.startsWith('0') && clean.length === 10) {
      clean = '94' + clean.slice(1);
    } else if (clean.length === 9 && !clean.startsWith('94')) {
      clean = '94' + clean;
    }
    return `${clean}@s.whatsapp.net`;
  }

  async sendWithJidFallback(toPhoneOrJid, payloadBuilder, explicitAltJid = '', extraMeta = {}) {
    const primaryJid = this.resolveJid(toPhoneOrJid);
    if (!primaryJid) return { ok: false, error: 'Invalid recipient phone/JID' };

    const rawStr = String(toPhoneOrJid || '').trim();
    let cleanDigits = rawStr.split('@')[0].replace(/\D/g, '');
    if (!rawStr.includes('@')) {
      if (cleanDigits.startsWith('00')) cleanDigits = cleanDigits.slice(2);
      if (cleanDigits.startsWith('0') && cleanDigits.length === 10) {
        cleanDigits = '94' + cleanDigits.slice(1);
      } else if (cleanDigits.length === 9 && cleanDigits.startsWith('7')) {
        cleanDigits = '94' + cleanDigits;
      }
    }
    const directPhoneJid = (!rawStr.includes('@') && cleanDigits.length >= 9 && cleanDigits.length <= 13)
      ? `${cleanDigits}@s.whatsapp.net`
      : '';
    const selfDigits = String(this.phoneNumber || '').replace(/\D/g, '');
    const scopedSavedChat = db.getChat(cleanDigits, this.businessId);
    const legacySavedChat = !scopedSavedChat ? db.getChat(cleanDigits) : null;
    const savedChat = scopedSavedChat ||
      (legacySavedChat && !legacySavedChat.businessId ? legacySavedChat : null) ||
      (db.data.chats || []).find(c => c.remoteJid === primaryJid && (!this.businessId || !c.businessId || c.businessId === this.businessId));

    const candidates = [];
    const pushCand = (val) => {
      if (val && typeof val === 'string' && !candidates.includes(val)) candidates.push(val);
    };

    if (cleanDigits && selfDigits && cleanDigits === selfDigits && directPhoneJid) {
      pushCand(directPhoneJid);
    }
    pushCand(primaryJid);
    pushCand(directPhoneJid);
    pushCand(explicitAltJid);
    pushCand(savedChat?.remoteJidAlt);
    if (primaryJid.endsWith('@lid') && this.sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const mappedPn = await this.sock.signalRepository.lidMapping.getPNForLID(primaryJid);
        if (mappedPn) pushCand(mappedPn);
      } catch (_) {}
    }
    const savedCustPhone = savedChat?.customerPhone || extraMeta?.customerPhone || '';
    if (savedCustPhone) {
      let altCustDigits = String(savedCustPhone).replace(/\D/g, '');
      if (altCustDigits.startsWith('00')) altCustDigits = altCustDigits.slice(2);
      if (altCustDigits.startsWith('0') && altCustDigits.length === 10) altCustDigits = '94' + altCustDigits.slice(1);
      else if (altCustDigits.length === 9 && altCustDigits.startsWith('7')) altCustDigits = '94' + altCustDigits;
      if (altCustDigits.length >= 9 && altCustDigits.length <= 13) {
        pushCand(`${altCustDigits}@s.whatsapp.net`);
      }
    }

    let lastErr = null;
    for (const candidateJid of candidates) {
      try {
        const payload = await payloadBuilder(candidateJid);
        const sentMsg = await this._sendMessagePaced(candidateJid, payload);
        if (sentMsg && sentMsg.key && sentMsg.message) {
          this._rememberMessage(sentMsg.key, sentMsg.message);
        }
        return { ok: true, jid: candidateJid };
      } catch (e) {
        lastErr = e;
      }
    }

    if (cleanDigits.length >= 9 && cleanDigits.length <= 13 && this.sock && typeof this.sock.onWhatsApp === 'function') {
      try {
        const lookup = await withTimeout(this.sock.onWhatsApp(cleanDigits), 12000, 'wa-onWhatsApp');
        const resolved = Array.isArray(lookup) && lookup[0] && lookup[0].exists !== false ? lookup[0].jid : '';
        if (resolved && !candidates.includes(resolved)) {
          const payload = await payloadBuilder(resolved);
          const sentMsg = await this._sendMessagePaced(resolved, payload);
          if (sentMsg && sentMsg.key && sentMsg.message) {
            this._rememberMessage(sentMsg.key, sentMsg.message);
          }
          return { ok: true, jid: resolved };
        }
      } catch (e) {
        lastErr = e;
      }
    }

    return { ok: false, error: (lastErr && lastErr.message) ? lastErr.message : 'WhatsApp send failed', jid: primaryJid };
  }

  // Serialized per-account outbound queue + per-send timeout + automatic Signal session re-assertion retry
  async _sendMessagePaced(targetJid, payload, opts = {}) {
    const minGapMs = Math.max(40, Number(process.env.MIN_WA_SEND_GAP_MS) || 80);
    const sendTimeoutMs = Math.max(1000, Number(opts.timeoutMs || process.env.WA_SEND_TIMEOUT_MS) || 25000);
    const assertTimeoutMs = Math.max(1000, Number(opts.assertTimeoutMs || process.env.WA_ASSERT_SESSION_TIMEOUT_MS) || 15000);
    const queuedSock = this.sock;
    const queuedEpoch = this._outboundQueueEpoch || 0;
    const runSend = async () => {
      if (!this.sock) throw new Error('WhatsApp socket unavailable');
      if (this.sock !== queuedSock || (this._outboundQueueEpoch || 0) !== queuedEpoch) {
        throw new Error('WhatsApp socket changed while outbound message was queued');
      }
      const since = Date.now() - (this._lastOutboundSentAt || 0);
      if (since < minGapMs) {
        await delay(minGapMs - since);
      }
      try {
        const res = await withTimeout(this.sock.sendMessage(targetJid, payload), sendTimeoutMs, 'wa-sendMessage');
        this._lastOutboundSentAt = Date.now();
        return res;
      } catch (err) {
        const msg = String(err?.message || '');
        if (/session|mac|prekey|timed out|timeout|not open/i.test(msg) && this.sock && typeof this.sock.assertSessions === 'function') {
          try {
            await withTimeout(this.sock.assertSessions([targetJid], true), assertTimeoutMs, 'wa-assertSessions');
            const retryRes = await withTimeout(this.sock.sendMessage(targetJid, payload), sendTimeoutMs, 'wa-sendMessage-retry');
            this._lastOutboundSentAt = Date.now();
            return retryRes;
          } catch (retryErr) {
            this._lastOutboundSentAt = Date.now();
            throw retryErr;
          }
        }
        throw err;
      }
    };

    const nextTask = (this._outboundQueue || Promise.resolve()).then(runSend, runSend);
    this._outboundQueue = nextTask.catch(() => {});
    return nextTask;
  }

  async sendTextMessage(toPhone, text, opts = {}) {
    const isReady = await this._waitForConnectionReady(4500);
    if (!this.sock || !isReady) {
      return { ok: false, error: `Account ${this.id} not connected` };
    }
    const res = await this.sendWithJidFallback(toPhone, async () => ({ text }), opts.remoteJidAlt || '', opts);
    if (res.ok) {
      console.log(`[whatsapp-acc:${this.id}] Successfully sent text to ${res.jid}: "${text.slice(0, 40)}"`);
    } else {
      console.error(`[whatsapp-acc:${this.id}] Send failed to ${res.jid}:`, res.error);
    }
    return res;
  }

  async sendVoiceMessage(toPhone, audioBuffer, ptt = true, mimeType = 'audio/ogg; codecs=opus', fallbackJid = null, opts = {}) {
    const isReady = await this._waitForConnectionReady(4500);
    if (!this.sock || !isReady) {
      return { ok: false, error: `Account ${this.id} not connected` };
    }
    const jid = this.resolveJid(toPhone);
    try {
      try {
        Promise.resolve(this.sock.sendPresenceUpdate('recording', jid)).catch(() => {});
      } catch (_) {}

      const rawBuf = Buffer.isBuffer(audioBuffer) ? audioBuffer : Buffer.from(audioBuffer, 'base64');
      const prepared = await transcodeToWhatsAppOggOpus(rawBuf, mimeType);
      try {
        Promise.resolve(this.sock.sendPresenceUpdate('paused', jid)).catch(() => {});
      } catch (_) {}
      if (!prepared.ptt && /(l16|pcm|webm)/i.test(prepared.mimeType || '')) {
        return { ok: false, error: `Failed to transcode audio (${prepared.mimeType}) to WhatsApp OGG/Opus format` };
      }
      const res = await this.sendWithJidFallback(toPhone, async () => ({
        audio: prepared.buffer,
        mimetype: prepared.mimeType,
        ptt: ptt ? prepared.ptt : false
      }), fallbackJid, { customerPhone: (opts && opts.customerPhone) || '' });
      if (res.ok) {
        console.log(`[whatsapp-acc:${this.id}] 🎙️ Sent voice message to ${res.jid} (${prepared.mimeType}, ptt=${ptt ? prepared.ptt : false}, transcoded=${prepared.transcoded}, bytes=${prepared.buffer.length})`);
      } else {
        console.error(`[whatsapp-acc:${this.id}] Send voice failed to ${res.jid}:`, res.error);
      }
      return { ...res, transcoded: prepared.transcoded, mimeType: prepared.mimeType, preparedBuffer: prepared.buffer };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async sendImageMessage(toPhone, imageInput, caption = '') {
    if (!this.sock || !this.connected) {
      return { ok: false, error: `Account ${this.id} not connected` };
    }
    try {
      let imageBuffer;
      if (Buffer.isBuffer(imageInput)) {
        imageBuffer = imageInput;
      } else if (typeof imageInput === 'string') {
        if (imageInput.startsWith('data:')) {
          const parts = imageInput.split(',');
          imageBuffer = Buffer.from(parts[1], 'base64');
        } else if (imageInput.startsWith('http')) {
          imageBuffer = { url: imageInput };
        } else {
          imageBuffer = Buffer.from(imageInput, 'base64');
        }
      }
      if (!imageBuffer) return { ok: false, error: 'Empty image payload' };

      const targetJid = this.resolveJid(toPhone);
      try {
        Promise.resolve(this.sock.sendPresenceUpdate('composing', targetJid)).catch(() => {});
      } catch (_) {}

      const res = await this.sendWithJidFallback(toPhone, async () => ({
        image: imageBuffer,
        caption: caption || ''
      }));
      if (res.ok) {
        console.log(`[whatsapp-acc:${this.id}] 📷 Sent product image to ${res.jid} with caption: "${(caption || '').slice(0, 40)}"`);
      } else {
        console.error(`[whatsapp-acc:${this.id}] Send image failed to ${res.jid}:`, res.error);
      }
      return res;
    } catch (e) {
      console.error(`[whatsapp-acc:${this.id}] Send image failed to ${toPhone}:`, e.message);
      return { ok: false, error: e.message };
    }
  }

  async sendVideoMessage(toPhone, videoInput, caption = '', mimeType = 'video/mp4') {
    if (!this.sock || !this.connected) {
      return { ok: false, error: `Account ${this.id} not connected` };
    }
    try {
      let videoPayload = null;
      let resolvedMime = mimeType || 'video/mp4';
      if (Buffer.isBuffer(videoInput)) {
        videoPayload = videoInput;
      } else if (typeof videoInput === 'string') {
        const clean = videoInput.trim();
        const mediaMatch = clean.match(/^\/api\/media\/([a-zA-Z0-9_-]{8,64})/);
        if (mediaMatch && typeof mediaStore.getMedia === 'function') {
          const item = await mediaStore.getMedia(mediaMatch[1]);
          if (item && item.buffer) {
            videoPayload = item.buffer;
            if (item.mimeType) resolvedMime = item.mimeType;
          }
        } else if (clean.startsWith('data:')) {
          const m = /^data:([^;]+);base64,(.+)$/s.exec(clean);
          if (m) {
            resolvedMime = m[1].trim() || resolvedMime;
            videoPayload = Buffer.from(m[2], 'base64');
          }
        } else if (/^https?:\/\//i.test(clean)) {
          videoPayload = { url: clean };
        } else {
          videoPayload = Buffer.from(clean, 'base64');
        }
      }
      if (!videoPayload) return { ok: false, error: 'Empty video payload' };

      const targetJid = this.resolveJid(toPhone);
      try {
        Promise.resolve(this.sock.sendPresenceUpdate('composing', targetJid)).catch(() => {});
      } catch (_) {}

      const res = await this.sendWithJidFallback(toPhone, async () => ({
        video: videoPayload,
        mimetype: resolvedMime,
        caption: caption || ''
      }));
      if (res.ok) {
        console.log(`[whatsapp-acc:${this.id}] 🎬 Sent product video to ${res.jid}`);
      } else {
        console.error(`[whatsapp-acc:${this.id}] Send video failed to ${res.jid}:`, res.error);
      }
      return res;
    } catch (e) {
      console.error(`[whatsapp-acc:${this.id}] Send video failed to ${toPhone}:`, e.message);
      return { ok: false, error: e.message };
    }
  }

  async sendDocumentMessage(toPhone, docInput, fileName = 'Invoice.pdf', caption = '') {
    if (!this.sock || !this.connected) {
      return { ok: false, error: `Account ${this.id} not connected` };
    }
    const docBuffer = Buffer.isBuffer(docInput) ? docInput : Buffer.from(docInput, 'base64');
    const res = await this.sendWithJidFallback(toPhone, async () => ({
      document: docBuffer,
      mimetype: 'application/pdf',
      fileName: fileName || 'Document.pdf',
      caption: caption || ''
    }));
    if (res.ok) console.log(`[whatsapp-acc:${this.id}] 📄 Sent document ${fileName} to ${res.jid}`);
    else console.error(`[whatsapp-acc:${this.id}] Send document failed to ${res.jid}:`, res.error);
    return res;
  }

  async logout() {
    this._manualLogout = true;
    try {
      if (this.sock) await this.sock.logout();
    } catch (e) {}
    this.cleanupSocket();
    this.clearAuth();
    this.connected = false;
    this.qrDataUrl = null;
    this.rawQr = null;
    this.pairingCode = null;
    this.phoneNumber = null;
    this.statusText = 'Logged out. Ready to connect.';
    this.syncDb();
    if (!this.isDestroyed) {
      this._scheduleReconnect(2000, 'post-logout');
    }
    return { ok: true };
  }

  scheduleCloudAuthBackup() {
    const now = Date.now();
    if (!this._cloudBackupFirstQueuedAt) this._cloudBackupFirstQueuedAt = now;
    const elapsed = now - this._cloudBackupFirstQueuedAt;
    if (this._cloudBackupTimer && elapsed >= 60000) {
      return; // Flush on imminent maxWait instead of starving under continuous 1,000+ msg/hr traffic
    }
    if (this._cloudBackupTimer) clearTimeout(this._cloudBackupTimer);
    const waitMs = elapsed >= 60000 ? 0 : Math.min(15000, Math.max(4000, 60000 - elapsed));
    this._cloudBackupTimer = setTimeout(async () => {
      this._cloudBackupTimer = null;
      this._cloudBackupFirstQueuedAt = 0;
      try {
        await db.backupBaileysAuthToMongo(this.id, this.authDir);
      } catch (bErr) {
        console.warn(`[whatsapp-acc:${this.id}] Cloud auth backup warning:`, bErr.message);
      }
    }, waitMs);
    if (this._cloudBackupTimer.unref) this._cloudBackupTimer.unref();
  }

  clearAuth() {
    try {
      if (fs.existsSync(this.authDir)) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
        fs.mkdirSync(this.authDir, { recursive: true });
      }
    } catch (e) {}
    try {
      db.clearBaileysAuthInMongo(this.id);
    } catch (e) {}
  }

  async restart() {
    console.log(`[whatsapp-acc:${this.id}] Restarting session and requesting new QR code...`);
    this._manualLogout = false;
    this.cleanupSocket();
    this.isStarting = false;
    this.reconnectAttempts = 0;
    this.replacedRetries = 0;
    if (!this.connected) {
      // Clear stale/corrupted Baileys auth state so WhatsApp always emits a fresh QR
      this.clearAuth();
    }
    this.qrDataUrl = null;
    this.rawQr = null;
    this.pairingCode = null;
    this.statusText = 'Generating fresh QR code...';
    this.syncDb();
    await delay(800);
    await this.start();

    // Await up to 8 seconds for fresh QR code
    for (let i = 0; i < 16; i++) {
      if (this.qrDataUrl || this.connected) break;
      await delay(500);
    }
    return {
      ok: true,
      id: this.id,
      connected: this.connected,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      statusText: this.statusText
    };
  }

  syncDb() {
    db.saveWhatsAppAccount({
      id: this.id,
      label: this.label,
      businessId: this.businessId,
      phoneNumber: this.phoneNumber,
      connected: this.connected,
      botActive: this.botActive,
      statusText: this.statusText,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      hasQr: !!this.qrDataUrl,
      lastSeen: new Date().toISOString()
    });

    // Also update legacy single-account status if default
    if (this.id === 'default') {
      db.updateWhatsAppStatus({
        connected: this.connected,
        phoneNumber: this.phoneNumber,
        qrData: this.qrDataUrl,
        pairingCode: this.pairingCode,
        statusText: this.statusText,
        lastSeen: new Date().toISOString()
      });
    }
  }


  getHealthMetrics() {
    let connected = 0;
    let ciphertextStubs = 0;
    let watchdogReconnects = 0;
    for (const s of this.sessions.values()) {
      if (!s) continue;
      if (s.connected) connected += 1;
      ciphertextStubs += Number(s.ciphertextStubCount || 0);
      watchdogReconnects += Number(s.watchdogReconnectCount || 0);
    }
    return {
      totalAccounts: this.sessions.size,
      connectedAccounts: connected,
      semaphoreActive: this._aiTurnSemaphore ? this._aiTurnSemaphore.active : 0,
      semaphoreQueued: this._aiTurnSemaphore ? this._aiTurnSemaphore.queue.length : 0,
      semaphoreTimeouts: Number(this.semaphoreTimeoutCount || 0),
      ciphertextStubs,
      watchdogReconnects,
      inFlightMessages: this._inFlightMessageIds ? this._inFlightMessageIds.size : 0
    };
  }

  getStatus() {
    const isReconnecting = Boolean(!this.connected && !this._manualLogout && (this.isStarting || this._reconnectTimer || this._hasSavedCreds()));
    return {
      id: this.id,
      label: this.label,
      businessId: this.businessId,
      connected: this.connected,
      isReconnecting,
      phoneNumber: this.phoneNumber,
      botActive: this.botActive,
      statusText: this.statusText,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      hasQr: !!this.qrDataUrl,
      lastSeen: new Date().toISOString()
    };
  }
}

// ─── Multi-Account WhatsApp Manager ──────────────────────────────────────────
class MultiAccountWhatsAppManager {
  constructor() {
    this.sessions = new Map();
    this.processedMessageIds = new Map(); // Sliding deduplication cache
    this._inFlightMessageIds = new Set(); // Concurrent duplicate suppression during async media downloads
    this._aiTurnSemaphore = new AsyncSemaphore(Number(process.env.MAX_CONCURRENT_AI_TURNS) || 6);
    this.semaphoreTimeoutCount = 0;
    this._customerLocks = new Map(); // customerPhone -> Promise tail
    this.aiReplyHandler = null;
    this.orderCheckHandler = null;
    this.audioTranscribeHandler = null;
    this.imageAnalyzeHandler = null;
    this.voiceSynthesizeHandler = null;

    // Auto-clean deduplication cache every 5 minutes
    const dedupCleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, ts] of this.processedMessageIds.entries()) {
        if (now - ts > 10 * 60 * 1000) this.processedMessageIds.delete(id);
      }
    }, 5 * 60 * 1000);
    if (dedupCleanupTimer.unref) dedupCleanupTimer.unref();
  }

  // Per-customer ordering + bounded global AI concurrency (supports 1,000+ msgs/hr cleanly without OOM or permanent hangs)
  async runWithCapacity(customerKey, fn, timeoutMs = Number(process.env.AI_TURN_TIMEOUT_MS) || 90000) {
    const key = String(customerKey || 'default');
    const prevTail = this._customerLocks.get(key) || Promise.resolve();
    const taskPromise = prevTail.catch(() => {}).then(() => this._aiTurnSemaphore.run(fn, timeoutMs));
    const trackedTail = taskPromise.catch(() => {});
    this._customerLocks.set(key, trackedTail);
    try {
      return await taskPromise;
    } catch (err) {
      if (err && /Semaphore task timed out/i.test(String(err.message || ''))) {
        this.semaphoreTimeoutCount = (this.semaphoreTimeoutCount || 0) + 1;
      }
      throw err;
    } finally {
      if (this._customerLocks.get(key) === trackedTail) {
        this._customerLocks.delete(key);
      }
    }
  }

  isMessageProcessed(msgId) {
    if (!msgId) return false;
    return this.processedMessageIds.has(msgId);
  }

  isMessageInFlight(msgId) {
    if (!msgId) return false;
    return this._inFlightMessageIds.has(msgId);
  }

  markMessageInFlight(msgId) {
    if (!msgId) return;
    if (this._inFlightMessageIds.size > 5000) {
      const first = this._inFlightMessageIds.values().next().value;
      if (first !== undefined) this._inFlightMessageIds.delete(first);
    }
    this._inFlightMessageIds.add(msgId);
  }

  clearMessageInFlight(msgId) {
    if (!msgId) return;
    this._inFlightMessageIds.delete(msgId);
  }

  markMessageProcessed(msgId) {
    if (!msgId) return;
    if (this.processedMessageIds.size > 10000) {
      const firstKey = this.processedMessageIds.keys().next().value;
      if (firstKey) this.processedMessageIds.delete(firstKey);
    }
    this.processedMessageIds.set(msgId, Date.now());
  }

  setHandlers({ aiReplyHandler, orderCheckHandler, audioTranscribeHandler, imageAnalyzeHandler, voiceSynthesizeHandler, documentAnalyzeHandler, videoAnalyzeHandler }) {
    this.aiReplyHandler = aiReplyHandler;
    this.orderCheckHandler = orderCheckHandler;
    this.audioTranscribeHandler = audioTranscribeHandler;
    this.imageAnalyzeHandler = imageAnalyzeHandler;
    this.voiceSynthesizeHandler = voiceSynthesizeHandler;
    this.documentAnalyzeHandler = documentAnalyzeHandler;
    this.videoAnalyzeHandler = videoAnalyzeHandler;
  }

  async start() {
    console.log('[whatsapp-manager] Starting Multi-Account WhatsApp Engine...');
    this.initWarmer();

    // Pre-warm live WA Web version once (capped at 4s) so all sessions boot in parallel immediately
    await resolveLiveWaVersion().catch(() => FALLBACK_WA_VERSION);

    const startJobs = [];

    // 1. Primary Account (default) — Super Admin line
    if (!this.sessions.has('default')) {
      const primaryBiz = db.getActiveBusiness();
      const primarySession = new WhatsAppAccountSession('default', 'Primary Business Line', DEFAULT_AUTH_DIR, this, primaryBiz.id);
      this.sessions.set('default', primarySession);
      startJobs.push(primarySession.start());
    }

    // 2. Load any extra registered accounts from DB and start concurrently
    const savedAccounts = db.getWhatsAppAccounts();
    for (const acc of savedAccounts) {
      if (acc.id !== 'default' && !this.sessions.has(acc.id)) {
        const accDir = path.join(MULTI_AUTH_DIR, acc.id);
        const session = new WhatsAppAccountSession(acc.id, acc.label, accDir, this, acc.businessId);
        session.phoneNumber = acc.phoneNumber || null;
        session.botActive = acc.botActive !== false;
        this.sessions.set(acc.id, session);
        startJobs.push(session.start());
      }
    }

    if (startJobs.length > 0) {
      await Promise.allSettled(startJobs);
    }
  }

  async addAccount(label, businessId = null, customId = null) {
    const id = customId || ('acc_' + Date.now());
    const accDir = path.join(MULTI_AUTH_DIR, id);
    if (!fs.existsSync(accDir)) fs.mkdirSync(accDir, { recursive: true });

    const bizId = businessId || (db.getActiveBusiness() ? db.getActiveBusiness().id : 'default');
    const session = new WhatsAppAccountSession(id, label || `WhatsApp Account`, accDir, this, bizId);
    this.sessions.set(id, session);

    db.saveWhatsAppAccount({
      id: id,
      label: session.label,
      phoneNumber: null,
      connected: false,
      botActive: true,
      businessId: bizId,
      createdAt: new Date().toISOString()
    });

    await session.start();

    // Await up to 5 seconds for genuine Baileys QR code generation before returning
    for (let i = 0; i < 10; i++) {
      if (session.qrDataUrl || session.connected) break;
      await delay(500);
    }

    return session;
  }

  // Ensure SaaS Tenant has their own isolated WhatsApp session
  async getOrCreateTenantAccount(businessId, businessName) {
    if (!businessId) return this.getSession('default');
    const tenantAccId = 'wa_' + businessId;
    let session = this.sessions.get(tenantAccId);
    if (!session) {
      const accDir = path.join(MULTI_AUTH_DIR, tenantAccId);
      if (!fs.existsSync(accDir)) fs.mkdirSync(accDir, { recursive: true });
      const label = `${businessName || 'Store'} WhatsApp`;
      session = new WhatsAppAccountSession(tenantAccId, label, accDir, this, businessId);
      this.sessions.set(tenantAccId, session);

      db.saveWhatsAppAccount({
        id: tenantAccId,
        label: label,
        phoneNumber: null,
        connected: false,
        botActive: true,
        businessId: businessId,
        createdAt: new Date().toISOString()
      });

      // Start socket session in background without blocking API call
      session.start().catch(err => console.error(`[whatsapp-acc:${tenantAccId}] Start error:`, err.message));
    }
    return session;
  }

  getAccounts(businessId = null) {
    const list = [];
    for (const [, session] of this.sessions.entries()) {
      if (businessId) {
        // Strict SaaS Tenant check: NEVER include 'default' (Super Admin line) in tenant accounts!
        if (session.id !== 'default' && session.businessId === businessId) {
          list.push(session.getStatus());
        }
      } else {
        list.push(session.getStatus());
      }
    }
    return list;
  }

  getSession(id) {
    if (!id || id === 'default') return this.sessions.get('default');
    return this.sessions.get(id) || this.sessions.get('default');
  }

  // Request pairing code for specific account
  async requestPhonePairingCode(phoneNumber, accountId = 'default') {
    const session = this.getSession(accountId);
    if (!session) throw new Error(`WhatsApp account "${accountId}" not found`);
    return await session.requestPhonePairingCode(phoneNumber);
  }

  // Send text message (with optional accountId target, same-tenant failover, multi-session system failover, or Meta Cloud API Fallback)
  async sendTextMessage(toPhone, text, accountId, opts = {}) {
    const targetBizId = opts && opts.businessId ? String(opts.businessId) : null;
    if (accountId) {
      const session = this.sessions.get(accountId);
      const canUseDirect = session && (!targetBizId || accountId !== 'default' || session.businessId === targetBizId);
      let lastErrRes = null;
      if (canUseDirect) {
        const ready = typeof session._waitForConnectionReady === 'function'
          ? await session._waitForConnectionReady(4000)
          : !!session.connected;
        if (ready) {
          const res = await session.sendTextMessage(toPhone, text, opts);
          if (res && res.ok) return { ...res, accountId: session.id || accountId };
          lastErrRes = res;
        }
      }

      // If scoped to a store (businessId), fail over cleanly to OTHER connected sessions belonging ONLY to that same store!
      if (targetBizId) {
        const sameBizSessions = Array.from(this.sessions.values()).filter(
          s => s && s.id !== accountId && s.businessId === targetBizId && s.connected && s.sock
        );
        for (const s of sameBizSessions) {
          const res2 = await s.sendTextMessage(toPhone, text, opts);
          if (res2 && res2.ok) return { ...res2, accountId: s.id };
          lastErrRes = res2 || lastErrRes;
        }
      }

      console.warn(`[whatsapp-manager] Line ${accountId} send failed (${lastErrRes?.error || 'not connected'}). Checking Meta Cloud API fallback...`);
      try {
        const metaCfg = this._resolveMetaCfg(targetBizId ? ('wa_' + targetBizId) : accountId);
        if (metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
          return await this.sendMetaCloudMessage(toPhone, text, metaCfg);
        }
      } catch (e) {
        console.error('[whatsapp-manager] Meta Cloud fallback error:', e.message);
      }
      return lastErrRes && lastErrRes.error ? lastErrRes : { ok: false, error: `Requested WhatsApp line (${accountId}) is not connected.` };
    }

    // System-level message (no explicit accountId): try 'default' first, then any other connected Baileys line
    const connectedSessions = [];
    const defaultSess = this.sessions.get('default');
    if (defaultSess && defaultSess.connected && defaultSess.sock) {
      connectedSessions.push(defaultSess);
    }
    for (const [, s] of this.sessions.entries()) {
      if (s && s !== defaultSess && s.connected && s.sock) {
        connectedSessions.push(s);
      }
    }

    let lastRes = { ok: false };
    for (const sess of connectedSessions) {
      const attempt = await sess.sendTextMessage(toPhone, text);
      if (attempt && attempt.ok) return attempt;
      lastRes = attempt || { ok: false };
      console.warn(`[whatsapp-manager] Session ${sess.id} sendTextMessage failed (${lastRes.error || 'unknown'}), trying next fallback...`);
    }

    // Zero-Downtime Meta Cloud API Fallback: global settings -> tenant settings -> env vars
    try {
      const candidateConfigs = [];
      const globalMeta = db.getSettings()?.metaCloudApi;
      if (globalMeta && globalMeta.enabled && globalMeta.phoneNumberId && globalMeta.token) {
        candidateConfigs.push(globalMeta);
      }
      for (const biz of (db.getAllBusinesses() || [])) {
        const tMeta = db.getTenantSettings(biz.id)?.metaCloudApi;
        if (tMeta && tMeta.enabled && tMeta.phoneNumberId && tMeta.token) {
          candidateConfigs.push(tMeta);
        }
      }
      if (process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TOKEN) {
        candidateConfigs.push({
          phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
          token: process.env.WHATSAPP_TOKEN
        });
      }
      for (const cfg of candidateConfigs) {
        const metaRes = await this.sendMetaCloudMessage(toPhone, text, cfg);
        if (metaRes && metaRes.ok) return metaRes;
        lastRes = metaRes || lastRes;
      }
    } catch (e) {
      console.error('[whatsapp-manager] Meta Cloud fallback error:', e.message);
    }

    return lastRes.error ? lastRes : { ok: false, error: 'No connected WhatsApp account or Meta Cloud API available' };
  }

  matchProductsForMessage({ businessId, customerText = '', aiReply = '', isImage = false, rawCaption = '' }) {
    const storeProducts = db.getProducts(businessId);
    const prodsWithImage = (storeProducts || []).filter(p =>
      !!((p.imageUrl && p.imageUrl.length > 20) ||
        (Array.isArray(p.images) && p.images.some(img => img && img.length > 20)) ||
        (p.videoUrl && p.videoUrl.length > 5) ||
        (Array.isArray(p.videos) && p.videos.some(v => v && v.length > 5)))
    );

    const matchedProducts = [];
    let cleanedReply = String(aiReply || '');
    if (prodsWithImage.length === 0) {
      cleanedReply = cleanedReply.replace(/\[\[(?:SEND_PHOTO|SEND_PRODUCT_IMAGE):\s*[^\]]+\]\]/gi, '').trim();
      return { cleanedReply, matchedProducts };
    }

    const photoTagRegex = /\[\[(?:SEND_PHOTO|SEND_PRODUCT_IMAGE):\s*([^\]]+)\]\]/gi;
    let tagMatch;
    while ((tagMatch = photoTagRegex.exec(cleanedReply)) !== null) {
      const targetNameOrId = tagMatch[1].trim().toLowerCase();
      const found = prodsWithImage.find(p =>
        (p.id && p.id.toLowerCase() === targetNameOrId) ||
        (p.name && p.name.toLowerCase().includes(targetNameOrId)) ||
        targetNameOrId.includes((p.name || '').toLowerCase())
      );
      if (found && !matchedProducts.some(x => x.id === found.id)) {
        matchedProducts.push(found);
      }
    }
    cleanedReply = cleanedReply.replace(/\[\[(?:SEND_PHOTO|SEND_PRODUCT_IMAGE):\s*[^\]]+\]\]/gi, '').trim();

    const customerRawQuery = isImage ? (rawCaption || '') : String(customerText || '');
    if (matchedProducts.length === 0 && customerRawQuery) {
      const isPhotoReq = /photo|image|img|pic|picture|sample|catalog|catlog|product|prodact|poto|fotto|ෆොටෝ|පින්තූර|පින්තුර|පොටෝ|බලන්න|දක්වන්න|ewanna|evanna|pennanna/i.test(customerRawQuery);
      const textLower = customerRawQuery.toLowerCase();
      const replyLower = cleanedReply.toLowerCase();

      if (!isImage || isPhotoReq) {
        const scored = prodsWithImage.map(prod => {
          let score = 0;
          const pName = (prod.name || '').toLowerCase().trim();
          const pCat = (prod.category || '').toLowerCase().trim();
          if (pName && pName.length >= 3 && textLower.includes(pName)) score += 10;
          if (pName && pName.length >= 3 && isPhotoReq && replyLower.includes(pName)) score += 6;
          if (pCat && pCat.length >= 3 && textLower.includes(pCat)) score += 4;
          const tokens = [...pName.split(/\s+/), ...pCat.split(/\s+/)].filter(t => t.length >= 3);
          for (const tok of tokens) {
            if (textLower.includes(tok)) score += 2;
            else if (isPhotoReq && replyLower.includes(tok)) score += 1;
          }
          return { prod, score };
        }).filter(x => x.score >= (isPhotoReq ? 1 : 10)).sort((a, b) => b.score - a.score);

        if (scored.length > 0) {
          matchedProducts.push(scored[0].prod);
        } else if (isPhotoReq && !isImage) {
          return { cleanedReply, matchedProducts: prodsWithImage.slice(0, 2) };
        }
      }
    }

    return { cleanedReply, matchedProducts };
  }

  _resolveMetaCfg(accountId) {
    if (accountId && String(accountId).startsWith('wa_')) {
      const bId = String(accountId).slice(3);
      const tSettings = db.getTenantSettings(bId);
      if (tSettings && tSettings.metaCloudApi && tSettings.metaCloudApi.enabled) {
        return tSettings.metaCloudApi;
      }
      return null;
    }
    const globalSettings = db.getSettings();
    return globalSettings && globalSettings.metaCloudApi ? globalSettings.metaCloudApi : null;
  }

  async verifyMetaCloudConnection(metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      const phoneId = String(cfg?.phoneNumberId || '').trim();
      const token = String(cfg?.token || '').trim();
      if (!phoneId || !token) {
        return { ok: false, error: 'Phone Number ID and Permanent Access Token are required.' };
      }
      const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(phoneId)}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,name_status`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${token}` },
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        return {
          ok: false,
          code: data?.error?.code || res.status,
          error: data?.error?.message || `Meta Graph API HTTP ${res.status}`
        };
      }
      return {
        ok: true,
        graphVersion: META_GRAPH_VERSION,
        id: data.id || phoneId,
        displayPhoneNumber: data.display_phone_number || '',
        verifiedName: data.verified_name || '',
        qualityRating: data.quality_rating || 'UNKNOWN',
        codeVerificationStatus: data.code_verification_status || '',
        nameStatus: data.name_status || ''
      };
    } catch (e) {
      return { ok: false, error: e?.message || 'Meta verification request failed' };
    }
  }

  async sendMetaCloudMarkRead(messageId, metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token || !messageId) return { ok: false };
      const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: String(messageId)
        }),
        signal: AbortSignal.timeout(6000)
      });
      return { ok: Boolean(res && res.ok) };
    } catch (_) {
      return { ok: false };
    }
  }

  async sendMetaCloudMessage(toPhone, text, metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
      const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'text',
          text: { preview_url: false, body: String(text || '') }
        }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error?.message || `Meta API HTTP ${res.status}` };
      }
      return { ok: true, id: data?.messages?.[0]?.id, provider: 'meta_cloud_api' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async sendMetaCloudInteractiveMessage(toPhone, text, buttons = [], metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const bodyText = String(text || '');
      const validButtons = Array.isArray(buttons) ? buttons.filter(b => b && String(b.label || '').trim()).slice(0, 3) : [];
      if (!validButtons.length || bodyText.length > 1024) {
        return await this.sendMetaCloudMessage(toPhone, bodyText, cfg);
      }
      const payload = typeof this.buildMetaInteractivePayload === 'function'
        ? this.buildMetaInteractivePayload(toPhone, bodyText, validButtons)
        : null;
      if (!payload) {
        return await this.sendMetaCloudMessage(toPhone, bodyText, cfg);
      }
      const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json();
      if (!res.ok) {
        console.warn(`[meta-cloud-interactive] Rejected (${res.status}): ${data?.error?.message || 'unknown error'} — falling back to text menu`);
        const nums = ['1️⃣', '2️⃣', '3️⃣'];
        const fallbackMenu = `\n\n⚡ *Quick Options:*\n${validButtons.map((b, i) => `${nums[i] || (i + 1) + '.'} *${b.label}*`).join('\n')}`;
        return await this.sendMetaCloudMessage(toPhone, bodyText + fallbackMenu, cfg);
      }
      return { ok: true, id: data?.messages?.[0]?.id, provider: 'meta_cloud_api', interactive: true };
    } catch (e) {
      console.warn(`[meta-cloud-interactive] Error: ${e.message} — falling back to text`);
      return await this.sendMetaCloudMessage(toPhone, text, metaCfg);
    }
  }

  async sendMetaCloudAudio(toPhone, audioBuffer, mimeType = 'audio/ogg; codecs=opus', metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
      const rawBuf = Buffer.isBuffer(audioBuffer) ? audioBuffer : Buffer.from(audioBuffer || '');
      if (!rawBuf || rawBuf.length === 0) {
        return { ok: false, error: 'Empty audio payload for Meta Cloud upload' };
      }
      const prepared = await transcodeToWhatsAppOggOpus(rawBuf, mimeType || 'audio/ogg; codecs=opus');
      const uploadMime = /mp3|mpeg/i.test(prepared.mimeType || '') ? 'audio/mpeg' : 'audio/ogg';
      const uploadExt = uploadMime === 'audio/mpeg' ? 'voice.mp3' : 'voice.ogg';

      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('file', new Blob([prepared.buffer], { type: uploadMime }), uploadExt);

      const uploadRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/media`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${cfg.token}` },
        body: form,
        signal: AbortSignal.timeout(15000)
      });
      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok || !uploadData.id) {
        return { ok: false, error: uploadData?.error?.message || `Meta audio upload HTTP ${uploadRes.status}` };
      }

      const sendRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'audio',
          audio: { id: uploadData.id }
        }),
        signal: AbortSignal.timeout(12000)
      });
      const sendData = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok) {
        return { ok: false, error: sendData?.error?.message || `Meta audio HTTP ${sendRes.status}` };
      }
      return {
        ok: true,
        id: sendData?.messages?.[0]?.id,
        provider: 'meta_cloud_api',
        preparedBuffer: prepared.buffer,
        mimeType: prepared.mimeType
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async sendMetaCloudImage(toPhone, imageInput, caption = '', metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
      let imagePayload = null;

      if (typeof imageInput === 'string' && /^https?:\/\//i.test(imageInput)) {
        imagePayload = { link: imageInput, caption: caption || '' };
      } else {
        let buf;
        let mimeType = 'image/jpeg';
        if (Buffer.isBuffer(imageInput)) {
          buf = imageInput;
        } else if (typeof imageInput === 'string' && imageInput.startsWith('data:')) {
          const match = /^data:([^;]+);base64,(.+)$/s.exec(imageInput);
          if (match) {
            mimeType = match[1].trim();
            buf = Buffer.from(match[2], 'base64');
          }
        } else if (typeof imageInput === 'string') {
          buf = Buffer.from(imageInput, 'base64');
        }
        if (!buf || buf.length === 0) {
          return { ok: false, error: 'Empty image payload for Meta Cloud upload' };
        }
        const ext = mimeType.includes('png') ? 'png' : (mimeType.includes('webp') ? 'webp' : 'jpg');
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('file', new Blob([buf], { type: mimeType }), `product.${ext}`);

        const uploadRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/media`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${cfg.token}` },
          body: form,
          signal: AbortSignal.timeout(15000)
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.id) {
          return { ok: false, error: uploadData?.error?.message || `Meta media upload HTTP ${uploadRes.status}` };
        }
        imagePayload = { id: uploadData.id, caption: caption || '' };
      }

      const sendRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'image',
          image: imagePayload
        }),
        signal: AbortSignal.timeout(12000)
      });
      const sendData = await sendRes.json();
      if (!sendRes.ok) {
        return { ok: false, error: sendData?.error?.message || `Meta image HTTP ${sendRes.status}` };
      }
      return { ok: true, id: sendData?.messages?.[0]?.id, provider: 'meta_cloud_api' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async sendMetaCloudDocument(toPhone, docInput, fileName = 'Invoice.pdf', caption = '', metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
      const safeFileName = String(fileName || 'Document.pdf').replace(/[^\w.\- ()]/g, '_') || 'Document.pdf';
      let docPayload = null;

      if (typeof docInput === 'string' && /^https?:\/\//i.test(docInput)) {
        docPayload = { link: docInput, filename: safeFileName, caption: caption || '' };
      } else {
        let buf = null;
        let mimeType = safeFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream';
        if (Buffer.isBuffer(docInput)) {
          buf = docInput;
        } else if (typeof docInput === 'string' && docInput.startsWith('data:')) {
          const match = /^data:([^;]+);base64,(.+)$/s.exec(docInput);
          if (match) {
            mimeType = match[1].trim();
            buf = Buffer.from(match[2], 'base64');
          }
        } else if (typeof docInput === 'string') {
          buf = Buffer.from(docInput, 'base64');
        }
        if (!buf || buf.length === 0) {
          return { ok: false, error: 'Empty document buffer for Meta Cloud upload' };
        }

        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('file', new Blob([buf], { type: mimeType }), safeFileName);

        const uploadRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/media`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${cfg.token}` },
          body: form,
          signal: AbortSignal.timeout(15000)
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.id) {
          return { ok: false, error: uploadData?.error?.message || `Meta document upload HTTP ${uploadRes.status}` };
        }
        docPayload = { id: uploadData.id, filename: safeFileName, caption: caption || '' };
      }

      const sendRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'document',
          document: docPayload
        }),
        signal: AbortSignal.timeout(12000)
      });
      const sendData = await sendRes.json();
      if (!sendRes.ok) {
        return { ok: false, error: sendData?.error?.message || `Meta document HTTP ${sendRes.status}` };
      }
      return { ok: true, id: sendData?.messages?.[0]?.id, provider: 'meta_cloud_api' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async listMetaCloudTemplates(metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API Access Token is required' };
      }
      const wabaId = String(cfg.wabaId || '').trim();
      if (!wabaId) {
        return { ok: false, error: 'WhatsApp Business Account ID (WABA ID) is required to sync Meta Message Templates' };
      }
      const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(wabaId)}/message_templates?fields=name,status,category,language,components&limit=100`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error?.message || `Meta templates HTTP ${res.status}` };
      }
      const templates = (Array.isArray(data?.data) ? data.data : []).map(t => {
        const comps = Array.isArray(t.components) ? t.components : [];
        const bodyComp = comps.find(c => String(c.type || '').toUpperCase() === 'BODY');
        const headerComp = comps.find(c => String(c.type || '').toUpperCase() === 'HEADER');
        const bodyText = bodyComp?.text || '';
        const paramMatches = bodyText.match(/\{\{\d+\}\}/g) || [];
        return {
          name: t.name,
          status: t.status || 'UNKNOWN',
          category: t.category || 'UTILITY',
          language: t.language || 'en_US',
          headerFormat: headerComp?.format || null,
          bodyText,
          variableCount: new Set(paramMatches).size
        };
      });
      return { ok: true, templates };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async sendMetaCloudTemplate(toPhone, templateOpts = {}, metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.phoneNumberId || !cfg.token) {
        return { ok: false, error: 'Meta Cloud API credentials missing' };
      }
      const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
      const templateName = String(templateOpts.templateName || templateOpts.name || '').trim();
      const languageCode = String(templateOpts.languageCode || templateOpts.language || 'en_US').trim();
      if (!cleanTo || cleanTo.length < 9) {
        return { ok: false, error: 'Valid recipient phone number is required' };
      }
      if (!templateName) {
        return { ok: false, error: 'Meta templateName is required' };
      }

      const components = [];
      if (templateOpts.headerImageUrl && /^https:\/\//i.test(String(templateOpts.headerImageUrl))) {
        components.push({
          type: 'header',
          parameters: [{ type: 'image', image: { link: String(templateOpts.headerImageUrl) } }]
        });
      } else if (templateOpts.headerDocumentUrl && /^https:\/\//i.test(String(templateOpts.headerDocumentUrl))) {
        components.push({
          type: 'header',
          parameters: [{
            type: 'document',
            document: {
              link: String(templateOpts.headerDocumentUrl),
              filename: String(templateOpts.headerFileName || 'Invoice.pdf')
            }
          }]
        });
      }

      const bodyParams = Array.isArray(templateOpts.bodyParameters)
        ? templateOpts.bodyParameters.map(v => String(v ?? ''))
        : [];
      if (bodyParams.length > 0) {
        components.push({
          type: 'body',
          parameters: bodyParams.map(val => ({ type: 'text', text: val }))
        });
      }

      const tplObj = {
        name: templateName,
        language: { code: languageCode }
      };
      if (components.length > 0) tplObj.components = components;

      const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'template',
          template: tplObj
        }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error?.message || `Meta template HTTP ${res.status}` };
      }
      return { ok: true, id: data?.messages?.[0]?.id, provider: 'meta_cloud_api', templateName };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async downloadMetaCloudMedia(mediaId, metaCfg) {
    try {
      const cfg = metaCfg || db.getSettings()?.metaCloudApi;
      if (!cfg || !cfg.token || !mediaId) {
        return { ok: false, error: 'Meta Cloud API token or mediaId missing' };
      }
      const metaRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(mediaId)}`, {
        headers: { 'Authorization': `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(10000)
      });
      const metaInfo = await metaRes.json();
      if (!metaRes.ok || !metaInfo.url) {
        return { ok: false, error: metaInfo?.error?.message || `Meta media lookup HTTP ${metaRes.status}` };
      }
      const binRes = await fetch(metaInfo.url, {
        headers: { 'Authorization': `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(15000)
      });
      if (!binRes.ok) {
        return { ok: false, error: `Meta media binary download HTTP ${binRes.status}` };
      }
      const arrBuf = await binRes.arrayBuffer();
      return {
        ok: true,
        buffer: Buffer.from(arrBuf),
        mimeType: metaInfo.mime_type || binRes.headers.get('content-type') || 'application/octet-stream'
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  _resolveScopedMediaSession(accountId = null, targetBizId = null) {
    if (accountId) {
      const direct = this.sessions.get(accountId);
      const canUseDirect = direct && (!targetBizId || accountId !== 'default' || direct.businessId === targetBizId);
      if (canUseDirect && direct.connected) return direct;
      if (targetBizId) {
        for (const [, s] of this.sessions.entries()) {
          if (s && s.businessId === targetBizId && s.connected) return s;
        }
        return null;
      }
      return canUseDirect ? direct : null;
    }
    if (targetBizId) {
      for (const [, s] of this.sessions.entries()) {
        if (s && s.businessId === targetBizId && s.connected) return s;
      }
      return null;
    }
    const defaultSess = this.sessions.get('default');
    if (defaultSess && defaultSess.connected) return defaultSess;
    for (const [, s] of this.sessions.entries()) {
      if (s && s.connected) return s;
    }
    return null;
  }

  async sendVoiceMessage(toPhone, audioBuffer, accountId = null, ptt = true, mimeType = 'audio/ogg; codecs=opus', fallbackJid = null, opts = {}) {
    const targetBizId = opts && opts.businessId ? String(opts.businessId) : null;
    const session = this._resolveScopedMediaSession(accountId, targetBizId);
    if (session && session.connected) {
      const res = await session.sendVoiceMessage(toPhone, audioBuffer, ptt, mimeType, fallbackJid, opts);
      if (res && res.ok) return res;
      console.warn(`[whatsapp-manager] Baileys voice send failed (${res?.error || 'error'}). Checking Meta Cloud API fallback...`);
    }

    try {
      const metaCfg = this._resolveMetaCfg(targetBizId ? ('wa_' + targetBizId) : accountId);
      if (metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
        console.log('[whatsapp-manager] Triggering Meta Cloud API audio fallback for ' + toPhone);
        return await this.sendMetaCloudAudio(toPhone, audioBuffer, mimeType, metaCfg);
      }
    } catch (e) {
      console.error('[whatsapp-manager] Meta Cloud audio fallback error:', e.message);
    }

    return {
      ok: false,
      error: targetBizId
        ? 'No connected WhatsApp line found for this store.'
        : (accountId ? `Requested WhatsApp line (${accountId}) is not connected.` : 'No connected WhatsApp account available')
    };
  }

  async sendImageMessage(toPhone, imageInput, accountId = null, caption = '', opts = {}) {
    const targetBizId = opts && opts.businessId ? String(opts.businessId) : null;
    const session = this._resolveScopedMediaSession(accountId, targetBizId);
    let sendRes = { ok: false };
    if (session && session.connected) {
      sendRes = await session.sendImageMessage(toPhone, imageInput, caption);
      if (sendRes.ok) return sendRes;
      console.warn(`[whatsapp-manager] Baileys image send failed (${sendRes.error}). Checking Meta Cloud API fallback...`);
    }

    try {
      const metaCfg = this._resolveMetaCfg(targetBizId ? ('wa_' + targetBizId) : accountId);
      if (metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
        console.log('[whatsapp-manager] Triggering Meta Cloud API image fallback for ' + toPhone);
        return await this.sendMetaCloudImage(toPhone, imageInput, caption, metaCfg);
      }
    } catch (e) {
      console.error('[whatsapp-manager] Meta Cloud image fallback error:', e.message);
    }

    return sendRes.error
      ? sendRes
      : { ok: false, error: targetBizId ? 'Store WhatsApp line and Meta Cloud API are not connected.' : 'No connected WhatsApp account or Meta Cloud API available' };
  }

  // Send PDF document (with optional scoped store failover or Official Meta Cloud API v22.0 fallback)
  async sendDocumentMessage(toPhone, docInput, fileName = 'Document.pdf', caption = '', accountId = null, opts = {}) {
    const targetBizId = opts && opts.businessId ? String(opts.businessId) : null;
    const session = this._resolveScopedMediaSession(accountId, targetBizId);
    let sendRes = { ok: false };
    if (session && session.connected) {
      sendRes = await session.sendDocumentMessage(toPhone, docInput, fileName, caption);
      if (sendRes && sendRes.ok) return sendRes;
      console.warn(`[whatsapp-manager] Baileys document send failed (${sendRes?.error || 'error'}). Checking Meta Cloud API fallback...`);
    }

    try {
      const metaCfg = this._resolveMetaCfg(targetBizId ? ('wa_' + targetBizId) : accountId);
      if (metaCfg && metaCfg.enabled && metaCfg.phoneNumberId && metaCfg.token) {
        console.log('[whatsapp-manager] Triggering Meta Cloud API document fallback for ' + toPhone);
        return await this.sendMetaCloudDocument(toPhone, docInput, fileName, caption, metaCfg);
      }
    } catch (e) {
      console.error('[whatsapp-manager] Meta Cloud document fallback error:', e.message);
    }

    return sendRes && sendRes.error
      ? sendRes
      : {
          ok: false,
          error: targetBizId ? 'No connected WhatsApp line or Meta Cloud API found for this store.' : 'No connected WhatsApp account or Meta Cloud API available'
        };
  }

  async toggleBot(accountId, botActive) {
    const session = this.sessions.get(accountId);
    if (session) {
      session.botActive = !!botActive;
      session.syncDb();
      return { ok: true, accountId, botActive: session.botActive };
    }
    return { ok: false, error: 'Account not found' };
  }

  async restartAccount(accountId = 'default') {
    const session = this.sessions.get(accountId);
    if (session) {
      return await session.restart();
    }
    return { ok: false, error: 'Account not found' };
  }

  async logout(accountId = 'default') {
    const session = this.sessions.get(accountId);
    if (session) {
      return await session.logout();
    }
    return { ok: false, error: 'Account not found' };
  }

  async deleteAccount(accountId) {
    if (accountId === 'default') {
      return { ok: false, error: 'Cannot delete primary default account. Use Logout instead.' };
    }
    const session = this.sessions.get(accountId);
    if (session) {
      session.isDestroyed = true;
      try {
        if (session.sock) await session.sock.logout();
      } catch (e) {}
      session.cleanupSocket();
      session.destroyCachesAndTimers();
      session.clearAuth();
      this.sessions.delete(accountId);
      db.deleteWhatsAppAccount(accountId);
      return { ok: true, deleted: accountId };
    }
    return { ok: false, error: 'Account not found' };
  }

  // ─── Number Warmer Scheduler & Peer-to-Peer Simulator ──────────────────────
  initWarmer() {
    if (this._warmerTimer) return;
    this._warmerTimer = setInterval(() => this.runWarmerCycle(), 35000);
    console.log('[whatsapp-warmer] Initialized WhatsApp Number Warmer background scheduler.');
  }

  async runWarmerCycle() {
    try {
      const warmer = db.getWarmer();
      if (!warmer || !warmer.running) return;

      const connectedSessions = [];
      for (const [, session] of this.sessions.entries()) {
        if (session.connected && session.sock && session.phoneNumber) {
          connectedSessions.push(session);
        }
      }

      if (connectedSessions.length < 2) {
        // Throttled: only log idle status once every 30 minutes to prevent high-frequency disk writes
        const now = Date.now();
        if (!this._lastWarmerIdleLog || (now - this._lastWarmerIdleLog) > 30 * 60 * 1000) {
          this._lastWarmerIdleLog = now;
          db.logWarmerEvent({
            event: 'skipped',
            status: 'idle',
            details: 'At least 2 connected WhatsApp instances required for P2P human conversation warming.'
          });
        }
        return;
      }

      // Pick two distinct connected accounts
      const shuffled = [...connectedSessions].sort(() => 0.5 - Math.random());
      const sender = shuffled[0];
      const receiver = shuffled[1];

      const scripts = warmer.scripts || [];
      if (scripts.length === 0) return;
      const script = scripts[Math.floor(Math.random() * scripts.length)];

      const receiverPhone = receiver.phoneNumber;
      const senderPhone = sender.phoneNumber;

      console.log(`[whatsapp-warmer] Warming dialogue between +${senderPhone} and +${receiverPhone}...`);

      // 1. Sender asks question with anti-ban invisible characters
      const questionText = this.injectInvisibleZeroWidthChars(script.question);
      await sender.sendMessage(receiverPhone, questionText);

      // 2. Realistic human typing delay before replying (4 - 9 seconds)
      const replyDelay = 4000 + Math.floor(Math.random() * 5000);
      setTimeout(async () => {
        try {
          if (receiver.connected && receiver.sock) {
            const answerText = this.injectInvisibleZeroWidthChars(script.answer);
            await receiver.sendMessage(senderPhone, answerText);
            db.logWarmerEvent({
              event: 'p2p_conversation',
              status: 'success',
              from: senderPhone,
              to: receiverPhone,
              question: script.question,
              answer: script.answer
            });
            console.log(`[whatsapp-warmer] ✅ Successfully exchanged warmer dialogue between +${senderPhone} and +${receiverPhone}`);
          }
        } catch (e) {
          console.warn('[whatsapp-warmer] Receiver reply error:', e.message);
        }
      }, replyDelay);

    } catch (err) {
      console.warn('[whatsapp-warmer] Cycle error:', err.message);
    }
  }

  // Anti-Ban Invisible Unicode Zero-Width character injector
  injectInvisibleZeroWidthChars(text) {
    if (!text || typeof text !== 'string') return text || '';
    const invisibleChars = ['\u200B', '\u200C', '\u200D', '\uFEFF'];
    return text.split(' ').map(word => {
      if (Math.random() > 0.35 && word.length > 2) {
        const randChar = invisibleChars[Math.floor(Math.random() * invisibleChars.length)];
        const mid = Math.floor(word.length / 2);
        return word.slice(0, mid) + randChar + word.slice(mid);
      }
      return word;
    }).join(' ');
  }

  // Dynamic Variable Interpolator for personalized broadcasts
  interpolateVariables(textTemplate, contact = {}) {
    if (!textTemplate) return '';
    return textTemplate
      .replace(/\{\{name\}\}/gi, contact.name || '')
      .replace(/\{\{(?:mobile|phone)\}}/gi, contact.phone || '')
      .replace(/\{\{var1\}\}/gi, contact.var1 || '')
      .replace(/\{\{var2\}\}/gi, contact.var2 || '')
      .replace(/\{\{var3\}\}/gi, contact.var3 || '')
      .replace(/\{\{var4\}\}/gi, contact.var4 || '')
      .replace(/\{\{var5\}\}/gi, contact.var5 || '');
  }

  // Universal Outbound Webhook Dispatcher
  async dispatchWebhooks(eventName, payload, businessId = null) {
    try {
      const webhooks = db.getWebhooks(businessId);
      const active = webhooks.filter(w => w.status === 'active' && (!w.events || w.events.includes(eventName) || w.events.includes('*')));
      if (active.length === 0) return;

      const bodyData = JSON.stringify({
        event: eventName,
        timestamp: new Date().toISOString(),
        businessId: businessId || 'weddingarts',
        data: payload
      });

      for (const wh of active) {
        try {
          fetch(wh.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'OmniSix-AI-Webhook/1.0',
              'X-Hub-Signature': wh.secret || ''
            },
            body: bodyData,
            signal: AbortSignal.timeout(8000)
          }).then(res => {
            db.logWebhookDispatch({
              webhookId: wh.id,
              url: wh.url,
              event: eventName,
              status: res.status,
              success: res.ok
            });
          }).catch(err => {
            db.logWebhookDispatch({
              webhookId: wh.id,
              url: wh.url,
              event: eventName,
              status: 0,
              error: err.message,
              success: false
            });
          });
        } catch (e) {}
      }
    } catch (e) {
      console.warn('[webhook-dispatch] Error:', e.message);
    }
  }

  // Public Developer REST API Sender
  async sendRestMessage(params) {
    const {
      accountId,
      to,
      messageType = 'text',
      text = '',
      imageUrl,
      videoUrl,
      docUrl,
      caption,
      lat,
      long,
      title
    } = params;

    const session = this.getSession(accountId || 'default');
    if (!session || !session.connected) {
      return { ok: false, error: 'Target WhatsApp account not connected or unavailable.' };
    }

    const cleanTo = String(to || '').replace(/\D/g, '');
    if (!cleanTo || cleanTo.length < 9) {
      return { ok: false, error: 'Valid recipient phone number with country code is required.' };
    }

    // SSRF/LFI Protection: Validate all URLs to prevent arbitrary file reads and internal network access
    function validateMediaUrl(url, fieldName) {
      if (!url || typeof url !== 'string') {
        return { valid: false, error: `${fieldName} is required` };
      }

      // Must be HTTPS
      if (!url.startsWith('https://')) {
        return { valid: false, error: `${fieldName} must use HTTPS protocol` };
      }

      try {
        const parsed = new URL(url);

        // Reject localhost, loopback, and RFC-1918 private addresses
        const hostname = parsed.hostname.toLowerCase();
        if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '0.0.0.0') {
          return { valid: false, error: `${fieldName} cannot point to localhost` };
        }

        // Check for private IP ranges (RFC-1918)
        const ipv4 = parsed.hostname.split('.').map(Number);
        if (ipv4.length === 4 && ipv4.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
          // 10.0.0.0/8
          if (ipv4[0] === 10) return { valid: false, error: `${fieldName} cannot point to private network` };
          // 172.16.0.0/12
          if (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) return { valid: false, error: `${fieldName} cannot point to private network` };
          // 192.168.0.0/16
          if (ipv4[0] === 192 && ipv4[1] === 168) return { valid: false, error: `${fieldName} cannot point to private network` };
          // 169.254.0.0/16 (link-local)
          if (ipv4[0] === 169 && ipv4[1] === 254) return { valid: false, error: `${fieldName} cannot point to link-local address` };
        }

        // Allowlist common media/CDN domains for WhatsApp
        const allowedDomains = [
          'graph.facebook.com',
          'fbcdn.net',
          'cdninstagram.com',
          'instagram.fcdn',
          'whatsapp.net',
          'whatsapp.com',
          'mmg.whatsapp.net'
        ];

        const isAllowed = allowedDomains.some(domain => hostname === domain || hostname.endsWith('.' + domain));

        return { valid: true, url: parsed.href, isAllowed };
      } catch (e) {
        return { valid: false, error: `${fieldName} is not a valid URL` };
      }
    }

    // Validate imageUrl if provided
    if (imageUrl) {
      const validation = validateMediaUrl(imageUrl, 'imageUrl');
      if (!validation.valid) return { ok: false, error: validation.error };
    }

    // Validate videoUrl if provided
    if (videoUrl) {
      const validation = validateMediaUrl(videoUrl, 'videoUrl');
      if (!validation.valid) return { ok: false, error: validation.error };
    }

    // Validate docUrl if provided
    if (docUrl) {
      const validation = validateMediaUrl(docUrl, 'docUrl');
      if (!validation.valid) return { ok: false, error: validation.error };
    }

    try {
      switch (messageType.toLowerCase()) {
        case 'text':
          return await session.sendMessage(cleanTo, text);
        case 'image':
          return await session.sendImageMessage(cleanTo, imageUrl, caption || text);
        case 'video':
          if (session.sock) {
            const jid = session.resolveJid(to);
            await session._sendMessagePaced(jid, { video: { url: videoUrl }, caption: caption || text });
            return { ok: true };
          }
          break;
        case 'document':
          if (session.sock) {
            const jid = session.resolveJid(to);
            await session._sendMessagePaced(jid, { document: { url: docUrl }, mimetype: 'application/pdf', fileName: title || 'Document.pdf', caption: caption || text });
            return { ok: true };
          }
          break;
        case 'location':
          if (session.sock) {
            const jid = session.resolveJid(to);
            await session._sendMessagePaced(jid, { location: { degreesLatitude: Number(lat) || 6.9271, degreesLongitude: Number(long) || 79.8612, name: title || 'Store Location' } });
            return { ok: true };
          }
          break;
        default:
          return await session.sendMessage(cleanTo, text);
      }
      return { ok: false, error: 'Unsupported message type or socket not ready.' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }


  resolveAgentQuickButtons(settings = null, detectedLang = 'Sinhala') {
    const s = settings || db.getSettings() || {};
    if (s.isInteractiveButtonsEnabled === false) return [];
    const custom = Array.isArray(s.agentQuickButtons)
      ? s.agentQuickButtons.filter(b => b && String(b.label || '').trim()).slice(0, 3)
      : [];
    if (custom.length > 0) {
      return custom.map((b, idx) => ({
        id: String(b.id || `QUICK_BTN_${idx + 1}`).slice(0, 64),
        label: String(b.label).trim().slice(0, 20),
        action: String(b.action || b.label).trim().slice(0, 120)
      }));
    }
    const btn1 = detectedLang === 'English' ? '📦 View Catalog' : (detectedLang === 'Singlish' ? '📦 Catalog' : (detectedLang === 'Tamil' ? '📦 பட்டியல்' : '📦 භාණ්ඩ ලැයිස්තුව'));
    const btn2 = detectedLang === 'English' ? '🛒 Order Now' : (detectedLang === 'Singlish' ? '🛒 Order Now' : (detectedLang === 'Tamil' ? '🛒 ஆர்டர்' : '🛒 ඇණවුම් කරන්න'));
    const btn3 = detectedLang === 'English' ? '👤 Human Agent' : (detectedLang === 'Singlish' ? '👤 Agent' : (detectedLang === 'Tamil' ? '👤 வாடிக்கையாளர் சேவை' : '👤 සේවා නිලධාරී'));
    return [
      { id: 'ACTION_CATALOG', label: btn1.slice(0, 20), action: 'Show product catalog & prices' },
      { id: 'ACTION_ORDER', label: btn2.slice(0, 20), action: 'I want to place an order' },
      { id: 'ACTION_AGENT', label: btn3.slice(0, 20), action: 'Connect me with a human agent' }
    ];
  }

  buildMetaInteractivePayload(toPhone, text, buttons = []) {
    const cleanTo = String(toPhone || '').split('@')[0].replace(/\D/g, '');
    const valid = (Array.isArray(buttons) ? buttons : []).filter(b => b && String(b.label || '').trim()).slice(0, 3);
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: String(text || '').slice(0, 1024) },
        footer: { text: 'OmniSix AI Cloud 24/7' },
        action: {
          buttons: valid.map((b, idx) => ({
            type: 'reply',
            reply: {
              id: String(b.id || `QUICK_BTN_${idx + 1}`).slice(0, 256),
              title: String(b.label).trim().slice(0, 20)
            }
          }))
        }
      }
    };
  }

  shutdownGracefully() {
    for (const session of this.sessions.values()) {
      if (!session) continue;
      session.isDestroyed = true;
      session.connected = false;
      try {
        session.cleanupSocket();
        session.destroyCachesAndTimers();
      } catch (_) {}
    }
  }

  // Backwards compatibility properties
  get connected() {
    const primary = this.getSession('default');
    return primary ? primary.connected : false;
  }

  getHealthMetrics() {
    let connected = 0;
    let ciphertextStubs = 0;
    let watchdogReconnects = 0;
    for (const s of this.sessions.values()) {
      if (!s) continue;
      if (s.connected) connected += 1;
      ciphertextStubs += Number(s.ciphertextStubCount || 0);
      watchdogReconnects += Number(s.watchdogReconnectCount || 0);
    }
    return {
      totalAccounts: this.sessions.size,
      connectedAccounts: connected,
      semaphoreActive: this._aiTurnSemaphore ? this._aiTurnSemaphore.active : 0,
      semaphoreQueued: this._aiTurnSemaphore ? this._aiTurnSemaphore.queue.length : 0,
      semaphoreTimeouts: Number(this.semaphoreTimeoutCount || 0),
      ciphertextStubs,
      watchdogReconnects,
      inFlightMessages: this._inFlightMessageIds ? this._inFlightMessageIds.size : 0
    };
  }

  getStatus() {
    const primary = this.getSession('default');
    const base = primary ? primary.getStatus() : {
      connected: false,
      phoneNumber: null,
      statusText: 'No primary session',
      qrDataUrl: null,
      pairingCode: null,
      hasQr: false
    };
    return {
      ...base,
      totalAccounts: this.sessions.size,
      accounts: this.getAccounts()
    };
  }
}

const waManager = new MultiAccountWhatsAppManager();
waManager.WhatsAppAccountSession = WhatsAppAccountSession;
waManager.SimpleTtlCache = SimpleTtlCache;
waManager.AsyncSemaphore = AsyncSemaphore;
waManager.resolveLiveWaVersion = resolveLiveWaVersion;
module.exports = waManager;
