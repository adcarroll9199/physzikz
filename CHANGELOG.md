# Changelog

What changed, newest first. Every commit that changes code or settings adds a
line here (see "Keeping the context current" in AGENTS.md). Write for the
people playing: what's different for them, and anything a developer must know.

## 2026-12-18

- Everyone now sees when a friend arrives for the first time, in both the
  island and The Ascent. Before, only people coming back (or the first one
  in) were announced.
- The Ascent: an Invite button in every universe shows its link (with Copy
  link) and your private code. The front page's join box now takes universe
  links as well as world links, so pasting a friend's /u/ link takes you to
  their universe instead of doing nothing.
- The Ascent: the Mind can now think. With an Anthropic API key set as a
  Cloudflare secret (see README), each prayer is read by Claude Haiku 5.5,
  which understands what you meant and chooses how you change. It stays
  silent unless you make an offering and ask it to speak or help; then it
  answers in a line or two that only you see. Without a key, after 200 such
  prayers a day per universe, or if Claude is slow or down, the old
  word-matching Mind answers, so no offering is ever lost. Adds the
  `@anthropic-ai/sdk` package.

- The Ascent: the Mind no longer has a body floating at the centre of space.
  It shows itself only through flashes, shining clouds and your offerings
  rising and dissolving into the dark. Offerings are now worth the same
  wherever you pray from.
- The Ascent: after praying or chatting you can look around again straight
  away, without clicking (if you close the prayer with Escape, a hint asks
  for one click). Tab now opens the prayer box too, as well as P.
- The Ascent: the mouse wheel sets how fast you fly, from a tenth of your
  body's top speed up to all of it. The corner shows your speed out of your
  top speed. The server still caps everyone at their body's top speed.

## 2026-12-17

- The Ascent, a new game being built (not playable yet): matter and seeded
  universes of gas clouds, bodies that grow step by step, and a scripted Mind
  that reads prayers. Beings can fly through clouds and gather from them,
  then pray: offerings are destroyed and grow their bodies, and the Mind grows
  curious, then willful. Universes save, prayers on their way included.
  The server runs universes at /wsu/, sharing its room code with the island.
  The front page has "Make a new universe"; universe links look like /u/….
  In a universe you fly in first person among glowing clouds, see the Mind
  at the centre and see your friends as creatures.
  Press P to pray: say what you want, choose what to offer and see what
  it's worth. Offerings stream to the Mind; it answers by changing you.
- Walking into deep water drowns you (back to the village, your mined tally at
  zero), unless water is ice or gravity is off. Hovering over deep water warns
  you. A law that makes water safe while someone is sinking rescues them. PROTOCOL 5.
- Handoff documents for anyone working on the code with their own AI assistant:
  `AGENTS.md` (also read through `CLAUDE.md`) and this changelog, kept in step
  with the code by `npm run check:context` on every commit, on GitHub, and
  before every deploy. Deploying now requires a clean, pushed copy of `main`.
- Rules can name players who are online: `burn @Bo`, `when @Bo swears do …`.
  A named player pays the rule's price to undo it, from anywhere; its author
  can still erase it for free. Freezing now leaves 6 seconds of mercy. PROTOCOL 4.
- The Terminal window closes by itself when you walk away from the Terminal.
- Penalties: `player.swears` and `player.says <word>` triggers, and `burn`
  (catch fire, die, start over with your own tally at zero) and `freeze`
  actions. PROTOCOL 3.
- Players type their own laws in a pop-up Terminal window, with suggestions,
  limits, and prices that rise with how drastic a law is and with instability.
  Gravity can be switched off. PROTOCOL 2.
- One click mines one rock or tree; no more automatic mining of the next one.
- Harder to end up in separate worlds by accident: "Join a friend's world" box,
  a notice when you're alone, reconnecting when a connection goes quiet.
- First version: a four-player island with editable physics, hosted on
  Cloudflare.
