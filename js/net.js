// Collegamento tavolo ↔ telefoni. GitHub Pages serve solo file statici, quindi i messaggi
// passano da relay MQTT pubblici e gratuiti, cifrati con una chiave ricavata dal codice stanza.
// Si usano più relay insieme: ne basta uno funzionante.

const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // senza I, O, 0, 1
export const CODE_LENGTH = 6;

export const randomCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => ALPHABET[b % 32]).join('');
export const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
export const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

export const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

function relays() {
  // Solo per i test in locale: ?relay=ws://localhost:9001
  const custom = isLocal && new URLSearchParams(location.search).getAll('relay');
  return custom && custom.length ? custom : RELAYS;
}

async function secrets(code) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('parola-in-codice/v1'), iterations: 200000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const room = Array.from(bits.slice(32), (b) => b.toString(16).padStart(2, '0')).join('');
  return { key, room };
}

/** Apre la stanza. `role` è 'table' o 'phone': ognuno ascolta i messaggi dell'altro. */
export async function openRoom(code, role, { onMessage, onStatus }) {
  const { key, room } = await secrets(code);
  const down = `parolaincodice/${room}/down`;
  const up = `parolaincodice/${room}/up`;
  const [pub, sub] = role === 'table' ? [down, up] : [up, down];

  const clients = relays().map((url) => {
    const c = window.mqtt.connect(url, {
      clientId: `pic_${randomId()}`,
      keepalive: 20,
      reconnectPeriod: 2500,
      connectTimeout: 8000,
      queueQoSZero: false,
    });
    c.on('connect', () => c.subscribe(sub, (err) => { if (!err) report(); }));
    c.on('close', report);
    c.on('error', () => {}); // ritenta da solo
    c.on('message', async (_topic, data) => {
      let msg;
      try {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
        msg = JSON.parse(new TextDecoder().decode(plain));
      } catch {
        return; // non è un messaggio nostro
      }
      onMessage(msg);
    });
    return c;
  });

  function report() {
    onStatus(clients.some((c) => c.connected));
  }

  return {
    async send(msg) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(msg))));
      const packet = new Uint8Array(12 + body.length);
      packet.set(iv);
      packet.set(body, 12);
      for (const c of clients) if (c.connected) c.publish(pub, packet);
    },
    /** Dopo lo sblocco dello schermo le connessioni possono sembrare vive ma non esserlo. */
    refresh() {
      for (const c of clients) if (c.connected) c.stream.destroy(); // poi si riconnette da solo
    },
    close() {
      for (const c of clients) c.end(true);
    },
  };
}
