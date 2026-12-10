/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — 7-Day Working Hours Schedule & Live Date/Time UI (working-hours-ui.js)
   Shared across Admin & Client Portal for live timezone sync and AI open/closed rules.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixWorkingHoursUiLoaded) return;
  window.__omniSixWorkingHoursUiLoaded = true;

  const DAYS = [
    { key: 'mon', en: 'Monday', si: 'සඳුදා' },
    { key: 'tue', en: 'Tuesday', si: 'අඟහරුවාදා' },
    { key: 'wed', en: 'Wednesday', si: 'බදාදා' },
    { key: 'thu', en: 'Thursday', si: 'බ්‍රහස්පතින්දා' },
    { key: 'fri', en: 'Friday', si: 'සිකුරාදා' },
    { key: 'sat', en: 'Saturday', si: 'සෙනසුරාදා' },
    { key: 'sun', en: 'Sunday', si: 'ඉරිදා' }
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

  function injectStyles() {
    if (document.getElementById('omnisix-wh-styles')) return;
    const style = document.createElement('style');
    style.id = 'omnisix-wh-styles';
    style.textContent = `
      .wh-card {
        background: #07080c;
        border: 1px solid rgba(16, 185, 129, 0.28);
        border-radius: 14px;
        padding: 16px;
        margin-top: 14px;
        margin-bottom: 12px;
        box-sizing: border-box;
      }
      .wh-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 10px;
      }
      .wh-title {
        font-size: 0.96rem;
        font-weight: 700;
        color: #f8fafc;
        margin: 0;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .wh-clock-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 10px;
        padding: 10px 12px;
        margin-bottom: 12px;
        font-size: 0.8rem;
      }
      .wh-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-weight: 800;
        font-size: 0.74rem;
        letter-spacing: 0.02em;
      }
      .wh-status-pill.open {
        background: rgba(16, 185, 129, 0.16);
        border: 1px solid rgba(16, 185, 129, 0.45);
        color: #34d399;
      }
      .wh-status-pill.closed {
        background: rgba(239, 68, 68, 0.16);
        border: 1px solid rgba(239, 68, 68, 0.45);
        color: #f87171;
      }
      .wh-presets {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-bottom: 12px;
      }
      .wh-preset-btn {
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #cbd5e1;
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
      }
      .wh-preset-btn:hover {
        border-color: rgba(16, 185, 129, 0.5);
        color: #34d399;
      }
      .wh-days-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .wh-day-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 9px 11px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.07);
      }
      .wh-day-row.is-today {
        border-color: rgba(16, 185, 129, 0.45);
        background: rgba(16, 185, 129, 0.06);
      }
      .wh-day-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 155px;
        cursor: pointer;
        font-size: 0.82rem;
        font-weight: 700;
        color: #f1f5f9;
      }
      .wh-day-times {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .wh-time-input {
        background: #0f172a;
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #f8fafc;
        border-radius: 8px;
        padding: 5px 8px;
        font-size: 13px !important;
        font-family: 'JetBrains Mono', monospace;
        min-height: 34px;
      }
      .wh-day-row.is-closed .wh-time-input {
        opacity: 0.4;
        pointer-events: none;
      }
      .wh-closed-tag {
        display: none;
        font-size: 0.72rem;
        font-weight: 800;
        color: #f87171;
        background: rgba(239, 68, 68, 0.14);
        padding: 3px 8px;
        border-radius: 999px;
      }
      .wh-day-row.is-closed .wh-closed-tag {
        display: inline-block;
      }
      html[data-pro-theme="light"] .wh-card {
        background: #f8fafc;
        border-color: #cbd5e1;
      }
      html[data-pro-theme="light"] .wh-title,
      html[data-pro-theme="light"] .wh-day-left {
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-clock-bar,
      html[data-pro-theme="light"] .wh-day-row {
        background: #ffffff;
        border-color: #cbd5e1;
        color: #0f172a;
      }
      html[data-pro-theme="light"] .wh-time-input,
      html[data-pro-theme="light"] .wh-preset-btn {
        background: #ffffff;
        border-color: #cbd5e1;
        color: #0f172a;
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
      const d = new Date();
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
      const dayKey = String(map.weekday || 'mon').slice(0, 3).toLowerCase();
      const time24 = `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}:${map.second || '00'}`;
      const period = hr >= 12 ? 'PM' : 'AM';
      const h12 = hr % 12 === 0 ? 12 : hr % 12;
      return {
        dayKey,
        dateStr: `${map.year}-${map.month}-${map.day}`,
        time12: `${h12}:${String(mn).padStart(2, '0')} ${period}`,
        time24,
        totalMins: hr * 60 + mn
      };
    } catch (_) {
      return { dayKey: 'mon', dateStr: 'Today', time12: '--:--', time24: '--:--', totalMins: 600 };
    }
  }

  function updateClockAndStatus() {
    const tzEl = document.getElementById('setting-biz-timezone');
    const enEl = document.getElementById('setting-working-hours-enabled');
    const clockText = document.getElementById('wh-live-clock-text');
    const pill = document.getElementById('wh-live-status-pill');
    if (!clockText || !pill) return;

    const tz = (tzEl && tzEl.value) || 'Asia/Colombo';
    const snap = getNowInTz(tz);
    const dayMeta = DAYS.find((d) => d.key === snap.dayKey) || DAYS[0];
    clockText.textContent = `📅 ${snap.dateStr} (${dayMeta.en} / ${dayMeta.si})  •  🕒 ${snap.time12} (${tz})`;

    DAYS.forEach((d) => {
      const rowEl = document.getElementById(`wh-row-${d.key}`);
      const chk = document.getElementById(`wh-open-${d.key}`);
      if (rowEl) {
        rowEl.classList.toggle('is-today', d.key === snap.dayKey);
        if (chk) rowEl.classList.toggle('is-closed', !chk.checked);
      }
    });

    const enabled = enEl ? enEl.checked : false;
    if (!enabled) {
      pill.className = 'wh-status-pill open';
      pill.textContent = '🟢 24/7 ALWAYS OPEN';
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
    pill.textContent = openNow ? '🟢 OPEN NOW (විවෘතයි)' : '🔴 CLOSED NOW (වසා ඇත)';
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
    if (!root || root.dataset.rendered === '1') return;
    root.dataset.rendered = '1';

    const rowsHtml = DAYS.map((d) => {
      const def = DEFAULT_SCHED[d.key];
      return `
        <div class="wh-day-row" id="wh-row-${d.key}">
          <label class="wh-day-left">
            <input type="checkbox" id="wh-open-${d.key}" ${def.open ? 'checked' : ''} style="accent-color:#10b981;width:16px;height:16px;">
            <span>${d.en} <span style="opacity:0.75;font-weight:600;">(${d.si})</span></span>
          </label>
          <div class="wh-day-times">
            <span class="wh-closed-tag">CLOSED</span>
            <input type="time" id="wh-start-${d.key}" class="wh-time-input" value="${def.start}">
            <span style="font-size:0.76rem;color:#64748b;font-weight:700;">to</span>
            <input type="time" id="wh-end-${d.key}" class="wh-time-input" value="${def.end}">
          </div>
        </div>
      `;
    }).join('');

    root.innerHTML = `
      <div class="wh-card">
        <div class="wh-head">
          <h4 class="wh-title"><span>🕒</span> Live Date/Time Sync &amp; 7-Day Working Hours</h4>
          <label style="display:inline-flex;align-items:center;gap:7px;cursor:pointer;font-size:0.8rem;color:#34d399;font-weight:700;">
            <input type="checkbox" id="setting-working-hours-enabled" style="accent-color:#10b981;width:16px;height:16px;">
            <span>Enforce 7-Day Schedule (OFF = 24/7 Open)</span>
          </label>
        </div>

        <div class="wh-clock-bar">
          <span id="wh-live-clock-text" style="font-weight:700;color:#cbd5e1;">Loading live Sri Lanka time...</span>
          <span id="wh-live-status-pill" class="wh-status-pill open">🟢 24/7 ALWAYS OPEN</span>
        </div>

        <div class="wh-presets">
          <select id="setting-biz-timezone" class="wh-time-input" style="font-family:inherit;font-weight:700;padding:4px 8px;">
            <option value="Asia/Colombo">🇱🇰 Sri Lanka (Asia/Colombo +05:30)</option>
            <option value="Asia/Dubai">🇦🇪 UAE (Asia/Dubai +04:00)</option>
            <option value="Asia/Kolkata">🇮🇳 India (Asia/Kolkata +05:30)</option>
            <option value="Asia/Singapore">🇸🇬 Singapore (+08:00)</option>
            <option value="Europe/London">🇬🇧 UK (London)</option>
            <option value="America/New_York">🇺🇸 US Eastern</option>
          </select>
          <button type="button" class="wh-preset-btn" data-preset="mon_sat">Mon–Sat (8:30–9:00)</button>
          <button type="button" class="wh-preset-btn" data-preset="mon_fri">Mon–Fri (9:00–5:00)</button>
          <button type="button" class="wh-preset-btn" data-preset="24_7">All 7 Days (24/7)</button>
        </div>

        <div class="wh-days-list">${rowsHtml}</div>
        <div style="font-size:0.74rem;color:#94a3b8;margin-top:9px;line-height:1.4;">
          🤖 AI සැමවිටම සජීවී දිනය, වේලාව සහ මෙම සතියේ දින 7 පරීක්ෂා කර "Open ද?" ඇසූ විට නිවැරදිව <b>ඔව් / නැත</b> ලෙස පිළිතුරු දෙයි.
        </div>
      </div>
    `;

    root.querySelectorAll('.wh-preset-btn').forEach((btn) => {
      btn.onclick = () => applyPreset(btn.getAttribute('data-preset'));
    });

    root.querySelectorAll('input, select').forEach((el) => {
      el.addEventListener('change', updateClockAndStatus);
    });

    updateClockAndStatus();
    if (!window.__omniSixWhClockTimer) {
      window.__omniSixWhClockTimer = setInterval(updateClockAndStatus, 15000);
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
    document.addEventListener('DOMContentLoaded', renderEditor);
  } else {
    renderEditor();
  }
})();
