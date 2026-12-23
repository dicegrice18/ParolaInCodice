// Aggiunge a stili, script e immagini un "?v=…" ricavato dal contenuto dei file.
// GitHub Pages lascia i file in cache per 10 minuti: senza versione, un browser può
// unire una pagina nuova a uno stile o a un modulo vecchio. Da lanciare prima di pubblicare.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const list = (dir, ext) => readdirSync(new URL(dir, root)).filter((f) => f.endsWith(ext)).map((f) => dir + f);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const strip = (s) => s.replace(/\?v=[0-9a-f]{8}/g, '');

const pages = list('./', '.html');
const scripts = list('js/', '.js');
const assets = [...scripts, ...list('css/', '.css'), ...list('img/', '.svg'), ...list('vendor/', 'js')].sort();

const hash = createHash('sha256');
for (const f of [...pages, ...assets]) hash.update(f).update(strip(read(f)));
export const version = hash.digest('hex').slice(0, 8);

const stamp = (f) => {
  const s = strip(read(f));
  return f.startsWith('js/')
    ? s.replace(/(from '\.[^']+\.m?js|img\/[^'`]+\.svg)/g, `$1?v=${version}`)
    : s.replace(/((?:src|href)="(?:css|js|img|vendor)\/[^"?]+)/g, `$1?v=${version}`);
};

export const outdated = () => [...pages, ...scripts].filter((f) => stamp(f) !== read(f));

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const files = outdated().map((f) => [f, stamp(f)]);
  for (const [f, s] of files) writeFileSync(new URL(f, root), s);
  console.log(`versione ${version}, file aggiornati: ${files.length}`);
}
