# Physzikz: design

**Intent.** A browser game for four friends. They share a small world, mine it,
and spend what they mine on rewriting the code that world runs on. The fun is
breaking physics together and then living with the result.

**Approved in chat** on 2026-12-17. Items marked *(my call)* were not discussed.

## Goals
- Four players live in one blocky 3D island, click-to-walk, names and chat overhead.
- The Terminal in the village shows the world's laws as short lines of code.
  Players spend ore to change parts of a line. Changes reach everyone at once.
- About 12 laws. Numbers cost common ore; behaviour costs rare ore.
- Broken physics is the progression: low gravity opens the floating islands,
  walk-through stone opens the deep mine.
- Big changes add instability, which causes drifting rocks and odd creatures.
- Any law can be rolled back. The world can never be ruined for good.
- World and characters persist. A player returns with a name and private code.
- Hosted on Cloudflare's free plan. Laptop first, usable on phones.

## Non-goals
Quests, trading, player combat, cooking, fishing, bosses, large maps, typing real code.

## Anti-goals
A law change that traps someone, or a game that needs coding knowledge.

## Approaches considered
1. Upgrade cards: simple, but only planned outcomes.
2. **Editable lines (picked):** feels like hacking, no coding skill needed,
   combinations nobody planned.
3. Typing real code: most freedom, excludes non-coders, hard to keep stable.

## Decisions *(my call)*
- Mined ore goes into one shared bank, so the group decides what to rewrite.
- Each world has its own unguessable link; at most four players online per world.
- Four event rules have an editable trigger and action ("when rock.mined ->
  explode"), which is where the unplanned combinations come from.
- Instability is the sum of the active changes, so rolling back lowers it.
- Rollback is free and works from anywhere; rewriting needs you at the Terminal.
- A Home button always returns you to the village.
- Creatures eat rocks and can be caught for glitch shards. Nobody can die.
- The world pauses when nobody is online, which also keeps hosting free.
