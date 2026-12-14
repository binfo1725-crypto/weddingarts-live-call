// ─── OmniSix AI 7-Day Working Hours & Real-Time Sri Lanka Date/Time Engine ───

const WEEKDAYS = [
  { key: 'mon', index: 1, en: 'Monday', si: 'සඳුදා', ta: 'திங்கள்' },
  { key: 'tue', index: 2, en: 'Tuesday', si: 'අඟහරුවාදා', ta: 'செவ்வாய்' },
  { key: 'wed', index: 3, en: 'Wednesday', si: 'බදාදා', ta: 'புதன்' },
  { key: 'thu', index: 4, en: 'Thursday', si: 'බ්‍රහස්පතින්දා', ta: 'வியாழன்' },
  { key: 'fri', index: 5, en: 'Friday', si: 'සිකුරාදා', ta: 'வெள்ளி' },
  { key: 'sat', index: 6, en: 'Saturday', si: 'සෙනසුරාදා', ta: 'சனி' },
  { key: 'sun', index: 0, en: 'Sunday', si: 'ඉරිදා', ta: 'ஞாயிறு' }
];

const SHORT_DAY_TO_KEY = {
  mon: 'mon',
  tue: 'tue',
  wed: 'wed',
  thu: 'thu',
  fri: 'fri',
  sat: 'sat',
  sun: 'sun'
};

const DEFAULT_WEEKLY_SCHEDULE = {
  mon: { open: true, start: '08:30', end: '21:00' },
  tue: { open: true, start: '08:30', end: '21:00' },
  wed: { open: true, start: '08:30', end: '21:00' },
  thu: { open: true, start: '08:30', end: '21:00' },
  fri: { open: true, start: '08:30', end: '21:00' },
  sat: { open: true, start: '08:30', end: '21:00' },
  sun: { open: false, start: '09:00', end: '17:00' }
};

// Zero-dependency Network Clock Auto-Sync State (Google/Cloudflare HTTP Date + WorldTimeAPI)
const clockSyncState = {
  offsetMs: 0,
  synced: false,
  source: 'system-clock',
  lastSyncedAt: null,
  rttMs: 0,
  lastError: null
};
let inFlightClockSync = null;
let autoClockSyncTimer = null;

function getSyncedNowDate(overrideDate = null) {
  if (overrideDate instanceof Date && !Number.isNaN(overrideDate.getTime())) {
    return overrideDate;
  }
  return new Date(Date.now() + clockSyncState.offsetMs);
}

function getClockSyncState() {
  const nowSynced = getSyncedNowDate();
  return {
    synced: clockSyncState.synced,
    offsetMs: clockSyncState.offsetMs,
    source: clockSyncState.source,
    lastSyncedAt: clockSyncState.lastSyncedAt,
    rttMs: clockSyncState.rttMs,
    lastError: clockSyncState.lastError,
    serverEpochMs: nowSynced.getTime(),
    isoUtc: nowSynced.toISOString()
  };
}

function _setClockOffsetForTest(offsetMs = 0, { synced = false, source = 'system-clock', lastSyncedAt = null, rttMs = 0, lastError = null } = {}) {
  clockSyncState.offsetMs = Number.isFinite(Number(offsetMs)) ? Number(offsetMs) : 0;
  clockSyncState.synced = Boolean(synced);
  clockSyncState.source = source || 'system-clock';
  clockSyncState.lastSyncedAt = lastSyncedAt;
  clockSyncState.rttMs = rttMs;
  clockSyncState.lastError = lastError;
}

