import * as G from './game.js';
import { WORDS } from './words.js';
import { openRoom, randomCode, isLocal } from './net.js';
import { $, NAMES, formatTime, clueText, makeCard, toast, ask, keepAwake } from './ui.js';
import qrcode from '../vendor/qrcode.mjs';

const STORE = 'pic-table';
const HEARTBEAT = 3000;
const SILENCE = 15000; // un capo che tace da tanto è considerato scollegato
const AGENTS = { red: 'img/capo-red.svg', blue: 'img/capo-blue.svg', neutral: 'img/passante.svg', assassin: 'img/assassino.svg' };
const params = new URLSearchParams(location.search);
const testTurnMs = isLocal ? Number(params.get('turnms')) : 0; // solo per i test in locale

let { code, state, used } = load() ?? fresh();
let room = null;
let seq = Date.now(); // cresce sempre, anche dopo un ricaricamento
let acks = [];
let online = false;
let shownEvent = state.event?.n ?? 0;
// Dopo un ricaricamento diamo ai capi già seduti il tempo di farsi risentire.
const lastSeen = Object.fromEntries(Object.values(state.seats).filter(Boolean).map((id) => [id, Date.now()]));
const away = (team) => state.seats[team] !== null && Date.now() - (lastSeen[state.seats[team]] ?? 0) > SILENCE;
let shownOpen = new Set(state.revealed.flatMap((r, i) => (r ? [i] : [])));

function fresh() {
  const d = G.dealWords(WORDS);
  return { code: randomCode(), used: d.used, state: G.newGame({ words: d.words, turnMs: testTurnMs || G.DEFAULT_TURN_MS }) };
}
function load() {
  try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; }
}
function save() {
  localStorage.setItem(STORE, JSON.stringify({ code, state, used }));
}

function broadcast() {
  const now = Date.now();
  const { endsAt, pausedLeft, ...rest } = state;
  room?.send({ seq: ++seq, acks, ...rest, away: { red: away('red'), blue: away('blue') }, paused: G.isPaused(state), remaining: G.remaining(state, now) });
}

function changed() {
  save();
  broadcast();
  render();
}

function run(cmd) {
  if (cmd.type === 'newGame') {
    const boss = Object.values(state.seats).includes(cmd.from);
    if (cmd.from !== 'table' && !(boss && state.phase === 'over' && cmd.gameNo === state.gameNo)) return 'Non puoi farlo ora.';
    const d = G.dealWords(WORDS, used);
    used = d.used;
    const { seats, turnMs, gameNo, event } = state;
    state = { ...G.newGame({ words: d.words, turnMs, seats, gameNo: gameNo + 1 }), event };
    return null;
  }
  if (cmd.type === 'sit') {
    // Il posto di un capo scollegato può essere preso da un altro telefono.
    for (const t of ['red', 'blue']) if ((cmd.role === t || cmd.role === 'both') && away(t)) state.seats[t] = null;
  }
  G.tick(state, Date.now());
  return G.apply(state, cmd, Date.now());
}

const local = (type, data = {}) => {
  const err = run({ from: 'table', type, gameNo: state.gameNo, turnNo: state.turnNo, ...data });
  if (err) toast(err);
  changed();
};

function onMessage(msg) {
  if (!msg || typeof msg.from !== 'string' || msg.from === 'table') return;
  lastSeen[msg.from] = Date.now();
  if (msg.type === 'ping') return renderSeats();
  if (msg.type === 'hello') return broadcast();
  // I telefoni ripetono il comando finché non vedono la conferma: va eseguito una volta sola.
  if (typeof msg.id !== 'string' || acks.some(([id]) => id === msg.id)) return broadcast();
  acks = [...acks.slice(-9), [msg.id, run(msg)]];
  changed();
}

async function connect() {
  room?.close();
  room = null;
  online = false;
  const mine = code;
  const r = await openRoom(code, 'table', {
    onMessage: (m) => { if (mine === code) onMessage(m); },
    onStatus: (ok) => { online = ok; if (ok) broadcast(); renderSeats(); },
  });
  room = r;
  renderJoin();
}

/* ---------- Schermo ---------- */

function renderJoin() {
  const url = new URL('capo.html', location.href);
  url.search = isLocal ? location.search : '';
  url.hash = code;
  const qr = qrcode(0, 'M');
  qr.addData(url.href);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
  $('qr').href = url.href;
  $('code').textContent = code;
}

function renderSeats() {
  for (const t of ['red', 'blue']) {
    const id = state.seats[t];
    const live = id && !away(t);
    $(`seat-${t}`).textContent = !id ? 'manca il capo' : live ? '' : 'capo scollegato';
    $(`seat-text-${t}`).textContent = `Capo dei ${NAMES[t]}: ${!id ? 'in attesa' : live ? 'collegato' : 'scollegato'}`;
    document.querySelector(`[data-free=${t}]`).hidden = !id;
  }
  $('net').textContent = online ? '' : 'Connessione a internet in corso…';
}

