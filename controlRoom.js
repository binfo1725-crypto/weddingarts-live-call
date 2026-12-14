// ─── OmniSix AI Control Room Engine (Features #2, #3, #5, #6, #8) ─────────────
// Zero external dependencies. Provides:
//  #2 Live Incident Monitor (auto-raising & auto-clearing red alert towers)
//  #3 Energy, Token & Quota Telemetry per model
//  #5 Multi-Brain Auto-Fallback (Groq / OpenAI / OpenRouter backup brains)
//  #6 Context Window "Life Points" Meter & Auto-Compact
//  #8 Telegram Bot Channel Bridge (long-polling into Shared Inbox + 20 AI Agents)

const { EventEmitter } = require('events');

// Approximate USD per 1M tokens (blended) for live cost estimation
const MODEL_COST_PER_1M = {
  'gemini-4-hydrogen': 0.35,
  'gemini-4-argon': 0.90,
  'gemini-4-neon': 1.50,
  'gemini-4-carbon': 2.50,
  'gemini-3.8-flash': 0.30,
  'gemini-3.5-flash-lite': 0.10,
  'gemini-2.5-flash': 0.30,
  'gemini-2.5-flash-lite': 0.10,
  'gemini-2.0-flash': 0.15,
  'gemini-flash-lite-latest': 0.10,
  'gpt-4o-mini': 0.35,
  'llama-3.3-70b-versatile': 0.59,
  'google/gemini-2.5-flash': 0.30
};

class ControlRoomEngine {
  constructor(db) {
    this.db = db;
    this.events = new EventEmitter();
    this.events.setMaxListeners(50);

    // #2 Incident Monitor
    this.incidents = new Map(); // key -> incident object

    // #3 Energy & Token Telemetry
    const todayKey = new Date().toISOString().slice(0, 10);
    const envDailyLimit = Number(process.env.DAILY_AI_QUOTA_LIMIT);
    const dailyQuotaLimit = (Number.isFinite(envDailyLimit) && envDailyLimit > 0) ? envDailyLimit : null;
    this.energy = {
      date: todayKey,
      dailyQuotaLimit, // null = unlimited AI replies unless explicitly configured
      totalCalls: 0,
      totalErrors: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      estimatedCostUsd: 0,
      models: {} // modelName -> { calls, errors, promptTokens, completionTokens, avgLatencyMs, lastUsedAt }
    };

    // #6 Context Window stats
    this.compactionsCount = 0;

    // #8 Telegram Bridge runtime state
    this.tgPolling = false;
    this.tgAbort = null;
    this.tgOffset = 0;
    this.tgStatus = {
      connected: false,
      botUsername: null,
      botName: null,
      messagesIn: 0,
      messagesOut: 0,
      lastError: null
    };
    this._tgMessageHandler = null;
  }

  // ─── #2 LIVE INCIDENT MONITOR ───────────────────────────────────────────────
  raiseIncident(code, title, severity = 'high', detail = '', sector = 'Intelligence & Supervision') {
    const existing = this.incidents.get(code);
    const now = new Date().toISOString();
    const incident = {
      code,
      title,
      severity, // 'critical' | 'high' | 'warn'
      detail: String(detail || '').slice(0, 220),
      sector,
      count: existing ? existing.count + 1 : 1,
      firstSeenAt: existing ? existing.firstSeenAt : now,
      lastSeenAt: now,
      active: true
    };
    this.incidents.set(code, incident);
    this.events.emit('incident', { type: 'raised', incident, activeIncidents: this.getActiveIncidents() });
    return incident;
  }

  resolveIncident(code) {
    const existing = this.incidents.get(code);
    if (!existing) return false;
    this.incidents.delete(code);
    this.events.emit('incident', { type: 'resolved', code, activeIncidents: this.getActiveIncidents() });
    return true;
  }

