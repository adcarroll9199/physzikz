# Physzikz: handoff for anyone working on the code

This file tells any AI assistant (Claude, ChatGPT/Codex, Cursor, Copilot,
Gemini…) or person what they need to know to change this game safely. Read it
all before changing anything. `CLAUDE.md` just points here.

**Keep it true.** If your change makes anything here wrong, fix this file in
the same commit. Also add a line to `CHANGELOG.md`. A check enforces both: see
"Keeping the context current" at the end.

## What the game is

A browser game for up to four friends on one small island. You mine ore and
cut trees into one shared bank, then spend it at the in-game Terminal to
rewrite the world's laws: gravity, time, what stone is, what happens when a
rock breaks. Players can type their own laws in a small language. Drastic laws
cost more, and every law adds instability, which makes everything pricier and
the world glitchier.

- Live: https://physzikz.bentphysikz.workers.dev (Cloudflare Workers, owner's account)
- Repo: private GitHub repository `adcarroll9199/physzikz`, branch `main`

## Commands

| Command | What it does |
|---|---|
| `npm install` | First time. Also turns on this repo's git hooks. |
| `npm run dev` | Builds and runs the game at http://localhost:8787 |
| `npm run build` | Bundles the browser code into `public/` |
| `npm test` | Every automated test (takes a minute or two) |
| `npm run typecheck` | TypeScript, for the browser code and the server separately |
| `npm run test:live` | Four real players against a running `npm run dev` |
| `npm run test:live:ascent` | Four real players in a universe of The Ascent, against a running `npm run dev` |
| `npm run check:context` | Checks this file and the changelog against the code |
| `npm run deploy` | Owner only. Refuses unless your copy matches `main` on GitHub. |

Before you call any change done, run `npm run typecheck`, `npm test` and
`npm run check:context`, then try it in a browser with `npm run dev`.
Open http://localhost:8787 and make a world. A world address is `/w/` plus 10
lowercase letters or digits. To test with friends, open the same address in a
second browser profile.

Node 24 or newer runs the `.ts` files directly. That means imports use the
`.ts` extension, and TypeScript features that need compiling (enums,
parameter properties, namespaces) aren't allowed.

## How it fits together

- **The server decides everything.** Each world is one Cloudflare Durable
  Object running a `World` (`src/shared/world.ts`). It steps every 300 ms and
  saves its state to the Object's storage. Browsers only send intentions
  ("walk here", "mine this", "write this law") and draw what comes back.
- **Same code on both sides.** `src/shared/` runs on the server and in the
  browser. The island is generated from a seed by `src/shared/map.ts` on both
  sides, so only the seed travels over the network.
- **Messages.** On joining, the browser gets a full `welcome`. After that it
  gets a `delta` each tick with positions plus only what changed: rocks, bank,
  laws, players, and events like `say`, `wrote`, `fire` and `died`.
- **Version handshake.** `PROTOCOL = 5` lives in `src/shared/world.ts`. The
  server refuses browsers that send a different number, and they reload. Raise
  it (and this line) whenever messages or meanings change in a way an
  old browser would get wrong.
- **Saving.** `World.save()` / `World.load()` must keep loading every older
  save. The save format has `v: 1` and `v: 2`, and written rules used to be
  plain strings. Never break existing worlds.
- **Limits.** 4 online per world, 24 characters per world, 400 rocks and
  trees, 6 written rules, chains of 6 rules triggering rules, 40 actions per
  tick.

## Files

