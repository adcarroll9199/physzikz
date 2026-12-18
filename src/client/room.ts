/** Finds the world in whatever someone pastes: a link, a path, or just the code. */
export function roomFrom(text: string): string | null {
  const s = text.trim().toLowerCase();
  return s.match(/\/w\/([a-z0-9]{10})(?![a-z0-9])/)?.[1] ?? (/^[a-z0-9]{10}$/.test(s) ? s : null);
}

/** The same for universes of The Ascent, whose links have /u/ in them. */
export function universeFrom(text: string): string | null {
  const s = text.trim().toLowerCase();
  return s.match(/\/u\/([a-z0-9]{10})(?![a-z0-9])/)?.[1] ?? (/^[a-z0-9]{10}$/.test(s) ? s : null);
}

/** What the front page's join box was given: an island world or a universe, and its code. A bare code is an island. */
export function placeFrom(text: string): { kind: 'world' | 'universe'; id: string } | null {
  if (/\/u\/[a-z0-9]{10}(?![a-z0-9])/i.test(text)) return { kind: 'universe', id: universeFrom(text)! };
  const id = roomFrom(text);
  return id ? { kind: 'world', id } : null;
}
