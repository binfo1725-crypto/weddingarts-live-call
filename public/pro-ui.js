/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — Enterprise Toast Notification System & UI Polish (pro-ui.js)
   Replaces native browser alert() dialogs with crisp Linear/Vercel-style toasts.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixProUiLoaded) return;
  window.__omniSixProUiLoaded = true;

  function ensureToastContainer() {
    let el = document.getElementById('omnisix-toast-stack');
    if (!el) {
      el = document.createElement('div');
      el.id = 'omnisix-toast-stack';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  function classifyToast(message, explicitType) {
    if (explicitType) return explicitType;
    const m = String(message || '').toLowerCase();
    if (/^(✅|🎉|⚡|📋|💾|✈️|🗜️)|success|saved|verified|copied|connected|updated|compacted|passed/.test(m)) return 'success';
    if (/^(❌|🚫)|error|failed|invalid|unauthorized|forbidden|blocked/.test(m)) return 'error';
    if (/^(⚠️|⏳)|please |warning|expired|paused|required/.test(m)) return 'warn';
    return 'info';
  }

  function showToast(message, type) {
    const text = String(message == null ? '' : message).trim();
    if (!text) return;
    const kind = classifyToast(text, type);
    const stack = ensureToastContainer();

    const toast = document.createElement('div');
    toast.className = `omnisix-toast omnisix-toast--${kind}`;

    const dot = document.createElement('span');
    dot.className = 'omnisix-toast__dot';

    const body = document.createElement('div');
    body.className = 'omnisix-toast__body';
    body.textContent = text;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'omnisix-toast__close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dismiss');

    const dismiss = () => {
      if (toast.dataset.closing) return;
      toast.dataset.closing = '1';
      toast.classList.add('omnisix-toast--out');
      setTimeout(() => toast.remove(), 200);
    };
    closeBtn.onclick = dismiss;
    toast.onclick = (e) => { if (e.target === toast) dismiss(); };

    toast.appendChild(dot);
    toast.appendChild(body);
    toast.appendChild(closeBtn);
    stack.appendChild(toast);

    while (stack.children.length > 5) {
      stack.firstElementChild.remove();
    }

    const duration = kind === 'error' ? 6000 : 4200;
    setTimeout(dismiss, duration);
  }

  window.showToast = showToast;
  window.__nativeAlert = window.alert.bind(window);
  window.alert = function (msg) {
    try {
      if (document.body) {
        showToast(msg);
      } else {
        window.__nativeAlert(msg);
      }
    } catch (_) {
      window.__nativeAlert(msg);
    }
  };

  // ─── Crisp Light / Dark Executive Theme Toggle ─────────────────────────────
  const THEME_STORAGE_KEY = 'omnisix_pro_theme';

  function applyProTheme(mode, notify = false) {
    const theme = mode === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-pro-theme', theme);
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (_) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f8fafc' : '#09090b');
    const btn = document.getElementById('omnisix-theme-toggle-btn');
    if (btn) {
      btn.innerHTML = theme === 'light'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>Dark</span>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg><span>Light</span>';
      btn.title = theme === 'light' ? 'Switch to Obsidian Dark Mode' : 'Switch to Crisp Light Mode';
    }
    if (notify) {
      showToast(theme === 'light' ? 'Switched to Crisp Light Mode' : 'Switched to Obsidian Dark Mode', 'info');
    }
  }

  window.setProTheme = (mode) => applyProTheme(mode, true);
  window.toggleProTheme = () => {
    const cur = document.documentElement.getAttribute('data-pro-theme') === 'light' ? 'light' : 'dark';
    applyProTheme(cur === 'light' ? 'dark' : 'light', true);
  };

  function mountThemeToggleButton() {
    if (document.getElementById('omnisix-theme-toggle-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'omnisix-theme-toggle-btn';
    btn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;';
    btn.onclick = window.toggleProTheme;
    const navRight = document.querySelector('header.navbar .nav-right, #admin-header .nav-right');
    const slot = document.getElementById('nav-theme-slot');
    const header = document.getElementById('admin-header') || document.querySelector('header.navbar');
    if (slot && slot.parentNode) {
      slot.parentNode.replaceChild(btn, slot);
    } else if (navRight) {
      const moreWrap = navRight.querySelector('.nav-more-wrap');
      if (moreWrap) navRight.insertBefore(btn, moreWrap);
      else navRight.appendChild(btn);
    } else if (header) {
      header.appendChild(btn);
    } else {
      btn.style.position = 'fixed';
      btn.style.bottom = '16px';
      btn.style.right = '16px';
      btn.style.zIndex = '99999';
      document.body.appendChild(btn);
    }
    const saved = (function () {
      try { return localStorage.getItem(THEME_STORAGE_KEY) || 'dark'; } catch (_) { return 'dark'; }
    })();
    applyProTheme(saved, false);
  }

  function initNavbarQuickMenu() {
    const btn = document.getElementById('nav-more-menu-btn');
    const pop = document.getElementById('nav-more-popover');
    if (!btn || !pop || btn.__omnisixBound) return;
    btn.__omnisixBound = true;

    const closePop = () => {
      pop.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    };

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !pop.classList.contains('open');
      pop.classList.toggle('open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    pop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target && e.target.closest('button[data-close-popover="1"]')) {
        closePop();
      }
    });

    document.addEventListener('click', closePop);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePop();
    });
  }

  function updateActiveVoiceBadge(voiceName) {
    const clean = String(voiceName || '').trim() || 'Leda';
    const subEl = document.getElementById('metric-active-voice-label');
    if (subEl) subEl.textContent = `Gemini 2.5 · ${clean} Voice Active`;
    const pulseEl = document.getElementById('overview-voice-pulse-badge');
    if (pulseEl) pulseEl.textContent = `🎙️ ${clean} Studio`;
  }
  window.updateActiveVoiceBadge = updateActiveVoiceBadge;

  function renderExecutivePulseChart(orders = [], chats = [], waConnected = null, voiceName = '') {
    const chartEl = document.getElementById('overview-7day-chart');
    const waDot = document.getElementById('overview-wa-pulse-dot');
    const waText = document.getElementById('overview-wa-pulse-text');
    if (voiceName) updateActiveVoiceBadge(voiceName);

    if (waDot && waText && waConnected !== null && waConnected !== undefined) {
      waDot.style.background = waConnected ? '#10b981' : '#f59e0b';
      waDot.style.boxShadow = waConnected ? '0 0 8px rgba(16,185,129,0.75)' : '0 0 8px rgba(245,158,11,0.65)';
      waText.textContent = waConnected ? 'WhatsApp Cloud Connected (24/7)' : 'WhatsApp Standby / Link QR';
      waText.style.color = waConnected ? '#34d399' : '#fbbf24';
    }

    if (!chartEl) return;

    const dayBuckets = [];
    const now = (typeof window.getOmniSixSyncedNow === 'function') ? window.getOmniSixSyncedNow() : new Date();
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const mapByKey = new Map();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const bucket = { key, label: i === 0 ? 'Today' : dayNames[d.getDay()], orders: 0, chats: 0 };
      dayBuckets.push(bucket);
      mapByKey.set(key, bucket);
    }

    const touchRecord = (tsRaw, kind) => {
      if (!tsRaw) return;
      const d = new Date(tsRaw);
      if (Number.isNaN(d.getTime())) return;
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const b = mapByKey.get(key);
      if (b) b[kind] += 1;
    };

    if (Array.isArray(orders)) orders.forEach(o => touchRecord(o?.createdAt || o?.updatedAt || o?.date, 'orders'));
    if (Array.isArray(chats)) chats.forEach(c => touchRecord(c?.lastMessageAt || c?.updatedAt || c?.createdAt, 'chats'));

    const maxTotal = Math.max(1, ...dayBuckets.map(b => b.orders * 2 + b.chats));
    chartEl.innerHTML = '';

    for (const b of dayBuckets) {
      const score = b.orders * 2 + b.chats;
      const pct = score > 0 ? Math.max(18, Math.round((score / maxTotal) * 100)) : 12;

      const col = document.createElement('div');
      col.className = 'exec-spark-col';
      col.title = `${b.label}: ${b.chats} chats, ${b.orders} orders`;

      const barWrap = document.createElement('div');
      barWrap.className = 'exec-spark-track';

      const bar = document.createElement('div');
      bar.className = score > 0 ? 'exec-spark-bar active' : 'exec-spark-bar idle';
      bar.style.height = `${pct}%`;

      const lbl = document.createElement('div');
      lbl.className = 'exec-spark-label';
      lbl.textContent = b.label;

      barWrap.appendChild(bar);
      col.appendChild(barWrap);
      col.appendChild(lbl);
      chartEl.appendChild(col);
    }
  }
  window.renderExecutivePulseChart = renderExecutivePulseChart;

  // Apply saved theme immediately to avoid flash
  try {
    const initTheme = localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
    document.documentElement.setAttribute('data-pro-theme', initTheme);
  } catch (_) {}

  // ─── White-Label Agency Live Branding Auto-Apply ────────────────────────────
  function applyWhiteLabelBranding(brand) {
    if (!brand || typeof brand !== 'object') return;
    try {
      if (brand.brandName) {
        document.querySelectorAll('.whatzi-brand-title').forEach(el => { el.textContent = brand.brandName; });
        if (document.title && /OmniSix/i.test(document.title)) {
          document.title = document.title.replace(/OmniSix AI/gi, brand.brandName);
        }
      }
      if (brand.footerText || brand.brandName) {
        document.querySelectorAll('.whatzi-footer-title').forEach(el => {
          el.textContent = brand.footerText || (brand.brandName + ' CRM');
        });
      }
      if (brand.logoUrl && /^https?:\/\//i.test(brand.logoUrl)) {
        document.querySelectorAll('.whatzi-brand-logo-circle').forEach(el => {
          el.innerHTML = '';
          const img = document.createElement('img');
          img.src = brand.logoUrl;
          img.alt = brand.brandName || 'Brand';
          img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;';
          el.appendChild(img);
        });
      }
      if (brand.primaryColor && /^#[0-9a-fA-F]{6}$/.test(brand.primaryColor)) {
        document.documentElement.style.setProperty('--accent-emerald', brand.primaryColor);
        document.documentElement.style.setProperty('--brand-primary', brand.primaryColor);
      }
      if (brand.accentColor && /^#[0-9a-fA-F]{6}$/.test(brand.accentColor)) {
        document.documentElement.style.setProperty('--brand-accent', brand.accentColor);
      }
    } catch (_) {}
  }
  window.applyWhiteLabelBranding = applyWhiteLabelBranding;

  function fetchAndApplyWhiteLabel() {
    fetch('/api/agency/branding')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && d.ok && d.branding) applyWhiteLabelBranding(d.branding); })
      .catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      mountThemeToggleButton();
      initNavbarQuickMenu();
      renderExecutivePulseChart();
      fetchAndApplyWhiteLabel();
    });
  } else {
    mountThemeToggleButton();
    initNavbarQuickMenu();
    renderExecutivePulseChart();
    fetchAndApplyWhiteLabel();
  }
})();
