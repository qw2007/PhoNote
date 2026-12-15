'use strict';

// All positions are local civil time. The dial is for scenery only. It never
// feeds the note timestamps, date in the masthead, or the study counter.
const Daylight = (() => {
  const pad = n => String(n).padStart(2, '0');
  const wrap = minute => (minute % 1440 + 1440) % 1440;
  const clock = minute => pad(Math.floor(minute / 60)) + ':' + pad(minute % 60);
  const minutes = date => date.getHours() * 60 + date.getMinutes();
  const day = date => [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const elapsed = ms => clock(Math.floor(ms / 60000)) + ':' + pad(Math.floor(ms / 1000) % 60);
  function readMinute(raw) {
    if (!/^\d{1,4}$/.test(raw)) return null;
    return Number(raw) < 1440 ? Number(raw) : null;
  }

  // Clockwise: midnight below the horizon, noon at the zenith.
  function minuteAt(x, y) {
    return wrap(Math.round(Math.atan2(-x, y) * 144 / Math.PI) * 5);
  }

  function step(minute, key, shift) {
    const delta = shift ? 15 : 1;
    switch (key) {
      case 'ArrowRight': case 'ArrowUp': return wrap(minute + delta);
      case 'ArrowLeft': case 'ArrowDown': return wrap(minute - delta);
      case 'PageUp': return wrap(minute + 60);
      case 'PageDown': return wrap(minute - 60);
      case 'Home': return 0;
      case 'End': return 1439;
      case 'Enter': case ' ': return null;
      default: return undefined;
    }
  }

  // Minute, phase, ridge exposure, stars, birds, then independent inks for
  // zenith, lower sky, horizon, halo, and both halves of the printed sun.
  const keys = [
    [   0, '子夜', 'night',    1, 0, '091327', '213855', '536780', '85c4fd', 'fff9ed', 'ffdbaa'],
    [ 225, '深夜', 'night',  .94, 0, '101a30', '263d5c', '686585', 'aec9ec', 'fff8ec', 'ffd49e'],
    [ 306, '黎明', 'twilight',.4, 0, '283857', '986272', 'ffae6c', 'ff9868', 'fff4c0', 'ff985c'],
    [ 348, '日出', 'dawn',   .02,.7, '685069', 'ea8c73', 'ffd29a', 'ffb778', 'fff5c8', 'ffac68'],
    [ 420, '清晨', 'dawn',     0, 1, '637e9e', 'ffba8f', 'ffe2ae', 'ffd097', 'fffbe1', 'ffd58f'],
    [ 540, '上午', 'day',      0, 1, '365e85', '83b8cc', 'ffeac7', 'ffebba', 'fffdef', 'ffe9aa'],
    [ 690, '正午', 'day',      0,.6, '20527e', '74b5d1', 'e6edf0', 'ffeec4', 'fffff4', 'ffe5ac'],
    [ 800, '午后', 'day',      0,.7, '375a79', '89b4c9', 'ffe1b0', 'ffe9b9', 'fffdeb', 'ffe2a0'],
    [ 946, '午后', 'day',      0, 1, '4d617b', 'd8a385', 'ffce8f', 'ffc277', 'fff8d7', 'ffdc8f'],
    [1035, '落日', 'mountains',0, 1, '492936', 'd35a35', 'ffac59', 'ff8b48', 'fff5c2', 'ffb669'],
    [1080, '落日', 'mountains',0,.9, '402332', 'c54931', 'ff8949', 'ff8339', 'ffebaa', 'ff9452'],
    [1110, '暮色', 'twilight',.5, 0, '17253e', '7e495d', 'ff9b60', 'ff8743', 'ffe6b0', 'ff9956'],
    [1210, '入夜', 'night',  .94, 0, '0b1b36', '263f69', '846a78', '84b7f8', 'fffcec', 'ffd390'],
    [1260, '夜晚', 'night',    1, 0, '09132c', '263f61', '5a7092', '86c6ff', 'fffaee', 'ffdda9'],
  ];
  keys.push([1440, ...keys[0].slice(1)]);
  const inks = ['zenith', 'sky', 'horizon', 'halo', 'sun-top', 'sun-base'];
  const plates = ['night', 'twilight', 'dawn', 'day', 'mountains'];
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  function mixInk(a, b, t) {
    const channel = (color, i) => parseInt(color.slice(i, i + 2), 16);
    return 'rgb(' + [0, 2, 4].map(i => Math.round(mix(channel(a, i), channel(b, i), t))).join(' ') + ')';
  }

  function skyAt(minute) {
    const next = keys.findIndex(row => row[0] > minute);
    const a = keys[next - 1], b = keys[next];
    const t = ease((minute - a[0]) / (b[0] - a[0]));
    const vars = {
      stars: mix(a[3], b[3], t), birds: mix(a[4], b[4], t),
      angle: (minute / 4 - 180) + 'deg',
    };
    inks.forEach((ink, i) => { vars[ink] = mixInk(a[i + 5], b[i + 5], t); });
    // Only the upper print is translucent. Otherwise the sky shines through
    // the foreground when dissolving from one light direction to another.
    const from = plates.indexOf(a[2]), to = plates.indexOf(b[2]);
    plates.forEach((plate, i) => {
      let alpha = 0;
      if (i === Math.min(from, to)) alpha = 1;
      else if (i === Math.max(from, to)) alpha = from < to ? t : 1 - t;
      vars['ridge-' + plate] = alpha;
    });
    // One arc for each luminary. They sink behind the pass at twilight.
    for (const name of ['sun', 'moon']) {
      const sun = name === 'sun';
      const angle = (wrap(minute + (sun ? 0 : 720)) - 720) * Math.PI / 720;
      const altitude = Math.cos(angle);
      const elevation = Math.max(-.23, altitude);
      const setting = Math.max(0, (sun ? 0 : .27) - elevation);
      vars[name + '-x'] = 50 + Math.sin(angle) * 11 + '%';
      vars[name + '-y'] = (sun ? 51 : 54) - elevation * (sun ? 16 : 21) + setting * (sun ? 109 : 68) + '%';
      vars[name + '-size'] = (sun ? 50 : 36) - elevation * (sun ? 14 : 3) + '%';
      vars[name + '-opacity'] = ease(Math.min(1, Math.max(0, (altitude + (sun ? .175 : -.14)) / .17)));
    }
    return { phase: a[1], vars };
  }

  // Elapsed time comes from a monotonic clock. A wall-clock sample is only
  // used to split at local midnight and reject sleep or clock discontinuities.
  function studyClock(saved, now) {
    let date = day(now);
    let ms = saved?.date === date && Number.isFinite(saved.ms) && saved.ms >= 0 && saved.ms <= 25 * 3600000 ? saved.ms : 0;
    let previous, wall, active = false, idleAt = 0;
    return function sample(now, tick, eligible, interaction = false, attending = false) {
      const today = day(now);
      if (date !== today) {
        ms = 0;
        date = today;
      }
      const gap = now.getTime() - wall;
      // A background class can be throttled to one timer wake per minute.
      // Match the server's checkpoint window, keeping the shorter guard for ordinary reading.
      const maxGap = idleAt === Infinity ? 90000 : 30000;
      if (active && gap >= 0 && gap < maxGap && tick >= previous && tick - previous < maxGap) {
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const start = Math.max(previous, tick - (now.getTime() - midnight));
        ms += Math.max(0, Math.min(tick, idleAt) - start);
      }
      if (attending && eligible) idleAt = Infinity;
      else if (eligible && (interaction || !active || idleAt === Infinity)) idleAt = tick + 300000;
      previous = tick;
      wall = now.getTime();
      active = eligible;
      return { date, ms: Math.floor(ms), running: active && tick < idleAt };
    };
  }
  function studyWeek(now, saved, todayMs) {
    const week = {};
    for (let ago = 6; ago >= 0; ago--) {
      const key = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago));
      const value = ago ? saved?.[key] : todayMs;
      week[key] = Number.isFinite(value) && value >= 0 && value <= 25 * 3600000 ? Math.floor(value) : 0;
    }
    return week;
  }
  return { clock, readMinute, minutes, elapsed, minuteAt, step, skyAt, studyClock, studyWeek };
})();
