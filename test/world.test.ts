import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAX_NODES } from '../src/shared/world.ts';
import { SLOTS, ORES, initialLaws, instability } from '../src/shared/laws.ts';
import { seeded, at, T, SKY, MINE } from '../src/shared/map.ts';

const make = (seed = 7) => new World(seed, seeded(99));
const join = (w: World, name: string, code?: string) => {
  const r = w.join(name, code);
  if (!r.ok) throw new Error(r.error);
  return r.player;
};
const rich = (w: World) => { for (const o of ORES) w.bank[o] = 999; };
const index = (slot: string, value: unknown) => SLOTS.get(slot)!.options.findIndex((o) => o.value === value);
const set = (w: World, slot: string, value: unknown) => { w.laws[slot] = index(slot, value); w.lawsChanged(); };
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const node = (w: World, kind: string, near?: { x: number; y: number }) => [...w.nodes.values()]
  .find((n) => n.kind === kind && (!near || Math.hypot(n.x - near.x, n.y - near.y) < 6))!;

test('a player walks, mines and fills the shared bank', () => {
  const w = make(), p = join(w, 'Ada');
  w.command(p, { t: 'use', id: node(w, 'copper').id });
  run(w, 80);
  assert.ok(w.bank.copper >= 1);
  assert.equal(p.mined, w.bank.copper);
});

test('one click mines one rock or tree, then the player stops', () => {
  for (const kind of ['copper', 'tree']) {
    const w = make(), p = join(w, 'Ada'), first = node(w, kind);
    w.command(p, { t: 'use', id: first.id });
    run(w, 80);
    assert.equal(p.mined, 1, kind);
    assert.equal(p.goal, null);
    const stopped = [p.x, p.y];
    run(w, 60);
    assert.deepEqual([p.mined, p.x, p.y], [1, ...stopped], `${kind}: no more without a click`);
  }
  // Someone else gets there first: stop, don't pick another.
  const w = make(), p = join(w, 'Ada'), rock = node(w, 'copper');
  w.command(p, { t: 'use', id: rock.id });
  run(w, 2);
  rock.alive = false; rock.wait = 999;
  run(w, 60);
  assert.equal(p.mined, 0);
  assert.equal(p.goal, null);
});

test('rewriting needs the Terminal and the ore, and is charged once', () => {
  const w = make(), a = join(w, 'Ada'), b = join(w, 'Bo');
  const cmd = { t: 'rewrite', slot: 'gravity', to: index('gravity', 0.3) };
  w.command(a, cmd);
  assert.equal(w.law('gravity'), 1, 'no ore');
  w.bank.iron = 45;
  w.command(a, cmd);
  w.command(b, cmd);
  w.command(b, { t: 'rewrite', slot: 'stone', to: 1 });
  assert.equal(w.law('gravity'), 0.3);
  assert.equal(w.bank.iron, 5);
  rich(w); a.x = 40; a.y = 30;
  w.command(a, { t: 'rewrite', slot: 'time', to: 2 });
  assert.equal(w.law('time'), 1, 'too far from the Terminal');
  w.command(a, { t: 'rollback', slot: 'gravity' });
  assert.equal(w.law('gravity'), 1, 'rollback works from anywhere');
  for (const o of ORES) assert.ok(w.bank[o] >= 0);
});

test('nobody is stranded when a law reverts under them', () => {
  const w = make(), p = join(w, 'Ada');
  set(w, 'water', 'ice');
  p.x = 2; p.y = 2;
  set(w, 'water', 'liquid');
  assert.notEqual(w.map.type[at(p.x, p.y)], T.water);
  [p.x, p.y] = [MINE.x, MINE.y];
  w.command(p, { t: 'home' });
  assert.ok(Math.hypot(p.x - 32, p.y - 32) < 6);
  [p.x, p.y] = [SKY.x, SKY.y];
  w.command(p, { t: 'walk', x: 32, y: 35 });
  run(w, 60);
  assert.deepEqual([p.x, p.y], [32, 35], 'can always walk back down');
});

test('chain reactions stop and nothing grows without limit', () => {
  for (const act of SLOTS.get('r1.do')!.options.map((o) => o.value)) {
    const w = make(), p = join(w, 'Ada'); join(w, 'Bo');
    for (const r of ['r1', 'r2', 'r3', 'r4']) set(w, `${r}.do`, act);
    set(w, 'r3.when', 'player.steps'); set(w, 'r4.when', 'player.speaks');
    set(w, 'trees', 'everywhere'); set(w, 'time', 10); set(w, 'yield', 5);
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) w.command(p, { t: 'use', id: [...w.nodes.values()].find((n) => n.alive && n.kind !== 'tree')?.id });
      if (i % 7 === 0) w.command(p, { t: 'say', text: 'hi' });
      w.step();
      assert.ok(w.actionsThisTick <= 40);
      assert.ok(w.nodes.size <= MAX_NODES);
    }
    for (const n of w.nodes.values()) assert.ok(n.x >= 0 && n.y >= 0);
  }
});

