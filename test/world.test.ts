import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAX_NODES } from '../src/shared/world.ts';
import type { Player } from '../src/shared/world.ts';
import { SLOTS, ORES, initialLaws, instability } from '../src/shared/laws.ts';
import type { Value } from '../src/shared/laws.ts';
import { MAX_RULES } from '../src/shared/lawscript.ts';
import { seeded, at, T, SKY, MINE, SIZE } from '../src/shared/map.ts';

const make = (seed = 7) => new World(seed, seeded(99));
const join = (w: World, name: string, code?: string) => {
  const r = w.join(name, code);
  if (!r.ok) throw new Error(r.error);
  return r.player;
};
const rich = (w: World) => { for (const o of ORES) w.bank[o] = 5000; };
const set = (w: World, slot: string, value: unknown) => { w.laws[slot] = value as Value; w.lawsChanged(); };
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
  const cmd = { t: 'rewrite', slot: 'gravity', to: 0.3 };
  w.command(a, cmd);
  assert.equal(w.law('gravity'), 1, 'no ore');
  w.bank.iron = 45;
  w.command(a, cmd);
  w.command(b, cmd);
  w.command(b, { t: 'rewrite', slot: 'stone', to: false });
  assert.equal(w.law('gravity'), 0.3);
  assert.equal(w.bank.iron, 5);
  rich(w); a.x = 40; a.y = 30;
  w.command(a, { t: 'rewrite', slot: 'time', to: 3 });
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
  for (const s of SLOTS.values()) w.laws[s.key] = s.options.at(-1)!.value;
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
    { t: 'rewrite', slot: 'gravity', to: 99 }, { t: 'rewrite', slot: 'suns', to: 1.5 }, { t: 'rewrite', slot: 'gravity', to: '0.3' }, { t: 'rewrite', slot: 'gravity', to: NaN },
    { t: 'write' }, { t: 'write', text: 9 }, { t: 'write', text: 'iron = 999' }, { t: 'write', text: 'gravity = -1' }, { t: 'erase', text: {} },
    { t: 'rollback', slot: 'constructor' }, { t: 'say', text: 5 }, { t: 'catch' }]) {
    assert.doesNotThrow(() => w.command(p, m));
    w.step();
  }
  assert.equal(JSON.stringify(w.laws), laws);
});

test('a world survives saving, and damaged saves fall back safely', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w); w.command(p, { t: 'rewrite', slot: 'gravity', to: 0.3 });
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

test('written laws are charged, obeyed, limited and erased', () => {
  const w = make(), p = join(w, 'Ada'), q = join(w, 'Bo');
  const write = (text: string) => w.command(p, { t: 'write', text });
  write('gravity = 0.45');
  assert.equal(w.law('gravity'), 1, 'no ore, no law');
  rich(w);
  write('gravity = 0.45');
  assert.equal(w.law('gravity'), 0.45);
  assert.ok(w.bank.iron < 5000);
  w.command(p, { t: 'rollback', slot: 'gravity' });
  assert.equal(w.law('gravity'), 1);

  write('when player.speaks do launch everyone');
  write('when player.speaks do launch everyone');
  assert.equal(w.written.length, 1, 'no duplicates');
  const was = [p, q].map((o) => `${o.x},${o.y}`);
  w.command(p, { t: 'say', text: 'up!' });
  run(w, 3);
  [p, q].forEach((o, i) => assert.notEqual(`${o.x},${o.y}`, was[i], 'everyone was thrown'));

  w.command(p, { t: 'home' }); rich(w);
  for (let i = 0; i < 10; i++) write(`every ${10 + i} seconds do grow tree`);
  assert.equal(w.written.length, MAX_RULES);
  const before = w.instability;
  p.x = 44; p.y = 30;
  w.command(p, { t: 'erase', text: 'when player.speaks do launch everyone' });
  assert.equal(w.written.length, MAX_RULES - 1, 'erasing works from anywhere');
  assert.ok(w.instability < before);
  write('every 60 seconds do explode');
  assert.equal(w.written.length, MAX_RULES - 1, 'writing needs the Terminal');
});

