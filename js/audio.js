// Ton: Aufnahme im Browser, Aufbereiten (Stille kürzen, Filter, Lautstärke) und Mischen mit Musik.

export const RATE = 48000;

export async function dekodieren(blob) {
  const daten = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx;
  try { ctx = new AC({ sampleRate: RATE }); } catch (e) { ctx = new AC(); }
  try {
    // Promise- und ältere Callback-Variante (ältere iPhones)
    return await new Promise((ok, fehler) => {
      const p = ctx.decodeAudioData(daten, ok, fehler);
      if (p && p.then) p.then(ok, fehler);
    });
  } finally {
    ctx.close();
  }
}

function monoDaten(buffer) {
  const n = buffer.length, k = buffer.numberOfChannels;
  const out = new Float32Array(n);
  for (let c = 0; c < k; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / k;
  }
  return out;
}

// Stille am Anfang und Ende finden (relativ zur lautesten Stelle)
function stilleGrenzen(daten, rate, vor = 0.15, nach = 0.3) {
  const fenster = Math.floor(rate * 0.02);
  const pegel = [];
  for (let i = 0; i + fenster <= daten.length; i += fenster) {
    let s = 0;
    for (let j = i; j < i + fenster; j++) s += daten[j] * daten[j];
    pegel.push(Math.sqrt(s / fenster));
  }
  const max = Math.max(...pegel, 1e-9);
  const schwelle = Math.max(max * Math.pow(10, -35 / 20), Math.pow(10, -60 / 20));
  let a = pegel.findIndex((p) => p > schwelle);
  let e = pegel.length - 1 - [...pegel].reverse().findIndex((p) => p > schwelle);
  if (a < 0) return [0, daten.length];
  const start = Math.max(0, a * fenster - Math.floor(rate * vor));
  const ende = Math.min(daten.length, (e + 1) * fenster + Math.floor(rate * nach));
  return [start, ende];
}

// Gibt einen aufbereiteten Mono-AudioBuffer zurück
export async function stimmeAufbereiten(roh) {
  const daten = monoDaten(roh);
  const [start, ende] = stilleGrenzen(daten, roh.sampleRate);
  const laenge = ende - start;
  if (laenge < roh.sampleRate * 1) throw new Error("Die Aufnahme ist leer oder zu leise.");

  const ziellaenge = Math.ceil((laenge / roh.sampleRate) * RATE);
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OAC(1, ziellaenge, RATE);
  const quelle = off.createBufferSource();
  const zwischen = off.createBuffer(1, laenge, roh.sampleRate);
  zwischen.copyToChannel(daten.subarray(start, ende), 0);
  quelle.buffer = zwischen;

  const hochpass = off.createBiquadFilter();
  hochpass.type = "highpass"; hochpass.frequency.value = 85;
  const praesenz = off.createBiquadFilter();
  praesenz.type = "peaking"; praesenz.frequency.value = 3500; praesenz.gain.value = 2.5; praesenz.Q.value = 0.9;
  const kompressor = off.createDynamicsCompressor();
  kompressor.threshold.value = -24; kompressor.knee.value = 10; kompressor.ratio.value = 3;
  kompressor.attack.value = 0.005; kompressor.release.value = 0.2;

  quelle.connect(hochpass).connect(praesenz).connect(kompressor).connect(off.destination);
  quelle.start();
  const ergebnis = await off.startRendering();

  // Lautstärke angleichen: Ziel ca. -16 dB Durchschnitt, Spitzen max. -1,5 dB
  const d = ergebnis.getChannelData(0);
  let summe = 0, laut = 0, spitze = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > spitze) spitze = a;
    if (a > 0.01) { summe += d[i] * d[i]; laut++; }
  }
  const rms = Math.sqrt(summe / Math.max(laut, 1));
  let gain = Math.pow(10, -16 / 20) / Math.max(rms, 1e-6);
  gain = Math.min(gain, Math.pow(10, -1.5 / 20) / Math.max(spitze, 1e-6), 20);
  for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, d[i] * gain));
  return ergebnis;
}

// Aufnahme über das Mikrofon (mit Rauschunterdrückung des Browsers)
// iPhone (Safari ab 16.4): Im Modus "playback" ist das Mikrofon gesperrt –
// zum Aufnehmen muss die Audio-Sitzung auf "play-and-record" stehen.
export function audioModus(aufnahme) {
  try { if (navigator.audioSession) navigator.audioSession.type = aufnahme ? "play-and-record" : "playback"; } catch (e) { /* egal */ }
}

export class Rekorder {
  async start() {
    audioModus(true);
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: false, channelCount: 1 },
    });
    const typen = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
    const typ = typen.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
    this.rec = new MediaRecorder(this.stream, typ ? { mimeType: typ } : undefined);
    this.teile = [];
    this.rec.ondataavailable = (e) => e.data.size && this.teile.push(e.data);
    this.rec.start(250);
    this.startzeit = performance.now();
  }
  dauer() { return this.startzeit ? (performance.now() - this.startzeit) / 1000 : 0; }
  stop() {
    return new Promise((ok) => {
      this.rec.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop());
        audioModus(false);
        ok(new Blob(this.teile, { type: this.rec.mimeType || "audio/webm" }));
      };
      this.rec.stop();
    });
  }
}

// Einen Aufnahme-Teil zuschneiden: Stille vorne/hinten weg (für das Studio)
export function zuschneiden(buffer, vor = 0.08, nach = 0.2) {
  const daten = monoDaten(buffer);
  const [start, ende] = stilleGrenzen(daten, buffer.sampleRate, vor, nach);
  const laenge = Math.max(1, ende - start);
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const neu = new OAC(1, laenge, buffer.sampleRate).createBuffer(1, laenge, buffer.sampleRate);
  neu.copyToChannel ? neu.copyToChannel(daten.subarray(start, ende), 0) : neu.getChannelData(0).set(daten.subarray(start, ende));
  return neu;
}

