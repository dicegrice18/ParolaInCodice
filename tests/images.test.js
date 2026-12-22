import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { WORDS } from '../js/words.js';
import { pictureOf } from '../js/ui.js';

test('ogni parola ha il suo disegno e non ci sono file inutilizzati', () => {
  assert.deepEqual(WORDS.filter((w) => !existsSync(pictureOf(w))), []);
  assert.equal(readdirSync('img/parole').length, WORDS.length);
});
