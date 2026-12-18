# Physzikz

A small island for four people. Mine it, then spend the ore on rewriting the
code the world runs on.

## Play on this computer

    npm install      (first time only)
    npm run dev

Open http://localhost:8787 and make a world.

## The Ascent (new, and early)

A second game lives in the same place. Press "Make a new universe" on the
front page. You and up to three friends start as specks in a dark universe of
gas clouds. Fly into clouds to gather matter, then press Tab or P to pray to
the Mind, which is everywhere and nowhere: offer what you hold and say what you'd like to become. The Mind
grows as it's fed, and changes your body in return, but never answers in words.

## Put it online

You need a free Cloudflare account: https://dash.cloudflare.com/sign-up

1. `npx wrangler login` opens a browser page. Approve it there.
2. `npm run deploy` builds and uploads the game. The first time, it may ask you
   to choose a workers.dev name. That becomes part of your address.
3. Open the address it prints, make a world, and send your friends the link from
   the Invite button.

Run `npm run deploy` again whenever the game changes. Worlds are kept; anyone
playing is disconnected for a moment and rejoins by itself.

## How it works

- One link is one world. Everyone must open the same link to play together.
  Up to four people can be in it at once.
- Anyone with the link can join, so share it only with your group.
- Each character has a private code (under Invite) for playing on another device.
- A world pauses and saves when the last person leaves.

## Working on the code with an AI assistant

Start with [AGENTS.md](AGENTS.md): how the game fits together, every file,
the decisions already made, and the rules for changing it. Claude Code,
ChatGPT's Codex, Cursor and similar tools read it automatically. If you use a
chat app that can't see the repository, attach AGENTS.md, CHANGELOG.md and the
files you want changed.

Every change to the code must also update CHANGELOG.md, and AGENTS.md if it's
now wrong. A check enforces this on every commit (after `npm install`), on
GitHub, and before deploying.

## Changing the game

| To change | Edit |
|---|---|
| Laws, options, prices, instability | `src/shared/laws.ts` |
| Words, limits and prices for typed laws | `src/shared/lawscript.ts` |
| What counts as swearing | `src/shared/swears.ts` |
| The island | `src/shared/map.ts` |
| How the world behaves | `src/shared/world.ts` |
| How it looks | `src/client/scene.ts`, `src/client/style.css` |

Check your work with `npm test` and `npm run typecheck`. With `npm run dev`
running, `npm run test:live` connects four real players.

Changing the island changes the ground in existing worlds too, so start a new
world afterwards.
