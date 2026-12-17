'use strict';

// Preserve the offset of every visible text run, even for repeated phrases.
// A weak key releases the mapping when a reading view is replaced.
const sourceOffsets = new WeakMap();
const sourceBlocks = new WeakMap();
const mathOffsets = new WeakMap();
let readingSelection = null;

// The generated math is one atomic range in the source, including delimiters.
// Never interpret raw HTML, download images, or permit links in a formula.
function formula(raw, start) {
  if (!globalThis.katex || raw.length > 8192 ||
      /\\(?:href|url|includegraphics|html\w+)\b/.test(raw)) return null;
  const displayMode = raw.startsWith('$$') || raw.startsWith('\\[');
  const n = displayMode || raw.startsWith('\\(') ? 2 : 1;
  const value = raw.slice(n, -n).trim();
  if (!value) return null;
  const span = document.createElement('span');
  try {
    katex.render(value, span, {
      displayMode, throwOnError: true, strict: 'ignore', trust: false, maxExpand: 500, maxSize: 10,
    });
  } catch { return null; }
  span.className = displayMode ? 'math display-math' : 'math';
  mathOffsets.set(span, { start, end: start + raw.length });
  return span;
}

function readingView(source) {
  const fragment = document.createDocumentFragment();
  function block(tag, parent = fragment, start, end) {
    const element = document.createElement(tag);
    if (start !== undefined) sourceBlocks.set(element, { start, end });
    parent.append(element);
    return element;
  }
  function text(parent, value, offset) {
    if (!value) return;
    const node = document.createTextNode(value);
    sourceOffsets.set(node, offset);
    parent.append(node);
  }
  function inline(parent, line, start, bold = true) {
    const tokens = /\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|(?<!\\)\$\$[\s\S]+?(?<!\\)\$\$|(?<![\\$])\$(?![\s$])(?:\\.|[^\\$\n])+(?<!\s)\$(?!\$)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g;
    let at = 0;
    for (const match of line.matchAll(tokens)) {
      const raw = match[0];
      const offset = start + match.index;
      text(parent, line.slice(at, match.index), start + at);
      if (raw[0] === '\x60') text(block('code', parent), raw.slice(1, -1), offset + 1);
      else if (bold && raw.startsWith('**')) inline(block('strong', parent), raw.slice(2, -2), offset + 2, false);
      else {
        const span = formula(raw, offset);
        if (span) parent.append(span);
        else text(parent, raw, offset);
      }
      at = match.index + raw.length;
    }
    text(parent, line.slice(at), start + at);
  }
  let fence = false;
  let displayEnd = '';
  let lines = [];
  let first = 0;
  let cursor = 0;
  let list;
  function flush() {
    if (!lines.length) return;
    const content = lines.join('\n');
    const element = block(fence ? 'pre' : 'p', fragment, first, first + content.length);
    if (fence) text(element, content, first);
    else inline(element, content, first);
    lines = [];
  }
  for (const line of source.split('\n')) {
    const start = cursor;
    const end = start + line.length;
    cursor = end + 1;
    if (!lines.length) first = start;
    if (displayEnd) {
      lines.push(line);
      if (line.trim().endsWith(displayEnd)) {
        displayEnd = '';
        flush();
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flush();
      fence = !fence;
      list = null;
      continue;
    }
    if (fence) {
      lines.push(line);
      continue;
    }
    if (/^\s*(?:\$\$.+\$\$|\\\[.+\\\])\s*$/.test(line)) {
      flush();
      inline(block('p', fragment, start, end), line, start);
      list = null;
      continue;
    }
    if (line.trim() === '$$' || line.trim() === '\\[') {
      const close = line.trim() === '$$' ? '$$' : '\\]';
      if (source.includes(close, end)) {
        flush();
        first = start;
        displayEnd = close;
        lines.push(line);
        list = null;
        continue;
      }
    }
    const heading = line.match(/^(#{1,6})\s+(.+)/);
    const item = line.match(/^\s*(?:(\d+)\.|[-*+])\s+(.+)/);
    if (item) {
      flush();
      const tag = item[1] ? 'ol' : 'ul';
      if (list?.localName !== tag) {
        list = block(tag);
        if (item[1]) list.start = Number(item[1]);
      }
      inline(block('li', list, start, end), item[2], end - item[2].length);
      continue;
    }
    list = null;
    if (heading || !line.trim() || line.startsWith('>')) {
      flush();
      if (heading) inline(block('h' + Math.min(4, heading[1].length + 1), fragment, start, end), heading[2], end - heading[2].length);
      else if (line.startsWith('>')) {
        const quote = line.slice(1).trimStart();
        inline(block('blockquote', fragment, start, end), quote, end - quote.length);
      }
    } else lines.push(line);
  }
  flush();
  if (!fragment.childNodes.length) fragment.append(hint('还没有正文。切换到编辑，写下第一条笔记。'));
  return fragment;
}

function countCharacters(text) {
  // Count Unicode code points without layout whitespace in both the
  // document header and the assistant's context preview.
  return Array.from(text.replace(/\s/g, '')).length;
}

function refreshBody() {
  const value = el('note-body').value;
  el('word-count').textContent = countCharacters(value) + ' 字';
  if (!el('reader').hidden) {
    readingSelection = null;
    el('reader').replaceChildren(readingView(value));
    syncSelection();
    state.compare?.decorate();
  }
}

function syncSelection() {
  updateContextCount();
  if (el('annotation-kind').value === 'text') updateAnnotationComposer();
}

function sourcePosition(node, offset, last) {
  const math = mathOffsets.get((node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest?.('.math'));
  if (math) return last ? math.end : math.start;
  if (node.nodeType === Node.TEXT_NODE) return sourceOffsets.has(node) ? sourceOffsets.get(node) + offset : null;
  // Select-all and triple-click can report a boundary between entire blocks.
  if (offset === node.childNodes.length) last = true;
  if (offset === 0) last = false;
  let boundary = node.childNodes[last ? offset - 1 : offset];
  while (boundary) {
    if (boundary.classList?.contains('passage-link')) {
      boundary = boundary.previousSibling;
      last = true;
      continue;
    }
    const range = mathOffsets.get(boundary);
    if (range) return last ? range.end : range.start;
    if (!boundary.firstChild) break;
    boundary = last ? boundary.lastChild : boundary.firstChild;
  }
  const start = sourceOffsets.get(boundary);
  return start === undefined ? null : start + (last ? boundary.length : 0);
}

function bindReadingSelection() {
  const reader = el('reader');
  reader.addEventListener('pointerdown', () => {
    readingSelection = null;
    syncSelection();
  });
  function selectedRange() {
    if (reader.hidden) return null;
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!reader.contains(range.commonAncestorContainer)) return null;
    const start = sourcePosition(range.startContainer, range.startOffset, false);
    const end = sourcePosition(range.endContainer, range.endOffset, true);
    if (start == null || end == null || start >= end) return null;
    const math = Array.from(reader.querySelectorAll('.math')).some(node => range.intersectsNode(node));
    return { start, end, math, text: math ? el('note-body').value.slice(start, end) : selection.toString() };
  }
  document.addEventListener('selectionchange', () => {
    const range = selectedRange();
    if (!range) return;
    readingSelection = range;
    syncSelection();
  });
  document.addEventListener('copy', event => {
    if (event.target.matches?.('input,textarea') || !event.clipboardData) return;
    const range = selectedRange();
    if (!range?.math) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', range.text);
  });
}

function setReading(reading) {
  state.paragraph?.finish();
  state.position.toggle(reading);
}

function renderMode(reading) {
  el('note-body').hidden = reading;
  el('reader').hidden = !reading;
  el('read').setAttribute('aria-pressed', String(reading));
  el('write').setAttribute('aria-pressed', String(!reading));
  if (reading) {
    refreshBody();
  } else {
    el('reader').replaceChildren();
    syncSelection();
  }
}
