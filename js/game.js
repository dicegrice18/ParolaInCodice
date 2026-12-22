// Regole del gioco: logica pura, senza DOM né rete. Solo il tavolo (iPad) la esegue.

export const DEFAULT_TURN_MS = 5 * 60 * 1000;
export const UNLIMITED = 'inf';
export const other = (team) => (team === 'red' ? 'blue' : 'red');

function secureRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function shuffle(list, rng = secureRandom) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 25 parole a caso, evitando quelle già uscite finché il mazzo non finisce. */
export function dealWords(all, used = [], rng = secureRandom) {
  const seen = new Set(used);
  let pool = all.filter((w) => !seen.has(w));
  let nextUsed = used;
  if (pool.length < 25) {
    pool = all;
    nextUsed = [];
  }
  const words = shuffle(pool, rng).slice(0, 25);
  return { words, used: [...nextUsed, ...words] };
}

/** La chiave: 9 parole a chi inizia, 8 agli altri, 7 passanti, 1 assassino. */
export function drawKey(rng = secureRandom) {
  const first = rng() < 0.5 ? 'red' : 'blue';
  const cells = [
    ...Array(9).fill(first),
    ...Array(8).fill(other(first)),
    ...Array(7).fill('neutral'),
    'assassin',
  ];
  return { first, key: shuffle(cells, rng) };
}

export function newGame({ words, turnMs = DEFAULT_TURN_MS, seats, gameNo = 1 }) {
  return {
    gameNo,
    phase: 'lobby', // lobby → ready → clue ⇄ guess → over
    words,
    key: null,
    revealed: Array(25).fill(false),
    first: null,
    turn: null,
    turnNo: 0,
    clue: null,
    guesses: 0,
    penalty: false,
    winner: null,
    reason: null,
    turnMs,
    endsAt: null,
    pausedLeft: null,
    seats: seats ?? { red: null, blue: null },
    event: null,
  };
}

export const isRunning = (s) => s.phase === 'clue' || s.phase === 'guess';
export const isPaused = (s) => s.pausedLeft !== null;

export function remaining(s, now) {
  if (!isRunning(s)) return s.turnMs;
  if (isPaused(s)) return s.pausedLeft;
  return Math.max(0, s.endsAt - now);
}

export function left(s, team) {
  if (!s.key) return null;
  return s.key.filter((k, i) => k === team && !s.revealed[i]).length;
}

/** Tentativi ancora disponibili: numero + 1, illimitati con 0 e "senza limiti". */
export function guessesLeft(s) {
  if (s.phase !== 'guess') return 0;
  const n = s.clue.num;
  return n === 0 || n === UNLIMITED ? Infinity : n + 1 - s.guesses;
}

function emit(s, type, data = {}) {
  s.event = { n: (s.event?.n ?? 0) + 1, type, ...data };
}

function startTurn(s, team, now) {
  s.phase = 'clue';
  s.turn = team;
  s.turnNo += 1;
  s.clue = null;
  s.guesses = 0;
  s.penalty = false;
  s.pausedLeft = null;
  s.endsAt = now + s.turnMs;
}

function finish(s, winner, reason) {
  s.phase = 'over';
  s.winner = winner;
  s.reason = reason;
  s.endsAt = null;
  s.pausedLeft = null;
}

function checkWin(s) {
  for (const team of ['red', 'blue']) {
    if (left(s, team) === 0) {
      finish(s, team, 'words');
      return true;
    }
  }
  return false;
}

/** Da chiamare spesso: se il tempo è scaduto passa il turno. Ritorna true se cambia qualcosa. */
export function tick(s, now) {
  if (!isRunning(s) || isPaused(s) || now < s.endsAt) return false;
  const team = s.turn;
  startTurn(s, other(team), now);
  emit(s, 'timeout', { team });
  return true;
}

const normalize = (w) =>
  w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Controllo dell'indizio: 'block' = vietato, 'warn' = dubbio, decidono i capi. */
export function clueProblem(word, visibleWords) {
  const clue = normalize(word);
  if (!clue) return null; // indizio dato solo a voce
  for (const w of visibleWords) {
    if (normalize(w) === clue) return { level: 'block', msg: `${w} è sul tavolo: non puoi usarla come indizio.` };
  }
  if (/\s/.test(clue)) return { level: 'warn', msg: 'L’indizio dovrebbe essere una parola sola.' };
  for (const w of visibleWords) {
    const t = normalize(w);
    const stem = t.replace(/[aeiou]+$/, '');
    if ((stem.length >= 4 && clue.startsWith(stem)) || (t.length >= 4 && clue.includes(t)) || (clue.length >= 4 && t.includes(clue))) {
      return { level: 'warn', msg: `Assomiglia a ${w}, che è sul tavolo: derivati e parti di parola non valgono.` };
    }
  }
  return null;
}

export const visibleWords = (s) => s.words.filter((_, i) => !s.revealed[i]);

function reveal(s, i, now) {
  const team = s.turn;
  const kind = s.key[i];
  s.revealed[i] = true;
  s.guesses += 1;
  emit(s, 'reveal', { team, kind, word: s.words[i] });
  if (kind === 'assassin') return finish(s, other(team), 'assassin');
  if (checkWin(s)) return;
  if (kind !== team || guessesLeft(s) <= 0) startTurn(s, other(team), now);
}

