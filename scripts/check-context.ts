// Keeps AGENTS.md and CHANGELOG.md in step with the code, so anyone who checks
// out the repo gets context that matches it. See the end of AGENTS.md.
//
//   node scripts/check-context.ts                  does the docs match the code?
//   node scripts/check-context.ts --commit MSGFILE  also checks the commit being made
//   node scripts/check-context.ts --range A..B      also checks each commit in a range

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { WORDS } from '../src/shared/lawscript.ts';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lines = (s: string) => s.split('\n').filter(Boolean);
const problems: string[] = [];
const agents = readFileSync('AGENTS.md', 'utf8');
const ticked = new Set([...agents.matchAll(/`([^`]+)`/g)].map((m) => m[1]));

/** Changes to these don't need a changelog line, and they needn't be listed in AGENTS.md. */
const isDoc = (f: string) => f.endsWith('.md') && !f.startsWith('.github/') || f === 'package-lock.json' || f === '.gitignore';

// 1. Every file in git (or about to be committed) is listed, and every listed path exists.
// Files that git doesn't know about, like personal notes, are left alone.
const files = lines(git('ls-files', '--cached')).filter((f) => existsSync(f));
for (const f of files) if (!isDoc(f) && !ticked.has(f)) problems.push(`${f} is not listed under "Files" in AGENTS.md. Add a line saying what it's for.`);
for (const t of ticked) {
  if (/^([\w.-]+\/)*[\w.-]+\.(ts|mjs|js|json|jsonc|md|html|css|yml)$/.test(t) && !existsSync(t)) problems.push(`AGENTS.md mentions ${t}, which doesn't exist. Remove it or fix the path.`);
}
for (const f of ['CLAUDE.md', 'CHANGELOG.md']) if (!existsSync(f)) problems.push(`${f} is missing.`);

// 2. Every npm script is explained.
const scripts = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {});
for (const s of scripts.filter((s) => !/^(pre|post)|^prepare$/.test(s))) {
  const how = s === 'test' ? 'npm test' : `npm run ${s}`;
  if (!ticked.has(how)) problems.push(`The npm script "${s}" is not under "Commands" in AGENTS.md as \`${how}\`.`);
}

// 3. The version handshake matches.
const protocol = /export const PROTOCOL = (\d+)/.exec(readFileSync('src/shared/world.ts', 'utf8'))?.[1];
if (!agents.includes(`PROTOCOL = ${protocol}`)) problems.push(`src/shared/world.ts has PROTOCOL = ${protocol}, but AGENTS.md says otherwise. Update it under "How it fits together".`);

// 4. The whole law language is described.
for (const [kind, words] of Object.entries(WORDS)) {
  for (const w of words) if (!ticked.has(w)) problems.push(`The ${kind} word "${w}" is not described under "The law language" in AGENTS.md.`);
}

// 5. Changes to code come with a changelog line.
function checkChange(changed: string[], message: string, what: string) {
  const code = changed.filter((f) => !isDoc(f));
  if (!code.length || changed.includes('CHANGELOG.md') || /^Context-unchanged: *\S/m.test(message)) return;
  problems.push(`${what} changes ${code.slice(0, 3).join(', ')}${code.length > 3 ? ' and more' : ''} without a line in CHANGELOG.md. ` +
    'Say what changed there (and update AGENTS.md if anything in it is now wrong). If nothing is worth telling, add "Context-unchanged: <why>" to the commit message.');
}
const flag = process.argv[2], arg = process.argv[3];
if (flag === '--commit') {
  checkChange(lines(git('diff', '--cached', '--name-only')), readFileSync(arg, 'utf8'), 'This commit');
} else if (flag === '--range') {
  for (const sha of lines(git('rev-list', '--no-merges', arg))) {
    checkChange(lines(git('diff-tree', '--no-commit-id', '--name-only', '-r', '--root', sha)), git('log', '-1', '--format=%B', sha), `Commit ${sha.slice(0, 7)}`);
  }
} else if (flag) {
  console.error(`Unknown option ${flag}.`); process.exit(2);
}

if (problems.length) {
  console.error(`The project context is out of date:\n${problems.map((p) => `  - ${p}`).join('\n')}\n\nSee "Keeping the context current" in AGENTS.md.`);
  process.exit(1);
}
console.log('Context matches the code.');
