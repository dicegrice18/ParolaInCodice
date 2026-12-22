// Piccoli aiuti condivisi tra tavolo e telefono.
export const $ = (id) => document.getElementById(id);
export const NAMES = { red: 'rossi', blue: 'blu' };

export function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

export function formatTime(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function clueText(clue) {
  if (!clue) return '';
  const n = clue.num === 'inf' ? 'senza limiti' : clue.num;
  return clue.word ? `${clue.word}: ${n}` : `Indizio a voce: ${n}`;
}

/** Nome del file del disegno: CAFFÈ → img/parole/caffe.svg */
export const pictureOf = (w) =>
  `img/parole/${w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}.svg`;

/** Carta con disegno e parola. `src` sostituisce il disegno (agenti sulle carte scoperte). */
export function makeCard(word, src = pictureOf(word)) {
  const card = el('button', 'card');
  const img = el('img');
  img.alt = '';
  img.decoding = 'sync';
  img.draggable = false;
  img.onerror = () => img.remove(); // parola aggiunta senza disegno
  img.src = src;
  card.append(img, el('span', '', word));
  card.style.setProperty('--fit', wordSize(word));
  return card;
}

/** Dimensione del testo in base alla lunghezza, per stare in una riga. */
export const wordSize = (w) => Math.min(1, 8 / w.length).toFixed(2);

let toastTimer;
export function toast(text) {
  const t = $('toast');
  // Con un dialog aperto il messaggio finirebbe dietro lo sfondo: lo spostiamo dentro.
  (document.querySelector('dialog[open]') ?? document.body).append(t);
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

/** Conferma. Risolve true/false. */
export function ask(text, yes, no = 'Annulla') {
  return new Promise((resolve) => {
    const d = el('dialog', 'ask');
    const ok = el('button', 'primary', yes);
    const cancel = el('button', 'quiet', no);
    const row = el('div', 'actions');
    row.append(cancel, ok);
    d.append(el('p', '', text), row);
    ok.onclick = () => d.close('yes');
    cancel.onclick = () => d.close();
    d.onclose = () => { const t = $('toast'); if (d.contains(t)) document.body.append(t); d.remove(); resolve(d.returnValue === 'yes'); };
    document.body.append(d);
    d.showModal();
  });
}

/** Evita che lo schermo si spenga durante la partita. */
export function keepAwake() {
  let lock = null;
  const request = async () => {
    if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* riprova al prossimo tocco */ }
  };
  document.addEventListener('visibilitychange', request);
  document.addEventListener('pointerup', request);
  request();
}
