'use strict';

// Exercise the packaged desktop with disposable lectures and synthetic slides.
const assert = require('node:assert/strict');
const { runLectureDemo } = require('./showcase.cjs');
const { slides } = require('./check-captures.cjs');

async function checkDraft({ app, page, resize }) {
  const q = s => page.locator(s);
  const get = path => page.evaluate(path => window.phonote.rest({ method: 'GET', path }), path);
  const capture = async (capture_id, count) => {
    await app.evaluate(({ BrowserWindow }, capture_id) => {
      BrowserWindow.getAllWindows()[0].webContents.send('phonote:captured', { capture: { capture_id } });
    }, capture_id);
    await q('#timeline-events [data-kind=capture]').nth(count - 1).waitFor({ state: 'attached' });
  };
  await resize(1366, 768, 1);
  await q('#start-lecture').click();
  await q('#lesson-name').fill('板书切换');
  await q('#new-lecture').click();
  await q('#lecture-pause').waitFor();
  const url = '/lectures/' + (await get('/lectures/active')).id;
  const [first, second] = await slides(page, 41, 42);
  await capture(first, 1);
  await q('#lecture-question').click();
  await q('#event-label').fill('第一张图的斜率？');
  const afterOpening = (await get(url)).elapsed_ms;
  await capture(second, 2);
  assert.match(await q('#timeline-events .current .event-kind').innerText(), /板书 01/,
    'A new slide should not scroll the chosen one away while typing');
  await q('#event-save').click();
  await q('#timeline-events [data-kind=question]').waitFor();
  await q('#lesson-feedback').filter({ hasText: '已记下' }).waitFor();
  const recorded = (await get(url)).events;
  const question = recorded.find(entry => entry.kind === 'question');
  assert.equal(question.capture_id, first, 'Saving a draft after another capture must keep its original board');
  assert.ok(question.offset_ms <= afterOpening, 'Question time must precede typing, not follow Save');
  assert.deepEqual(recorded.map(e => e.kind), ['capture', 'question', 'capture']);
  assert.match(await q('#timeline-events [data-kind=question] .event-kind').innerText(), /板书 01/);
  await q('#timeline-events [data-kind=question] .event-open').click();
  await q('#board-frame').waitFor();
  assert.match(await q('#board-count').innerText(), /1\s*\/\s*2/);
  await q('#board-actions').waitFor();
  await q('#board-next').click();
  await q('#board-frame').waitFor();
  assert.equal(await q('#board-actions').isVisible(), false, 'Paging must detach the previous question');
  await page.keyboard.press('Escape');
  await q('#lecture-question').click();
  await q('#event-label').fill('打字中途查看其他工具');
  assert.equal(await q('#event-label').evaluate(el => Boolean(el.closest('#timeline-panel'))), true,
    'Write beside the note without a modal backdrop');
  await q('#toggle-discuss').click();
  await q('#toggle-timeline').click();
  await q('#event-label').waitFor();
  assert.equal(await q('#event-label').inputValue(), '打字中途查看其他工具');
  await q('#event-label').press('Escape');
  assert.equal((await get(url)).events.length, 3, 'Cancel must not create a placeholder');
  await q('#lecture-question').click();
  await q('#event-board').selectOption({ index: 1 });
  await q('#event-label').press('Control+Enter');
  await q('#timeline-events [data-kind=question]').nth(1).waitFor();
  const again = (await get(url)).events.at(-1);
  assert.equal(again.capture_id, first, 'Can choose a different board from this class');
  assert.ok(again.label.trim().length > 0, 'Can leave a time-stamped question to fill in later');
  await q('#timeline-events [data-kind=question] .event-open').first().click();
  await q('#board-frame').waitFor();
  await q('#board-resolve').click();
  await q('#board-resolve[aria-pressed=true]').waitFor();
  assert.equal(await q('#board-resolve').evaluate(node => node === document.activeElement), true,
    'Keyboard focus stays on the resolved question');
  await q('#board-next-question').click();
  await q('#board-title').filter({ hasText: again.label }).waitFor();
  assert.equal(await q('#board-next-question').isDisabled(), true);
  await q('#board-resolve:focus').waitFor();
  await page.keyboard.press('Escape');
  await q('.event-row.current[data-kind=question] .event-open:focus').waitFor();
  await q('#lecture-question').click();
  await q('#event-board').selectOption('');
  await q('#event-label').fill('只记时间');
  await q('#event-label').dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
  await q('#event-label').press('Shift+Enter');
  assert.equal(await q('#event-label').inputValue(), '只记时间\n');
  await q('#event-label').press('Enter');
  await q('.event-row.current[data-kind=question]').filter({ hasText: '只记时间' }).waitFor();
  assert.equal((await get(url)).events.at(-1).capture_id, null);
  await q('#timeline-events [data-kind=question] .event-open').nth(1).click();
  await q('#board-next-question').click();
  await q('#board-viewer').waitFor({ state: 'hidden' });
  await q('.event-row.current .event-open:focus').filter({ hasText: '只记时间' }).waitFor();
  assert.equal(await q('#event-dialog').isVisible(), false, 'Review never starts editing on its own');
}

