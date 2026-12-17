import test from 'node:test';
import { checkSeeds } from './seeds.ts';

// Split across files so node runs the batches at the same time.
test('islands from seeds 1 to 50', () => checkSeeds(1, 50));
