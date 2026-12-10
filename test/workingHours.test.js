const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');

test('WorkingHours #1: Accurate UTC -> Asia/Colombo (+05:30) midnight date & weekday rollover', () => {
  const wh = require(path.join(SERVER_DIR, 'workingHoursEngine.js'));

  // 2026-12-09T19:00:00Z is already Thursday 2026-12-10 00:30 AM in Asia/Colombo (+05:30)
  const utcLateNight = new Date('2026-12-09T19:00:00.000Z');
  const snap = wh.getLocalDateTimeSnapshot('Asia/Colombo', utcLateNight);

  assert.equal(snap.timezone, 'Asia/Colombo');
  assert.equal(snap.isoDate, '2026-12-10');
  assert.equal(snap.dayKey, 'thu');
  assert.equal(snap.dayNameEn, 'Thursday');
  assert.equal(snap.dayNameSi, 'බ්‍රහස්පතින්දා');
  assert.equal(snap.time24, '00:30');
  assert.equal(snap.time12, '12:30 AM');
  assert.equal(snap.totalMinutes, 30);
});

test('WorkingHours #2: Evaluates 7-day open/closed/overnight/24x7 states accurately', () => {
  const wh = require(path.join(SERVER_DIR, 'workingHoursEngine.js'));

  const customSettings = {
    isWorkingHoursEnabled: true,
    businessTimezone: 'Asia/Colombo',
    weeklySchedule: {
      mon: { open: true, start: '09:00', end: '18:00' },
      tue: { open: true, start: '09:00', end: '18:00' },
      wed: { open: true, start: '10:00', end: '20:00' },
      thu: { open: true, start: '09:00', end: '18:00' },
      fri: { open: true, start: '18:00', end: '02:00' }, // overnight shift
      sat: { open: false, start: '09:00', end: '13:00' },
      sun: { open: false, start: '09:00', end: '13:00' }
    }
  };

  // Wed 2026-12-09 14:30 SLST (09:00 UTC) -> OPEN
  const wedOpen = wh.evaluateBusinessOpenStatus(customSettings, new Date('2026-12-09T09:00:00.000Z'));
  assert.equal(wedOpen.isOpen, true);
  assert.equal(wedOpen.reason, 'within_working_hours');

  // Wed 2026-12-09 21:00 SLST (15:30 UTC) -> CLOSED after 20:00, next open Thu 9:00 AM
  const wedClosed = wh.evaluateBusinessOpenStatus(customSettings, new Date('2026-12-09T15:30:00.000Z'));
  assert.equal(wedClosed.isOpen, false);
  assert.equal(wedClosed.reason, 'after_closing_time');
  assert.equal(wedClosed.nextOpen.dayEn, 'Thursday');
  assert.equal(wedClosed.nextOpen.time12, '9:00 AM');

  // Sat 2026-12-12 11:00 SLST -> CLOSED ALL DAY, skips Sun (closed), next open Monday 9:00 AM
  const satClosed = wh.evaluateBusinessOpenStatus(customSettings, new Date('2026-12-12T05:30:00.000Z'));
  assert.equal(satClosed.isOpen, false);
  assert.equal(satClosed.reason, 'closed_today');
  assert.equal(satClosed.nextOpen.dayEn, 'Monday');

  // Fri overnight shift 23:30 SLST (18:00 UTC) -> OPEN
  const friNight = wh.evaluateBusinessOpenStatus(customSettings, new Date('2026-12-11T18:00:00.000Z'));
  assert.equal(friNight.isOpen, true);

  // When schedule enforcement is disabled -> always 24/7 OPEN
  const alwaysOpen = wh.evaluateBusinessOpenStatus({ ...customSettings, isWorkingHoursEnabled: false }, new Date('2026-12-12T05:30:00.000Z'));
  assert.equal(alwaysOpen.isOpen, true);
  assert.equal(alwaysOpen.reason, 'always_open_24_7');
});

test('WorkingHours #3: Prompt block & buildSystemPrompt inject live Date, Time, 7-day schedule & YES/NO directive', () => {
  const wh = require(path.join(SERVER_DIR, 'workingHoursEngine.js'));
  const sec = require(path.join(SERVER_DIR, 'securityHardening.js'));

  const sampleSettings = {
    isWorkingHoursEnabled: true,
    businessTimezone: 'Asia/Colombo',
    closedMessage: 'Sorry we are closed right now.',
    weeklySchedule: {
      mon: { open: true, start: '08:30', end: '17:30' },
      tue: { open: true, start: '08:30', end: '17:30' },
      wed: { open: true, start: '08:30', end: '17:30' },
      thu: { open: true, start: '08:30', end: '17:30' },
      fri: { open: true, start: '08:30', end: '17:30' },
      sat: { open: true, start: '09:00', end: '14:00' },
      sun: { open: false, start: '09:00', end: '14:00' }
    }
  };

  // Security sanitizer preserves weeklySchedule & businessTimezone cleanly
  const clean = sec.sanitizeSettingsUpdate(sampleSettings, {});
  assert.equal(clean.businessTimezone, 'Asia/Colombo');
  assert.equal(clean.weeklySchedule.sun.open, false);
  assert.equal(clean.weeklySchedule.sat.end, '14:00');

  const closedPrompt = wh.buildWorkingHoursPromptBlock(sampleSettings, new Date('2026-12-09T17:15:00.000Z')); // Wed 22:45 SLST
  assert.match(closedPrompt, /2026-12-09/);
  assert.match(closedPrompt, /Wednesday/);
  assert.match(closedPrompt, /10:45 PM/);
  assert.match(closedPrompt, /NO — CLOSED NOW!/);
  assert.match(closedPrompt, /Thursday/);

  const openPrompt = wh.buildWorkingHoursPromptBlock(sampleSettings, new Date('2026-12-09T05:00:00.000Z')); // Wed 10:30 AM SLST
  assert.match(openPrompt, /YES — OPEN NOW!/);
  assert.match(openPrompt, /closes at 5:30 PM/);
});

test('WorkingHours #4: buildSystemPrompt from server.js includes LIVE REAL-TIME DATE, TIME & WORKING HOURS section', () => {
  if (!process.env.ADMIN_PASSWORD) {
    process.env.ADMIN_PASSWORD = 'TestWorkingHoursPin99!';
  }
  const { buildSystemPrompt } = require(path.join(SERVER_DIR, 'server.js'));
  const prompt = buildSystemPrompt({ history: [], customerName: 'Kasun' }, 'Sample item Rs. 1,000', 'si-LK', 'Dan open da?', 'Singlish');
  assert.match(prompt, /LIVE REAL-TIME DATE, TIME & 7-DAY WORKING HOURS SCHEDULE/);
  assert.match(prompt, /LIVE STORE STATUS RIGHT NOW:/);
  assert.match(prompt, /Weekly 7-Day Working Hours Schedule:/);
});
