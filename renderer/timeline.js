'use strict';

function lectureTime(ms) {
  const clock = Daylight.elapsed(Math.max(0, ms));
  return ms < 3600000 ? clock.slice(3) : clock;
}

// A time-scaled scrubber and a chronological list share a selection. Equal
// offsets remain separately reachable with the arrow keys.
function bindTimeline({ edit, resolve, activate }) {
  const list = el('timeline-events');
  const rail = el('cue-track').querySelector('.cue-rail');
  const scrub = el('timeline-scrub');
  const pending = el('next-question');
  const unresolved = item => item.kind === 'question' && !item.resolved;
  const filters = [...document.querySelectorAll('.events-bar [data-filter]')];
  const labels = { capture: '板书', mark: '重点', question: '疑问', annotation: '批注', reply: 'AI 回复' };
  let filter = 'all';
  let lesson = null;
  let shown = [];
  let selected = -1;
  const lazy = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target;
      lazy.unobserve(image);
      imageUrl({ capture_id: image.dataset.capture }).then(src => {
        if (image.isConnected) image.src = src;
      }).catch(() => { image.alt = '截图暂不可用'; });
    }
  }, { root: list, rootMargin: '250px' });

  function button(label, icon, action, className) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.dataset.icon = icon;
    b.className = 'icon ' + className;
    b.addEventListener('click', action);
    return b;
  }

  function makeRow(event, index, number) {
    const row = document.createElement('div');
    row.className = 'event-row';
    row.dataset.kind = event.kind;
    row.dataset.resolved = event.resolved;
    row.setAttribute('role', 'listitem');
    const time = document.createElement('time');
    time.textContent = lectureTime(event.offset_ms);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'event-open';
    const label = document.createElement('span');
    label.className = 'event-kind';
    label.textContent = event.resolved ? '已解决' : labels[event.kind];
    const frame = String(number).padStart(2, '0');
    if (event.kind === 'capture') label.textContent += ' ' + frame;
    if (event.kind === 'question' && number) label.textContent += ' · 板书 ' + frame;
    if (event.resolved) label.dataset.icon = 'check';
    open.append(time, label);
    const image = event.kind === 'capture';
    if (image) {
      const preview = document.createElement('img');
      preview.alt = '查看板书 ' + number;
      preview.dataset.capture = event.capture_id;
      open.append(preview);
      lazy.observe(preview);
    }
    if (event.label) {
      const text = document.createElement('span');
      text.className = 'event-text';
      text.textContent = event.label;
      open.append(text);
    }
    const compare = lesson.status === 'ended' && ['question', 'mark'].includes(event.kind);
    open.title = (compare ? '对照复习 · ' : event.capture_id ? '回看板书 · ' : '') + (event.label || label.textContent);
    open.addEventListener('click', () => {
      select(index);
      activate(event);
    });
    row.append(open);
    if (!isReadonly() && ['question', 'mark'].includes(event.kind)) {
      const actions = document.createElement('div');
      actions.className = 'event-tools';
      if (event.kind === 'question') {
        const check = button(event.resolved ? '重新打开疑问' : '标为已解决', 'check', () => resolve(event), 'event-resolve');
        check.setAttribute('aria-pressed', String(event.resolved));
        actions.append(check);
      }
      actions.append(button('编辑' + labels[event.kind], 'pen-line', () => edit(event), 'event-edit'));
      row.append(actions);
    }
    return row;
  }

  function select(index, scroll = false) {
    const event = shown[index];
    if (!event) return;
    list.children[selected]?.classList.remove('current');
    rail.children[selected]?.classList.remove('current');
    selected = index;
    const item = list.children[selected];
    item.classList.add('current');
    rail.children[selected].classList.add('current');
    scrub.value = String(event.offset_ms);
    scrub.setAttribute('aria-valuetext', lectureTime(event.offset_ms) + ' ' + labels[event.kind] + ' ' + event.label);
    if (scroll) item.scrollIntoView({ block: 'nearest' });
  }

  function scale(ms) {
    scrub.max = String(Math.max(ms, 1));
    if (shown.length) {
      rail.style.setProperty('--span', Math.max(1, ms));
      // Setting max can move the thumb in Chromium.
      scrub.value = String(shown[selected]?.offset_ms ?? 0);
    }
  }

  function draw(next, tail = false) {
    const fresh = lesson?.id !== next?.id;
    const activeId = shown[selected]?.id;
    const scroll = list.scrollTop;
    const focused = document.activeElement.closest('.event-row');
    const focusedIndex = focused ? [...list.children].indexOf(focused) : -1;
    const target = focusedIndex >= 0 ? shown[focusedIndex]?.id : null;
    const wasResolve = document.activeElement.classList.contains('event-resolve');
    lesson = next;
    if (fresh || tail) filter = 'all';
    filters.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
    lazy.disconnect();
    list.replaceChildren();
    rail.replaceChildren();
    const events = lesson?.events || [];
    shown = filter === 'all' ? events : events.filter(e => e.kind === filter);
    selected = -1;
    scrub.disabled = !shown.length;
    el('cue-track').hidden = !events.length;
    document.querySelector('.events-bar').hidden = !events.length;
    // Number boards against the whole class, including when only questions
    // are visible. Repeated captures refer to the nearest earlier occurrence.
    const frames = new Map();
    let count = 0;
    for (const event of events) {
      if (event.kind === 'capture') frames.set(event.capture_id, ++count);
      if (filter !== 'all' && filter !== event.kind) continue;
      const tick = document.createElement('i');
      tick.dataset.kind = event.kind;
      tick.style.setProperty('--at', event.offset_ms);
      rail.append(tick);
      list.append(makeRow(event, list.childElementCount, frames.get(event.capture_id)));
    }
    if (!shown.length) {
      const empty = hint(filter === 'question' ? '这节课还没有疑问' : filter === 'capture' ? '还没有课堂板书' :
        isReadonly() && !lesson ? '这篇笔记还没有课堂记录' :
        !lesson ? '开始上课后，主动截取的板书会按时间加入这篇笔记。切到播放器，计时也会继续。' :
        lesson.status === 'ended' ? '这节课没有留下标记' : '截取第一张板书，或标记想回看的地方。');
      empty.dataset.icon = lesson ? 'bookmark' : 'history';
      list.append(empty);
    }
    scale(lesson?.elapsed_ms || 0);
    if (shown.length) {
      const previous = shown.findIndex(item => item.id === activeId);
      const startAtEnd = tail || (fresh && lesson.status !== 'ended');
      select(startAtEnd ? shown.length - 1 : Math.max(0, previous));
      list.scrollTop = startAtEnd ? list.scrollHeight : fresh ? 0 : scroll;
      const focusIndex = shown.findIndex(item => item.id === target);
      if (focusIndex >= 0) list.children[focusIndex].querySelector(wasResolve ? '.event-resolve' : '.event-open')?.focus({ preventScroll: true });
    }
    const questions = events.filter(unresolved).length;
    el('board-total').textContent = count + ' 张板书';
    pending.textContent = questions + ' 个待解疑问';
    pending.disabled = !questions;
  }

  pending.addEventListener('click', () => {
    if (filter === 'capture') {
      filter = 'all';
      draw(lesson);
    }
    let index = shown.findIndex((item, i) => i > selected && unresolved(item));
    if (index < 0) index = shown.findIndex(unresolved);
    if (index < 0) return;
    select(index, true);
    list.children[index].querySelector('.event-open').focus({ preventScroll: true });
  });

  for (const b of filters) b.addEventListener('click', () => {
    filter = b.dataset.filter;
    draw(lesson);
    list.scrollTop = 0;
  });
  el('last-event').addEventListener('click', () => select(shown.length - 1, true));
  scrub.addEventListener('input', () => {
    const ms = Number(scrub.value);
    let nearest = 0;
    for (let i = 1; i < shown.length; i++) {
      if (Math.abs(ms - shown[i].offset_ms) < Math.abs(ms - shown[nearest].offset_ms)) nearest = i;
    }
    select(nearest, true);
  });
  scrub.addEventListener('keydown', event => {
    if (!shown.length) return;
    switch (event.key) {
      case 'Enter': activate(shown[selected]); break;
      case 'Home': select(0, true); break;
      case 'End': select(shown.length - 1, true); break;
      case 'ArrowLeft': case 'ArrowDown': select(selected - 1, true); break;
      case 'ArrowRight': case 'ArrowUp': select(selected + 1, true); break;
      default: return;
    }
    event.preventDefault();
  });
  function focusCurrent() {
    if (!shown[selected]) return;
    select(selected, true);
    list.children[selected].querySelector('.event-open').focus({ preventScroll: true });
  }
  function locate(id) {
    const index = shown.findIndex(event => event.id === id);
    if (index < 0) return false;
    select(index, true);
    return true;
  }
  return { draw, scale, focusCurrent, locate };
}