/**
 * Applica un comando. `cmd.from` è il telefono che lo invia, oppure 'table' per il tavolo.
 * Ritorna null se è andato a buon fine, altrimenti il messaggio d'errore.
 */
export function apply(s, cmd, now, rng = secureRandom) {
  const { from, type } = cmd;
  const isTable = from === 'table';
  const holds = (team) => from != null && s.seats[team] === from;
  const isBoss = holds('red') || holds('blue');

  if (type === 'sit') {
    const teams = cmd.role === 'both' ? ['red', 'blue'] : [cmd.role];
    if (!teams.every((t) => t === 'red' || t === 'blue')) return 'Ruolo non valido.';
    if (isTable || typeof from !== 'string') return 'Ruolo non valido.';
    if (teams.some((t) => s.seats[t] && s.seats[t] !== from)) return 'Posto già occupato. Si può liberare dal menu del tavolo.';
    for (const t of ['red', 'blue']) if (holds(t)) s.seats[t] = null;
    for (const t of teams) s.seats[t] = from;
    return null;
  }
  if (type === 'leave') {
    for (const t of ['red', 'blue']) if (holds(t)) s.seats[t] = null;
    return null;
  }
  if (type === 'free' && isTable) {
    if (cmd.team !== 'red' && cmd.team !== 'blue') return 'Squadra non valida.';
    s.seats[cmd.team] = null;
    return null;
  }

  if (!isTable && !isBoss) return 'Solo i capi possono farlo.';
  // Un comando nato in un altro turno (rete lenta, tempo scaduto) non deve valere in quello nuovo.
  if (cmd.gameNo !== s.gameNo || cmd.turnNo !== s.turnNo) return 'Il turno è già cambiato.';

  switch (type) {
    case 'key': {
      if (isTable) return 'La chiave la estraggono i capi.';
      if (s.phase !== 'lobby') return 'La chiave è già stata estratta.';
      if (!s.seats.red || !s.seats.blue) return 'Mancano ancora dei capi.';
      Object.assign(s, drawKey(rng), { phase: 'ready' });
      emit(s, 'key', { team: s.first });
      return null;
    }
    case 'start':
      if (s.phase !== 'ready') return 'La partita non può iniziare ora.';
      startTurn(s, s.first, now);
      emit(s, 'start', { team: s.first });
      return null;
    case 'pause':
      if (!isRunning(s) || isPaused(s)) return 'Il tempo non sta scorrendo.';
      s.pausedLeft = remaining(s, now);
      s.endsAt = null;
      return null;
    case 'resume':
      if (!isPaused(s)) return 'Il gioco non è in pausa.';
      s.endsAt = now + s.pausedLeft;
      s.pausedLeft = null;
      return null;
  }

  if (!isRunning(s)) return 'La partita non è in corso.';
  if (isPaused(s)) return 'Il gioco è in pausa.';
  if (s.endsAt <= now) return 'Tempo scaduto.';

  switch (type) {
    case 'clue': {
      if (!holds(s.turn) || s.phase !== 'clue') return 'Non è il momento di dare un indizio.';
      const { num } = cmd;
      const word = typeof cmd.word === 'string' ? cmd.word.trim().slice(0, 30) : '';
      if (num !== UNLIMITED && !(Number.isInteger(num) && num >= 0 && num <= 9)) return 'Scegli un numero.';
      const problem = clueProblem(word, visibleWords(s));
      if (problem?.level === 'block') return problem.msg;
      s.clue = { word, num };
      s.phase = 'guess';
      s.penalty = false;
      emit(s, 'clue', { team: s.turn });
      return null;
    }
    case 'reveal':
      if (!isTable && !holds(s.turn)) return 'Non è il turno della tua squadra.';
      if (s.phase !== 'guess') return 'Prima serve l’indizio del capo.';
      if (!Number.isInteger(cmd.i) || cmd.i < 0 || cmd.i > 24 || s.revealed[cmd.i]) return 'Carta non valida.';
      reveal(s, cmd.i, now);
      return null;
    case 'pass':
      if (!holds(s.turn)) return 'Non è il turno della tua squadra.';
      if (s.phase !== 'guess' || s.guesses < 1) return 'La squadra deve fare almeno un tentativo.';
      {
        const team = s.turn;
        startTurn(s, other(team), now);
        emit(s, 'pass', { team });
      }
      return null;
    case 'invalid': {
      // Indizio non valido: turno finito e gli avversari possono coprire una propria parola.
      if (!holds(other(s.turn)) || s.phase !== 'guess') return 'Non puoi contestare ora.';
      const team = s.turn;
      startTurn(s, other(team), now);
      s.penalty = true;
      emit(s, 'invalid', { team });
      return null;
    }
    case 'bonus':
      if (!holds(s.turn) || s.phase !== 'clue' || !s.penalty) return 'Nessuna parola bonus disponibile.';
      if (!Number.isInteger(cmd.i) || s.key[cmd.i] !== s.turn || s.revealed[cmd.i]) return 'Scegli una parola della tua squadra.';
      s.revealed[cmd.i] = true;
      s.penalty = false;
      emit(s, 'bonus', { team: s.turn, word: s.words[cmd.i] });
      checkWin(s);
      return null;
  }
  return 'Comando sconosciuto.';
}
