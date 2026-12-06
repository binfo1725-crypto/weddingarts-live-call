// ─── Autonomous 20-Agent Enterprise Fleet & Live SSE Stream Routes ───────────
function registerAgentRoutes(app, { agentFleet, controlRoom, sessions, requireSessionAuth, requireAdminAuth }) {
  app.get('/api/agents', requireSessionAuth, (req, res) => {
    const fleet = agentFleet.getFleet();
    const mode = agentFleet.getOperatingMode();
    const departments = {};
    fleet.forEach(a => {
      departments[a.dept] = (departments[a.dept] || 0) + 1;
    });
    const activeCount = fleet.filter(a => a.active).length;
    res.json({
      ok: true,
      totalAgents: fleet.length,
      activeAgents: activeCount,
      mode,
      departments,
      agents: fleet
    });
  });

  app.post('/api/agents/:id/toggle', requireAdminAuth, (req, res) => {
    const { active } = req.body;
    const updated = agentFleet.toggleAgent(req.params.id, active);
    if (!updated) return res.status(404).json({ ok: false, error: 'Agent not found' });
    res.json({ ok: true, agent: updated });
  });

  app.post('/api/agents/mode', requireAdminAuth, (req, res) => {
    const { mode } = req.body;
    const currentMode = agentFleet.setOperatingMode(mode);
    res.json({ ok: true, mode: currentMode });
  });

  app.get('/api/agents/decisions', requireSessionAuth, (req, res) => {
    const limit = parseInt(req.query.limit, 10) || 30;
    const telemetry = agentFleet.getLiveTelemetry(limit);
    res.json({ ok: true, ...telemetry });
  });

  app.get('/api/agents/stream', requireSessionAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const sendEvent = (eventName, payload) => {
      try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (_) {}
    };

    sendEvent('snapshot', {
      ...agentFleet.getLiveTelemetry(30),
      incidents: controlRoom.getActiveIncidents(),
      energy: controlRoom.getEnergyMetrics(),
      context: controlRoom.computeContextLifePoints(sessions)
    });

    const onDecision = (payload) => sendEvent('decision', {
      ...payload,
      context: controlRoom.computeContextLifePoints(sessions)
    });
    const onIncident = (payload) => sendEvent('incident', payload);
    const onEnergy = (payload) => sendEvent('energy', payload);
    agentFleet.events.on('decision', onDecision);
    controlRoom.events.on('incident', onIncident);
    controlRoom.events.on('energy', onEnergy);

    const heartbeat = setInterval(() => {
      try { res.write(': keepalive\n\n'); } catch (_) {}
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      agentFleet.events.off('decision', onDecision);
      controlRoom.events.off('incident', onIncident);
      controlRoom.events.off('energy', onEnergy);
    });
  });

  app.post(['/api/agents/dispatch-test', '/api/agents/test-route'], requireSessionAuth, (req, res) => {
    const { text, phone } = req.body || {};
    const agent = agentFleet.resolveBestAgent(text, { phone });
    const decision = agentFleet.recordDecision(
      agent.id,
      phone || 'Preview Test',
      `Dispatched to ${agent.name} (${agent.title})`,
      `Intent detected for ${agent.dept}. Action directive activated: ${agent.directive.slice(0, 80)}...`
    );
    res.json({ ok: true, agent, decision });
  });
}

module.exports = { registerAgentRoutes };
