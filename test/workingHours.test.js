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

test('WorkingHours #5: Auto-sync computes offset from network HTTP Date header, feeds snapshots/prompts & survives offline failures', async () => {
  const wh = require(path.join(SERVER_DIR, 'workingHoursEngine.js'));

  try {
    // Mock upstream returning a fixed future network UTC timestamp (+1 hour ahead of system clock)
    const futureMs = Date.now() + 60 * 60 * 1000;
    const futureHttpDate = new Date(futureMs).toUTCString();
    const syncRes = await wh.syncNetworkTime(true, async () => ({
      headers: { get: (k) => (k.toLowerCase() === 'date' ? futureHttpDate : null) }
    }));

    assert.equal(syncRes.synced, true);
    assert.equal(syncRes.source, 'google-http-date');
    assert.ok(Math.abs(syncRes.offsetMs - 60 * 60 * 1000) < 5000, `Expected ~+3600000ms offset, got ${syncRes.offsetMs}`);

    const snap = wh.getLocalDateTimeSnapshot('Asia/Colombo');
    assert.match(snap.time24WithSeconds, /^\d{2}:\d{2}:\d{2}$/);
    assert.match(snap.time12WithSeconds, /^\d{1,2}:\d{2}:\d{2}\s(?:AM|PM)$/);
    assert.match(snap.tomorrowIsoDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(snap.clockSynced, true);
    assert.ok(Math.abs(snap.epochMs - futureMs) < 5000);

    // Explicit nowDate must still override synced offset deterministically
    const explicitSnap = wh.getLocalDateTimeSnapshot('Asia/Colombo', new Date('2026-12-09T19:00:00.000Z'));
    assert.equal(explicitSnap.isoDate, '2026-12-10');
    assert.equal(explicitSnap.time24, '00:30');

    // Offline failure keeps last valid offset cleanly without throwing
    const offlineRes = await wh.syncNetworkTime(true, async () => {
      throw new Error('Network unreachable');
    });
    assert.equal(offlineRes.synced, true);
    assert.match(String(offlineRes.lastError || ''), /Network unreachable|No reachable/);
  } finally {
    wh._setClockOffsetForTest(0, { synced: false, source: 'system-clock', lastSyncedAt: null, rttMs: 0, lastError: null });
  }
});

test('WorkingHours #6: /api/time/now returns no-store real-time snapshot and frontend UI includes 1s live synced clock', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  if (!process.env.ADMIN_PASSWORD) {
    process.env.ADMIN_PASSWORD = 'TestWorkingHoursPin99!';
  }
  const { app } = require(path.join(SERVER_DIR, 'server.js'));

  const uiSrc = fs.readFileSync(path.join(SERVER_DIR, 'public', 'working-hours-ui.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(uiSrc), 'public/working-hours-ui.js must compile cleanly');
  assert.ok(uiSrc.includes('/api/time/now'), 'Frontend UI must sync from /api/time/now');
  assert.ok(uiSrc.includes('omnisix-nav-live-clock'), 'Frontend UI must render global real-time navbar clock');
  assert.ok(uiSrc.includes('setInterval(updateClockAndStatus, 1000)'), 'Frontend UI clock must tick every 1 second');

  let srv;
  try {
    srv = app.listen(0);
    await new Promise((resolve) => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    const res = await fetch(`${base}/api/time/now?tz=Asia/Colombo`);
    assert.equal(res.status, 200);
    assert.match(String(res.headers.get('cache-control') || ''), /no-store/);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.ok(Number.isFinite(Number(json.serverEpochMs)));
    assert.ok(json.snapshot && json.snapshot.timezone === 'Asia/Colombo');
    assert.match(json.snapshot.time12WithSeconds, /^\d{1,2}:\d{2}:\d{2}\s(?:AM|PM)$/);
  } finally {
    if (srv) {
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
      await new Promise((resolve) => srv.close(resolve));
    }
  }
});
