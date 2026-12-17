'use strict';

// Separate equal and very close timestamps without losing their ordering.
// A long lecture scrolls horizontally so every event keeps a real hit target.
function reviewTicks(events, duration, width) {
  const pad = 33;
  const step = 66;
  const extent = Math.max(width, step * events.length);
  const end = Math.max(duration, events.at(-1)?.offset_ms || 0, 1);
  let previous = pad - step;
  return events.map(({ offset_ms }, index) => {
    const x = Math.round(extent * offset_ms / end);
    const right = extent - pad - (events.length - index - 1) * step;
    previous = Math.min(right, Math.max(previous + step, x));
    return previous;
  });
}

function bindReviewLayout() {
  const pages = el('note').querySelector('.pages');
  const sash = el('review-sash');
  const toggle = el('review-toggle');
  const track = el('review-track');
  const row = document.createElement('div');
  row.className = 'review-points';
  track.append(row);
  let ratio = 54;
  let drag = null;
  let session = null;
  try {
    const value = Number(localStorage.getItem('phonote.layout.review-width'));
    if (value >= 25 && value <= 80) ratio = value;
  } catch { /* Use the balanced split. */ }

  function limits() {
    const width = Math.max(820, pages.clientWidth);
    return [Math.max(25, Math.ceil(38000 / width)), Math.min(80, Math.floor(100 - 36000 / width))];
  }
  function set(value, remember = false) {
    const [min, max] = limits();
    const pct = Math.max(min, Math.min(max, Math.round(value)));
    pages.style.setProperty('--review-size', pct + '%');
    sash.setAttribute('aria-valuemin', min);
    sash.setAttribute('aria-valuemax', max);
    sash.setAttribute('aria-valuenow', pct);
    sash.setAttribute('aria-valuetext', '正文宽度 ' + pct + '%');
    if (remember) {
      ratio = pct;
      try { localStorage.setItem('phonote.layout.review-width', String(pct)); } catch { /* Window only. */ }
    }
  }
  function showBoard(show) {
    document.body.classList.toggle('board-off', !show);
    toggle.setAttribute('aria-expanded', String(show));
    const label = show ? '收起板书' : '展开板书';
    toggle.setAttribute('aria-label', label);
    toggle.title = label + '（B）';
  }
  toggle.addEventListener('click', () => {
    if (el('thought-edit').hidden) showBoard(document.body.classList.contains('board-off'));
    else el('thought-text').focus();
  });
  sash.addEventListener('keydown', e => {
    const current = Number(sash.getAttribute('aria-valuenow'));
    const [min, max] = limits();
    const next = { ArrowLeft: current - 2, ArrowRight: current + 2, Home: min, End: max, Enter: 54 }[e.key];
    if (next === undefined || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    set(next, true);
  });
  sash.addEventListener('dblclick', () => set(54, true));
  sash.addEventListener('pointerdown', e => {
    if (e.button || drag) return;
    drag = { id: e.pointerId, rect: pages.getBoundingClientRect() };
    state.position.save();
    sash.setPointerCapture(e.pointerId);
    pages.classList.add('sizing');
  });
  sash.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    set((e.clientX - drag.rect.left) / drag.rect.width * 100);
  });
  sash.addEventListener('lostpointercapture', () => {
    if (drag) set(Number(sash.getAttribute('aria-valuenow')), true);
    drag = null;
    pages.classList.remove('sizing');
  });
  function keepVisible() {
    const active = row.querySelector('[aria-current=true]');
    if (!active || !track.clientWidth) return;
    const pos = active.offsetLeft + active.offsetWidth / 2;
    if (pos < track.scrollLeft + 33 || pos > track.scrollLeft + track.clientWidth - 33) {
      track.scrollLeft = pos - track.clientWidth / 2;
    }
  }
  function scale() {
    if (!session || !track.clientWidth) return;
    const ticks = reviewTicks(session.events, session.elapsed_ms, track.clientWidth);
    row.style.width = Math.max(track.clientWidth, ticks.at(-1) + 33) + 'px';
    ticks.forEach((x, index) => { row.children[index].style.left = x + 'px'; });
    const active = row.querySelector('[aria-current=true]');
    if (active) row.style.setProperty('--progress', active.style.left);
    keepVisible();
  }
  new ResizeObserver(() => {
    if (!session) return;
    if (!drag) set(ratio);
    scale();
  }).observe(pages);
  new ResizeObserver(scale).observe(track);
  return {
    row, showBoard, keepVisible,
    load(lesson) {
      session = lesson;
      set(ratio);
      scale();
    },
    clear() { session = null; row.replaceChildren(); showBoard(true); },
  };
}
