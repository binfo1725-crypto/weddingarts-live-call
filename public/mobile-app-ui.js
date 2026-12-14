/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — Executive Mobile App UI Controller (mobile-app-ui.js)
   Clean Top App Bar, Typographic Quick-Nav Strip, 5-Button SVG Bottom Nav &
   Slide-Up App Launcher Sheet with Store Switcher, Quick Actions & Search.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixMobileUiLoaded) return;
  window.__omniSixMobileUiLoaded = true;

  function enforceLtr() {
    if (document.documentElement.getAttribute('dir') === 'rtl') {
      document.documentElement.setAttribute('dir', 'ltr');
    }
    document.documentElement.dir = 'ltr';
    if (document.body && document.body.getAttribute('dir') === 'rtl') {
      document.body.setAttribute('dir', 'ltr');
    }
    try {
      if (localStorage.getItem('omnisix_dir') === 'rtl') {
        localStorage.setItem('omnisix_dir', 'ltr');
      }
    } catch (_) {}
  }

  enforceLtr();

  const MOBILE_TAB_TITLES = {
    overview: 'Overview',
    inbox: 'Inbox',
    orders: 'Orders',
    whatsapp: 'WhatsApp',
    settings: 'Settings',
    products: 'Catalog',
    agents: 'AI Fleet',
    kanban: 'Kanban',
    broadcast: 'Broadcast',
    calls: 'Voice Logs',
    business: 'Dataset',
    stores: 'Stores',
    licenses: 'Licenses',
    audit: 'Security',
    flows: 'Flows',
    contacts: 'Contacts',
    forms: 'Forms',
    warmer: 'Warmer',
    team: 'Team',
    developer: 'API Docs',
    roi: 'ROI Calc',
    walinks: 'WA Links',
    logcat: 'Logcat',
    agency: 'Agency',
    nextgen: 'AI Lab'
  };

  const QUICK_TAB_CATALOG = [
    { tab: 'overview', label: 'Overview' },
    { tab: 'inbox', label: 'Inbox' },
    { tab: 'orders', label: 'Orders' },
    { tab: 'whatsapp', label: 'WhatsApp' },
    { tab: 'settings', label: '7-Day Hours' },
    { tab: 'products', label: 'Catalog' },
    { tab: 'agents', label: 'AI Fleet' },
    { tab: 'business', label: 'Dataset' },
    { tab: 'kanban', label: 'Kanban' },
    { tab: 'broadcast', label: 'Broadcast' },
    { tab: 'calls', label: 'Voice Logs' },
    { tab: 'stores', label: 'Stores' },
    { tab: 'licenses', label: 'Licenses' }
  ];

  const NAV_SVGS = {
    overview:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>',
    inbox:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
    orders:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    whatsapp:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M16 12h1"/><path d="M12 16v.01"/></svg>',
    menu:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/></svg>',
    phone:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    settings:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    theme:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" fill-opacity="0.22"/></svg>',
    globe:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
    logout:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    search:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    download:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'
  };

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.classList && el.classList.contains('hidden')) return false;
    const inlineDisplay = el.style && el.style.display;
    const inlineVis = el.style && el.style.visibility;
    if (inlineDisplay === 'none' || inlineVis === 'hidden' || (el.style && el.style.opacity === '0')) {
      return false;
    }
    return true;
  }

  function syncLockState() {
    const adminLock = document.getElementById('admin-lock-overlay');
    const portalGuard = document.getElementById('portal-auth-guard-overlay');
    const locked = isElementVisible(adminLock) || isElementVisible(portalGuard);
    document.body.classList.toggle('mob-ui-locked', locked);
  }

  function extractTabName(btn) {
    const oc = btn.getAttribute('onclick') || '';
    const m = oc.match(/showTab\(\s*['"]([^'"]+)['"]\s*\)/);
    return m ? m[1] : null;
  }

  function collectSidebarData() {
    const sidebar = document.querySelector('aside.sidebar');
    const sections = [];
    const availableTabs = new Set();
    if (!sidebar) return { sections, availableTabs };

    let currentCat = { title: 'Navigation', items: [] };
    const children = Array.from(sidebar.children);

    for (const child of children) {
      if (child.classList.contains('whatzi-nav-category')) {
        if (currentCat.items.length > 0) sections.push(currentCat);
        currentCat = { title: child.textContent.trim(), items: [] };
      } else if (child.classList.contains('tab-btn')) {
        const tab = extractTabName(child);
        if (!tab) continue;
        availableTabs.add(tab);
        const spanEl = child.querySelector('span:not(.whatzi-badge-new)');
        const badgeEl = child.querySelector('.whatzi-badge-new');
        const iconEl = child.querySelector('.nav-pro-icon svg');
        currentCat.items.push({
          tab,
          label: spanEl ? spanEl.textContent.trim() : tab,
          badge: badgeEl ? badgeEl.textContent.trim() : '',
          svgHtml: iconEl ? iconEl.outerHTML : NAV_SVGS.overview,
          onclickRaw: child.getAttribute('onclick') || ''
        });
      }
    }
    if (currentCat.items.length > 0) sections.push(currentCat);
    return { sections, availableTabs };
  }

  function getLangBadgeCode() {
    const sel = document.getElementById('ui-lang-switcher');
    const val = (sel && sel.value) || localStorage.getItem('omnisix_ui_lang') || 'en';
    if (val === 'si') return 'සිං';
    if (val === 'ta') return 'த';
    return 'EN';
  }

  function cycleLanguage() {
    const sel = document.getElementById('ui-lang-switcher');
    const order = ['en', 'si', 'ta'];
    const cur = (sel && sel.value) || localStorage.getItem('omnisix_ui_lang') || 'en';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    if (sel) sel.value = next;
    if (typeof window.changeUILanguage === 'function') {
      window.changeUILanguage(next);
    }
    updateLangButton();
  }

  function updateLangButton() {
    const code = getLangBadgeCode();
    const topBtn = document.getElementById('mob-lang-cycle-btn');
    if (topBtn) topBtn.textContent = code;
    const qaLang = document.getElementById('mob-qa-lang-label');
    if (qaLang) qaLang.textContent = 'Lang: ' + code;
  }

  function syncStoreMetadata() {
    const sel = document.getElementById('business-select');
    const portalBadge = document.getElementById('portal-header-store-badge');
    const metricStore = document.getElementById('metric-store-name');
    const subLabel = document.getElementById('mob-store-name-text');
    const sheetSel = document.getElementById('mob-sheet-store-select');
    const sheetAddBtn = document.getElementById('mob-sheet-new-store');
    const sheetPortalBadge = document.getElementById('mob-sheet-portal-store');

    let storeName = 'OmniSix AI Cloud';
    if (sel && sel.style.display !== 'none' && sel.options.length > 0) {
      const opt = sel.options[sel.selectedIndex] || sel.options[0];
      if (opt) storeName = opt.textContent.trim();
      if (sheetSel) {
        if (sheetSel.dataset.optionCount !== String(sel.options.length) || sheetSel.value !== sel.value) {
          sheetSel.innerHTML = '';
          Array.from(sel.options).forEach((o) => {
            const copy = document.createElement('option');
            copy.value = o.value;
            copy.textContent = o.textContent;
            sheetSel.appendChild(copy);
          });
          sheetSel.value = sel.value;
          sheetSel.dataset.optionCount = String(sel.options.length);
        }
        if (sheetSel.style.display !== 'block') sheetSel.style.display = 'block';
        if (sheetPortalBadge && sheetPortalBadge.style.display !== 'none') sheetPortalBadge.style.display = 'none';
      }
      if (sheetAddBtn && document.querySelector('.btn-add-store')) {
        if (sheetAddBtn.style.display !== 'inline-block') sheetAddBtn.style.display = 'inline-block';
      }
    } else {
      if (portalBadge && portalBadge.textContent && !portalBadge.textContent.includes('Loading')) {
        storeName = portalBadge.textContent.trim();
      } else if (metricStore && metricStore.textContent.trim()) {
        storeName = metricStore.textContent.trim();
      }
      if (sheetSel && sheetSel.style.display !== 'none') sheetSel.style.display = 'none';
      if (sheetAddBtn && sheetAddBtn.style.display !== 'none') sheetAddBtn.style.display = 'none';
      if (sheetPortalBadge) {
        if (sheetPortalBadge.style.display !== 'block') sheetPortalBadge.style.display = 'block';
        if (sheetPortalBadge.textContent !== storeName) sheetPortalBadge.textContent = storeName;
      }
    }

    const nextSub = storeName.replace(/\s*\(\s*\)$/, '');
    if (subLabel && subLabel.textContent !== nextSub) subLabel.textContent = nextSub;
  }

  function syncActiveTabUI(tabName) {
    const current = tabName || window.currentTab || 'overview';

    // Concise executive title (prevents clipped 30-char desktop headings)
    const bTitle = document.getElementById('whatzi-cur-page-title');
    const topTitle = document.getElementById('mob-page-title');
    if (topTitle) {
      topTitle.textContent =
        MOBILE_TAB_TITLES[current] ||
        (bTitle && bTitle.textContent.trim()) ||
        current.charAt(0).toUpperCase() + current.slice(1);
    }

    // Highlight top Settings gear icon when on Settings tab
    const settingsBtn = document.getElementById('mob-settings-btn');
    if (settingsBtn) {
      settingsBtn.classList.toggle('active', current === 'settings');
    }

    // Bottom navigation active highlight
    document.querySelectorAll('#omnisix-mob-bottomnav .mob-nav-item[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === current);
    });

    // Horizontal quick-nav tab highlight + lightweight centered rAF scroll
    const pillbar = document.getElementById('omnisix-mob-pillbar');
    document.querySelectorAll('#omnisix-mob-pillbar .mob-quick-pill').forEach((pill) => {
      const isMatch = pill.getAttribute('data-tab') === current;
      pill.classList.toggle('active', isMatch);
      if (isMatch && pillbar) {
        requestAnimationFrame(() => {
          const targetLeft = pill.offsetLeft - (pillbar.clientWidth / 2) + (pill.offsetWidth / 2);
          pillbar.scrollLeft = Math.max(0, targetLeft);
        });
      }
    });

    // App Menu Sheet tiles highlight
    document.querySelectorAll('#omnisix-mob-sheet .mob-app-tile').forEach((tile) => {
      tile.classList.toggle('active', tile.getAttribute('data-tab') === current);
    });

    syncStoreMetadata();
  }

  function renderSheetItems(sections, filterText) {
    const host = document.getElementById('mob-sheet-categories');
    if (!host) return;
    host.innerHTML = '';
    const q = String(filterText || '').trim().toLowerCase();

    sections.forEach((sec) => {
      const filtered = sec.items.filter((it) => {
        if (!q) return true;
        return (
          it.label.toLowerCase().includes(q) ||
          it.tab.toLowerCase().includes(q) ||
          sec.title.toLowerCase().includes(q)
        );
      });
      if (filtered.length === 0) return;

      const catEl = document.createElement('div');
      catEl.className = 'mob-sheet-cat';
      catEl.textContent = sec.title;
      host.appendChild(catEl);

      const grid = document.createElement('div');
      grid.className = 'mob-app-grid';

      filtered.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mob-app-tile';
        btn.setAttribute('data-tab', item.tab);
        if ((window.currentTab || 'overview') === item.tab) {
          btn.classList.add('active');
        }

        const iconBox = document.createElement('div');
        iconBox.className = 'mob-tile-icon';
        iconBox.innerHTML = item.svgHtml;

        const textWrap = document.createElement('div');
        textWrap.className = 'mob-tile-text';

        const nameEl = document.createElement('div');
        nameEl.className = 'mob-tile-name';
        nameEl.textContent = item.label;
        textWrap.appendChild(nameEl);

        if (item.badge) {
          const badgeEl = document.createElement('span');
          badgeEl.className = 'mob-tile-badge';
          badgeEl.textContent = item.badge;
          textWrap.appendChild(badgeEl);
        }

        btn.appendChild(iconBox);
        btn.appendChild(textWrap);
        btn.onclick = () => {
          closeSheet();
          if (typeof window.showTab === 'function') window.showTab(item.tab);
        };
        grid.appendChild(btn);
      });

      host.appendChild(grid);
    });
  }

  function releaseStuckBodyScrollIfNoModal() {
    document.body.classList.remove('mob-sheet-open');
    const anyOpenModal = document.querySelector('.modal-overlay:not(.hidden)');
    if (!anyOpenModal && document.body.style.overflow === 'hidden') {
      document.body.style.overflow = '';
    }
  }

  function openSheet() {
    const sheet = document.getElementById('omnisix-mob-sheet');
    const backdrop = document.getElementById('omnisix-mob-sheet-backdrop');
    if (sheet) sheet.classList.add('open');
    if (backdrop) backdrop.classList.add('open');
    document.body.classList.add('mob-sheet-open');
    syncStoreMetadata();
  }

  function closeSheet() {
    const sheet = document.getElementById('omnisix-mob-sheet');
    const backdrop = document.getElementById('omnisix-mob-sheet-backdrop');
    if (sheet) sheet.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
    releaseStuckBodyScrollIfNoModal();
  }

  function toggleSheet() {
    const sheet = document.getElementById('omnisix-mob-sheet');
    if (sheet && sheet.classList.contains('open')) {
      closeSheet();
    } else {
      openSheet();
    }
  }

  function buildMobileShell() {
    enforceLtr();
    if (document.getElementById('omnisix-mob-topbar')) return;

    const { sections, availableTabs } = collectSidebarData();

    // 1. Clean Top App Bar
    const topbar = document.createElement('header');
    topbar.id = 'omnisix-mob-topbar';
    topbar.innerHTML = `
      <div class="mob-top-left">
        <button type="button" class="mob-brand-sq" title="Overview" aria-label="Home" style="padding:0;overflow:hidden;"><img src="/app-icon.png" alt="OmniSix AI" style="width:100%;height:100%;object-fit:cover;border-radius:8px;display:block;"></button>
        <div class="mob-title-stack">
          <div id="mob-page-title">Overview</div>
          <div id="mob-store-sub"><span class="mob-live-dot"></span><span id="mob-store-name-text">OmniSix AI Cloud</span></div>
        </div>
      </div>
      <div class="mob-top-right">
        <button type="button" class="mob-icon-btn pwa-install-trigger mob-pwa-btn" title="Install Web App">${NAV_SVGS.download}<span>App</span></button>
        <button type="button" id="mob-settings-btn" class="mob-icon-btn" title="Settings & 7-Day Hours" aria-label="Settings">${NAV_SVGS.settings}</button>
        <a href="/call" target="_blank" class="mob-icon-btn mob-call-btn" title="Live AI Voice Call" aria-label="Live AI Call">${NAV_SVGS.phone}</a>
        <button type="button" id="mob-lang-cycle-btn" class="mob-icon-btn mob-lang-btn" title="Switch Language">EN</button>
      </div>
    `;
    document.body.appendChild(topbar);

    topbar.querySelector('.mob-brand-sq').onclick = () => {
      if (typeof window.showTab === 'function') window.showTab('overview');
    };
    topbar.querySelector('.mob-pwa-btn').onclick = () => {
      if (typeof window.triggerOmniSixPWAInstall === 'function') {
        window.triggerOmniSixPWAInstall();
      }
    };
    topbar.querySelector('#mob-settings-btn').onclick = () => {
      closeSheet();
      if (typeof window.showTab === 'function') window.showTab('settings');
    };
    topbar.querySelector('#mob-lang-cycle-btn').onclick = cycleLanguage;

    // 2. Clean Typographic Quick-Nav Strip
    const pillbar = document.createElement('nav');
    pillbar.id = 'omnisix-mob-pillbar';
    pillbar.setAttribute('aria-label', 'Quick Navigation');
    QUICK_TAB_CATALOG.forEach((item) => {
      if (availableTabs.size > 0 && !availableTabs.has(item.tab)) return;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'mob-quick-pill';
      pill.setAttribute('data-tab', item.tab);
      pill.textContent = item.label;
      pill.onclick = () => {
        if (typeof window.showTab === 'function') window.showTab(item.tab);
      };
      pillbar.appendChild(pill);
    });
    document.body.appendChild(pillbar);

    // 3. Fixed 5-Button SVG Bottom Navigation Bar
    const bottomNav = document.createElement('nav');
    bottomNav.id = 'omnisix-mob-bottomnav';
    bottomNav.setAttribute('aria-label', 'Mobile Bottom Navigation');

    const bottomItems = [
      { tab: 'overview', label: 'Home', svg: NAV_SVGS.overview },
      { tab: 'inbox', label: 'Inbox', svg: NAV_SVGS.inbox, badgeId: 'mob-inbox-badge' },
      { tab: 'orders', label: 'Orders', svg: NAV_SVGS.orders },
      { tab: 'whatsapp', label: 'WhatsApp', svg: NAV_SVGS.whatsapp },
      { tab: null, label: 'Menu', svg: NAV_SVGS.menu }
    ];

    bottomItems.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mob-nav-item';
      if (item.tab) btn.setAttribute('data-tab', item.tab);

      const pill = document.createElement('div');
      pill.className = 'mob-nav-pill';
      pill.innerHTML = item.svg;
      if (item.badgeId) {
        const badge = document.createElement('span');
        badge.id = item.badgeId;
        badge.className = 'mob-nav-badge';
        pill.appendChild(badge);
      }

      const lbl = document.createElement('span');
      lbl.className = 'mob-nav-label';
      lbl.textContent = item.label;

      btn.appendChild(pill);
      btn.appendChild(lbl);
      btn.onclick = () => {
        if (item.tab) {
          closeSheet();
          if (typeof window.showTab === 'function') window.showTab(item.tab);
        } else {
          toggleSheet();
        }
      };
      bottomNav.appendChild(btn);
    });
    document.body.appendChild(bottomNav);

    // 4. Slide-Up Native App Menu Sheet + Backdrop
    const backdrop = document.createElement('div');
    backdrop.id = 'omnisix-mob-sheet-backdrop';
    backdrop.onclick = closeSheet;
    document.body.appendChild(backdrop);

    const sheet = document.createElement('div');
    sheet.id = 'omnisix-mob-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'All OmniSix Features');
    sheet.innerHTML = `
      <div class="mob-sheet-handle-wrap"><div class="mob-sheet-handle"></div></div>
      <div class="mob-sheet-header">
        <div class="mob-sheet-title">Navigation</div>
        <button type="button" class="mob-sheet-close" aria-label="Close Menu">&times;</button>
      </div>
      <div class="mob-sheet-scroll">
        <div class="mob-sheet-store-card">
          <div style="font-size:0.65rem;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#10b981;">Active Workspace</div>
          <div class="mob-sheet-store-row">
            <select id="mob-sheet-store-select" style="display:none;"></select>
            <button type="button" id="mob-sheet-new-store" class="mob-sheet-new-store-btn" style="display:none;">+ New</button>
            <div id="mob-sheet-portal-store" style="font-size:0.88rem;font-weight:700;color:#fafafa;">OmniSix AI Cloud</div>
          </div>
        </div>

        <div class="mob-quick-actions">
          <button type="button" id="mob-qa-theme" class="mob-qa-btn">${NAV_SVGS.theme}<span>Theme</span></button>
          <button type="button" id="mob-qa-lang" class="mob-qa-btn">${NAV_SVGS.globe}<span id="mob-qa-lang-label">Lang: EN</span></button>
          <a href="/call" target="_blank" class="mob-qa-btn">${NAV_SVGS.phone}<span>Live Call</span></a>
          <button type="button" id="mob-qa-logout" class="mob-qa-btn mob-qa-danger">${NAV_SVGS.logout}<span>Logout</span></button>
        </div>

        <div class="mob-search-wrap">
          <span class="mob-search-icon">${NAV_SVGS.search}</span>
          <input type="search" id="mob-sheet-search-input" class="mob-sheet-search" placeholder="Search feature or tab..." autocomplete="off">
        </div>
        <div id="mob-sheet-categories"></div>
      </div>
    `;
    document.body.appendChild(sheet);

    sheet.querySelector('.mob-sheet-close').onclick = closeSheet;
    sheet.querySelector('#mob-qa-theme').onclick = () => {
      if (typeof window.toggleProTheme === 'function') window.toggleProTheme();
    };
    sheet.querySelector('#mob-qa-lang').onclick = cycleLanguage;
    sheet.querySelector('#mob-qa-logout').onclick = () => {
      closeSheet();
      if (typeof window.lockAdminSession === 'function') {
        window.lockAdminSession();
      } else if (typeof window.portalLogout === 'function') {
        window.portalLogout();
      }
    };

    const sheetStoreSel = sheet.querySelector('#mob-sheet-store-select');
    if (sheetStoreSel) {
      sheetStoreSel.onchange = () => {
        const origSel = document.getElementById('business-select');
        if (origSel) origSel.value = sheetStoreSel.value;
        if (typeof window.switchBusiness === 'function') {
          window.switchBusiness(sheetStoreSel.value);
        }
        syncStoreMetadata();
      };
    }

    const sheetNewStore = sheet.querySelector('#mob-sheet-new-store');
    if (sheetNewStore) {
      sheetNewStore.onclick = () => {
        closeSheet();
        if (typeof window.openAddStoreModal === 'function') window.openAddStoreModal();
      };
    }

    const searchInput = sheet.querySelector('#mob-sheet-search-input');
    if (searchInput) {
      searchInput.oninput = () => renderSheetItems(sections, searchInput.value);
    }

    renderSheetItems(sections, '');

    if (typeof window.showTab === 'function' && !window.__omniSixMobWrappedShowTab) {
      const origShowTab = window.showTab;
      window.showTab = function (tabName) {
        releaseStuckBodyScrollIfNoModal();
        const res = origShowTab.apply(this, arguments);
        syncActiveTabUI(tabName);
        return res;
      };
      window.__omniSixMobWrappedShowTab = true;
    }

    window.addEventListener('pageshow', releaseStuckBodyScrollIfNoModal, { passive: true });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 991) closeSheet();
    }, { passive: true });

    if (typeof window.changeUILanguage === 'function' && !window.__omniSixMobWrappedLang) {
      const origChangeLang = window.changeUILanguage;
      window.changeUILanguage = function () {
        const res = origChangeLang.apply(this, arguments);
        updateLangButton();
        syncActiveTabUI(window.currentTab || 'overview');
        return res;
      };
      window.__omniSixMobWrappedLang = true;
    }

    const origToggleDrawer = window.toggleMobileDrawer;
    window.toggleMobileDrawer = function () {
      if (window.innerWidth <= 991) {
        toggleSheet();
      } else if (typeof origToggleDrawer === 'function') {
        origToggleDrawer.apply(this, arguments);
      }
    };

    const origCloseDrawer = window.closeMobileDrawer;
    window.closeMobileDrawer = function () {
      closeSheet();
      if (typeof origCloseDrawer === 'function') {
        origCloseDrawer.apply(this, arguments);
      }
    };

    let syncQueued = false;
    function scheduleSync() {
      if (syncQueued) return;
      syncQueued = true;
      requestAnimationFrame(() => {
        syncQueued = false;
        syncLockState();
        syncStoreMetadata();
      });
    }

    const attrObs = new MutationObserver(scheduleSync);
    ['admin-lock-overlay', 'portal-auth-guard-overlay'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) attrObs.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    });

    const textObs = new MutationObserver(scheduleSync);
    ['portal-header-store-badge', 'metric-store-name', 'whatzi-cur-page-title', 'business-select'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) textObs.observe(el, { childList: true, characterData: true });
    });

    syncLockState();
    updateLangButton();
    syncActiveTabUI(window.currentTab || 'overview');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildMobileShell);
  } else {
    buildMobileShell();
  }
})();
