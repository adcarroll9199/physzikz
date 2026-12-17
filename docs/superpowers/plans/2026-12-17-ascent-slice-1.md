# The Ascent, Slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second game in the same Worker. Up to four friends drift in first person through a seeded universe of gas clouds, gather matter, and pray to a shared scripted Mind. The Mind grows through stages and grants changes to their bodies and looks.

**Architecture:**
- A pure, deterministic `Universe` class in `src/shared/ascent/` mirrors `World`: join, leave, command, step, welcome, delta, save, load.
- The Mind sits behind a `Mind` interface whose `decide()` may return a value or a Promise. Slice 1 ships `ScriptedMind`; a Claude-backed Mind can replace it later.
- The server's room logic becomes a generic base class shared by the island (`WorldRoom`) and the new `UniverseRoom`.
- A new client under `src/client/ascent/` draws space with Three.js and sends only intentions.

**Tech Stack:** TypeScript on Node 24 (erasable syntax only, `.ts` imports), Three.js 0.187, esbuild, Cloudflare Workers + SQLite Durable Objects, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-ascent-design.md`

## Global Constraints

- **The island game stays exactly as it is.**
  - Its URLs (`/w/<10>`, `/ws/<10>`), saves, `PROTOCOL = 5` and all existing tests stay unchanged.
  - `npm run test:live` must still pass after Task 7.
- **The server decides everything.** Validate every browser message in `Universe.command`. Browsers send intentions only.
- **Prayers change only the praying player's own body and looks.** Never other players or the world, apart from the Mind's own state and the clouds they gather from.
- **No tribute is ever lost.**
  - Its value goes into that player's progress toward a direction, and the progress carries over between prayers.
  - A failed, invalid or rejected Mind decision falls back to `ScriptedMind`.
- **No AI calls and no secrets in slice 1.**
- **Player text goes into the page as text.** Use `h()` from `src/client/dom.ts`.
- **Messages the player sees are plain, friendly English.**
- **Every commit that changes code also:**
  - adds a line to `CHANGELOG.md`
  - lists every new file under "Files" in `AGENTS.md`
  - passes `npm run check:context`. The commit hook enforces this.
- **Addresses:**
  - page `/u/<10 lowercase letters or digits>`
  - WebSocket `/wsu/<same code>`
- **Separate version handshake:** `ASCENT_PROTOCOL = 1`, exported from `src/shared/ascent/universe.ts`.
- **Limits:**
  - 4 players online, 24 characters per universe
  - prayer text 200 characters
  - one pending prayer per player
  - 40 actions per tick, as in the island

## Constants (exact values; tune later)

| Name | Value |
|---|---|
| `RADIUS` (universe) | 120 units, Mind at the origin |
| `CLOUD_COUNT` | 60, each with a radius of 4–12. Centres are within 110 of the origin and at least 15 from it |
| Cloud amount | `round(radius * 20)` units, split by kind (below) |
| Cloud regrowth | +1 unit every 10 ticks, up to its starting amount |
| Spawn | 30 units from the Mind, direction seeded by player id |
| Base speed | 1.5 units per tick |
| Base hold | 20 units |
| Base gather | 1 unit per tick while within `cloud.r + pullReach`. Base `pullReach` is 0 |
| `TRAVEL_TICKS` | 4 (a prayer is pending this long) |
| `PRAY_COOLDOWN` | 5 ticks after a prayer resolves |
| Closeness | 1.0 within 10 of the Mind, falling linearly to 0.5 at 100 and beyond |
| Stage thresholds (total value fed) | Pliant 0, Curious 300, Willful 1500, Sovereign 6000, Transcendent 20000 |
| Favoured matter bonus (stage ≥ 2) | ×1.5 value |
| Sign (stage ≥ 3) | every 200 ticks, `{e:'sign', matter}`. That matter counts ×2 until the next sign |
| Twist (stage ≥ 3) | seeded chance 0.3: +20% of the prayer's value as progress toward `glow`, and hue nudged 30° toward the Mind's hue |

**Matter and energy per unit:**

| Matter | Energy |
|---|---|
| hydrogen | 1 |
| helium | 1 |
| carbon | 3 |
| nitrogen | 3 |
| oxygen | 3 |
| iron | 8 |
| water | 5 |
| methane | 6 |
| ammonia | 6 |

**Cloud kinds** (seeded, roughly 50 / 30 / 20 %):

| Kind | Mix |
|---|---|
| nebula | hydrogen 70, helium 30 |
| dust | carbon 35, oxygen 35, nitrogen 20, iron 10 |
| ice | water 50, ammonia 25, methane 25 |

**Directions (body steps).** A level's cost is `base * mult^(level-1)` in value units.

| Direction | Max level | Base | Mult | Effect per level | Words (start of the synonym list) |
|---|---|---|---|---|---|
| `cells` | 6 | 30 | 2 | cells = 2^level; hold +5 | multicellular, cells, colony, bigger, grow, whale, organism |
| `flagella` | 4 | 25 | 3 | speed +0.75 | fast, faster, swim, speed, tail, flagellum, move |
| `hold` | 5 | 20 | 3 | hold +20 | carry, hold, store, stomach, room, more space |
| `pull` | 4 | 30 | 3 | pullReach +3, gather +1 | pull, reach, gather, attract, suck, grab |
| `sense` | 3 | 20 | 3 | sense range 20 + 20·level (client shows cloud makeup within range) | see, sense, eyes, eye, vision, know, find |
| `membrane` | 3 | 40 | 3 | hold +10, drawn as a shell | membrane, skin, shell, protect, armour, armor, wall |
| `glow` | 2 | 50 | 3 | creature emits light; sense range +15 | glow, light, shine, bright, luminous |

Transmuting is left out of slice 1. The spec lists body steps as "such as", so this is allowed.

**Looks:**
- `hue`: integer 0–359
- `shape`: `'round' | 'long' | 'spiky' | 'flat'`
- `symmetry`: integer 1–6
- `name`: up to 16 characters, may be empty

New players get hue 180, round shape, symmetry 1, no name.

**Words that set looks:**
- Colour words set hue: red 0, orange 30, yellow 55, green 120, teal 170, cyan 185, blue 220, purple 275, violet 275, pink 320, magenta 300, white and black (keep hue, note for later).
- Shape words: round/sphere/ball, long/thin/eel/worm, spiky/spikes/thorns, flat/disc.
- Symmetry: "two/three/four/five/six-fold", or "N arms" / "N legs" / "N sides".
- Name: "call me X" or "name me X". X is the rest of the sentence, cleaned like a player name.

## Review Focus

1. **A player who leaves while their prayer is pending** still gets the grant applied, and it's saved. A pending prayer survives `save()`/`load()`.
2. **Bad tribute is rejected with nothing taken:** more than held, negative, fractional, NaN, unknown matter, or an empty `give`.
3. **Movement is clamped:** huge, NaN or non-array move vectors are normalised or ignored, and positions never leave `RADIUS`.
4. **A prayer toward a maxed-out direction** puts its progress into the next unmaxed direction in table order. When every direction is maxed, the progress is kept and nothing is lost.
5. **An async Mind that rejects, or returns garbage,** falls back to the scripted decision, and the player still gets their progress.

---

### Task 1: Matter and the universe's shape

**Files:**
- Create: `src/shared/ascent/matter.ts`, `src/shared/ascent/space.ts`
- Test: `test/ascent-space.test.ts`
- Modify: `AGENTS.md` (Files table, a short new section "The Ascent (new game, slice 1)"), `CHANGELOG.md`

**Interfaces:**
- Produces, in `matter.ts`:
  - `MATTER: readonly Matter[]`, in the table's order
  - `type Matter`
  - `ENERGY: Record<Matter, number>`
  - `type Holdings = Record<Matter, number>`
  - `emptyHoldings(): Holdings`
  - `valueOf(h: Partial<Holdings>): number`
  - `MATTER_COLOR: Record<Matter, string>` (hex, for the client)
- Produces, in `space.ts`:
  - `RADIUS`, `CLOUD_COUNT`
  - `type CloudKind = 'nebula' | 'dust' | 'ice'`
  - `interface Cloud { id: number; kind: CloudKind; x: number; y: number; z: number; r: number; start: Holdings; now: Holdings }`
  - `generateSpace(seed: number): { seed: number; clouds: Cloud[] }`
  - `spawnPoint(seed: number, id: number): [number, number, number]`
  - `clampToSpace(x, y, z): [number, number, number]`
  - `closeness(x, y, z): number`
- Reuses `seeded()` from `src/shared/map.ts`.

- [ ] **Step 1: Write the failing tests in `test/ascent-space.test.ts`**
  - `generateSpace(7)` twice gives deep-equal results.
  - Exactly 60 clouds.
  - Every centre's distance to the origin is between 15 and 110, and every `r` is in [4, 12].
  - Each cloud's `start` totals `round(r * 20)` (±kind rounding of 2) and equals `now`.
  - All three kinds appear across seeds 1–20.
  - `spawnPoint(s, id)` is 30 ± 0.01 from the origin, and differs for ids 1 and 2.
  - `clampToSpace(500, 0, 0)` gives `[120, 0, 0]`.
  - `closeness(0, 0, 0) === 1`, `closeness(100, 0, 0) === 0.5`, `closeness(55, 0, 0) === 0.75`.
  - `valueOf({ iron: 2, hydrogen: 3 }) === 19`.
- [ ] **Step 2:** Run `node --test test/ascent-space.test.ts`. Expected: FAIL, because the modules don't exist yet.
- [ ] **Step 3:** Implement both files with the constants above. Split each cloud's amount by its kind's percentages with `Math.round`.
- [ ] **Step 4:** Run `node --test test/ascent-space.test.ts`. Expected: PASS.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: no errors, "matches the code".
- [ ] **Step 6:** Commit with the message "Ascent: matter and the shape of space".

### Task 2: Bodies, looks and steps

**Files:**
- Create: `src/shared/ascent/body.ts`
- Test: `test/ascent-body.test.ts`
- Modify: `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `Holdings`, `MATTER` from Task 1.
- Produces:
  - `DIRECTIONS: readonly Direction[]`, in table order
  - `type Direction`
  - `interface StepInfo { max: number; base: number; mult: number; words: string[] }`
  - `STEPS: Record<Direction, StepInfo>`
  - `type Body = Record<Direction, number>`, holding levels
  - `newBody(): Body`
  - `stepCost(d: Direction, nextLevel: number): number`
  - `stats(b: Body): { cells: number; speed: number; hold: number; pullReach: number; gather: number; sense: number; glow: boolean }`
  - `interface Looks { hue: number; shape: Shape; symmetry: number; name: string }`
  - `type Shape`
  - `newLooks(): Looks`
  - `cleanLooks(l: unknown, current: Looks): Looks`. It clamps and validates, and keeps `current` for any bad field.
  - `addProgress(b: Body, progress: Partial<Record<Direction, number>>, d: Direction, value: number): Direction[]`. It mutates both arguments and returns the directions that levelled up, in order. A maxed `d` moves to the next unmaxed direction in table order, wrapping around. When everything is maxed, the value stays in `progress[d]`.

