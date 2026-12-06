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
})();
