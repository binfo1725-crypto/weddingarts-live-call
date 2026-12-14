// ─── Live Multi-Agent Co-Pilot (3 Tones) & White-Label Agency / Reseller Routes ─
const crypto = require('crypto');

function escapeHtmlBasic(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function registerCopilotAgencyRoutes(app, {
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
}) {
  // ─── #4 LIVE MULTI-AGENT CO-PILOT (HUMAN-IN-THE-LOOP 3-TONE WHISPER) ────────
  app.post('/api/copilot/suggest', requireSessionAuth, async (req, res) => {
    try {
      const { chatId, draftText = '' } = req.body || {};
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness().id;
      const activeBiz = db.getBusiness(bId) || db.getActiveBusiness();
      const settings = (activeBiz && db.getTenantSettings(activeBiz.id)) || db.getSettings();
      const chat = chatId ? db.getChat(chatId, bId) : null;
      if (chatId && !chat) {
        return res.status(404).json({ ok: false, error: 'Chat not found for this store.' });
      }
      if (chat && chat.businessId && chat.businessId !== bId) {
        return res.status(403).json({ ok: false, error: 'Forbidden: Cross-tenant chat access denied.' });
      }
      const messages = Array.isArray(chat?.messages) ? chat.messages : [];
      const recentMsgs = messages.slice(-8);
      const lastCustomerMsg = [...recentMsgs].reverse().find(m => m.sender === 'customer');
      const queryText = (lastCustomerMsg && lastCustomerMsg.text) || draftText || 'Customer inquiry';

      const historyForLang = recentMsgs.map(m => ({
        role: m.sender === 'customer' ? 'user' : 'model',
        parts: [{ text: m.text || '' }]
      }));
      const detectedLang = LanguageDetectionEngine.detectLanguage(queryText, historyForLang);

      const memoryProfile = chat?.customerPhone
        ? buildCustomerMemoryProfile(db, activeBiz.id, chat.customerPhone, chat)
        : null;
      const memoryBlock = buildCustomerMemoryPromptBlock(memoryProfile, true);
      const datasetSnippet = retrieveRelevantDatasetChunks(activeBiz.dataset || '', queryText, 12000);
      const bestAgent = agentFleet ? agentFleet.resolveBestAgent(queryText, { phone: chat?.customerPhone || '' }) : null;

      const transcript = recentMsgs
        .map(m => `${m.sender === 'customer' ? 'Customer' : 'Agent'}: ${String(m.text || '').slice(0, 300)}`)
        .join('\n');

      const systemPrompt = `You are the OmniSix Live Human-in-the-Loop Sales Co-Pilot for "${activeBiz.name || 'Store'}".
Your job is to whisper 3 ready-to-send WhatsApp reply drafts to a human staff member.

STRICT RULES:
1. Reply 100% in the customer's EXACT language and script: ${detectedLang}.
   - If Singlish -> natural Sri Lankan Singlish in Latin letters (ZERO Sinhala Unicode).
   - If Sinhala -> natural polite Sinhala Unicode script.
   - If English -> clear professional English.
   - If Tamil -> Tamil script; if Tanglish -> Latin Tamil.
2. Quote ONLY accurate prices/facts from the OFFICIAL DATASET below.
3. Return STRICT VALID JSON ONLY (no markdown fences) with this exact shape:
{
  "friendly": "Warm, polite, empathetic WhatsApp reply (2-4 lines)",
  "executive": "Crisp, prestigious, direct executive reply (2-3 lines)",
  "closer": "High-conversion sales closer reply with clear next step / CTA (2-4 lines)"
}

--- OFFICIAL DATASET ---
${datasetSnippet || '(No dataset uploaded yet)'}
--- END DATASET ---
${memoryBlock}`;

      const userPrompt = `Recent Chat Transcript:\n${transcript || '(No prior messages)'}\n${draftText ? `\nStaff Rough Note/Draft to incorporate: "${draftText}"\n` : ''}\nGenerate the 3 JSON tone drafts now in ${detectedLang}:`;

      const keys = getOrderedKeys([
        ...((settings && Array.isArray(settings.geminiApiKeys)) ? settings.geminiApiKeys : []),
        settings && settings.geminiApiKey,
        ...((activeBiz && Array.isArray(activeBiz.geminiApiKeys)) ? activeBiz.geminiApiKeys : []),
        activeBiz && activeBiz.geminiApiKey
      ].filter(Boolean));
      let parsed = null;
      let usedModel = null;

      for (const model of (GEMINI_TEXT_MODELS || ['gemini-3.8-flash', 'gemini-3.5-flash-lite'])) {
        if (parsed) break;
        for (const key of keys) {
          try {
            const url = `${GEMINI_API_BASE || 'https://generativelanguage.googleapis.com'}/v1beta/models/${model}:generateContent`;
            const bodyObj = {
              systemInstruction: { role: 'system', parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0.65,
                maxOutputTokens: 1200,
                responseMimeType: 'application/json'
              }
            };
            if (/-flash/i.test(model)) {
              bodyObj.generationConfig.thinkingConfig = { thinkingBudget: 0 };
            }
            let r = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
              body: JSON.stringify(bodyObj),
              signal: AbortSignal.timeout(12000)
            });
            let d = await r.json();
            if (d.error && d.error.code === 400 && bodyObj.generationConfig.thinkingConfig) {
              delete bodyObj.generationConfig.thinkingConfig;
              r = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify(bodyObj),
                signal: AbortSignal.timeout(12000)
              });
              d = await r.json();
            }
            if (d.error) {
              if (d.error.code === 404 || d.error.status === 'NOT_FOUND') break;
              continue;
            }
            const rawText = (d?.candidates?.[0]?.content?.parts || [])
              .filter(p => p && !p.thought && typeof p.text === 'string')
              .map(p => p.text)
              .join('')
              .trim();
            if (rawText) {
              const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
              const obj = JSON.parse(cleaned);
              if (obj && (obj.friendly || obj.executive || obj.closer)) {
                parsed = obj;
                usedModel = model;
                if (controlRoom) {
                  controlRoom.recordAiUsage({ model, promptChars: systemPrompt.length + userPrompt.length, replyChars: rawText.length, latencyMs: 0, ok: true, provider: 'gemini' });
                }
                break;
              }
            }
          } catch (_) {}
        }
      }

      // Smart language-matched fallback if Gemini is offline
      if (!parsed) {
        const sName = activeBiz.name || 'Our Store';
        if (detectedLang === 'English') {
          parsed = {
            friendly: `Hi! Thank you for reaching out to ${sName} 😊 How can I help you with this today?`,
            executive: `Hello from ${sName}. Please share your exact requirement so we can assist you promptly.`,
            closer: `Hi! We have this ready for you at ${sName} ✨ Would you like to confirm and get started right away?`
          };
        } else if (detectedLang === 'Singlish') {
          parsed = {
            friendly: `Ayubowan! ${sName} ekka sambanda unata bohomathma sthuthi 😊 Oyata me gana thawa monawada danaganna one?`,
            executive: `Hello! ${sName} wethin oyata ikmanata udaw karanna puluwan. Karunakara oyage wisthara ewanna.`,
            closer: `Meka danma confirm karaganna puluwan ✨ Oyata adama patan ganna oneda? Kiyanna mama hadala dennam!`
          };
        } else {
          parsed = {
            friendly: `ආයුබෝවන්! ${sName} වෙත සම්බන්ධ වූවාට ස්තූතියි 😊 ඔබට මේ පිළිබඳව තවත් මොනවාද දැනගන්න අවශ්‍ය?`,
            executive: `${sName} වෙතින් සුබ දවසක්. ඔබගේ අවශ්‍යතාවය කෙටියෙන් දන්වන්න — අපි කඩිනමින් සහය දෙන්නම්.`,
            closer: `මෙය දැන්ම තහවුරු කරගන්න පුළුවන් ✨ අදම ආරම්භ කරන්න කැමතිද? විස්තර එවන්න අපි සූදානම් කරලා දෙන්නම්!`
          };
        }
      }

      const drafts = [
        { id: 'friendly', tone: 'Friendly', icon: '😊', color: '#10b981', text: String(parsed.friendly || '').trim() },
        { id: 'executive', tone: 'Executive', icon: '💼', color: '#38bdf8', text: String(parsed.executive || '').trim() },
        { id: 'closer', tone: 'Sales Closer', icon: '🔥', color: '#f59e0b', text: String(parsed.closer || '').trim() }
      ].filter(x => x.text);

      res.json({
        ok: true,
        detectedLang,
        model: usedModel || 'fallback',
        recommendedAgent: bestAgent ? { id: bestAgent.id, name: bestAgent.name, title: bestAgent.title } : null,
        drafts
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ─── #6 WHITE-LABEL AGENCY MODE & SUB-RESELLER PANEL ────────────────────────
  function getBranding() {
    const saved = (db.data && db.data.agencyBranding) || {};
    return {
      brandName: saved.brandName || 'OmniSix AI',
      tagline: saved.tagline || 'Executive Cloud AI Platform',
      logoUrl: saved.logoUrl || '',
      primaryColor: saved.primaryColor || '#10b981',
      accentColor: saved.accentColor || '#6366f1',
      customDomain: saved.customDomain || '',
      supportPhone: saved.supportPhone || '076 210 7801',
      supportEmail: saved.supportEmail || '',
      footerText: saved.footerText || '',
      hidePoweredBy: Boolean(saved.hidePoweredBy),
      updatedAt: saved.updatedAt || null
    };
  }

  function getResellers() {
    if (!db.data) return [];
    if (!Array.isArray(db.data.agencyResellers)) db.data.agencyResellers = [];
    return db.data.agencyResellers;
  }

  function computeResellerMetrics(reseller) {
    const allBiz = db.getAllBusinesses ? db.getAllBusinesses() : [];
    const assignedIds = Array.isArray(reseller.assignedBusinessIds) ? reseller.assignedBusinessIds : [];
    const assignedBiz = allBiz.filter(b => assignedIds.includes(b.id));
    const planPrices = { starter: 1900, pro: 2900, enterprise: 3500 };
    let grossMrrLkr = 0;
    let totalAiReplies = 0;
    for (const b of assignedBiz) {
      const plan = (b.subscriptionPlan || 'enterprise').toLowerCase();
      grossMrrLkr += planPrices[plan] || 2900;
      const q = db.checkAiQuota ? db.checkAiQuota(b.id) : { used: 0 };
      totalAiReplies += Number(q.used || 0);
    }
    const commissionPct = Math.max(0, Math.min(80, Number(reseller.commissionPct || 20)));
    const commissionLkr = Math.round(grossMrrLkr * (commissionPct / 100));
    const netPayableLkr = Math.max(0, grossMrrLkr - commissionLkr);
    return {
      assignedCount: assignedBiz.length,
      assignedNames: assignedBiz.map(b => b.name),
      seatLimit: Number(reseller.seatLimit || 10),
      grossMrrLkr,
      commissionPct,
      commissionLkr,
      netPayableLkr,
      totalAiReplies
    };
  }

  // Publicly readable so Admin & Portal auto-apply white-label branding on load
  app.get('/api/agency/branding', (req, res) => {
    res.json({ ok: true, branding: getBranding() });
  });

  app.post('/api/agency/branding', requireAdminAuth, (req, res) => {
    const b = req.body || {};
    const cur = getBranding();
    db.data.agencyBranding = {
      brandName: String(b.brandName !== undefined ? b.brandName : cur.brandName).trim().slice(0, 60) || 'OmniSix AI',
      tagline: String(b.tagline !== undefined ? b.tagline : cur.tagline).trim().slice(0, 120),
      logoUrl: String(b.logoUrl !== undefined ? b.logoUrl : cur.logoUrl).trim().slice(0, 500),
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(String(b.primaryColor || '').trim()) ? String(b.primaryColor).trim() : cur.primaryColor,
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(b.accentColor || '').trim()) ? String(b.accentColor).trim() : cur.accentColor,
      customDomain: String(b.customDomain !== undefined ? b.customDomain : cur.customDomain).trim().slice(0, 120),
      supportPhone: String(b.supportPhone !== undefined ? b.supportPhone : cur.supportPhone).trim().slice(0, 40),
      supportEmail: String(b.supportEmail !== undefined ? b.supportEmail : cur.supportEmail).trim().slice(0, 100),
      footerText: String(b.footerText !== undefined ? b.footerText : cur.footerText).trim().slice(0, 160),
      hidePoweredBy: b.hidePoweredBy !== undefined ? Boolean(b.hidePoweredBy) : cur.hidePoweredBy,
      updatedAt: new Date().toISOString()
    };
    db.save();
    res.json({ ok: true, branding: db.data.agencyBranding });
  });

  app.get('/api/agency/resellers', requireAdminAuth, (req, res) => {
    const list = getResellers().map(r => ({ ...r, metrics: computeResellerMetrics(r) }));
    const summary = {
      totalResellers: list.length,
      activeResellers: list.filter(r => r.active !== false).length,
      totalAssignedSeats: list.reduce((s, r) => s + r.metrics.assignedCount, 0),
      totalGrossMrrLkr: list.reduce((s, r) => s + r.metrics.grossMrrLkr, 0),
      totalCommissionLkr: list.reduce((s, r) => s + r.metrics.commissionLkr, 0)
    };
    res.json({ ok: true, resellers: list, summary, businesses: (db.getAllBusinesses ? db.getAllBusinesses() : []).map(b => ({ id: b.id, name: b.name, plan: b.subscriptionPlan || 'enterprise' })) });
  });

  app.post('/api/agency/resellers', requireAdminAuth, (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ ok: false, error: 'Reseller / Agency name is required' });
    const reseller = {
      id: 'res_' + crypto.randomBytes(4).toString('hex'),
      name: name.slice(0, 80),
      agencyBrand: String(b.agencyBrand || name).trim().slice(0, 80),
      email: String(b.email || '').trim().slice(0, 100),
      phone: String(b.phone || '').trim().slice(0, 30),
      customDomain: String(b.customDomain || '').trim().slice(0, 120),
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(String(b.primaryColor || '').trim()) ? String(b.primaryColor).trim() : '#10b981',
      commissionPct: Math.max(0, Math.min(80, Number(b.commissionPct ?? 20))),
      seatLimit: Math.max(1, Math.min(500, parseInt(b.seatLimit, 10) || 10)),
      assignedBusinessIds: Array.isArray(b.assignedBusinessIds) ? b.assignedBusinessIds.map(String) : [],
      active: true,
      createdAt: new Date().toISOString()
    };
    getResellers().unshift(reseller);
    db.save();
    res.json({ ok: true, reseller: { ...reseller, metrics: computeResellerMetrics(reseller) } });
  });

  app.patch('/api/agency/resellers/:id', requireAdminAuth, (req, res) => {
    const list = getResellers();
    const target = list.find(r => r.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'Reseller not found' });
    const b = req.body || {};
    if (b.name !== undefined) target.name = String(b.name).trim().slice(0, 80);
    if (b.agencyBrand !== undefined) target.agencyBrand = String(b.agencyBrand).trim().slice(0, 80);
    if (b.email !== undefined) target.email = String(b.email).trim().slice(0, 100);
    if (b.phone !== undefined) target.phone = String(b.phone).trim().slice(0, 30);
    if (b.customDomain !== undefined) target.customDomain = String(b.customDomain).trim().slice(0, 120);
    if (b.primaryColor && /^#[0-9a-fA-F]{6}$/.test(String(b.primaryColor).trim())) target.primaryColor = String(b.primaryColor).trim();
    if (b.commissionPct !== undefined) target.commissionPct = Math.max(0, Math.min(80, Number(b.commissionPct)));
    if (b.seatLimit !== undefined) target.seatLimit = Math.max(1, Math.min(500, parseInt(b.seatLimit, 10) || 10));
    if (Array.isArray(b.assignedBusinessIds)) target.assignedBusinessIds = b.assignedBusinessIds.map(String);
    if (b.active !== undefined) target.active = Boolean(b.active);
    target.updatedAt = new Date().toISOString();
    db.save();
    res.json({ ok: true, reseller: { ...target, metrics: computeResellerMetrics(target) } });
  });

  app.delete('/api/agency/resellers/:id', requireAdminAuth, (req, res) => {
    const list = getResellers();
    const idx = list.findIndex(r => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Reseller not found' });
    list.splice(idx, 1);
    db.save();
    res.json({ ok: true });
  });

  // Printable / PDF-ready Agency Monthly Commission & Seat Invoice
  app.get('/api/agency/resellers/:id/invoice', requireAdminAuth, (req, res) => {
    const target = getResellers().find(r => r.id === req.params.id);
    if (!target) return res.status(404).send('Reseller not found');
    const brand = getBranding();
    const m = computeResellerMetrics(target);
    const invNo = `INV-${target.id.slice(-4).toUpperCase()}-${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Agency Invoice ${escapeHtmlBasic(invNo)}</title>
<style>
  body{font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:36px;max-width:780px;margin:auto;}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;box-shadow:0 4px 20px rgba(0,0,0,0.05);}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${escapeHtmlBasic(brand.primaryColor)};padding-bottom:18px;margin-bottom:22px;}
  .badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#ecfdf5;color:#047857;font-weight:700;font-size:12px;}
  table{width:100%;border-collapse:collapse;margin:18px 0;}
  th,td{padding:11px 12px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:14px;}
  th{background:#f1f5f9;font-weight:700;color:#334155;}
  .tot{font-size:18px;font-weight:800;color:#0f172a;}
  .btn{background:${escapeHtmlBasic(brand.primaryColor)};color:#fff;border:none;padding:10px 18px;border-radius:8px;font-weight:700;cursor:pointer;}
  @media print {.no-print{display:none;}}
</style></head><body>
<div class="card">
  <div class="hdr">
    <div>
      <h1 style="margin:0;font-size:24px;">${escapeHtmlBasic(brand.brandName)}</h1>
      <div style="color:#64748b;font-size:13px;margin-top:4px;">${escapeHtmlBasic(brand.tagline)}</div>
      <div style="color:#475569;font-size:12px;margin-top:6px;">Support: ${escapeHtmlBasic(brand.supportPhone || '')} ${brand.supportEmail ? '• ' + escapeHtmlBasic(brand.supportEmail) : ''}</div>
    </div>
    <div style="text-align:right;">
      <div class="badge">WHITE-LABEL AGENCY STATEMENT</div>
      <div style="font-weight:800;font-size:16px;margin-top:8px;">${escapeHtmlBasic(invNo)}</div>
      <div style="color:#64748b;font-size:12px;">Date: ${new Date().toLocaleDateString()}</div>
    </div>
  </div>
  <div style="display:flex;justify-content:space-between;margin-bottom:18px;font-size:14px;">
    <div><strong>Billed To Agency:</strong><br>${escapeHtmlBasic(target.agencyBrand)} (${escapeHtmlBasic(target.name)})<br>${escapeHtmlBasic(target.email || '')} ${target.phone ? '• ' + escapeHtmlBasic(target.phone) : ''}${target.customDomain ? '<br>Domain: ' + escapeHtmlBasic(target.customDomain) : ''}</div>
    <div style="text-align:right;"><strong>Seat Allocation:</strong><br>${m.assignedCount} / ${m.seatLimit} Active Tenant Seats<br>Monthly AI Replies: ${m.totalAiReplies.toLocaleString()}</div>
  </div>
  <table>
    <thead><tr><th>Description</th><th>Qty / Rate</th><th style="text-align:right;">Amount (LKR)</th></tr></thead>
    <tbody>
      <tr><td>Active White-Label Client Seats (${escapeHtmlBasic(m.assignedNames.join(', ') || 'None assigned')})</td><td>${m.assignedCount} seats</td><td style="text-align:right;">Rs. ${m.grossMrrLkr.toLocaleString()}</td></tr>
      <tr><td>Agency Partner Commission Discount</td><td>-${m.commissionPct}%</td><td style="text-align:right;color:#059669;">- Rs. ${m.commissionLkr.toLocaleString()}</td></tr>
      <tr><td colspan="2" class="tot">Net Monthly Settlement Payable</td><td style="text-align:right;" class="tot">Rs. ${m.netPayableLkr.toLocaleString()}</td></tr>
    </tbody>
  </table>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:24px;">
    <div style="font-size:12px;color:#64748b;">${escapeHtmlBasic(brand.footerText || 'Generated by White-Label Agency Billing Engine')}</div>
    <button class="btn no-print" onclick="window.print()">🖨️ Print / Save PDF</button>
  </div>
</div></body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });
}

module.exports = { registerCopilotAgencyRoutes };