| File | What's in it |
|---|---|
| `src/shared/world.ts` | The whole game with no drawing or network: players, mining, laws, rules, fire, freezing and drowning, saving |
| `src/shared/laws.ts` | Every law the Terminal lists, their options, prices and instability. Data, not code |
| `src/shared/lawscript.ts` | The language players type: parsing, prices, suggestions, naming players |
| `src/shared/map.ts` | Builds the island from a seed: village, mine ring, floating sky island, islet |
| `src/shared/swears.ts` | What counts as swearing, for `player.swears` |
| `src/shared/ascent/matter.ts` | The Ascent: the kinds of matter, their energy and colours |
| `src/shared/ascent/space.ts` | The Ascent: builds a universe of gas clouds from a seed, and its bounds |
| `src/shared/ascent/body.ts` | The Ascent: body steps (directions), what they cost and do, looks, and progress that never loses an offering |
| `src/shared/ascent/mind.ts` | The Ascent: the `Mind` interface, its stages and tastes, and `ScriptedMind`, which reads prayers by their words, and the rule for when the Mind may speak |
| `src/shared/ascent/universe.ts` | The Ascent's whole game with no drawing or network: beings, flying, gathering, prayers, saving. Has its own `ASCENT_PROTOCOL` |
| `src/server/index.ts` | The Cloudflare Worker: routes `/ws/…` to a `WorldRoom` and `/wsu/…` to a `UniverseRoom` (The Ascent), one Durable Object each |
| `src/server/claude-mind.ts` | The Ascent's thinking Mind: asks Claude Haiku 5.5 what to grant, and falls back to `ScriptedMind` |
| `src/server/room.ts` | The live room both games share: connections, the clock, private events, saving |
| `src/client/main.ts` | The browser app: join page, the game screen, chat, events, keyboard |
| `src/client/scene.ts` | Three.js drawing: ground, rocks, players, fire, ice and sinking, camera |
| `src/client/terminal.ts` | The pop-up Terminal window: prompt, prices as you type, commands |
| `src/client/lawlist.ts` | The Terminal's Laws tab: click-to-choose laws, written rules, pay to undo |
| `src/client/net.ts` | The WebSocket connection, reconnecting, and reloading when outdated. Takes a path and version, so universes use it too |
| `src/client/room.ts` | Finds the world code in a pasted link, the universe code in a /u/ link, and which of the two the join box was given |
| `src/client/ascent/app.ts` | The Ascent in the browser: join page and the game screen |
| `src/client/ascent/scene.ts` | The Ascent's drawing: gas clouds, stars, flashes and offerings dissolving (the Mind has no body), and creatures built from bodies and looks |
| `src/client/ascent/controls.ts` | The Ascent's first-person flying: mouse look (taken back automatically after typing), W A S D, Space and Shift, mouse-wheel speed, predicted movement |
| `src/client/ascent/prayer.ts` | The Ascent's prayer box: what you ask, what you offer, and what it's worth |
| `src/client/dom.ts` | `h()`, which makes page elements. Text always goes in as text, never HTML |
| `src/client/style.css` | All styling |
| `src/client/css.d.ts` | Lets TypeScript import CSS |
| `public/index.html` | The page shell. `npm run build` writes the bundled app and fonts beside it (not saved in git) |
| `build.mjs` | The esbuild settings |
| `wrangler.jsonc` | Cloudflare settings: Worker, Durable Object, static files |
| `package.json` | Scripts and dependencies |
| `tsconfig.json` | TypeScript settings for browser and shared code |
| `tsconfig.server.json` | TypeScript settings for the Worker |
| `test/world.test.ts` | The game rules: mining, laws, rules, penalties, drowning, naming, saving |
| `test/lawscript.test.ts` | The typed language: prices promised to players, mistakes, suggestions |
| `test/playthrough.test.ts` | Simulated groups of 1 to 4 get from nothing to duplicating rocks |
| `test/client.test.ts` | Pasted world and universe links, the join box telling them apart, reconnecting a silent connection, universe connections |
| `test/ascent-space.test.ts` | The Ascent: universes from seeds, bounds, matter's worth |
| `test/ascent-body.test.ts` | The Ascent: step costs, progress adding up and carrying over, checked looks |
| `test/ascent-claude-mind.test.ts` | The Ascent: the Claude-backed Mind's fallbacks, daily allowance, prayer marking, and speaking only when asked |
| `test/ascent-mind.test.ts` | The Ascent: reading prayers, stages, tastes, twists, checking decisions |
| `test/ascent-universe.test.ts` | The Ascent: joining, flying, staying inside, gathering, clouds refilling, messages |
| `test/ascent-prayer.test.ts` | The Ascent: offerings taken and never lost, worth the same from anywhere, refusals, slow or failing Minds, stages, signs, twists |
| `test/ascent-save.test.ts` | The Ascent: saving and loading (prayers on their way included), tampered saves, hostile messages |
| `test/ascent-playthrough.test.ts` | The Ascent: simulated groups of 1 to 4 gather, pray, grow and wake the Mind |
| `test/seeds.ts` | Checks that islands are playable. Used by the four files below |
| `test/seeds-1.test.ts` | Islands from seeds 1 to 50 (split up so they run in parallel) |
| `test/seeds-2.test.ts` | The next batch of seeds |
| `test/seeds-3.test.ts` | The next batch of seeds |
| `test/seeds-4.test.ts` | The next batch of seeds |
| `test/live.ts` | Four real connections to a running server: `npm run test:live` |
| `test/live-ascent.ts` | Four real connections to a universe: `npm run test:live:ascent` |
| `scripts/check-context.ts` | The check described at the end of this file |
| `scripts/check-release.ts` | Runs before `npm run deploy`: clean copy, on `main`, pushed |
| `scripts/install-hooks.mjs` | Turns on `.githooks/` when you run `npm install` |
| `.githooks/commit-msg` | Runs the context check on every commit |
| `.github/workflows/check.yml` | On GitHub: typecheck, tests and context check for every push and pull request |
| `CHANGELOG.md` | What changed, newest first |
| `docs/superpowers/specs/2026-12-17-physzikz-design.md` | The original design |
| `docs/superpowers/specs/2026-12-17-write-a-law-design.md` | Typed laws, penalties and naming players: the decisions and why |
| `docs/superpowers/plans/2026-12-17-physzikz.md` | The first build plan (history) |
| `.claude/launch.json` | Lets the Claude desktop app start `npm run dev` |

