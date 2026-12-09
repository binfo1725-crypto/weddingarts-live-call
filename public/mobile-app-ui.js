/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — Dedicated Native Mobile App UI Controller (mobile-app-ui.js)
   Builds Top App Bar, Quick-Nav Pill Strip, 5-Button SVG Bottom Nav Bar &
   Slide-Up Categorized App Launcher Sheet dynamically for Admin & Portal.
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

  const QUICK_TAB_CATALOG = [
    { tab: 'overview', label: 'Overview', icon: '📊' },
    { tab: 'inbox', label: 'Inbox', icon: '💬' },
    { tab: 'orders', label: 'Orders', icon: '📦' },
    { tab: 'whatsapp', label: 'WhatsApp QR', icon: '📱' },
    { tab: 'products', label: 'Catalog', icon: '🏷️' },
    { tab: 'agents', label: 'AI Fleet', icon: '🤖' },
    { tab: 'kanban', label: 'Kanban', icon: '📋' },
    { tab: 'broadcast', label: 'Broadcast', icon: '📢' },
    { tab: 'calls', label: 'Voice Logs', icon: '📞' },
    { tab: 'business', label: 'Dataset', icon: '🗄️' },
    { tab: 'stores', label: 'Stores', icon: '🏬' },
    { tab: 'licenses', label: 'Licenses', icon: '🔑' },
    { tab: 'settings', label: 'AI Settings', icon: '⚙️' }
  ];

  const NAV_SVGS = {
    overview:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>',
    inbox:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
    orders:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    whatsapp:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M16 12h1"/><path d="M12 16v.01"/></svg>',
    menu:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/></svg>',
    phone:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:17px;height:17px;"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    hamburger:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>'
  };

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    return el.classList && !el.classList.contains('hidden');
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
    if (qaLang) qaLang.textContent = code === 'EN' ? 'Lang: EN' : 'Lang: ' + code;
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
        sheetSel.style.display = 'block';
        if (sheetPortalBadge) sheetPortalBadge.style.display = 'none';
      }
      if (sheetAddBtn && document.querySelector('.btn-add-store')) {
        sheetAddBtn.style.display = 'inline-block';
      }
    } else {
      if (portalBadge && portalBadge.textContent && !portalBadge.textContent.includes('Loading')) {
        storeName = portalBadge.textContent.trim();
      } else if (metricStore && metricStore.textContent.trim()) {
        storeName = metricStore.textContent.trim();
      }
      if (sheetSel) sheetSel.style.display = 'none';
      if (sheetAddBtn) sheetAddBtn.style.display = 'none';
      if (sheetPortalBadge) {
        sheetPortalBadge.style.display = 'block';
        sheetPortalBadge.textContent = storeName;
      }
    }

    if (subLabel) subLabel.textContent = storeName.replace(/\s*\(\s*\)$/, '');
  }

  function syncActiveTabUI(tabName) {
    const current = tabName || window.currentTab || 'overview';

    // Top bar title from live header breadcrumb (supports EN / SI / TA dynamically)
    const bTitle = document.getElementById('whatzi-cur-page-title');
    const topTitle = document.getElementById('mob-page-title');
    if (topTitle) {
      topTitle.textContent =
        (bTitle && bTitle.textContent.trim()) ||
        current.charAt(0).toUpperCase() + current.slice(1);
    }

    // Bottom navigation active highlight
    document.querySelectorAll('#omnisix-mob-bottomnav .mob-nav-item[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === current);
    });

    // Horizontal quick-nav pill highlight + lightweight centered rAF scroll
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

  function openSheet() {
    const sheet = document.getElementById('omnisix-mob-sheet');
    const backdrop = document.getElementById('omnisix-mob-sheet-backdrop');
    if (sheet) sheet.classList.add('open');
    if (backdrop) backdrop.classList.add('open');
    document.body.style.overflow = 'hidden';
    syncStoreMetadata();
  }

  function closeSheet() {
    const sheet = document.getElementById('omnisix-mob-sheet');
    const backdrop = document.getElementById('omnisix-mob-sheet-backdrop');
    if (sheet) sheet.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
    document.body.style.overflow = '';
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

    // 1. Top App Bar
    const topbar = document.createElement('header');
    topbar.id = 'omnisix-mob-topbar';
    topbar.innerHTML = `
      <div class="mob-top-left">
        <button type="button" class="mob-brand-sq" title="Overview" aria-label="Home">6</button>
        <div class="mob-title-stack">
          <div id="mob-page-title">Executive Overview</div>
          <div id="mob-store-sub"><span class="mob-live-dot"></span><span id="mob-store-name-text">OmniSix AI Cloud</span></div>
        </div>
      </div>
      <div class="mob-top-right">
        <button type="button" class="mob-icon-btn pwa-install-trigger mob-pwa-btn" title="Install Web App">📲 App</button>
        <a href="/call" target="_blank" class="mob-icon-btn mob-call-btn" title="Live AI Voice Call" aria-label="Live AI Call">${NAV_SVGS.phone}</a>
        <button type="button" id="mob-lang-cycle-btn" class="mob-icon-btn mob-lang-btn" title="Switch Language">EN</button>
        <button type="button" id="mob-menu-trigger-btn" class="mob-icon-btn" title="All Menus" aria-label="Open App Menu">${NAV_SVGS.hamburger}</button>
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
    topbar.querySelector('#mob-lang-cycle-btn').onclick = cycleLanguage;
    topbar.querySelector('#mob-menu-trigger-btn').onclick = toggleSheet;

    // 2. Horizontal Scrollable Quick-Nav Pill Bar
    const pillbar = document.createElement('nav');
    pillbar.id = 'omnisix-mob-pillbar';
    pillbar.setAttribute('aria-label', 'Quick Navigation');
    QUICK_TAB_CATALOG.forEach((item) => {
      if (availableTabs.size > 0 && !availableTabs.has(item.tab)) return;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'mob-quick-pill';
      pill.setAttribute('data-tab', item.tab);
      pill.textContent = `${item.icon} ${item.label}`;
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
        <div class="mob-sheet-title">OmniSix AI Menu</div>
        <button type="button" class="mob-sheet-close" aria-label="Close Menu">&times;</button>
      </div>
      <div class="mob-sheet-scroll">
        <div class="mob-sheet-store-card">
          <div style="font-size:0.68rem;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#34d399;">Active Store</div>
          <div class="mob-sheet-store-row">
            <select id="mob-sheet-store-select" style="display:none;"></select>
            <button type="button" id="mob-sheet-new-store" class="mob-sheet-new-store-btn" style="display:none;">+ New</button>
            <div id="mob-sheet-portal-store" style="font-size:0.9rem;font-weight:800;color:#f8fafc;">OmniSix AI Cloud</div>
          </div>
        </div>

        <div class="mob-quick-actions">
          <button type="button" id="mob-qa-theme" class="mob-qa-btn"><span>🌓</span><span>Theme</span></button>
          <button type="button" id="mob-qa-lang" class="mob-qa-btn"><span>🌐</span><span id="mob-qa-lang-label">Lang: EN</span></button>
          <a href="/call" target="_blank" class="mob-qa-btn"><span>🎙️</span><span>Live Call</span></a>
          <button type="button" id="mob-qa-logout" class="mob-qa-btn" style="color:#f87171;"><span>🚪</span><span>Logout</span></button>
        </div>

        <input type="search" id="mob-sheet-search-input" class="mob-sheet-search" placeholder="Search feature or tab..." autocomplete="off">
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

    // Wrap showTab to apply instant UI highlight before tab DOM switches
    if (typeof window.showTab === 'function' && !window.__omniSixMobWrappedShowTab) {
      const origShowTab = window.showTab;
      window.showTab = function (tabName) {
        syncActiveTabUI(tabName);
        const res = origShowTab.apply(this, arguments);
        syncActiveTabUI(tabName);
        return res;
      };
      window.__omniSixMobWrappedShowTab = true;
    }

    // Wrap changeUILanguage so Top Bar & Quick Actions stay synced with any language change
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

    // Override drawer functions on mobile to open our Slide-Up App Sheet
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

    // Observe lock overlays & store badges cleanly (no heavy subtree:true, debounced via rAF)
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
