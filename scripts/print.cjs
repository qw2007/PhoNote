// Re-print the two original scenery plates and the Windows icon with npm run art.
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
  function grain(amount) {
    const img = ctx.getImageData(0, 0, width, height);
    const rgba = img.data;
    for (let i = 0; i < rgba.length; i += 4) {
      if (!rgba[i + 3]) continue;
      const dot = (random() + random() - 1) * amount * Math.min(1, (rgba[i] + 18) / 100);
      for (let c = 0; c < 3; c++) rgba[i + c] += dot;
    }
    ctx.putImageData(img, 0, 0);
  }
  const sx = 1810, sy = 432, r = 284;
  const sky = ctx.createRadialGradient(sx, 635, 70, sx, 635, 1430);
  for (const [t, color] of [[0, '#ffcd87'], [0.27, '#ff9561'], [0.48, '#e26039'], [0.72, '#8d3930'], [1, '#341e23']]) {
    sky.addColorStop(t, color);
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const dusk = ctx.createLinearGradient(0, 0, 0, 610);
  dusk.addColorStop(0, '#221a27bd');
  dusk.addColorStop(0.7, '#74351a00');
  dusk.addColorStop(1, '#ffe19c42');
  ctx.fillStyle = dusk;
  ctx.fillRect(0, 0, width, height);
  const clouds = ctx.getImageData(0, 0, width, height);
  for (let y = 0; y < 740; y++) {
    for (let x = 0; x < width; x++) {
      const c = rock(x / 390, y / 57 + 0.3 * noise(x / 230, y / 65), 5);
      const v = c * 27 + 50 * Math.max(c - 0.18, 0);
      const i = (x + y * width) * 4;
      for (let k = 0; k < 3; k++) clouds.data[i + k] += v;
    }
  }
  ctx.putImageData(clouds, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.clip();
  const light = ctx.createLinearGradient(0, sy - r, 0, sy + r);
  light.addColorStop(0, '#fff5c2');
  light.addColorStop(0.6, '#ffe29b');
  light.addColorStop(1, '#ffb669');
  ctx.fillStyle = light;
  ctx.fillRect(sx - r, sy - r, r * 2, r);
  for (let i = 0; i < 10; i++) {
    ctx.fillRect(sx - r, sy + i * 34 + 3 + i * 1.2, r * 2, 31 - i * 1.2);
  }
  ctx.restore();
  // A loose flock over the pass.
  ctx.fillStyle = '#392125';
  for (const [x, y, s, a] of [[1320, 310, 1.2, -.22], [1374, 295, 0.72, .1], [1415, 248, .92, .3], [1265, 274, .66, -.3], [1472, 276, .55, .42]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.rotate(a);
    ctx.fill(new Path2D('M-18 -7 Q-4 -6 0 0 Q8 -8 20 -7 Q7 -5 1 5 L-1 5 Q-6 -3 -18 -7'));
    ctx.restore();
  }
  grain(32);
  const encode = () => canvas.toDataURL('image/webp', 0.91).split(',')[1];
  const sun = encode();
  ctx.clearRect(0, 0, width, height);

  // Each profile is a hand-drawn skyline. Sweep it towards the viewer, shading
  // steep facets with the angle of their normals to the setting sun.
  const ridges = ctx.createImageData(width, height);
  function ridge(layer, points, shade, rim, rough) {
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
          const slope = (h - line[x - 1]) * (x < sx ? -1 : 1);
          const lit = clamp((slope - 0.27) * 0.58) * clamp(1.3 - z / 138);
          const haze = 0.21 * z / 260;
          const tint = Math.min(1, lit + haze + 0.05);
          const first = Math.min(zmin[x], y);
          const last = Math.min(height - 1, Math.max(zmin[x], y));
          for (let py = first; py <= last; py++) {
            const i = (py * width + x) * 4;
            for (let k = 0; k < 3; k++) ridges.data[i + k] = mix(shade[k], rim[k], tint);
            ridges.data[i + 3] = 255;
          }
        }
        line[x] = h;
        zmin[x] = y;
      }
    }
  }
  ridge(1, [[0,410],[810,440],[1140,490],[1520,541],[1590,510],[1820,573],[2030,492],[2130,505],[2520,420]], [218,100,56], [255,163,81], 119);
  ridge(2, [[0,491],[720,418],[1160,582],[1390,448],[1580,615],[1730,597],[1940,670],[2210,478],[2520,440]], [162,66,47], [239,134,66], 165);
  ridge(3, [[0,420],[660,641],[1220,607],[1480,686],[1610,668],[1780,725],[2020,561],[2210,350],[2270,369],[2340,301],[2520,419]], [92,42,42], [212,87,44], 187);
  ridge(4, [[0,290],[370,388],[480,303],[860,499],[960,443],[1300,635],[1420,658],[1820,799],[2130,731],[2520,632]], [47,29,32], [145,59,38], 191);
  ridge(5, [[0,439],[530,569],[740,661],[1010,782],[1430,892],[1690,817],[1930,711],[2130,697],[2350,520],[2520,481]], [31,24,27], [76,37,32], 111);
  ridge(6, [[0,447],[730,673],[870,690],[1440,853],[1790,928],[2080,838],[2520,645]], [19,19,20], [28,22,24], 68);
  ctx.putImageData(ridges, 0, 0);
  grain(38);
  const mountains = encode();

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
  return { sun, mountains, icons };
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
  for (const name of ['sun', 'mountains']) {
    fs.writeFileSync(path.join(folder, name + '.webp'), Buffer.from(art[name], 'base64'));
  }
  writeIcon(art.icons);
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
