import test from 'node:test';
import assert from 'node:assert/strict';
import { WORDS } from '../js/words.js';
import * as G from '../js/game.js';

const count = (a, v) => a.filter((x) => x === v).length;

/** Partita con chiave nota: 0-8 rosse, 9-16 blu, 17-23 passanti, 24 assassino. Inizia il rosso. */
function playing() {
  const s = G.newGame({ words: WORDS.slice(0, 25), seats: { red: 'R', blue: 'B' } });
  s.key = [...Array(9).fill('red'), ...Array(8).fill('blue'), ...Array(7).fill('neutral'), 'assassin'];
  s.first = 'red';
  s.phase = 'ready';
  assert.equal(act(s, 'R', 'start'), null);
  return s;
}
const act = (s, from, type, data = {}, now = 1000) =>
  G.apply(s, { from, type, gameNo: s.gameNo, turnNo: s.turnNo, ...data }, now);
const clue = (s, num, from = s.seats[s.turn]) => act(s, from, 'clue', { word: 'xyz', num });

test('parole: uniche, abbastanza e leggibili', () => {
  assert.equal(new Set(WORDS).size, WORDS.length, String(WORDS.filter((w, i) => WORDS.indexOf(w) !== i)));
  assert.ok(WORDS.length >= 400);
  assert.deepEqual(WORDS.filter((w) => w.length > 12), []);
});

test('le parole non si ripetono finché il mazzo non finisce', () => {
  let used = [];
  const seen = new Set();
  for (let g = 0; g < Math.floor(WORDS.length / 25); g++) {
    const d = G.dealWords(WORDS, used);
    assert.equal(new Set(d.words).size, 25);
    d.words.forEach((w) => { assert.ok(!seen.has(w)); seen.add(w); });
    used = d.used;
  }
  const d = G.dealWords(WORDS, used);
  assert.equal(d.words.length, 25);
  assert.equal(d.used.length, 25);
});

test('chiave: 9/8/7/1 e squadra iniziale casuale', () => {
  const firsts = new Set();
  for (let i = 0; i < 200; i++) {
    const { key, first } = G.drawKey();
    firsts.add(first);
    assert.equal(count(key, first), 9);
    assert.equal(count(key, G.other(first)), 8);
    assert.equal(count(key, 'neutral'), 7);
    assert.equal(count(key, 'assassin'), 1);
  }
  assert.equal(firsts.size, 2);
});

test('posti: uno per capo, oppure un telefono per entrambi', () => {
  const s = G.newGame({ words: WORDS.slice(0, 25) });
  assert.equal(act(s, 'R', 'sit', { role: 'red' }), null);
  assert.ok(act(s, 'X', 'sit', { role: 'red' }));
  assert.ok(act(s, 'X', 'sit', { role: 'both' }));
  assert.ok(act(s, 'R', 'key'), 'manca il capo blu');
  assert.equal(act(s, 'B', 'sit', { role: 'blue' }), null);
  assert.ok(act(s, 'table', 'key'), 'il tavolo non estrae la chiave');
  assert.equal(act(s, 'B', 'key'), null);
  assert.equal(s.phase, 'ready');
  const t = G.newGame({ words: WORDS.slice(0, 25) });
  assert.equal(act(t, 'X', 'sit', { role: 'both' }), null);
  assert.deepEqual(t.seats, { red: 'X', blue: 'X' });
});

test('numero + 1 tentativi, poi il turno passa', () => {
  const s = playing();
  assert.ok(act(s, 'table', 'reveal', { i: 0 }), 'serve prima un indizio');
  assert.ok(clue(s, 1, 'B'), 'non tocca al blu');
  clue(s, 1);
  assert.ok(act(s, 'R', 'pass'), 'almeno un tentativo');
  act(s, 'table', 'reveal', { i: 0 });
  assert.equal(s.turn, 'red');
  act(s, 'R', 'reveal', { i: 1 });
  assert.equal(s.turn, 'blue');
  assert.equal(s.phase, 'clue');
});

test('zero e senza limiti: tentativi illimitati', () => {
  for (const num of [0, G.UNLIMITED]) {
    const s = playing();
    clue(s, num);
    for (let i = 0; i < 8; i++) assert.equal(act(s, 'table', 'reveal', { i }), null);
    assert.equal(s.turn, 'red');
  }
});

test('passante e agente avversario chiudono il turno', () => {
  for (const i of [17, 9]) {
    const s = playing();
    clue(s, 3);
    act(s, 'table', 'reveal', { i });
    assert.equal(s.turn, 'blue');
    assert.equal(G.left(s, 'blue'), i === 9 ? 7 : 8);
  }
});

test('assassino: vincono gli avversari', () => {
  const s = playing();
  clue(s, 1);
  act(s, 'table', 'reveal', { i: 24 });
  assert.deepEqual([s.phase, s.winner, s.reason], ['over', 'blue', 'assassin']);
});

test('si vince anche nel turno avversario', () => {
  const s = playing();
  for (let i = 9; i < 16; i++) s.revealed[i] = true;
  clue(s, 1);
  act(s, 'table', 'reveal', { i: 16 });
  assert.deepEqual([s.phase, s.winner], ['over', 'blue']);
});

test('tempo: a 5 minuti il turno passa, in qualunque fase', () => {
  const s = playing();
  assert.equal(G.remaining(s, 1000), 300000);
  assert.equal(G.tick(s, 300999), false);
  assert.equal(G.tick(s, 301000), true);
  assert.deepEqual([s.turn, s.phase, G.remaining(s, 301000)], ['blue', 'clue', 300000]);
  assert.ok(act(s, 'R', 'pass', { turnNo: s.turnNo - 1 }, 301001), 'comando del turno vecchio');
  assert.equal(act(s, 'B', 'clue', { word: 'xyz', num: 1 }, 301001), null);
  G.tick(s, 601000);
  assert.equal(s.turn, 'red');
});

test('pausa: il tempo si ferma e riprende', () => {
  const s = playing();
  act(s, 'B', 'pause', {}, 101000);
  assert.equal(G.tick(s, 9e9), false);
  assert.ok(act(s, 'R', 'clue', { word: 'xyz', num: 1 }, 102000));
  act(s, 'table', 'resume', {}, 500000);
  assert.equal(G.remaining(s, 500000), 200000);
});

test('indizio non valido: turno perso e parola bonus agli avversari', () => {
  const s = playing();
  clue(s, 2);
  assert.ok(act(s, 'R', 'invalid'));
  assert.equal(act(s, 'B', 'invalid'), null);
  assert.deepEqual([s.turn, s.penalty], ['blue', true]);
  assert.ok(act(s, 'B', 'bonus', { i: 0 }), 'solo parole proprie');
  assert.equal(act(s, 'B', 'bonus', { i: 9 }), null);
  assert.ok(act(s, 'B', 'bonus', { i: 10 }), 'una sola');
  assert.equal(G.left(s, 'blue'), 7);
});

test('controllo indizi', () => {
  const level = (w) => G.clueProblem(w, ['BOCCA', 'CAFFÈ', 'RE'])?.level;
  assert.equal(level('caffe'), 'block');
  assert.equal(level('boccaglio'), 'warn');
  assert.equal(level('due parole'), 'warn');
  assert.equal(level('dentista'), undefined);
  assert.equal(level('presto'), undefined);
  assert.equal(level(''), undefined);
});
