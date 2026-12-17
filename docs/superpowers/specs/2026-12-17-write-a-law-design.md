# Write a law: design

**Intent.** Players type their own laws at the Terminal. Guardrails keep the
world playable, and drastic laws cost more than silly ones.

**Approved in chat** on 2026-12-17. Items marked *(my call)* were not discussed.

## Approaches
1. **The game's own small language (picked).** Instant, free, exact.
2. Plain English translated by AI. Needs a paid account and can misread. It
   would sit on top of 1, so it can come later.
3. Real code. Ruled out: it can't be priced or kept safe.

## What players get
- The Terminal is a small pop-up window with a prompt, like a programmer's
  terminal. It suggests words and shows price, instability and a plain
  description before Enter. Mistakes explain themselves and cost nothing.
- `gravity = 0.45`: any number within limits for an existing law.
- `when tree.cut at night do launch everyone`: their own rules, with optional
  `at night`, `at day`, `chance 25%`, amounts, targets and one `and`.
- `every 30 seconds do ...` *(my call)*.
- The click-to-choose list stays, as a second tab *(my call)*.

## Prices
Power of the effect x amount x who it touches x how often it fires, less for
conditions. Numbers are priced by distance from normal, between fixed points.
Everything costs more as instability rises (double at 100%).
Fixed points from chat: trees sideways 25 copper; gravity 0 = 150 iron,
60 crystal, 25 voidstone; tree.cut at night launch everyone = 60 iron, 15 crystal.

## Guardrails
Known words only. Hard limits on every number. Six written rules per world.
Chain and per-tick limits still apply. No words exist for accounts, chat or
the bank. Erasing and rolling back are free from anywhere, except for rules
that name someone (see below).

## Zero gravity
Walk over water and walls; rocks drift. When it ends, anyone over water washes
up in the village.

## Penalties (asked for on 2026-12-17)
Example given: "if you swear in the chat, your character catches on fire and
you die (aka reset)". *(All details below are my call.)*
- Triggers `player.swears` (editable list in `src/shared/swears.ts`) and
  `player.says <word>`. Effects `burn` and `freeze`, on player, others or everyone.
- Dying: three seconds alight, then back to the village with the personal mined
  tally at zero. The bank is shared, so it is not touched.
- Six seconds of mercy after dying, so no rule can trap someone in a loop.

## Drowning (asked for on 2026-12-17)
Asked for: players can walk into the water and die, unless rules allow walking
on water. *(Details are my call.)* Walking in means clicking water: paths to
land never cross it. About 1.5 seconds of sinking, then the usual death. Being
put over water by others or by a law changing still washes you up alive.

## Naming players (asked for on 2026-12-17)
Asked for: rules that target a player by name, which that player can undo by
paying the Terminal. Only people in the game right now can be named.
*(The rest is my call.)*
- `burn @Bo`, or `when @Bo swears do ...`. The @ is optional when typing unless
  the name is also a word of the language.
- Undoing costs the rule's own price plus the current instability surcharge,
  from the shared bank. The author can erase it for free; anyone else pays.
- Paying works from anywhere, because the rule may be what keeps them away.
- Leaving the game pauses the rule; it applies again when they return.
- Aiming at someone costs 1.5x. Six seconds of mercy now follow a thaw too.
