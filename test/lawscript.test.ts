import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, quote, suggest, ruleText } from '../src/shared/lawscript.ts';
import type { Parsed } from '../src/shared/lawscript.ts';
import { swears } from '../src/shared/swears.ts';
import { ORES, SLOTS, legal, surcharge, weigh } from '../src/shared/laws.ts';
import type { Cost } from '../src/shared/laws.ts';

const good = (t: string) => { const p = parse(t); assert.ok(p.ok, `${t}: ${(p as any).error}`); return p as Parsed & { ok: true }; };
const price = (t: string) => quote(good(t)).cost;
const bad = (t: string, why: RegExp) => { const p = parse(t); assert.ok(!p.ok, t); assert.match(p.error, why, t); };
// Rough worth of a price, so "more expensive" can be compared across ores.
const WORTH = { wood: 1, copper: 1, iron: 2, crystal: 8, voidstone: 20, glitch: 10 };
const worth = (c: Cost) => ORES.reduce((s, o) => s + (c[o] ?? 0) * WORTH[o], 0);

test('prices promised in the design', () => {
  assert.deepEqual(price('tree.grows = sideways'), { copper: 25 });
  assert.deepEqual(price('gravity = 0'), { iron: 150, crystal: 60, voidstone: 25 });
  assert.deepEqual(price('world.gravity = 0.3'), { iron: 40 });
  assert.deepEqual(price('when tree.cut at night do launch everyone'), { iron: 60, crystal: 15 });
  assert.deepEqual(price('when rock.mined do duplicate rock'), { voidstone: 5 });
});

test('drastic laws cost more than mild ones', () => {
  const climbs = (...t: string[]) => t.reduce((a, b) => { assert.ok(worth(price(a)) < worth(price(b)), `${a} should cost less than ${b}`); return b; });
  climbs('trees = sideways', 'gravity = 0.4', 'gravity = 0.3', 'gravity = 0.2', 'gravity = 0.1', 'gravity = 0.05', 'gravity = 0');
  climbs('speed = 1.5', 'speed = 2.5', 'speed = 4', 'speed = 5');
  climbs('when tree.cut do explode', 'when tree.cut do explode 2', 'when tree.cut do explode 3');
  climbs('when tree.cut chance 10% do launch everyone', 'when tree.cut at night do launch everyone', 'when tree.cut do launch everyone', 'when player.steps do launch everyone');
  climbs('every 60 seconds do rain ore', 'every 10 seconds do rain ore', 'every 5 seconds do rain 10 ore');
  assert.deepEqual(surcharge({ iron: 40 }, 50), { iron: 60 });
});

test('every number inside a law\'s limits has a price, and nothing outside gets in', () => {
  for (const s of SLOTS.values()) {
    if (!s.range) continue;
    for (let i = 0; i <= 200; i++) {
      const v: number = s.range.min + (s.range.max - s.range.min) * i / 200;
      if (!legal(s, v)) { assert.ok(s.range.whole); continue; }
      const { cost, chaos } = weigh(s, v);
      assert.ok(v === s.initial || (Object.values(cost).some((n) => n > 0) && chaos >= 1), `${s.key} = ${v}`);
      assert.ok(Object.values(cost).every((n) => Number.isInteger(n) && n >= 0));
    }
    for (const v of [s.range.min - 0.01, s.range.max + 0.01, NaN, Infinity, '1', null]) assert.ok(!legal(s, v));
  }
});

test('forgiving about how it is typed, and stored one tidy way', () => {
  for (const [typed, tidy] of [
    ['WHEN Rock.Mined DO explode', 'when rock.mined do explode'],
    ['when rock.mined -> launch_player', 'when rock.mined do launch player'],
    ['when tree.cut at night chance 25% then do grow 3 trees and rain ore', 'when tree.cut at night chance 25% do grow 3 trees and rain 2 ore'],
    ['every 30 sec do send others home', 'every 30 seconds do send others home'],
    ['when sun.rises do spawn 2 glitches', 'when sun.rises do spawn 2 glitches'],
    ['gravity=.45', 'world.gravity = 0.45'],
  ]) {
    assert.equal(good(typed).text, tidy);
    assert.equal(good(tidy).text, tidy, 'tidy text reads back the same');
  }
});

