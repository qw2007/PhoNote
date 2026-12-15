'use strict';

const assert = require('node:assert/strict');
const { withDemo } = require('./showcase.cjs');

async function checkWorkbench({ page, seed, resize, title }) {
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const q = selector => page.locator(selector);
  const assertVisible = async selector => assert.ok(await q(selector).isVisible(), selector);
  const width = selector => q(selector).evaluate(n => n.getBoundingClientRect().width);
  await resize(1440, 950, 1);
  await seed();
  assert.equal(await q('#week-chart [data-day]').count(), 7, 'Render seven days with no fake study time');
  assert.equal(await q('#week-chart [data-day]').evaluateAll(bars => bars.some(day => +day.dataset.ms > 0)), false);
  assert.equal(await q('#view-covers').getAttribute('aria-pressed'), 'true');
  await q('#return-list .course-cover img[src]').first().waitFor();
  await q('#return-list [data-stamp]').first().waitFor();
  assert.ok(await q('#return-list [data-stamp]').evaluateAll(items => new Set(items.map(el => el.dataset.stamp)).size >= 2),
    'Different empty chapters should be recognisable before the first screenshot');
  await q('#view-list').click();
  assert.equal(await q('#return-list .course-cover:visible').count(), 0, 'The list must not include cover cells');
  assert.ok((await q('#return-list button').first().boundingBox()).height < 78);
  const treeNote = page.getByTitle(title, { exact: true });
  await treeNote.hover();
  await q('#note-preview').waitFor();
  assert.match(await q('#note-preview').innerText(), /导数的几何意义/);
  await page.mouse.move(7, 6);
  await q('#note-preview').waitFor({ state: 'hidden' });
  await treeNote.click();
  await q('#note-title').filter({ hasText: title }).waitFor();
  await q('#note-body').fill('保持输入焦点和草稿');
  await page.keyboard.press('Control+Shift+p');
  assert.equal(await q('#query').inputValue(), '>');
  await q('#query').fill('>专注');
  await q('#query').press('Enter');
  await q('body.focused').waitFor();
  assert.equal(await q('#note-body').inputValue(), '保持输入焦点和草稿');
  await page.keyboard.press('Escape');
  await q('#toggle-annotations').click();
  const left = await width('#library');
  const right = await width('.tools');
  const grip = await q('#resize-library').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 14);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 44, grip.y + 14, { steps: 5 });
  await page.mouse.up();
  await q('#resize-tools').press('ArrowLeft');
  const bigger = await width('#library');
  const wider = await width('.tools');
  assert.ok(bigger >= left + 38 && wider >= right + 5, 'Drag and keyboard resize separate sidebars');
  await q('#home').click();
  await q('#note-empty').waitFor();
  await page.reload();
  await q('#tree [role=tree]').waitFor();
  assert.equal(await q('#view-list').getAttribute('aria-pressed'), 'true');
  assert.equal(await width('#library'), bigger);
  assert.equal(await width('.tools'), wider);
  await q('#resize-library').dblclick();
  assert.equal(await width('#library'), left);
  await q('#toggle-annotations').click();
  await q('#view-covers').click();
  await page.reload();
  await q('#tree [role=tree]').waitFor();
  assert.equal(await q('#view-covers').getAttribute('aria-pressed'), 'true');
  for (const [w,h] of [[1440,950],[1280,800],[1024,768],[940,660],[760,700],[540,710],[390,720]]) {
    await resize(w,h,1);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const overflow = await page.evaluate(() => ['.toolbar','.layout','#note-empty','.home-content','.statusbar'].filter(s => {
      const el = document.querySelector(s);
      return el.scrollWidth - el.clientWidth > 2;
    }));
    assert.deepEqual(overflow, [], 'Home overflow at ' + w + ': ' + overflow);
    await assertVisible('#start-lecture');
  }
  assert.deepEqual(errors, []);
  console.log('Workbench passed: 7-day chart, previews, cover/list, commands, persisted splitters and seven sizes.');
}

if (require.main === module) withDemo(checkWorkbench).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { checkWorkbench };