async function syncNetworkTime(force = false, customFetcher = null) {
  const nowSys = Date.now();
  if (
    !force &&
    clockSyncState.synced &&
    clockSyncState.lastSyncedAt &&
    (nowSys - new Date(clockSyncState.lastSyncedAt).getTime()) < 60000
  ) {
    return getClockSyncState();
  }

  if (inFlightClockSync && !customFetcher) {
    return inFlightClockSync;
  }

  const fetcher = typeof customFetcher === 'function' ? customFetcher : (typeof global.fetch === 'function' ? global.fetch.bind(global) : null);
  if (!fetcher) {
    clockSyncState.lastError = 'fetch unavailable';
    return getClockSyncState();
  }

  const probes = [
    { name: 'google-http-date', url: 'https://www.google.com/generate_204', method: 'HEAD', kind: 'header' },
    { name: 'cloudflare-http-date', url: 'https://cloudflare.com', method: 'HEAD', kind: 'header' },
    { name: 'worldtimeapi', url: 'https://worldtimeapi.org/api/timezone/Etc/UTC', method: 'GET', kind: 'json' }
  ];

  const minEpoch = Date.UTC(2020, 0, 1);
  const maxEpoch = Date.UTC(2100, 0, 1);

  const task = (async () => {
    let lastErr = 'No reachable time source';
    for (const probe of probes) {
      try {
        const t0 = Date.now();
        const opts = {
          method: probe.method,
          cache: 'no-store'
        };
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
          opts.signal = AbortSignal.timeout(3000);
        }
        const res = await fetcher(probe.url, opts);
        const t1 = Date.now();
        if (!res) continue;

        let netEpochMs = NaN;
        if (probe.kind === 'header') {
          const rawDate = res.headers && typeof res.headers.get === 'function'
            ? res.headers.get('date')
            : (res.headers && (res.headers.date || res.headers.Date));
          if (rawDate) {
            netEpochMs = Date.parse(rawDate);
          }
        } else if (probe.kind === 'json' && typeof res.json === 'function') {
          const data = await res.json();
          if (data && Number.isFinite(Number(data.unixtime))) {
            netEpochMs = Number(data.unixtime) * 1000;
          } else if (data && data.utc_datetime) {
            netEpochMs = Date.parse(data.utc_datetime);
          }
        }

        if (Number.isFinite(netEpochMs) && netEpochMs >= minEpoch && netEpochMs <= maxEpoch) {
          const rttMs = Math.max(0, t1 - t0);
          const correctedNetMs = netEpochMs + Math.round(rttMs / 2);
          clockSyncState.offsetMs = correctedNetMs - t1;
          clockSyncState.synced = true;
          clockSyncState.source = probe.name;
          clockSyncState.lastSyncedAt = new Date(correctedNetMs).toISOString();
          clockSyncState.rttMs = rttMs;
          clockSyncState.lastError = null;
          return getClockSyncState();
        }
      } catch (err) {
        lastErr = (err && err.message) ? err.message : String(err || 'Sync failed');
      }
    }
    clockSyncState.lastError = lastErr;
    return getClockSyncState();
  })();

  if (!customFetcher) {
    inFlightClockSync = task.finally(() => {
      inFlightClockSync = null;
    });
    return inFlightClockSync;
  }
  return task;
}

function startAutoClockSync(intervalMs = 30 * 60 * 1000) {
  syncNetworkTime(false).catch(() => {});
  if (!autoClockSyncTimer) {
    const safeMs = Math.max(60000, Number(intervalMs) || (30 * 60 * 1000));
    autoClockSyncTimer = setInterval(() => {
      syncNetworkTime(true).catch(() => {});
    }, safeMs);
    if (autoClockSyncTimer && typeof autoClockSyncTimer.unref === 'function') {
      autoClockSyncTimer.unref();
    }
  }
  return autoClockSyncTimer;
}

