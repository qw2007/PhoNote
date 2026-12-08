import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(directory, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(directory, 'app.js'), 'utf8');
const main = fs.readFileSync(path.join(directory, '..', 'main.js'), 'utf8');

test('shortcut hints are driven by the configured hotkey', () => {
  assert.match(html, /id="capture"[^>]+title="截图热键"/);
  assert.doesNotMatch(html, /Ctrl\+Shift\+S/);
  assert.match(app, /function updateShortcutHints\(/);
  assert.match(app, /function shortcutLabel\(/);
});

test('saving settings refreshes the visible shortcut hint', () => {
  const saveSettings = app.match(/async function saveSettings\(event\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(saveSettings, /state\.config = await window\.phonote\.saveConfig\(patch\)/);
  assert.match(saveSettings, /updateShortcutHints\(\)/);
});

test('native Electron menu is hidden for the workspace shell', () => {
  assert.match(main, /Menu\.setApplicationMenu\(null\)/);
});

