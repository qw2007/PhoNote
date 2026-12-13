'use strict';

const assert = require('node:assert/strict');
const { withDemo } = require('./showcase.cjs');

// Compare geometries in the same note. Lines are the number of complete line
// boxes that fit, not an estimate of user productivity or reading speed.
withDemo(async ({ page, resize, seed, title }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resize(1440, 950, 1);
  await seed();
  await page.getByTitle(title, { exact: true }).click();
  await page.locator('.capture-preview').nth(1).waitFor();
  const measure = () => page.locator('#note-body').evaluate(editor => {
    const css = getComputedStyle(editor);
    const space = editor.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    return { height: editor.clientHeight, lines: Math.floor(space / parseFloat(css.lineHeight)) };
  });
  const rows = [];
  for (const [width, height] of [[1440, 950], [1366, 768], [1280, 800], [1024, 720]]) {
    await resize(width, height, 1);
    const layout = page.locator('#film-layout');
    assert.equal(await layout.getAttribute('aria-pressed'), 'true');
    const side = await measure();
    await layout.click();
    const top = await measure();
    await layout.click();
    await page.keyboard.press('Control+Shift+f');
    const focus = await measure();
    await page.keyboard.press('Escape');
    assert.deepEqual(await measure(), side);
    rows.push({ viewport: width + ' × ' + height, top: top.height, side: side.height,
      topLines: top.lines, sideLines: side.lines, focusLines: focus.lines });
  }
  console.table(rows);
}).catch(error => { console.error(error); process.exitCode = 1; });
