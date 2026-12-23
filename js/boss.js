import { clueProblem, UNLIMITED, other } from './game.js?v=ea28760c';
import { openRoom, randomId, cleanCode, CODE_LENGTH } from './net.js?v=ea28760c';
import { $, NAMES, formatTime, clueText, makeCard, toast, ask, el, keepAwake } from './ui.js?v=ea28760c';

const me = localStorage.getItem('pic-me') ?? randomId();
localStorage.setItem('pic-me', me);

let room = null;
let s = null; // ultima fotografia ricevuta dal tavolo
let shown = '';
let deadline = 0;
let lastHeard = 0;
let connected = false;
let hidden = false;
let num = null;
let formTurn = '';
const pending = new Map();

const holds = (t) => s.seats[t] === me;
const running = () => s.phase === 'clue' || s.phase === 'guess';

/* ---------- Rete ---------- */

async function enter(code) {
  room?.close();
  room = null;
  s = null;
  shown = '';
  lastHeard = 0;
  connected = false;
  pending.clear();
  history.replaceState(null, '', `${location.pathname}${location.search}#${code}`);
  $('join').hidden = true;
  $('room').hidden = false;
  $('roles').hidden = $('play').hidden = true;
  $('timer').textContent = '';
  $('status').textContent = `Stanza ${code}`;
  $('substatus').textContent = 'Collegamento al tavolo…';
  const mine = code;
  const current = () => location.hash.slice(1) === mine;
  room = await openRoom(code, 'phone', {
    onMessage: (m) => { if (current()) receive(m); },
    onStatus: (ok) => {
      connected = ok;
      if (ok && current()) setTimeout(() => room?.send({ from: me, type: 'hello' }));
    },
  });
}

function receive(m) {
  if (!m || !Array.isArray(m.words) || (s && m.seq <= s.seq)) return;
  s = m;
  lastHeard = Date.now();
  deadline = performance.now() + m.remaining;
  for (const [id, err] of m.acks) {
    const p = pending.get(id);
    if (!p) continue;
    clearInterval(p);
    pending.delete(id);
    if (err) toast(err);
  }
  render();
}

function send(type, data = {}) {
  const cmd = { id: randomId(), from: me, type, gameNo: s.gameNo, turnNo: s.turnNo, ...data };
  let tries = 0;
  const go = () => {
    if (++tries > 6) {
      clearInterval(pending.get(cmd.id));
      pending.delete(cmd.id);
      return toast('Il tavolo non risponde. Riprova.');
    }
    room.send(cmd);
  };
  pending.set(cmd.id, setInterval(go, 1200));
  go();
}

setInterval(() => {
  if (!room) return;
  room.send({ from: me, type: 'ping' });
  // Connessione apparentemente viva ma muta: si rifà.
  if (document.visibilityState === 'visible' && connected && lastHeard && Date.now() - lastHeard > 15000) {
    lastHeard = Date.now() - 8000;
    room.refresh();
  }
}, 4000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastHeard > 5000) room?.refresh();
});

/* ---------- Schermo ---------- */

