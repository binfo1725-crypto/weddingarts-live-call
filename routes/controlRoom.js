// ─── Control Room Routes (Boot Health, Incidents, Energy, Brains, Compact, Telegram) ─
function registerControlRoomRoutes(app, {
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
}) {
  app.get('/api/control-room/status', requireSessionAuth, (req, res) => {
    const bId = resolveReqBusinessId(req) || (!isTenantReq(req) ? db.getActiveBusiness().id : null);
    const biz = (bId && db.getBusiness(bId)) || db.getActiveBusiness();
    const settings = (biz && db.getTenantSettings(biz.id)) || db.getSettings();
    const hasGeminiKey = getOrderedKeys([
      ...((settings && Array.isArray(settings.geminiApiKeys)) ? settings.geminiApiKeys : []),
      settings && settings.geminiApiKey,
      ...((biz && Array.isArray(biz.geminiApiKeys)) ? biz.geminiApiKeys : []),
      biz && biz.geminiApiKey
    ].filter(Boolean)).length > 0;
    const waAccounts = waEngine && typeof waEngine.getAccounts === 'function' ? waEngine.getAccounts(bId) : [];
    const hasMetaCloud = Boolean(settings?.metaCloudApi?.enabled && settings?.metaCloudApi?.phoneNumberId && settings?.metaCloudApi?.token);
    const waConnectedCount = waAccounts.filter(a => a.connected).length + (hasMetaCloud ? 1 : 0);
    const fleet = agentFleet.getFleet();
    const activeAgentsCount = fleet.filter(a => a.active).length;
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    if (!hasGeminiKey) {
      controlRoom.raiseIncident('gemini_key_missing', 'Gemini API Key Missing', 'critical', 'Configure a valid Gemini API key in AI Settings or Render ENV.', 'Intelligence & Supervision');
    } else {
      controlRoom.resolveIncident('gemini_key_missing');
    }
    if (memMb > 480) {
      controlRoom.raiseIncident('memory_pressure', 'High Memory Pressure', 'warn', `Server RSS memory at ${memMb} MB`, 'Intelligence & Supervision');
    } else {
      controlRoom.resolveIncident('memory_pressure');
    }

    const tgCfg = controlRoom.getTelegramConfig(true);
    const activeModelLabel = (() => {
      const m = controlRoom.getBrainConfig(false).primaryGeminiModel || 'auto';
      return m === 'auto' ? 'Gemini 2.5 Flash (Auto)' : m;
    })();
    res.json({
      ok: true,
      bootChecks: [
        { id: 'mongo', label: 'Database', ok: true, detail: db.isMongoConnected ? 'MongoDB Atlas Live' : 'Local JSON Active' },
        { id: 'gemini', label: 'Primary Brain', ok: hasGeminiKey, detail: hasGeminiKey ? `${activeModelLabel} Armed` : 'API Key Missing' },
        { id: 'whatsapp', label: 'WhatsApp Lines', ok: waConnectedCount > 0, detail: `${waConnectedCount}/${waAccounts.length} Connected` },
        { id: 'agents', label: '20 AI Agents', ok: activeAgentsCount > 0, detail: `${activeAgentsCount}/${fleet.length} Active (${agentFleet.getOperatingMode().toUpperCase()})` },
        { id: 'telegram', label: 'Telegram Bot', ok: Boolean(tgCfg.status && tgCfg.status.connected), detail: tgCfg.status?.connected ? `@${tgCfg.status.botUsername}` : 'Standby' }
      ],
      incidents: controlRoom.getActiveIncidents(),
      energy: controlRoom.getEnergyMetrics(),
      brainConfig: controlRoom.getBrainConfig(true),
      context: controlRoom.computeContextLifePoints(sessions),
      telegram: tgCfg,
      memoryMb: memMb,
      uptimeSeconds: Math.floor(process.uptime())
    });
  });

  app.post('/api/control-room/incidents/:code/resolve', requireAdminAuth, (req, res) => {
    const resolved = controlRoom.resolveIncident(req.params.code);
    res.json({ ok: true, resolved, incidents: controlRoom.getActiveIncidents() });
  });

  app.post('/api/control-room/incidents/test', requireAdminAuth, (req, res) => {
    const { code, title, severity, detail, sector } = req.body || {};
    const inc = controlRoom.raiseIncident(
      code || 'test_alert',
      title || 'Simulated Diagnostic Alert',
      severity || 'warn',
      detail || 'Triggered from Control Room diagnostic panel.',
      sector || 'Intelligence & Supervision'
    );
    res.json({ ok: true, incident: inc, incidents: controlRoom.getActiveIncidents() });
  });

  app.post('/api/control-room/brain', requireAdminAuth, (req, res) => {
    const updated = controlRoom.saveBrainConfig(req.body || {});
    res.json({ ok: true, brainConfig: updated });
  });

  app.post('/api/control-room/compact', requireSessionAuth, (req, res) => {
    const callerBizId = isTenantReq(req) ? resolveReqBusinessId(req) : null;
    let scopedSessions = sessions;
    if (callerBizId && sessions && typeof sessions.entries === 'function') {
      scopedSessions = new Map();
      for (const [k, v] of sessions.entries()) {
        if (v && v.businessId === callerBizId) scopedSessions.set(k, v);
      }
    }
    const compacted = controlRoom.compactAllSessions(scopedSessions);
    res.json({ ok: true, compactedSessions: compacted, context: controlRoom.computeContextLifePoints(scopedSessions) });
  });

  app.get('/api/telegram/status', requireSessionAuth, (req, res) => {
    if (isTenantReq(req)) {
      const bId = resolveReqBusinessId(req);
      const tg = controlRoom.getTelegramConfig(true);
      const owned = tg && tg.businessId === bId;
      return res.json({ ok: true, telegram: owned ? tg : { enabled: false, running: false, hasToken: false } });
    }
    res.json({ ok: true, telegram: controlRoom.getTelegramConfig(true) });
  });

  app.post('/api/telegram/config', requireAdminAuth, async (req, res) => {
    try {
      const bId = req.body.businessId || resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const cfg = await controlRoom.configureTelegram({
        botToken: req.body.botToken,
        enabled: req.body.enabled,
        businessId: bId
      });
      res.json({ ok: true, telegram: cfg });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerControlRoomRoutes };
