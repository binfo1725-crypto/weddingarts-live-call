// ─── Next-Gen Autonomous AI Suite Routes (Features 1–6) ───────────────────────
const crypto = require('crypto');
const {
  ensureNextGenCollections,
  captureHumanReplyLearning,
  computeChatIntentRadar,
  detectVoiceEmotion,
  runMultiAgentDebate,
  scanCompetitorMonitor,
  evaluateWorkflowsForEvent,
  assertPublicHttpUrl
} = require('../nextGenAi.js');

function registerNextGenAiRoutes(app, {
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
}) {
  const belongsToBiz = (record, bId) => {
    if (!record) return false;
    if (record.businessId) return record.businessId === bId;
    return bId === 'weddingarts';
  };

  // ─── #1 SELF-HEALING AI KNOWLEDGE ENGINE ────────────────────────────────────
  app.get('/api/nextgen/knowledge-queue', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const items = db.data.learnedKnowledgeQueue.filter(k => belongsToBiz(k, bId));
    const pendingCount = items.filter(k => k.status === 'pending').length;
    res.json({ ok: true, pendingCount, items });
  });

  app.post('/api/nextgen/knowledge-queue', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const { question, answer, customerPhone = '' } = req.body || {};
    if (!question || !answer) {
      return res.status(400).json({ ok: false, error: 'Both question and answer are required.' });
    }
    const entry = captureHumanReplyLearning(db, {
      businessId: bId,
      customerPhone,
      customerQuestion: question,
      staffReply: answer,
      staffActor: 'Manual Entry'
    });
    if (!entry) {
      return res.status(400).json({ ok: false, error: 'Entry too short or already exists in dataset.' });
    }
    res.json({ ok: true, item: entry });
  });

  app.post('/api/nextgen/knowledge-queue/:id/approve', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const item = db.data.learnedKnowledgeQueue.find(k => k.id === req.params.id && belongsToBiz(k, bId));
    if (!item) return res.status(404).json({ ok: false, error: 'Knowledge item not found.' });

    const biz = db.getBusiness(bId) || db.getActiveBusiness();
    const curDs = String(biz.dataset || '').trim();
    const snippet = item.formattedEntry || `Q: ${item.question}\nA: ${item.answer}`;

    if (item.status !== 'approved') {
      const header = '--- LEARNED KNOWLEDGE (AUTO-HEALED FROM STAFF REPLIES) ---';
      biz.dataset = curDs
        ? (curDs.includes(header) ? `${curDs}\n\n${snippet}` : `${curDs}\n\n${header}\n${snippet}`)
        : `${header}\n${snippet}`;
      db.saveBusiness(biz);
      if (typeof syncBusinessDatasetToSessions === 'function') {
        syncBusinessDatasetToSessions(biz.id, biz.dataset);
      }
      item.status = 'approved';
      item.approvedAt = new Date().toISOString();
      db.save();
    }

    res.json({ ok: true, item, datasetChars: (biz.dataset || '').length });
  });

  app.delete('/api/nextgen/knowledge-queue/:id', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const idx = db.data.learnedKnowledgeQueue.findIndex(k => k.id === req.params.id && belongsToBiz(k, bId));
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Knowledge item not found.' });
    db.data.learnedKnowledgeQueue.splice(idx, 1);
    db.save();
    res.json({ ok: true });
  });

  // ─── #2 PREDICTIVE CHURN & BUY-INTENT RADAR ────────────────────────────────
  app.get('/api/nextgen/intent-radar', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const chats = (db.getChats ? db.getChats(bId) : []) || [];
    const leads = chats.map(c => {
      const mem = buildCustomerMemoryProfile ? buildCustomerMemoryProfile(db, bId, c.customerPhone || c.id, c) : null;
      return computeChatIntentRadar(c, mem);
    }).sort((a, b) => b.buyProbability - a.buyProbability);

    const closingNow = leads.filter(l => l.buyProbability >= 80).length;
    const highChurnRisk = leads.filter(l => l.churnRisk === 'HIGH').length;
    const avgBuyIntent = leads.length
      ? Math.round(leads.reduce((s, l) => s + l.buyProbability, 0) / leads.length)
      : 0;

    res.json({
      ok: true,
      summary: { totalChats: leads.length, closingNow, highChurnRisk, avgBuyIntent },
      leads: leads.slice(0, 50)
    });
  });

  app.post('/api/nextgen/intent-radar/:phone/nudge', requireSessionAuth, async (req, res) => {
    try {
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const phone = String(req.params.phone || '').trim();
      const chat = db.getChat(phone, bId);
      if (!chat) return res.status(404).json({ ok: false, error: 'Chat not found.' });
      if (chat.businessId && chat.businessId !== bId) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
      }

      const biz = db.getBusiness(bId) || db.getActiveBusiness();
      const radar = computeChatIntentRadar(chat, buildCustomerMemoryProfile ? buildCustomerMemoryProfile(db, bId, phone, chat) : null);
      const msgs = Array.isArray(chat.messages) ? chat.messages : [];
      const lang = LanguageDetectionEngine
        ? LanguageDetectionEngine.detectLanguage('', msgs.map(m => ({ role: m.sender === 'customer' ? 'user' : 'model', parts: [{ text: m.text || '' }] })))
        : 'Singlish';

      let message = req.body && req.body.customMessage ? String(req.body.customMessage).trim() : '';
      if (!message) {
        if (lang === 'English') {
          message = radar.churnRisk === 'HIGH'
            ? `Hi ${chat.customerName || 'there'}! Checking in from *${biz.name}* 😊 Would you like us to reserve your order or help with any questions today?`
            : `Hi ${chat.customerName || 'there'}! Everything is ready for your order at *${biz.name}* ✨ Reply *Confirm* anytime and we will prioritize your request!`;
        } else if (lang === 'Sinhala') {
          message = radar.churnRisk === 'HIGH'
            ? `ආයුබෝවන්! *${biz.name}* වෙතින් ඔබට විශේෂ පණිවිඩයක් 😊 ඔබ විමසූ විස්තර පිළිබඳව තවත් යමක් දැනගැනීමට හෝ ඇණවුම වෙන් කරගැනීමට අවශ්‍ය නම් අපට දන්වන්න!`
            : `ආයුබෝවන්! *${biz.name}* හි ඔබගේ ඇණවුම සූදානම් ✨ ඉක්මනින් තහවුරු කරගැනීමට අවශ්‍ය විස්තර එවන්න!`;
        } else {
          message = radar.churnRisk === 'HIGH'
            ? `Ayubowan! *${biz.name}* eken podi mathak kirimak 😊 Oya ahapu details gana thawa monawada danaganna one? Reserve karaganna oneda kiyanna!`
            : `Ayubowan! *${biz.name}* eke oyage order eka danma confirm karaganna puluwan ✨ Adama ready karala dennada?`;
        }
      }

      let delivered = false;
      if (waEngine && typeof waEngine.sendTextMessage === 'function') {
        const targetJid = chat.remoteJid || phone;
        const targetAcc = chat.accountId || ('wa_' + bId);
        const sendRes = await waEngine.sendTextMessage(targetJid, message, targetAcc, { businessId: bId }).catch(() => null);
        delivered = Boolean(sendRes && sendRes.ok);
      }
      db.addChatMessage(phone, 'ai', message, chat.customerName || 'Customer', phone, bId, {
        accountId: chat.accountId || 'default',
        remoteJid: chat.remoteJid || phone
      });
      res.json({ ok: true, delivered, message, lang, buyProbability: radar.buyProbability });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ─── #3 EMOTION-AWARE LIVE VOICE AGENT STUDIO ──────────────────────────────
  app.get('/api/nextgen/voice-studio', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const logs = db.data.voiceStudioLogs.filter(v => belongsToBiz(v, bId));
    const breakdown = { neutral: 0, happy: 0, hurried: 0, frustrated: 0 };
    for (const l of logs) {
      const k = l.emotion || 'neutral';
      if (breakdown[k] !== undefined) breakdown[k]++;
    }
    res.json({
      ok: true,
      config: { adaptiveEmotion: true, bargeInEnabled: true, autoPostCallWhatsapp: true },
      emotionBreakdown: breakdown,
      logs: logs.slice(0, 30)
    });
  });

  app.post('/api/nextgen/voice-studio/postcall', requireSessionAuth, async (req, res) => {
    try {
      ensureNextGenCollections(db);
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const biz = db.getBusiness(bId) || db.getActiveBusiness();
      const { customerPhone, customerName = 'Customer', transcript = '', detectedOrderSummary = '', paymentLink = '' } = req.body || {};
      if (!customerPhone) {
        return res.status(400).json({ ok: false, error: 'customerPhone is required.' });
      }
      const emo = detectVoiceEmotion(transcript);
      const summaryMsg = `🎙️ *${biz.name} — Live Voice Call Summary*\n\nThank you for speaking with us, ${customerName}!` +
        (detectedOrderSummary ? `\n📦 *Items Discussed:* ${detectedOrderSummary}` : '') +
        (paymentLink ? `\n💳 *Quick Payment Link:* ${paymentLink}` : '') +
        `\n\nReply here anytime if you need assistance! 😊`;

      let delivered = false;
      if (waEngine && typeof waEngine.sendTextMessage === 'function') {
        const sendRes = await waEngine.sendTextMessage(customerPhone, summaryMsg, 'wa_' + bId, { businessId: bId }).catch(() => null);
        delivered = Boolean(sendRes && sendRes.ok);
      }

      const logEntry = {
        id: 'vs_' + crypto.randomBytes(4).toString('hex'),
        businessId: bId,
        customerPhone: String(customerPhone),
        customerName: String(customerName),
        emotion: emo.emotion,
        emotionLabel: emo.label,
        summarySent: summaryMsg,
        whatsappDelivered: delivered,
        createdAt: new Date().toISOString()
      };
      db.data.voiceStudioLogs.unshift(logEntry);
      if (db.data.voiceStudioLogs.length > 50) {
        db.data.voiceStudioLogs = db.data.voiceStudioLogs.slice(0, 50);
      }
      db.save();
      res.json({ ok: true, log: logEntry, delivered });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ─── #4 LIVE MULTI-AGENT DEBATE & RED-TEAM ARENA ──────────────────────────
  app.get('/api/nextgen/debate/logs', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const logs = db.data.agentDebateLogs.filter(d => belongsToBiz(d, bId));
    res.json({ ok: true, logs: logs.slice(0, 30) });
  });

  app.post('/api/nextgen/debate/run', requireSessionAuth, async (req, res) => {
    try {
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const { message, lang } = req.body || {};
      if (!message || !String(message).trim()) {
        return res.status(400).json({ ok: false, error: 'Customer message is required for debate.' });
      }
      const detectedLang = lang && lang !== 'auto'
        ? lang
        : (LanguageDetectionEngine ? LanguageDetectionEngine.detectLanguage(message, []) : 'Singlish');

      const debate = await runMultiAgentDebate({
        db,
        businessId: bId,
        customerMessage: String(message).trim(),
        detectedLang,
        getOrderedKeys,
        GEMINI_API_BASE,
        GEMINI_TEXT_MODELS,
        retrieveRelevantDatasetChunks
      });
      res.json({ ok: true, debate });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ─── #5 AUTONOMOUS COMPETITOR PRICE MONITOR ────────────────────────────────
  app.get('/api/nextgen/competitors', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const monitors = db.data.competitorMonitors.filter(m => belongsToBiz(m, bId));
    res.json({ ok: true, monitors });
  });

  app.post('/api/nextgen/competitors', requireSessionAuth, async (req, res) => {
    try {
      ensureNextGenCollections(db);
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const { name, url, ourPriceLkr = 0 } = req.body || {};
      if (!name || !url) {
        return res.status(400).json({ ok: false, error: 'Competitor name and URL are required.' });
      }
      const safeUrl = await assertPublicHttpUrl(url);
      const monitor = {
        id: 'cmp_' + crypto.randomBytes(4).toString('hex'),
        businessId: bId,
        name: String(name).trim().slice(0, 80),
        url: safeUrl,
        ourPriceLkr: Math.max(0, Number(ourPriceLkr) || 0),
        lastLowestPrice: null,
        lastScan: null,
        createdAt: new Date().toISOString()
      };
      db.data.competitorMonitors.unshift(monitor);
      db.save();
      res.json({ ok: true, monitor });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/nextgen/competitors/:id/scan', requireSessionAuth, async (req, res) => {
    try {
      ensureNextGenCollections(db);
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const monitor = db.data.competitorMonitors.find(m => m.id === req.params.id && belongsToBiz(m, bId));
      if (!monitor) return res.status(404).json({ ok: false, error: 'Monitor not found.' });

      const ourProds = db.getProducts ? db.getProducts(bId) : [];
      const scanResult = await scanCompetitorMonitor(monitor, ourProds);
      monitor.lastScan = scanResult;
      if (scanResult.lowestPrice) {
        monitor.lastLowestPrice = scanResult.lowestPrice;
      }
      db.save();
      res.json({ ok: true, monitor, scanResult });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/nextgen/competitors/:id', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const idx = db.data.competitorMonitors.findIndex(m => m.id === req.params.id && belongsToBiz(m, bId));
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Monitor not found.' });
    db.data.competitorMonitors.splice(idx, 1);
    db.save();
    res.json({ ok: true });
  });

  // ─── #6 VISUAL NO-CODE AI WORKFLOW BUILDER ──────────────────────────────────
  app.get('/api/nextgen/workflows', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const workflows = db.data.aiWorkflows.filter(w => belongsToBiz(w, bId));
    res.json({ ok: true, workflows });
  });

  app.post('/api/nextgen/workflows', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const { name, trigger, condition = 'always', conditionValue = '', action, actionValue = '' } = req.body || {};
    if (!name || !trigger || !action) {
      return res.status(400).json({ ok: false, error: 'name, trigger, and action are required.' });
    }
    const wf = {
      id: 'wf_' + crypto.randomBytes(4).toString('hex'),
      businessId: bId,
      name: String(name).trim().slice(0, 80),
      trigger: String(trigger).trim(),
      condition: String(condition).trim(),
      conditionValue: String(conditionValue || '').trim().slice(0, 120),
      action: String(action).trim(),
      actionValue: String(actionValue || '').trim().slice(0, 300),
      active: true,
      runCount: 0,
      lastRunAt: null,
      createdAt: new Date().toISOString()
    };
    db.data.aiWorkflows.unshift(wf);
    db.save();
    res.json({ ok: true, workflow: wf });
  });

  app.patch('/api/nextgen/workflows/:id', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const wf = db.data.aiWorkflows.find(w => w.id === req.params.id && belongsToBiz(w, bId));
    if (!wf) return res.status(404).json({ ok: false, error: 'Workflow not found.' });
    const b = req.body || {};
    if (b.active !== undefined) wf.active = Boolean(b.active);
    if (b.name) wf.name = String(b.name).trim().slice(0, 80);
    if (b.trigger) wf.trigger = String(b.trigger).trim();
    if (b.condition) wf.condition = String(b.condition).trim();
    if (b.conditionValue !== undefined) wf.conditionValue = String(b.conditionValue).trim().slice(0, 120);
    if (b.action) wf.action = String(b.action).trim();
    if (b.actionValue !== undefined) wf.actionValue = String(b.actionValue).trim().slice(0, 300);
    wf.updatedAt = new Date().toISOString();
    db.save();
    res.json({ ok: true, workflow: wf });
  });

  app.post('/api/nextgen/workflows/:id/test', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const wf = db.data.aiWorkflows.find(w => w.id === req.params.id && belongsToBiz(w, bId));
    if (!wf) return res.status(404).json({ ok: false, error: 'Workflow not found.' });

    const { text = 'mewaye price eka kiyada? urgent ganna one', intentScore = 88, detectedLang = 'Singlish', isVip = false } = req.body || {};
    const actions = evaluateWorkflowsForEvent(db, {
      businessId: bId,
      trigger: wf.trigger,
      text,
      detectedLang,
      intentScore,
      isVip,
      customerPhone: '94770000000'
    }).filter(a => a.workflowId === wf.id);

    res.json({ ok: true, matched: actions.length > 0, actions, workflow: wf });
  });

  app.delete('/api/nextgen/workflows/:id', requireSessionAuth, (req, res) => {
    ensureNextGenCollections(db);
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
    const idx = db.data.aiWorkflows.findIndex(w => w.id === req.params.id && belongsToBiz(w, bId));
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Workflow not found.' });
    db.data.aiWorkflows.splice(idx, 1);
    db.save();
    res.json({ ok: true });
  });
}

module.exports = { registerNextGenAiRoutes };