  getActiveIncidents() {
    return Array.from(this.incidents.values()).sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));
  }

  // ─── #3 ENERGY, TOKEN & QUOTA TELEMETRY ─────────────────────────────────────
  _ensureTodayBucket() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.energy.date !== today) {
      const envDailyLimit = Number(process.env.DAILY_AI_QUOTA_LIMIT);
      const fallbackLimit = (Number.isFinite(envDailyLimit) && envDailyLimit > 0) ? envDailyLimit : null;
      this.energy = {
        date: today,
        dailyQuotaLimit: this.energy.dailyQuotaLimit || fallbackLimit,
        totalCalls: 0,
        totalErrors: 0,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        estimatedCostUsd: 0,
        models: {}
      };
    }
  }

  recordAiUsage({ model = 'gemini-2.5-flash', promptChars = 0, replyChars = 0, latencyMs = 0, ok = true, provider = 'gemini' }) {
    this._ensureTodayBucket();
    const promptTokens = Math.max(1, Math.ceil((promptChars || 0) / 4));
    const completionTokens = Math.max(1, Math.ceil((replyChars || 0) / 4));
    const mKey = String(model || 'gemini-2.5-flash');

    if (!this.energy.models[mKey]) {
      this.energy.models[mKey] = {
        provider,
        calls: 0,
        errors: 0,
        promptTokens: 0,
        completionTokens: 0,
        avgLatencyMs: 0,
        lastUsedAt: null
      };
    }
    const m = this.energy.models[mKey];
    m.calls += 1;
    if (!ok) {
      m.errors += 1;
      this.energy.totalErrors += 1;
    } else {
      m.promptTokens += promptTokens;
      m.completionTokens += completionTokens;
      this.energy.totalPromptTokens += promptTokens;
      this.energy.totalCompletionTokens += completionTokens;
      const rate = MODEL_COST_PER_1M[mKey] || 0.25;
      this.energy.estimatedCostUsd = Number((this.energy.estimatedCostUsd + ((promptTokens + completionTokens) / 1e6) * rate).toFixed(6));
    }
    m.avgLatencyMs = m.calls === 1 ? Math.round(latencyMs) : Math.round((m.avgLatencyMs * 0.7) + (latencyMs * 0.3));
    m.lastUsedAt = new Date().toISOString();
    this.energy.totalCalls += 1;

    if (!this.energy.dailyQuotaLimit) {
      this.resolveIncident('low_energy');
    } else {
      const remainingPct = Math.max(0, Math.round(((this.energy.dailyQuotaLimit - this.energy.totalCalls) / this.energy.dailyQuotaLimit) * 100));
      if (remainingPct <= 10) {
        this.raiseIncident('low_energy', 'Daily AI Quota Below 10%', 'warn', `${remainingPct}% remaining (${this.energy.totalCalls}/${this.energy.dailyQuotaLimit} calls)`, 'Intelligence & Supervision');
      } else {
        this.resolveIncident('low_energy');
      }
    }

    this.events.emit('energy', this.getEnergyMetrics());
  }

  getEnergyMetrics() {
    this._ensureTodayBucket();
    if (!this.energy.dailyQuotaLimit) {
      return {
        ...this.energy,
        unlimited: true,
        remainingPct: 100,
        totalTokens: this.energy.totalPromptTokens + this.energy.totalCompletionTokens
      };
    }
    const remainingPct = Math.max(0, Math.min(100, Math.round(((this.energy.dailyQuotaLimit - this.energy.totalCalls) / this.energy.dailyQuotaLimit) * 100)));
    return {
      ...this.energy,
      unlimited: false,
      remainingPct,
      totalTokens: this.energy.totalPromptTokens + this.energy.totalCompletionTokens
    };
  }

  // ─── #5 MULTI-BRAIN AUTO-FALLBACK CONFIG & EXECUTION ────────────────────────
  getBrainConfig(maskKeys = false) {
    const saved = (this.db && this.db.data && this.db.data.brainConfig) || {};
    const rawModel = saved.primaryGeminiModel || 'auto';
    const cleanPrimaryModel = /^gemini-(?:3\.|4-)/i.test(rawModel) ? 'auto' : rawModel;
    const rawBatch = typeof saved.waBatchWindowMs === 'number' ? saved.waBatchWindowMs : 120;
    // Migrate legacy default 800ms / 2500ms high-latency debounce down to fast 120ms coalescing
    const cleanBatchMs = (rawBatch === 800 || rawBatch === 2500) ? 120 : rawBatch;
    const cfg = {
      primaryGeminiModel: cleanPrimaryModel,
      autoFallback: saved.autoFallback !== false,
      waBatchWindowMs: cleanBatchMs,
      autoCompactThreshold: typeof saved.autoCompactThreshold === 'number' ? saved.autoCompactThreshold : 10,
      groqApiKey: saved.groqApiKey || process.env.GROQ_API_KEY || '',
      groqModel: saved.groqModel || 'llama-3.3-70b-versatile',
      openaiApiKey: saved.openaiApiKey || process.env.OPENAI_API_KEY || '',
      openaiModel: saved.openaiModel || 'gpt-4o-mini',
      openrouterApiKey: saved.openrouterApiKey || process.env.OPENROUTER_API_KEY || '',
      openrouterModel: saved.openrouterModel || 'google/gemini-2.5-flash'
    };
    if (!maskKeys) return cfg;
    const mask = (k) => (k && k.length > 8) ? `${k.slice(0, 4)}...${k.slice(-4)}` : (k ? '••••' : '');
    return {
      ...cfg,
      hasGroq: Boolean(cfg.groqApiKey),
      hasOpenAI: Boolean(cfg.openaiApiKey),
      hasOpenRouter: Boolean(cfg.openrouterApiKey),
      groqApiKey: mask(cfg.groqApiKey),
      openaiApiKey: mask(cfg.openaiApiKey),
      openrouterApiKey: mask(cfg.openrouterApiKey)
    };
  }

  saveBrainConfig(patch = {}) {
    if (!this.db.data.brainConfig) this.db.data.brainConfig = {};
    const cur = this.db.data.brainConfig;
    if (typeof patch.primaryGeminiModel === 'string' && patch.primaryGeminiModel.trim()) {
      cur.primaryGeminiModel = patch.primaryGeminiModel.trim();
    }
    if (patch.autoFallback !== undefined) cur.autoFallback = Boolean(patch.autoFallback);
    if (patch.waBatchWindowMs !== undefined) cur.waBatchWindowMs = Math.max(0, Math.min(8000, parseInt(patch.waBatchWindowMs, 10) || 0));
    if (patch.autoCompactThreshold !== undefined) cur.autoCompactThreshold = Math.max(4, Math.min(40, parseInt(patch.autoCompactThreshold, 10) || 10));
    if (typeof patch.groqApiKey === 'string' && !patch.groqApiKey.includes('...')) cur.groqApiKey = patch.groqApiKey.trim();
    if (typeof patch.groqModel === 'string' && patch.groqModel.trim()) cur.groqModel = patch.groqModel.trim();
    if (typeof patch.openaiApiKey === 'string' && !patch.openaiApiKey.includes('...')) cur.openaiApiKey = patch.openaiApiKey.trim();
    if (typeof patch.openaiModel === 'string' && patch.openaiModel.trim()) cur.openaiModel = patch.openaiModel.trim();
    if (typeof patch.openrouterApiKey === 'string' && !patch.openrouterApiKey.includes('...')) cur.openrouterApiKey = patch.openrouterApiKey.trim();
    if (typeof patch.openrouterModel === 'string' && patch.openrouterModel.trim()) cur.openrouterModel = patch.openrouterModel.trim();
    this.db.save();
    return this.getBrainConfig(true);
  }

  async callBackupBrain(systemInstruction, history, userMessage) {
    const cfg = this.getBrainConfig(false);
    if (!cfg.autoFallback) return null;

    const providers = [];
    if (cfg.groqApiKey) {
      providers.push({
        name: 'groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        key: cfg.groqApiKey,
        model: cfg.groqModel
      });
    }
    if (cfg.openaiApiKey) {
      providers.push({
        name: 'openai',
        url: 'https://api.openai.com/v1/chat/completions',
        key: cfg.openaiApiKey,
        model: cfg.openaiModel
      });
    }
    if (cfg.openrouterApiKey) {
      providers.push({
        name: 'openrouter',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: cfg.openrouterApiKey,
        model: cfg.openrouterModel
      });
    }

    if (providers.length === 0) return null;

    const messages = [{ role: 'system', content: String(systemInstruction || '').slice(0, 12000) }];
    for (const h of (history || []).slice(-6)) {
      const txt = h?.parts?.[0]?.text;
      if (txt) messages.push({ role: h.role === 'model' ? 'assistant' : 'user', content: txt });
    }
    messages.push({ role: 'user', content: String(userMessage || '') });

    for (const p of providers) {
      const started = Date.now();
      try {
        const res = await fetch(p.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${p.key}`
          },
          body: JSON.stringify({
            model: p.model,
            messages,
            temperature: 0.5,
            max_tokens: 1500
          }),
          signal: AbortSignal.timeout(12000)
        });
        if (!res.ok) {
          this.recordAiUsage({ model: p.model, latencyMs: Date.now() - started, ok: false, provider: p.name });
          continue;
        }
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) {
          this.recordAiUsage({
            model: p.model,
            promptChars: JSON.stringify(messages).length,
            replyChars: text.length,
            latencyMs: Date.now() - started,
            ok: true,
            provider: p.name
          });
          console.log(`[brain-fallback] ✅ Auto-failover succeeded via ${p.name} (${p.model})`);
          return { text, provider: p.name, model: p.model };
        }
      } catch (e) {
        this.recordAiUsage({ model: p.model, latencyMs: Date.now() - started, ok: false, provider: p.name });
        console.warn(`[brain-fallback] ${p.name} error:`, e.message);
      }
    }
    return null;
  }

  // ─── #6 CONTEXT WINDOW "LIFE POINTS" & AUTO-COMPACT ─────────────────────────
  computeContextLifePoints(sessionsMap) {
    let maxTurns = 0;
    let totalChars = 0;
    let sessionCount = 0;
    if (sessionsMap && typeof sessionsMap.values === 'function') {
      for (const s of sessionsMap.values()) {
        if (!s || !Array.isArray(s.history)) continue;
        sessionCount++;
        if (s.history.length > maxTurns) maxTurns = s.history.length;
        for (const h of s.history) totalChars += (h?.parts?.[0]?.text?.length || 0);
      }
    }
    const estTokens = Math.ceil(totalChars / 4);
    const maxBudget = Math.max(1, sessionCount) * 4000;
    const usedPct = sessionCount === 0 ? 0 : Math.min(100, Math.round((estTokens / maxBudget) * 100));
    return {
      lifePointsPct: Math.max(0, 100 - usedPct),
      usedPct,
      activeSessions: sessionCount,
      maxTurns,
      estimatedTokens: estTokens,
      compactionsCount: this.compactionsCount
    };
  }

  compactSessionHistory(sess, force = false) {
    if (!sess || !Array.isArray(sess.history)) return false;
    const threshold = this.getBrainConfig(false).autoCompactThreshold || 10;
    if (!force && sess.history.length <= threshold) return false;
    if (sess.history.length <= 4) return false;

    const older = sess.history.slice(0, -4);
    const recent = sess.history.slice(-4);
    const summaryBits = older
      .map(h => `${h.role === 'model' ? 'AI' : 'Customer'}: ${String(h?.parts?.[0]?.text || '').replace(/\s+/g, ' ').slice(0, 110)}`)
      .filter(Boolean)
      .slice(-6)
      .join(' | ');

    sess.history = [
      { role: 'user', parts: [{ text: `[Compacted Earlier Context Summary] ${summaryBits}` }] },
      { role: 'model', parts: [{ text: 'Understood. Continuing smoothly from the compacted conversation context.' }] },
      ...recent
    ];
    this.compactionsCount += 1;
    return true;
  }

  compactAllSessions(sessionsMap) {
    let compacted = 0;
    if (sessionsMap && typeof sessionsMap.values === 'function') {
      for (const s of sessionsMap.values()) {
        if (this.compactSessionHistory(s, true)) compacted++;
      }
    }
    return compacted;
  }

  // ─── #8 TELEGRAM BOT CHANNEL BRIDGE ─────────────────────────────────────────
  getTelegramConfig(maskToken = true) {
    const saved = (this.db && this.db.data && this.db.data.telegramConfig) || {};
    const token = saved.botToken || process.env.TELEGRAM_BOT_TOKEN || '';
    const masked = (token && token.length > 10) ? `${token.slice(0, 6)}...${token.slice(-4)}` : (token ? '••••' : '');
    return {
      enabled: Boolean(saved.enabled),
      businessId: saved.businessId || (this.db.getActiveBusiness ? this.db.getActiveBusiness().id : 'weddingarts'),
      hasToken: Boolean(token),
      botToken: maskToken ? masked : token,
      status: { ...this.tgStatus }
    };
  }

  setTelegramMessageHandler(fn) {
    this._tgMessageHandler = fn;
  }

  async configureTelegram({ botToken, enabled, businessId }) {
    if (!this.db.data.telegramConfig) this.db.data.telegramConfig = {};
    const cur = this.db.data.telegramConfig;
    if (typeof botToken === 'string' && botToken.trim() && !botToken.includes('...')) {
      cur.botToken = botToken.trim();
    }
    if (businessId) cur.businessId = String(businessId).trim();
    if (enabled !== undefined) cur.enabled = Boolean(enabled);
    this.db.save();

    if (cur.enabled && (cur.botToken || process.env.TELEGRAM_BOT_TOKEN)) {
      await this.startTelegramBridge();
    } else {
      this.stopTelegramBridge();
    }
    return this.getTelegramConfig(true);
  }

  async startTelegramBridge() {
    this.stopTelegramBridge();
    const cfg = this.getTelegramConfig(false);
    if (!cfg.botToken) {
      this.tgStatus.lastError = 'Telegram Bot Token is not configured.';
      return false;
    }
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${cfg.botToken}/getMe`, {
        signal: AbortSignal.timeout(8000)
      });
      const me = await meRes.json();
      if (!me.ok || !me.result) {
        this.tgStatus.connected = false;
        this.tgStatus.lastError = me.description || 'Invalid Telegram Bot Token';
        this.raiseIncident('telegram_error', 'Telegram Bot Auth Failed', 'warn', this.tgStatus.lastError, 'Customer Support');
        return false;
      }
      this.tgStatus.connected = true;
      this.tgStatus.botUsername = me.result.username;
      this.tgStatus.botName = me.result.first_name;
      this.tgStatus.lastError = null;
      this.resolveIncident('telegram_error');
      this.tgPolling = true;
      console.log(`[telegram] ✅ Connected as @${me.result.username} (${me.result.first_name})`);
      this._pollTelegramLoop(cfg.botToken, cfg.businessId);
      return true;
    } catch (e) {
      this.tgStatus.connected = false;
      this.tgStatus.lastError = e.message;
      return false;
    }
  }

  stopTelegramBridge() {
    this.tgPolling = false;
    if (this.tgAbort) {
      try { this.tgAbort.abort(); } catch (_) {}
      this.tgAbort = null;
    }
    this.tgStatus.connected = false;
  }

  async sendTelegramMessage(botToken, chatId, text) {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text || '').slice(0, 4000) }),
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json();
    if (data.ok) this.tgStatus.messagesOut += 1;
    return data;
  }

  async _pollTelegramLoop(botToken, businessId) {
    while (this.tgPolling) {
      try {
        this.tgAbort = new AbortController();
        const url = `https://api.telegram.org/bot${botToken}/getUpdates?timeout=20&offset=${this.tgOffset}`;
        const res = await fetch(url, { signal: this.tgAbort.signal });
        const data = await res.json();
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            this.tgOffset = Math.max(this.tgOffset, (upd.update_id || 0) + 1);
            const msg = upd.message;
            if (!msg || !msg.text || !msg.chat) continue;
            this.tgStatus.messagesIn += 1;
            const chatId = msg.chat.id;
            const senderName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'Telegram User';
            if (typeof this._tgMessageHandler === 'function') {
              try {
                const reply = await this._tgMessageHandler({
                  chatId,
                  senderName,
                  text: msg.text,
                  businessId
                });
                if (reply) {
                  await this.sendTelegramMessage(botToken, chatId, reply);
                }
              } catch (handlerErr) {
                console.warn('[telegram] Handler error:', handlerErr.message);
              }
            }
          }
        }
      } catch (err) {
        if (!this.tgPolling) break;
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }
}

module.exports = { ControlRoomEngine };
