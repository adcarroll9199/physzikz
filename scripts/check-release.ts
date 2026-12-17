// Runs before `npm run deploy`. The live game must always be a version that is
// on GitHub, with matching context, so everyone works from what's live.

import { execFileSync } from 'node:child_process';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const stop = (why: string) => { console.error(`Not deploying: ${why}`); process.exit(1); };

if (git('branch', '--show-current') !== 'main') stop('switch to the main branch first.');
if (git('status', '--porcelain')) stop('you have changes that are not committed. Commit them, or put them aside.');
git('fetch', '--quiet', 'origin', 'main');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('your main is not the same as main on GitHub. Pull or push first.');
execFileSync('node', ['scripts/check-context.ts'], { stdio: 'inherit' });
console.log(`Deploying ${git('rev-parse', '--short', 'HEAD')}, which matches GitHub.`);
