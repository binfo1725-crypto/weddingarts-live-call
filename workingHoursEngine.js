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

function formatTime12h(timeStr) {
  const clean = sanitizeTimeStr(timeStr, '08:30');
  const [hhRaw, mm] = clean.split(':').map(Number);
  const period = hhRaw >= 12 ? 'PM' : 'AM';
  const hh12 = hhRaw % 12 === 0 ? 12 : hhRaw % 12;
  return `${hh12}:${String(mm).padStart(2, '0')} ${period}`;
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

function getLocalDateTimeSnapshot(timezone = 'Asia/Colombo', nowDate = new Date()) {
  const tz = resolveSafeTimezone(timezone);
  const d = nowDate instanceof Date && !Number.isNaN(nowDate.getTime()) ? nowDate : new Date();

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
  const year = parts.year || '2026';
  const month = parts.month || '01';
  const dayNum = parts.day || '01';
  const shortWd = String(parts.weekday || 'mon').slice(0, 3).toLowerCase();
  const dayKey = SHORT_DAY_TO_KEY[shortWd] || 'mon';
  const dayMeta = WEEKDAYS.find((w) => w.key === dayKey) || WEEKDAYS[0];
  const time24 = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const isoDate = `${year}-${month}-${dayNum}`;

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
    totalMinutes: hour * 60 + minute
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

function evaluateBusinessOpenStatus(settings = {}, nowDate = new Date()) {
  const tz = resolveSafeTimezone(settings.businessTimezone || 'Asia/Colombo');
  const snapshot = getLocalDateTimeSnapshot(tz, nowDate);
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
      nextOpen: null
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
    nextOpen
  };
}

function buildWorkingHoursPromptBlock(settings = {}, nowDate = new Date()) {
  const status = evaluateBusinessOpenStatus(settings, nowDate);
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

  return `\n=== 🕒 LIVE REAL-TIME DATE, TIME & 7-DAY WORKING HOURS SCHEDULE (${snapshot.timezone}) ===
Current Real-Time Date: ${snapshot.longDateEn} (${snapshot.isoDate}) — ${snapshot.dayNameEn} (${snapshot.dayNameSi} / ${snapshot.dayNameTa})
Current Real-Time Clock: ${snapshot.time12} (${snapshot.time24} SLST)
LIVE STORE STATUS RIGHT NOW: ${statusLine}
${closedNote ? `Configured Closed Hours Note: "${closedNote}"` : ''}

Weekly 7-Day Working Hours Schedule:
${scheduleLines}

MANDATORY DATE, TIME & OPEN/CLOSED RULES:
1. If customer asks "are you open?", "open da?", "ada open da?", "dan open da?", "ada wahala da?", "kiyatada arinne/wahanne?", or asks about today's date/day/time: ALWAYS verify using the exact LIVE REAL-TIME Date, Time, and Weekly Schedule above.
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
  getLocalDateTimeSnapshot,
  evaluateBusinessOpenStatus,
  buildWorkingHoursPromptBlock
};
