// ─── OmniSix AI — Next-Gen Autonomous AI Lab UI (Features 1–6) ───────────────
(function () {
  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, isErr) {
    if (typeof window.showProToast === 'function') {
      window.showProToast(msg, isErr ? 'error' : 'success');
    } else {
      alert(msg);
    }
  }

  let activeSubTab = 'knowledge';

  function switchNextGenSubTab(sub) {
    activeSubTab = sub;
    const panels = ['knowledge', 'radar', 'voice', 'debate', 'competitors', 'workflows'];
    for (const p of panels) {
      const el = document.getElementById(`ng-panel-${p}`);
      const btn = document.getElementById(`ng-pill-${p}`);
      if (el) {
        if (p === sub) {
          el.style.removeProperty('display');
          el.classList.remove('hidden');
        } else {
          el.style.setProperty('display', 'none', 'important');
        }
      }
      if (btn) {
        btn.style.background = p === sub ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : '';
        btn.style.color = p === sub ? '#ffffff' : '';
        btn.style.borderColor = p === sub ? '#8b5cf6' : '';
      }
    }
    if (sub === 'knowledge') loadKnowledgeQueue();
    else if (sub === 'radar') loadIntentRadar();
    else if (sub === 'voice') loadVoiceStudio();
    else if (sub === 'debate') loadDebateLogs();
    else if (sub === 'competitors') loadCompetitors();
    else if (sub === 'workflows') {
      loadWorkflows();
      updateWorkflowCanvasPreview();
    }
  }

  async function loadNextGenLab() {
    switchNextGenSubTab(activeSubTab || 'knowledge');
  }

  // ─── #1 SELF-HEALING AI KNOWLEDGE ENGINE ──────────────────────────────────
  async function loadKnowledgeQueue() {
    const box = document.getElementById('ng-knowledge-list');
    const badge = document.getElementById('ng-knowledge-pending-badge');
    if (!box) return;
    try {
      const r = await fetch('/api/nextgen/knowledge-queue');
      const d = await r.json();
      if (!d.ok) return;
      if (badge) badge.textContent = `${d.pendingCount || 0} Pending`;
      const items = d.items || [];
      if (!items.length) {
        box.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:0.84rem;">No learned Q&amp;A items yet. Whenever human staff reply to a customer from Inbox, AI automatically extracts new knowledge here!</div>`;
        return;
      }
      box.innerHTML = items.map(it => {
        const isApp = it.status === 'approved';
        return `<div style="background:#10121b;border:1px solid var(--card-border);border-radius:12px;padding:14px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <span style="padding:2px 8px;border-radius:10px;font-size:0.7rem;font-weight:700;background:${isApp ? 'rgba(16,185,129,0.18)' : 'rgba(245,158,11,0.18)'};color:${isApp ? '#10b981' : '#f59e0b'};">${isApp ? '✅ ADDED TO DATASET' : '💡 PENDING REVIEW'}</span>
              <span style="font-size:0.72rem;color:var(--text-muted);">Learned from ${esc(it.learnedFrom || 'Staff')}</span>
            </div>
            <div style="font-size:0.82rem;font-weight:700;color:#38bdf8;">Q: ${esc(it.question)}</div>
            <div style="font-size:0.82rem;color:var(--text-primary);margin-top:4px;white-space:pre-wrap;">A: ${esc(it.answer)}</div>
          </div>
          <div style="display:flex;gap:6px;">
            ${!isApp ? `<button type="button" class="btn-primary" style="padding:6px 12px;font-size:0.76rem;" onclick="approveLearnedKnowledge('${esc(it.id)}')">✅ Approve to Dataset</button>` : ''}
            <button type="button" class="btn-secondary" style="padding:6px 10px;font-size:0.76rem;color:#f43f5e;" onclick="deleteLearnedKnowledge('${esc(it.id)}')">🗑️</button>
          </div>
        </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = `<div style="color:#f43f5e;padding:12px;">${esc(e.message)}</div>`;
    }
  }

  async function addManualKnowledgeCandidate(e) {
    if (e) e.preventDefault();
    const qEl = document.getElementById('ng-kn-q');
    const aEl = document.getElementById('ng-kn-a');
    const question = qEl?.value?.trim();
    const answer = aEl?.value?.trim();
    if (!question || !answer) return;
    const r = await fetch('/api/nextgen/knowledge-queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, answer })
    });
    const d = await r.json();
    if (d.ok) {
      if (qEl) qEl.value = '';
      if (aEl) aEl.value = '';
      toast('💡 Q&A queued for dataset approval!');
      loadKnowledgeQueue();
    } else {
      toast(d.error || 'Failed to queue Q&A', true);
    }
  }

  async function approveLearnedKnowledge(id) {
    const r = await fetch(`/api/nextgen/knowledge-queue/${encodeURIComponent(id)}/approve`, { method: 'POST' });
    const d = await r.json();
    if (d.ok) {
      toast(`✅ Added to Live Dataset! (${(d.datasetChars || 0).toLocaleString()} chars total)`);
      loadKnowledgeQueue();
    } else {
      toast(d.error || 'Approve failed', true);
    }
  }

  async function deleteLearnedKnowledge(id) {
    await fetch(`/api/nextgen/knowledge-queue/${encodeURIComponent(id)}`, { method: 'DELETE' });
    loadKnowledgeQueue();
  }

  // ─── #2 PREDICTIVE CHURN & BUY-INTENT RADAR ────────────────────────────────
  async function loadIntentRadar() {
    const tbody = document.getElementById('ng-radar-tbody');
    if (!tbody) return;
    try {
      const r = await fetch('/api/nextgen/intent-radar');
      const d = await r.json();
      if (!d.ok) return;
      const s = d.summary || {};
      const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setT('ng-radar-closing', String(s.closingNow || 0));
      setT('ng-radar-churn', String(s.highChurnRisk || 0));
      setT('ng-radar-avg', `${s.avgBuyIntent || 0}%`);

      const leads = d.leads || [];
      if (!leads.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="padding:20px;text-align:center;color:var(--text-muted);">No customer chats to score yet.</td></tr>';
        return;
      }
      tbody.innerHTML = leads.map(l => {
        const churnColor = l.churnRisk === 'HIGH' ? '#f43f5e' : (l.churnRisk === 'MEDIUM' ? '#f59e0b' : '#10b981');
        return `<tr style="border-bottom:1px solid var(--card-border);">
          <td style="padding:10px 8px;"><strong>${esc(l.customerName)}</strong><div style="font-size:0.72rem;color:var(--text-muted);font-family:'JetBrains Mono';">${esc(l.phone)}</div></td>
          <td style="padding:10px 8px;"><div style="font-weight:800;color:#10b981;">${l.buyProbability}%</div><div style="font-size:0.7rem;color:var(--text-secondary);">${esc(l.temperature)}</div></td>
          <td style="padding:10px 8px;"><span style="padding:3px 8px;border-radius:10px;font-size:0.72rem;font-weight:700;background:${churnColor}22;color:${churnColor};">${esc(l.churnRisk)} (${l.churnProbability}%)</span></td>
          <td style="padding:10px 8px;font-size:0.74rem;">${(l.signals || []).map(sig => `<span style="display:inline-block;margin:2px;padding:2px 6px;border-radius:6px;background:rgba(56,189,248,0.12);color:#38bdf8;">${esc(sig)}</span>`).join('') || '-'}</td>
          <td style="padding:10px 8px;font-size:0.76rem;color:var(--text-secondary);max-width:220px;">${esc(l.recommendedOffer)}</td>
          <td style="padding:10px 8px;text-align:right;"><button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.74rem;" onclick="sendIntentRadarNudge('${esc(l.phone)}')">⚡ Send Nudge</button></td>
        </tr>`;
      }).join('');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="6" style="color:#f43f5e;padding:12px;">${esc(e.message)}</td></tr>`;
    }
  }

  async function sendIntentRadarNudge(phone) {
    const r = await fetch(`/api/nextgen/intent-radar/${encodeURIComponent(phone)}/nudge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json();
    if (d.ok) {
      toast(d.delivered ? `⚡ Smart Nudge sent via WhatsApp (${d.lang})!` : `💾 Nudge saved to Inbox (${d.lang}; connect WhatsApp for auto-send)`);
    } else {
      toast(d.error || 'Nudge failed', true);
    }
  }

  // ─── #3 EMOTION-AWARE VOICE STUDIO ────────────────────────────────────────
  async function loadVoiceStudio() {
    const box = document.getElementById('ng-voice-logs');
    if (!box) return;
    try {
      const r = await fetch('/api/nextgen/voice-studio');
      const d = await r.json();
      if (!d.ok) return;
      const b = d.emotionBreakdown || {};
      const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v || 0); };
      setT('ng-vs-frustrated', b.frustrated);
      setT('ng-vs-hurried', b.hurried);
      setT('ng-vs-happy', b.happy);
      setT('ng-vs-neutral', b.neutral);

      const logs = d.logs || [];
      if (!logs.length) {
        box.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:0.82rem;">No voice emotion calls logged yet. Send a post-call summary below or make a Live Voice call!</div>';
        return;
      }
      box.innerHTML = logs.map(l => `
        <div style="background:#10121b;border:1px solid var(--card-border);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>${esc(l.customerName)}</strong> <span style="font-size:0.74rem;color:var(--text-muted);">(${esc(l.customerPhone)})</span>
            <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:3px;">${esc(l.summarySent || '')}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span style="padding:3px 9px;border-radius:12px;font-size:0.72rem;font-weight:700;background:rgba(139,92,246,0.16);color:#c4b5fd;">${esc(l.emotionLabel || l.emotion)}</span>
            <span style="font-size:0.7rem;color:${l.whatsappDelivered ? '#10b981' : '#94a3b8'};">${l.whatsappDelivered ? '✅ WA Sent' : 'Logged'}</span>
          </div>
        </div>`).join('');
    } catch (_) {}
  }

  async function sendVoicePostCallSummary(e) {
    if (e) e.preventDefault();
    const payload = {
      customerPhone: document.getElementById('ng-vs-phone')?.value?.trim(),
      customerName: document.getElementById('ng-vs-name')?.value?.trim() || 'Customer',
      transcript: document.getElementById('ng-vs-transcript')?.value?.trim() || '',
      detectedOrderSummary: document.getElementById('ng-vs-order')?.value?.trim() || '',
      paymentLink: document.getElementById('ng-vs-paylink')?.value?.trim() || ''
    };
    const r = await fetch('/api/nextgen/voice-studio/postcall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (d.ok) {
      toast(`🎙️ Emotion detected (${d.log?.emotionLabel}) & Post-Call Summary ${d.delivered ? 'sent to WhatsApp!' : 'logged!'}`);
      loadVoiceStudio();
    } else {
      toast(d.error || 'Failed to send summary', true);
    }
  }

  // ─── #4 LIVE MULTI-AGENT DEBATE & RED-TEAM ARENA ──────────────────────────
  async function runNextGenDebate(e) {
    if (e) e.preventDefault();
    const msg = document.getElementById('ng-debate-input')?.value?.trim();
    const lang = document.getElementById('ng-debate-lang')?.value || 'auto';
    const out = document.getElementById('ng-debate-result');
    if (!msg) return toast('Enter a customer scenario or objection first!', true);
    if (out) out.innerHTML = '<div style="padding:18px;text-align:center;color:#c4b5fd;">⚔️ Convening Sales Closer, Policy Guardian &amp; Empathy Specialist...</div>';
    try {
      const r = await fetch('/api/nextgen/debate/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, lang })
      });
      const data = await r.json();
      if (!data.ok || !data.debate) {
        if (out) out.innerHTML = `<div style="color:#f43f5e;">⚠️ ${esc(data.error || 'Debate failed')}</div>`;
        return;
      }
      const d = data.debate;
      const riskCol = Number(d.riskScore) >= 60 ? '#f43f5e' : (Number(d.riskScore) >= 30 ? '#f59e0b' : '#10b981');
      if (out) {
        out.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <span style="font-size:0.8rem;font-weight:700;color:#38bdf8;">🏆 Strategy: ${esc(d.winningStrategy)} (${esc(d.detectedLang)} • ${d.latencyMs || 0}ms)</span>
            <span style="padding:3px 10px;border-radius:12px;font-size:0.74rem;font-weight:800;background:${riskCol}22;color:${riskCol};">Risk Score: ${d.riskScore || 0}/100</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:12px;">
            <div style="background:#10121b;border:1px solid rgba(16,185,129,0.3);border-radius:12px;padding:12px;">
              <div style="font-size:0.74rem;font-weight:800;color:#10b981;margin-bottom:4px;">💼 Sales Closer</div>
              <div style="font-size:0.78rem;color:var(--text-secondary);">${esc(d.salesAgent)}</div>
            </div>
            <div style="background:#10121b;border:1px solid rgba(56,189,248,0.3);border-radius:12px;padding:12px;">
              <div style="font-size:0.74rem;font-weight:800;color:#38bdf8;margin-bottom:4px;">🛡️ Policy &amp; Price Guardian</div>
              <div style="font-size:0.78rem;color:var(--text-secondary);">${esc(d.policyGuardian)}</div>
            </div>
            <div style="background:#10121b;border:1px solid rgba(168,85,247,0.3);border-radius:12px;padding:12px;">
              <div style="font-size:0.74rem;font-weight:800;color:#c084fc;margin-bottom:4px;">🤝 Empathy Specialist</div>
              <div style="font-size:0.78rem;color:var(--text-secondary);">${esc(d.empathyAgent)}</div>
            </div>
          </div>
          <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.35);border-radius:12px;padding:14px;">
            <div style="font-size:0.74rem;font-weight:800;color:#10b981;margin-bottom:4px;">✅ Consensus Customer-Ready Reply (${esc(d.model)})</div>
            <div style="font-size:0.86rem;color:var(--text-primary);white-space:pre-wrap;line-height:1.45;">${esc(d.finalReply)}</div>
          </div>`;
      }
      loadDebateLogs();
    } catch (err) {
      if (out) out.innerHTML = `<div style="color:#f43f5e;">⚠️ ${esc(err.message)}</div>`;
    }
  }

  async function loadDebateLogs() {
    const box = document.getElementById('ng-debate-history');
    if (!box) return;
    try {
      const r = await fetch('/api/nextgen/debate/logs');
      const d = await r.json();
      const logs = d.logs || [];
      box.innerHTML = logs.length ? logs.slice(0, 8).map(l => `
        <div style="padding:8px 10px;border-bottom:1px solid var(--card-border);font-size:0.76rem;">
          <strong>"${esc(l.customerMessage)}"</strong> ➜ <span style="color:#10b981;">${esc(l.winningStrategy)}</span> (Risk ${l.riskScore || 0})
        </div>`).join('') : '<div style="font-size:0.78rem;color:var(--text-muted);padding:10px;">No debates recorded yet.</div>';
    } catch (_) {}
  }

  // ─── #5 COMPETITOR PRICE MONITOR ──────────────────────────────────────────
  async function loadCompetitors() {
    const box = document.getElementById('ng-competitors-list');
    if (!box) return;
    try {
      const r = await fetch('/api/nextgen/competitors');
      const d = await r.json();
      const list = d.monitors || [];
      if (!list.length) {
        box.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:0.84rem;">No competitors added yet. Add a public competitor catalog URL above!</div>';
        return;
      }
      box.innerHTML = list.map(m => {
        const sc = m.lastScan;
        return `<div style="background:#10121b;border:1px solid var(--card-border);border-radius:12px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:0.95rem;">${esc(m.name)}</strong> <span style="font-size:0.74rem;color:var(--text-muted);">• Your Price: Rs. ${(m.ourPriceLkr || 0).toLocaleString()}</span>
              <div style="font-size:0.74rem;color:#38bdf8;word-break:break-all;margin-top:2px;">${esc(m.url)}</div>
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn-primary" style="padding:5px 12px;font-size:0.76rem;" onclick="scanCompetitorNow('${esc(m.id)}')">🔍 Live Scan</button>
              <button type="button" class="btn-secondary" style="padding:5px 10px;font-size:0.76rem;color:#f43f5e;" onclick="deleteCompetitorMonitor('${esc(m.id)}')">🗑️</button>
            </div>
          </div>
          ${sc ? `<div style="margin-top:10px;padding:10px;border-radius:10px;background:rgba(56,189,248,0.06);border:1px solid rgba(56,189,248,0.2);font-size:0.78rem;">
            <div style="font-weight:700;color:#fbbf24;">${esc(sc.priceAlert)}</div>
            <div style="color:var(--text-secondary);margin-top:4px;"><strong>Counter-Offer Tip:</strong> ${esc(sc.suggestedCounter)}</div>
            <div style="color:var(--text-muted);margin-top:4px;font-size:0.72rem;">Detected LKR Prices: ${(sc.detectedPrices || []).map(p => 'Rs. ' + p.toLocaleString()).join(', ') || 'None in static HTML'}</div>
          </div>` : ''}
        </div>`;
      }).join('');
    } catch (_) {}
  }

  async function addCompetitorMonitor(e) {
    if (e) e.preventDefault();
    const payload = {
      name: document.getElementById('ng-cmp-name')?.value?.trim(),
      url: document.getElementById('ng-cmp-url')?.value?.trim(),
      ourPriceLkr: parseFloat(document.getElementById('ng-cmp-price')?.value || '0') || 0
    };
    const r = await fetch('/api/nextgen/competitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (d.ok) {
      e.target.reset();
      toast('🌐 Competitor added! Click Live Scan to analyze pricing.');
      loadCompetitors();
    } else {
      toast(d.error || 'Failed to add competitor', true);
    }
  }

  async function scanCompetitorNow(id) {
    toast('🔍 Scanning public competitor page...');
    const r = await fetch(`/api/nextgen/competitors/${encodeURIComponent(id)}/scan`, { method: 'POST' });
    const d = await r.json();
    if (d.ok) {
      toast('✅ Competitor price intelligence updated!');
      loadCompetitors();
    } else {
      toast(d.error || 'Scan failed', true);
    }
  }

  async function deleteCompetitorMonitor(id) {
    await fetch(`/api/nextgen/competitors/${encodeURIComponent(id)}`, { method: 'DELETE' });
    loadCompetitors();
  }

  // ─── #6 VISUAL NO-CODE WORKFLOW BUILDER ────────────────────────────────────
  function updateWorkflowCanvasPreview() {
    const trig = document.getElementById('ng-wf-trigger')?.value || 'message_received';
    const cond = document.getElementById('ng-wf-condition')?.value || 'always';
    const act = document.getElementById('ng-wf-action')?.value || 'alert_owner';
    const canvas = document.getElementById('ng-wf-svg-preview');
    if (!canvas) return;
    canvas.innerHTML = `
      <svg viewBox="0 0 760 110" style="width:100%;max-height:110px;display:block;">
        <defs>
          <marker id="ngArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981"/>
          </marker>
        </defs>
        <rect x="10" y="18" width="210" height="72" rx="12" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="1.5"/>
        <text x="115" y="44" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="700">⚡ TRIGGER</text>
        <text x="115" y="68" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="700">${esc(trig)}</text>
        <line x1="220" y1="54" x2="270" y2="54" stroke="#10b981" stroke-width="2" marker-end="url(#ngArrow)"/>

        <rect x="275" y="18" width="210" height="72" rx="12" fill="rgba(168,85,247,0.12)" stroke="#a855f7" stroke-width="1.5"/>
        <text x="380" y="44" text-anchor="middle" fill="#c084fc" font-size="11" font-weight="700">🔀 CONDITION</text>
        <text x="380" y="68" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="700">${esc(cond)}</text>
        <line x1="485" y1="54" x2="535" y2="54" stroke="#10b981" stroke-width="2" marker-end="url(#ngArrow)"/>

        <rect x="540" y="18" width="210" height="72" rx="12" fill="rgba(16,185,129,0.14)" stroke="#10b981" stroke-width="1.5"/>
        <text x="645" y="44" text-anchor="middle" fill="#10b981" font-size="11" font-weight="700">🚀 ACTION</text>
        <text x="645" y="68" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="700">${esc(act)}</text>
      </svg>`;
  }

  async function loadWorkflows() {
    const box = document.getElementById('ng-workflows-list');
    if (!box) return;
    try {
      const r = await fetch('/api/nextgen/workflows');
      const d = await r.json();
      const wfs = d.workflows || [];
      if (!wfs.length) {
        box.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:0.84rem;">No visual AI workflows yet. Build one above or click Load Starter Template!</div>';
        return;
      }
      box.innerHTML = wfs.map(w => `
        <div style="background:#10121b;border:1px solid var(--card-border);border-radius:12px;padding:14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <strong>${esc(w.name)}</strong>
              <span style="padding:2px 8px;border-radius:10px;font-size:0.7rem;font-weight:700;background:${w.active ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.16)'};color:${w.active ? '#10b981' : '#94a3b8'};">${w.active ? 'ACTIVE' : 'PAUSED'}</span>
              <span style="font-size:0.72rem;color:var(--text-muted);">Runs: ${w.runCount || 0}</span>
            </div>
            <div style="font-size:0.76rem;color:#cbd5e1;margin-top:5px;">
              <span style="color:#38bdf8;">[${esc(w.trigger)}]</span> ➜ <span style="color:#c084fc;">[${esc(w.condition)}${w.conditionValue ? '=' + esc(w.conditionValue) : ''}]</span> ➜ <span style="color:#10b981;">[${esc(w.action)}]</span>
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-secondary" style="padding:5px 10px;font-size:0.74rem;" onclick="testNextGenWorkflow('${esc(w.id)}')">▶️ Test</button>
            <button type="button" class="btn-secondary" style="padding:5px 10px;font-size:0.74rem;" onclick="toggleNextGenWorkflow('${esc(w.id)}', ${!w.active})">${w.active ? '⏸️' : '▶️'}</button>
            <button type="button" class="btn-secondary" style="padding:5px 10px;font-size:0.74rem;color:#f43f5e;" onclick="deleteNextGenWorkflow('${esc(w.id)}')">🗑️</button>
          </div>
        </div>`).join('');
    } catch (_) {}
  }

  async function createNextGenWorkflow(e) {
    if (e) e.preventDefault();
    const payload = {
      name: document.getElementById('ng-wf-name')?.value?.trim(),
      trigger: document.getElementById('ng-wf-trigger')?.value,
      condition: document.getElementById('ng-wf-condition')?.value,
      conditionValue: document.getElementById('ng-wf-cond-val')?.value?.trim() || '',
      action: document.getElementById('ng-wf-action')?.value,
      actionValue: document.getElementById('ng-wf-act-val')?.value?.trim() || ''
    };
    const r = await fetch('/api/nextgen/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (d.ok) {
      e.target.reset();
      updateWorkflowCanvasPreview();
      toast('🤖 Visual AI Workflow activated!');
      loadWorkflows();
    } else {
      toast(d.error || 'Failed to create workflow', true);
    }
  }

  async function loadStarterWorkflowTemplates() {
    await fetch('/api/nextgen/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Hot Buyer (>80%) Owner Alert + Priority Tag',
        trigger: 'high_intent',
        condition: 'intent_gt_80',
        action: 'alert_owner'
      })
    });
    await fetch('/api/nextgen/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Discount Request Instant VIP Closing Bonus',
        trigger: 'message_received',
        condition: 'keyword_match',
        conditionValue: 'discount',
        action: 'send_whatsapp_reply',
        actionValue: '🎁 Special VIP Offer: Confirm today to enjoy priority processing!'
      })
    });
    toast('✅ 2 Starter Workflows loaded!');
    loadWorkflows();
  }

  async function testNextGenWorkflow(id) {
    const r = await fetch(`/api/nextgen/workflows/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'discount price eka kiyada urgent ganna one', intentScore: 88, detectedLang: 'Singlish', isVip: true })
    });
    const d = await r.json();
    toast(d.matched ? `✅ Workflow MATCHED! Action triggered: ${d.actions?.[0]?.action}` : 'ℹ️ Triggered test payload did not match condition.');
    loadWorkflows();
  }

  async function toggleNextGenWorkflow(id, active) {
    await fetch(`/api/nextgen/workflows/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active })
    });
    loadWorkflows();
  }

  async function deleteNextGenWorkflow(id) {
    await fetch(`/api/nextgen/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
    loadWorkflows();
  }

  // Export all handlers globally
  Object.assign(window, {
    loadNextGenLab,
    switchNextGenSubTab,
    addManualKnowledgeCandidate,
    approveLearnedKnowledge,
    deleteLearnedKnowledge,
    loadIntentRadar,
    sendIntentRadarNudge,
    loadVoiceStudio,
    sendVoicePostCallSummary,
    runNextGenDebate,
    loadDebateLogs,
    loadCompetitors,
    addCompetitorMonitor,
    scanCompetitorNow,
    deleteCompetitorMonitor,
    updateWorkflowCanvasPreview,
    createNextGenWorkflow,
    loadStarterWorkflowTemplates,
    testNextGenWorkflow,
    toggleNextGenWorkflow,
    deleteNextGenWorkflow
  });
})();