// ------------------------------------------------------------------ Stimmfilter
// Voreinstellungen: Werte von 0 bis 1 (0,5 = neutral bei Bass/Klarheit)
export const FILTER_VORLAGEN = {
  natuerlich: { name: "Natürlich", bass: 0.5, klarheit: 0.5, kompressor: 0.2, rauschen: 0.2, raum: 0 },
  podcast: { name: "Podcast", bass: 0.62, klarheit: 0.65, kompressor: 0.6, rauschen: 0.5, raum: 0 },
  radio: { name: "Radio", bass: 0.7, klarheit: 0.75, kompressor: 0.85, rauschen: 0.6, raum: 0 },
  warm: { name: "Warm", bass: 0.75, klarheit: 0.4, kompressor: 0.45, rauschen: 0.4, raum: 0.1 },
  klar: { name: "Klar", bass: 0.4, klarheit: 0.8, kompressor: 0.5, rauschen: 0.5, raum: 0 },
};

// Rauschentferner (Noise-Gate): leise Stellen zwischen den Wörtern werden sanft abgesenkt
function rauschGate(daten, rate, staerke) {
  if (staerke <= 0.01) return;
  const fenster = Math.floor(rate * 0.01);
  const pegel = [];
  for (let i = 0; i < daten.length; i += fenster) {
    let s = 0;
    const ende = Math.min(daten.length, i + fenster);
    for (let j = i; j < ende; j++) s += daten[j] * daten[j];
    pegel.push(Math.sqrt(s / Math.max(1, ende - i)));
  }
  const sortiert = [...pegel].sort((a, b) => a - b);
  const grund = sortiert[Math.floor(sortiert.length * 0.1)] || 1e-5;   // Grundrauschen
  const schwelle = grund * (2 + staerke * 4);
  const tiefe = 1 - staerke * 0.9;                                    // wie stark leise Stellen abgesenkt werden
  let g = 1;
  for (let k = 0; k < pegel.length; k++) {
    const ziel = pegel[k] > schwelle ? 1 : tiefe;
    const start = k * fenster, ende = Math.min(daten.length, start + fenster);
    for (let j = start; j < ende; j++) {
      g += (ziel - g) * (ziel > g ? 0.02 : 0.0015);   // schnell auf, langsam zu
      daten[j] *= g;
    }
  }
}

function kurzerRaum(ac) {
  const n = Math.floor(ac.sampleRate * 0.45);
  const ir = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
  }
  const k = ac.createConvolver();
  k.buffer = ir;
  return k;
}

// Wendet die Filter auf eine Mono-Stimme an. Die Länge bleibt gleich (wichtig für die Bild-Zeiten).
export async function stimmeFiltern(buffer, f) {
  if (!f) return buffer;
  const rate = buffer.sampleRate;
  const daten = new Float32Array(buffer.getChannelData(0));
  rauschGate(daten, rate, f.rauschen);

  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ac = new OAC(1, daten.length, rate);
  const quelle = ac.createBufferSource();
  const b = ac.createBuffer(1, daten.length, rate);
  b.getChannelData(0).set(daten);
  quelle.buffer = b;

  const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 80; hp.Q.value = 0.7;
  const bass = ac.createBiquadFilter(); bass.type = "lowshelf"; bass.frequency.value = 160; bass.gain.value = (f.bass - 0.5) * 14;
  const matsch = ac.createBiquadFilter(); matsch.type = "peaking"; matsch.frequency.value = 320; matsch.Q.value = 1;
  matsch.gain.value = -2 * Math.max(0, f.klarheit - 0.4) * 2;          // dumpfen Bereich etwas raus
  const praesenz = ac.createBiquadFilter(); praesenz.type = "peaking"; praesenz.frequency.value = 3800; praesenz.Q.value = 0.8;
  praesenz.gain.value = (f.klarheit - 0.5) * 10;
  const luft = ac.createBiquadFilter(); luft.type = "highshelf"; luft.frequency.value = 9500; luft.gain.value = (f.klarheit - 0.5) * 6;
  const zisch = ac.createBiquadFilter(); zisch.type = "peaking"; zisch.frequency.value = 6800; zisch.Q.value = 3;
  zisch.gain.value = -Math.max(0, f.klarheit - 0.5) * 8;               // S-Laute zähmen, wenn Klarheit hoch
  const komp = ac.createDynamicsCompressor();
  komp.threshold.value = -12 - f.kompressor * 18;
  komp.ratio.value = 1.5 + f.kompressor * 4.5;
  komp.knee.value = 8; komp.attack.value = 0.006; komp.release.value = 0.15;
  const nachGain = ac.createGain(); nachGain.gain.value = 1 + f.kompressor * 0.8;

  quelle.connect(hp).connect(bass).connect(matsch).connect(praesenz).connect(luft).connect(zisch).connect(komp).connect(nachGain);
  nachGain.connect(ac.destination);
  if (f.raum > 0.01) {
    const raum = kurzerRaum(ac);
    const nass = ac.createGain(); nass.gain.value = f.raum * 0.35;
    nachGain.connect(raum).connect(nass).connect(ac.destination);
  }
  quelle.start();
  const fertig = await ac.startRendering();
  // Spitzen begrenzen
  const d = fertig.getChannelData(0);
  let sp = 0;
  for (let i = 0; i < d.length; i++) sp = Math.max(sp, Math.abs(d[i]));
  if (sp > 0.98) { const g = 0.98 / sp; for (let i = 0; i < d.length; i++) d[i] *= g; }
  return fertig;
}