function sanitizeTimeStr(raw, fallback = '08:30') {
  const m = String(raw || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return fallback;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function parseTimeToMinutes(timeStr, fallbackMins = 510) {
  const clean = sanitizeTimeStr(timeStr, '');
  if (!clean) return fallbackMins;
  const [hh, mm] = clean.split(':').map(Number);
  return hh * 60 + mm;
}

function formatTime12h(timeStr, secondsStr = '') {
  const clean = sanitizeTimeStr(timeStr, '08:30');
  const [hhRaw, mm] = clean.split(':').map(Number);
  const period = hhRaw >= 12 ? 'PM' : 'AM';
  const hh12 = hhRaw % 12 === 0 ? 12 : hhRaw % 12;
  const secPart = secondsStr ? `:${String(secondsStr).padStart(2, '0')}` : '';
  return `${hh12}:${String(mm).padStart(2, '0')}${secPart} ${period}`;
}

function normalizeWeeklySchedule(settings = {}) {
  const legacyOpen = sanitizeTimeStr(settings.openTime, '08:30');
  const legacyClose = sanitizeTimeStr(settings.closeTime, '21:00');
  const rawSched = (settings && typeof settings.weeklySchedule === 'object' && settings.weeklySchedule) || {};

  const out = {};
  for (const day of WEEKDAYS) {
    const def = DEFAULT_WEEKLY_SCHEDULE[day.key];
    const row = rawSched[day.key] && typeof rawSched[day.key] === 'object' ? rawSched[day.key] : null;
    const isOpen = row && typeof row.open === 'boolean' ? row.open : def.open;
    const start = row && row.start ? sanitizeTimeStr(row.start, legacyOpen) : (rawSched[day.key] ? def.start : legacyOpen);
    const end = row && row.end ? sanitizeTimeStr(row.end, legacyClose) : (rawSched[day.key] ? def.end : legacyClose);
    out[day.key] = { open: Boolean(isOpen), start, end };
  }
  return out;
}

function resolveSafeTimezone(tz) {
  const candidate = String(tz || 'Asia/Colombo').trim() || 'Asia/Colombo';
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch (_) {
    return 'Asia/Colombo';
  }
}

function getLocalDateTimeSnapshot(timezone = 'Asia/Colombo', nowDate = null) {
  const tz = resolveSafeTimezone(timezone);
  const d = getSyncedNowDate(nowDate);

  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = {};
  for (const p of dtf.formatToParts(d)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }

  let hour = parseInt(parts.hour || '0', 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(parts.minute || '0', 10);
  const secondNum = parseInt(parts.second || '0', 10);
  const second = String(secondNum).padStart(2, '0');
  const year = parts.year || '2026';
  const month = parts.month || '01';
  const dayNum = parts.day || '01';
  const shortWd = String(parts.weekday || 'mon').slice(0, 3).toLowerCase();
  const dayKey = SHORT_DAY_TO_KEY[shortWd] || 'mon';
  const dayMeta = WEEKDAYS.find((w) => w.key === dayKey) || WEEKDAYS[0];
  const time24 = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const time24WithSeconds = `${time24}:${second}`;
  const isoDate = `${year}-${month}-${dayNum}`;

  // Tomorrow snapshot in the exact same timezone
  const tmrDate = new Date(d.getTime() + 24 * 60 * 60 * 1000);
  const tmrParts = {};
  for (const p of dtf.formatToParts(tmrDate)) {
    if (p.type !== 'literal') tmrParts[p.type] = p.value;
  }
  const tmrKey = SHORT_DAY_TO_KEY[String(tmrParts.weekday || 'tue').slice(0, 3).toLowerCase()] || 'tue';
  const tmrMeta = WEEKDAYS.find((w) => w.key === tmrKey) || WEEKDAYS[1];
  const tomorrowIsoDate = `${tmrParts.year || year}-${tmrParts.month || month}-${tmrParts.day || dayNum}`;

  let longDateEn = isoDate;
  try {
    longDateEn = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).format(d);
  } catch (_) {}

  return {
    timezone: tz,
    dayKey,
    dayNameEn: dayMeta.en,
    dayNameSi: dayMeta.si,
    dayNameTa: dayMeta.ta,
    isoDate,
    longDateEn,
    time24,
    time12: formatTime12h(time24),
    second,
    time24WithSeconds,
    time12WithSeconds: formatTime12h(time24, second),
    totalMinutes: hour * 60 + minute,
    epochMs: d.getTime(),
    isoUtc: d.toISOString(),
    tomorrowIsoDate,
    tomorrowDayNameEn: tmrMeta.en,
    tomorrowDayNameSi: tmrMeta.si,
    clockSynced: clockSyncState.synced,
    clockSource: clockSyncState.source
  };
}

function isMinuteWithinRange(currentMins, startMins, endMins) {
  if (startMins === endMins) return true;
  if (startMins < endMins) {
    return currentMins >= startMins && currentMins < endMins;
  }
  // Overnight shift (e.g. 18:00 to 02:00)
  return currentMins >= startMins || currentMins < endMins;
}

function findNextOpenWindow(schedule, currentDayKey, currentMins) {
  const startIdx = WEEKDAYS.findIndex((d) => d.key === currentDayKey);
  if (startIdx < 0) return null;

  for (let offset = 0; offset <= 7; offset++) {
    const dayMeta = WEEKDAYS[(startIdx + offset) % 7];
    const cfg = schedule[dayMeta.key];
    if (!cfg || !cfg.open) continue;

    const sMins = parseTimeToMinutes(cfg.start, 510);
    if (offset === 0) {
      if (currentMins < sMins) {
        return {
          isToday: true,
          dayEn: dayMeta.en,
          daySi: dayMeta.si,
          time24: cfg.start,
          time12: formatTime12h(cfg.start),
          labelEn: `Today at ${formatTime12h(cfg.start)}`,
          labelSi: `අද ${formatTime12h(cfg.start)} ට`
        };
      }
      continue;
    }

    const isTomorrow = offset === 1;
    return {
      isToday: false,
      dayEn: dayMeta.en,
      daySi: dayMeta.si,
      time24: cfg.start,
      time12: formatTime12h(cfg.start),
      labelEn: `${isTomorrow ? 'Tomorrow (' + dayMeta.en + ')' : dayMeta.en} at ${formatTime12h(cfg.start)}`,
      labelSi: `${isTomorrow ? 'හෙට (' + dayMeta.si + ')' : dayMeta.si} ${formatTime12h(cfg.start)} ට`
    };
  }
  return null;
}

function evaluateBusinessOpenStatus(settings = {}, nowDate = null) {
  const effectiveNow = getSyncedNowDate(nowDate);
  const tz = resolveSafeTimezone(settings.businessTimezone || 'Asia/Colombo');
  const snapshot = getLocalDateTimeSnapshot(tz, effectiveNow);
  const schedule = normalizeWeeklySchedule(settings);
  const enabled = Boolean(settings.isWorkingHoursEnabled);
  const todayRule = schedule[snapshot.dayKey] || { open: true, start: '08:30', end: '21:00' };

  if (!enabled) {
    return {
      enabled: false,
      isOpen: true,
      reason: 'always_open_24_7',
      snapshot,
      schedule,
      todayRule,
      nextOpen: null,
      clockSync: getClockSyncState()
    };
  }

  let isOpen = false;
  let reason = 'closed_today';
  if (todayRule.open) {
    const startMins = parseTimeToMinutes(todayRule.start, 510);
    const endMins = parseTimeToMinutes(todayRule.end, 1260);
    if (isMinuteWithinRange(snapshot.totalMinutes, startMins, endMins)) {
      isOpen = true;
      reason = 'within_working_hours';
    } else {
      isOpen = false;
      reason = snapshot.totalMinutes < startMins ? 'before_opening_time' : 'after_closing_time';
    }
  }

  const nextOpen = isOpen ? null : findNextOpenWindow(schedule, snapshot.dayKey, snapshot.totalMinutes);

  return {
    enabled: true,
    isOpen,
    reason,
    snapshot,
    schedule,
    todayRule,
    nextOpen,
    clockSync: getClockSyncState()
  };
}

function buildWorkingHoursPromptBlock(settings = {}, nowDate = null) {
  const effectiveNow = getSyncedNowDate(nowDate);
  const status = evaluateBusinessOpenStatus(settings, effectiveNow);
  const { snapshot, schedule, todayRule, enabled, isOpen, nextOpen } = status;

  const scheduleLines = WEEKDAYS.map((d) => {
    const row = schedule[d.key];
    const isToday = d.key === snapshot.dayKey ? ' [TODAY]' : '';
    const desc = row.open
      ? `OPEN ${formatTime12h(row.start)} - ${formatTime12h(row.end)} (${row.start}–${row.end})`
      : 'CLOSED';
    return `• ${d.en} (${d.si})${isToday}: ${desc}`;
  }).join('\n');

  const closedNote = String(settings.closedMessage || '').trim();
  const statusLine = !enabled
    ? 'OPEN NOW (24/7 Continuous Service — No closed hours restriction)'
    : isOpen
      ? `YES — OPEN NOW! (Today ${snapshot.dayNameEn} / ${snapshot.dayNameSi}: ${formatTime12h(todayRule.start)} to ${formatTime12h(todayRule.end)}, closes at ${formatTime12h(todayRule.end)})`
      : `NO — CLOSED NOW! (${todayRule.open ? `Today's hours: ${formatTime12h(todayRule.start)} – ${formatTime12h(todayRule.end)}` : `Today (${snapshot.dayNameEn} / ${snapshot.dayNameSi}) is a CLOSED day`})${nextOpen ? ` | Next Open: ${nextOpen.labelEn} / ${nextOpen.labelSi}` : ''}`;

  const syncLabel = snapshot.clockSynced
    ? `Live Auto-Synced (${snapshot.clockSource})`
    : 'Server Real-Time Clock';

  return `\n=== 🕒 LIVE REAL-TIME DATE, TIME & 7-DAY WORKING HOURS SCHEDULE (${snapshot.timezone}) ===
Current Real-Time Date: ${snapshot.longDateEn} (${snapshot.isoDate}) — ${snapshot.dayNameEn} (${snapshot.dayNameSi} / ${snapshot.dayNameTa})
Tomorrow's Date: ${snapshot.tomorrowIsoDate} — ${snapshot.tomorrowDayNameEn} (${snapshot.tomorrowDayNameSi})
Current Real-Time Clock: ${snapshot.time12WithSeconds} (${snapshot.time24WithSeconds} SLST) | Clock Sync: ${syncLabel}
LIVE STORE STATUS RIGHT NOW: ${statusLine}
${closedNote ? `Configured Closed Hours Note: "${closedNote}"` : ''}

Weekly 7-Day Working Hours Schedule:
${scheduleLines}

MANDATORY DATE, TIME & OPEN/CLOSED RULES:
1. For ANY question about today's date, current day, exact current time, tomorrow's date, delivery dates, OR store hours ("are you open?", "open da?", "ada open da?", "dan open da?", "ada wahala da?", "kiyatada arinne/wahanne?", "ada dawasa mokadda?", "dan welawa kiyada?"): ALWAYS answer strictly using the exact LIVE REAL-TIME values above.
2. NEVER guess! Answer truthfully based ONLY on LIVE STORE STATUS RIGHT NOW:
   - If OPEN NOW -> Clearly say YES (ඔව්, දැනට විවෘතයි / Yes, we are open right now) and mention today's closing time (${enabled ? formatTime12h(todayRule.end) : '24/7 Open'}).
   - If CLOSED NOW -> Clearly say NO (නැත, දැනට වසා ඇත / No, we are currently closed), explain why (today's schedule / current time ${snapshot.time12}), and tell them when we open next${nextOpen ? ` (${nextOpen.labelSi} / ${nextOpen.labelEn})` : ''}. Still help politely with product info, pricing, or taking an advance inquiry!
3. If customer asks what days we open or Sunday/weekend hours, read directly from the Weekly 7-Day Working Hours Schedule above.
=== END LIVE DATE, TIME & WORKING HOURS ===\n`;
}

module.exports = {
  WEEKDAYS,
  DEFAULT_WEEKLY_SCHEDULE,
  sanitizeTimeStr,
  parseTimeToMinutes,
  formatTime12h,
  normalizeWeeklySchedule,
  resolveSafeTimezone,
  getSyncedNowDate,
  syncNetworkTime,
  startAutoClockSync,
  getClockSyncState,
  _setClockOffsetForTest,
  getLocalDateTimeSnapshot,
  evaluateBusinessOpenStatus,
  buildWorkingHoursPromptBlock
};
