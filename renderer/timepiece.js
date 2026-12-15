'use strict';

function bindDaylight() {
  for (const scene of document.querySelectorAll('.landscape')) {
    scene.append(el('scenery').content.cloneNode(true));
  }
  // The supporting prints are already local CSS backgrounds. Have Chromium
  // decode them between interactions, before the first sweep across the dial.
  requestIdleCallback(() => {
    for (const part of document.querySelectorAll('.welcome .ridges > i, .welcome .stars')) {
      const image = new Image();
      image.src = 'assets/' + part.className + '.webp';
      image.decode().catch(() => {});
    }
  });
  const face = el('dial-template').content;
  // The ticks are two paths instead of 96 independent elements.
  for (const [selector, isHour] of [['.hour-ticks', true], ['.minute-ticks', false]]) {
    let path = '';
    for (let i = 0; i < 96; i++) {
      if ((i % 4 === 0) !== isHour) continue;
      const angle = i * Math.PI / 48;
      const point = r => (160 + Math.sin(angle) * r).toFixed(2) + ' ' + (160 - Math.cos(angle) * r).toFixed(2);
      path += 'M' + point(134) + 'L' + point(isHour ? (i % 12 ? 127 : 123) : 131);
    }
    face.querySelector(selector).setAttribute('d', path);
  }
  const root = document.documentElement;
  const clocks = [...document.querySelectorAll('.timepiece')];
  const key = 'phonote.daylight';
  let manual = null;
  let drawn, synced;
  try { manual = Daylight.readMinute(localStorage.getItem(key)); } catch { /* Default to local time. */ }

  function show(now) {
    const minute = manual ?? Daylight.minutes(now);
    const live = manual === null;
    if (drawn === minute && synced === live) return;
    const modeChanged = synced !== live;
    drawn = minute;
    synced = live;
    const { vars, phase } = Daylight.skyAt(minute);
    const time = Daylight.clock(minute);
    if (modeChanged) root.dataset.clock = live ? 'live' : 'manual';
    for (const [name, value] of Object.entries(vars)) root.style.setProperty('--' + name, value);
    for (const clock of clocks) {
      const dial = clock.querySelector('.dial');
      dial.setAttribute('aria-valuenow', minute);
      dial.setAttribute('aria-valuetext', time + '，' + phase + (live ? '，跟随本地时间' : '，手动'));
      clock.querySelector('.clock-time').textContent = time;
      clock.querySelector('.clock-phase').textContent = phase;
      if (modeChanged) {
        clock.querySelector('.sync-label').textContent = live ? '已同步' : '恢复同步';
        const sync = clock.querySelector('.clock-sync');
        sync.title = live ? '正在跟随本地时间，点击固定当前光景' : '恢复与本地时间同步';
        sync.setAttribute('aria-label', sync.title);
      }
    }
    document.querySelector('.dial-summary').textContent = phase + ' ' + time + (live ? '' : ' · 手动');
  }

  function choose(minute) {
    manual = minute;
    show(new Date());
    try {
      if (manual === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(manual));
    } catch { /* The dial remains usable in this window. */ }
  }

  for (const clock of clocks) {
    clock.append(face.cloneNode(true));
    const dial = clock.querySelector('.dial');
    const sync = clock.querySelector('.clock-sync');
    sync.addEventListener('click', () => choose(manual === null ? drawn : null));
    dial.addEventListener('keydown', event => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
      const next = Daylight.step(drawn, event.key, event.shiftKey);
      if (next === undefined) return;
      event.preventDefault();
      choose(next);
    });
    let drag;
    function preview(event) {
      if (drag?.id !== event.pointerId) return;
      const rect = dial.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      if (Math.hypot(x, y) < rect.width * .1) return;
      manual = Daylight.minuteAt(x, y);
      show(new Date());
    }
    dial.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      dial.focus({ preventScroll: true });
      drag = { id: event.pointerId, start: manual };
      dial.setPointerCapture(event.pointerId);
      preview(event);
    });
    dial.addEventListener('pointermove', preview);
    dial.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      preview(event);
      drag = null;
      choose(manual);
    });
    dial.addEventListener('lostpointercapture', event => {
      if (drag?.id !== event.pointerId) return;
      manual = drag.start;
      drag = null;
      show(new Date());
    });
  }
  el('print-menu').addEventListener('toggle', event => {
    if (event.newState === 'open') el('pocket-clock').querySelector('.dial').focus({ preventScroll: true });
  });
  return bindStudyTime(show);
}

function bindStudyTime(renderScene) {
  const key = 'phonote.study.today';
  const historyKey = 'phonote.study.week';
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Start with zero. */ }
  let week;
  try { week = JSON.parse(localStorage.getItem(historyKey)); } catch { /* Start with today. */ }
  // Upgrade the previous one-day counter without reconstructing older activity.
  if (saved?.date && !week) week = { [saved.date]: saved.ms };
  const sample = Daylight.studyClock(saved, new Date());
  const enabled = el('study-enabled');
  enabled.checked = preferredLayout('study-enabled', true);
  const counters = document.querySelectorAll('[data-study]');
  let inNote = false;
  let timer, lastDay, running, lastInput = -Infinity;
  let persisted = saved?.ms ?? 0;

  function update(interaction = false, save = false) {
    const now = new Date();
    const status = state.classroom?.status;
    const attending = status === 'running';
    const reading = !status && inNote && document.hasFocus() && !document.hidden &&
      !el('settings-dialog').open && !el('finder').open;
    const current = sample(now, performance.now(), enabled.checked && (reading || attending), interaction, attending);
    const changedDay = current.date !== lastDay;
    if (changedDay) {
      el('today').textContent = now.toLocaleDateString('zh-CN', {
        year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
      });
      lastDay = current.date;
    }
    if (current.running !== running) {
      running = current.running;
      document.body.classList.toggle('studying', running);
    }
    const shown = Daylight.elapsed(current.ms);
    for (const counter of counters) {
      if (counter.textContent !== shown) counter.textContent = shown;
    }
    if (changedDay || current.ms - persisted >= 10000 || (current.ms !== persisted && (save || !running))) {
      week = Daylight.studyWeek(now, week, current.ms);
      try {
        localStorage.setItem(key, JSON.stringify({ date: current.date, ms: current.ms }));
        localStorage.setItem(historyKey, JSON.stringify(week));
      } catch { /* Session only. */ }
      persisted = current.ms;
    }
    renderStudyWeek(week, current, changedDay);
    renderScene(now);
    clearTimeout(timer);
    // Wake once per displayed second during study, and once a minute at rest.
    const delay = running ? 1000 - current.ms % 1000 : 60000 - now.getTime() % 60000;
    timer = setTimeout(update, delay + 4);
  }

  enabled.addEventListener('change', () => {
    rememberLayout('study-enabled', enabled.checked);
    update(true, true);
  });
  function activity() {
    if (!inNote || !enabled.checked || performance.now() - lastInput < 1000) return;
    lastInput = performance.now();
    update(true);
  }
  for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input']) {
    document.addEventListener(name, activity, { capture: true, passive: true });
  }
  for (const name of ['visibilitychange', 'focus', 'blur', 'pageshow', 'pagehide', 'beforeunload']) {
    window.addEventListener(name, () => update(false, true));
  }
  for (const dialog of [el('settings-dialog'), el('finder')]) {
    new MutationObserver(() => update()).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  }
  update();
  return open => {
    inNote = open;
    update(true, true);
  };
}
