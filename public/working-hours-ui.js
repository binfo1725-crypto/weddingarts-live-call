/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — 7-Day Working Hours Schedule & Live Date/Time UI (working-hours-ui.js)
   Clean executive layout for Admin & Client Portal with live timezone sync.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixWorkingHoursUiLoaded) return;
  window.__omniSixWorkingHoursUiLoaded = true;

  const DAYS = [
    { key: 'mon', short: 'Mon', en: 'Monday', si: 'සඳුදා' },
    { key: 'tue', short: 'Tue', en: 'Tuesday', si: 'අඟහරුවාදා' },
    { key: 'wed', short: 'Wed', en: 'Wednesday', si: 'බදාදා' },
    { key: 'thu', short: 'Thu', en: 'Thursday', si: 'බ්‍රහස්පතින්දා' },
    { key: 'fri', short: 'Fri', en: 'Friday', si: 'සිකුරාදා' },
    { key: 'sat', short: 'Sat', en: 'Saturday', si: 'සෙනසුරාදා' },
    { key: 'sun', short: 'Sun', en: 'Sunday', si: 'ඉරිදා' }
  ];

  const DEFAULT_SCHED = {
    mon: { open: true, start: '08:30', end: '21:00' },
    tue: { open: true, start: '08:30', end: '21:00' },
    wed: { open: true, start: '08:30', end: '21:00' },
    thu: { open: true, start: '08:30', end: '21:00' },
    fri: { open: true, start: '08:30', end: '21:00' },
    sat: { open: true, start: '08:30', end: '21:00' },
    sun: { open: false, start: '09:00', end: '17:00' }
  };

  // Client-side Server-Time Auto-Sync Engine (immune to local PC/phone clock drift)
  let serverOffsetMs = 0;
  let isClockSynced = false;
  let syncSource = 'server';
  let lastSyncEpoch = 0;
  let syncInFlight = null;

  function getSyncedNow() {
    return new Date(Date.now() + serverOffsetMs);
  }
  window.getOmniSixSyncedNow = getSyncedNow;

  function buildAuthHeaders() {
    const hdrs = {};
    try {
      const staffTok = sessionStorage.getItem('omnisix_staff_token') || localStorage.getItem('omnisix_staff_token');
      const licKey = localStorage.getItem('omnisix_license_key') || sessionStorage.getItem('omnisix_license_key');
      const portalTok = localStorage.getItem('omnisix_portal_token') || sessionStorage.getItem('omnisix_portal_token');
      if (staffTok) hdrs['x-staff-token'] = staffTok;
      if (licKey) hdrs['x-license-key'] = licKey;
      if (portalTok) hdrs['x-portal-token'] = portalTok;
    } catch (_) {}
    return hdrs;
  }

  async function syncRealTimeClock(forceServerResync = false) {
    if (syncInFlight && !forceServerResync) return syncInFlight;
    const tzEl = document.getElementById('setting-biz-timezone');
    const tz = encodeURIComponent((tzEl && tzEl.value) || 'Asia/Colombo');

    const run = (async () => {
      try {
        const t0 = Date.now();
        let res = null;
        if (forceServerResync) {
          res = await fetch(`/api/time/sync?tz=${tz}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...buildAuthHeaders() },
            cache: 'no-store'
          }).catch(() => null);
        }
        if (!res || !res.ok) {
          res = await fetch(`/api/time/now?tz=${tz}`, { cache: 'no-store' });
        }
        const t1 = Date.now();
        if (!res || !res.ok) return false;
        const data = await res.json();
        if (data && Number.isFinite(Number(data.serverEpochMs))) {
          const rttHalf = Math.round(Math.max(0, t1 - t0) / 2);
          serverOffsetMs = Number(data.serverEpochMs) - (t0 + rttHalf);
          isClockSynced = true;
          syncSource = data.source || 'server';
          lastSyncEpoch = Date.now();
          updateClockAndStatus();
          return true;
        }
      } catch (_) {}
      return false;
    })();

    syncInFlight = run.finally(() => {
      syncInFlight = null;
    });
    return syncInFlight;
  }
  window.syncOmniSixClock = syncRealTimeClock;

  function injectStyles() {
    if (document.getElementById('omnisix-wh-styles')) return;
    const style = document.createElement('style');
    style.id = 'omnisix-wh-styles';
    style.textContent = `
      .wh-card {
        background: #141418;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 14px;
        padding: 15px 14px;
        margin: 0 0 14px 0;
        box-sizing: border-box;
      }
      .wh-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 12px;
      }
      .wh-title {
        font-size: 0.94rem;
        font-weight: 600;
        letter-spacing: -0.015em;
        color: #fafafa;
        margin: 0;
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .wh-title svg {
        width: 17px;
        height: 17px;
        color: #10b981;
        flex-shrink: 0;
      }
      .wh-switch-label {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        font-size: 0.76rem;
        font-weight: 600;
        color: #a1a1aa;
        user-select: none;
      }
      .wh-switch {
        position: relative;
        width: 38px;
        height: 22px;
        display: inline-block;
        flex-shrink: 0;
      }
      .wh-switch input {
        opacity: 0;
        width: 0;
        height: 0;
        position: absolute;
      }
      .wh-switch-track {
        position: absolute;
        inset: 0;
        border-radius: 999px;
        background: #27272a;
        border: 1px solid rgba(255, 255, 255, 0.12);
        transition: background-color 0.16s ease, border-color 0.16s ease;
      }
      .wh-switch-track::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #fafafa;
        transition: transform 0.16s ease;
      }
      .wh-switch input:checked + .wh-switch-track {
        background: #10b981;
        border-color: #10b981;
      }
      .wh-switch input:checked + .wh-switch-track::after {
        transform: translateX(16px);
      }
      .wh-clock-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        background: #0c0c0f;
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 10px;
        padding: 9px 11px;
        margin-bottom: 12px;
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;
      }
      .wh-clock-text {
        font-weight: 600;
        color: #e4e4e7;
        letter-spacing: -0.01em;
      }
      .wh-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 3px 9px;
        border-radius: 999px;
        font-weight: 600;
        font-size: 0.72rem;
        letter-spacing: 0.01em;
        white-space: nowrap;
      }
      .wh-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .wh-status-pill.open {
        background: rgba(16, 185, 129, 0.14);
        border: 1px solid rgba(16, 185, 129, 0.32);
        color: #34d399;
      }
      .wh-status-pill.open .wh-dot {
        background: #10b981;
      }
      .wh-status-pill.closed {
        background: rgba(244, 63, 94, 0.14);
        border: 1px solid rgba(244, 63, 94, 0.34);
        color: #fda4af;
      }
      .wh-status-pill.closed .wh-dot {
        background: #f43f5e;
      }
      .wh-controls-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-bottom: 12px;
      }
      .wh-tz-select {
        background: #0c0c0f;
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #fafafa;
        border-radius: 9px;
        padding: 6px 10px;
        font-size: 13px !important;
        font-weight: 600;
        min-height: 34px;
        flex: 1 1 180px;
      }
      .wh-presets {
        display: inline-flex;
        gap: 4px;
        padding: 3px;
        border-radius: 9px;
        background: #0c0c0f;
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .wh-preset-btn {
        background: transparent;
        border: none;
        color: #a1a1aa;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 0.72rem;
        font-weight: 600;
        cursor: pointer;
        min-height: 28px;
        white-space: nowrap;
      }
      .wh-preset-btn:hover {
        background: rgba(255, 255, 255, 0.06);
        color: #fafafa;
      }
      .wh-days-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .wh-day-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 10px;
        background: #0c0c0f;
        border: 1px solid rgba(255, 255, 255, 0.06);
      }
      .wh-day-row.is-today {
        border-color: rgba(16, 185, 129, 0.42);
        background: rgba(16, 185, 129, 0.07);
      }
      .wh-day-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 112px;
        cursor: pointer;
        font-size: 0.8rem;
        font-weight: 600;
        color: #f4f4f5;
      }
      .wh-today-chip {
        display: none;
        font-size: 0.58rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        padding: 1px 5px;
        border-radius: 999px;
        background: rgba(16, 185, 129, 0.16);
        color: #34d399;
      }
      .wh-day-row.is-today .wh-today-chip {
        display: inline-block;
      }
      .wh-day-times {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .wh-time-input {
        background: #141418;
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #fafafa;
        border-radius: 8px;
        padding: 4px 6px;
        font-size: 12.5px !important;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        min-height: 32px;
        max-width: 102px;
        box-sizing: border-box;
      }
      .wh-day-row.is-closed .wh-time-input {
        opacity: 0.35;
        pointer-events: none;
      }
      .wh-closed-tag {
        display: none;
        font-size: 0.68rem;
        font-weight: 700;
        color: #fda4af;
        background: rgba(244, 63, 94, 0.14);
        border: 1px solid rgba(244, 63, 94, 0.25);
        padding: 2px 7px;
        border-radius: 999px;
      }
      .wh-day-row.is-closed .wh-closed-tag {
        display: inline-block;
      }
      .wh-helper-note {
        font-size: 0.72rem;
        color: #a1a1aa;
        margin-top: 10px;
        line-height: 1.45;
      }
      .wh-save-wrap {
        display: flex;
        justify-content: flex-end;
        margin-top: 12px;
      }
      .wh-save-btn {
        width: 100%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        padding: 9px 16px;
        font-weight: 700;
        font-size: 0.84rem;
        border-radius: 10px;
        cursor: pointer;
        border: none;
        background: #10b981;
        color: #042f1e;
        min-height: 40px;
      }
      .wh-save-btn svg {
        width: 15px;
        height: 15px;
      }
      @media (min-width: 640px) {
        .wh-save-btn {
          width: auto;
        }
      }
      @media (max-width: 440px) {
        .wh-card {
          padding: 13px 11px;
        }
        .wh-day-row {
          flex-wrap: wrap;
          padding: 8px 9px;
        }
        .wh-day-times {
          margin-left: auto;
        }
        .wh-time-input {
          padding: 4px 5px;
          font-size: 12px !important;
          max-width: 96px;
        }
      }

      /* Light Theme */
      html[data-pro-theme="light"] .wh-card {
        background: #ffffff;
        border-color: #e2e8f0;
      }
      html[data-pro-theme="light"] .wh-title,
      html[data-pro-theme="light"] .wh-day-left,
      html[data-pro-theme="light"] .wh-clock-text {
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-switch-label,
      html[data-pro-theme="light"] .wh-helper-note,
      html[data-pro-theme="light"] .wh-preset-btn {
        color: #64748b;
      }
      html[data-pro-theme="light"] .wh-preset-btn:hover {
        background: #e2e8f0;
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-clock-bar,
      html[data-pro-theme="light"] .wh-day-row,
      html[data-pro-theme="light"] .wh-presets,
      html[data-pro-theme="light"] .wh-tz-select {
        background: #f8fafc;
        border-color: #e2e8f0;
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-day-row.is-today {
        background: rgba(16, 185, 129, 0.07);
        border-color: #10b981;
      }
      html[data-pro-theme="light"] .wh-time-input {
        background: #ffffff;
        border-color: #cbd5e1;
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-switch-track {
        background: #cbd5e1;
        border-color: #cbd5e1;
      }
      html[data-pro-theme="light"] .wh-status-pill.open {
        color: #047857;
      }
      html[data-pro-theme="light"] .wh-status-pill.closed {
        color: #be123c;
      }
      html[data-pro-theme="light"] .wh-save-btn {
        background: #059669;
        color: #ffffff;
      }
      .wh-clock-meta-right {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .wh-sync-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 0.66rem;
        font-weight: 700;
        background: rgba(16, 185, 129, 0.12);
        border: 1px solid rgba(16, 185, 129, 0.28);
        color: #34d399;
        white-space: nowrap;
      }
      .wh-sync-badge.syncing {
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.28);
        color: #fbbf24;
      }
      .wh-resync-btn {
        background: transparent;
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #cbd5e1;
        border-radius: 999px;
        width: 24px;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 0.78rem;
        padding: 0;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      .wh-resync-btn:hover {
        background: rgba(16, 185, 129, 0.16);
        color: #34d399;
      }
      #omnisix-nav-live-clock {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 20px;
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #e4e4e7;
        font-size: 0.73rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        flex-shrink: 0;
      }
      #omnisix-nav-live-clock:hover {
        border-color: rgba(16, 185, 129, 0.45);
      }
      .omnisix-nav-clock-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10b981;
        box-shadow: 0 0 6px #10b981;
        flex-shrink: 0;
      }
      html[data-pro-theme="light"] #omnisix-nav-live-clock {
        background: #f1f5f9;
        border-color: #cbd5e1;
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-resync-btn {
        border-color: #cbd5e1;
        color: #334155;
      }
      html[data-pro-theme="light"] .wh-sync-badge {
        color: #047857;
      }
      @media (max-width: 760px) {
        #omnisix-nav-live-clock .omnisix-nav-clock-date {
          display: none;
        }
        #omnisix-nav-live-clock {
          padding: 3px 8px;
          font-size: 0.7rem;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function toMins(hhmm) {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return 510;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function getNowInTz(tz) {
    try {
      const d = getSyncedNow();
      const dtf = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz || 'Asia/Colombo',
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      const map = {};
      dtf.formatToParts(d).forEach((p) => {
        if (p.type !== 'literal') map[p.type] = p.value;
      });
      let hr = parseInt(map.hour || '0', 10);
      if (hr === 24) hr = 0;
      const mn = parseInt(map.minute || '0', 10);
      const sec = String(parseInt(map.second || '0', 10)).padStart(2, '0');
      const dayKey = String(map.weekday || 'mon').slice(0, 3).toLowerCase();
      const time24 = `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}:${sec}`;
      const period = hr >= 12 ? 'PM' : 'AM';
      const h12 = hr % 12 === 0 ? 12 : hr % 12;
      return {
        dayKey,
        dateStr: `${map.year}-${map.month}-${map.day}`,
        shortDateStr: `${map.month}/${map.day}`,
        time12: `${h12}:${String(mn).padStart(2, '0')}:${sec} ${period}`,
        time24,
        totalMins: hr * 60 + mn
      };
    } catch (_) {
      return { dayKey: 'mon', dateStr: 'Today', shortDateStr: '', time12: '--:--:--', time24: '--:--:--', totalMins: 600 };
    }
  }

  function mountNavLiveClock() {
    if (document.getElementById('omnisix-nav-live-clock')) return;
    const navRight = document.querySelector('header.navbar .nav-right, #admin-header .nav-right');
    if (!navRight) return;
    const pill = document.createElement('div');
    pill.id = 'omnisix-nav-live-clock';
    pill.title = 'Real-Time Server Auto-Synced Clock (Click to Re-Sync)';
    pill.innerHTML = '<span class="omnisix-nav-clock-dot"></span><span class="omnisix-nav-clock-date" id="omnisix-nav-clock-date"></span><span id="omnisix-nav-clock-time">--:--:--</span>';
    pill.onclick = async () => {
      const ok = await syncRealTimeClock(true);
      if (ok && typeof window.showToast === 'function') {
        window.showToast('🕒 Real-Time Clock synced with internet server!', 'success');
      }
    };
    const themeBtn = document.getElementById('omnisix-theme-toggle-btn') || document.getElementById('nav-theme-slot');
    const moreWrap = navRight.querySelector('.nav-more-wrap');
    if (themeBtn && themeBtn.parentNode === navRight) {
      navRight.insertBefore(pill, themeBtn);
    } else if (moreWrap && moreWrap.parentNode === navRight) {
      navRight.insertBefore(pill, moreWrap);
    } else {
      navRight.appendChild(pill);
    }
  }

  function updateClockAndStatus() {
    injectStyles();
    mountNavLiveClock();

    const tzEl = document.getElementById('setting-biz-timezone');
    const tz = (tzEl && tzEl.value) || 'Asia/Colombo';
    const snap = getNowInTz(tz);
    const dayMeta = DAYS.find((d) => d.key === snap.dayKey) || DAYS[0];

    const navDateEl = document.getElementById('omnisix-nav-clock-date');
    const navTimeEl = document.getElementById('omnisix-nav-clock-time');
    if (navDateEl) navDateEl.textContent = `${dayMeta.short}, ${snap.dateStr} ·`;
    if (navTimeEl) navTimeEl.textContent = snap.time12;

    const clockText = document.getElementById('wh-live-clock-text');
    const pill = document.getElementById('wh-live-status-pill');
    const syncBadge = document.getElementById('wh-sync-badge');
    if (syncBadge) {
      syncBadge.className = isClockSynced ? 'wh-sync-badge' : 'wh-sync-badge syncing';
      syncBadge.textContent = isClockSynced ? '● Auto-Synced' : '○ Syncing...';
      syncBadge.title = isClockSynced ? `Synced (${syncSource})` : 'Syncing real-time server clock';
    }
    if (!clockText || !pill) return;

    clockText.textContent = `${snap.dateStr} · ${dayMeta.short} (${dayMeta.si}) · ${snap.time12}`;

    DAYS.forEach((d) => {
      const rowEl = document.getElementById(`wh-row-${d.key}`);
      const chk = document.getElementById(`wh-open-${d.key}`);
      if (rowEl) {
        rowEl.classList.toggle('is-today', d.key === snap.dayKey);
        if (chk) rowEl.classList.toggle('is-closed', !chk.checked);
      }
    });

    const enEl = document.getElementById('setting-working-hours-enabled');
    const enabled = enEl ? enEl.checked : false;
    if (!enabled) {
      pill.className = 'wh-status-pill open';
      pill.innerHTML = '<span class="wh-dot"></span><span>24/7 Open</span>';
      return;
    }

    const todayChk = document.getElementById(`wh-open-${snap.dayKey}`);
    const todayStart = document.getElementById(`wh-start-${snap.dayKey}`);
    const todayEnd = document.getElementById(`wh-end-${snap.dayKey}`);
    let openNow = false;
    if (todayChk && todayChk.checked && todayStart && todayEnd) {
      const s = toMins(todayStart.value);
      const e = toMins(todayEnd.value);
      openNow = s === e ? true : s < e ? (snap.totalMins >= s && snap.totalMins < e) : (snap.totalMins >= s || snap.totalMins < e);
    }

    pill.className = `wh-status-pill ${openNow ? 'open' : 'closed'}`;
    pill.innerHTML = openNow
      ? '<span class="wh-dot"></span><span>Open Now · විවෘතයි</span>'
      : '<span class="wh-dot"></span><span>Closed · වසා ඇත</span>';
  }

  function applyPreset(kind) {
    const enEl = document.getElementById('setting-working-hours-enabled');
    if (kind === '24_7') {
      if (enEl) enEl.checked = false;
      DAYS.forEach((d) => {
        const chk = document.getElementById(`wh-open-${d.key}`);
        if (chk) chk.checked = true;
      });
      updateClockAndStatus();
      return;
    }
    if (enEl) enEl.checked = true;
    DAYS.forEach((d) => {
      const chk = document.getElementById(`wh-open-${d.key}`);
      const st = document.getElementById(`wh-start-${d.key}`);
      const en = document.getElementById(`wh-end-${d.key}`);
      if (kind === 'mon_fri') {
        if (chk) chk.checked = !['sat', 'sun'].includes(d.key);
        if (st) st.value = '09:00';
        if (en) en.value = '17:00';
      } else {
        if (chk) chk.checked = d.key !== 'sun';
        if (st) st.value = '08:30';
        if (en) en.value = '21:00';
      }
    });
    updateClockAndStatus();
  }

  function renderEditor() {
    injectStyles();
    const root = document.getElementById('working-hours-editor-root');
    if (!root || (root.dataset.rendered === '1' && root.querySelector('.wh-card'))) return;
    root.dataset.rendered = '1';

    const clockSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    const saveSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';

    const rowsHtml = DAYS.map((d) => {
      const def = DEFAULT_SCHED[d.key];
      return `
        <div class="wh-day-row" id="wh-row-${d.key}">
          <label class="wh-day-left">
            <input type="checkbox" id="wh-open-${d.key}" ${def.open ? 'checked' : ''} style="accent-color:#10b981;width:15px;height:15px;margin:0;">
            <span>${d.short} <span style="opacity:0.65;font-weight:500;">· ${d.si}</span></span>
            <span class="wh-today-chip">Today</span>
          </label>
          <div class="wh-day-times">
            <span class="wh-closed-tag">Closed</span>
            <input type="time" id="wh-start-${d.key}" class="wh-time-input" value="${def.start}">
            <span style="font-size:0.74rem;color:#71717a;font-weight:600;">–</span>
            <input type="time" id="wh-end-${d.key}" class="wh-time-input" value="${def.end}">
          </div>
        </div>
      `;
    }).join('');

    root.innerHTML = `
      <div class="wh-card">
        <div class="wh-head">
          <h4 class="wh-title">${clockSvg}<span>7-Day Working Hours &amp; Live Sync</span></h4>
          <label class="wh-switch-label">
            <span class="wh-switch">
              <input type="checkbox" id="setting-working-hours-enabled">
              <span class="wh-switch-track"></span>
            </span>
            <span>Enforce Schedule (OFF = 24/7)</span>
          </label>
        </div>

        <div class="wh-clock-bar">
          <span id="wh-live-clock-text" class="wh-clock-text">Loading live timezone...</span>
          <div class="wh-clock-meta-right">
            <span id="wh-sync-badge" class="wh-sync-badge syncing">○ Syncing...</span>
            <button type="button" id="wh-resync-btn" class="wh-resync-btn" title="Sync Real-Time Clock Now">↻</button>
            <span id="wh-live-status-pill" class="wh-status-pill open"><span class="wh-dot"></span><span>24/7 Open</span></span>
          </div>
        </div>

        <div class="wh-controls-row">
          <select id="setting-biz-timezone" class="wh-tz-select">
            <option value="Asia/Colombo">Sri Lanka (Asia/Colombo +05:30)</option>
            <option value="Asia/Dubai">UAE (Asia/Dubai +04:00)</option>
            <option value="Asia/Kolkata">India (Asia/Kolkata +05:30)</option>
            <option value="Asia/Singapore">Singapore (+08:00)</option>
            <option value="Europe/London">UK (London)</option>
            <option value="America/New_York">US Eastern</option>
          </select>
          <div class="wh-presets">
            <button type="button" class="wh-preset-btn" data-preset="mon_sat">Mon–Sat</button>
            <button type="button" class="wh-preset-btn" data-preset="mon_fri">Mon–Fri</button>
            <button type="button" class="wh-preset-btn" data-preset="24_7">24/7</button>
          </div>
        </div>

        <div class="wh-days-list">${rowsHtml}</div>
        <div class="wh-helper-note">
          AI සැමවිටම සජීවී දිනය, වේලාව සහ මෙම දින 7 පරීක්ෂා කර "Open ද?" ඇසූ විට නිවැරදිව <b>ඔව් / නැත</b> ලෙස පිළිතුරු දෙයි.
        </div>
        <div class="wh-save-wrap">
          <button type="button" id="wh-quick-save-btn" class="wh-save-btn btn-primary">
            ${saveSvg}<span>Save 7-Day Schedule</span>
          </button>
        </div>
      </div>
    `;

    root.querySelectorAll('.wh-preset-btn').forEach((btn) => {
      btn.onclick = () => applyPreset(btn.getAttribute('data-preset'));
    });

    const saveBtn = document.getElementById('wh-quick-save-btn');
    if (saveBtn) {
      saveBtn.onclick = () => {
        const form = document.getElementById('settings-form');
        if (form && typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else if (typeof window.saveSettings === 'function') {
          window.saveSettings({ preventDefault() {} });
        }
      };
    }

    const resyncBtn = document.getElementById('wh-resync-btn');
    if (resyncBtn) {
      resyncBtn.onclick = async () => {
        resyncBtn.disabled = true;
        const ok = await syncRealTimeClock(true);
        resyncBtn.disabled = false;
        if (ok && typeof window.showToast === 'function') {
          window.showToast('🕒 Real-Time Date & Time synced!', 'success');
        }
      };
    }

    root.querySelectorAll('input, select').forEach((el) => {
      el.addEventListener('change', updateClockAndStatus);
    });

    updateClockAndStatus();
    ensureClockAutoSyncTimers();
  }

  function ensureClockAutoSyncTimers() {
    if (!window.__omniSixWhClockTimer) {
      window.__omniSixWhClockTimer = setInterval(updateClockAndStatus, 1000);
    }
    if (!window.__omniSixClockResyncTimer) {
      window.__omniSixClockResyncTimer = setInterval(() => syncRealTimeClock(false), 5 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && (Date.now() - lastSyncEpoch) > 30000) {
          syncRealTimeClock(false);
        }
      });
      window.addEventListener('online', () => syncRealTimeClock(true));
      syncRealTimeClock(false);
    }
  }

  window.populateWorkingHoursUI = function (settings) {
    renderEditor();
    const s = settings || {};
    const enEl = document.getElementById('setting-working-hours-enabled');
    const tzEl = document.getElementById('setting-biz-timezone');
    if (enEl) enEl.checked = !!s.isWorkingHoursEnabled;
    if (tzEl && s.businessTimezone) tzEl.value = s.businessTimezone;

    const sched = (s.weeklySchedule && typeof s.weeklySchedule === 'object') ? s.weeklySchedule : {};
    DAYS.forEach((d) => {
      const def = DEFAULT_SCHED[d.key];
      const row = (sched[d.key] && typeof sched[d.key] === 'object') ? sched[d.key] : {};
      const chk = document.getElementById(`wh-open-${d.key}`);
      const st = document.getElementById(`wh-start-${d.key}`);
      const en = document.getElementById(`wh-end-${d.key}`);
      if (chk) chk.checked = typeof row.open === 'boolean' ? row.open : def.open;
      if (st) st.value = row.start || s.openTime || def.start;
      if (en) en.value = row.end || s.closeTime || def.end;
    });
    updateClockAndStatus();
  };

  window.collectWorkingHoursPayload = function () {
    renderEditor();
    const enEl = document.getElementById('setting-working-hours-enabled');
    const tzEl = document.getElementById('setting-biz-timezone');
    const weeklySchedule = {};
    DAYS.forEach((d) => {
      const chk = document.getElementById(`wh-open-${d.key}`);
      const st = document.getElementById(`wh-start-${d.key}`);
      const en = document.getElementById(`wh-end-${d.key}`);
      weeklySchedule[d.key] = {
        open: chk ? chk.checked : DEFAULT_SCHED[d.key].open,
        start: (st && st.value) || DEFAULT_SCHED[d.key].start,
        end: (en && en.value) || DEFAULT_SCHED[d.key].end
      };
    });
    return {
      isWorkingHoursEnabled: enEl ? enEl.checked : false,
      businessTimezone: (tzEl && tzEl.value) || 'Asia/Colombo',
      openTime: weeklySchedule.mon.start,
      closeTime: weeklySchedule.mon.end,
      weeklySchedule
    };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      renderEditor();
      updateClockAndStatus();
      ensureClockAutoSyncTimers();
    });
  } else {
    renderEditor();
    updateClockAndStatus();
    ensureClockAutoSyncTimers();
  }
})();
