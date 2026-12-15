import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const api = vm.runInNewContext(readFileSync(new URL('./daylight.js', import.meta.url), 'utf8') + '\nDaylight');
const { clock, minutes, readMinute, minuteAt, step, skyAt, studyClock, elapsed } = api;

test('a background class tolerates a one-minute timer tick but ignores a suspended clock', () => {
  const start = new Date(2026, 11, 15, 9);
  const sample = studyClock(null, start);
  const step = ms => sample(new Date(+start + ms), ms, true, false, true);
  step(0);
  assert.equal(step(60000).ms, 60000);
  assert.equal(step(151000).ms, 60000);
});

test('an explicit class counts beyond five minutes away from the desk, stopping on pause', () => {
  const start = new Date(2026, 11, 15, 9);
  const sample = studyClock(null, start);
  for (let ms = 0; ms <= 400000; ms += 10000) {
    sample(new Date(+start + ms), ms, true, false, true);
  }
  assert.equal(sample(new Date(+start + 401000), 401000, false).ms, 401000);
  assert.equal(sample(new Date(+start + 411000), 411000, false).ms, 401000);
  const leave = studyClock(null, start);
  leave(start, 0, true, false, true);
  leave(new Date(+start + 1000), 1000, true, true, false);
  for (let ms = 2000; ms <= 320000; ms += 1000) leave(new Date(+start + ms), ms, true);
  assert.equal(leave(new Date(+start + 321000), 321000, true).ms, 301000);
});

test('a seven-day local history expires old days and ignores malformed data', () => {
  assert.equal(typeof api.studyWeek, 'function');
  const week = api.studyWeek(new Date(2026, 0, 2, 8), {
    '2025-12-26': 400, '2025-12-27': 9000, '2025-12-28': '10',
    '2025-12-30': -1, '2026-01-01': 60000, '2026-01-02': 31000, '2026-01-03': 1000,
  }, 41000);
  assert.deepEqual(Object.keys(week), ['2025-12-27','2025-12-28','2025-12-29','2025-12-30','2025-12-31','2026-01-01','2026-01-02']);
  assert.deepEqual(Object.values(week), [9000,0,0,0,0,60000,41000]);
  assert.deepEqual(Object.values(api.studyWeek(new Date(2026, 0, 2), null, 0)), [0,0,0,0,0,0,0]);
});

test('the noon-up dial resolves all 288 five-minute graduations, including midnight', () => {
  for (let m = 0; m < 1440; m += 5) {
    const angle = Math.PI * m / 720;
    assert.equal(minuteAt(-110 * Math.sin(angle), 110 * Math.cos(angle)), m);
  }
  assert.equal(clock(minuteAt(0, -1)), '12:00');
  assert.equal(clock(minuteAt(-1, 0)), '06:00');
  assert.equal(clock(minuteAt(1, 0)), '18:00');
  assert.equal(clock(minuteAt(0, 1)), '00:00');
});

test('the keyboard wraps and returns to the local clock without treating midnight as automatic', () => {
  assert.equal(step(1439, 'ArrowRight'), 0);
  assert.equal(step(0, 'ArrowDown'), 1439);
  assert.equal(step(1435, 'ArrowUp', true), 10);
  assert.equal(step(15, 'PageDown'), 1395);
  assert.equal(step(1395, 'PageUp'), 15);
  assert.equal(step(180, 'Home'), 0);
  assert.equal(step(120, 'End'), 1439);
  assert.equal(step(0, 'Enter'), null);
  assert.equal(step(5, 'Escape'), undefined);
  assert.equal(readMinute('0'), 0);
  assert.equal(readMinute('1439'), 1439);
  for (const input of [null, undefined, '', '-1', '1440', '5.5', 'mist', 'true', '  ']) assert.equal(readMinute(input), null);
  assert.equal(clock(minutes(new Date(2026, 11, 13, 8, 5))), '08:05');
});

