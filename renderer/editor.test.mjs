import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync(new URL('./app.js', import.meta.url), 'utf8').replace('boot().catch(fail);', '');

function workspace(rest) {
  const handlers = {};
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, {
      classList: { add() {}, remove() {}, toggle() {} },
      replaceChildren() {}, focus() {},
      addEventListener(name, listener) { handlers[id + ':' + name] = listener; },
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    setTimeout, clearTimeout,
    window: {
      phonote: { rest, onSaveBeforeClose(handler) { handlers.close = handler; }, finishClose() { handlers.closed = true; } },
      confirm() { return false; },
      addEventListener(name, listener) { handlers[name] = listener; },
    },
    document: { getElementById: element, querySelector() { return null; } },
    renderAssistant() {}, resetAssistant() {},
    showDocument(note) { handlers.shown = note.id; },
  });
  const run = (source) => vm.runInContext(source, context);
  run(app);
  run(`state.config = {}; state.openNote = {id:'A', name:'第一讲', body_md:'原文'};
    renderAnnotations = () => {}; loadDiscuss = async () => {}; bindEditor();`);
  const editor = element('note-body');
  editor.value = '原文';
  const type = (value) => { editor.value = value; handlers['note-body:input'](); };
  return { run, editor, type, handlers, label: () => element('editor-save-state').textContent };
}

const noteB = { id: 'B', name: '第二讲', body_md: '另一篇' };

test('switching immediately flushes the draft before loading the next note', async () => {
  const calls = [];
  const ui = workspace(async ({ method, path, body }) => {
    calls.push([method, path, body?.body_md]);
    return method === 'PATCH' ? { updated_at: 'now' } : noteB;
  });
  ui.type('刚输入');
  assert.equal(ui.label(), '待保存');
  await ui.run("openNote('B')");
  assert.equal(ui.handlers.shown, 'B');
  assert.deepEqual(calls, [['PATCH', '/notes/A', '刚输入'], ['GET', '/notes/B', undefined]]);
  assert.equal(ui.editor.value, '另一篇');
  assert.equal(ui.label(), '已保存');
});

test('edits made during autosave are written in order, including undoing the first edit', async () => {
  let acknowledge;
  const bodies = [];
  const ui = workspace(({ body }) => {
    bodies.push(body.body_md);
    return bodies.length === 1 ? new Promise((resolve) => { acknowledge = resolve; }) : { updated_at: 'later' };
  });
  ui.type('第一版');
  const saving = ui.run('flushNoteEdits()');
  ui.type('原文');
  const again = ui.run('flushNoteEdits()');
  acknowledge({ updated_at: 'first' });
  await Promise.all([saving, again]);
  assert.deepEqual(bodies, ['第一版', '原文']);
  assert.equal(ui.label(), '已保存');
});

test('failed navigation keeps the document editable and Ctrl+S retries the same draft', async () => {
  let failed = false;
  const ui = workspace(async ({ method, path, body }) => {
    assert.equal(method, 'PATCH');
    assert.equal(path, '/notes/A');
    assert.equal(body.body_md, '保留');
    if (!failed) { failed = true; throw Error('offline'); }
    return { updated_at: 'retried' };
  });
  ui.type('保留');
  await assert.rejects(ui.run("openNote('B')"), /offline/);
  assert.equal(ui.editor.value, '保留');
  assert.equal(ui.editor.readOnly, false);
  assert.match(ui.label(), /保存失败/);
  let prevented = false;
  ui.handlers.keydown({ key: 'S', ctrlKey: true, preventDefault() { prevented = true; } });
  await ui.run('flushNoteEdits()');
  assert.equal(prevented, true);
  assert.equal(ui.label(), '已保存');
});