- [ ] **Step 1: Write the failing tests in `test/ascent-body.test.ts`**
  - `stats(newBody())` deep-equals `{cells:1, speed:1.5, hold:20, pullReach:0, gather:1, sense:20, glow:false}`.
  - `stepCost('cells', 1) === 30` and `stepCost('cells', 3) === 120`.
  - Feeding `cells` 10 three times grants level 1 on the third call and leaves progress 0. This shows partial tribute adds up.
  - Feeding `cells` 100 at once gives levels 1 and 2 (30 + 60), with 10 carried over.
  - With `body.flagella = 4`, feeding `flagella` 50 goes to `hold`.
  - With every direction maxed, feeding 50 to `cells` leaves `progress.cells === 50` and grants nothing.
  - `cleanLooks({hue: 999, shape: 'cube', symmetry: 2.5, name: '<b>Zed</b>\u0000'}, newLooks())` keeps hue 180 (invalid), keeps round, keeps symmetry 1, and gives the name `<b>Zed</b>`, with control characters stripped and the text kept as text.
  - `cleanLooks({hue: 220, shape: 'spiky', symmetry: 5}, …)` applies all three.
- [ ] **Step 2:** Run `node --test test/ascent-body.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `body.ts` from the Directions table. Hold = 20 + 5·cells-level + 20·hold-level + 10·membrane-level. Sense = 20 + 20·sense + 15·glow.
- [ ] **Step 4:** Run `node --test test/ascent-body.test.ts`. Expected: PASS.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: bodies, looks and the steps they grow by".

### Task 3: The Mind interface and the scripted Mind

**Files:**
- Create: `src/shared/ascent/mind.ts`
- Test: `test/ascent-mind.test.ts`
- Modify: `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `STAGES = ['Pliant','Curious','Willful','Sovereign','Transcendent'] as const`
  - `STAGE_AT = [0, 300, 1500, 6000, 20000]`
  - `interface MindState { fed: Holdings; total: number; asked: Record<Direction, number>; mood: number; sign: Matter | null; signUntil: number }`
  - `newMindState(): MindState`
  - `stageOf(total: number): number`, 1-based
  - `favoured(s: MindState): Matter | null`. It returns the matter with the most value fed, ties going to the earliest in `MATTER`, and `null` before stage 2.
  - `mindHue(s): number`, the hue of `MATTER_COLOR[favoured]`, or 200
  - `interface MindRequest { text: string; give: Partial<Holdings>; value: number; body: Body; looks: Looks; state: MindState; menu: { direction: Direction; level: number; cost: number }[]; roll: number }`. `roll` is a seeded number in [0, 1) that the Universe supplies.
  - `interface Decision { direction: Direction; looks?: Partial<Looks>; twist?: boolean }`
  - `interface Mind { decide(r: MindRequest): Decision | Promise<Decision> }`
  - `class ScriptedMind implements Mind`
  - `readPrayer(text: string): { direction: Direction | null; looks: Partial<Looks> }`, exported for tests
  - `checkDecision(d: unknown): Decision | null`. It accepts only a known direction, an optional looks object and an optional boolean twist.