test('each rule action does what its line says', () => {
  const w = make(), a = join(w, 'Ada'), b = join(w, 'Bo');
  const rock = node(w, 'copper');
  const before = w.nodes.size;
  w.act('duplicate_rock', { x: rock.x, y: rock.y, player: a, kind: 'copper' }, 0);
  assert.equal(w.nodes.size, before + 1);
  w.act('transmute_rock', { x: rock.x, y: rock.y, player: a }, 0);
  assert.equal(rock.kind, 'iron');
  rock.alive = false;
  w.act('rewind_rocks', { x: rock.x, y: rock.y, player: a }, 0);
  assert.ok(rock.alive);
  w.act('explode', { x: rock.x + 1, y: rock.y, player: a }, 0);
  assert.ok(!rock.alive);
  const [ax, bx] = [[a.x, a.y], [b.x, b.y]];
  w.act('swap_players', { x: a.x, y: a.y, player: a }, 0);
  assert.deepEqual([[a.x, a.y], [b.x, b.y]], [bx, ax]);
  const was = [a.x, a.y];
  w.act('launch_player', { x: a.x, y: a.y, player: a }, 0);
  assert.notDeepEqual([a.x, a.y], was);
  const sum = () => ORES.reduce((s, o) => s + w.bank[o], 0), had = sum();
  w.act('rain_ore', { x: a.x, y: a.y, player: a }, 0);
  assert.ok(sum() > had);
});

test('instability drives glitches and falls when laws are rolled back', () => {
  const w = make(), p = join(w, 'Ada');
  assert.equal(instability(initialLaws()), 0);
  for (const s of SLOTS.values()) w.laws[s.key] = s.options.length - 1;
  w.lawsChanged();
  assert.equal(w.instability, 100);
  run(w, 800);
  assert.ok(w.creatures.size > 0, 'creatures appear');
  const c = [...w.creatures.values()][0];
  [p.x, p.y] = [c.x, c.y];
  w.command(p, { t: 'catch', id: c.id });
  run(w, 3);
  assert.ok(w.bank.glitch >= 1);
  w.laws = initialLaws(); w.lawsChanged();
  run(w, 400);
  assert.equal(w.instability, 0);
  assert.equal(w.creatures.size, 0, 'creatures leave a stable world');
});

test('seats: four online, same seat on return, codes guard names', () => {
  const w = make(), a = join(w, 'Ada');
  for (const n of ['Bo', 'Cy', 'Di']) join(w, n);
  assert.equal(w.join('Ed').ok, false);
  assert.equal(w.join('ada').ok, false, 'name taken without its code');
  assert.equal(join(w, 'ada', a.code.toLowerCase()), a, 'same seat');
  w.leave(a);
  join(w, 'Ed');
  assert.equal(w.join('Ada', a.code).ok, false, 'still four at most');
  assert.equal(w.join('   ').ok, false);
});

test('hostile messages change nothing and throw nothing', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  const laws = JSON.stringify(w.laws);
  for (const m of [null, 5, 'x', [], {}, { t: 'walk' }, { t: 'walk', x: NaN, y: 1e9 }, { t: 'walk', x: '1', y: {} },
    { t: 'use', id: -1 }, { t: 'use', id: '__proto__' }, { t: 'rewrite', slot: '__proto__', to: 0 },
    { t: 'rewrite', slot: 'gravity', to: 99 }, { t: 'rewrite', slot: 'gravity', to: 1.5 },
    { t: 'rollback', slot: 'constructor' }, { t: 'say', text: 5 }, { t: 'catch' }]) {
    assert.doesNotThrow(() => w.command(p, m));
    w.step();
  }
  assert.equal(JSON.stringify(w.laws), laws);
});

test('a world survives saving, and damaged saves fall back safely', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w); w.command(p, { t: 'rewrite', slot: 'gravity', to: 3 });
  w.command(p, { t: 'use', id: node(w, 'iron').id });
  run(w, 50);
  const copy = World.load(JSON.parse(JSON.stringify(w.save())));
  assert.equal(copy.law('gravity'), 0.3);
  assert.deepEqual(copy.bank, w.bank);
  assert.equal(copy.nodes.size, w.nodes.size);
  assert.ok(copy.join('Ada', p.code).ok);
  copy.command([...copy.players.values()][0], { t: 'rollback', slot: 'gravity' });
  assert.equal(copy.law('gravity'), 1);
  const old = JSON.parse(JSON.stringify(w.save()));
  old.laws = { gravity: 77, removed_law: 2 }; delete old.bank.glitch;
  const fixed = World.load(old);
  assert.equal(fixed.law('gravity'), 1);
  assert.equal(fixed.bank.glitch, 0);
  assert.doesNotThrow(() => run(fixed, 20));
});
