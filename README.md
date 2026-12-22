# Parola in Codice

Gioco di parole a squadre per tablet e telefoni, ispirato alle regole di *Nome in Codice* (Codenames) di Vlaada Chvátil.
Progetto amatoriale non ufficiale: grafica e lista di parole sono originali.

- **`tavolo.html`** (iPad): griglia 5×5 di parole casuali, punteggio e tempo.
- **`capo.html`** (telefono): chiave segreta estratta a caso, indizi e gestione del turno.

## Come si gioca

1. Sull'iPad apri **Apri il tavolo**: compaiono un codice QR e un codice di 6 caratteri.
2. I due capi inquadrano il QR e scelgono la squadra. Con un solo telefono c'è “Un solo telefono per entrambi i capi”.
3. Un capo preme **Estrai la chiave**: 9 parole a chi inizia, 8 agli altri, 7 passanti, 1 assassino.
4. **Inizia la partita** fa partire il tempo. Il capo di turno dà l'indizio, la squadra tocca le carte sull'iPad.
5. Il turno passa con un errore, finiti i tentativi (numero + 1), con **Passa il turno** o allo scadere dei 5 minuti.

L'iPad deve restare acceso sulla pagina: è lui l'arbitro della partita. Se la pagina si ricarica, la partita riprende.

## Pubblicazione su GitHub Pages

In *Settings → Pages* scegliere *Deploy from a branch*, ramo `main`, cartella `/ (root)`.
Con il piano gratuito di GitHub il repository deve essere pubblico.

## Come funziona

Pagine statiche, senza compilazione né server propri. Tavolo e telefoni si scambiano messaggi tramite relay MQTT
pubblici e gratuiti (`js/net.js`), cifrati con una chiave ricavata dal codice stanza. I relay non hanno garanzie di servizio:
se ne usano tre insieme e ne basta uno. Chi conosce il codice può entrare nella stanza, quindi il gioco si basa sulla
correttezza dei giocatori, come quello da tavolo.

| File | Contenuto |
| --- | --- |
| `js/game.js` | regole, senza interfaccia né rete |
| `js/words.js` | lista delle parole, modificabile |
| `js/net.js` | collegamento tra i dispositivi |
| `js/table.js`, `js/boss.js` | tavolo e telefono |

```bash
npm start
```

```bash
npm test
```

## Disegni

Ogni parola ha un disegno in `img/parole/`, con lo stesso nome in minuscolo e senza accenti (`CAFFÈ` → `caffe.svg`).
Una parola senza file viene mostrata senza disegno.

- [OpenMoji](https://openmoji.org), licenza [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): ritagliati.
- [game-icons.net](https://game-icons.net) (Lorc, Delapouite e altri autori), licenza [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/): ricolorati e con contorno.
- I personaggi in `img/` sono originali.

Librerie incluse: [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), font Barlow Condensed (OFL).
