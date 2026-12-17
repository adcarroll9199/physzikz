import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSpace, spawnPoint, clampToSpace, closeness, RADIUS, CLOUD_COUNT } from '../src/shared/ascent/space.ts';
import { MATTER, valueOf } from '../src/shared/ascent/matter.ts';

const len = (x: number, y: number, z: number) => Math.hypot(x, y, z);
const total = (h: Record<string, number>) => Object.values(h).reduce((a, b) => a + b, 0);

test('the same seed always makes the same universe', () => {
  assert.deepEqual(generateSpace(7), generateSpace(7));
  assert.notDeepEqual(generateSpace(7), generateSpace(8));
});

test('sixty clouds, sized and placed within bounds, full to begin with', () => {
  const s = generateSpace(7);
  assert.equal(CLOUD_COUNT, 60);
  assert.equal(s.clouds.length, 60);
  for (const c of s.clouds) {
    const d = len(c.x, c.y, c.z);
    assert.ok(d >= 15 && d <= 110, `cloud ${c.id} at ${d}`);
    assert.ok(c.r >= 4 && c.r <= 12);
    assert.ok(Math.abs(total(c.start) - Math.round(c.r * 20)) <= 2, `cloud ${c.id} amount`);
    assert.deepEqual(c.now, c.start);
    for (const k of Object.keys(c.start)) assert.ok((MATTER as readonly string[]).includes(k));
  }
});

test('every kind of cloud turns up', () => {
  const kinds = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) for (const c of generateSpace(seed).clouds) kinds.add(c.kind);
  assert.deepEqual([...kinds].sort(), ['dust', 'ice', 'nebula']);
});

test('players start thirty units from the Mind, each in their own spot', () => {
  const a = spawnPoint(7, 1), b = spawnPoint(7, 2);
  assert.ok(Math.abs(len(...a) - 30) < 0.01);
  assert.ok(Math.abs(len(...b) - 30) < 0.01);
  assert.notDeepEqual(a, b);
});

test('nobody leaves the universe', () => {
  assert.equal(RADIUS, 120);
  assert.deepEqual(clampToSpace(500, 0, 0), [120, 0, 0]);
  assert.deepEqual(clampToSpace(1, 2, 3), [1, 2, 3]);
});

test('offerings are worth more close to the Mind', () => {
  assert.equal(closeness(0, 0, 0), 1);
  assert.equal(closeness(10, 0, 0), 1);
  assert.equal(closeness(55, 0, 0), 0.75);
  assert.equal(closeness(100, 0, 0), 0.5);
  assert.equal(closeness(0, 119, 0), 0.5);
});

test('matter is worth its energy', () => {
  assert.equal(valueOf({ iron: 2, hydrogen: 3 }), 19);
  assert.equal(valueOf({}), 0);
});
