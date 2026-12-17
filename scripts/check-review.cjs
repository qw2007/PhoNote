'use strict';

const assert = require('node:assert/strict');
const { runLectureDemo } = require('./showcase.cjs');

async function checkSizes(page, resize) {
  const sizes = [[1366,768],[1440,950],[1920,1080],[1280,720],[1024,768],[940,660],[820,624],
    [768,920],[680,640],[540,710],[460,730],[390,680],[320,568]];
  for (const paper of [false, true]) {
    if (paper) {
      await resize(1366, 768, 1);
      await page.locator('#reading-style').click();
      await page.locator('#tone-paper').click();
      for (let i = 0; i < 6; i++) await page.locator('#size-up').click();
      await page.keyboard.press('Escape');
    }
    for (const [w, h] of sizes) {
      await resize(w, h, 1);
      await page.locator('#review-track button').nth(2).click();
      const issues = await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const rect = s => document.querySelector(s).getBoundingClientRect();
        const errors = ['body', '.toolbar', '.writing-bar', '#reader', '#review-board', '.review-heading',
          '.review-scroll', '.review-nav', '#review-rail', '#note .pages'].filter(s => {
          const el = document.querySelector(s);
          return el.scrollWidth > el.clientWidth + 1;
        });
        const active = rect('.review-current');
        const view = rect('#reader');
        if (active.bottom <= view.top || active.top >= view.bottom) errors.push('hidden text');
        if (rect('#review-frame').height < 50) errors.push('hidden board');
        if (rect('#review-track').width < 86) errors.push('hidden time points');
        if (rect('.review-actions').bottom > rect('.review-scroll').bottom + 1) errors.push('actions');
        return errors;
      });
      assert.deepEqual(issues, [], w + '×' + h + (paper ? ' paper at 22 px' : ' dark'));
    }
  }
  await resize(1366, 768, 1);
  await page.locator('#reading-style').click();
  await page.locator('#size-default').click();
  await page.locator('#tone-dark').click();
  await page.keyboard.press('Escape');
}

