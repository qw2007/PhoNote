'use strict';

// Associations are scoped to the currently open lesson. A timestamp in the
// Markdown is ordinary text; duplicated clocks and repeated quotes are common.
function bindReviewPassages({ choose, save, canChange }) {
  const reader = el('reader');
  const guidance = el('review-guidance');
  const link = el('review-link');
  let groups = new Map();
  let locations = new Map();
  let active = null;
  let pick = null;

  function showTip(text = '') {
    guidance.hidden = !text;
    guidance.textContent = text;
  }
  function cancel() {
    pick?.classList.remove('review-pick');
    pick = null;
    reader.classList.remove('picking');
    link.setAttribute('aria-pressed', 'false');
    showTip();
  }
  function clear() {
    cancel();
    for (const node of groups.keys()) {
      node.querySelector('.passage-link')?.remove();
      delete node.dataset.reviewHint;
      node.classList.remove('review-current', 'review-linked');
    }
    reader.querySelectorAll('.review-context').forEach(node => node.classList.remove('review-context'));
    groups.clear();
    locations.clear();
    active = null;
  }
  function select(event, scroll = false) {
    cancel();
    active = event;
    reader.querySelectorAll('.review-context').forEach(node => node.classList.remove('review-context'));
    for (const [node, list] of groups) {
      const selected = locations.get(event.id) === node;
      const item = selected ? event : list[0];
      node.classList.toggle('review-current', selected);
      if (selected && event.kind === 'question') node.dataset.reviewHint = event.resolved ? '已解决' : '课堂疑问';
      else delete node.dataset.reviewHint;
      const button = node.querySelector('.passage-link');
      if (!button) continue;
      const more = list.length > 1 ? ' · 共 ' + list.length + ' 条，点击切换' : '';
      button.dataset.time = lectureTime(item.offset_ms);
      button.dataset.more = list.length > 1 ? '+' + (list.length - 1) : '';
      button.title = button.dataset.time + ' ' + item.label + more;
      button.setAttribute('aria-label', '回看 ' + button.title);
      button.setAttribute('aria-current', String(selected));
    }
    const target = locations.get(event.id);
    let last = target;
    if (target?.matches('h2,h3,h4')) {
      while (last.nextElementSibling?.matches('p:not(.review-linked),blockquote:not(.review-linked),pre:not(.review-linked)')) {
        last = last.nextElementSibling;
        last.classList.add('review-context');
      }
    }
    if (scroll && target) {
      const top = reader.getBoundingClientRect().top;
      const rect = target.getBoundingClientRect();
      const end = last.getBoundingClientRect().bottom - top;
      const margin = Math.min(65, reader.clientHeight * .15);
      if (rect.top - top < 8 || end > reader.clientHeight - 8) reader.scrollTop += rect.top - top - margin;
    }
    if (!target && event.review?.passage) showTip('原段已变动或内容重复，无法准确定位。' + (canChange() ? '请重新关联段落。' : ''));
    link.textContent = target ? '重新关联' : '关联段落';
    link.title = (target ? '重新选择关联段落' : '把当前时间点与正文段落关联') + '（L）';
    link.setAttribute('aria-label', link.title);
  }

  function decorate(lesson, event) {
    clear();
    const blocks = readingBlocks();
    const text = el('note-body').value;
    const annotations = new Map(state.openNote?.annotations?.map(a => [a.annotation_id, a.anchor]));
    for (const item of lesson.events) {
      const anchor = item.review?.passage || annotations.get(item.annotation_id);
      if (!anchor?.quote) continue;
      const at = locateTextAnchor(anchor, text);
      if (at < 0) continue;
      const node = readingBlockAt(at, blocks);
      if (!node || at > sourceBlocks.get(node).end) continue;
      if (!groups.has(node)) groups.set(node, []);
      groups.get(node).push(item);
      locations.set(item.id, node);
    }
    for (const [node, items] of groups) {
      node.classList.add('review-linked');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'passage-link';
      button.addEventListener('click', () => {
        const index = items.findIndex(item => item.id === active.id);
        choose(items[(index + 1) % items.length]);
      });
      // No text node here: a drag selection must contain only the original note.
      node.append(button);
    }
    select(event);
  }

  function target(node) {
    pick?.classList.remove('review-pick');
    pick = node;
    pick.classList.add('review-pick');
    pick.scrollIntoView({ block: 'nearest' });
  }
  function begin() {
    if (!canChange() || !active) return;
    if (pick) { select(active); return; }
    const first = locations.get(active.id) || readingBlockAt(readingSelection?.start ?? state.position.capture()?.top.offset ?? 0);
    if (!first) { showTip('先在笔记中写下正文，再关联段落。'); return; }
    reader.classList.add('picking');
    link.setAttribute('aria-pressed', 'true');
    showTip('点击要关联的段落，或用 ↑ ↓ 选择、Enter 确认、Esc 取消。');
    reader.focus({ preventScroll: true });
    target(first);
  }
  function commit(node) {
    const { start, end } = sourceBlocks.get(node);
    const source = el('note-body').value;
    const first = source.slice(start, end).search(/\S/);
    const passage = first < 0 ? null : passageAt(source, start + first);
    if (!passage) { showTip('请选择包含文字的段落。'); return; }
    cancel();
    save(passage);
  }
  reader.addEventListener('click', e => {
    if (!active) return;
    const node = e.target.closest('p,h2,h3,h4,li,blockquote,pre');
    if (pick && sourceBlocks.has(node)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      commit(node);
    } else if (!pick && groups.has(node) && locations.get(active.id) !== node &&
               !e.target.closest('button,textarea') && window.getSelection().isCollapsed) {
      choose(groups.get(node)[0]);
    }
  }, true);
  reader.addEventListener('keydown', e => {
    if (!pick || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const blocks = readingBlocks();
    const index = blocks.indexOf(pick);
    const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: blocks.length - 1 }[e.key];
    if (e.key === 'Enter') commit(pick);
    else if (e.key === 'Escape') select(active);
    else if (next !== undefined) target(blocks[Math.max(0, Math.min(blocks.length - 1, next))]);
    else return;
    e.preventDefault();
  });
  return { clear, decorate, select, begin, cancel, get picking() { return Boolean(pick); },
    get node() { return locations.get(active?.id); } };
}
