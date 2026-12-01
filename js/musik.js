// Hintergrundmusik – wird im Browser erzeugt. Eigene Kompositionen, frei nutzbar (keine Rechte Dritter).

export const STUECKE = {
  spannung: "Spannung (düster, pulsierend)",
  detektiv: "Detektiv (geheimnisvoll, tickend)",
  ruhig: "Ruhig (sanfte Flächen)",
  treibend: "Treibend (Beat, energisch)",
};

const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

let rausch = null;
function rauschPuffer(ac) {
  if (!rausch || rausch.sampleRate !== ac.sampleRate) {
    rausch = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = rausch.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return rausch;
}

function huellkurve(ac, t, { a = 0.01, d = 0.2, s = 0, r = 0.1, dauer = 0.2, laut = 0.3 }) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(laut, t + a);
  g.gain.linearRampToValueAtTime(Math.max(laut * s, 0.0001), t + a + d);
  g.gain.setValueAtTime(Math.max(laut * s, 0.0001), t + Math.max(dauer, a + d));
  g.gain.linearRampToValueAtTime(0.0001, t + Math.max(dauer, a + d) + r);
  return g;
}

function osz(ac, ziel, t, freq, typ, env, filter = null, verstimmt = 0) {
  const o = ac.createOscillator();
  o.type = typ;
  o.frequency.value = freq;
  o.detune.value = verstimmt;
  const g = huellkurve(ac, t, env);
  let kette = o;
  if (filter) {
    const f = ac.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = filter; f.Q.value = 0.7;
    kette = o.connect(f);
  }
  kette.connect(g).connect(ziel);
  o.start(t);
  o.stop(t + (env.dauer || 0.2) + (env.r || 0.1) + 0.05);
}