async function run({ page, seed, seedLecture, resize, notesDir }) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', d => d.accept());
  page.setDefaultTimeout(6500);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resize(1366, 768, 1);
  const q = selector => page.locator(selector);
  const key = value => page.keyboard.press(value);
  const click = selector => q(selector).click();
  const board = q('#review-image');
  const reader = q('#reader');
  const panel = q('#review-board');
  const current = q('#review-track [aria-current=true]');
  const selected = q('#reader .review-current');
  const library = () => page.evaluate(() => ({
    tree: state.tree, history: localStorage.getItem('phonote.recent'),
    positions: Object.keys(localStorage).filter(k => k.startsWith('phonote.positions.')),
    opened: state.openNote?.id || null,
  }));
  const empty = await library();
  await click('#skip-course');
  await page.reload();
  await q('#start-list').waitFor();
  assert.ok(await q('#try-course').isHidden());
  await key('Control+Shift+p');
  await q('#query').fill('>示例课');
  await key('Enter');
  await q('#review-image[data-capture]').waitFor();
  assert.equal(await q('#review-time').textContent(), '18:42');
  assert.ok(await q('#reader .katex-display').count() >= 2);
  await checkSizes(page, resize);
  await key('r');
  await q('#review-resolve[aria-pressed=true]').waitFor();
  await key('n');
  await q('#thought-text').fill('这句话只存在示例中。');
  await key('Control+Enter');
  await q('#thought-content').filter({ hasText: '只存在示例' }).waitFor();
  await click('#review-expand');
  await q('#board-frame').waitFor();
  await key('Escape');
  await q('#review-expand:focus').waitFor();
  await key('Escape');
  await q('#note-empty').waitFor();
  assert.deepEqual(await library(), empty, 'Demo cannot modify the library, history or reading positions');
  await page.reload();
  await q('#start-list').waitFor();
  assert.deepEqual(await library(), empty);
  async function at(time, i, contains) {
    await page.waitForFunction(clock => document.getElementById('review-time').textContent === clock, time);
    assert.match(await current.getAttribute('aria-label'), new RegExp(time));
    if (i != null) {
      await page.waitForFunction(index => {
        const img = document.getElementById('review-image');
        return !img.hidden && img.naturalWidth && img.dataset.capture === state.openNote.images[index].capture_id;
      }, i);
    }
    if (contains) assert.ok((await selected.innerText()).includes(contains));
  }
  await seed();
  await seedLecture();
  const layout = () => page.evaluate(() => ['library', 'pane-discuss', 'annotation-sidebar'].map(id => [
    document.getElementById(id).hidden, localStorage.getItem('phonote.layout.' + id),
  ]));
  const before = await layout();
  await click('#resume-question');
  await panel.waitFor();
  await at('18:42', 0, '回看 18:42');
  assert.ok((await board.boundingBox()).width >= 530);
  assert.ok((await reader.boundingBox()).height >= 445);
  const original = await q('#note-body').inputValue();
  const first = await board.getAttribute('src');
  await key('ArrowRight');
  await at('22:10', 1, '代入点斜式');
  assert.notEqual(await board.getAttribute('src'), first);
  await click('#home');
  await q('#resume-question').waitFor();
  await click('#resume-note');
  await at('22:10', 1, '代入点斜式');
  await click('#reader .passage-link[data-time="18:42"]');
  await at('18:42', 0, '回看');
  await click('#review-expand');
  await q('#board-frame').waitFor();
  assert.match(await q('#board-title').innerText(), /18:42.*为什么不能直接代入/);
  await key('Escape');
  await q('#review-expand:focus').waitFor();
  await key('b');
  assert.equal(await panel.isVisible(), false);
  await key('b');
  await panel.waitFor();
  const sash = q('#review-sash');
  const width = () => reader.evaluate(n => n.clientWidth);
  const w = await width();
  await sash.press('ArrowRight');
  assert.ok(await width() > w);
  await sash.press('Enter');
  assert.equal(await width(), w);
  const bounds = await sash.boundingBox();
  await page.mouse.move(bounds.x, bounds.y + 40);
  await page.mouse.down();
  await page.mouse.move(bounds.x - 110, bounds.y + 40, { steps: 5 });
  await page.mouse.up();
  assert.ok((await width()) < w - 80, 'Drag the separator using a mouse');
  await sash.dblclick();
  assert.equal(await width(), w);
  await click('#review-write');
  const thought = q('#thought-text');
  const value = '先约去 $h$，再取极限。这是单独的复习记录。';
  await thought.fill(value);
  await thought.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true });
  assert.ok(await thought.isVisible());
  await thought.press('Control+Enter');
  await q('#thought-content .katex').waitFor();
  assert.equal(await q('#note-body').inputValue(), original);
  await click('#review-resolve');
  await q('#review-resolve[aria-pressed=true]').waitFor();
  await click('#home');
  await q('#lecture-recap').filter({ hasText: '0 个待解疑问' }).waitFor();
  await page.reload();
  await click('#resume-note');
  await panel.waitFor();
  await at('18:42', 0, '回看');
  await q('#thought-content .katex').waitFor();
  assert.ok((await q('#thought-content').innerText()).includes('单独的复习记录'));
  assert.equal(await q('#note-body').inputValue(), original);
  await click('#review-resolve');
  await q('#review-resolve[aria-pressed=false]').waitFor();
  await key('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await layout(), before);
  await click('#toggle-timeline');
  await click('#compare-lecture');
  await panel.waitFor();
  await click('#review-link');
  await reader.press('Home');
  await reader.press('Enter');
  await q('#reader h3.review-current').first().waitFor();
  const firstLesson = await page.evaluate(() => state.compare.location().lesson);
  // Simulate a revision conflict using the same API as a second client.
  await click('#review-write');
  await thought.fill('不能丢掉这一份草稿');
  await page.evaluate(async () => {
    const { lesson, event } = state.compare.location();
    const path = '/lectures/' + lesson;
    const { review } = (await api('GET', path)).events.find(e => e.id === event);
    await api('PUT', path + '/events/' + event + '/review', {
      expected_revision: review.revision, passage: review.passage, thought: '另一端的更新',
    });
  });
  await thought.press('Control+Enter');
  await q('#review-error').waitFor();
  assert.equal(await thought.inputValue(), '不能丢掉这一份草稿');
  await page.evaluate(() => { window.confirm = () => false; });
  await click('#home');
  assert.equal(await thought.inputValue(), '不能丢掉这一份草稿');
  await page.evaluate(() => { window.confirm = () => true; });
  await click('#thought-cancel');
  await click('#review-close');
  await q('#timeline-panel').waitFor();
  await click('#compare-lecture');
  await q('#thought-content').filter({ hasText: '另一端的更新' }).waitFor();
  await click('#review-close');
  // On the SAME note, record a second class with a time-only question
  // followed by the OTHER slide at the original question's clock time.
  const second = await page.evaluate(async dir => {
    if ((await window.phonote.config()).notesDir !== dir) throw Error('Not a demo library');
    const note = state.openNote;
    const create = await api('POST', '/notes/' + note.id + '/lectures');
    const path = '/lectures/' + create.id;
    const passage = quote => passageAt(note.body_md, note.body_md.indexOf(quote));
    const add = body => api('POST', path + '/events', body);
    await add({ kind: 'question', label: '第二节课，只有文字', passage: passage('课后自测') });
    await add({ kind: 'capture', capture_id: note.images[1].capture_id });
    await add({ kind: 'question', label: '第二节课，同一时刻', passage: passage('代入点斜式') });
    await api('POST', path + '/end');
    return api('GET', path);
  }, notesDir);
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(require('node:path').join(notesDir, 'phonote.db'));
  try {
    const shift = db.prepare('UPDATE lecture_events SET offset_ms=? WHERE id=? AND lecture_id=?');
    second.events.forEach((entry, i) => shift.run([0, 10000, 1122000][i], entry.id, second.id));
    db.prepare('UPDATE lectures SET elapsed_ms=1200000 WHERE id=?').run(second.id);
  } finally { db.close(); }
  await click('#home');
  await q('#resume-label').filter({ hasText: '只有文字' }).waitFor();
  await click('#resume-question');
  await at('00:00', null, '课后自测');
  assert.ok(await q('#review-no-image').isVisible());
  assert.equal(await board.getAttribute('src'), null);
  await key('ArrowRight');
  await key('ArrowRight');
  await at('18:42', 1, '代入点斜式');
  assert.ok(await q('#thought-content').isHidden());
  assert.equal(await page.evaluate(() => state.compare.location().lesson), second.id);
  await click('#review-close');
  await click('#toggle-timeline');
  await q('#lesson-history').selectOption(firstLesson);
  await q('#timeline-events .event-open').filter({ hasText: '为什么不能' }).waitFor();
  await click('#compare-lecture');
  await at('18:42', 0, '从割线到切线');
  assert.equal(await board.getAttribute('src'), first);
  await q('#thought-content').filter({ hasText: '另一端的更新' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Review passed: example isolation, two classes, same clock, no image, keyboard, split, conflicts, restore, relinking.');
}

runLectureDemo(run);
