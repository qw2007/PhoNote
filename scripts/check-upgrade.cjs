'use strict';

// Optional upgrade exercise using two unpacked clients, always on disposable data.
const assert = require('node:assert/strict');
const { runLectureDemo } = require('./showcase.cjs');

async function upgrade({ page, seed, seedLecture, restart }) {
  await seed();
  await seedLecture();
  const snapshot = () => page.evaluate(async () => {
    const last = await api('GET', '/lectures/recap?include_question=true');
    const detail = await api('GET', '/lectures/' + last.id);
    const note = await api('GET', '/notes/' + last.note_id);
    return {
      links: !!detail.can_review_passages, body: note.body_md, images: note.images.map(i => i.capture_id),
      annotations: note.annotations.map(a => a.annotation_id),
      events: detail.events.map(e => [e.id, e.kind, e.label, e.offset_ms, e.capture_id]),
    };
  });
  const old = await snapshot();
  assert.equal(old.links, false, 'Use the 0.9.1 application to create the original library');
  const next = process.argv[3] || 'dist/PhoNote-win32-x64/PhoNote.exe';
  page = await restart(next);
  page.setDefaultTimeout(8000);
  await page.locator('#resume-question').waitFor();
  assert.deepEqual(await snapshot(), { ...old, links: true });
  await page.locator('#resume-question').click();
  await page.locator('#review-image[data-capture]').waitFor();
  assert.equal(await page.locator('#reader .review-current').count(), 0, 'Never guess from time in prose');
  assert.equal(await page.locator('#review-image').getAttribute('data-capture'), old.images[0]);
  await page.locator('#review-link').click();
  await page.locator('#reader blockquote').click();
  await page.locator('#reader blockquote.review-current').waitFor();
  await page.locator('#review-write').click();
  await page.locator('#thought-text').fill('旧课堂也能补写思路。');
  await page.locator('#thought-save').click();
  await page.locator('#thought-content').waitFor();
  page = await restart(next);
  await page.locator('#resume-question').click();
  await page.locator('#reader blockquote.review-current').waitFor();
  await page.locator('#thought-content').filter({ hasText: '旧课堂也能补写思路。' }).waitFor();
  assert.deepEqual(await snapshot(), { ...old, links: true });
  console.log('Upgrade passed: original Markdown, images, annotations and all event IDs survived 0.9.1 → 1.0.0 and restart.');
}

if (!process.argv[2]) throw Error('Pass the complete path to the previous PhoNote.exe and optionally the current one.');
runLectureDemo(upgrade);