test('dirty close waits for the pending draft before re-requesting window close', async () => {
  let acknowledge;
  const ui = workspace(() => new Promise((resolve) => { acknowledge = resolve; }));
  ui.type('关闭前补充');
  let prevented = false;
  ui.handlers.beforeunload({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  const closing = ui.handlers.close();
  assert.ok(!ui.handlers.closed);
  acknowledge({ updated_at: 'final' });
  await closing;
  assert.equal(ui.handlers.closed, true);
  assert.equal(ui.label(), '已保存');
  ui.handlers.beforeunload({ preventDefault() { assert.fail('saved close was blocked'); } });
});

test('keeping a classroom draft cancels closing and leaves the note editable', async () => {
  const writes = [];
  const ui = workspace(async ({ body }) => {
    writes.push(body.body_md);
    return { updated_at: 'now' };
  });
  ui.run(`state.classroom = {
    confirmDraftExit: action => { window.attempt = action; return false; },
    pauseOnClose: async () => { window.paused = true; },
  };`);
  ui.type('正文草稿');
  await ui.handlers.close();
  assert.equal(ui.run('window.attempt'), '关闭窗口');
  assert.equal(ui.run('window.paused'), undefined);
  assert.equal(ui.editor.value, '正文草稿');
  assert.equal(ui.editor.readOnly, false);
  assert.ok(!ui.handlers.closed);
  ui.type('继续编辑后关闭');
  ui.run('state.classroom.confirmDraftExit = () => true');
  await ui.handlers.close();
  assert.equal(writes.at(-1), '继续编辑后关闭');
  assert.equal(ui.run('window.paused'), true);
  assert.equal(ui.handlers.closed, true);
});

test('close reports a failed lecture pause independently of a saved note', async () => {
  const ui = workspace(async () => ({ updated_at: 'now' }));
  ui.run(`window.confirm = text => { window.warning = text; return false; };
    state.classroom = { confirmDraftExit: () => true, pauseOnClose: async () => { throw Error('offline'); } };`);
  ui.type('这段正文已保存');
  await ui.handlers.close();
  assert.match(ui.run('window.warning'), /暂停课堂/);
  assert.doesNotMatch(ui.run('window.warning'), /放弃未保存的正文/);
  assert.equal(ui.label(), '已保存');
  assert.equal(ui.editor.readOnly, false);
  assert.ok(!ui.handlers.closed);
});

test('cancelling discard after a close-time failure preserves an editable draft', async () => {
  const ui = workspace(async () => { throw Error('offline'); });
  ui.type('保留待重试');
  await ui.handlers.close();
  assert.ok(!ui.handlers.closed);
  assert.equal(ui.editor.readOnly, false);
  assert.equal(ui.editor.value, '保留待重试');
  assert.match(ui.label(), /保存失败/);
});

test('adding an annotation leaves the active body, selection and save timer alone', async () => {
  const calls = [];
  const ui = workspace(async ({ method, path }) => {
    calls.push([method, path]);
    return { annotation_id: 'ann', updated_at: 'now' };
  });
  ui.type('还在记录');
  ui.editor.selectionStart = 2;
  ui.run("el('annotation-body').value = '课后复习'; el('annotation-kind').value = 'note'");
  await ui.run("addAnnotation({ preventDefault() {} })");
  assert.deepEqual(calls, [['POST', '/notes/A/annotations']]);
  assert.equal(ui.editor.value, '还在记录');
  assert.equal(ui.editor.selectionStart, 2);
  assert.equal(ui.label(), '待保存');
  await ui.run('flushNoteEdits()');
  assert.equal(ui.label(), '已保存');
});

test('image annotations use the canonical rectangle format and reject placeholders', async () => {
  let submitted;
  const ui = workspace(async ({ body }) => { submitted = body; return { annotation_id: 'mark', ...body }; });
  ui.run(`state.openNote.images = [{capture_id:'board'}];
    beginImageAnnotation('board', {x:0.1,y:0.2,width:0.4,height:0.5});
    el('annotation-body').value = '分母为什么不能为零？'`);
  await ui.run('addAnnotation({preventDefault(){}})');
  assert.deepEqual(JSON.parse(JSON.stringify(submitted.anchor)),
    { type: 'rect', capture_id: 'board', rect: [0.1, 0.2, 0.4, 0.5] });
  assert.equal(ui.run("annotationRect({type:'image', note:'旧批注'})"), null);
  assert.equal(ui.run("annotationRect({type:'rect', rect:[0.9, 0, 0.3, 1]})"), null);
});

test('a rectangle draft belongs to its note even if the next note has the same capture', async () => {
  const ui = workspace(async () => { assert.fail('posted an anchor to a different note'); });
  ui.run(`state.openNote.images = [{capture_id:'shared'}];
    beginImageAnnotation('shared', {x:0.1,y:0.2,width:0.4,height:0.5});
    state.openNote = {id:'B', images:[{capture_id:'shared'}]};
    el('annotation-body').value = '旧图批注'`);
  await ui.run('addAnnotation({preventDefault(){}})');
  assert.match(ui.run("el('status').textContent"), /先框选/);
});

test('text annotations track a moved quote and decline ambiguous matches', () => {
  const ui = workspace(async () => {});
  ui.editor.value = '第一步 h≠0，第二步 h≠0。';
  ui.editor.selectionStart = ui.editor.value.lastIndexOf('h≠0');
  ui.editor.selectionEnd = ui.editor.selectionStart + 3;
  ui.run('globalThis.anchor = selectedTextAnchor()');
  assert.equal(ui.run("anchor.quote"), 'h≠0');
  assert.equal(ui.run("locateTextAnchor(anchor, '引理。' + el('note-body').value)"), ui.editor.selectionStart + 3);
  assert.ok(ui.run("locateTextAnchor(anchor, 'h≠0 与 h≠0')") < 0);
});

test('typing alone saves the latest text after a pause', { timeout: 5000 }, async () => {
  let saved;
  const completed = new Promise((resolve) => { saved = resolve; });
  const bodies = [];
  const ui = workspace(async ({ body }) => {
    bodies.push(body.body_md);
    saved();
    return { updated_at: 'auto' };
  });
  ui.type('课');
  ui.type('课堂小结');
  await completed;
  await ui.run('flushNoteEdits()');
  assert.deepEqual(bodies, ['课堂小结']);
  assert.equal(ui.label(), '已保存');
});
