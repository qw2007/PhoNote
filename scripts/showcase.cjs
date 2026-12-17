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
  const first = await add('note', '第 1 讲 · 极限与连续', math.id);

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
  const third = await add('note', '第 3 讲 · 微分与近似', math.id);
  for (const [course, lesson] of [['线性代数', '矩阵与线性变换'], ['大学物理', '简谐运动与相位'], ['数据结构', '二叉树的遍历']]) {
    const folder = await add('folder', course);
    await add('note', lesson, folder.id);
  }
  const annotations = '/notes/' + note.id + '/annotations';
  await post(annotations, { kind: 'image', anchor: { type: 'rect', capture_id: captures[0],
    rect: [0.035, 0.765, 0.30, 0.123] }, color: 'yellow', body_md: '为什么可以约去 h？点这里回看板书。' });
  await post(annotations, { kind: 'note', color: 'blue', body_md: '复习时，把切点换成 (2, 4) 再算一遍。' });
  return { recent: [note.id, third.id, first.id], captures };
}

async function withDemo(run, executable = process.argv[2] || 'dist/PhoNote-win32-x64/PhoNote.exe') {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'phonote-showcase-'));
  const notesDir = path.join(profile, 'notes');
  let app;
  try {
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ notesDir, aiMode: 'deepseek-web', hotkey: 'Control+Alt+P' }));
    let page, cdp;
    async function restart(program = executable) {
      if (app) await app.close();
      app = await electron.launch({ executablePath: path.resolve(program), args: ['--user-data-dir=' + profile] });
      page = await app.firstWindow();
      await page.locator('[role=tree]').waitFor();
      cdp = await page.context().newCDPSession(page);
      return page;
    }
    await restart();
    async function resize(width, height, deviceScaleFactor) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height]);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    }
    let sample;
    async function seed() {
      sample = await page.evaluate(seedCourse, { title, notesDir });
      await page.reload();
      await page.locator('#buffer img').nth(1).waitFor();
    }
    const seedLecture = () => demoLecture(page, notesDir, sample);
    await run({ page, resize, seed, cdp, title, app, seedLecture, restart, notesDir });
  } finally {
    if (app) await app.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

// Optional, fictional 42-minute lesson for the README and screen recording.
// The path comes only from the mkdtemp profile above. Normal desktop tests
// use seed() without the demo clock or sample study totals.
async function demoLecture(page, notesDir, sample) {
  assert.ok(sample, 'Seed the disposable course before adding a sample lecture');
  const { id, events } = await page.evaluate(async ({ notesDir, recent, captures }) => {
    if ((await window.phonote.config()).notesDir !== notesDir) throw Error('Refusing to populate a real library');
    const send = (method, path, body) => window.phonote.rest({ method, path, body });
    const note = '/notes/' + recent[0];
    await send('PUT', '/notes/' + recent[1] + '/images', { expected_capture_ids: [], capture_ids: [captures[2]] });
    const lecture = await send('POST', note + '/lectures');
    const path = '/lectures/' + lecture.id;
    const text = (await send('GET', note)).body_md;
    const link = (await send('GET', path)).can_review_passages;
    const record = (body, quote) => {
      const at = text.indexOf(quote);
      if (link && at >= 0) body.passage = passageAt(text, at);
      return send('POST', path + '/events', body);
    };
    await record({ kind: 'capture', capture_id: captures[0] }, '从割线到切线');
    await record({ kind: 'mark', label: '让点 Q 沿曲线向 P 靠近' }, '写出差商');
    await record({ kind: 'question', label: '为什么不能直接代入 h = 0？' }, '回看 18:42');
    await record({ kind: 'capture', capture_id: captures[1] }, '代入点斜式');
    await send('POST', note + '/annotations', { kind: 'note', color: 'yellow', body_md: '先约去 h，再取极限。' });
    await record({ kind: 'mark', label: '试着求点 (2, 4) 处的切线方程' }, '课后自测');
    await send('POST', path + '/end');
    const days = Object.keys(Daylight.studyWeek(new Date(), {}, 0));
    const minutes = [46, 78, 0, 52, 114, 72, 95];
    const week = Object.fromEntries(days.map((day, i) => [day, minutes[i] * 60000]));
    localStorage.setItem('phonote.study.week', JSON.stringify(week));
    localStorage.setItem('phonote.study.today', JSON.stringify({ date: days[6], ms: week[days[6]] }));
    localStorage.setItem('phonote.daylight', '1050');
    localStorage.setItem('phonote.recent', JSON.stringify(recent));
    for (const id of ['pane-discuss', 'annotation-sidebar']) rememberLayout(id, false);
    return send('GET', path);
  }, { ...sample, notesDir });
  const seconds = [198, 585, 1122, 1330, 1590, 2357];
  assert.equal(events.length, seconds.length);
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(notesDir, 'phonote.db'));
  try {
    db.exec('PRAGMA busy_timeout = 3000; BEGIN IMMEDIATE');
    const shift = db.prepare('UPDATE lecture_events SET offset_ms=? WHERE id=? AND lecture_id=?');
    events.forEach((event, i) => shift.run(seconds[i] * 1000, event.id, id));
    const duration = 2538000;
    db.prepare("UPDATE lectures SET started_at=?, elapsed_ms=? WHERE id=? AND status='ended'")
      .run(new Date(Date.now() - duration).toISOString(), duration, id);
    db.exec('COMMIT');
  } finally { db.close(); }
  await page.reload();
  await page.locator('#lecture-recap').waitFor();
  await page.locator('#return-list img[src]').nth(1).waitFor();
  assert.equal(await page.locator('#recap-time').innerText(), '42:18');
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

async function reviewScreens(page, resize) {
  await resize(1366, 768, 1);
  await page.evaluate(() => localStorage.setItem('phonote.daylight', '1050'));
  await page.reload();
  const shot = async name => {
    await page.mouse.move(6, 12);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await document.getElementById('review-image').decode();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.screenshot({ path: path.join(__dirname, '../docs/images/', name + '.png'), scale: 'css' });
  };
  await page.locator('#try-course').click();
  await page.locator('#review-image[data-capture]').waitFor();
  await page.locator('#reader .katex-display').first().waitFor();
  await shot('example-class');
  await page.locator('#reading-style').click();
  await page.locator('#tone-paper').click();
  await page.mouse.click(8, 175);
  await shot('paper-review');
  await page.locator('#reading-style').click();
  await page.locator('#tone-dark').click();
  await page.keyboard.press('Escape');
  await page.locator('#review-close').click();
}

async function showcase({ page, resize, seed, seedLecture }) {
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
  if (process.argv.includes('--review-only')) {
    await reviewScreens(page, resize);
    await seed();
    await seedLecture();
    await page.locator('#resume-question').click();
    await page.locator('#review-image[data-capture]').waitFor();
    await shot('lecture-review');
    return;
  }
  await shot('sunprint-home');
  await captureDaylight(page);
  await reviewScreens(page, resize);
  await resize(1440, 950, 1.5);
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
  await page.locator('#board-close').click();
  await page.locator('#home').click();
  await page.locator('#note-empty').waitFor();
  await seedLecture();
  await page.locator('#resume-question').waitFor();
  await shot('study-workbench');
  await page.locator('#resume-question').click();
  await page.locator('#review-image[data-capture]').waitFor();
  await shot('lecture-review');
  await page.locator('#review-expand').click();
  await page.locator('#board-actions').waitFor();
  assert.match(await page.locator('#board-title').innerText(), /18:42.*h = 0/);
  await shot('lecture-question');
  await page.locator('#board-ask').click();
  await page.locator('#discuss-input:focus').waitFor();
  await page.locator('.attachment-preview img').waitFor();
  assert.equal(await page.locator('#context-text').inputValue(), 'none');
  assert.equal(await page.locator('#note-images input:checked').count(), 1);
  await shot('lecture-discuss');
  await page.locator('#toggle-timeline').click();
  await page.locator('#timeline-events [data-kind=capture] img[src]').nth(1).waitFor();
  await page.locator('#reader blockquote').waitFor();
  await page.locator('.event-row.current[data-kind=question]').waitFor();
  await shot('lecture-timeline');
}

function runLectureDemo(run) {
  // Node 22.12 ships node:sqlite behind a flag. Only the commands that
  // set up a fictional clock need this module, never the desktop client.
  const flag = '--experimental-sqlite';
  if (!require('node:module').isBuiltin('node:sqlite') && !process.execArgv.includes(flag)) {
    const { spawnSync } = require('node:child_process');
    const result = spawnSync(process.execPath, [flag, ...process.argv.slice(1)], { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }
  withDemo(run).catch(error => { console.error(error); process.exitCode = 1; });
}

if (require.main === module) runLectureDemo(showcase);
module.exports = { withDemo, runLectureDemo };
