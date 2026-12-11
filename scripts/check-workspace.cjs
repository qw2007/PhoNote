'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

async function checkWorkspace(app, notesDir) {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator('#tree [role="tree"]').waitFor();
  const config = await page.evaluate(() => window.phonote.config());
  assert.equal(config.notesDir, notesDir);

  // Supply a synthetic slide to the actual capture API, keeping the user's screen private.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    await window.phonote.rest({ method: 'POST', path: '/captures', body: {
      image_b64: canvas.toDataURL().split(',')[1], width: 8, height: 8, source: 'shell',
    } });
  });
  await page.reload();
  await page.locator('#buffer .tile').waitFor();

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
  await page.locator('#buffer .tile').press('Space');
  await page.locator('#title').fill(example);
  await page.locator('#compose').click();
  await open(example);
  await page.locator('#note-images img').waitFor();
  const tree = await page.evaluate(() => window.phonote.rest({ method: 'GET', path: '/tree' }));
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, course);
  assert.deepEqual(tree[0].children.map(node => node.name).sort(), [draft, example].sort());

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
  await page.locator('#annotation-form button').click();
  await page.locator('#annotations').getByText('课后复习', { exact: true }).waitFor();
  assert.equal(await editor.inputValue(), text + ' 批注前补写。');

  await editor.fill(text + ' 快捷键保存。');
  await editor.press('Control+s');
  await page.locator('#editor-save-state').filter({ hasText: '已保存' }).waitFor();
  await assistant.click();
  await annotations.click();
  await page.reload();
  await page.locator('#tree [role="tree"]').waitFor();
  assert.equal(await assistant.getAttribute('aria-expanded'), 'true');
  assert.equal(await annotations.getAttribute('aria-expanded'), 'false');
  await select(example);
  await open(example);
  assert.equal(await editor.inputValue(), text + ' 快捷键保存。');
  const lastEdit = text + ' 关窗前补写。';
  const backend = await page.evaluate(() => window.phonote.serverStatus());
  await editor.fill(lastEdit);
  return { id: tree[0].children.find(node => node.name === example).id, lastEdit, base: backend.base };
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
    const { id, lastEdit, base } = await checkWorkspace(app, notesDir);
    await closeWindow(app);
    app = null;
    await assert.rejects(fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }),
      'Closing the workspace must also stop its backend');
    app = await electron.launch(options);
    const page = await app.firstWindow();
    await page.locator('#tree [role="tree"]').waitFor();
    const saved = await page.evaluate(id => window.phonote.rest({ method: 'GET', path: '/notes/' + id }), id);
    assert.equal(saved.body_md, lastEdit);
    await closeWindow(app);
    app = null;
    console.log('通过：课程归档、截图成笔记、切换保存、批注、Ctrl+S、面板偏好、关闭并重开');
  } finally {
    try {
      if (app) await app.close();
    } finally {
      await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
