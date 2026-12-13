// Print the weather, star field, five lighting studies and the Windows icon with npm run art.
// The slow part (projecting the mountain faces) never runs in the workspace.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

async function print(mark) {
  const width = 2520;
  const height = 960;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let seed = 433;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const field = Float32Array.from({ length: 65536 }, () => random() - 0.5);
  const mix = (a, b, f) => a + (b - a) * f;
  const ease = t => t * t * (3 - 2 * t);
  const clamp = t => Math.max(0, Math.min(1, t));
  const sample = (x, y) => field[(x & 255) + (y & 255) * 256];
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = ease(x - i), v = ease(y - j);
    return mix(mix(sample(i, j), sample(i + 1, j), u), mix(sample(i, j + 1), sample(i + 1, j + 1), u), v);
  }
  // A dry ink edge, by repeatedly folding the low-frequency noise in on itself.
  function rock(x, y, octaves) {
    let n = 0, amp = 1;
    for (let k = 0; k < octaves; k++) {
      n += amp * (0.19 - Math.abs(noise(x, y)));
      const px = x;
      x = 1.87 * x - 0.91 * y + 72;
      y = 0.91 * px + 1.87 * y + 17;
      amp *= 0.57;
    }
    return n;
  }
  const encode = (quality = .89) => canvas.toDataURL('image/webp', quality).split(',')[1];
  const plates = {};
  // A neutral mezzotint plate. The sky beneath it can change continuously.
  const paper = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = rock(x / 390, y / 57 + 0.3 * noise(x / 230, y / 65), 5);
      const v = (random() + random() - 1) * 44 + (c - .05) * 70 + 155 * Math.max(c - .17, 0);
      const i = (x + y * width) * 4;
      paper.data[i] = paper.data[i + 1] = paper.data[i + 2] = 122 + v;
      paper.data[i + 3] = 255;
    }
  }
  ctx.putImageData(paper, 0, 0);
  plates.weather = encode(.84);

  // Stars at several depths, with a thin dust lane across the high pass.
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 4700; i++) {
    const x = random() * width;
    const y = i < 2300 ? random() * 740 : (2020 - x) * .63 + (random() + random() - 1) * 290;
    const r = .46 + 1.65 * random() ** 8;
    ctx.fillStyle = i % 9 === 0 ? '#ffcb90' : '#d6ebff';
    ctx.globalAlpha = .2 + .8 * random();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    if (r > 1.92 && i % 4 === 0) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 10);
      glow.addColorStop(0, '#fff');
      glow.addColorStop(.15, '#c3e0ff82');
      glow.addColorStop(1, '#7cacf600');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 22, y - 22, 44, 44);
      ctx.globalAlpha *= .68;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - .6, y - 9, 1.2, 18);
      ctx.fillRect(x - 6, y - .5, 12, 1);
    }
  }
  ctx.globalAlpha = 1;
  plates.stars = encode(.94);

  // Project the same peaks only once. Store the slope and depth per pixel
  // so the light can strike opposite faces at sunrise and at sunset.
  const sx = 1810;
  const terrain = new Uint8Array(width * height);
  const normal = new Float32Array(terrain.length);
  const depth = new Uint16Array(terrain.length);
  function ridge(layer, points, rough) {
    const line = new Float32Array(width);
    const zmin = new Int32Array(width).fill(height);
    const salt = layer * 21;
    for (let z = 0; z < 290; z++) {
      let p = 1;
      for (let x = 0; x < width; x++) {
        const drift = (x - sx) * 0.00042;
        const t = Math.max(0, Math.min(width, x - drift * z));
        while (points[p][0] < t) p++;
        const [ax, ay] = points[p - 1], [bx, by] = points[p];
        const base = mix(ay, by, (t - ax) / (bx - ax));
        const n = rock(t / 154 + salt, z / 236 + salt, 7);
        const h = base + z * 1.37 - rough * n;
        const y = Math.round(h);
        if (z > 0) {
          const slope = h - line[Math.max(0, x - 1)];
          const first = Math.min(zmin[x], y);
          const last = Math.min(height - 1, Math.max(zmin[x], y));
          for (let py = first; py <= last; py++) {
            const i = py * width + x;
            terrain[i] = layer;
            normal[i] = slope;
            depth[i] = z;
          }
        }
        line[x] = h;
        zmin[x] = y;
      }
    }
  }
  ridge(1, [[0,410],[810,440],[1140,490],[1520,541],[1590,510],[1820,573],[2030,492],[2130,505],[2520,420]], 119);
  ridge(2, [[0,491],[720,418],[1160,582],[1390,448],[1580,615],[1730,597],[1940,670],[2210,478],[2520,440]], 165);
  ridge(3, [[0,420],[660,641],[1220,607],[1480,686],[1610,668],[1780,725],[2020,561],[2210,350],[2270,369],[2340,301],[2520,419]], 187);
  ridge(4, [[0,290],[370,388],[480,303],[860,499],[960,443],[1300,635],[1420,658],[1820,799],[2130,731],[2520,632]], 191);
  ridge(5, [[0,439],[530,569],[740,661],[1010,782],[1430,892],[1690,817],[1930,711],[2130,697],[2350,520],[2520,481]], 111);
  ridge(6, [[0,447],[730,673],[870,690],[1440,853],[1790,928],[2080,838],[2520,645]], 68);

  // Deep shadow and direct light are selected independently for every ridge.
  // Use the same grain in every print so dragging does not make it shimmer.
  const grain = Float32Array.from(terrain, () => random() + random() - 1);
  function expose(name, lightX, colors, contrast) {
    const palette = colors.map(pair => pair.split(' ').map(s => s.match(/../g).map(v => parseInt(v, 16))));
    const image = ctx.createImageData(width, height);
    for (let i = 0; i < terrain.length; i++) {
      if (!terrain[i]) continue;
      const [shade, rim] = palette[terrain[i] - 1];
      const z = depth[i];
      const direction = Math.max(-1, Math.min(1, (i % width - lightX) / 150));
      const lit = clamp((normal[i] * direction - .27) * .58) * clamp(1.3 - z / 138);
      const tint = Math.min(1, lit + .21 * z / 260 + .05);
      const dot = contrast * grain[i] * Math.min(1, (shade[0] + 20) / 90);
      for (let k = 0; k < 3; k++) image.data[4 * i + k] = mix(shade[k], rim[k], tint) + dot;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    if (name === 'night' || name === 'twilight') {
      seed = 927;
      for (const [cx, cy, size] of [[1210, 655, 85], [1500, 677, 64], [1950, 681, 73], [2250, 565, 46]]) {
        for (let n = 0; n < 39; n++) {
          const x = cx + (random() + random() - 1) * size * 1.55;
          const y = cy + (random() - .5) * 14 + Math.sin(x / 28) * 9 - (x - cx) * .27;
          if (!terrain[Math.floor(x) + Math.floor(y) * width]) continue;
          const r = random() * 2.1 + .4;
          ctx.globalAlpha = (.38 + random() * .62) * (name === 'night' ? 1 : .45);
          ctx.fillStyle = '#ffad53';
          ctx.shadowColor = '#ff9c35';
          ctx.shadowBlur = 7;
          ctx.fillRect(x, y, r * 1.4, r);
        }
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }
    plates[name] = encode();
  }
  expose('night', 1840, ['435976 9cb3ca', '293e61 758dac', '1a2a48 566c91', '111d32 344761', '101726 2b384f', '10131c 172436'], 17);
  expose('twilight', 1810, ['a47475 f6b78c', '724e62 db9275', '47394c a46a64', '272739 63454e', '1b1d29 44333b', '14151d 251e2c'], 23);
  expose('dawn', 1580, ['d59472 ffe1a8', 'a36561 feb87c', '613f4e eb9062', '352634 995244', '211d2a 5b3b3d', '16161d 32242a'], 36);
  expose('day', 1760, ['88a7b3 f5f4e5', '5f808f c8dbe0', '38576a 96afbb', '253644 657c84', '182732 405763', '151b23 27323b'], 30);
  expose('mountains', 1980, ['da6438 ffa351', 'a2422f ef8642', '5c2a2a d4572c', '2f1d20 913b26', '1f181b 4c2520', '131314 1c1618'], 38);

  const source = new Image();
  source.src = mark;
  await source.decode();
  const icons = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    canvas.width = canvas.height = size;
    ctx.fillStyle = '#1c1b1a';
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, size * .22);
    ctx.fill();
    ctx.drawImage(source, size * .09, size * .09, size * .82, size * .82);
    icons.push({ size, data: canvas.toDataURL().split(',')[1] });
  }
  return { plates, icons };
}

function writeIcon(icons) {
  const header = Buffer.alloc(6 + icons.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(icons.length, 4);
  let offset = header.length;
  const files = icons.map(({ size, data }, index) => {
    const png = Buffer.from(data, 'base64');
    const entry = 6 + 16 * index;
    header[entry] = header[entry + 1] = size % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
    return png;
  });
  fs.writeFileSync(path.join(__dirname, '../build/icon.ico'), Buffer.concat([header, ...files]));
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  const folder = path.join(__dirname, '../renderer/assets');
  const mark = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(folder, 'mark.svg'), 'base64');
  await window.loadURL('about:blank');
  const art = await window.webContents.executeJavaScript('(' + print.toString() + ')(' + JSON.stringify(mark) + ')');
  for (const [name, data] of Object.entries(art.plates)) {
    fs.writeFileSync(path.join(folder, name + '.webp'), Buffer.from(data, 'base64'));
  }
  writeIcon(art.icons);
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
