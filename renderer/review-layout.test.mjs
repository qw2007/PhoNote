import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const api = vm.createContext({});
vm.runInContext(readFileSync(new URL('./review-layout.js', import.meta.url), 'utf8'), api);

test('timestamps scale with the actual duration and keep the end labels in view', () => {
  const events = [0, 1000, 5000, 9998, 10000].map(offset_ms => ({ offset_ms }));
  const x = api.reviewTicks(events, 10000, 1000);
  assert.deepEqual(Array.from(x), [33, 100, 500, 901, 967]);
});

test('all 150 marks are individually reachable even if their clocks coincide', () => {
  for (const width of [140, 240, 950, 1800]) {
    const events = Array.from({ length: 150 }, () => ({ offset_ms: 0 }));
    const points = api.reviewTicks(events, 0, width);
    assert.equal(points.length, events.length);
    assert.ok(points[0] >= 33);
    assert.ok(points.slice(1).every((x, i) => x - points[i] >= 66));
  }
});
