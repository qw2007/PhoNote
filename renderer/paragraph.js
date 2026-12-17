'use strict';

function bindReadingStyle() {
  let paper = preferredLayout('warm-paper');
  let size = 16;
  try {
    const stored = Number(localStorage.getItem('phonote.layout.font-size'));
    if (Number.isInteger(stored) && stored >= 14 && stored <= 22) size = stored;
  } catch { /* Default typography. */ }
  function apply() {
    document.body.classList.toggle('paper-tone', paper);
    document.documentElement.style.setProperty('--reading-size', size + 'px');
    el('tone-dark').setAttribute('aria-pressed', String(!paper));
    el('tone-paper').setAttribute('aria-pressed', String(paper));
    el('size-default').textContent = size + ' px';
    el('size-down').disabled = size <= 14;
    el('size-up').disabled = size >= 22;
  }
  function change(tone, value) {
    const mark = state.position.capture();
    paper = tone;
    size = Math.max(14, Math.min(22, value));
    apply();
    state.position.restore(mark);
    state.position.save();
    rememberLayout('warm-paper', paper);
    try { localStorage.setItem('phonote.layout.font-size', String(size)); } catch { /* Session only. */ }
  }
  el('tone-dark').onclick = () => change(false, size);
  el('tone-paper').onclick = () => change(true, size);
  el('size-down').onclick = () => change(paper, size - 1);
  el('size-up').onclick = () => change(paper, size + 1);
  el('size-default').onclick = () => change(paper, 16);
  apply();
}

// The Markdown textarea remains authoritative, including during autosave and
// window close. The inline textarea edits just the exact source of one block.
function bindParagraph() {
  const editor = el('note-body');
  const reader = el('reader');
  let edit = null;
  let undo = null;
  const current = () => state.sample?.note || state.openNote;
  function writable() {
    return (state.sample || (state.openNote && !isReadonly() && !editor.readOnly)) && !reader.hidden;
  }
  function replace(value) {
    if (!edit || edit.note !== current()) return;
    editor.setRangeText(value, edit.start, edit.end, 'end');
    edit.end = edit.start + value.length;
    el('word-count').textContent = countCharacters(editor.value) + ' 字';
    scheduleNoteSave();
  }
  function finish(cancel = false, focus = false) {
    if (!edit) return;
    const { start, input, original, note, mark } = edit;
    if (note !== current()) { edit = null; return; }
    if (cancel) replace(original);
    else if (original !== input.value) {
      undo = { note, start, original, after: input.value, hash: fingerprint(editor.value) };
    }
    edit = null;
    refreshBody();
    state.position.restore(mark);
    state.position.save();
    if (focus) reader.focus({ preventScroll: true });
  }
  function begin(node) {
    if (edit || !writable() || !sourceBlocks.has(node) || state.compare?.linking) return;
    const { start, end } = sourceBlocks.get(node);
    const original = editor.value.slice(start, end);
    const input = document.createElement('textarea');
    input.id = 'passage-input';
    input.setAttribute('aria-label', '编辑本段 Markdown');
    input.spellcheck = false;
    input.value = original;
    const tools = document.createElement('span');
    tools.className = 'passage-tools';
    for (const [label, cancel] of [['取消', true], ['完成', false]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = cancel ? '取消修改（Esc）' : '完成编辑（Ctrl+Enter）';
      button.onclick = () => finish(cancel, true);
      tools.append(button);
    }
    edit = { note: current(), start, end, original, input, node, mark: state.position.capture() };
    readingSelection = null;
    window.getSelection().removeAllRanges();
    syncSelection();
    node.classList.add('editing-passage');
    node.replaceChildren(input, tools);
    function size() {
      input.style.height = '0';
      input.style.height = Math.min(Math.max(72, reader.clientHeight - 60), input.scrollHeight + 4) + 'px';
    }
    size();
    input.addEventListener('input', () => { replace(input.value); size(); });
    node.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
        event.preventDefault();
        finish(event.key === 'Escape', true);
      }
    });
    input.focus({ preventScroll: true });
    input.setSelectionRange(original.length, original.length);
    node.scrollIntoView({ block: 'nearest' });
  }
  reader.addEventListener('dblclick', event => {
    if (!event.target.closest('button,input,textarea')) begin(event.target.closest('h2,h3,h4,p,li,blockquote,pre'));
  });
  reader.addEventListener('keydown', event => {
    if (state.compare?.active || event.target !== reader || event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
        event.key.toLowerCase() !== 'e' || !writable()) return;
    event.preventDefault();
    begin(readingBlockAt(readingSelection?.start ?? state.position.capture()?.top.offset ?? 0));
  });
  for (const event of ['pointerdown', 'focusin']) document.addEventListener(event, e => {
    if (edit && !edit.node.contains(e.target)) finish();
  }, true);
  editor.addEventListener('input', () => { undo = null; });
  reader.addEventListener('keydown', event => {
    if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
        event.key.toLowerCase() !== 'z' || edit || !writable() || undo?.note !== current() ||
        undo.hash !== fingerprint(editor.value)) return;
    event.preventDefault();
    const mark = state.position.capture();
    editor.setRangeText(undo.original, undo.start, undo.start + undo.after.length, 'end');
    undo = null;
    scheduleNoteSave();
    refreshBody();
    state.position.restore(mark);
    state.position.save();
  });
  return { begin, finish, reset() { edit = undo = null; }, get editing() { return Boolean(edit); } };
}