test('short names mean what people expect', () => {
  for (const [name, full] of [['speed', 'player.speed'], ['time', 'time.speed'], ['size', 'player.size'], ['gravity', 'world.gravity'], ['hardness', 'rock.hardness'],
    ['drops', 'rock.drops'], ['suns', 'sky.suns'], ['trees', 'tree.grows'], ['stone', 'stone.solid'], ['water', 'water.state']]) {
    const value = ['trees', 'stone', 'water'].includes(name) ? { trees: 'sideways', stone: 'false', water: 'ice' }[name] : 2;
    assert.equal(good(`${name} = ${value}`).text, `${full} = ${value}`);
    assert.equal(good(`${full} = ${value}`).text, `${full} = ${value}`);
  }
});

test('penalties can be written the way people say them', () => {
  for (const t of ['when player.swears do burn player', 'if you swear do burn player', 'When someone swears -> burn_player']) {
    assert.equal(good(t).text, 'when player.swears do burn player');
  }
  assert.deepEqual(price('when player.swears do burn player'), { copper: 18, iron: 12 });
  assert.equal(good('if someone says "Banana" at night do freeze others').text, 'when player.says banana at night do freeze others');
  assert.ok(worth(price('when player.swears do freeze player')) < worth(price('when player.swears do burn player')));
  assert.ok(worth(price('when player.swears do burn player')) * 4 < worth(price('when player.swears do burn everyone')));
  bad('when player.says do burn player', /Which word/); bad('when player.says <b>hi</b> do burn player', /single word/);
});

test('swearing is spotted, and innocent words are not', () => {
  for (const t of ['oh shit', 'SHIT!', 'what the fuck', 'f*ck off', 'sh1t', 'shiiiiit', 'you bastards', 'damn, missed', 'bullshit.', 'kick his ass', '$hit']) assert.ok(swears(t), t);
  for (const t of ['hello', 'Scunthorpe', 'class', 'pass the copper', 'assassin', 'grass', 'shift over', 'as if', 'cocktail', 'mine 55 iron', '***', '* * *', 'assess this', 'bass', 'scrap', 'passing', 'it was 455 wood', 'dampen', '']) assert.ok(!swears(t), t);
});

test('mistakes explain themselves', () => {
  bad('gravty = 0', /Did you mean gravity/);
  bad('gravity = -5', /0 to 3/); bad('gravity = banana', /number from 0 to 3/); bad('gravity', /Say what/);
  bad('suns = 1.5', /whole number/); bad('trees = purple', /up, sideways or everywhere/);
  bad('when rock.mind do explode', /rock\.mined/); bad('when rock.mined explode', /don't know "explode"/);
  bad('when rock.mined do', /Add what it does/); bad('when rock.mined do launch', /player, others or everyone/);
  bad('when rock.mined do explode 9', /1 to 3/); bad('every 1 seconds do explode', /5 to 600/);
  bad('when tree.cut do explode and explode and explode', /two things/); bad('', /Type a law/);
  for (const t of ['bank = 999', 'iron = 999', '__proto__ = 1', 'constructor', 'when constructor do explode', 'when rock.mined do constructor',
    'when rock.mined do __proto__', 'x'.repeat(500), 'when '.repeat(20), '<script>alert(1)</script>']) assert.ok(!parse(t).ok, t);
});

test('following the suggestions always leads to a law that works', () => {
  for (let run = 0; run < 400; run++) {
    let text = '';
    for (let i = 0; i < 14; i++) {
      const next = suggest(text);
      const p = parse(text);
      if (!next.length || (p.ok && i > 8)) break;
      text += `${next[(run * 7 + i * 13 + (run >> 3)) % next.length]} `;
    }
    const p = parse(text);
    if (!p.ok) assert.fail(`"${text}": ${p.error}`);
    if (p.kind === 'rule') assert.equal(ruleText(p.rule), p.text);
  }
  assert.deepEqual(suggest('when tree.c'), ['tree.cut']);
});
