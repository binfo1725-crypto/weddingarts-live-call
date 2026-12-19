// ─── Production Observability & Health Probe Routes ──────────────────────────
function registerHealthRoutes(app, { db, sessions, waEngine, requireAdminAuth }) {
  app.all(['/ping', '/keepalive'], (req, res) => {
    res.status(200).type('text/plain').send('PONG');
  });

  app.get('/health', (req, res) => {
    if (!db.isMongoConnected) {
      db.initMongo().catch(() => {});
    }
    const activeBiz = db.getActiveBusiness();
    const mem = process.memoryUsage();
    const waHealth = (waEngine && typeof waEngine.getHealthMetrics === 'function')
      ? waEngine.getHealthMetrics()
      : null;
    res.json({
      status: 'ok',
      version: process.env.RENDER_GIT_COMMIT ? String(process.env.RENDER_GIT_COMMIT).slice(0, 7) : 'local',
      uptimeSeconds: Math.floor(process.uptime()),
      rssMb: Math.round(mem.rss / 1024 / 1024),
      database: db.isMongoConnected ? 'MongoDB Atlas (Connected)' : (db.mongoError ? `Local JSON (Atlas Error: ${db.mongoError})` : 'MongoDB Atlas (Connecting...)'),
      activeBusiness: activeBiz.name,
      sessions: sessions.size,
      datasetChars: (activeBiz.dataset || '').length,
      ...(waHealth ? { waHealth } : {}),
      time: new Date().toISOString()
    });
  });

  app.get('/health/ready', (req, res) => {
    res.status(200).json({
      ready: true,
      database: db.isMongoConnected ? 'MongoDB Atlas Connected' : 'Local JSON Fallback',
      stores: (db.data.businesses || []).length
    });
  });

  app.get('/health/live', (req, res) => {
    res.status(200).json({ live: true, uptime: Math.floor(process.uptime()) });
  });

  const metricsAuth = typeof requireAdminAuth === 'function'
    ? requireAdminAuth
    : (_req, res) => res.status(401).json({ ok: false, error: 'Admin authentication required' });

  app.get('/api/metrics', metricsAuth, (req, res) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      memory: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024)
      },
      database: {
        connected: db.isMongoConnected,
        ordersCount: (db.data.orders || []).length,
        productsCount: (db.data.products || []).length,
        storesCount: (db.data.businesses || []).length
      },
      whatsapp: (waEngine && typeof waEngine.getHealthMetrics === 'function')
        ? waEngine.getHealthMetrics()
        : {
            totalAccounts: waEngine && waEngine.sessions ? waEngine.sessions.size : 0,
            connectedAccounts: waEngine && waEngine.sessions ? Array.from(waEngine.sessions.values()).filter(s => s.connected).length : 0
          },
      activeVoiceSessions: sessions.size,
      timestamp: new Date().toISOString()
    });
  });
}

module.exports = { registerHealthRoutes };
