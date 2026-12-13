'use strict';

const assert = require('node:assert/strict');

async function checkDaylight(page) {
  const home = page.locator('#home-clock .dial');
  const root = page.locator('html');
  const counter = page.locator('.welcome [data-study]');
  const study = await counter.textContent();
  assert.match(study, /^\d{2}:\d{2}:\d{2}$/);
  assert.equal(await root.getAttribute('data-clock'), 'live');
  const rect = await home.boundingBox();
  const move = (x, y) => page.mouse.move(rect.x + rect.width * x, rect.y + rect.height * y, { steps: 5 });
  await move(.075, .5);
  await page.mouse.down();
  assert.equal(await home.getAttribute('aria-valuenow'), '360');
  await move(.5, .075);
  assert.equal(await home.getAttribute('aria-valuenow'), '720');
  await move(.925, .5);
  assert.equal(await home.getAttribute('aria-valuenow'), '1080');
  await move(.5, .925);
  await page.mouse.up();
  assert.equal(await home.getAttribute('aria-valuenow'), '0');
  assert.equal(await root.getAttribute('data-clock'), 'manual');
  await home.press('ArrowLeft');
  assert.match(await home.getAttribute('aria-valuetext'), /23:59/);
  await home.press('Enter');
  assert.equal(await root.getAttribute('data-clock'), 'live');
  await home.press('Home');
  await home.press('Shift+ArrowUp');
  assert.equal(await home.getAttribute('aria-valuenow'), '15');
  await page.locator('#home-clock .clock-sync').click();
  assert.equal(await root.getAttribute('data-clock'), 'live');
  assert.equal(await counter.textContent(), study, 'Changing the sky must not advance the study clock');
}

// Exercise the real packaged renderer on the disposable course created by
// check-workspace. The source view remains the only editable document.
async function checkInterface(page, title) {
  const byId = id => page.locator('#' + id);
  const editor = byId('note-body');
  const sample = '## 切线例题\n**切线** 与 斜率\n\n> 先约去 h\n\n- \x60x²\x60\n- <img src="https://invalid.test/slide">';
  await editor.fill(sample);
  const counts = await page.evaluate(() => {
    const select = document.getElementById('context-text');
    const change = value => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    change('full');
    const context = document.getElementById('context-count').textContent;
    change('none');
    return { document: document.getElementById('word-count').textContent, context };
  });
  assert.equal(counts.document, Array.from(sample.replace(/\s/g, '')).length + ' 字');
  assert.equal(counts.context.split(' · ')[0], counts.document);
  await editor.evaluate(element => element.setSelectionRange(7, 9));
  await page.keyboard.press('Control+Shift+f');
  assert.equal(await byId('focus-mode').getAttribute('aria-pressed'), 'true');
  assert.equal(await byId('library').isVisible(), false);
  assert.equal(await byId('film').isVisible(), false);
  assert.deepEqual(await editor.evaluate(element => [element.selectionStart, element.selectionEnd]), [7, 9]);
  await page.keyboard.press('Escape');
  await byId('library').waitFor();
  await byId('film').waitFor();
  await byId('read').click();
  const reader = byId('reader');
  assert.equal(await reader.locator('h3').textContent(), '切线例题');
  assert.equal(await reader.locator('strong').textContent(), '切线');
  assert.equal(await reader.locator('code').textContent(), 'x²');
  assert.equal(await reader.locator('li').count(), 2);
  assert.equal(await reader.locator('img').count(), 0);
  assert.match(await reader.textContent(), /<img src=/);
  await reader.locator('strong').evaluate(node => window.getSelection().selectAllChildren(node));
  await page.waitForFunction(() => selectedTextAnchor()?.quote === '切线');
  assert.equal(await page.evaluate(() => selectedTextAnchor().offset), sample.lastIndexOf('切线'));
  const quote = await page.evaluate(() => {
    const select = document.getElementById('context-text');
    select.value = 'selection';
    const value = contextText();
    select.value = 'none';
    return value;
  });
  assert.equal(quote, '切线');
  await byId('write').click();
  assert.equal(await editor.inputValue(), sample);

  if (await byId('film-layout').isVisible()) {
    const pane = await byId('note-images').boundingBox();
    const wide = await editor.boundingBox();
    assert.ok(pane.x >= wide.x + wide.width - 1, 'Wide layout shows screenshots beside the text');
    await byId('film-layout').click();
    const row = await editor.boundingBox();
    assert.ok(row.y > wide.y && row.width > wide.width, 'Filmstrip can be moved above the text');
    await byId('film-layout').click();
  }
  await byId('toggle-film').click();
  assert.equal(await byId('note-images').isVisible(), false);
  await byId('toggle-film').click();
  await byId('home').click();
  await byId('return-list').locator('button').first().waitFor();
  assert.equal(await byId('return-list').locator('strong').first().textContent(), title);
  await checkDaylight(page);
  await page.keyboard.press('Control+k');
  await byId('query').fill('高等数学 ' + title);
  assert.equal(await byId('matches').locator('[role=option]').count(), 1);
  await byId('query').press('Enter');
  await editor.waitFor();
  assert.equal(await editor.inputValue(), sample, 'Returning home saved the pending draft');
  await page.keyboard.press('Control+b');
  assert.equal(await byId('library').isVisible(), false);
  await page.keyboard.press('Control+b');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await byId('print-picker').click();
  const dial = page.locator('#pocket-clock .dial');
  await dial.press('Home');
  assert.equal(await page.locator('html').getAttribute('data-clock'), 'manual');
  assert.equal(await page.locator('#home-clock .clock-time').textContent(), '00:00');
  assert.equal(await page.locator('.cover .moon').evaluate(el => getComputedStyle(el).opacity), '1');
  await byId('study-enabled').uncheck();
  assert.equal(await page.locator('body').evaluate(el => el.classList.contains('studying')), false);
  await byId('hide-cover').check();
  assert.equal(await page.locator('.cover .landscape').isVisible(), false);
  await byId('hide-cover').uncheck();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

module.exports = { checkInterface };