async function checkReview({ page, resize, seed, seedLecture }) {
  const q = s => page.locator(s);
  const reading = () => q('#reader').evaluate(el => ({
    top: el.getBoundingClientRect().top, height: el.clientHeight, scroll: el.scrollTop,
  }));
  await resize(1366, 768, 1);
  await seed();
  await seedLecture();
  await q('#lecture-recap').click();
  await q('#reader blockquote').waitFor();
  const clearSun = () => page.evaluate(() => {
    const bounds = selector => document.querySelector(selector).getBoundingClientRect();
    const sun = bounds('.cover .sun');
    const button = bounds('#toggle-cover');
    return button.right < sun.left || button.left > sun.right || button.top > sun.bottom || button.bottom < sun.top;
  });
  assert.ok(await clearSun(), 'The header control should not cover the sunset');
  await q('#next-question').click();
  await q('.event-row[data-kind=question] .event-open:focus').waitFor();
  await q('#reader').evaluate(el => { el.scrollTop = 30; });
  const before = await reading();
  await q('#toggle-discuss').click();
  await q('#discuss-input').waitFor();
  assert.deepEqual(await reading(), before, 'Switching tools must not push the current derivation off screen');
  await q('#toggle-annotations').click();
  await q('#annotation-sidebar').waitFor();
  assert.deepEqual(await reading(), before, 'Annotations and discussion must share the reading position');
  await q('#toggle-timeline').click();
  await q('.event-row[data-kind=question] .event-open:focus').waitFor();
  assert.deepEqual(await reading(), before);
  for (const control of ['.event-resolve', '.event-row[data-kind=question] .event-edit']) {
    const rect = await q(control).boundingBox();
    assert.ok(rect.width >= 34 && rect.height >= 34, 'Question controls need 34 px hit targets: ' + JSON.stringify(rect));
  }
  await q('#home').click();
  await q('#lecture-recap').waitFor();
  assert.match(await q('.welcome').innerText(), /为什么不能直接代入 h = 0/);
  for (const [w, h] of [[1440,950],[1280,720],[1024,768],[940,660],[760,700],[540,710],[390,720],[1366,768]]) {
    await resize(w, h, 1);
    const layout = await page.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rect = s => document.querySelector(s).getBoundingClientRect();
      const menu = rect('.start-actions');
      const dial = rect('#home-clock');
      const title = rect('#resume-label');
      const surface = document.querySelector('#note-empty');
      return { overflow: surface.scrollWidth > surface.clientWidth + 1,
        collision: title.right > dial.left && title.top < dial.bottom && title.bottom > dial.top,
        visible: menu.bottom < innerHeight - 24 && menu.height > 0 };
    });
    assert.deepEqual(layout, { overflow: false, collision: false, visible: true }, 'Resume at ' + w);
  }
  await q('#resume-question').click();
  await q('#review-image[data-capture]').waitFor();
  await q('#review-expand').click();
  await q('#board-frame').waitFor();
  assert.match(await q('#board-title').innerText(), /18:42.*为什么不能直接代入/);
  assert.match(await q('#board-count').innerText(), /1\s*\/\s*2/);
  await q('#board-ask').click();
  await q('#discuss-input:focus').waitFor();
  assert.match(await q('#discuss-input').inputValue(), /为什么不能直接代入 h = 0/);
  assert.equal(await q('#note-images input:checked').count(), 1);
  assert.ok(await q('#note-images input').first().isChecked());
  assert.equal(await q('#context-text').inputValue(), 'none');
  const preview = q('#assistant-attachments .attachment-preview');
  assert.ok((await preview.boundingBox())?.width > 200, 'Use the empty discussion for a legible board');
  await preview.click();
  await q('#board-frame').waitFor();
  assert.equal(await q('#board-actions').isVisible(), false, 'Opening a thumbnail must not edit a previous question');
  await page.keyboard.press('Escape');
  await q('#assistant-attachments .attachment-remove').click();
  assert.equal(await q('#note-images input:checked').count(), 0);
  assert.equal(await q('#assistant-attachments').isVisible(), false);
  assert.equal(await q('#board-viewer').isVisible(), false);
  assert.equal(await q('#reader').evaluate(el => el.clientHeight), before.height);
  await q('#discuss-input').fill('自己的草稿');
  await q('#toggle-timeline').click();
  await q('#timeline-events [data-kind=question] .event-open').click();
  await q('#review-image[data-capture]').waitFor();
  await q('#review-expand').click();
  await page.evaluate(() => { window.originalConfirm = window.confirm; window.confirm = () => false; });
  await q('#board-ask').click();
  assert.equal(await q('#board-viewer').isVisible(), true, 'Cancelling replacement leaves the original draft untouched');
  assert.equal(await q('#discuss-input').inputValue(), '自己的草稿');
  assert.equal(await q('#note-images input:checked').count(), 0);
  await page.evaluate(() => { window.confirm = window.originalConfirm; });
  await q('#board-resolve').click();
  await q('#board-resolve[aria-pressed=true]').waitFor();
  await page.keyboard.press('Escape');
  await q('#review-close').click();
  await q('#home').click();
  await q('#lecture-recap').filter({ hasText: '0 个待解疑问' }).waitFor();
  assert.equal(await q('#resume-question').isVisible(), false, 'No stale question on the home screen');
  assert.equal(await q('.welcome').innerText().then(t => t.includes('为什么不能直接代入')), false);
  await q('#resume-note').click();
  await q('#reader blockquote').waitFor();
}