test('the sky interpolates continuously, shows one primary light and keeps terrain opaque all day', () => {
  const midnight = skyAt(0).vars;
  const noon = skyAt(720).vars;
  assert.equal(midnight['moon-opacity'], 1);
  assert.equal(midnight.stars, 1);
  assert.equal(noon['sun-opacity'], 1);
  assert.equal(noon.stars, 0);
  assert.notEqual(skyAt(365).vars.zenith, skyAt(1075).vars.zenith);
  assert.notEqual(skyAt(365).vars['sun-x'], skyAt(1075).vars['sun-x']);
  assert.ok(parseFloat(noon['sun-y']) < parseFloat(skyAt(360).vars['sun-y']));
  let previous = skyAt(1439).vars;
  for (let minute = 0; minute < 1440; minute++) {
    const { vars } = skyAt(minute);
    const plates = Object.entries(vars).filter(([key]) => key.startsWith('ridge-')).map(([, value]) => value);
    assert.equal(Math.max(...plates), 1);
    assert.ok(plates.every(n => n >= 0 && n <= 1));
    assert.ok(plates.filter(n => n > 0).length <= 2);
    assert.ok(vars['sun-opacity'] + vars['moon-opacity'] <= 1.001);
    for (const ink of ['zenith', 'sky', 'horizon', 'halo']) {
      const values = vars[ink].match(/\d+/g);
      assert.equal(values.length, 3);
      values.forEach((value, i) => assert.ok(Math.abs(value - previous[ink].match(/\d+/g)[i]) <= 6));
    }
    previous = vars;
  }
});

test('study counts foreground intervals only and never rounds up partial seconds', () => {
  const start = new Date(2026, 11, 13, 8, 0);
  const sample = studyClock(null, start);
  const tick = (ms, active) => sample(new Date(+start + ms), ms, active);
  assert.equal(tick(0, false).ms, 0);
  assert.equal(tick(55000, true).ms, 0);
  assert.equal(tick(56000, true).ms, 1000);
  assert.equal(tick(56350, false).ms, 1350);
  assert.equal(tick(72000, false).ms, 1350);
  assert.equal(tick(75000, true).ms, 1350);
  assert.equal(tick(77200, false).ms, 3550);
  assert.equal(elapsed(3550), '00:00:03');
  assert.equal(elapsed(3782999), '01:03:02');
});

test('idle at five minutes, activity resumes at that instant without backfilling the gap', () => {
  const start = new Date(2026, 11, 13, 13);
  const sample = studyClock(null, start);
  const tick = (ms, active = false) => sample(new Date(+start + ms), ms, true, active);
  for (let i = 0; i <= 30; i++) tick(i * 10000);
  assert.equal(tick(303000).running, false);
  assert.equal(tick(305000, true).ms, 300000);
  assert.equal(tick(305800).ms, 300800);
});

test('local midnight resets the total, splitting only the part of the sample after midnight', () => {
  const start = new Date(2026, 11, 13, 23, 59, 59, 350);
  const saved = { date: '2026-12-13', ms: 3665000 };
  const sample = studyClock(saved, start);
  assert.equal(sample(start, 0, true).ms, 3665000);
  const today = new Date(+start + 1250);
  const result = sample(today, 1250, true);
  assert.equal(result.date, '2026-12-14');
  assert.equal(result.ms, 600);
  assert.equal(studyClock(saved, today)(today, 0, true).ms, 0);
  assert.equal(studyClock(result, today)(today, 0, false).ms, 600);
});

test('sleep, wall-clock jumps and invalid persisted totals do not inflate study time', () => {
  const start = new Date(2026, 11, 13, 10);
  const sample = studyClock({ date: '2026-12-13', ms: -1 }, start);
  assert.equal(sample(start, 0, true).ms, 0);
  assert.equal(sample(new Date(+start + 2000), 2000, true).ms, 2000);
  assert.equal(sample(new Date(+start + 400000), 400000, true).ms, 2000);
  assert.equal(sample(new Date(+start + 600000), 401000, true, true).ms, 2000);
  assert.equal(sample(new Date(+start + 600800), 401800, true).ms, 2800);
  assert.equal(sample(new Date(+start + 10000), 402800, true).ms, 2800);
  for (const ms of [NaN, null, Infinity, '123', 26 * 3600000]) {
    assert.equal(studyClock({ date: '2026-12-13', ms }, start)(start, 0, true).ms, 0);
  }
});
