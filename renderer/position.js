'use strict';

// A local scroll bookmark contains offsets and line fingerprints only. In
// contrast, a passage deliberately travels with a classroom event in SQLite.
function fingerprint(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function safeIndex(text, index) {
  const n = Math.min(text.length, Math.max(0, Math.trunc(index) || 0));
  return n && /[\uDC00-\uDFFF]/.test(text[n]) ? n - 1 : n;
}

function passageAt(text, at) {
  const offset = safeIndex(text, at);
  let start = offset ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
  let end = text.indexOf('\n', offset);
  if (end < 0) end = text.length;
  if (!text.slice(start, end).trim()) return null;
  start = safeIndex(text, Math.max(start, Math.min(offset - 80, end - 192)));
  end = safeIndex(text, Math.min(end, start + 192));
  return {
    offset: start, quote: text.slice(start, end),
    prefix: text.slice(safeIndex(text, start - 48), start),
    suffix: text.slice(end, safeIndex(text, end + 48)),
  };
}

function bookmarkAt(text, at) {
  const offset = safeIndex(text, at);
  const begin = offset ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
  const stop = text.indexOf('\n', offset);
  const end = stop < 0 ? text.length : stop;
  const prev = text.slice(0, begin).trimEnd();
  const next = text.slice(end).trimStart();
  return {
    offset, column: offset - begin, hash: fingerprint(text.slice(begin, end)),
    prev: prev && fingerprint(prev.slice(prev.lastIndexOf('\n') + 1).trim()),
    next: next && fingerprint(next.split('\n', 1)[0].trim()),
  };
}

function bookmarkOffset(text, mark) {
  const offset = safeIndex(text, mark?.offset);
  if (!text || !Number.isInteger(mark?.hash)) return offset;
  const here = bookmarkAt(text, offset);
  if (here.hash === mark.hash && here.prev === mark.prev && here.next === mark.next) {
    return safeIndex(text, offset - here.column + (Number(mark.column) || 0));
  }
  const lines = [];
  let start = 0;
  for (const value of text.split('\n')) {
    if (value.trim()) lines.push({ start, length: value.length, hash: fingerprint(value), trimmed: fingerprint(value.trim()) });
    start += value.length + 1;
  }
  let best = offset;
  let score = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.hash === mark.hash;
    const context = Number(Boolean(mark.prev && lines[i - 1]?.trimmed === mark.prev)) +
      Number(Boolean(mark.next && lines[i + 1]?.trimmed === mark.next));
    const weight = match ? 4 + context : context === 2 ? 3 : line.trimmed === mark.next ? 2 : line.trimmed === mark.prev ? 1 : 0;
    const candidate = line.start + (match ? Math.min(line.length, Number(mark.column) || 0) : 0);
    if (weight > score || (weight === score && Math.abs(candidate - offset) < Math.abs(best - offset))) {
      best = candidate;
      score = weight;
    }
  }
  return safeIndex(text, best);
}

// Reuse the browser's own wrapping rules for source positions. Only build
// the mirror when navigating or checkpointing, never on each keystroke.
function withSourceMirror(editor, read) {
  const mirror = document.createElement('div');
  const style = getComputedStyle(editor);
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden', pointerEvents: 'none',
    width: editor.clientWidth + 'px', font: style.font, lineHeight: style.lineHeight,
    padding: style.padding, whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
    letterSpacing: style.letterSpacing, tabSize: style.tabSize, wordBreak: style.wordBreak,
  });
  const text = document.createTextNode(editor.value + '\u200b');
  mirror.append(text);
  document.body.append(mirror);
  try {
    const range = document.createRange();
    const inset = (parseFloat(style.lineHeight) - parseFloat(style.fontSize)) / 2;
    return read(offset => {
      range.setStart(text, Math.max(0, Math.min(text.length - 1, offset)));
      range.setEnd(text, range.startOffset + 1);
      return range.getBoundingClientRect().top - inset;
    });
  } finally {
    mirror.remove();
  }
}