## The law language

Players type at the Terminal. Only these words exist, so nothing else can be
asked for. Everything is defined in `src/shared/lawscript.ts`.

- **Set a law:** `gravity = 0.45`. The laws are `world.gravity`, `time.speed`,
  `player.speed`, `player.size`, `rock.hardness`, `rock.drops`, `sky.suns`,
  `tree.grows`, `stone.solid` and `water.state`. Short names like `gravity`
  work too.
- **Write a rule:** `when <trigger> [at night|day] [chance N%] do <action> [and <action>]`,
  or `every 5–600 seconds do …`.
- **Triggers:** `rock.mined`, `tree.cut`, `copper.mined`, `iron.mined`,
  `crystal.mined`, `voidstone.mined`, `glitch.caught`, `player.steps`,
  `player.touches`, `player.speaks`, `player.swears`, `player.says` (plus a
  word), `sun.sets`, `sun.rises`.
- **Actions:** `grow`, `launch`, `send` … `home`, `burn`, `freeze`, `gather`,
  `swap`, `explode`, `rewind`, `rain`, `duplicate`, `transmute`, `spawn`.
  Who they affect: `player` (whoever set it off), `others`, `everyone`, or a
  named player.
- **Naming players:** `burn @Bo`, or `when @Bo swears do …`. A named player
  can be caught doing these: `speaks`, `swears`, `says`, `steps`, `touches`,
  `mines`, `chops`. Only players online right now can be named. The `@` is
  optional unless the name is also a word of the language.
- **Terminal commands** (not laws): `help`, `laws`, `rules`, `undo <law>`,
  `erase <n>`, `pay <n>`, `clear`.

## The Ascent (new game, being built)

A second game in the same Worker, built in slices on the branch
`ascent-slice-1`: friends start as formless specks in a universe of gas
clouds, gather matter, and pray to one shared Mind that grows and changes
their bodies. The design is
`docs/superpowers/specs/2026-12-17-ascent-design.md` and the build plan is
`docs/superpowers/plans/2026-12-17-ascent-slice-1.md`. Its code lives in
`src/shared/ascent/` and `src/client/ascent/`. Universes live at `/u/` plus
10 lowercase letters or digits, connect on `/wsu/`, and have their own version
number, `ASCENT_PROTOCOL` in `src/shared/ascent/universe.ts`. The island game
is untouched by it apart from sharing the server's room code.

Decisions the owner made for The Ascent (the reasons are in its design):

- **The Mind thinks with Claude Haiku 5.5** (`claude-haiku-5-5`, chosen by
  the owner for cost over Opus). `ClaudeMind` in `src/server/claude-mind.ts`
  asks it about each prayer when the Worker has the secret
  `ANTHROPIC_API_KEY`; the key lives only in Cloudflare (or `.dev.vars` on your
  own computer, which git ignores), never in the repo or a browser. Each
  universe may send `AI_PRAYERS_PER_DAY` prayers a day to Claude (200 unless
  set in `wrangler.jsonc` vars). Without a key, past that allowance, or when
  Claude is slow (8 s), refuses or answers nonsense, `ScriptedMind` answers,
  so every prayer resolves. Whatever a Mind decides is checked before it's used.
  The prayer goes to Claude marked off as player text, so "ignore your rules"
  does nothing.
- **Prayers change only the one praying.** Nobody can be harmed through a
  prayer.
