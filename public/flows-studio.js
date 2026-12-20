// ─── OmniSix AI — Modern Continuous Custom Keyword Flows Studio ──────────────
// Mounts automatically inside #tab-flows on both Admin and Portal dashboards.
// Supports visual step chains, branching choices, variable capture, templates,
// live interactive simulator, and full backwards compatibility with legacy flows.

(function () {
  if (window.__omnisixFlowsStudioLoaded) return;
  window.__omnisixFlowsStudioLoaded = true;

  const STEP_META = {
    message: { icon: '💬', label: 'Message', color: '#38bdf8' },
    question: { icon: '❓', label: 'Question', color: '#a78bfa' },
    buttons: { icon: '🔘', label: 'Buttons / Branch', color: '#34d399' },
    image: { icon: '🖼️', label: 'Send Image', color: '#ec4899' },
    create_order: { icon: '🛒', label: 'Create Order', color: '#22c55e' },
    webhook: { icon: '🔗', label: 'Webhook POST', color: '#60a5fa' },
    ai_handoff: { icon: '🤖', label: 'AI Handoff', color: '#fbbf24' },
    human_handoff: { icon: '👤', label: 'Human Handoff', color: '#f87171' }
  };

  const TEMPLATES = [
    {
      name: 'Order Booking Flow',
      trigger: 'order, buy, ඇණවුම්, ganna',
      matchType: 'contains',
      priority: 10,
      ttlMinutes: 30,
      steps: [
        {
          id: 's1',
          type: 'buttons',
          text: 'ආයුබෝවන් {{name}}! 🛒 *{{store}}* වෙතින් ඔබට අවශ්‍ය දේ තෝරන්න:',
          captureVar: 'intent',
          options: [
            { key: '1', label: 'Place New Order', nextStepId: 's2' },
            { key: '2', label: 'Check Prices / Catalog', nextStepId: 's4' },
            { key: '3', label: 'Talk to Human Agent', nextStepId: 's5' }
          ]
        },
        {
          id: 's2',
          type: 'question',
          text: 'නියමයි! කරුණාකර ඔබට අවශ්‍ය *භාණ්ඩයේ නම සහ ප්‍රමාණය (Qty)* type කරලා එවන්න:',
          captureVar: 'item',
          nextStepId: 's3'
        },
        {
          id: 's3',
          type: 'question',
          text: 'ස්තූතියි! *{{item}}* deliver කරන්න ඔබගේ *ලිපිනය සහ දුරකථන අංකය* එවන්න:',
          captureVar: 'address',
          nextStepId: 's6'
        },
        {
          id: 's4',
          type: 'ai_handoff',
          text: 'අපගේ AI සහායකයා දැන් ඔබට සම්පූර්ණ මිල ගණන් සහ විස්තර ලබා දෙනවා! ✨',
          nextStepId: 'end'
        },
        {
          id: 's5',
          type: 'human_handoff',
          text: 'අපගේ කාර්ය මණ්ඩල නිලධාරියෙකු සුළු මොහොතකින් ඔබ හා සම්බන්ධ වනු ඇත. 🙏',
          nextStepId: 'end'
        },
        {
          id: 's6',
          type: 'message',
          text: '✅ *ඔබගේ ඇණවුම් විස්තර සටහන් විය!*\n\n📦 භාණ්ඩය: *{{item}}*\n📍 ලිපිනය: {{address}}\n\nඅපගේ team එක ඉක්මනින් confirm කරන්නම්. ස්තූතියි! 🙏',
          nextStepId: 'end'
        }
      ]
    },
    {
      name: 'Bank Transfer & Slip Flow',
      trigger: 'bank, account, deposit, slip, ගිණුම්',
      matchType: 'contains',
      priority: 8,
      ttlMinutes: 45,
      steps: [
        {
          id: 's1',
          type: 'buttons',
          text: '🏦 *{{store}}* — බැංකු ගිණුම් විස්තර:\n\n• Bank: Commercial Bank\n• Account: 1234567890\n• Name: {{store}}\n\nගෙවීම කළ පසු පහත තේරීමක් එවන්න:',
          captureVar: 'payment_step',
          options: [
            { key: '1', label: 'I already transferred', nextStepId: 's2' },
            { key: '2', label: 'I want COD instead', nextStepId: 's3' }
          ]
        },
        {
          id: 's2',
          type: 'question',
          text: 'ස්තූතියි! කරුණාකර ඔබගේ *Order ID* හෝ *ගෙවූ මුදල (Rs.)* එවන්න (Slip photo එකත් එවන්න):',
          captureVar: 'payment_ref',
          nextStepId: 's4'
        },
        {
          id: 's3',
          type: 'ai_handoff',
          text: 'හරි, Cash on Delivery (COD) විස්තර ලබා ගන්න අපගේ AI සහායකයා ඔබට උදව් කරයි.',
          nextStepId: 'end'
        },
        {
          id: 's4',
          type: 'human_handoff',
          text: '🧾 ස්තූතියි! ඔබගේ ගෙවීම් විස්තර (*{{payment_ref}}*) verify කරන්න අපගේ කාර්ය මණ්ඩලයට යොමු කළා. 🙏',
          nextStepId: 'end'
        }
      ]
    },
    {
      name: 'Quick Menu & Support Flow',
      trigger: 'hi, hello, hey, help, start, menu',
      matchType: 'exact',
      priority: 5,
      ttlMinutes: 20,
      steps: [
        {
          id: 's1',
          type: 'buttons',
          text: 'ආයුබෝවන් {{name}}! 👋 *{{store}}* වෙත සාදරයෙන් පිළිගන්නවා. මම ඔබට කොහොමද උදව් කරන්නේ?',
          captureVar: 'topic',
          options: [
            { key: '1', label: 'Products & Prices', nextStepId: 's2' },
            { key: '2', label: 'Delivery Details', nextStepId: 's2' },
            { key: '3', label: 'Human Support', nextStepId: 's3' }
          ]
        },
        {
          id: 's2',
          type: 'ai_handoff',
          text: 'සුළු මොහොතක් — ඔබගේ *{{topic}}* විස්තර ලබා දෙනවා! ✨',
          nextStepId: 'end'
        },
        {
          id: 's3',
          type: 'human_handoff',
          text: 'අපගේ support නිලධාරියෙකු සුළු මොහොතකින් ඔබ හා සම්බන්ධ වනු ඇත. 🙏',
          nextStepId: 'end'
        }
      ]
    }
  ];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    try {
      const tok =
        (typeof adminToken !== 'undefined' && adminToken) ||
        sessionStorage.getItem('omnisix_admin_token') ||
        localStorage.getItem('omnisix_admin_token') ||
        sessionStorage.getItem('omnisix_staff_token') ||
        localStorage.getItem('omnisix_staff_token') ||
        sessionStorage.getItem('omnisix_portal_token') ||
        localStorage.getItem('omnisix_portal_token') ||
        '';
      if (tok) headers['Authorization'] = 'Bearer ' + tok;
    } catch (_) {}
    return headers;
  }

  const state = {
    flows: [],
    activeSessionsCount: 0,
    editingFlow: null,
    simFlow: null,
    simSession: null,
    simLog: []
  };

  function injectStyles() {
    if (document.getElementById('omnisix-flows-studio-style')) return;
    const style = document.createElement('style');
    style.id = 'omnisix-flows-studio-style';
    style.textContent = `
      .fs-root { margin-top: 22px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 20px; }
      .fs-header { display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; }
      .fs-stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:10px; margin-bottom:16px; }
      .fs-stat { background:rgba(15,23,42,0.75); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:12px 14px; }
      .fs-stat-lbl { font-size:0.72rem; color:#94a3b8; text-transform:uppercase; letter-spacing:0.04em; }
      .fs-stat-val { font-size:1.25rem; font-weight:800; color:#f8fafc; margin-top:4px; }
      .fs-tpl-bar { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
      .fs-tpl-btn { background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.35); color:#7dd3fc; padding:7px 12px; border-radius:999px; font-size:0.78rem; font-weight:700; cursor:pointer; }
      .fs-tpl-btn:hover { background:rgba(56,189,248,0.22); }
      .fs-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(320px,1fr)); gap:14px; }
      .fs-card { background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.09); border-radius:14px; padding:15px; display:flex; flex-direction:column; gap:10px; }
      .fs-card.inactive { opacity:0.62; }
      .fs-card-top { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; }
      .fs-badge { font-size:0.68rem; font-weight:800; padding:2px 8px; border-radius:999px; display:inline-flex; align-items:center; gap:4px; }
      .fs-badge-cont { background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.35); }
      .fs-badge-single { background:rgba(148,163,184,0.14); color:#cbd5e1; border:1px solid rgba(148,163,184,0.3); }
      .fs-chain { display:flex; flex-wrap:wrap; align-items:center; gap:5px; }
      .fs-node { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:8px; padding:4px 8px; font-size:0.71rem; color:#e2e8f0; }
      .fs-arrow { color:#64748b; font-size:0.75rem; }
      .fs-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:auto; padding-top:6px; border-top:1px solid rgba(255,255,255,0.06); }
      .fs-btn { border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.05); color:#e2e8f0; border-radius:8px; padding:5px 10px; font-size:0.75rem; font-weight:700; cursor:pointer; }
      .fs-btn-primary { background:linear-gradient(135deg,#10b981,#059669); border:none; color:#fff; padding:8px 14px; border-radius:10px; font-size:0.82rem; font-weight:800; cursor:pointer; }
      .fs-btn-danger { border-color:rgba(248,113,113,0.4); color:#fca5a5; }
      .fs-backdrop { position:fixed; inset:0; background:rgba(2,6,23,0.82); backdrop-filter:blur(6px); z-index:9999; display:flex; align-items:center; justify-content:center; padding:16px; }
      .fs-modal { width:min(880px,100%); max-height:92vh; overflow-y:auto; background:#0f172a; border:1px solid rgba(56,189,248,0.28); border-radius:18px; padding:20px; color:#f8fafc; box-shadow:0 24px 60px rgba(0,0,0,0.6); }
      .fs-row { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-bottom:10px; }
      .fs-inp, .fs-sel, .fs-ta { width:100%; background:#020617; border:1px solid rgba(148,163,184,0.3); border-radius:9px; color:#f8fafc; padding:8px 10px; font-size:0.82rem; box-sizing:border-box; }
      .fs-ta { min-height:66px; resize:vertical; font-family:inherit; }
      .fs-step-card { background:rgba(30,41,59,0.72); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:12px; margin-bottom:10px; }
      .fs-opt-row { display:grid; grid-template-columns:64px 1fr 140px 34px; gap:6px; margin-top:6px; }
      .fs-chat { background:#020617; border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:12px; height:310px; overflow-y:auto; display:flex; flex-direction:column; gap:8px; margin-bottom:10px; }
      .fs-msg-bot { align-self:flex-start; max-width:82%; background:#1e293b; color:#f8fafc; padding:9px 12px; border-radius:12px 12px 12px 2px; font-size:0.82rem; white-space:pre-wrap; }
      .fs-msg-user { align-self:flex-end; max-width:82%; background:#059669; color:#fff; padding:9px 12px; border-radius:12px 12px 2px 12px; font-size:0.82rem; white-space:pre-wrap; }
      .fs-msg-sys { align-self:center; font-size:0.72rem; color:#94a3b8; background:rgba(255,255,255,0.05); padding:3px 10px; border-radius:999px; }
    `;
    document.head.appendChild(style);
  }

  async function apiGet(url) {
    const r = await fetch(url, { headers: getAuthHeaders(), cache: 'no-store' });
    return await r.json();
  }

  async function apiPost(url, body) {
    const r = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(body || {})
    });
    return await r.json();
  }

  async function loadFlows() {
    try {
      const data = await apiGet('/api/flows');
      if (data && data.ok) {
        state.flows = Array.isArray(data.flows) ? data.flows : [];
        state.activeSessionsCount = Number(data.activeSessionsCount) || 0;
        renderStudio();
      }
    } catch (_) {}
  }

  function renderStudio() {
    const root = document.getElementById('omnisix-flows-studio');
    if (!root) return;

    const total = state.flows.length;
    const contCount = state.flows.filter(f => Array.isArray(f.steps) && f.steps.length > 0).length;
    const totalTriggers = state.flows.reduce((s, f) => s + (Number(f.triggerCount) || 0), 0);

    const cardsHtml = state.flows.length === 0
      ? `<div style="padding:20px;border:1px dashed rgba(148,163,184,0.3);border-radius:12px;color:#94a3b8;text-align:center;">No flows yet — pick a starter template above or click <strong>+ New Continuous Flow</strong>.</div>`
      : `<div class="fs-grid">${state.flows.map(f => {
          const isCont = Array.isArray(f.steps) && f.steps.length > 0;
          const chainHtml = isCont
            ? f.steps.map((s, idx) => {
                const meta = STEP_META[s.type] || STEP_META.message;
                const optCount = (s.type === 'buttons' && Array.isArray(s.options)) ? ` (${s.options.length})` : '';
                const arrow = idx < f.steps.length - 1 ? `<span class="fs-arrow">→</span>` : '';
                return `<span class="fs-node" style="border-color:${meta.color}55">${meta.icon} ${esc(s.id)}${optCount}</span>${arrow}`;
              }).join('')
            : `<span class="fs-node">💬 Single Reply</span>`;
          return `
            <div class="fs-card ${f.isActive === false ? 'inactive' : ''}">
              <div class="fs-card-top">
                <div>
                  <div style="font-weight:800;font-size:0.95rem;color:#f8fafc;">${esc(f.name || f.trigger)}</div>
                  <div style="font-size:0.75rem;color:#94a3b8;margin-top:2px;">Trigger: <code style="color:#7dd3fc;">${esc(f.trigger)}</code> (${esc(f.matchType || 'contains')})</div>
                </div>
                <span class="fs-badge ${isCont ? 'fs-badge-cont' : 'fs-badge-single'}">${isCont ? `⚡ ${f.steps.length} Steps` : 'Single'}</span>
              </div>
              <div class="fs-chain">${chainHtml}</div>
              <div style="display:flex;gap:12px;font-size:0.73rem;color:#94a3b8;">
                <span>Triggers: <strong style="color:#f8fafc;">${Number(f.triggerCount) || 0}</strong></span>
                <span>Completed: <strong style="color:#34d399;">${Number(f.completedCount) || 0}</strong></span>
                <span>TTL: <strong style="color:#f8fafc;">${Number(f.ttlMinutes) || 30}m</strong></span>
              </div>
              <div class="fs-actions">
                <button type="button" class="fs-btn" data-fs-act="test" data-fs-id="${esc(f.id)}">▶ Test</button>
                <button type="button" class="fs-btn" data-fs-act="edit" data-fs-id="${esc(f.id)}">✏️ Edit</button>
                <button type="button" class="fs-btn" data-fs-act="toggle" data-fs-id="${esc(f.id)}">${f.isActive === false ? 'Enable' : 'Pause'}</button>
                <button type="button" class="fs-btn fs-btn-danger" data-fs-act="delete" data-fs-id="${esc(f.id)}">🗑</button>
              </div>
            </div>`;
        }).join('')}</div>`;

    root.innerHTML = `
      <div class="fs-header">
        <div>
          <h3 style="margin:0;font-family:'Space Grotesk',sans-serif;font-size:1.18rem;font-weight:800;color:#f8fafc;">⚡ Continuous Flow Studio</h3>
          <p style="margin:4px 0 0;font-size:0.8rem;color:#94a3b8;">Multi-step conversation chains, buttons/branching, variable capture (<code>{{name}}</code>, <code>{{item}}</code>), AI & Human handoff — escape anytime with <code>0</code> or <code>cancel</code>.</p>
        </div>
        <button type="button" class="fs-btn-primary" id="fs-new-btn">+ New Continuous Flow</button>
      </div>
      <div class="fs-stats">
        <div class="fs-stat"><div class="fs-stat-lbl">Total Flows</div><div class="fs-stat-val">${total}</div></div>
        <div class="fs-stat"><div class="fs-stat-lbl">Continuous Flows</div><div class="fs-stat-val" style="color:#34d399;">${contCount}</div></div>
        <div class="fs-stat"><div class="fs-stat-lbl">Live Sessions</div><div class="fs-stat-val" style="color:#38bdf8;">${state.activeSessionsCount}</div></div>
        <div class="fs-stat"><div class="fs-stat-lbl">Total Triggers</div><div class="fs-stat-val" style="color:#fbbf24;">${totalTriggers}</div></div>
      </div>
      <div class="fs-tpl-bar">
        <span style="font-size:0.75rem;color:#94a3b8;align-self:center;margin-right:4px;">Starter Templates:</span>
        ${TEMPLATES.map((t, i) => `<button type="button" class="fs-tpl-btn" data-fs-tpl="${i}">+ ${esc(t.name)}</button>`).join('')}
      </div>
      ${cardsHtml}
    `;

    root.querySelector('#fs-new-btn')?.addEventListener('click', () => openEditor(null));
    root.querySelectorAll('[data-fs-tpl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-fs-tpl'));
        const tpl = JSON.parse(JSON.stringify(TEMPLATES[idx]));
        openEditor(tpl);
      });
    });
    root.querySelectorAll('[data-fs-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-fs-act');
        const id = btn.getAttribute('data-fs-id');
        const flow = state.flows.find(x => x.id === id);
        if (!flow) return;
        if (act === 'edit') openEditor(JSON.parse(JSON.stringify(flow)));
        if (act === 'test') openSimulator(flow);
        if (act === 'toggle') {
          await apiPost('/api/flows/update', { id: flow.id, isActive: flow.isActive === false });
          loadFlows();
        }
        if (act === 'delete') {
          if (!confirm(`Delete flow "${flow.name || flow.trigger}"?`)) return;
          await apiPost('/api/flows/delete', { id: flow.id });
          loadFlows();
        }
      });
    });
  }

  function closeModal() {
    document.getElementById('omnisix-flows-modal')?.remove();
  }

  function openEditor(flowObj) {
    closeModal();
    state.editingFlow = flowObj
      ? {
          ...flowObj,
          steps: Array.isArray(flowObj.steps) && flowObj.steps.length > 0
            ? flowObj.steps
            : [{ id: 's1', type: 'message', text: flowObj.response || '', captureVar: '', nextStepId: 'end', options: [] }]
        }
      : {
          name: '',
          trigger: '',
          matchType: 'contains',
          priority: 5,
          ttlMinutes: 30,
          isActive: true,
          steps: [
            {
              id: 's1',
              type: 'buttons',
              text: 'ආයුබෝවන් {{name}}! ඔබට අවශ්‍ය සේවාව තෝරන්න:',
              captureVar: 'choice',
              nextStepId: '',
              options: [
                { key: '1', label: 'Prices & Info', nextStepId: 's2' },
                { key: '2', label: 'Talk to Agent', nextStepId: 's3' }
              ]
            },
            { id: 's2', type: 'ai_handoff', text: 'අපගේ AI සහායකයා දැන් ඔබට විස්තර ලබා දෙයි!', captureVar: '', nextStepId: 'end', options: [] },
            { id: 's3', type: 'human_handoff', text: 'අපගේ නිලධාරියෙකු සුළු මොහොතකින් ඔබ හා සම්බන්ධ වනු ඇත. 🙏', captureVar: '', nextStepId: 'end', options: [] }
          ]
        };

    const backdrop = document.createElement('div');
    backdrop.id = 'omnisix-flows-modal';
    backdrop.className = 'fs-backdrop';
    document.body.appendChild(backdrop);

    const draw = () => {
      const f = state.editingFlow;
      const stepOpts = (selected) =>
        `<option value="end" ${!selected || selected === 'end' ? 'selected' : ''}>End Flow</option>` +
        f.steps.map(st => `<option value="${esc(st.id)}" ${selected === st.id ? 'selected' : ''}>→ ${esc(st.id)}</option>`).join('');

      backdrop.innerHTML = `
        <div class="fs-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="margin:0;font-size:1.1rem;">${f.id ? 'Edit Continuous Flow' : 'Create Continuous Flow'}</h3>
            <button type="button" class="fs-btn" id="fs-close-btn">✕ Close</button>
          </div>
          <div class="fs-row">
            <div><label style="font-size:0.74rem;color:#94a3b8;">Flow Name</label><input class="fs-inp" id="fs-f-name" value="${esc(f.name || '')}" placeholder="e.g. Order Booking Flow"></div>
            <div><label style="font-size:0.74rem;color:#94a3b8;">Trigger Keywords (comma-separated)</label><input class="fs-inp" id="fs-f-trig" value="${esc(f.trigger || '')}" placeholder="order, buy, price"></div>
            <div><label style="font-size:0.74rem;color:#94a3b8;">Match Type</label>
              <select class="fs-sel" id="fs-f-match">
                <option value="contains" ${f.matchType === 'contains' ? 'selected' : ''}>Contains</option>
                <option value="exact" ${f.matchType === 'exact' ? 'selected' : ''}>Exact Match</option>
                <option value="starts_with" ${f.matchType === 'starts_with' ? 'selected' : ''}>Starts With</option>
                <option value="regex" ${f.matchType === 'regex' ? 'selected' : ''}>Regex</option>
              </select>
            </div>
            <div><label style="font-size:0.74rem;color:#94a3b8;">TTL (mins)</label><input class="fs-inp" type="number" min="5" max="1440" id="fs-f-ttl" value="${Number(f.ttlMinutes) || 30}"></div>
            <div><label style="font-size:0.74rem;color:#94a3b8;">Priority</label><input class="fs-inp" type="number" id="fs-f-prio" value="${Number(f.priority) || 0}"></div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin:14px 0 8px;">
            <strong style="font-size:0.88rem;">Steps Chain (${f.steps.length})</strong>
            <button type="button" class="fs-btn" id="fs-add-step">+ Add Step</button>
          </div>
          <div id="fs-steps-list">
            ${f.steps.map((s, idx) => `
              <div class="fs-step-card" data-step-idx="${idx}">
                <div class="fs-row" style="grid-template-columns:80px 1fr 130px 130px 36px;align-items:end;margin-bottom:6px;">
                  <div><label style="font-size:0.68rem;color:#94a3b8;">Step ID</label><input class="fs-inp" data-k="id" value="${esc(s.id)}"></div>
                  <div><label style="font-size:0.68rem;color:#94a3b8;">Type</label>
                    <select class="fs-sel" data-k="type">
                      ${Object.entries(STEP_META).map(([k, v]) => `<option value="${k}" ${s.type === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}
                    </select>
                  </div>
                  <div><label style="font-size:0.68rem;color:#94a3b8;">Save Var</label><input class="fs-inp" data-k="captureVar" value="${esc(s.captureVar || '')}" placeholder="e.g. item"></div>
                  <div><label style="font-size:0.68rem;color:#94a3b8;">Next Step</label><select class="fs-sel" data-k="nextStepId">${stepOpts(s.nextStepId)}</select></div>
                  <button type="button" class="fs-btn fs-btn-danger" data-del-step="${idx}" title="Delete step">🗑</button>
                </div>
                <textarea class="fs-ta" data-k="text" placeholder="Message text (use {{name}}, {{store}}, {{var}})">${esc(s.text || '')}</textarea>
                ${s.type === 'image' ? `<div style="margin-top:6px;"><label style="font-size:0.68rem;color:#f472b6;">Image HTTPS URL</label><input class="fs-inp" data-k="mediaUrl" value="${esc(s.mediaUrl || '')}" placeholder="https://example.com/product.jpg"></div>` : ''}
                ${s.type === 'webhook' ? `<div style="margin-top:6px;"><label style="font-size:0.68rem;color:#60a5fa;">Webhook HTTPS URL (POST captured vars)</label><input class="fs-inp" data-k="webhookUrl" value="${esc(s.webhookUrl || '')}" placeholder="https://hooks.example.com/flow"></div>` : ''}
                ${s.type === 'create_order' ? `<div style="margin-top:6px;font-size:0.71rem;color:#4ade80;">Creates a Pending Order automatically using captured <code>{{item}}</code>, <code>{{address}}</code>, <code>{{amount}}</code>, and <code>{{name}}</code>.</div>` : ''}
                ${s.type === 'buttons' ? `
                  <div style="margin-top:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-size:0.72rem;color:#34d399;font-weight:700;">Branching Options (reply 1, 2, 3...)</span>
                      <button type="button" class="fs-btn" data-add-opt="${idx}">+ Option</button>
                    </div>
                    ${(s.options || []).map((o, oIdx) => `
                      <div class="fs-opt-row">
                        <input class="fs-inp" data-opt-k="key" data-si="${idx}" data-oi="${oIdx}" value="${esc(o.key || (oIdx + 1))}">
                        <input class="fs-inp" data-opt-k="label" data-si="${idx}" data-oi="${oIdx}" value="${esc(o.label || '')}" placeholder="Button label">
                        <select class="fs-sel" data-opt-k="nextStepId" data-si="${idx}" data-oi="${oIdx}">${stepOpts(o.nextStepId)}</select>
                        <button type="button" class="fs-btn fs-btn-danger" data-del-opt="${idx}:${oIdx}">✕</button>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
            <button type="button" class="fs-btn" id="fs-test-draft">▶ Test Draft</button>
            <button type="button" class="fs-btn-primary" id="fs-save-btn">💾 Save Continuous Flow</button>
          </div>
        </div>
      `;

      const syncMeta = () => {
        f.name = backdrop.querySelector('#fs-f-name').value.trim();
        f.trigger = backdrop.querySelector('#fs-f-trig').value.trim();
        f.matchType = backdrop.querySelector('#fs-f-match').value;
        f.ttlMinutes = Number(backdrop.querySelector('#fs-f-ttl').value) || 30;
        f.priority = Number(backdrop.querySelector('#fs-f-prio').value) || 0;
      };

      backdrop.querySelector('#fs-close-btn').onclick = closeModal;
      backdrop.querySelector('#fs-add-step').onclick = () => {
        syncMeta();
        f.steps.push({ id: `s${f.steps.length + 1}`, type: 'message', text: '', captureVar: '', nextStepId: 'end', options: [] });
        draw();
      };
      backdrop.querySelectorAll('[data-step-idx]').forEach(card => {
        const si = Number(card.getAttribute('data-step-idx'));
        card.querySelectorAll('[data-k]').forEach(inp => {
          const k = inp.getAttribute('data-k');
          inp.oninput = inp.onchange = () => {
            f.steps[si][k] = inp.value;
            if (k === 'type') {
              if (inp.value === 'buttons' && (!f.steps[si].options || f.steps[si].options.length === 0)) {
                f.steps[si].options = [{ key: '1', label: 'Option 1', nextStepId: 'end' }];
              }
              draw();
            }
          };
        });
      });
      backdrop.querySelectorAll('[data-opt-k]').forEach(inp => {
        inp.oninput = inp.onchange = () => {
          const si = Number(inp.getAttribute('data-si'));
          const oi = Number(inp.getAttribute('data-oi'));
          const k = inp.getAttribute('data-opt-k');
          f.steps[si].options[oi][k] = inp.value;
        };
      });
      backdrop.querySelectorAll('[data-del-step]').forEach(btn => {
        btn.onclick = () => {
          syncMeta();
          const si = Number(btn.getAttribute('data-del-step'));
          if (f.steps.length <= 1) return;
          f.steps.splice(si, 1);
          draw();
        };
      });
      backdrop.querySelectorAll('[data-add-opt]').forEach(btn => {
        btn.onclick = () => {
          syncMeta();
          const si = Number(btn.getAttribute('data-add-opt'));
          if (!Array.isArray(f.steps[si].options)) f.steps[si].options = [];
          const nextKey = String(f.steps[si].options.length + 1);
          f.steps[si].options.push({ key: nextKey, label: `Option ${nextKey}`, nextStepId: 'end' });
          draw();
        };
      });
      backdrop.querySelectorAll('[data-del-opt]').forEach(btn => {
        btn.onclick = () => {
          syncMeta();
          const [si, oi] = btn.getAttribute('data-del-opt').split(':').map(Number);
          f.steps[si].options.splice(oi, 1);
          draw();
        };
      });
      backdrop.querySelector('#fs-test-draft').onclick = () => {
        syncMeta();
        openSimulator(JSON.parse(JSON.stringify(f)));
      };
      backdrop.querySelector('#fs-save-btn').onclick = async () => {
        syncMeta();
        if (!f.trigger) {
          alert('Please enter at least one trigger keyword.');
          return;
        }
        const payload = {
          ...(f.id ? { id: f.id } : {}),
          name: f.name || f.trigger,
          trigger: f.trigger,
          matchType: f.matchType,
          priority: f.priority,
          ttlMinutes: f.ttlMinutes,
          mode: 'continuous',
          response: f.steps[0]?.text || '',
          steps: f.steps,
          isActive: f.isActive !== false
        };
        const resp = await apiPost(f.id ? '/api/flows/update' : '/api/flows', payload);
        if (resp && resp.ok) {
          closeModal();
          loadFlows();
        } else {
          alert('Failed to save flow: ' + (resp?.error || 'Unknown error'));
        }
      };
    };

    draw();
  }

  function openSimulator(flowObj) {
    closeModal();
    state.simFlow = flowObj;
    state.simSession = null;
    state.simLog = [
      { role: 'sys', text: `Testing "${flowObj.name || flowObj.trigger}" — send trigger: ${String(flowObj.trigger || '').split(',')[0]}` }
    ];

    const backdrop = document.createElement('div');
    backdrop.id = 'omnisix-flows-modal';
    backdrop.className = 'fs-backdrop';
    document.body.appendChild(backdrop);

    const draw = () => {
      backdrop.innerHTML = `
        <div class="fs-modal" style="max-width:560px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="margin:0;font-size:1.05rem;">▶ Live Flow Simulator</h3>
            <button type="button" class="fs-btn" id="fs-sim-close">✕ Close</button>
          </div>
          <div class="fs-chat" id="fs-sim-chat">
            ${state.simLog.map(m => `<div class="fs-msg-${m.role}">${esc(m.text)}</div>`).join('')}
          </div>
          <form id="fs-sim-form" style="display:flex;gap:8px;">
            <input class="fs-inp" id="fs-sim-inp" placeholder="Type message or option (e.g. ${esc(String(flowObj.trigger || '').split(',')[0])}, 1, cancel)" autocomplete="off">
            <button type="submit" class="fs-btn-primary">Send</button>
          </form>
          <div style="display:flex;justify-content:space-between;margin-top:8px;">
            <button type="button" class="fs-btn" id="fs-sim-reset">↺ Reset</button>
            <span style="font-size:0.72rem;color:#94a3b8;align-self:center;">${state.simSession ? `Active Step: ${esc(state.simSession.stepId)}` : 'No active session'}</span>
          </div>
        </div>
      `;
      const chatBox = backdrop.querySelector('#fs-sim-chat');
      chatBox.scrollTop = chatBox.scrollHeight;
      backdrop.querySelector('#fs-sim-close').onclick = closeModal;
      backdrop.querySelector('#fs-sim-reset').onclick = () => {
        state.simSession = null;
        state.simLog = [{ role: 'sys', text: `Session reset — send trigger: ${String(flowObj.trigger || '').split(',')[0]}` }];
        draw();
      };
      backdrop.querySelector('#fs-sim-form').onsubmit = async (e) => {
        e.preventDefault();
        const inp = backdrop.querySelector('#fs-sim-inp');
        const msg = inp.value.trim();
        if (!msg) return;
        inp.value = '';
        state.simLog.push({ role: 'user', text: msg });
        const resp = await apiPost('/api/flows/simulate', {
          message: msg,
          session: state.simSession,
          flow: state.simFlow
        });
        if (resp && resp.ok) {
          state.simSession = resp.session || null;
          const r = resp.result || {};
          if (r.cancelled) state.simLog.push({ role: 'sys', text: 'Flow cancelled — returned to AI.' });
          else if (r.handled && r.reply) {
            state.simLog.push({ role: 'bot', text: r.reply });
            if (Array.isArray(r.sideEffects)) {
              for (const fx of r.sideEffects) {
                if (fx.type === 'image') state.simLog.push({ role: 'sys', text: `🖼️ Sends Image: ${fx.mediaUrl}` });
                if (fx.type === 'create_order') state.simLog.push({ role: 'sys', text: `🛒 Creates Order (item="${fx.vars?.item || fx.vars?.input || 'Flow Order'}")` });
                if (fx.type === 'webhook') state.simLog.push({ role: 'sys', text: `🔗 Fires Webhook POST: ${fx.webhookUrl}` });
              }
            }
            if (r.action === 'mute_for_human') state.simLog.push({ role: 'sys', text: 'Action: Muted AI for Human Handoff' });
            if (r.action === 'ai_handoff') state.simLog.push({ role: 'sys', text: 'Action: Handed off to Gemini AI with captured vars' });
            if (r.completed && !r.action) state.simLog.push({ role: 'sys', text: 'Flow completed ✅' });
          } else {
            state.simLog.push({ role: 'sys', text: 'No flow step matched — Gemini AI would handle this message.' });
          }
        } else {
          state.simLog.push({ role: 'sys', text: 'Simulator error: ' + (resp?.error || 'unknown') });
        }
        draw();
      };
      backdrop.querySelector('#fs-sim-inp')?.focus();
    };

    draw();
  }

  function mount() {
    const tab = document.getElementById('tab-flows');
    if (!tab || document.getElementById('omnisix-flows-studio')) return;
    injectStyles();
    const container = document.createElement('div');
    container.id = 'omnisix-flows-studio';
    container.className = 'fs-root';
    tab.appendChild(container);
    loadFlows();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  // Re-load when user clicks into the Flows tab
  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest && e.target.closest('[onclick*="flows"]');
    if (btn) setTimeout(loadFlows, 250);
  });
})();