function render() {
  // Il tavolo rimanda lo stato ogni pochi secondi: ridisegniamo solo se è cambiato davvero.
  const { seq, acks, remaining, ...core } = s;
  const now = JSON.stringify(core) + hidden;
  if (now === shown) return;
  shown = now;

  const seated = holds('red') || holds('blue');
  const both = holds('red') && holds('blue');
  const myTeam = both ? s.turn : holds('red') ? 'red' : 'blue';
  const myTurn = running() && holds(s.turn);
  document.body.dataset.team = !seated || both ? '' : myTeam;
  document.body.dataset.turn = !seated ? '' : s.phase === 'over' ? s.winner : s.turn ?? s.first ?? '';

  $('roles').hidden = seated;
  $('play').hidden = !seated;
  for (const b of document.querySelectorAll('[data-role]')) {
    const teams = b.dataset.role === 'both' ? ['red', 'blue'] : [b.dataset.role];
    b.disabled = teams.some((t) => s.seats[t] && !s.away?.[t]);
    b.querySelector('small').textContent = b.disabled ? 'Posto occupato' : teams.some((t) => s.seats[t]) ? 'Capo scollegato: puoi prendere il suo posto' : '';
  }
  $('status').textContent = title(seated, myTurn, both);
  $('substatus').textContent = subtitle(seated, myTurn);
  if (!seated) return;

  $('key-wrap').hidden = !s.key;
  if (s.key) {
    $('key').classList.toggle('covered', hidden);
    $('key').replaceChildren(...s.words.map((word, i) => {
      const c = makeCard(word);
      if (!hidden) c.classList.add('peek', s.key[i]);
      if (s.revealed[i]) c.classList.add('done');
      const canReveal = myTurn && s.phase === 'guess';
      const canBonus = myTurn && s.phase === 'clue' && s.penalty && s.key[i] === s.turn;
      c.disabled = s.paused || s.revealed[i] || !(canReveal || canBonus);
      c.onclick = () => touch(i, canBonus);
      return c;
    }));
    for (const t of ['red', 'blue']) $(`left-${t}`).textContent = s.key.filter((k, i) => k === t && !s.revealed[i]).length;
    $('hide').textContent = hidden ? 'Mostra chiave' : 'Nascondi chiave';
  }

  const turnId = `${s.gameNo}/${s.turnNo}`;
  if (turnId !== formTurn) {
    formTurn = turnId;
    $('word').value = '';
    setNum(null);
  }
  $('clue-form').hidden = !(myTurn && s.phase === 'clue' && !s.paused);
  checkWord();

  $('team').hidden = both;
  if (!both) {
    $('team-img').src = `img/capo-${myTeam}.svg?v=ea28760c`;
    $('team-name').textContent = myTeam === 'red' ? 'Squadra rossa' : 'Squadra blu';
    $('team-role').textContent = `Sei il capo dei ${NAMES[myTeam]}`;
  }

  const ready = s.seats.red && s.seats.blue;
  $('draw').hidden = s.phase !== 'lobby';
  $('draw').disabled = !ready;
  $('start').hidden = s.phase !== 'ready';
  $('pass').hidden = !(myTurn && s.phase === 'guess' && !s.paused);
  $('pass').disabled = s.guesses < 1;
  $('pass').textContent = s.guesses < 1 ? 'Passa il turno (dopo un tentativo)' : 'Passa il turno';
  $('invalid').hidden = !(s.phase === 'guess' && holds(other(s.turn)) && !s.paused);
  $('new-game').hidden = s.phase !== 'over';
  $('pause').hidden = !running();
  $('pause').textContent = s.paused ? 'Riprendi' : 'Pausa';

  function title() {
    if (!seated) return 'Collegato al tavolo';
    if (s.phase === 'lobby') return both ? 'Capi collegati' : `Capo dei ${NAMES[myTeam]}`;
    if (s.phase === 'ready') return `Iniziano i ${NAMES[s.first]}`;
    if (s.phase === 'over') return `Vincono i ${NAMES[s.winner]}`;
    if (both || !myTurn) return `Turno dei ${NAMES[s.turn]}`;
    return 'Tocca a te';
  }
}

function subtitle(seated, myTurn) {
  if (!seated) return '';
  if (s.phase === 'lobby') return s.seats.red && s.seats.blue ? 'Potete estrarre la chiave' : 'Aspetta l’altro capo';
  if (s.phase === 'ready') return 'Studiate la chiave, poi fate partire il tempo';
  if (s.phase === 'over') return s.reason === 'assassin' ? 'Contattato l’assassino' : 'Tutte le parole scoperte';
  if (s.paused) return 'Gioco in pausa';
  if (s.phase === 'guess') return clueText(s.clue);
  if (!myTurn) return 'Il capo pensa all’indizio';
  return s.penalty ? 'Penalità avversaria: puoi scoprire una tua parola toccandola' : 'Scegli il tuo indizio';
}

