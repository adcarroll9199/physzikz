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