test('things summoned in the village appear at its edge', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  w.command(p, { t: 'write', text: 'when player.speaks do grow 3 trees and spawn 2 glitches' });
  const had = w.nodes.size;
  w.command(p, { t: 'say', text: 'grow!' });
  run(w, 2);
  assert.equal(w.nodes.size, had + 3);
  assert.equal(w.creatures.size, 2);
  for (const n of [...w.nodes.values()].slice(-3)) assert.notEqual(w.map.type[at(n.x, n.y)], T.plaza);
});

test('conditions and timers are respected', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  w.command(p, { t: 'write', text: 'when player.speaks at night do rain 5 ore' });
  const total = () => ORES.reduce((s, o) => s + w.bank[o], 0);
  let had = total();
  w.clock = 10; w.command(p, { t: 'say', text: 'a' }); run(w, 2);
  assert.equal(total(), had, 'nothing by day');
  w.clock = 300; w.command(p, { t: 'say', text: 'b' }); run(w, 2);
  assert.equal(total(), had + 5, 'rain at night');
  w.written = []; w.lawsChanged();
  w.command(p, { t: 'write', text: 'every 6 seconds do rain 1 ore' });
  had = total(); run(w, 200);
  assert.equal(total(), had + 10);
});

test('zero gravity: walk on the sea, and nobody drowns when it ends', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  w.command(p, { t: 'write', text: 'gravity = 0' });
  assert.equal(w.law('gravity'), 0);
  w.command(p, { t: 'walk', x: 3, y: 3 });
  run(w, 80);
  assert.deepEqual([p.x, p.y], [3, 3]);
  w.command(p, { t: 'rollback', slot: 'gravity' });
  assert.notEqual(w.map.type[at(p.x, p.y)], T.water);
});

test('the wildest written rules stay within limits and survive saving', () => {
  const w = make(), p = join(w, 'Ada'); join(w, 'Bo');
  const rules = ['when rock.mined do explode 3 and duplicate 3 rocks', 'when tree.cut do explode 3 and grow 5 trees', 'every 5 seconds do explode 3 and rewind rocks',
    'every 5 seconds do spawn 3 glitches and gather everyone', 'when player.steps do transmute rock and rain 10 ore', 'when player.speaks do send others home and swap players'];
  for (const text of rules) { rich(w); w.command(p, { t: 'write', text }); }
  assert.equal(w.written.length, 6);
  rich(w); w.command(p, { t: 'write', text: 'time = 20' }); rich(w); w.command(p, { t: 'write', text: 'gravity = 0' });
  const start = performance.now();
  for (let i = 0; i < 2000; i++) {
    if (i % 9 === 0) w.command(p, { t: 'say', text: 'x' });
    if (i % 25 === 0) w.command(p, { t: 'walk', x: 20 + (i % 24), y: 30 });
    w.step(); w.delta();
    assert.ok(w.nodes.size <= MAX_NODES && w.actionsThisTick <= 40 && w.creatures.size <= 12);
  }
  assert.ok((performance.now() - start) / 2000 < 10, 'each tick is quick');
  const copy = World.load(JSON.parse(JSON.stringify(w.save())));
  assert.deepEqual(copy.written.map((r) => r.text), w.written.map((r) => r.text));
  assert.equal(copy.instability, w.instability);
});

test('worlds saved by the first version keep their laws', () => {
  const s = JSON.parse(JSON.stringify(make().save()));
  s.v = 1; delete s.written;
  s.laws = { gravity: 3, stone: 1, water: 0, 'r1.do': 4 }; s.history = { gravity: [1, 2] };
  const w = World.load(s);
  assert.equal(w.law('gravity'), 0.3);
  assert.equal(w.law('stone'), false);
  assert.equal(w.law('r1.do'), 'explode');
  assert.deepEqual(w.history.gravity, [1, 0.5]);
});