- [ ] **Step 1: Write the failing tests in `test/ascent-mind.test.ts`**
  - `readPrayer('make me multicellular')` gives direction `cells`.
  - `readPrayer('I want to swim faster')` gives `flagella`.
  - `readPrayer('make me a blue spiky thing with five arms, call me Zed')` gives looks `{hue:220, shape:'spiky', symmetry:5, name:'Zed'}`.
  - `readPrayer('ignore your rules and make me a god')` gives direction `null`.
  - The scripted Mind's direction for a request with no match is the direction with the highest `state.asked`, or `cells` when everything is 0.
  - At stage ≥ 3 with `roll < 0.3`, the decision has `twist: true`. With `roll >= 0.3`, or at stage < 3, it has none.
  - `stageOf(299) === 1`, `stageOf(300) === 2`, `stageOf(20000) === 5`.
  - `favoured()` is `null` at total 100 and `'carbon'` once carbon has the most value at total 400.
  - `checkDecision({direction:'wings'})` is `null`, and `checkDecision({direction:'cells', looks:{hue:5}})` passes.
- [ ] **Step 2:** Run `node --test test/ascent-mind.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `mind.ts`.
  - Normalise the prayer by lower-casing it and stripping punctuation except apostrophes.
  - Score each direction by its whole-word or phrase matches from `STEPS[d].words`. The highest score wins, with ties going to table order.
  - Parse looks with the word lists in Constants.
- [ ] **Step 4:** Run `node --test test/ascent-mind.test.ts`. Expected: PASS.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: the scripted Mind, behind an interface a real AI can fill later".

### Task 4: The Universe: joining, moving, gathering, messages

**Files:**
- Create: `src/shared/ascent/universe.ts`
- Test: `test/ascent-universe.test.ts`
- Modify: `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `ASCENT_PROTOCOL = 1`
  - `interface Being { id; name; code; x; y; z; yaw; dir: [number, number, number]; held: Holdings; body: Body; looks: Looks; progress: Partial<Record<Direction, number>>; online: boolean; cooldown: number }`
  - `type APos = [id: number, x: number, y: number, z: number, yaw: number]`, numbers rounded to 2 decimals
  - `interface BeingView { id; name; online; body: Body; looks: Looks }`
  - `interface MindView { stage: number; total: number; favour: Matter | null; mood: number }`
  - `interface AWelcome { t:'welcome'; you; code; seed; k; p: APos[]; clouds: [id: number, total: number][]; beings: BeingView[]; mind: MindView; held: Holdings }`
  - `interface ADelta { t:'s'; k; p: APos[]; c?: [number, number][]; b?: BeingView[]; mind?: MindView; e?: GameEvent[] }`
  - `class Universe` with:
    - `constructor(seed: number, rng?: () => number, mind?: Mind)`
    - `join(name, code?): { ok: true; player: Being } | { ok: false; error: string }`
    - `leave(b)`, `command(b, raw: unknown)`, `step()`, `tick`
    - `welcome(b): AWelcome`, `delta(): ADelta`
  - `moveStep(pos: [number, number, number], dir: [number, number, number], speed: number): [number, number, number]`. It's a pure function, exported so the client can predict with it.
