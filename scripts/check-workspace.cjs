'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { checkInterface } = require('./check-interface.cjs');

async function chooseDisplay(page) {
  await page.locator('#settings').click();
  const displays = page.locator('#cfg-displays');
  await displays.waitFor();
  await page.locator('#cfg-refresh-displays').click();
  await page.waitForFunction(() => !document.querySelector('#cfg-display-status').textContent.includes('正在'));
  const available = displays.locator('#cfg-display-options input[name=course-display]:enabled');
  const display = await available.count() ? available.first() : page.locator('#cfg-primary-display');
  await display.check();
  const id = await display.inputValue();
  await page.locator('#cfg-save').click();
  await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
  const saved = await page.evaluate(() => window.phonote.config());
  assert.equal(saved.captureDisplayId, id);
  return id;
}

async function checkBoard(page) {
  const slides = page.locator('#note-images .capture-preview');
  const viewer = page.locator('#board-viewer');
  const image = page.locator('#board-image');
  const attached = page.locator('#note-images input[type=checkbox]').first();
  await attached.check();
  assert.equal(await viewer.isVisible(), false);
  await slides.first().click();
  await page.locator('#board-frame').waitFor();
  await page.keyboard.press('ArrowRight');
  const secondImage = await slides.nth(1).locator('img').getAttribute('src');
  await page.waitForFunction(src => document.querySelector('#board-image').getAttribute('src') === src, secondImage);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  assert.equal(await attached.isChecked(), true);

  await slides.nth(1).click();
  await page.locator('#board-frame').waitFor();
  const fit = await image.boundingBox();
  await page.locator('#board-zoom-in').click();
  await page.waitForFunction(width => document.querySelector('#board-image').getBoundingClientRect().width > width, fit.width);
  await page.locator('#board-select').click();
  const bounds = await image.boundingBox();
  const start = { x: bounds.x + bounds.width * 0.42, y: bounds.y + bounds.height * 0.45 };
  const end = { x: bounds.x + bounds.width * 0.60, y: bounds.y + bounds.height * 0.58 };
  await page.mouse.move(end.x, end.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y, { steps: 5 });
  await page.mouse.up();
  const comment = '为什么这里可以约掉 h？';
  await page.locator('#annotation-body').fill(comment);
  await page.locator('#annotation-form button[type=submit]').click();
  const card = page.locator('#annotations .annotation').filter({ hasText: comment });
  await card.locator('.annotation-locate').waitFor();
  return comment;
}

async function checkWorkspace(app, notesDir) {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator('#tree [role="tree"]').waitFor();
  const config = await page.evaluate(() => window.phonote.config());
  assert.equal(config.notesDir, notesDir);
  const displayId = await chooseDisplay(page);

  // Use two distinct test slides without recording the user's desktop.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 560;
    const ctx = canvas.getContext('2d');
    for (const formula of ['f(x) = x²', 'h ≠ 0']) {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#213147';
      ctx.font = '40px sans-serif';
      ctx.fillText(formula, 420, 285);
      await window.phonote.rest({ method: 'POST', path: '/captures', body: {
        image_b64: canvas.toDataURL().split(',')[1], width: canvas.width, height: canvas.height, source: 'shell',
      } });
    }
  });
  await page.reload();
  const tiles = page.locator('#buffer .tile');
  await tiles.nth(1).waitFor();

  async function createNode(button, title) {
    await page.locator(button).click();
    const name = page.locator('#tree-name');
    await name.fill(title);
    await name.press('Enter');
    await page.getByRole('treeitem', { name: title, exact: true }).waitFor();
  }
  const course = '高等数学';
  const draft = '课堂草稿';
  const example = '导数例题';
  const open = title => page.locator('#note-title').filter({ hasText: title }).waitFor();
  const select = title => page.getByTitle(title, { exact: true }).click();
  await createNode('#new-folder', course);
  await createNode('#new-note', draft);
  await open(draft);
  await page.getByRole('treeitem', { name: course, exact: true }).press('Enter');
  await tiles.first().press('Space');
  await tiles.nth(1).press('Space');
  assert.deepEqual(await tiles.locator('.badge').allTextContents(), ['1', '2']);
  await page.locator('#title').fill(example);
  await page.locator('#compose').click();
  await open(example);
  await page.locator('#note-images img').nth(1).waitFor();
  const tree = await page.evaluate(() => window.phonote.rest({ method: 'GET', path: '/tree' }));
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, course);
  assert.deepEqual(tree[0].children.map(node => node.name).sort(), [draft, example].sort());
  await checkInterface(page, example);

  const editor = page.locator('#note-body');
  const text = '老师补充：区分割线与切线。';
  await editor.fill(text);
  await select(draft);
  await open(draft);
  await select(example);
  await open(example);
  assert.equal(await editor.inputValue(), text);

  const annotations = page.locator('#toggle-annotations');
  const assistant = page.locator('#toggle-discuss');
  assert.equal(await annotations.getAttribute('aria-expanded'), 'false');
  assert.equal(await assistant.getAttribute('aria-expanded'), 'false');
  await annotations.click();
  await editor.fill(text + ' 批注前补写。');
  const comment = page.locator('#annotation-body');
  await comment.fill('课后复习');
  await annotations.click();
  await annotations.click();
  assert.equal(await comment.inputValue(), '课后复习');
  await page.locator('#annotation-form button[type=submit]').click();
  await page.locator('#annotations').getByText('课后复习', { exact: true }).waitFor();
  assert.equal(await editor.inputValue(), text + ' 批注前补写。');
  const regionComment = await checkBoard(page);

  await editor.fill(text + ' 快捷键保存。');
  await editor.press('Control+s');
  await page.locator('#editor-save-state').filter({ hasText: '已保存' }).waitFor();
  // Close annotations first. On short displays opening AI auto-hides them,
  // so clicking annotations afterwards would reopen them and hide AI.
  assert.equal(await annotations.getAttribute('aria-expanded'), 'true');
  await annotations.click();
  await assistant.click();
  assert.equal(await assistant.getAttribute('aria-expanded'), 'true');
  assert.equal(await annotations.getAttribute('aria-expanded'), 'false');
  await page.reload();
  await page.locator('#tree [role="tree"]').waitFor();
  assert.equal(await assistant.getAttribute('aria-expanded'), 'true');
  assert.equal(await annotations.getAttribute('aria-expanded'), 'false');
  await select(example);
  await open(example);
  assert.equal(await editor.inputValue(), text + ' 快捷键保存。');
  const lastEdit = text + ' 关窗前补写。';
  const backend = await page.evaluate(() => window.phonote.serverStatus());
  await page.locator('#toggle-timeline').click();
  await page.locator('#begin-lecture').click();
  await page.locator('#lecture-pause[aria-label="暂停上课"]').waitFor();
  await editor.fill(lastEdit);
  return { id: tree[0].children.find(node => node.name === example).id, lastEdit, base: backend.base, regionComment, displayId };
}