function statusText(s) {
  if (s.phase === 'lobby') return s.seats.red && s.seats.blue ? 'I capi estraggono la chiave' : 'In attesa dei capi';
  if (s.phase === 'ready') return `Iniziano i ${NAMES[s.first]}`;
  if (s.phase === 'over') return `Vincono i ${NAMES[s.winner]}`;
  if (G.isPaused(s)) return 'Pausa';
  return `Turno dei ${NAMES[s.turn]}`;
}
function detailText(s) {
  if (s.phase === 'over') return s.reason === 'assassin' ? `I ${NAMES[G.other(s.winner)]} hanno contattato l’assassino` : 'Tutte le parole scoperte';
  if (s.phase === 'clue') return 'Il capo pensa all’indizio';
  if (s.phase === 'guess') return clueText(s.clue);
  return '';
}

function render() {
  const s = state;
  document.body.dataset.turn = s.phase === 'over' ? s.winner : s.turn ?? s.first ?? '';
  document.body.dataset.phase = s.phase;
  $('status').textContent = statusText(s);
  $('clue').textContent = detailText(s);
  for (const t of ['red', 'blue']) $(`left-${t}`).textContent = G.left(s, t) ?? '–';

  $('board').replaceChildren(...s.words.map((word, i) => {
    const card = makeCard(word, s.revealed[i] ? AGENTS[s.key[i]] : undefined);
    if (s.revealed[i]) {
      card.classList.add('open', s.key[i]);
      if (!shownOpen.has(i)) card.classList.add('turning');
    }
    else if (s.phase === 'over') card.classList.add('peek', s.key[i]);
    card.disabled = s.revealed[i] || s.phase !== 'guess' || G.isPaused(s);
    card.onclick = () => touch(i);
    return card;
  }));
  shownOpen = new Set(s.revealed.flatMap((r, i) => (r ? [i] : [])));

  const lobby = s.phase === 'lobby';
  $('new-words').hidden = !lobby;
  $('new-game').hidden = lobby;
  $('pause').hidden = !G.isRunning(s);
  $('pause').textContent = G.isPaused(s) ? 'Riprendi' : 'Pausa';
  $('minutes').disabled = G.isRunning(s);
  $('minutes').value = String(s.turnMs / 60000);
  renderSeats();
  renderTimer();
  announce();
}

function renderTimer() {
  const ms = G.remaining(state, Date.now());
  $('timer').textContent = state.phase === 'over' ? '' : formatTime(ms);
  $('timer').classList.toggle('low', G.isRunning(state) && ms <= 30000);
}

function announce() {
  const e = state.event;
  if (!e || e.n === shownEvent) return;
  shownEvent = e.n;
  if (e.type === 'start' && $('menu').open) $('menu').close();
  if (e.type === 'timeout') { toast(`Tempo scaduto per i ${NAMES[e.team]}`); beep(220, 0.7); }
  if (e.type === 'pass') toast(`I ${NAMES[e.team]} passano il turno`);
  if (e.type === 'invalid') toast(`Indizio dei ${NAMES[e.team]} non valido`);
  if (e.type === 'bonus') toast(`Penalità: scoperta ${e.word}`);
  if (e.type === 'reveal' && state.phase !== 'over') toast(`${e.word}: ${{ red: 'agente rosso', blue: 'agente blu', neutral: 'ignaro passante', assassin: 'assassino!' }[e.kind]}`);
}

async function touch(i) {
  const { gameNo, turnNo } = state;
  if (await ask(`Contattare ${state.words[i]}?`, 'Contatta')) local('reveal', { i, gameNo, turnNo });
}

let audio;
document.addEventListener('pointerup', () => { audio ??= new AudioContext(); audio.resume(); });
function beep(freq, len = 0.08) {
  if (audio?.state !== 'running') return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.15, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + len);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + len);
}

/* ---------- Comandi ---------- */

$('menu-btn').onclick = () => $('menu').showModal();
$('close-menu').onclick = () => $('menu').close();
$('menu').addEventListener('close', () => document.body.append($('toast')));
$('new-words').onclick = () => local('newGame');
$('pause').onclick = () => local(G.isPaused(state) ? 'resume' : 'pause');
$('new-game').onclick = async () => {
  if (state.phase === 'over' || await ask('Interrompere questa partita e iniziarne una nuova?', 'Nuova partita')) local('newGame');
};
$('new-room').onclick = async () => {
  if (!await ask('Creare una nuova stanza? I capi dovranno collegarsi di nuovo.', 'Nuova stanza')) return;
  ({ code, state, used } = fresh());
  shownEvent = 0;
  acks = [];
  save();
  render();
  connect();
};
$('minutes').onchange = (e) => { state.turnMs = Number(e.target.value) * 60000; changed(); };
document.querySelectorAll('[data-free]').forEach((b) => {
  b.onclick = async () => {
    const team = b.dataset.free;
    if (await ask(`Liberare il posto di capo dei ${NAMES[team]}?`, 'Libera')) local('free', { team });
  };
});

let lastSecond = null;
function loop() {
  if (G.tick(state, Date.now())) changed();
  renderTimer();
  const sec = Math.ceil(G.remaining(state, Date.now()) / 1000);
  if (G.isRunning(state) && !G.isPaused(state) && sec !== lastSecond && sec <= 10 && sec > 0) beep(660);
  lastSecond = sec;
}
setInterval(loop, 200);
setInterval(() => { broadcast(); renderSeats(); }, HEARTBEAT);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  loop();
  room?.refresh();
});

save();
render();
renderJoin();
connect();
keepAwake();
if (!G.isRunning(state) && state.phase !== 'over') $('menu').showModal();
