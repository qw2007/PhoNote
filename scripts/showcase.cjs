'use strict';

// Produce the README from a disposable, populated copy of the Windows app.
// All classroom material is drawn locally. No live desktop capture or AI call.
const { _electron: electron } = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const title = '第 2 讲 · 导数的几何意义';

async function seedCourse({ title, notesDir }) {
  const bridge = window.phonote;
  if ((await bridge.config()).notesDir !== notesDir) throw new Error('Expected an isolated sample library');
  const post = (path, body) => bridge.rest({ method: 'POST', path, body });
  const add = (kind, name, parent_id) => post('/nodes', { kind, name, parent_id });
  const math = await add('folder', '高等数学');
  await add('note', '第 1 讲 · 极限与连续', math.id);

  // Four 16:9 lecture frames. For f(x)=x², the secant through 1 and 1+h
  // has slope 2+h; the tangent at x=a has slope 2a.
  const slides = [
    ['割线的斜率', '取第二点的横坐标 1 + h', 'Δy / Δx = 2 + h', '推导条件     h ≠ 0', '#163c3a', '#f8f3e6', '#a4dfc8', '#ffb76a'],
    ['一点处的切线', '切点 P (1, 1)', 'y = 2x − 1', '斜率     k = 2', '#f5efe2', '#222b32', '#216464', '#c44f24'],
    ['局部线性近似', '观察 x = 1 附近的增量', 'Δy ≈ 2 Δx', '切线近似', '#dfeaf2', '#233846', '#256f86', '#d66035'],
    ['练习  ·  求切线', '切点 Q (2, 4)', 'f(x) = x²', '试着写出切线方程', '#f5e2c8', '#473025', '#99421b', '#1a705c'],
  ];
  const captures = [];
  for (const [i, [name, caption, formula, key, paper, ink, accent, pencil]] of slides.entries()) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 1280, 720);
    function label(text, x, y, size, color, weight = 500) {
      ctx.fillStyle = color;
      ctx.font = weight + ' ' + size + 'px "Segoe UI", "Microsoft YaHei UI", sans-serif';
      ctx.fillText(text, x, y);
    }
    function line(x1, y1, x2, y2, color, width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    label('高等数学     /     微分学', 60, 78, 35, accent, 600);
    label('0' + (i + 1), 1168, 78, 38, accent, 600);
    line(60, 119, 1220, 119, accent + '77', 2);
    label(name, 60, 255, 76, ink, 700);
    label(caption, 64, 356, 39, ink);
    label(formula, 64, 472, 63, pencil, 600);
    label(key, 66, 615, 42, accent, 600);
    const px = x => 858 + x * 143;
    const py = y => 559 - y * 76;
    for (let n = -1; n <= 2; n++) line(px(n), py(-1), px(n), py(5), accent + '25', 2);
    for (let n = -1; n <= 5; n++) line(px(-1), py(n), px(2.5), py(n), accent + '25', 2);
    line(px(-1.15), py(0), px(2.5), py(0), ink + '99', 3);
    line(px(0), py(-1), px(0), py(5.1), ink + '99', 3);
    ctx.beginPath();
    for (let v = -110; v <= 225; v++) ctx.lineTo(px(v / 100), py((v / 100) ** 2));
    ctx.lineWidth = 9;
    ctx.strokeStyle = accent;
    ctx.stroke();
    const slope = [2.8, 2, 2, 4][i], intercept = [-1.8, -1, -1, -4][i];
    const start = (-1 - intercept) / slope;
    line(px(start), py(-1), px(2.27), py(2.27 * slope + intercept), pencil, 7);
    for (const x of i === 0 ? [1, 1.8] : [i === 3 ? 2 : 1]) {
      ctx.beginPath();
      ctx.arc(px(x), py(x * x), 12, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    }
    const capture = await post('/captures', {
      image_b64: canvas.toDataURL().split(',')[1], width: canvas.width, height: canvas.height, source: 'shell',
    });
    captures.push(capture.capture_id);
  }
  const note = await post('/notes', {
    parent_id: math.id, capture_ids: captures.slice(0, 2), title,
    body_md: [
      '## 从割线到切线',
      '固定曲线上的点 **P (1, 1)**，让第二个点 Q 沿着曲线向 P 靠近。割线逐渐转向切线，斜率的极限就是这一点的导数。',
      '',
      '## 例题 · 求抛物线在 P 点的切线',
      '取 f(x) = x²，横坐标的增量为 h。由左、右两侧分别逼近，观察斜率的变化。',
      '',
      '1. 写出差商    Δy / Δx = ((1 + h)² − 1) / h',
      '2. 展开并约分，得到 2 + h。令 h 趋于 0，得到 f′(1) = 2。',
      '3. 代入点斜式，得到切线方程 **y = 2x − 1**。',
      '',
      '> 回看 18:42　先约去 h，再取极限。直接代入 h = 0 会得到 0/0。',
      '',
      '## 课后自测',
      '把切点换成 Q (2, 4)，试着独立写出切线方程。',
    ].join('\n'),
  });
  await add('note', '第 3 讲 · 微分与近似', math.id);
  for (const [course, lesson] of [['线性代数', '矩阵与线性变换'], ['大学物理', '简谐运动与相位'], ['数据结构', '二叉树的遍历']]) {
    const folder = await add('folder', course);
    await add('note', lesson, folder.id);
  }
  const annotations = '/notes/' + note.id + '/annotations';
  await post(annotations, { kind: 'image', anchor: { type: 'rect', capture_id: captures[0],
    rect: [0.035, 0.765, 0.30, 0.123] }, color: 'yellow', body_md: '为什么可以约去 h？点这里回看板书。' });
  await post(annotations, { kind: 'note', color: 'blue', body_md: '复习时，把切点换成 (2, 4) 再算一遍。' });
}

