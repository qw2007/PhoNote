'use strict';

// Packaged Electron + local sidecar, always with a disposable profile.
const assert = require('node:assert/strict');
const { withDemo } = require('./showcase.cjs');

async function slides(page, first, last) {
  return page.evaluate(async ([start, end]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 384, height: 216 });
    const ctx = canvas.getContext('2d');
    const ids = [];
    for (let i = start; i <= end; i++) {
      ctx.fillStyle = '#153a3c';
      ctx.fillRect(0, 0, 384, 216);
      ctx.fillStyle = '#fff7dd';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText('f(x) = ' + i + 'x', 22, 144);
      const capture = await window.phonote.rest({ method: 'POST', path: '/captures', body: {
        image_b64: canvas.toDataURL().split(',')[1], width: 384, height: 216, source: 'shell',
      } });
      ids.push(capture.capture_id);
    }
    await loadBuffer();
    return ids;
  }, [first, last]);
}

async function checkCaptures({ page, resize, seed, title }) {
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  page.setDefaultTimeout(8000);
  await resize(1280, 800, 1);
  await seed();
  const q = selector => page.locator(selector);
  const open = name => q('#note-title').filter({ hasText: name }).waitFor();
  const current = () => page.evaluate(() => window.phonote.rest({ method: 'GET', path: '/notes/' + state.openNote.id }));
  const checked = q('#buffer .tile[aria-pressed=true]');
  const compose = async name => {
    await q('#title').fill(name);
    await q('#compose').click();
    await open(name);
  };
  await page.getByTitle(title, { exact: true }).click();
  await open(title);
  await q('#note-images img').nth(1).waitFor();
  const original = await current();
  await page.keyboard.press('Control+k');
  await q('#query').fill('差商');
  await q('#matches [role=option]').first().waitFor({ timeout: 2000 }).catch(() => {});
  if (await q('#matches [role=option]').count()) {
    assert.match(await q('#matches').innerText(), /差商/);
    await q('#query').press('Enter');
    await page.waitForFunction(() => {
      const editor = document.querySelector('#note-body');
      return editor.value.slice(editor.selectionStart, editor.selectionEnd) === '差商';
    });
  } else {
    failures.push('Ctrl+K failed to find a word present only in the note body');
    await q('#finder-close').click();
  }
  await q('#buffer .tile').first().press('Space');
  if (await q('#append-images').isVisible()) {
    const context = q('#note-images input[type=checkbox]').first();
    await context.check();
    const body = original.body_md + '\n课后补写';
    await q('#note-body').fill(body);
    await q('#append-images').click();
    await q('#note-images img').nth(2).waitFor();
    const added = await current();
    assert.equal(added.id, original.id);
    assert.equal(added.body_md, body);
    assert.deepEqual(added.annotations, original.annotations);
    assert.equal(added.images.length, 3);
    assert.equal(await context.isChecked(), true);
    await q('#undo-append').click();
    await page.waitForFunction(() => document.querySelector('#buffer-count').textContent === '2');
    assert.deepEqual((await current()).images, original.images);
  } else failures.push('Missing action to append to the active note');
  if (await checked.count() !== 2) await q('#pick-all').click();
  await compose('复习课件');
  const ids = await slides(page, 1, 3);
  await q('#pick-all').click();
  await compose('顺序测试');
  if ((await current()).images.map(i => i.capture_id).join() !== ids.join()) failures.push('Select all reversed the lecture');
  if (await q('#reorder-film').isVisible()) {
    await q('#reorder-film').click();
    const cards = q('#order-list [draggable=true]');
    await cards.first().dragTo(cards.nth(1));
    await q('#confirm-order').click();
    await q('#order-dialog').waitFor({ state: 'hidden' });
    assert.deepEqual((await current()).images.map(i => i.capture_id), [ids[1], ids[0], ids[2]]);
  } else failures.push('No way to reorder existing slides');
  const [oldest] = await slides(page, 4, 63);
  for (const [width, height] of [[1280, 800], [1440, 950], [1366, 768]]) {
    await resize(width, height, 1);
    const overlap = await q('#buffer .tile').evaluateAll(tiles =>
      tiles.slice(2).some((tile, i) => tile.getBoundingClientRect().top < tiles[i].getBoundingClientRect().bottom));
    if (overlap) failures.push('Overlapping slides at ' + width);
  }
  const first = q('#buffer [data-capture="' + oldest + '"]');
  await first.press('Space');
  await slides(page, 64, 64);
  if (await q('#buffer-count').innerText() !== '61' || await checked.count() !== 1) failures.push('Page boundary lost a selection');
  await q('#pick-all').click();
  if (!/前\s*50/.test(await q('#compose').innerText())) failures.push('No batch action at 51+');
  await resize(760, 700, 1);
  const count = await q('#buffer-count').boundingBox();
  const sort = await q('#order-selection').boundingBox();
  assert.ok(count.x + count.width <= sort.x, 'Narrow sidebar must leave space for the capture count');
  await resize(1366, 768, 1);
  assert.deepEqual(failures, []);
  await compose('前半课');
  assert.equal((await current()).images.length, 50);
  assert.equal((await current()).images[0].capture_id, oldest);
  assert.equal(await q('#buffer-count').innerText(), '11');
  assert.equal(await checked.count(), 11);
  assert.equal(await q('#append-images').isDisabled(), true);
  const originalOrder = await page.evaluate(() => [...state.selected]);
  await q('#order-selection').click();
  const cards = q('#order-list [draggable=true]');
  await cards.first().press('Alt+ArrowRight');
  await q('#confirm-order').click();
  assert.equal(await q('#order-dialog').isVisible(), false);
  const expected = await page.evaluate(() => [...state.selected]);
  assert.deepEqual(expected.slice(0, 2), [originalOrder[1], originalOrder[0]]);
  await compose('后半课');
  assert.deepEqual((await current()).images.map(i => i.capture_id), expected);
  assert.equal(await q('#buffer-count').innerText(), '0');
  const many = await slides(page, 100, 300);
  assert.equal(await q('#buffer-count').innerText(), '201');
  await q('#pick-all').click();
  for (let i = 0; i < 3; i++) await q('.load-older').click();
  assert.equal(await checked.count(), 201);
  assert.equal(await checked.last().getAttribute('data-capture'), many[0]);
  assert.deepEqual(failures, []);
  console.log('Capture workflow passed: search, append/undo, ordering, 61 slides, three window sizes.');
}

if (require.main === module) {
  withDemo(checkCaptures).catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { slides, checkCaptures };
