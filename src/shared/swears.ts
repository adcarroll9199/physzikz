// Decides whether a chat message contains swearing, for the `player.swears`
// trigger. Edit ROOTS to change the house rules. Whole words only, so
// "Scunthorpe", "class" and "cocktail" are safe.

const ROOTS = ['fuck', 'motherfuck', 'shit', 'bullshit', 'bitch', 'bastard', 'ass', 'asshole', 'arse', 'arsehole', 'crap', 'damn', 'goddamn',
  'dickhead', 'piss', 'cunt', 'wank', 'bollocks', 'prick', 'twat', 'bugger'];
const ENDINGS = ['', 's', 'es', 'ed', 'er', 'ers', 'ing', 'in', 'y', 'ty', 'ter', 'ting'];
const WORDS = new Set(ROOTS.flatMap((r) => ENDINGS.map((e) => r + e)));
// Ordinary words the endings would otherwise make.
for (const ok of ['asses', 'assy', 'assed', 'asser', 'assin', 'assing', 'pricked', 'pricking', 'bastardy', 'crapin']) WORDS.delete(ok);
const LEET: Record<string, string> = { '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't' };

export function swears(text: string): boolean {
  return text.toLowerCase().split(/[\s,.?;:"()\/-]+/).some((raw) => {
    const word = raw.replace(/!+$/, '').replace(/[@431!0$57]/g, (c) => LEET[c]).replace(/[^a-z*]/g, '');
    if (word.length < 3 || !/[a-z]/.test(raw)) return false;
    // "shiiiit" counts, and so does "sh*t".
    if ([word, word.replace(/(.)\1{2,}/g, '$1$1'), word.replace(/(.)\1{2,}/g, '$1')].some((w) => WORDS.has(w))) return true;
    if (!word.includes('*') || word.replace(/\*/g, '').length < 2) return false;
    const masked = new RegExp(`^${word.replace(/\*/g, '[a-z]')}$`);
    return ROOTS.some((r) => r.length > 3 && masked.test(r));
  });
}
export const wordsIn = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