async function checkReadingSpace({ page, resize }) {
  const q = s => page.locator(s);
  await resize(1366, 768, 1);
  await q('#toggle-discuss').click();
  await q('#toggle-annotations').click();
  assert.equal(await q('#pane-discuss').isVisible(), false, 'One full-height tool on short screens');
  await q('#annotation-sidebar').waitFor();
  await resize(1440, 950, 1);
  await q('#toggle-discuss').click();
  assert.equal(await q('#annotation-sidebar').isVisible(), true, 'Tall screens support side-by-side review with both tools');
  await resize(1366, 768, 1);
  await q('#annotation-sidebar').waitFor({ state: 'hidden' });
  await q('#pane-discuss').waitFor();
  await q('#toggle-timeline').click();
  await q('#write').click();
  await q('#note-body').fill(Array.from({ length: 45 }, (_, i) => '第 ' + i + ' 行推导').join('\n\n'));
  await q('#toggle-cover[aria-expanded=false]').waitFor();
  assert.ok((await q('.cover').boundingBox()).height <= 64, 'A single-row title while writing');
  assert.ok(await page.evaluate(() => document.getElementById('toggle-cover').getBoundingClientRect().right <
    document.querySelector('.cover .sun').getBoundingClientRect().left), 'Keep a clear margin around the folded sun');
  await q('#read').click();
  await q('#toggle-cover').click();
  await q('#toggle-cover[aria-expanded=true]').waitFor();
  const tall = (await q('#reader').boundingBox()).height;
  await q('#reader').evaluate(node => { node.scrollTop = 250; });
  assert.equal(await q('#toggle-cover').getAttribute('aria-expanded'), 'true', 'Manual choice wins');
  await q('#home').click();
  await q('#resume-note').click();
  await q('#reader p').first().waitFor();
  const reference = await q('#reader').evaluate(reader => {
    reader.scrollTop = 250;
    return reader.querySelectorAll('p')[5].getBoundingClientRect().top;
  });
  await q('#toggle-cover[aria-expanded=false]').waitFor();
  const after = await q('#reader p').nth(5).boundingBox();
  assert.ok(Math.abs(after.y - reference) <= 1, 'Keep the same line at the same screen position when folding');
  assert.ok((await q('#reader').boundingBox()).height > tall + 60);
}

