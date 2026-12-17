'use strict';

// Ship the browser renderer and WOFF2 faces only. Both Windows packages
// read from renderer/assets, just like a development run.
const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const dist = path.dirname(require.resolve('katex'));
const assets = path.join(__dirname, '..', 'renderer', 'assets', 'katex');
mkdirSync(path.join(assets, 'fonts'), { recursive: true });
for (const name of ['katex.min.js', '../LICENSE']) {
  copyFileSync(path.join(dist, name), path.join(assets, path.basename(name)));
}
const styles = readFileSync(path.join(dist, 'katex.min.css'), 'utf8');
const css = styles.replace(/src:url\((fonts\/[\w-]+\.woff2)\)[^}]+/g, (_, file) => {
  copyFileSync(path.join(dist, file), path.join(assets, file));
  return 'src:url(' + file + ') format("woff2")';
});
if (!css.includes('.woff2') || css.includes('.ttf')) throw Error('Unexpected KaTeX font manifest');
writeFileSync(path.join(assets, 'katex.min.css'), css);
