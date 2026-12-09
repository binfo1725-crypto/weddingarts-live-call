(function () {
  // 1. Register Service Worker for Installable PWA
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  let deferredPrompt = null;
  const DISMISS_KEY = 'omnisix_pwa_banner_dismissed_v1';

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const isIOS = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  function updateInstallButtons(visible) {
    document.querySelectorAll('.pwa-install-trigger').forEach((el) => {
      el.style.display = visible ? 'inline-flex' : 'none';
    });
  }

  function showFloatingBanner() {
    if (isStandalone()) return;
    if (localStorage.getItem(DISMISS_KEY) === '1') return;
    if (document.getElementById('omnisix-pwa-banner')) return;

    const banner = document.createElement('div');
    banner.id = 'omnisix-pwa-banner';
    banner.style.cssText = [
      'position:fixed',
      'left:12px',
      'right:12px',
      'bottom:74px',
      'z-index:9998',
      'max-width:460px',
      'margin:0 auto',
      'background:linear-gradient(135deg,#0f172a 0%,#064e3b 100%)',
      'border:1px solid rgba(16,185,129,0.45)',
      'border-radius:16px',
      'padding:12px 14px',
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:10px',
      'box-shadow:0 12px 32px rgba(0,0,0,0.55)',
      'color:#f8fafc',
      'font-family:inherit'
    ].join(';');

    banner.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        <img src="/app-icon.png" alt="OmniSix AI" style="width:40px;height:40px;border-radius:10px;flex-shrink:0;border:1px solid rgba(255,255,255,0.15);">
        <div style="min-width:0;">
          <div style="font-weight:800;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Install OmniSix AI App</div>
          <div style="font-size:0.72rem;color:#a7f3d0;">Home Screen එකට දාගෙන App එකක් වගේ Use කරන්න</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        <button type="button" id="omnisix-pwa-install-now" style="background:#10b981;color:#052e16;border:none;border-radius:10px;padding:8px 12px;font-weight:800;font-size:0.78rem;cursor:pointer;">Install</button>
        <button type="button" id="omnisix-pwa-dismiss" aria-label="Close" style="background:rgba(255,255,255,0.1);color:#cbd5e1;border:none;border-radius:8px;width:28px;height:28px;font-size:1rem;cursor:pointer;">×</button>
      </div>
    `;

    document.body.appendChild(banner);
    document.getElementById('omnisix-pwa-install-now').onclick = () => window.triggerOmniSixPWAInstall();
    document.getElementById('omnisix-pwa-dismiss').onclick = () => {
      localStorage.setItem(DISMISS_KEY, '1');
      banner.remove();
    };
  }

  function showIOSModal() {
    let modal = document.getElementById('omnisix-ios-install-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'omnisix-ios-install-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.75);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;';
      modal.innerHTML = `
        <div style="background:#111827;border:1px solid rgba(16,185,129,0.4);border-radius:18px;max-width:360px;width:100%;padding:22px;color:#f8fafc;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
          <img src="/app-icon.png" alt="OmniSix AI" style="width:56px;height:56px;border-radius:14px;margin-bottom:10px;">
          <h3 style="font-size:1.05rem;font-weight:800;margin-bottom:8px;">iPhone / iPad හි Install කරගන්න</h3>
          <p style="font-size:0.84rem;color:#cbd5e1;line-height:1.5;margin-bottom:14px;">
            1. Safari පහළ ඇති <strong>Share (⬆️)</strong> icon එක ඔබන්න.<br>
            2. <strong>"Add to Home Screen"</strong> තෝරා <strong>Add</strong> ඔබන්න.
          </p>
          <button type="button" onclick="document.getElementById('omnisix-ios-install-modal').remove()" style="width:100%;padding:11px;border-radius:10px;border:none;background:#10b981;color:#052e16;font-weight:800;font-size:0.9rem;cursor:pointer;">හරි, තේරුණා</button>
        </div>
      `;
      document.body.appendChild(modal);
    }
  }

  window.triggerOmniSixPWAInstall = async function () {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          const b = document.getElementById('omnisix-pwa-banner');
          if (b) b.remove();
          updateInstallButtons(false);
        }
      } catch (_) {}
      deferredPrompt = null;
      return;
    }
    if (isIOS() && !isStandalone()) {
      showIOSModal();
      return;
    }
    alert('Browser menu (⋮) වෙතින් "Install App" හෝ "Add to Home Screen" තෝරන්න.');
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateInstallButtons(true);
    setTimeout(showFloatingBanner, 1800);
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    updateInstallButtons(false);
    const b = document.getElementById('omnisix-pwa-banner');
    if (b) b.remove();
  });

  document.addEventListener('DOMContentLoaded', () => {
    if (isStandalone()) {
      updateInstallButtons(false);
      return;
    }
    if (isIOS()) {
      updateInstallButtons(true);
      setTimeout(showFloatingBanner, 2500);
    }
  });
})();
