'use strict';

// A real OpenAI-compatible vision model in a disposable, loopback-only process.
// No account, existing settings, user library, desktop capture or provider key.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { withDemo } = require('./showcase.cjs');

async function localPort() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  socket.close();
  await once(socket, 'close');
  return port;
}

async function checkVision({ page, notesDir }, base, key) {
  const config = await page.evaluate(() => window.phonote.config());
  assert.equal(config.notesDir, notesDir);
  assert.ok(config.bundleBackend && !config.lanAccess && !config.aiProfiles.openai.hasKey);
  await page.locator('#settings').click();
  await page.locator('[data-section=models]').click();
  await page.locator('#cfg-ai-mode').selectOption('openai');
  await page.locator('#cfg-ai-base').fill(base + '/v1');
  await page.locator('#cfg-ai-model').fill('Qwen3-VL-2B-Instruct');
  await page.locator('#cfg-ai-key').fill(key);
  await page.locator('#cfg-ai-test').click();
  await page.locator('#cfg-ai-test:enabled').waitFor({ timeout: 110000 });
  const status = await page.locator('#cfg-ai-result').innerText();
  assert.match(status, /文字 · 通过/);
  assert.match(status, /看图 · 通过/);
  console.log('Settings passed with real inference: text and red/blue/green PNG.');

  // Read an image-only value through the actual note discussion route.
  for (const mediaType of ['image/png', 'image/webp']) {
    const result = await page.evaluate(readSlide, mediaType === 'image/png');
    assert.deepEqual(result, { mediaType, digits: '4827', body: '保留正文', edits: 0 });
    console.log('Note chat passed:', mediaType, 'digits recognized, original Markdown unchanged.');
  }

  async function readSlide(keepOriginal) {
    const post = (path, body) => window.phonote.rest({ method: 'POST', path, body });
    const canvas = document.createElement('canvas');
    canvas.width = 448;
    canvas.height = 224;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 110px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('4827', 224, 150);
    const slide = await post('/captures', {
      image_b64: canvas.toDataURL().split(',')[1], width: 448, height: 224, source: 'shell',
      keep_original: keepOriginal,
    });
    const note = await post('/notes', {
      parent_id: null, title: '黑板练习', capture_ids: [slide.capture_id], body_md: '保留正文',
    });
    const target = '/notes/' + note.id;
    const reply = await post(target + '/chat', {
      message: '图片里写了哪四个数字？summary 只写这四个阿拉伯数字，edits 为空数组。',
      context: { text: '', capture_ids: [slide.capture_id] },
    });
    const saved = await window.phonote.rest({ method: 'GET', path: target });
    return { mediaType: slide.media_type, digits: reply.summary.trim(), body: saved.body_md, edits: reply.edits.length };
  }
}

async function main() {
  const args = process.argv.slice(2).map(file => path.resolve(file));
  if (args.length !== 4) throw Error('Pass PhoNote.exe, llama-server.exe, model.gguf and mmproj.gguf');
  await Promise.all(args.map(file => fs.access(file)));
  const [client, server, model, projector] = args;
  const port = await localPort();
  const base = 'http://127.0.0.1:' + port;
  const key = randomBytes(32).toString('hex');
  const temp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(temp, 'phonote-vision-'));
  const keyFile = path.join(dir, 'key');
  let child;
  try {
    await fs.writeFile(keyFile, key, { mode: 0o600 });
    child = spawn(server, [
      '--host', '127.0.0.1', '--port', String(port), '--api-key-file', keyFile, '--no-ui',
      '--model', model, '--mmproj', projector, '--alias', 'Qwen3-VL-2B-Instruct',
      '--threads', '4', '--ctx-size', '8192', '--parallel', '2', '--n-gpu-layers', '0',
    ], { cwd: dir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.on('data', chunk => {
      for (const line of String(chunk).split('\n')) {
        if (/failed to decode|ffprobe failed|failed to start ffmpeg|video is not supported/i.test(line)) {
          console.error(line.slice(0, 180));
        }
      }
    });
    await once(child, 'spawn');
    const deadline = Date.now() + 90000;
    while (true) {
      if (child.exitCode !== null || Date.now() > deadline) throw Error('Local vision model did not start');
      const health = await fetch(base + '/health', {
        signal: AbortSignal.timeout(2000), redirect: 'error',
      }).catch(() => null);
      if (health?.ok && (await health.json()).status === 'ok') break;
      await delay(500);
    }
    await withDemo(demo => checkVision(demo, base, key), client);
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'close');
      child.kill();
      await stopped;
    }
    // FFmpeg may leave a cache file behind in the server working directory.
    const target = await fs.realpath(dir);
    assert.equal(path.dirname(target), temp);
    assert.equal(target, dir);
    assert.ok(path.basename(target).startsWith('phonote-vision-'));
    await fs.rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