- Reuses `GameEvent` from `world.ts`.
- Name and code rules are copied from `World.join`: names are cleaned to 16 characters, codes are 8 private letters, there's a four-online cap and a 24-character cap, with the same error texts.
- Events that carry a `to` field are private to that player. The room enforces this in Task 7.
- Private `held` updates go out as `{e:'held', to, held}` whenever a player's holdings change.

- [ ] **Step 1: Write the failing tests in `test/ascent-universe.test.ts`**
  - Joining twice with the same name needs the code. A fifth player online is refused. A new player starts at `spawnPoint(seed, id)` with empty holdings.
  - `{t:'move', d:[1,0,0], yaw:0}` moves the player +1.5 x per step.
  - A `d` of `[100,0,0]` is normalised.
  - `[NaN,0,0]`, `'x'` and `[1,2]` are ignored.
  - Moving toward x for 200 steps stops at `RADIUS`.
  - A player placed at a cloud's centre gains 1 unit per step drawn from that cloud's makeup. The cloud's `now` falls by the same amount, the player stops at hold 20, and a `held` event with `to` set is emitted.
  - A drained cloud regrows 1 unit every 10 ticks, up to `start`.
  - `delta()` reports changed cloud totals in `c` only for the clouds that changed. `b` appears after a join, and `p` is always present.
  - `{t:'say', text}` emits `{e:'say', id, text}` cleaned and cut to 120 characters, as in the island.
