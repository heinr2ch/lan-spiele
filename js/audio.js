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
export class Rekorder {
  async start() {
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
