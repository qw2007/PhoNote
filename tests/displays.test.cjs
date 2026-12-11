'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchDisplays, selectCaptureSource } = require('../desktop/displays');
const { initialProfiles, publicSettings, updateSettings } = require('../desktop/assistant');

const primary = { id: 42, label: 'Internal' };
const course = { id: 17, label: 'External' };
const displays = [primary, course];
const screenA = { id: 'screen:0:0', display_id: '42' };
const screenB = { id: 'screen:1:0', display_id: '17' };

test('default follows system primary; fixed selection survives enumeration and primary changes', () => {
  assert.equal(selectCaptureSource([screenB, screenA], displays, 42, ''), screenA);
  assert.equal(selectCaptureSource([screenA, screenB], displays, 17, ''), screenB);
  assert.equal(selectCaptureSource([screenB, screenA], displays, 42, '17'), screenB);
  assert.equal(selectCaptureSource([screenA, screenB], displays, 17, '17'), screenB);
});

test('disconnect never redirects a fixed selection to the remaining screen', () => {
  assert.throws(() => selectCaptureSource([screenA], [primary], 42, '17'), /重新选择/);
  assert.throws(() => selectCaptureSource([screenB, screenA], [primary], 42, '17'), /重新选择/);
});

test('missing and duplicate IDs are only resolved when one source maps to one display', () => {
  const unknown = { id: 'screen:9:0', display_id: '' };
  assert.equal(selectCaptureSource([unknown], [course], 17, '17'), unknown);
  assert.throws(() => selectCaptureSource([unknown], [primary], 42, '17'), /重新选择/);
  assert.throws(() => selectCaptureSource([unknown, screenB], displays, 42, ''), /无法识别/);
  assert.equal(matchDisplays([unknown], displays)[0].display, null);
  const ambiguous = [screenA, { ...screenA, id: 'screen:1:0' }];
  assert.deepEqual(matchDisplays(ambiguous, displays).map(item => item.display), [null, null]);
  assert.throws(() => selectCaptureSource(ambiguous, displays, 42, '42'), /重新选择/);
});

test('settings keep the display choice across unrelated changes; empty selects primary', async () => {
  const original = { aiMode: 'off', aiProfiles: initialProfiles() };
  const pinned = await updateSettings(original, { captureDisplayId: '17' });
  assert.equal(publicSettings(await updateSettings(pinned, { hotkey: 'Control+F11' })).captureDisplayId, '17');
  assert.equal((await updateSettings(pinned, { captureDisplayId: '' })).captureDisplayId, '');
  for (const invalid of [17, '-1', 'screen:1:0']) {
    await assert.rejects(updateSettings(pinned, { captureDisplayId: invalid }), /无效/);
  }
});