function firstAtHeight(length, top, at) {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (at(middle) < top - 3) low = middle + 1;
    else high = middle;
  }
  return low;
}

function revealSource(start, end = start, gap = null, focus = true) {
  const editor = el('note-body');
  editor.setSelectionRange(start, end);
  if (focus) editor.focus({ preventScroll: true });
  editor.scrollTop = start ? withSourceMirror(editor, y => y(start) - (gap ?? editor.clientHeight * .38)) : 0;
}

function readingBlocks() {
  return [...el('reader').querySelectorAll('h2,h3,h4,p,li,pre,blockquote')].filter(node => sourceBlocks.has(node));
}

function readingBlockAt(offset, blocks = readingBlocks()) {
  return blocks.findLast(node => sourceBlocks.get(node).start <= offset) || blocks[0];
}

function readingPoint(block, offset) {
  if (!block || offset <= sourceBlocks.get(block).start) return block?.getBoundingClientRect().top;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const start = sourceOffsets.get(text);
    if (start === undefined || start + text.length <= offset) continue;
    const range = new Range();
    range.setStart(text, Math.max(0, offset - start));
    range.setEnd(text, range.startOffset + 1);
    return range.getBoundingClientRect().top;
  }
  return block.getBoundingClientRect().top;
}

function bindPosition() {
  const editor = el('note-body');
  const reader = el('reader');
  let current = null;
  let remembered = null;
  let timer;
  let restoring = false;
  let previousWidth = 0;
  let library = '';
  const view = () => reader.hidden ? editor : reader;
  const storageKey = () => {
    const { notesDir, bundleBackend, apiBase } = state.config;
    return 'phonote.positions.' + fingerprint(bundleBackend !== false ? notesDir || '' : apiBase || '');
  };
  function positions() {
    try {
      const data = JSON.parse(localStorage.getItem(library));
      if (Array.isArray(data)) return data.filter(row => typeof row?.id === 'string');
    } catch { /* Session-only use works without preferences. */ }
    return [];
  }

  function onPage() {
    const top = reader.getBoundingClientRect().top;
    const node = readingBlocks().find(block => block.getBoundingClientRect().bottom > top + 4);
    if (!node) return { offset: 0, gap: 0 };
    const range = sourceBlocks.get(node);
    const bounds = node.getBoundingClientRect();
    let offset = range.start;
    if (bounds.top < top - 16 && bounds.height > 46) {
      const inset = parseFloat(getComputedStyle(node).paddingLeft) || 0;
      const hit = document.caretPositionFromPoint?.(bounds.left + inset + 3, top + 12);
      if (hit && node.contains(hit.offsetNode)) {
        const anchor = sourcePosition(hit.offsetNode, hit.offset, false);
        if (Number.isInteger(anchor)) offset = anchor;
      }
    }
    return { offset, gap: readingPoint(node, offset) - top };
  }
  function capture() {
    if (!current || !view().clientWidth) return null;
    const text = editor.value;
    const reading = !reader.hidden;
    const pos = reading ? onPage() : !editor.scrollTop ? { offset: 0, gap: 0 } : withSourceMirror(editor, y => {
      const offset = firstAtHeight(text.length, editor.scrollTop, y);
      return { offset, gap: y(offset) - editor.scrollTop };
    });
    const node = view();
    const last = node.scrollHeight > node.clientHeight + 2 && node.scrollTop + node.clientHeight >= node.scrollHeight - 2;
    return {
      id: current, reading, top: bookmarkAt(text, pos.offset), gap: pos.gap, last,
      folded: el('note-cover').classList.contains('folded'),
      cursor: bookmarkAt(text, editor.selectionStart), end: editor.selectionEnd,
      compare: state.compare?.location() || null,
    };
  }

  function save() {
    clearTimeout(timer);
    if (restoring || !current || (state.sample?.note || state.openNote)?.id !== current) return;
    const mark = capture();
    if (!mark) return;
    remembered = mark;
    if (!library) return;
    const saved = positions().filter(entry => entry.id !== current);
    try { localStorage.setItem(library, JSON.stringify([mark, ...saved.slice(0, 99)])); } catch { /* In memory. */ }
  }

  function restore(mark, { fromToggle = false, scrollOnly = false } = {}) {
    if (!mark || mark.id !== current) return;
    restoring = true;
    try {
      const start = bookmarkOffset(editor.value, mark.top);
      const gap = Math.max(-view().clientHeight, Math.min(view().clientHeight, Number(mark.gap) || 0));
      if (reader.hidden && !scrollOnly) {
        const selection = fromToggle && readingSelection;
        let caret = bookmarkOffset(editor.value, mark.cursor);
        let end = caret + Math.max(0, (mark.end || 0) - (mark.cursor?.offset || 0));
        if (selection && Number.isInteger(selection.start)) {
          caret = selection.start;
          end = selection.end;
        } else if (fromToggle && (!mark.keepCaret || caret < start)) {
          caret = end = start;
        }
        editor.setSelectionRange(caret, end);
      }
      if (reader.hidden) {
        editor.scrollTop = start ? withSourceMirror(editor, y => y(start) - gap) : 0;
      } else {
        const block = readingBlockAt(start);
        if (block) reader.scrollTop += readingPoint(block, start) - reader.getBoundingClientRect().top - gap;
        else reader.scrollTop = 0;
      }
      if (mark.last) view().scrollTop = view().scrollHeight;
    } finally {
      restoring = false;
    }
  }

  function open(note) {
    clearTimeout(timer);
    current = note.id;
    library = state.sample ? '' : storageKey();
    remembered = library ? positions().find(row => row.id === current) || null : null;
    editor.setSelectionRange(0, 0);
    editor.scrollTop = 0;
    reader.scrollTop = 0;
    renderMode(Boolean(state.sample || remembered?.reading));
    if (remembered?.folded) setCoverFolded(true);
    restore(remembered);
    previousWidth = view().clientWidth;
  }

  function toggle(reading) {
    if (reading === !reader.hidden) return;
    const mark = capture();
    if (mark && !reading) {
      const block = readingBlockAt(editor.selectionStart);
      const rect = reader.getBoundingClientRect();
      const y = readingPoint(block, editor.selectionStart);
      mark.keepCaret = y >= rect.top - 2 && y < rect.bottom - 8;
    }
    renderMode(reading);
    restore(mark, { fromToggle: true });
    readingSelection = null;
    save();
  }

  function passage() {
    if (!current || state.openNote?.id !== current) return null;
    const value = editor.value;
    const at = reader.hidden ? editor.selectionStart : readingSelection?.start ?? onPage().offset;
    return passageAt(value, at);
  }

  function queue() {
    clearTimeout(timer);
    if (current && !restoring) timer = setTimeout(save, 220);
  }
  for (const node of [editor, reader]) node.addEventListener('scroll', queue, { passive: true });
  // An input may be followed by a panel resize in the same frame. Do not
  // scroll the new draft to the old document during the debounce interval.
  editor.addEventListener('input', () => { remembered = null; });
  for (const event of ['select', 'input', 'keyup', 'pointerup']) editor.addEventListener(event, queue);
  window.addEventListener('pagehide', save);
  const resize = new ResizeObserver(() => {
    const node = view();
    if (!current || !node.clientWidth) return;
    // A cover fold changes height only and already compensates its own scroll.
    if (previousWidth !== node.clientWidth && previousWidth && remembered && !restoring) {
      restore(remembered, { scrollOnly: true });
    }
    previousWidth = node.clientWidth;
  });
  resize.observe(editor);
  resize.observe(reader);
  return {
    open, save, capture, restore, toggle, passage,
    close() { clearTimeout(timer); current = remembered = null; previousWidth = 0; },
    get resume() { return remembered?.compare; },
  };
}
