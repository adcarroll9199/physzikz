import test from 'node:test';
import { checkSeeds } from './seeds.ts';

// Split across files so node runs the batches at the same time.
test('islands from seeds 51 to 100', () => checkSeeds(51, 100));