async function closeWindow(app) {
  await Promise.all([
    app.waitForEvent('close', { timeout: 20000 }),
    app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }),
  ]);
}

async function main() {
  const executablePath = path.resolve(process.argv[2] ||
    path.join(__dirname, '../dist/PhoNote-win32-x64/PhoNote.exe'));
  await fs.access(executablePath);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'phonote-workspace-'));
  const notesDir = path.join(profile, 'notes');
  let app;
  try {
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({
      notesDir, hotkey: 'Control+Shift+F11', aiMode: 'off',
    }));
    const options = { executablePath, args: [`--user-data-dir=${profile}`] };
    app = await electron.launch(options);
    const { id, lastEdit, base, regionComment, displayId } = await checkWorkspace(app, notesDir);
    await closeWindow(app);
    app = null;
    await assert.rejects(fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }),
      'Closing the workspace must also stop its backend');
    app = await electron.launch(options);
    const page = await app.firstWindow();
    await page.locator('#tree [role="tree"]').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-clock'), 'manual');
    const dial = page.locator('#home-clock .dial');
    assert.equal(await dial.getAttribute('aria-valuenow'), '0');
    assert.equal(await page.locator('#study-enabled').isChecked(), false);
    await dial.press('Enter');
    assert.equal(await page.locator('html').getAttribute('data-clock'), 'live');
    assert.equal(await page.evaluate(() => window.phonote.config().then(c => c.captureDisplayId)), displayId);
    const saved = await page.evaluate(id => window.phonote.rest({ method: 'GET', path: '/notes/' + id }), id);
    assert.equal(saved.body_md, lastEdit);
    await page.locator('#live-lecture.paused').waitFor();
    const paused = await page.evaluate(() => window.phonote.rest({ method: 'GET', path: '/lectures/active' }));
    assert.equal(paused.note_id, id);
    assert.equal(paused.status, 'paused', 'A clean shutdown must pause the class immediately');
    const anchor = saved.annotations.find(note => note.body_md === regionComment).anchor;
    assert.equal(anchor.capture_id, saved.images[1].capture_id);
    assert.equal(anchor.type, 'rect');
    [0.42, 0.45, 0.18, 0.13].forEach((value, i) => assert.ok(Math.abs(value - anchor.rect[i]) < 0.015));
    await page.locator('#live-lecture').click();
    await page.locator('#lecture-pause[aria-label="继续上课"]').click();
    await page.locator('#lecture-pause[aria-label="暂停上课"]').waitFor();
    await page.locator('#lecture-end').click();
    await page.locator('#end-confirm').click();
    await page.locator('#begin-lecture').waitFor();
    await page.locator('#toggle-annotations').click();
    await page.locator('#annotations .annotation').filter({ hasText: regionComment }).locator('.annotation-locate').click();
    await page.locator('#board-mark').waitFor();
    const photo = await page.locator('#board-image').boundingBox();
    const mark = await page.locator('#board-mark').boundingBox();
    assert.ok(Math.abs((mark.x - photo.x) / photo.width - anchor.rect[0]) < 0.01);
    assert.ok(Math.abs((mark.y - photo.y) / photo.height - anchor.rect[1]) < 0.01);
    await page.keyboard.press('Escape');
    await closeWindow(app);
    app = null;
    console.log('通过：课程归档、截图顺序、搜索与最近笔记、阅读与专注、保存重开、昼夜圆盘、学习设置、布局、板书缩放及批注定位');
  } finally {
    try {
      if (app) await app.close();
    } finally {
      await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