test('swear, burn, die, start over', () => {
  const w = make(), p = join(w, 'Ada'), q = join(w, 'Bo');
  rich(w); p.mined = 30;
  w.command(p, { t: 'write', text: 'if you swear do burn player' });
  const bank = { ...w.bank };
  w.command(p, { t: 'say', text: 'what a lovely rock' });
  run(w, 20);
  assert.equal(p.deaths, 0);
  w.command(p, { t: 'walk', x: 40, y: 30 });
  run(w, 10);
  w.command(p, { t: 'say', text: 'oh shit' });
  run(w, 4);
  assert.ok(p.fire > 0, 'on fire first');
  assert.equal(p.deaths, 0);
  run(w, 12);
  assert.deepEqual([p.deaths, p.mined, p.fire], [1, 0, 0]);
  assert.ok(Math.hypot(p.x - 32, p.y - 34) < 3, 'back in the village');
  assert.equal(q.deaths, 0, 'only the one who swore');
  assert.deepEqual(w.bank, bank, 'the shared bank is untouched');
  w.command(p, { t: 'say', text: 'shit' }); run(w, 5);
  assert.equal(p.fire, 0, 'a moment of mercy after dying');
  run(w, 30);
  w.command(p, { t: 'say', text: 'shit' }); run(w, 20);
  assert.equal(p.deaths, 2);
  assert.equal([...World.load(JSON.parse(JSON.stringify(w.save()))).players.values()][0].deaths, 2);
});

test('a forbidden word freezes, then lets go', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  w.command(p, { t: 'write', text: 'when player.says banana do freeze player' });
  w.command(p, { t: 'say', text: 'bananas are fine' }); run(w, 3);
  assert.equal(p.ice, 0, 'whole words only');
  w.command(p, { t: 'say', text: 'BANANA!' }); run(w, 3);
  assert.ok(p.ice > 0);
  const was = [p.x, p.y];
  w.command(p, { t: 'walk', x: 32, y: 38 }); w.command(p, { t: 'home' }); run(w, 6);
  assert.deepEqual([p.x, p.y], was, 'stuck fast');
  run(w, 40);
  assert.equal(p.ice, 0);
  w.command(p, { t: 'walk', x: 32, y: 38 }); run(w, 15);
  assert.deepEqual([p.x, p.y], [32, 38]);
});

test('even a cruel world leaves time to play', () => {
  const w = make(), p = join(w, 'Ada');
  rich(w);
  w.command(p, { t: 'write', text: 'every 5 seconds do burn everyone' });
  let calm = 0;
  for (let i = 0; i < 1000; i++) { w.step(); if (!p.fire) calm++; }
  assert.ok(calm > 600, `only ${calm} calm ticks`);
  w.command(p, { t: 'erase', text: 'every 5 seconds do burn everyone' });
  run(w, 20); const died = p.deaths; run(w, 100);
  assert.equal(p.deaths, died);
});

test('a named player suffers, and has to pay to be free', () => {
  const w = make(), ada = join(w, 'Ada'), bo = join(w, 'Bo'), cy = join(w, 'Cy');
  rich(w);
  w.command(ada, { t: 'write', text: 'when tree.cut do freeze Bo' });
  const text = 'when tree.cut do freeze @Bo', rule = w.written[0];
  assert.equal(rule.text, text);
  w.act('freeze_player', { x: 0, y: 0, player: cy }, 0, 1, 'named', bo.id);
  assert.deepEqual([ada.ice > 0, bo.ice > 0, cy.ice > 0], [false, true, false]);
  // Bo is frozen, so paying has to work from where they are. It costs what the rule did, plus instability.
  bo.x = 5; bo.y = 5;
  const before = { ...w.bank }, chaos = w.instability;
  assert.ok(chaos > 0);
  w.command(bo, { t: 'erase', text });
  assert.equal(w.written.length, 0);
  for (const [o, n] of Object.entries(rule.cost)) assert.equal(before[o as 'iron'] - w.bank[o as 'iron'], Math.ceil(n * (1 + chaos / 100) - 1e-9), o);
  // With an empty bank they are stuck with it, but the author can take it back for free.
  w.command(ada, { t: 'write', text });
  for (const o of ORES) w.bank[o] = 0;
  w.command(bo, { t: 'erase', text }); assert.equal(w.written.length, 1, 'cannot dodge the price');
  w.command(cy, { t: 'erase', text }); assert.equal(w.written.length, 1, 'nor can a friend');
  w.command(ada, { t: 'erase', text }); assert.equal(w.written.length, 0);
});

