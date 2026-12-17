'use strict';

// Comparison borrows the open document, never a copy. The normal film, tree
// and tool panels keep their own state while this layout is on screen.
function bindComparison({ expand, change, locate }) {
  const reader = el('reader');
  const contents = el('review-index');
  const close = el('review-close');
  const layout = bindReviewLayout();
  const board = bindReviewBoard({ choose, expand, change, refresh, showBoard: layout.showBoard });
  const passages = bindReviewPassages({
    choose, save: passage => board.persist({ passage }), canChange: board.canChange,
  });
  let session = null;
  let item = null;
  let origin = null;
  let index = 0;

  function buttons() {
    const timeline = document.createDocumentFragment();
    const list = document.createDocumentFragment();
    let number = 0;
    for (const entry of session.events) {
      const title = entry.kind === 'capture' ? '板书 ' + boardNumber(++number) :
        entry.kind === 'question' && entry.resolved ? '已解决' : eventNames[entry.kind];
      const time = lectureTime(entry.offset_ms);
      const label = entry.label || title;
      const point = document.createElement('button');
      point.type = 'button';
      point.dataset.kind = entry.kind;
      point.dataset.resolved = String(Boolean(entry.resolved));
      point.title = time + ' · ' + label;
      point.setAttribute('aria-label', point.title);
      point.textContent = title;
      point.onclick = () => choose(entry);
      timeline.append(point);
      const button = document.createElement('button');
      button.type = 'button';
      const stamp = document.createElement('time');
      stamp.textContent = time;
      const name = document.createElement('span');
      name.textContent = label;
      button.append(stamp, name);
      button.onclick = () => {
        contents.hidePopover();
        choose(entry);
        reader.focus({ preventScroll: true });
      };
      list.append(button);
    }
    contents.replaceChildren(list);
    layout.row.replaceChildren(timeline);
    layout.load(session);
  }

  function indicate() {
    el('review-time').textContent = lectureTime(item.offset_ms);
    el('review-duration').textContent = lectureTime(session.elapsed_ms);
    el('review-prev').disabled = index <= 0;
    el('review-next').disabled = index === session.events.length - 1;
    for (const root of [layout.row, contents]) {
      const old = root.querySelector('[aria-current=true]');
      old?.removeAttribute('aria-current');
      root.children[index].setAttribute('aria-current', 'true');
    }
    for (const point of layout.row.children) point.tabIndex = point.hasAttribute('aria-current') ? 0 : -1;
    layout.row.style.setProperty('--progress', layout.row.children[index].style.left);
    layout.keepVisible();
    if (!state.sample) locate(item.id);
  }

  function decorate() {
    if (session && session.note_id === (state.sample?.note || state.openNote)?.id) passages.decorate(session, item);
  }

  function refresh(scroll = false) {
    if (!session) return;
    const focus = layout.row.contains(document.activeElement);
    buttons();
    decorate();
    indicate();
    board.show(session, item);
    if (scroll) passages.select(item, true);
    if (focus) layout.row.children[index].focus({ preventScroll: true });
    state.position.save();
  }

  function choose(target) {
    if (!target || !session) return;
    const next = session.events.findIndex(e => e.id === target.id);
    if (next < 0 || (next !== index && !board.confirmExit('切换时间点'))) return;
    const focus = layout.row.contains(document.activeElement);
    state.paragraph.finish();
    index = next;
    item = session.events[index];
    indicate();
    board.show(session, item);
    passages.select(item, true);
    if (focus) layout.row.children[index].focus({ preventScroll: true });
    state.position.save();
  }

  function enter(lesson, target, resume = false) {
    const note = state.sample?.note || state.openNote;
    if (!note || note.id !== lesson.note_id || !lesson.events.some(event => event.id === target.id)) return;
    origin = document.activeElement;
    if (!state.sample) setReading(true);
    const mark = resume && state.position.capture();
    session = lesson;
    item = target;
    index = session.events.indexOf(item);
    el('review-course').textContent = state.sample ? '高等数学' : el('course-name').textContent;
    el('review-name').textContent = state.sample ? '示例课 · 仅供体验' : '对照复习';
    close.textContent = state.sample ? '退出示例' : '返回笔记';
    document.body.classList.add('comparing');
    layout.showBoard(true);
    refresh(!resume);
    if (mark) state.position.restore(mark);
    reader.focus({ preventScroll: true });
    state.position.save();
  }

  function clear() {
    if (!session) return;
    for (const pop of [contents, el('review-keys')]) if (pop.matches(':popover-open')) pop.hidePopover();
    document.body.classList.remove('comparing');
    layout.clear();
    board.clear();
    passages.clear();
    contents.replaceChildren();
    session = item = origin = null;
  }
  function leave() {
    if (!session) return true;
    if (!board.confirmExit('退出对照复习')) return false;
    state.paragraph.finish();
    const active = origin;
    const mark = state.position.capture();
    clear();
    if (state.sample) {
      state.sample.exit();
      return true;
    }
    state.position.restore(mark);
    state.position.save();
    const target = active?.isConnected && active !== document.body && active.checkVisibility() ? active : reader;
    target.focus({ preventScroll: true });
    return true;
  }
  function update(next) {
    if (!session || state.sample) return;
    if (session.id !== next?.id || session.note_id !== next.note_id || !next.events.length) {
      leave();
      return;
    }
    const current = next.events.findIndex(e => e.id === item.id);
    if (current < 0 && !board.confirmExit('切换时间点')) return;
    session = next;
    index = Math.max(0, current);
    item = next.events[index];
    refresh();
  }

  el('review-link').onclick = passages.begin;
  el('review-edit').onclick = () => {
    passages.cancel();
    const node = readingBlockAt(readingSelection?.start ?? sourceBlocks.get(passages.node)?.start ??
      state.position.capture()?.top.offset ?? 0);
    if (node) state.paragraph.begin(node);
    else if (leave()) el('write').click();
  };
  el('review-prev').onclick = () => choose(session.events[index - 1]);
  el('review-next').onclick = () => choose(session.events[index + 1]);
  close.onclick = leave;
  contents.addEventListener('toggle', () => {
    if (contents.matches(':popover-open')) contents.children[index]?.focus();
  });

  window.addEventListener('keydown', event => {
    if (!session || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || document.querySelector('dialog[open], :popover-open')) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (['k', 'b'].includes(key) || (event.shiftKey && ['l', 'p', 'f'].includes(key))) {
        if (state.sample || !leave()) { event.preventDefault(); event.stopImmediatePropagation(); }
      }
      return;
    }
    if (event.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
    if (key === 'escape') {
      if (passages.picking) passages.cancel();
      else if (board.editing) board.cancel();
      else leave();
    } else if (passages.picking || event.target === el('review-sash') || state.paragraph.editing) return;
    else if (key === 'arrowleft' || key === 'arrowright') choose(session.events[index + (key === 'arrowleft' ? -1 : 1)]);
    else if ((key === 'home' || key === 'end') && layout.row.contains(event.target)) choose(session.events.at(key === 'home' ? 0 : -1));
    else {
      const id = { b: 'review-toggle', n: 'review-write', r: 'review-resolve', l: 'review-link', e: 'review-edit', '?': 'review-help' }[key];
      if (!id || el(id).hidden || event.repeat) return;
      el(id).click();
    }
    event.preventDefault();
  });
  return {
    enter, update, leave, clear, choose, decorate, confirmExit: board.confirmExit,
    get active() { return Boolean(session); },
    get linking() { return passages.picking; },
    location() { return session && !state.sample ? { lesson: session.id, event: item.id } : null; },
  };
}