const I = {
  flaeche(ac, z, t, noten, dauer, laut = 0.05, hell = 900) {
    for (const n of noten) for (const dt of [-8, 8]) {
      osz(ac, z, t, hz(n), "sawtooth", { a: dauer * 0.3, d: 0.1, s: 1, r: dauer * 0.4, dauer: dauer * 0.9, laut }, hell, dt);
    }
  },
  bass(ac, z, t, n, dauer, laut = 0.28) {
    osz(ac, z, t, hz(n), "triangle", { a: 0.008, d: dauer * 0.6, s: 0.4, r: 0.08, dauer: dauer * 0.8, laut }, 500);
  },
  zupf(ac, z, t, n, laut = 0.12) {
    osz(ac, z, t, hz(n), "triangle", { a: 0.003, d: 0.25, s: 0, r: 0.05, dauer: 0.25, laut }, 2400);
  },
  kick(ac, z, t, laut = 0.6) {
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = ac.createGain();
    g.gain.setValueAtTime(laut, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(z); o.start(t); o.stop(t + 0.4);
  },
  geraeusch(ac, z, t, { dauer = 0.05, typ = "highpass", freq = 7000, laut = 0.08 }) {
    const q = ac.createBufferSource(); q.buffer = rauschPuffer(ac);
    const f = ac.createBiquadFilter(); f.type = typ; f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.setValueAtTime(laut, t); g.gain.exponentialRampToValueAtTime(0.001, t + dauer);
    q.connect(f).connect(g).connect(z); q.start(t, Math.random() * 0.5); q.stop(t + dauer + 0.02);
  },
  hihat(ac, z, t, laut = 0.05) { I.geraeusch(ac, z, t, { dauer: 0.045, freq: 8000, laut }); },
  klatsch(ac, z, t, laut = 0.12) { I.geraeusch(ac, z, t, { dauer: 0.16, typ: "bandpass", freq: 1700, laut }); },
  tick(ac, z, t, hoch, laut = 0.06) {
    osz(ac, z, t, hoch ? 2400 : 1800, "sine", { a: 0.001, d: 0.03, s: 0, r: 0.01, dauer: 0.03, laut });
  },
};

// Jedes Stück: Tempo, Akkordfolge (MIDI-Noten), und was pro Takt passiert
const MUSTER = {
  spannung: {
    bpm: 88,
    akkorde: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [52, 56, 59]], // Am Am F E
    takt(ac, z, t, schlag, akk, nr) {
      I.flaeche(ac, z, t, akk.map((n) => n - 12), schlag * 4, 0.035, 700);
      for (let i = 0; i < 8; i++) I.bass(ac, z, t + i * schlag / 2, akk[0] - 24, schlag / 2, i % 2 ? 0.16 : 0.24);
      I.kick(ac, z, t, 0.45); I.kick(ac, z, t + 2 * schlag, 0.35);
      for (let i = 0; i < 8; i++) I.hihat(ac, z, t + i * schlag / 2, i % 2 ? 0.025 : 0.04);
      if (nr % 2 === 1) I.zupf(ac, z, t + 3.5 * schlag, akk[2] + 12, 0.06);
    },
  },
  detektiv: {
    bpm: 100,
    akkorde: [[50, 53, 57], [50, 53, 57], [55, 58, 62], [57, 61, 64]], // Dm Dm Gm A
    takt(ac, z, t, schlag, akk, nr) {
      I.flaeche(ac, z, t, akk, schlag * 4, 0.025, 600);
      const lauf = [0, 3, 7, 10, 12, 10, 7, 3];
      lauf.forEach((s, i) => I.zupf(ac, z, t + i * schlag / 2, akk[0] - 12 + s, 0.11));
      for (let i = 0; i < 4; i++) I.tick(ac, z, t + i * schlag, i % 2 === 0);
      I.kick(ac, z, t, 0.3);
      if (nr % 4 === 3) I.klatsch(ac, z, t + 3.5 * schlag, 0.07);
    },
  },
  ruhig: {
    bpm: 72,
    akkorde: [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 53]], // Cmaj7 Am7 Fmaj7 G7
    takt(ac, z, t, schlag, akk) {
      I.flaeche(ac, z, t, akk, schlag * 4, 0.03, 1100);
      I.bass(ac, z, t, akk[0] - 12, schlag * 3.5, 0.18);
      [0, 1, 2, 3, 2, 1, 2, 3].forEach((k, i) => I.zupf(ac, z, t + i * schlag / 2, akk[k] + 12, 0.05));
    },
  },
  treibend: {
    bpm: 112,
    akkorde: [[52, 55, 59], [48, 52, 55], [43, 47, 50], [50, 54, 57]], // Em C G D
    takt(ac, z, t, schlag, akk, nr) {
      I.flaeche(ac, z, t, akk, schlag * 4, 0.028, 1300);
      for (let i = 0; i < 4; i++) {
        I.kick(ac, z, t + i * schlag, 0.5);
        I.hihat(ac, z, t + i * schlag + schlag / 2, 0.05);
        I.bass(ac, z, t + i * schlag + schlag / 2, akk[0] - 12, schlag / 2, 0.22);
      }
      I.klatsch(ac, z, t + schlag, 0.1); I.klatsch(ac, z, t + 3 * schlag, 0.1);
      if (nr % 2) [0, 1, 2, 1].forEach((k, i) => I.zupf(ac, z, t + (i + 4) * schlag / 2 + schlag * 2, akk[k] + 12, 0.07));
    },
  },
};

// Erzeugt 8 Takte; die Takte 5–8 sind die nahtlose Schleife (loopStart/loopEnd).
// So geht es schnell, egal wie lang das Video ist.
export async function musikRendern(name, rate = 48000) {
  const m = MUSTER[name];
  if (!m) return null;
  const takt = (60 / m.bpm) * 4;
  const laenge = 0.05 + takt * 8;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ac = new OAC(2, Math.ceil(laenge * rate), rate);
  const summe = ac.createGain();
  const komp = ac.createDynamicsCompressor();
  komp.threshold.value = -18; komp.ratio.value = 4;
  summe.connect(komp).connect(ac.destination);
  const schlag = 60 / m.bpm;
  let nr = 0;
  for (let t = 0.05; t < laenge - 0.01; t += schlag * 4, nr++) {
    m.takt(ac, summe, t, schlag, m.akkorde[nr % m.akkorde.length], nr);
  }
  const puffer = await ac.startRendering();
  // Lautstärke angleichen, damit alle Stücke gleich laut sind
  let spitze = 0;
  for (let c = 0; c < puffer.numberOfChannels; c++) {
    const d = puffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) spitze = Math.max(spitze, Math.abs(d[i]));
  }
  const g = spitze > 0 ? 0.8 / spitze : 1;
  for (let c = 0; c < puffer.numberOfChannels; c++) {
    const d = puffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= g;
  }
  puffer.loopStart = 0.05 + takt * 4;
  puffer.loopEnd = laenge;
  return puffer;
}