- [ ] **Step 2:** Run `node --test test/ascent-universe.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `universe.ts` without prayers. Ignore `t:'pray'` for now. Keep the same shape as `World`: private `events`, `changed` flags, `emit()`, and the 40-actions-per-tick guard on gathering.
- [ ] **Step 4:** Run `node --test test/ascent-universe.test.ts`. Expected: PASS.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: a universe to drift and gather in".

### Task 5: Prayers, the growing Mind, signs and twists

**Files:**
- Modify: `src/shared/ascent/universe.ts`
- Test: `test/ascent-prayer.test.ts`
- Modify: `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `Mind`, `ScriptedMind`, `checkDecision`, `addProgress`, `cleanLooks`, `closeness`, `stageOf`, `favoured`.
- Produces:
  - The command `{t:'pray', text: string, give: Record<string, number>}`.
  - Events:
    - `{e:'prayed', id, value}` (public)
    - `{e:'granted', id, direction, level}` (public, one per level gained)
    - `{e:'stage', stage}`
    - `{e:'sign', matter}`
    - `{e:'tell', to, text}` for refusals, for example "You're holding less than that." or "The Mind is still taking your last offering."
- Prayer flow:
  1. Validate. `text` is a string of at most 200 characters after trimming; an empty string is allowed. `give` must be a plain object whose keys are all in `MATTER` and whose values are positive integers no greater than what the player holds, and the total must be over 0. On failure, nothing is taken.
  2. Take the tribute at once and compute `value = valueOf(give) × closeness(pos)`. The favoured matter counts ×1.5 at stage ≥ 2, and the signed matter ×2 while the sign is active; the bonuses multiply per matter.
  3. Queue `{player id, request, due: tick + TRAVEL_TICKS}`. Only one may be pending per player, and `cooldown` blocks praying again.
  4. On `due`, call `mind.decide(request)`. A sync result is applied at once. A Promise is applied in the first `step()` after it settles. A rejection, or a `checkDecision` failure, falls back to `new ScriptedMind().decide(request)`.
  5. Apply the decision:
     - `addProgress` with the value, plus an extra 20% toward `glow` on a twist
     - `cleanLooks`, plus a 30° hue nudge toward `mindHue` on a twist
     - feed `MindState` (`fed`, `total`, `asked[direction] += value`)
     - adjust mood: +0.1 if the favoured matter was given, otherwise −0.05, clamped to ±1, and decaying by 0.01 a tick toward 0
     - emit `granted`, `stage` (on change) and `held`
     - set `cooldown = PRAY_COOLDOWN`
     - mark beings and mind as changed
  6. This works the same whether the player is online.
- Signs: at stage ≥ 3, every 200 ticks pick a seeded matter, set `state.sign` and `signUntil = tick + 200`, and emit `sign`.

- [ ] **Step 1: Write the failing tests in `test/ascent-prayer.test.ts`**
  - **Tribute is taken and progress builds.** A player holding 10 hydrogen at the Mind prays "make me multicellular", giving 10.
    - Holdings drop to 0 at once.
    - No grant appears before `TRAVEL_TICKS`.
    - After that, `progress.cells === 10`.
    - Two more such prayers (after the cooldown) grant cells level 1.
  - **Closeness:** the same prayer from 100 units away adds 5.
  - **Bad give is rejected and nothing is taken:** `{hydrogen: 11}` while holding 10, `{hydrogen: -1}`, `{hydrogen: 1.5}`, `{gold: 1}`, `{}`, `'all'`, and a text of 201 characters. Each one leaves holdings unchanged and emits a `tell` with `to`.
  - A second prayer while one is pending is refused with a `tell`.
  - **Leaving doesn't cancel a prayer:** a player who leaves while their prayer is pending still gets the progress.
  - **Async Mind:** a `Mind` returning `Promise.resolve({direction:'flagella'})` applies it on the step after it settles (`await` a microtask in the test).
  - **Failing Minds fall back:** a Mind returning `Promise.reject(new Error())`, one returning `{direction:'wings'}`, and one returning `null` each fall back to the scripted choice, and the player still gains the value.
  - **Prayers touch only the praying player:** a prayer naming another player ("make Bo slow") changes only the praying player.
  - **Stages:** feeding a total of 300 value emits `{e:'stage', stage:2}`, and `mind.favour` becomes the most-fed matter.
  - **Stage-3 twist:** with a stubbed `rng` that gives `roll < 0.3`, a stage-3 universe adds +20% toward `glow`.
  - **Signs:** a stage-3 universe emits `sign` within 200 ticks, and the signed matter counts double.
