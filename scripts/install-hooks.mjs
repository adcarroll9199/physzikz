// Runs on `npm install`. Points git at this repo's hooks in .githooks/, so the
// context check runs on every commit. Does nothing outside a git checkout.
import { execFileSync } from 'node:child_process';

try {
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks']);
} catch { /* not a git checkout, such as an unpacked download */ }