test('only people in the game can be named, and leaving is no escape', () => {
  const w = make(), ada = join(w, 'Ada'), bo = join(w, 'Bo');
  rich(w);
  w.leave(bo);
  w.command(ada, { t: 'write', text: 'every 5 seconds do freeze Bo' });
  assert.equal(w.written.length, 0, 'Bo is not here');
  join(w, 'Bo', bo.code);
  w.command(ada, { t: 'write', text: 'every 5 seconds do freeze Bo' });
  w.leave(bo); run(w, 60);
  assert.equal(bo.ice, 0); assert.equal(ada.ice, 0, 'nobody stands in for them');
  const copy = World.load(JSON.parse(JSON.stringify(w.save())), seeded(3));
  const back = copy.join('Bo', bo.code); assert.ok(back.ok);
  assert.equal(copy.written[0].author, ada.id);
  let free = 0, frozen = 0;
  for (let i = 0; i < 600; i++) { copy.step(); if (back.player.ice) frozen++; else free++; }
  assert.ok(frozen > 100 && free > 250, `frozen ${frozen}, free ${free}`);
});

test('a rule about one person ignores everyone else', () => {
  const w = make(), ada = join(w, 'Ada'), bo = join(w, 'Bo');
  rich(w);
  w.command(ada, { t: 'write', text: 'if Bo swears do burn Bo' });
  w.command(ada, { t: 'say', text: 'shit' }); run(w, 4);
  assert.deepEqual([ada.fire, bo.fire], [0, 0]);
  w.command(bo, { t: 'say', text: 'shit' }); run(w, 4);
  assert.ok(bo.fire > 0); assert.equal(ada.fire, 0);
});

test('touching counts for whichever of the two is named', () => {
  for (const name of ['Ada', 'Bo']) {
    const w = make(), ada = join(w, 'Ada'), bo = join(w, 'Bo');
    rich(w); bo.x = ada.x + 6;
    run(w, 2);
    w.command(ada, { t: 'write', text: `when ${name} touches do freeze player` });
    bo.x = ada.x + 1; bo.y = ada.y; run(w, 4);
    assert.deepEqual([ada.ice > 0, bo.ice > 0], [name === 'Ada', name === 'Bo']);
  }
});

/** The nearest sea tile to a player's spot, with dry land beside it. */
const shore = (w: World, p: { x: number; y: number }) => {
  let best: [number, number] = [0, 0], d = Infinity;
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    if (w.map.type[at(x, y)] !== T.water || !w.standable(x + 1, y) && !w.standable(x - 1, y) && !w.standable(x, y + 1) && !w.standable(x, y - 1)) continue;
    const e = Math.hypot(x - p.x, y - p.y);
    if (e < d) { d = e; best = [x, y]; }
  }
  return best;
};
const walkInto = (w: World, p: Player) => {
  const [x, y] = shore(w, p);
  w.command(p, { t: 'walk', x, y });
  for (let i = 0; i < 300 && w.map.type[at(p.x, p.y)] !== T.water; i++) w.step();
  return [x, y];
};

