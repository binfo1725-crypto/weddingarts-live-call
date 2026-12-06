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
      btn.textContent = theme === 'light' ? '🌙 Dark' : '☀️ Light';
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
    btn.onclick = window.toggleProTheme;
    const header = document.getElementById('admin-header') || document.querySelector('header.navbar');
    if (header) {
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
      fetchAndApplyWhiteLabel();
    });
  } else {
    mountThemeToggleButton();
    fetchAndApplyWhiteLabel();
  }
})();
