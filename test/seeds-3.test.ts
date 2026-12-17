import test from 'node:test';
import { checkSeeds } from './seeds.ts';

// Split across files so node runs the batches at the same time.
test('islands from seeds 101 to 150', () => checkSeeds(101, 150));