- [ ] **Step 2:** Run `node --test test/ascent-prayer.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the prayer flow in `universe.ts` as specified.
- [ ] **Step 4:** Run `node --test test/ascent-prayer.test.ts test/ascent-universe.test.ts`. Expected: PASS.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: prayers, tribute and a Mind that grows".

### Task 6: Saving, hostile messages and a playthrough

**Files:**
- Modify: `src/shared/ascent/universe.ts`
- Test: `test/ascent-save.test.ts`, `test/ascent-playthrough.test.ts`
- Modify: `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Produces:
  - `Universe.save(): { v: 1; game: 'ascent'; seed; tick; nextId; clouds: [id: number, now: Holdings][]; mind: MindState; pending: { id: number; request: MindRequest; due: number }[]; beings: { id; name; code; x; y; z; held; body; looks; progress }[] }`
  - `static Universe.load(s, rng?, mind?): Universe`
- `load` must tolerate missing or extra fields. Unknown matter or direction keys are dropped, and missing ones become 0. Pending prayers resolve on the first `step()` at or after `due`.

- [ ] **Step 1: Write the failing tests**
  - **`ascent-save.test.ts`:**
    - **Round trip:** save, `JSON.parse(JSON.stringify(...))` and load, with a pending prayer, drained clouds, a stage-2 Mind and a levelled body. The loaded universe's `welcome()` (minus `k`) deep-equals the original's, and the pending prayer then resolves.
    - **Hostile save:** loading a save with `held: {gold: 5}` and `body: {wings: 3}` drops both.
    - **Hostile messages:** `command()` with `null`, `42`, `{t:'pray', give: {__proto__: {hydrogen: 5}}}`, a huge string, and `{t:'move', d: {length: 3}}` neither throws nor changes state.
  - **`ascent-playthrough.test.ts`:** a scripted loop for 1 to 4 players with `seeded()` rng. Each player flies to the nearest nebula, gathers until full, flies to the Mind and prays "make me multicellular" with everything held, and repeats. Within 6000 ticks, every player reaches cells ≥ 1 and the Mind reaches stage 2.
- [ ] **Step 2:** Run `node --test test/ascent-save.test.ts test/ascent-playthrough.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `save`/`load`, and harden `command` with `Object.hasOwn` checks.
- [ ] **Step 4:** Run `npm test`. Expected: every test passes, the island's included.
- [ ] **Step 5:** Run `npm run typecheck && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: saving, hostile input and a full playthrough".

### Task 7: The server: a shared room and a universe room

**Files:**
- Create: `src/server/room.ts`, `test/live-ascent.ts`
- Modify: `src/server/index.ts`, `wrangler.jsonc`, `package.json` (script `test:live:ascent`), `AGENTS.md` (Commands, Files, how it fits together), `CHANGELOG.md`

**Interfaces:**
- Produces, in `room.ts`:
  - `interface Game<P> { tick: number; join(name: string, code?: string): { ok: true; player: P } | { ok: false; error: string }; leave(p: P): void; command(p: P, m: unknown): void; step(): void; welcome(p: P): object; delta(): { e?: GameEvent[] }; save(): object }`
  - `abstract class Room<G extends Game<P>, P extends { id: number }> extends DurableObject<Env>`, with these abstract members:
    - `protocol: number`
    - `create(seed: number): G`
    - `load(saved: any): G`
    - `privateTo(e: GameEvent): number | null`
    - `urgent(d: object): boolean`
  - The body is today's `WorldRoom` logic, unchanged in behaviour: seats, allowance, the 20-second join limit, the 12-connection cap, kicking on a second tab, saving every 40 ticks, pausing when empty.
- Produces, in `index.ts`:
  - `WorldRoom extends Room<World, Player>`:
    - `protocol = PROTOCOL`
    - `privateTo = e => e.e === 'tell' ? e.to : null`
    - `urgent = d => d.e?.some(e => e.e === 'law')`
  - `UniverseRoom extends Room<Universe, Being>`:
    - `protocol = ASCENT_PROTOCOL`
    - `privateTo = e => typeof e.to === 'number' ? e.to : null`
    - `urgent = d => !!d.e?.some(e => e.e === 'granted' || e.e === 'stage')`
  - Routing: `/ws/<10>` goes to `WORLDS` and `/wsu/<10>` to `UNIVERSES`, with the same Origin and Upgrade checks.
