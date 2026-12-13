'use strict';

// Preserve the offset of every visible text run, even for repeated phrases.
// A weak key releases the mapping when a reading view is replaced.
const sourceOffsets = new WeakMap();
let readingSelection = null;

// A deliberately small, text-only reading view. Never interpret note or model
// output as HTML, download embedded images, or navigate to links.
function readingView(source) {
  const fragment = document.createDocumentFragment();
  function block(tag, parent = fragment) {
    const element = document.createElement(tag);
    parent.append(element);
    return element;
  }
  function text(parent, value, offset) {
    if (!value) return;
    const node = document.createTextNode(value);
    sourceOffsets.set(node, offset);
    parent.append(node);
  }
  function inline(parent, line, start) {
    const spans = line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
    for (let i = 0; i < spans.length; i++) {
      if (i % 2 === 0) text(parent, spans[i], start);
      else if (spans[i][0] === '`') text(block('code', parent), spans[i].slice(1, -1), start + 1);
      else text(block('strong', parent), spans[i].slice(2, -2), start + 2);
      start += spans[i].length;
    }
  }
  let fence = false;
  let lines = [];
  let first = 0;
  let cursor = 0;
  let list;
  function flush() {
    if (!lines.length) return;
    if (fence) text(block('pre'), lines.join('\n'), first);
    else inline(block('p'), lines.join('\n'), first);
    lines = [];
  }
  for (const line of source.split('\n')) {
    const start = cursor;
    const end = start + line.length;
    cursor = end + 1;
    if (!lines.length) first = start;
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
    const heading = line.match(/^(#{1,6})\s+(.+)/);
    const item = line.match(/^\s*(?:(\d+)\.|[-*+])\s+(.+)/);
    if (item) {
      flush();
      const tag = item[1] ? 'ol' : 'ul';
      if (list?.localName !== tag) {
        list = block(tag);
        if (item[1]) list.start = Number(item[1]);
      }
      inline(block('li', list), item[2], end - item[2].length);
      continue;
    }
    list = null;
    if (heading || !line.trim() || line.startsWith('>')) {
      flush();
      if (heading) inline(block('h' + Math.min(4, heading[1].length + 1)), heading[2], end - heading[2].length);
      else if (line.startsWith('>')) {
        const quote = line.slice(1).trimStart();
        inline(block('blockquote'), quote, end - quote.length);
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
  }
}

function syncSelection() {
  updateContextCount();
  if (el('annotation-kind').value === 'text') updateAnnotationComposer();
}

function sourcePosition(node, offset, last) {
  if (node.nodeType === Node.TEXT_NODE) return sourceOffsets.get(node) + offset;
  // Select-all and triple-click can report a boundary between entire blocks.
  if (offset === node.childNodes.length) last = true;
  if (offset === 0) last = false;
  let boundary = node.childNodes[last ? offset - 1 : offset];
  while (boundary?.firstChild) boundary = last ? boundary.lastChild : boundary.firstChild;
  const start = sourceOffsets.get(boundary);
  return start === undefined ? null : start + (last ? boundary.length : 0);
}

function bindReadingSelection() {
  const reader = el('reader');
  reader.addEventListener('pointerdown', () => {
    readingSelection = null;
    syncSelection();
  });
  document.addEventListener('selectionchange', () => {
    if (reader.hidden) return;
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!reader.contains(range.commonAncestorContainer)) return;
    const start = sourcePosition(range.startContainer, range.startOffset, false);
    const end = sourcePosition(range.endContainer, range.endOffset, true);
    // The assistant receives the visible words only. A local annotation uses
    // the Markdown offsets, which may include formatting between words.
    readingSelection = { start, end, text: selection.toString() };
    syncSelection();
  });
}

function setReading(reading) {
  el('note-body').hidden = reading;
  el('reader').hidden = !reading;
  el('read').setAttribute('aria-pressed', String(reading));
  el('write').setAttribute('aria-pressed', String(!reading));
  if (reading) {
    refreshBody();
    el('reader').scrollTop = 0;
  } else {
    readingSelection = null;
    el('reader').replaceChildren();
    syncSelection();
  }
}