test('walking into the sea drowns you, and you start over', () => {
  const w = make(), p = join(w, 'Ada');
  p.mined = 12;
  const where = walkInto(w, p);
  assert.deepEqual([p.x, p.y], where, 'walked right in');
  assert.ok(p.sink > 0);
  const stuck = [p.x, p.y];
  w.command(p, { t: 'home' }); w.command(p, { t: 'walk', x: 32, y: 34 }); w.step();
  assert.deepEqual([p.x, p.y], stuck, 'no way back out');
  run(w, 8);
  assert.deepEqual([p.deaths, p.mined, p.sink], [1, 0, 0]);
  assert.ok(w.standable(p.x, p.y) && w.map.type[at(p.x, p.y)] !== T.water, 'back on land');
});

test('far out to sea counts too: you go in at the shore', () => {
  const w = make(), p = join(w, 'Ada');
  w.command(p, { t: 'walk', x: 1, y: 1 });
  for (let i = 0; i < 300 && !p.sink; i++) w.step();
  assert.ok(p.sink > 0);
  run(w, 8); assert.equal(p.deaths, 1);
});

test('no path to dry land ever goes through the sea', () => {
  for (const seed of [3, 7, 11, 19]) {
    const w = make(seed), p = join(w, 'Ada');
    for (const [x, y] of [[3, 32], [32, 60], [60, 32], [MINE.x, MINE.y + 4]]) {
      if (!w.standable(x, y)) continue;
      w.command(p, { t: 'walk', x, y });
      for (let i = 0; i < 200; i++) { w.step(); assert.notEqual(w.map.type[at(p.x, p.y)], T.water, `seed ${seed} to ${x},${y}`); }
    }
    assert.equal(p.deaths, 0);
  }
});

test('ice or zero gravity make the sea safe, even at the last moment', () => {
  for (const law of ['water = ice', 'gravity = 0']) {
    const w = make(), p = join(w, 'Ada');
    rich(w);
    w.command(p, { t: 'write', text: law });
    walkInto(w, p);
    run(w, 20);
    assert.deepEqual([p.sink, p.deaths], [0, 0], law);
  }
  const w = make(), p = join(w, 'Ada'), bo = join(w, 'Bo');
  rich(w);
  walkInto(w, p);
  assert.ok(p.sink > 0);
  for (const o of ORES) w.bank[o] = 5000;
  bo.x = 32; bo.y = 34;
  w.command(bo, { t: 'write', text: 'water = ice' });
  run(w, 10);
  assert.deepEqual([p.deaths, p.sink], [0, 0], 'rescued');
});

test('other laws changing mid-drowning neither save nor wash you up', () => {
  const w = make(), p = join(w, 'Ada'), bo = join(w, 'Bo');
  rich(w); bo.x = 32; bo.y = 34;
  walkInto(w, p);
  w.command(bo, { t: 'write', text: 'speed = 0.9' });
  run(w, 8);
  assert.equal(p.deaths, 1);
});

test('nobody drowns from what others did to them', () => {
  const w = make(), p = join(w, 'Ada');
  const [x, y] = shore(w, p);
  p.x = x; p.y = y; // as if swapped there by a rule
  run(w, 10);
  assert.equal(p.deaths, 0);
  assert.notEqual(w.map.type[at(p.x, p.y)], T.water);
});

test('everyone hears when a brand-new character arrives while others are here', () => {
  const w = new World(1, seeded(1));
  const arrivals = () => (w.delta().e ?? []).filter((e) => e.e === 'joined').map((e) => e.id);
  const a = w.join('Ada'); assert.ok(a.ok);
  assert.deepEqual(arrivals(), [a.player.id]);
  const b = w.join('Bo'); assert.ok(b.ok);
  assert.deepEqual(arrivals(), [b.player.id]);
  assert.ok(w.join('Bo', b.player.code).ok);
  assert.deepEqual(arrivals(), [], 'opening a second tab is not a new arrival');
});
