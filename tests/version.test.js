import test from 'node:test';
import assert from 'node:assert/strict';
import { outdated } from '../tools/version.js';

test('versione dei file aggiornata (altrimenti: npm run stamp)', () => {
  assert.deepEqual(outdated(), []);
});
