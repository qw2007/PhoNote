'use strict';

const assert = require('node:assert/strict');
const { withDemo } = require('./showcase.cjs');
const { slides } = require('./check-captures.cjs');

async function checkTimeline({ app, page, resize, seed, title }) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const q = selector => page.locator(selector);
  const rest = (method, path, body) => page.evaluate(
    request => window.phonote.rest(request), { method, path, body });
  const active = () => rest('GET', '/lectures/active');
  const events = kind => q('#timeline-events [data-kind="' + kind + '"]');
  await resize(1440, 950, 1);
  await seed();
  assert.equal(await q('#lecture-recap').isVisible(), false);
  await page.getByTitle(title, { exact: true }).click();
  await q('#note-title').filter({ hasText: title }).waitFor();
  assert.equal(await q('#toggle-timeline').count(), 1, 'A note needs a discoverable timeline');
  await q('#toggle-timeline').click();
  await q('#begin-lecture').click();
  await q('#lecture-pause').waitFor();
  const session = await active();
  assert.equal(session.note_name, title);
  const saved = () => rest('GET', '/notes/' + session.note_id);
  const body = (await saved()).body_md + '\n继续推导，不丢草稿。';
  await q('#note-body').fill(body);
  // Deliver a synthetic slide on the real global-hotkey IPC path. Never record the desktop.
  const [id, other] = await slides(page, 31, 32);
  async function capture(capture_id) {
    await app.evaluate(({ BrowserWindow }, capture_id) => {
      BrowserWindow.getAllWindows()[0].webContents.send('phonote:captured', { capture: { capture_id } });
    }, capture_id);
  }
  await capture(id);
  await events('capture').first().waitFor();
  assert.equal(await q('#note-images').isVisible(), false, 'Avoid repeating timeline slides in the editor');
  const caret = await q('#note-body').evaluate(async input => {
    // Force a stale scroll checkpoint. Toggle the panel in the same task as
    // a fresh caret move, before the debounced bookmark has been written.
    input.setSelectionRange(0, 0);
    state.position.save();
    input.setSelectionRange(input.value.length, input.value.length);
    document.getElementById('toggle-timeline').click();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return input.selectionStart;
  });
  assert.equal(caret, body.length, 'A panel resize must not overwrite a fresh caret');
  assert.equal(await q('#note-images').isVisible(), true, 'Restore the previous film layout when the timeline closes');
  await q('#toggle-timeline').click();
  await events('capture').first().waitFor();
  assert.equal(await q('#note-body').inputValue(), body);
  assert.equal((await saved()).images.length, 3);
  await q('#lecture-mark').click();
  await events('mark').waitFor();
  await q('#lecture-question').click();
  await q('#event-label').fill('为什么不能直接代入零？');
  // The link belongs to the paragraph at the start of the question, even if
  // the user scrolls or places the caret elsewhere before committing it.
  await q('#note-body').evaluate(input => input.setSelectionRange(0, 0));
  // A second client pauses between drafting a question and pressing Save.
  await rest('POST', '/lectures/' + session.id + '/pause');
  await q('#event-save').click();
  await q('#status.error').waitFor();
  assert.ok(await q('#event-dialog').isVisible(), 'Keep the draft for a retry after a rejected event');
  assert.equal(await q('#event-label').inputValue(), '为什么不能直接代入零？');
  await rest('POST', '/lectures/' + session.id + '/resume');
  await q('#event-save').click();
  await events('question').waitFor();
  const linked = await rest('GET', '/lectures/' + session.id);
  for (const kind of ['capture', 'mark', 'question']) {
    assert.equal(linked.events.find(e => e.kind === kind).review?.passage?.quote, '继续推导，不丢草稿。', kind);
  }
  await events('mark').locator('.event-edit').click();
  await q('#event-label').fill('先化简，再求极限');
  await q('#event-save').click();
  await events('mark').filter({ hasText: '先化简，再求极限' }).waitFor();
  await events('question').locator('.event-open').click();
  await q('#board-frame').waitFor();
  assert.match(await q('#board-count').innerText(), /3\s*\/\s*3/);
  await page.keyboard.press('Escape');
  await events('question').locator('.event-resolve').click();
  await q('#timeline-events [data-kind=question][data-resolved=true]').waitFor();
  assert.equal(await q('#next-question').isDisabled(), true);
  await events('question').locator('.event-resolve').click();
  await q('#timeline-events [data-kind=question][data-resolved=false]').waitFor();
  await q('#lecture-pause').click();
  await q('#lecture-pause[aria-label="继续上课"]').waitFor();
  assert.equal((await active()).status, 'paused');
  await capture(other);
  await q('#status').filter({ hasText: '暂存区' }).waitFor();
  assert.equal((await saved()).images.length, 3);
  await q('#lecture-pause').click();
  await q('#lecture-pause[aria-label="暂停上课"]').waitFor();
  await page.getByTitle('第 1 讲 · 极限与连续', { exact: true }).click();
  await q('#note-title').filter({ hasText: '极限与连续' }).waitFor();
  await capture(other);
  await q('#status').filter({ hasText: '第 2 讲' }).waitFor();
  assert.equal((await saved()).images.length, 4);
  assert.equal((await saved()).body_md, body);
  await q('#live-lecture').click();
  await q('#note-title').filter({ hasText: title }).waitFor();
  await events('capture').nth(1).waitFor();
  await q('#toggle-annotations').click();
  await q('#annotation-body').fill('上课时写下的疑点');
  await q('#annotation-form button[type=submit]').click();
  await q('#annotations').getByText('上课时写下的疑点').waitFor();
  await q('#toggle-timeline').click();
  await events('annotation').waitFor();
  await q('#lecture-end').click();
  await q('#end-confirm').click();
  await q('#begin-lecture').waitFor();
  assert.equal(await active(), null);
  const lecture = await rest('GET', '/lectures/' + session.id);
  assert.equal(lecture.status, 'ended');
  assert.equal(lecture.events.length, 5);
  await page.reload();
  await page.getByTitle(title, { exact: true }).click();
  await q('#note-title').filter({ hasText: title }).waitFor();
  if (!(await q('#timeline-panel').isVisible())) await q('#toggle-timeline').click();
  await events('question').waitFor();
  assert.match(await events('question').innerText(), /为什么不能直接代入零/);
  await q('[data-filter=question]').click();
  assert.equal(await events('capture').count(), 0);
  assert.equal(await events('question').count(), 1);
  await q('[data-filter=all]').click();
  await events('capture').nth(1).locator('.event-open').click();
  await q('#board-frame').waitFor();
  assert.match(await q('#board-count').innerText(), /4\s*\/\s*4/);
  await page.keyboard.press('Escape');
  await q('#timeline-scrub').press('Home');
  await q('#timeline-scrub').press('Enter');
  await q('#board-frame').waitFor();
  await page.keyboard.press('Escape');
  await events('annotation').locator('.event-open').click();
  await q('#annotation-sidebar').waitFor();
  await q('#home').click();
  await q('#lecture-recap').waitFor();
  assert.match(await q('#lecture-recap').innerText(), /1 个待解疑问/);
  for (const [width, height] of [[1440,950], [1366,768], [1280,720], [1024,768], [940,660]]) {
    await resize(width, height, 1);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const room = await q('#lecture-recap').evaluate(b =>
      document.querySelector('#note-empty').getBoundingClientRect().bottom - b.getBoundingClientRect().bottom);
    assert.ok(room >= 8, 'Show the last lesson above the fold at ' + width + 'px, remaining ' + room);
  }
  await resize(1440, 950, 1);
  await q('#lecture-recap').click();
  await events('mark').waitFor();
  assert.equal(await q('#lesson-history').inputValue(), session.id);
  assert.ok(await q('#reader').isVisible(), 'Review opens the note for reading');
  await q('#next-question').click();
  await events('question').locator('.event-open:focus').waitFor();
  await page.keyboard.press('Enter');
  await q('#review-image[data-capture]').waitFor();
  await q('#review-expand').press('Enter');
  await q('#board-frame').waitFor();
  await page.keyboard.press('Escape');
  await q('#review-expand:focus').waitFor();
  await page.keyboard.press('Escape');
  await events('question').locator('.event-open:focus').waitFor();
  await q('#begin-lecture').click();
  await q('#lecture-pause').waitFor();
  await page.keyboard.press('Control+m');
  await events('mark').waitFor();
  assert.equal(await q('#lesson-history option').count(), 2);
  await q('#lesson-history').selectOption(session.id);
  await events('question').waitFor();
  assert.equal(await q('#lecture-end').isVisible(), false, 'Do not end the live class by mistake from an older one');
  await q('#back-to-lecture').click();
  await q('#lecture-end').click();
  await q('#end-confirm').click();
  await q('#begin-lecture').waitFor();
  await q('#home').click();
  await q('#start-lecture').click();
  await q('#lesson-name').fill('新的一节课');
  await q('#new-lecture').click();
  await q('#lecture-pause').waitFor();
  const last = await active();
  assert.equal(last.note_name, '新的一节课');
  // Deliver a burst across the note's image cap. Keep the repeated frame in
  // the chronology without allocating another attachment.
  const frames = await slides(page, 101, 151);
  await rest('PUT', '/notes/' + last.note_id + '/images', {
    expected_capture_ids: [], capture_ids: frames.slice(0, 49),
  });
  for (const index of [49, 49, 50]) await capture(frames[index]);
  await events('capture').nth(2).waitFor();
  assert.equal((await rest('GET', '/notes/' + last.note_id)).images.length, 50);
  const recording = await rest('GET', '/lectures/' + last.id);
  assert.deepEqual(recording.events.map(e => e.capture_id), [frames[49], frames[49], frames[50]]);
  await events('capture').nth(2).locator('.event-open').click();
  await q('#board-frame').waitFor();
  assert.equal(await q('#board-select').isVisible(), false, 'A detached board has no writable note anchor');
  await page.keyboard.press('Escape');
  await q('#lecture-end').click();
  await q('#end-confirm').click();
  await q('#begin-lecture').waitFor();
  await q('#settings').click();
  await q('[data-section=notes]').click();
  await q('#cfg-readonly').check();
  await q('#cfg-save').click();
  await q('#mode').filter({ hasText: '只读模式' }).waitFor();
  await page.getByTitle(title, { exact: true }).click();
  await q('#note-title').filter({ hasText: title }).waitFor();
  if (!await q('#timeline-panel').isVisible()) await q('#toggle-timeline').click();
  await q('#lesson-history').selectOption(session.id);
  await events('question').waitFor();
  assert.equal(await q('#begin-lecture').isVisible(), false);
  assert.equal(await q('.event-tools').count(), 0);
  await q('#compare-lecture').click();
  await q('#review-board').waitFor();
  for (const command of ['review-edit', 'review-link', 'review-write', 'review-resolve']) {
    assert.equal(await q('#' + command).isVisible(), false, 'Read-only review cannot change ' + command);
  }
  await q('#review-close').click();
  await q('#home').click();
  assert.equal(await q('#start-lecture').isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Lecture passed: pause, draft retry, review, history, keyboard, responsive recap, 51 slides and read-only mode.');
}

if (require.main === module) withDemo(checkTimeline).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { checkTimeline };