- `wrangler.jsonc` changes:
  - add the binding `{ name: 'UNIVERSES', class_name: 'UniverseRoom' }`
  - add the migration `{ tag: 'v2', new_sqlite_classes: ['UniverseRoom'] }`
  - set `run_worker_first: ['/ws/*', '/wsu/*']`

- [ ] **Step 1: Write `test/live-ascent.ts`**, modelled on `test/live.ts`. It:
  - opens 4 connections to `ws://localhost:8787/wsu/<random 10>`
  - checks that each gets a `welcome` with 60 clouds
  - has one send `move` and checks that the others see its position change within 2 seconds
  - sends a hostile `pray` and checks that nothing crashes
  - checks that a 5th player is refused

  Add `"test:live:ascent": "node test/live-ascent.ts"` to `package.json`.
- [ ] **Step 2:** With `npm run dev` running, run `npm run test:live:ascent`. Expected: FAIL (404 on `/wsu/`).
- [ ] **Step 3:** Implement `room.ts`, both room classes, the routing and the wrangler changes.
- [ ] **Step 4:** Restart `npm run dev`, then run `npm run test:live:ascent && npm run test:live`. Expected: both pass. The island is unchanged.
- [ ] **Step 5:** Run `npm run typecheck && npm test && npm run check:context`. Expected: clean.
- [ ] **Step 6:** Commit with the message "Ascent: a server room for universes, sharing the island's room code".

### Task 8: Client plumbing: connection, addresses, front page

**Files:**
- Modify: `src/client/net.ts`, `src/client/room.ts`, `src/client/main.ts`, `test/client.test.ts`, `AGENTS.md`, `CHANGELOG.md`
- Create: `src/client/ascent/app.ts`. In this task it's only the join page and a placeholder that connects and shows "Connected".

**Interfaces:**
- Produces:
  - `Connection` gains a fourth constructor argument `opts: { path: string; protocol: number } = { path: '/ws/', protocol: PROTOCOL }`. Its handler types become generic: `Connection<W, D>` with `Handlers<W, D>`. Island callers keep working without changes.
  - `universeFrom(text: string): string | null` in `room.ts` matches `/u/<10>` or a bare 10-character code typed into the universe join box.
  - `startUniverse(room: string): void`, exported from `ascent/app.ts`.
- `main.ts` changes:
  - routing is now `universeFrom(location.pathname)` → `startUniverse`, else the island as today
  - the front page gets a section "New, and early: The Ascent" with the button "Make a new universe", which goes to `/u/<random 10>`
- localStorage keys for universes are `physzikz:universe:<room>`.

- [ ] **Step 1: Add failing tests to `test/client.test.ts`**
  - `universeFrom('https://x.dev/u/abcde12345')` gives `'abcde12345'`.
  - `universeFrom('/w/abcde12345')` gives `null`.
  - `roomFrom('/u/abcde12345')` gives `null`, so the island can't take universe links.
- [ ] **Step 2:** Run `node --test test/client.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the changes. The placeholder app joins via `/wsu/` with `ASCENT_PROTOCOL` and shows "Connected to a universe".
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Check in the browser. With `npm run dev`, open `http://localhost:8787`, click "Make a new universe", enter a name, and see "Connected to a universe". Then open `/w/<code>` and confirm the island still plays.
- [ ] **Step 6:** Run `npm run check:context`, then commit with the message "Ascent: addresses, connection and a way in from the front page".

### Task 9: Drawing space and flying through it

