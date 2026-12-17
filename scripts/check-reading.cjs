'use strict';

// Exercise the shipped shell and backend in a disposable profile.
const assert = require('node:assert/strict');
const { withDemo } = require('./showcase.cjs');

async function run({ page, resize, seed, title, restart }) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  const q = selector => page.locator(selector);
  let body = q('#note-body');
  let read = q('#reader');
  const settle = () => page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const section = n => read.locator('h3').filter({ hasText: '第 ' + n + ' 节' });
  async function visible(n) {
    await settle();
    assert.ok(await section(n).evaluate(heading => {
      const view = document.getElementById('reader').getBoundingClientRect();
      const rect = heading.getBoundingClientRect();
      return rect.top >= view.top - 3 && rect.bottom <= view.bottom + 3;
    }), 'The reader should still show section ' + n);
  }
  await resize(1366, 768, 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed();
  await page.getByTitle(title, { exact: true }).click();
  const source = Array.from({ length: 25 }, (_, i) =>
    '## 第 ' + (i + 1) + ' 节 · 变化率\n\n在曲线上固定一点，从左右两侧分别逼近。' +
    '先展开分子，约分以后再取极限。\n\n' + (i === 4 ? '唯一定位短语' : '检查两侧斜率。')
  ).join('\n\n');
  await body.fill(source);
  await body.press('Control+s');
  await q('#editor-save-state').filter({ hasText: '已保存' }).waitFor({ state: 'attached' });
  await q('#read').click();
  const target = section(17);
  await target.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await settle();
  await target.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await visible(17);
  await q('#write').click();
  const caret = await body.evaluate(el => el.selectionStart);
  assert.ok(caret >= source.indexOf('## 第 17 节') && caret < source.indexOf('## 第 18 节'),
    'Switching to edit must move to the visible section, not the old caret at the end');
  await q('#read').click();
  await visible(17);
  await q('#home').click();
  await q('#resume-note').click();
  await visible(17);
  await page.reload();
  await q('#resume-note').click();
  await visible(17);
  await resize(1024, 768, 1);
  await visible(17);
  await q('#reading-style').click();
  await q('#size-up').click();
  await q('#size-up').click();
  await visible(17);
  await q('#size-default').click();
  await page.keyboard.press('Escape');
  page = await restart();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  body = q('#note-body');
  read = q('#reader');
  await resize(1366, 768, 1);
  await q('#resume-note').click();
  await visible(17);
  await page.keyboard.press('Control+k');
  await q('#query').fill('唯一定位短语');
  await q('#matches mark').waitFor();
  await q('#query').press('Enter');
  await page.waitForFunction(() => {
    const editor = document.getElementById('note-body');
    return !editor.hidden && editor.value.slice(editor.selectionStart, editor.selectionEnd) === '唯一定位短语';
  });
  const math = '## 推导\n\n保留 $x^2$ 和 ' + String.fromCharCode(96) + '$y$' + String.fromCharCode(96) +
    '\n\n$$\n\\lim_{h\\to0}\\frac{(1+h)^2-1}{h}=2\n$$\n\n' +
    '未识别 $\\invalid{x}$ 与 $\\href{https://invalid.test}{禁止跳转}$\n\n' +
    '重复一次 $x^2$，这里才是目标。\n\n<svg onload=alert(1)>';
  await body.fill(math);
  await q('#read').click();
  await read.locator('.katex-display').waitFor();
  assert.equal(await read.locator('.math .katex').count(), 3);
  assert.equal(await read.locator('a,img,svg[onload]').count(), 0);
  assert.equal(await read.locator('code').first().textContent(), '$y$');
  assert.match(await read.textContent(), /\\invalid/);
  await read.locator('.math .katex').last().evaluate(node => window.getSelection().selectAllChildren(node));
  await page.waitForFunction(() => selectedTextAnchor()?.quote === '$x^2$');
  const selection = await page.evaluate(() => {
    const copy = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    document.getElementById('reader').dispatchEvent(copy);
    return [selectedTextAnchor().offset, readingSelection.text, copy.clipboardData.getData('text/plain')];
  });
  assert.deepEqual(selection, [math.lastIndexOf('$x^2$'), '$x^2$', '$x^2$']);
  await q('#toggle-discuss').click();
  await q('#context-text').selectOption('selection');
  assert.equal(await page.evaluate(() => contextText()), '$x^2$', 'Prepare only the selected TeX, no network request');
  await q('#toggle-discuss').click();
  await q('#toggle-annotations').click();
  await q('#annotation-kind').selectOption('text');
  await q('#annotation-body').fill('定位第二个平方项');
  await q('#annotation-submit').click();
  await q('.annotation-locate').filter({ hasText: '定位第二个平方项' }).click();
  assert.deepEqual(await body.evaluate(n => [n.selectionStart, n.selectionEnd]),
    [math.lastIndexOf('$x^2$'), math.lastIndexOf('$x^2$') + 5]);
  await q('#toggle-annotations').click();
  await q('#read').click();
  await q('#reading-style').click();
  await q('#tone-paper').click();
  await q('#size-up').click();
  await page.keyboard.press('Escape');
  await read.locator('p').filter({ hasText: '重复一次' }).dblclick();
  const inline = q('#passage-input');
  assert.equal(await inline.inputValue(), '重复一次 $x^2$，这里才是目标。');
  await inline.fill('修改过的 $x^3$');
  await inline.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true });
  assert.ok(await inline.isVisible());
  await inline.press('Control+Enter');
  assert.ok((await body.inputValue()).includes('修改过的 $x^3$'));
  await page.keyboard.press('Control+z');
  assert.equal(await body.inputValue(), math);
  await read.locator('p').filter({ hasText: '重复一次' }).dblclick();
  await inline.fill('确认保留这次修改');
  await q('#home').click();
  await q('#resume-note').click();
  await read.getByText('确认保留这次修改').waitFor();
  await page.reload();
  await q('#resume-note').click();
  await q('#reader p').first().waitFor();
  assert.equal(await q('#tone-paper').getAttribute('aria-pressed'), 'true');
  assert.equal(await read.evaluate(n => getComputedStyle(n).fontSize), '17px');
  await q('#reading-style').click();
  await q('#size-default').click();
  await q('#tone-dark').click();
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  console.log('Reading passed: restart, reflow, search, math, copy, AI context, text annotation, IME, editing, undo and appearance.');
}

withDemo(run).catch(error => { console.error(error); process.exitCode = 1; });