async function withDemo(run, executable = process.argv[2] || 'dist/PhoNote-win32-x64/PhoNote.exe') {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'phonote-showcase-'));
  const notesDir = path.join(profile, 'notes');
  let app;
  try {
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ notesDir, aiMode: 'deepseek-web', hotkey: 'Control+Alt+P' }));
    app = await electron.launch({ executablePath: path.resolve(executable), args: ['--user-data-dir=' + profile] });
    const page = await app.firstWindow();
    await page.locator('[role=tree]').waitFor();
    const cdp = await page.context().newCDPSession(page);
    async function resize(width, height, deviceScaleFactor) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height]);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    }
    async function seed() {
      await page.evaluate(seedCourse, { title, notesDir });
      await page.reload();
      await page.locator('#buffer img').nth(1).waitFor();
    }
    await run({ page, resize, seed, cdp, title });
  } finally {
    if (app) await app.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

async function captureDaylight(page) {
  const dial = page.locator('#home-clock .dial');
  const bounds = await dial.boundingBox();
  const hero = await page.locator('.welcome').boundingBox();
  const side = Math.floor(hero.height);
  const clip = { x: Math.round(bounds.x + (bounds.width - side) / 2), y: Math.ceil(hero.y), width: side, height: side };
  async function select(minute) {
    const alpha = minute * Math.PI / 720;
    const x = bounds.x + bounds.width * (.5 - Math.sin(alpha) * .428);
    const y = bounds.y + bounds.height * (.5 + Math.cos(alpha) * .428);
    await page.mouse.click(x, y);
    await page.mouse.move(6, 12);
    assert.equal(await dial.getAttribute('aria-valuenow'), String(minute));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  // Four unaltered crops of the actual timepiece, with the browser doing
  // the export so the showcase has no dependency on an image utility.
  const crops = [];
  for (const minute of [385, 720, 1050, 1350]) {
    await select(minute);
    crops.push((await page.screenshot({ clip, scale: 'css' })).toString('base64'));
  }
  const strip = await page.evaluate(async crops => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    for (const [index, data] of crops.entries()) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      if (index === 0) {
        canvas.width = image.width * crops.length;
        canvas.height = image.height;
      }
      ctx.drawImage(image, image.width * index, 0);
    }
    return canvas.toDataURL('image/webp', .95).split(',')[1];
  }, crops);
  await fs.writeFile(path.join(__dirname, '../docs/images/daylight.webp'), Buffer.from(strip, 'base64'));
  await select(1050);
}

async function showcase({ page, resize, seed }) {
  await resize(1440, 950, 1.5);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const shot = async name => {
    await page.mouse.move(6, 12);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter(img => img.src).map(img => img.decode()));
    });
    await page.screenshot({ path: path.join(__dirname, '../docs/images/', name + '.png') });
  };
  await shot('sunprint-home');
  await captureDaylight(page);
  await seed();
  await page.getByTitle(title, { exact: true }).click();
  await page.locator('.capture-preview').nth(1).waitFor();
  await page.locator('#read').click();
  await page.locator('#reader blockquote').waitFor();
  await shot('course-workspace');
  await page.locator('#toggle-annotations').click();
  await page.locator('#toggle-discuss').click();
  await page.locator('#discuss-input').fill('为什么要先求割线的斜率，再让两个点靠近？');
  await page.locator('#note-images input').first().check();
  await page.locator('#context-text').selectOption('full');
  assert.match(await page.locator('#context-count').textContent(), /1 张/);
  assert.equal((await page.locator('#context-count').textContent()).split(' · ')[0], await page.locator('#word-count').textContent());
  await shot('course-review');
  await page.locator('.annotation-locate').first().click();
  await page.locator('#board-mark').waitFor();
  await shot('board-annotation');
}

if (require.main === module) withDemo(showcase).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { withDemo };
