import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(directory, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(directory, 'app.js'), 'utf8');

test('shortcut hints are driven by the configured hotkey', () => {
  assert.match(html, /id="capture"[^>]+title="截图热键"/);
  assert.doesNotMatch(html, /Ctrl\+Shift\+S/);
  assert.match(app, /function updateShortcutHints\(/);
  assert.match(app, /function shortcutLabel\(/);
});

