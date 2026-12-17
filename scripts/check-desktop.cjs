'use strict';

// Run each isolated profile to completion before another copy of the desktop
// app attempts to register its global shortcut. Pass an optional executable.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

for (const suite of ['workspace', 'captures', 'timeline', 'workbench', 'polish', 'reading', 'review']) {
  const script = path.join(__dirname, 'check-' + suite + '.cjs');
  const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