async function touch(i, bonus) {
  const { gameNo, turnNo } = s;
  const text = bonus ? `Scoprire ${s.words[i]} come penalità agli avversari?` : `La squadra ha scelto ${s.words[i]}?`;
  if (await ask(text, 'Scopri')) send(bonus ? 'bonus' : 'reveal', { i, gameNo, turnNo });
}

function setNum(n) {
  num = n;
  for (const b of $('nums').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === String(n)));
}
for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, UNLIMITED]) {
  const b = el('button', '', n === UNLIMITED ? 'Senza limiti' : n);
  b.type = 'button';
  b.value = n;
  b.onclick = () => setNum(n);
  $('nums').append(b);
}

function checkWord() {
  const p = clueProblem($('word').value, s.words.filter((_, i) => !s.revealed[i]));
  $('clue-msg').textContent = p?.msg ?? '';
  $('clue-msg').className = p?.level ?? '';
  return p;
}
$('word').oninput = checkWord;

$('clue-form').onsubmit = async (e) => {
  e.preventDefault();
  const { gameNo, turnNo } = s;
  const word = $('word').value.trim();
  const p = checkWord();
  if (num === null) return toast('Scegli quante parole.');
  if (p?.level === 'block') return toast(p.msg);
  if (p && !await ask(`${p.msg} Darlo lo stesso?`, 'Dai l’indizio')) return;
  $('word').blur();
  send('clue', { word, num, gameNo, turnNo });
};

const confirmed = (id, type, text, yes) => {
  $(id).onclick = async () => {
    const { gameNo, turnNo } = s;
    if (await ask(text, yes)) send(type, { gameNo, turnNo });
  };
};
$('draw').onclick = () => send('key');
$('start').onclick = () => send('start');
$('new-game').onclick = () => send('newGame');
$('pause').onclick = () => send(s.paused ? 'resume' : 'pause');
$('hide').onclick = () => { hidden = !hidden; render(); };
confirmed('pass', 'pass', 'La squadra ha finito? Il turno passa agli avversari.', 'Passa il turno');
confirmed('invalid', 'invalid', 'Contestare l’indizio? Gli avversari perdono il turno e tu puoi scoprire una tua parola.', 'Contesta');
confirmed('leave', 'leave', 'Lasciare il posto di capo?', 'Lascia');
document.querySelectorAll('[data-role]').forEach((b) => { b.onclick = () => send('sit', { role: b.dataset.role }); });

setInterval(() => {
  if (!room) return;
  const silent = Date.now() - lastHeard > 10000;
  $('offline').hidden = !(s && silent);
  $('offline').textContent = connected ? 'Il tavolo non risponde: controlla che l’iPad sia acceso sulla pagina del gioco.' : 'Connessione persa, sto riprovando…';
  if (!s) {
    $('substatus').textContent = connected ? 'Cerco il tavolo… Se non compare, controlla il codice.' : 'Collegamento a internet…';
    return;
  }
  const show = running() && (holds('red') || holds('blue'));
  const ms = s.paused ? s.remaining : Math.max(0, deadline - performance.now());
  $('timer').textContent = show ? formatTime(ms) : '';
  $('timer').classList.toggle('low', show && ms <= 30000);
}, 200);

$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const code = cleanCode($('code-input').value);
  if (code.length !== CODE_LENGTH) return toast(`Il codice ha ${CODE_LENGTH} caratteri.`);
  enter(code);
};
function fromHash() {
  const code = cleanCode(location.hash.slice(1));
  if (code.length === CODE_LENGTH) enter(code);
}
window.addEventListener('hashchange', fromHash);
fromHash();
keepAwake();