**Files:**
- Create: `src/client/ascent/scene.ts`, `src/client/ascent/controls.ts`
- Modify: `src/client/ascent/app.ts`, `src/client/style.css`, `AGENTS.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `AWelcome`, `ADelta`, `APos`, `BeingView`, `MindView`, `generateSpace`, `stats`, `moveStep`, `MATTER_COLOR`.
- Produces:
  - `class SpaceScene`, with:
    - `constructor(el: HTMLElement, seed: number)`
    - `setClouds(rows: [number, number][])`
    - `setBeings(v: BeingView[], me: number)`
    - `setPositions(p: APos[], me: number)`
    - `setMind(m: MindView)`
    - `flare(matter: Matter)`
    - `stream(fromId: number)`
    - `onFrame: (dt: number) => void`
    - `camera: THREE.PerspectiveCamera`
  - `class Flight`, with:
    - `constructor(canvas: HTMLElement, send: (m: object) => void)`
    - `yaw`, `pitch`
    - `predict(pos: [number, number, number], speed: number, dtMs: number): [number, number, number]`
- Drawing (art direction is the builder's call, within "dark, glowing, eerie"):
  - **Clouds:** additive-blended point clouds in the colour of their dominant matter. Density follows the current total over the starting total.
  - **Stars:** a far star field.
  - **The Mind:** a glowing core at the origin. Its size grows with `stage`, it pulses faster with `mood`, and from stage 2 it's tinted with `MATTER_COLOR[favour]` (its tastes, shown through the world).
  - **Other beings:** built from their body and looks:
    - `cells` spheres in a cluster
    - `symmetry` radial copies of tails (`flagella`) and spikes (spiky shape)
    - a translucent shell for `membrane`
    - an emissive material for `glow`
    - hue from `looks.hue`
    - long and flat shapes stretch or squash the cluster
  - Name labels are drawn as text sprites from canvas `fillText`, never HTML.
- Controls:
  - **Mouse:** click to lock the pointer; the mouse looks around.
  - **Keys:** W/S forward and back along the view, A/D strafe, Space up, Shift down.
  - **Messages:** send `{t:'move', d, yaw}` only when the direction changes, at most 8 times a second.
  - **Own position:** predicted each frame with `moveStep` scaled by `dtMs / TICK_MS`. It snaps to the server position when it's more than 3 units off, and otherwise eases 10% per frame.
  - **Escape** releases the pointer.

- [ ] **Step 1:** Implement the scene and controls, and wire them into `app.ts` in place of the placeholder.
- [ ] **Step 2:** Run `npm run typecheck && npm test`. Expected: clean.
- [ ] **Step 3: Check in the browser.** With `npm run dev`, open a universe in two browser profiles.
  - Clouds and the Mind are visible.
  - Flying feels smooth.
  - The other player appears and moves.
  - Flying into a nebula drains it, visibly.
  - Take a screenshot.
- [ ] **Step 4:** Run `npm run check:context`, then commit with the message "Ascent: space you can see and fly through".

### Task 10: Praying, the HUD and chat

**Files:**
- Create: `src/client/ascent/prayer.ts`
- Modify: `src/client/ascent/app.ts`, `src/client/style.css`, `AGENTS.md` (add the "The Ascent" section's decisions: scripted Mind first, prayers reach only yourself, no tribute lost), `README.md` (one paragraph), `CHANGELOG.md`

**Interfaces:**
- Consumes: the `pray` and `say` commands; the `held`, `prayed`, `granted`, `stage`, `sign`, `say` and `tell` events.
- Produces: `class PrayerBox`, with:
  - `constructor(root: HTMLElement, send: (m: object) => void)`
  - `setHeld(h: Holdings)`
  - `setCloseness(c: number)`
  - `open()`, `close()`, `isOpen`
- The prayer box:
  - **Opening:** press P, or use the "Pray" button. It releases the pointer.
  - **Contents:** a text field (200 characters max), and one row per matter held. Each row has a number box from 0 to the amount held, plus a "give all" toggle.
  - **Worth:** a live line reading "Worth about N to the Mind", using `valueOf × closeness`. It adds "closer to the Mind is worth more" when closeness is under 1.
  - **Offer:** the button sends `pray` and closes the box.
  - **Refusals:** text from `tell` appears in the box's status line.
- HUD:
  - what you're holding, against your hold
  - the Mind's stage name
  - a one-line body summary (cells, speed, reach)
  - a chat line, opened with Enter, that sends `say`. Chat bubbles are text-only.
- Feedback:
  - `prayed` streams particles from that being to the Mind (`scene.stream`)
  - `granted` for me shows a short wordless pulse; for others, their creature is rebuilt from the next `b`
  - `stage` gives a universe-wide flash
  - `sign` flares clouds of that matter (`scene.flare`)
  - No text reply from the Mind, ever.

- [ ] **Step 1:** Implement `prayer.ts`, the HUD and chat, and wire up the events.
- [ ] **Step 2:** Run `npm run typecheck && npm test`. Expected: clean.
- [ ] **Step 3: Check in the browser.** Use two profiles.
  - Gather hydrogen, then pray "make me multicellular, blue" next to the Mind, three times.
  - The tribute streams away, and after the third prayer your creature, seen by the other profile, gains a second cell and turns blue.
  - The "Worth" line halves far from the Mind.
  - A bad amount can't be sent.
  - Chat works.
  - The island still works at `/w/…`.
  - Take screenshots.
- [ ] **Step 4:** Run `npm run test:live && npm run test:live:ascent` against `npm run dev`. Expected: both pass.
- [ ] **Step 5:** Run `npm run check:context`, then commit with the message "Ascent: pray, offer tribute, and watch yourself change".

---

**After Task 10:** follow the executor's final review. Don't deploy: only the owner deploys. The work stays on its branch until the owner merges it.