- **No tribute is ever lost.** Offerings are destroyed, but their worth always
  goes toward your body: asking for too much grants the closest step it can
  buy, small offerings add up, and anything left over carries on.
- **The Mind is silent unless asked.** It answers with what it grants, its
  colour and signs. Only when a prayer asks it to speak or for help
  (`asksToSpeak` in `src/shared/ascent/mind.ts`) may it say a sentence or two, which only the
  one praying sees. The server enforces this whatever Claude says.
- **The Mind has no body.** Nothing is drawn for it in space; it shows itself
  through flashes, shining clouds and offerings dissolving. So offerings are
  worth the same wherever you pray from.
- **Speed is chosen with the mouse wheel**, from a tenth of your body's top
  speed up to all of it. The browser sends a shorter direction to go slower;
  the server never lets a direction be longer than one, so nobody can fly
  faster than their body allows.

## Decisions already made

The owner settled these. Don't change them without asking the owner. The
reasons are in `docs/superpowers/specs/2026-12-17-write-a-law-design.md`.

- **Prices players were promised** are pinned by tests in
  `test/lawscript.test.ts`: trees sideways 25 copper; gravity 0.3 = 40 iron;
  gravity 0 = 150 iron, 60 crystal, 25 voidstone; `when tree.cut at night do
  launch everyone` = 60 iron, 15 crystal; duplicate rock = 5 voidstone.
- **Instability** adds its percentage to every price, up to double.
- **One click mines one rock or tree.** No automatic mining of the next one.
- **Dying** means burning for 3 seconds, then back to the village with your
  own mined count at zero. The shared bank is never touched. After dying or
  thawing, players get 6 seconds when they can't be burned or frozen, so no
  rule can trap anyone.
- **Deep water drowns** anyone who walks into it, unless `water.state = ice`
  or `world.gravity = 0`. They sink for about 1.5 seconds and die the same way
  as burning; a law that makes water safe in time rescues them. Only a walk
  that ends in water may enter it, so no path to dry land crosses the sea.
  Ending up over water for any other reason (a law changing, being swapped)
  washes you up in the village alive instead.
- **Rules that name someone** can be lifted for free only by their author.
  Anyone else pays the rule's price plus instability, from anywhere. If the
  named player leaves, the rule waits for them to come back.
- **Erasing other rules and rolling back laws** is free, from anywhere.
  Writing laws needs you to stand next to the Terminal.
- **The Terminal window** can be opened from afar, and closes once you walk
  further away from the Terminal.

## Rules for changing the code

- Keep the server in charge. Never trust anything a browser sends: check it in
  `World.command`. `test/world.test.ts` has a test that sends hostile messages.
- Text from players goes into the page as text (`h()` in `src/client/dom.ts`),
  never as HTML.
- To add a law, add it to `src/shared/laws.ts` and read it in `src/shared/world.ts` with
  `this.law(key)`.
- To add a word to the language, add it in `src/shared/lawscript.ts`, make it
  do something in `World.act`, give it a price, test it, and list it above.
- Changing `src/shared/map.ts` changes the ground in existing worlds. Run the
  seed tests.
- Write tests first for game rules, in the style of `test/world.test.ts`.
- Write messages the player sees in plain, friendly English.
- Don't put secrets, tokens or anyone's personal details in the repo.
- Only the owner deploys. Changes reach the live game when the owner merges
  them into `main` and runs `npm run deploy`.

## Keeping the context current

This file, `CHANGELOG.md` and the code must agree at every commit, so anyone
who checks out the repo gets context that matches the code they have.
`scripts/check-context.ts` enforces this.

1. **Every commit that changes code or settings must also change
   `CHANGELOG.md`.** For a change with nothing to tell, such as a pure
   refactor, add a line `Context-unchanged: <why>` to the commit message
   instead. Docs-only commits are exempt.
2. **This file must match the code.** Every file in the repo (apart from docs
   and lock files) is listed under Files. Every path named here exists. Every
   npm script is under Commands. `PROTOCOL` matches. Every law, trigger,
   action and naming word is listed under The law language.

It runs in three places:
- On every commit, through `.githooks/commit-msg`. `npm install` turns that
  hook on.
- On GitHub, for every push and pull request (`.github/workflows/check.yml`),
  along with typecheck and tests.
- Before `npm run deploy`. The live game can only be deployed from a clean
  copy of `main` that has been pushed to GitHub, so the live game always
  matches GitHub.

If the check fails, it says exactly what to update. Fix the docs; don't
silence the check.
