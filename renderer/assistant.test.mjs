import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const assistant = readFileSync(new URL('./assistant.js', import.meta.url), 'utf8');

// The renderer exposes a narrow REST bridge. Run the actual composer and reply
// actions against that boundary so a late response can be staged deterministically.
function workspace(rest) {
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, { value: '', querySelectorAll: () => [], close() {} });
    return elements.get(id);
  }
  const writes = [];
  const state = { config: { aiMode: 'deepseek-web' }, openNote: { id: 'first', body_md: 'save me' } };
  const context = vm.createContext({
    el, state, api: rest, noteLoadSerial: 1, requireWrite() {}, say() {}, async flushNoteEdits() {},
    navigator: { clipboard: { writeText: (text) => writes.push(text) } },
    refreshBody() { el('reader').textContent = el('note-body').value; },
  });
  vm.runInContext(assistant, context);
  vm.runInContext('renderAssistant = () => {}; drawPreview = () => {};', context);
  el('note-body').value = 'save me';
  el('context-text').value = 'none';
  el('discuss-input').value = 'Explain this';
  return { el, writes, state, run: (script) => vm.runInContext(script, context) };
}

test('explicit web context contains only selected text and capture IDs', async () => {
  let request;
  const ui = workspace(async (method, path, body) => {
    request = JSON.parse(JSON.stringify({ method, path, body }));
    return { copy_text: 'prepared' };
  });
  ui.el('context-text').value = 'selection';
  ui.el('note-body').selectionStart = 5;
  ui.el('note-body').selectionEnd = 7;
  ui.el('note-images').querySelectorAll = () => [{ value: 'image-2' }];
  await ui.run('askAssistant()');
  assert.deepEqual(request, {
    method: 'POST', path: '/notes/first/web-context',
    body: { instruction: 'Explain this', context: { text: 'me', capture_ids: ['image-2'] } },
  });
  assert.deepEqual(ui.writes, ['prepared']);
  ui.el('context-text').value = 'none';
  await ui.run('askAssistant()');
  assert.equal(request.body.context.text, '');
});

test('opening another note suppresses a pending clipboard response', async () => {
  let resolve;
  const ui = workspace(() => new Promise(done => { resolve = done; }));
  const pending = ui.run('askAssistant()');
  ui.el('reply-dialog').open = false;
  ui.el('discuss').replaceChildren = () => {};
  ui.run("globalThis.hint = () => ''; resetAssistant(); ++noteLoadSerial; state.openNote = {id:'second'};");
  resolve({ copy_text: 'first note' });
  await pending;
  assert.deepEqual(ui.writes, []);
});

test('pasted reply requests a preview only and dirty editor blocks append', async () => {
  const calls = [];
  const ui = workspace(async (method, path) => {
    calls.push([method, path]);
    return { summary: 'answer', edits: [] };
  });
  ui.run("replyPreview = { id: 'first', serial: 1, expected:'save me' }");
  ui.el('reply-input').value = 'answer';
  await ui.run("replyAction('preview')");
  ui.el('note-body').value = 'editing';
  await ui.run("replyAction('append')");
  assert.deepEqual(calls, [['POST', '/notes/first/replies/preview']]);
  assert.match(ui.el('reply-status').textContent, /正文已变更/);
});

test('multi-edit confirmation pins the note and chains each expected body', async () => {
  const sent = [];
  const ui = workspace(async (_method, path, body) => {
    sent.push([path, body.expected_body_md]);
    return { applied: [0], skipped: [], body_md: body.expected_body_md + body.replace };
  });
  ui.run("globalThis.loadDiscuss = async () => {}; replyPreview = { id:'first', serial:1, expected:'save me', result:{summary:'answer', edits:[{find:'',replace:'A'},{find:'',replace:'B'}]}}");
  await ui.run("replyAction('apply')");
  assert.deepEqual(sent, [['/notes/first/apply', 'save me'], ['/notes/first/apply', 'save meA']]);
  assert.equal(ui.el('note-body').value, 'save meAB');
  assert.equal(ui.el('reader').textContent, 'save meAB');
});