async function checkBlankBoard({ page, app, resize }) {
  const q = s => page.locator(s);
  await resize(1280, 720, 1);
  await q('#home').click();
  await q('#start-lecture').click();
  await q('#lesson-name').fill('先提问再截图');
  await q('#new-lecture').click();
  await q('#lecture-question').click();
  await q('#event-label').fill('第一步没听清楚');
  assert.equal(await q('#event-board option').count(), 1);
  const [capture] = await slides(page, 77, 77);
  await app.evaluate(({ BrowserWindow }, capture_id) => {
    BrowserWindow.getAllWindows()[0].webContents.send('phonote:captured', { capture: { capture_id } });
  }, capture);
  await q('#timeline-events [data-kind=capture]').waitFor();
  await q('#toggle-discuss').click();
  await page.keyboard.press('Control+Shift+p');
  await q('#query').fill('>结束当前课堂');
  await q('#query').press('Enter');
  await q('#event-label:focus').waitFor();
  assert.equal(await q('#end-dialog').isVisible(), false);
  assert.equal(await q('#event-label').inputValue(), '第一步没听清楚');
  await q('#event-label').press('Enter');
  await q('#timeline-events [data-kind=question]').waitFor();
  await q('#lecture-end').click();
  await q('#end-confirm').click();
  await q('#begin-lecture').waitFor();
  await q('#home').click();
  await q('#resume-question').filter({ hasText: '回看疑问' }).click();
  await q('#review-label').filter({ hasText: '第一步没听清楚' }).waitFor();
  assert.ok(await q('#review-no-image').isVisible());
  assert.ok(await q('#review-expand').isDisabled());
  await q('#review-close').click();
  await q('#toggle-timeline').click();
  await q('.event-row.current .event-open:focus').filter({ hasText: '第一步没听清楚' }).waitFor();
  assert.equal(await q('#board-viewer').isVisible(), false, 'A later screenshot cannot claim a time-only question');
}

async function checkClose({ page, resize, app }) {
  const q = s => page.locator(s);
  await resize(1280, 720, 1);
  await q('#home').click();
  await q('#start-lecture').click();
  await q('#lesson-name').fill('保留草稿');
  await q('#new-lecture').click();
  await q('#lecture-question').click();
  await q('#event-label').fill('还没写完');
  await page.evaluate(() => {
    window.originalConfirm = window.confirm;
    window.confirm = text => {
      document.body.dataset.confirm = text;
      return false;
    };
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await q('body[data-confirm*="草稿"]').waitFor();
  assert.equal(await q('#event-label').inputValue(), '还没写完');
  assert.equal(await q('#note-body').getAttribute('readonly'), null);
  await q('#event-label').press('Escape');
  await page.evaluate(() => { window.confirm = window.originalConfirm; });
  await q('#lecture-end').click();
  await q('#end-confirm').click();
  await q('#begin-lecture').waitFor();
}

async function checkLastTool({ page, resize }) {
  const q = s => page.locator(s);
  await resize(1366, 768, 1);
  if (!await q('#pane-discuss').isVisible()) await q('#toggle-discuss').click();
  await q('#toggle-annotations').click();
  await q('#annotation-sidebar').waitFor();
  await page.reload();
  await q('#tree [role=tree]').waitFor();
  assert.equal(await q('#annotation-sidebar').isVisible(), true, 'Restore the last chosen tool on a short screen');
  assert.equal(await q('#pane-discuss').isVisible(), false);
}

async function checkPolish(env) {
  const errors = [];
  env.page.on('pageerror', error => errors.push(error.message));
  env.page.setDefaultTimeout(10000);
  await checkDraft(env);
  await env.page.locator('#lecture-end').click();
  await env.page.locator('#end-confirm').click();
  await env.page.locator('#begin-lecture').waitFor();
  await checkReview(env);
  await checkReadingSpace(env);
  await checkBlankBoard(env);
  await checkClose(env);
  await checkLastTool(env);
  assert.deepEqual(errors, []);
  console.log('Classroom polish passed: question anchors, review, AI drafts, stable reading, close and layout recovery.');
}

if (require.main === module) runLectureDemo(checkPolish);
module.exports = { checkDraft, checkReview, checkReadingSpace, checkBlankBoard, checkClose, checkLastTool, checkPolish };
