import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const api = vm.createContext({});
vm.runInContext(readFileSync(new URL('./position.js', import.meta.url), 'utf8'), api);
const { bookmarkAt, bookmarkOffset, passageAt } = api;

test('reading positions follow a moved sentence and store no Markdown', () => {
  const text = '## 课堂\n\n🌤 观察与判断\n\n先约去 h\n\n再取极限';
  const offset = text.indexOf('判断');
  const mark = bookmarkAt(text, offset);
  assert.doesNotMatch(JSON.stringify(mark), /判断|🌤|课堂/);
  assert.equal(bookmarkOffset(text, mark), offset);
  const edited = '在上方插入几行\n\n' + text;
  assert.equal(bookmarkOffset(edited, mark), edited.indexOf('判断'));
  const shortened = text.replace('🌤 观察与判断\n\n', '');
  assert.equal(bookmarkOffset(shortened, mark), shortened.indexOf('先约'));
  assert.equal(bookmarkOffset('', mark), 0);
  assert.equal(bookmarkOffset(text, null), 0);
});

test('bookmarks distinguish identical paragraphs by their neighbours', () => {
  const source = '问题 A\n相同\n推导 A\n问题 B\n相同\n推导 B';
  const mark = bookmarkAt(source, source.lastIndexOf('相同'));
  const changed = '标题\n'.repeat(12) + source;
  assert.equal(bookmarkOffset(changed, mark), changed.lastIndexOf('相同'));
  assert.equal(bookmarkOffset('短', { offset: 999999 }), 1);
});

test('inserting a character earlier in the document preserves the exact column in a long line', () => {
  const source = '导言\n\n中段\n\n' + '极限'.repeat(100) + '目标原文\n\n结束';
  const mark = bookmarkAt(source, source.indexOf('目标'));
  const edited = '新' + source;
  assert.equal(bookmarkOffset(edited, mark), edited.indexOf('目标'));
});

test('passages preserve UTF-16 offsets without splitting Unicode or crossing paragraphs', () => {
  const text = '😀'.repeat(60) + '\n\n第一行\n' + '📚'.repeat(180) + '\n下一段';
  const passage = passageAt(text, text.lastIndexOf('📚'));
  assert.ok(passage.quote.includes('📚') && passage.quote.length <= 256);
  assert.equal(text.slice(passage.offset, passage.offset + passage.quote.length), passage.quote);
  for (const field of ['quote', 'prefix', 'suffix']) assert.ok(passage[field].isWellFormed());
  assert.equal(passageAt(text, text.indexOf('第一行') + 2).quote, '第一行');
  assert.equal(passageAt(' \n\n ', 1), null);
});
