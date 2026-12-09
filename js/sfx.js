// Soundeffekte und Erkennungston – werden komplett im Browser erzeugt (eigene Klänge, keine Rechte Dritter).
// Klang-Bausteine: FM-Synthese (Glocken/E-Piano), gefiltertes Rauschen, Stereo-Panorama und Hall.

const OAC = () => window.OfflineAudioContext || window.webkitOfflineAudioContext;
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// ------------------------------------------------------------------ Bausteine
let rauschPuffer = null;
function rauschen(ac) {
  if (!rauschPuffer || rauschPuffer.sampleRate !== ac.sampleRate) {
    rauschPuffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = rauschPuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return rauschPuffer;
}

// Künstlicher Raum: Stereo-Nachhall aus abklingendem Rauschen
function hallRaum(ac, sekunden = 2.2, abfall = 3.2) {
  const n = Math.floor(ac.sampleRate * sekunden);
  const ir = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, abfall) * (i < 40 ? i / 40 : 1);
    }
  }
  const conv = ac.createConvolver();
  conv.buffer = ir;
  return conv;
}

function panner(ac, wert) {
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = wert; return p; }
  return ac.createGain();
}

// Klangziel: trocken + Hall-Anteil, mit Panorama
function ausgang(ctx, pan = 0, hall = 0.25) {
  const { ac, trocken, hallEingang } = ctx;
  const p = panner(ac, pan);
  p.connect(trocken);
  if (hall > 0) { const g = ac.createGain(); g.gain.value = hall; p.connect(g).connect(hallEingang); }
  return p;
}

// FM-Klang: Träger + Modulator. ratio 1 = warmes E-Piano, 3.5 = Glocke
function fm(ctx, t, freq, { dauer = 1, laut = 0.2, ratio = 1, index = 2.5, indexEnde = 0.2, attack = 0.004, pan = 0, hall = 0.3 }) {
  const { ac } = ctx;
  const traeger = ac.createOscillator();
  const mod = ac.createOscillator();
  const modTiefe = ac.createGain();
  const amp = ac.createGain();
  traeger.frequency.value = freq;
  mod.frequency.value = freq * ratio;
  modTiefe.gain.setValueAtTime(freq * index, t);
  modTiefe.gain.exponentialRampToValueAtTime(Math.max(freq * indexEnde, 0.01), t + dauer * 0.6);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(laut, t + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  mod.connect(modTiefe).connect(traeger.frequency);
  traeger.connect(amp).connect(ausgang(ctx, pan, hall));
  mod.start(t); traeger.start(t);
  mod.stop(t + dauer + 0.05); traeger.stop(t + dauer + 0.05);
}

function sinus(ctx, t, { freq, freqEnde = null, dauer = 0.3, laut = 0.3, typ = "sine", attack = 0.003, pan = 0, hall = 0.1 }) {
  const { ac } = ctx;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = typ;
  o.frequency.setValueAtTime(freq, t);
  if (freqEnde) o.frequency.exponentialRampToValueAtTime(freqEnde, t + dauer * 0.8);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(laut, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  o.connect(g).connect(ausgang(ctx, pan, hall));
  o.start(t); o.stop(t + dauer + 0.05);
}

function rauschStoss(ctx, t, { dauer = 0.3, typ = "bandpass", von = 1000, bis = null, q = 0.8, laut = 0.2, attack = 0.002, pan = 0, panBis = null, hall = 0.2 }) {
  const { ac } = ctx;
  const quelle = ac.createBufferSource();
  quelle.buffer = rauschen(ac);
  const f = ac.createBiquadFilter();
  f.type = typ; f.Q.value = q;
  f.frequency.setValueAtTime(von, t);
  if (bis) f.frequency.exponentialRampToValueAtTime(bis, t + dauer);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(laut, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  const p = panner(ac, pan);
  if (panBis !== null && p.pan) p.pan.linearRampToValueAtTime(panBis, t + dauer);
  quelle.connect(f).connect(g).connect(p);
  p.connect(ctx.trocken);
  if (hall) { const h = ac.createGain(); h.gain.value = hall; p.connect(h).connect(ctx.hallEingang); }
  quelle.start(t, Math.random()); quelle.stop(t + dauer + 0.05);
}

// ------------------------------------------------------------------ Effekte
const EFFEKTE = {
  // Uhr-Ticken (Countdown)
  tick: (c, t) => { sinus(c, t, { freq: 2300, dauer: 0.025, laut: 0.09, typ: "square", hall: 0.03 }); sinus(c, t, { freq: 900, dauer: 0.04, laut: 0.06, hall: 0.03 }); },
  // Stift kreist etwas ein
  kritzel: (c, t) => { rauschStoss(c, t, { dauer: 0.22, von: 2200, bis: 3600, q: 3, laut: 0.07, attack: 0.03, pan: 0.2, hall: 0.05 }); rauschStoss(c, t + 0.22, { dauer: 0.25, von: 3200, bis: 2000, q: 3, laut: 0.07, attack: 0.03, pan: -0.2, hall: 0.05 }); },
  // Luftzug von links nach rechts
  whoosh: (c, t) => rauschStoss(c, Math.max(0, t - 0.2), { dauer: 0.5, von: 300, bis: 3500, q: 1.2, laut: 0.16, attack: 0.3, pan: -0.7, panBis: 0.7, hall: 0.3 }),

  // Einstieg: tiefer Schlag mit Hall
  wumms: (c, t) => {
    sinus(c, t, { freq: 110, freqEnde: 38, dauer: 0.9, laut: 0.6, hall: 0.35 });
    rauschStoss(c, t, { dauer: 0.25, typ: "lowpass", von: 3000, bis: 200, laut: 0.18, hall: 0.4 });
    fm(c, t + 0.02, hz(50), { dauer: 1.4, laut: 0.08, ratio: 1.41, index: 4, hall: 0.6 });
  },

  // SMS: zweistufige Glocke
  sms: (c, t) => {
    fm(c, t, hz(88), { dauer: 0.35, laut: 0.12, ratio: 3.5, index: 1.5, pan: -0.15, hall: 0.25 });
    fm(c, t + 0.12, hz(93), { dauer: 0.6, laut: 0.12, ratio: 3.5, index: 1.5, pan: 0.15, hall: 0.3 });
  },
  empfangen: (c, t) => {
    sinus(c, t, { freq: 540, freqEnde: 920, dauer: 0.14, laut: 0.2, pan: -0.25, hall: 0.12 });
    rauschStoss(c, t, { dauer: 0.04, typ: "highpass", von: 4000, laut: 0.05, pan: -0.25, hall: 0 });
  },
  senden: (c, t) => sinus(c, t, { freq: 980, freqEnde: 560, dauer: 0.12, laut: 0.15, pan: 0.25, hall: 0.1 }),
  mail: (c, t) => {
    fm(c, t, hz(79), { dauer: 0.5, laut: 0.12, ratio: 2, index: 1.2, hall: 0.3 });
    fm(c, t + 0.09, hz(84), { dauer: 0.8, laut: 0.11, ratio: 2, index: 1.2, hall: 0.35 });
  },
  klingeln: (c, t, e) => {
    const ende = e.bis || t + 1.4;
    for (let x = t, k = 0; x < ende; x += 0.11, k++) {
      fm(c, x, hz(k % 2 ? 88 : 84), { dauer: 0.12, laut: 0.07, ratio: 3, index: 1.2, pan: k % 2 ? 0.2 : -0.2, hall: 0.15 });
    }
  },
  abheben: (c, t) => sinus(c, t, { freq: 420, freqEnde: 760, dauer: 0.14, laut: 0.16, hall: 0.15 }),
  blase: (c, t) => sinus(c, t, { freq: 480, freqEnde: 720, dauer: 0.12, laut: 0.16, hall: 0.12 }),

  // Warnzeichen: dumpfer, leicht schiefer Ton
  falsch: (c, t) => {
    fm(c, t, hz(45), { dauer: 0.45, laut: 0.22, ratio: 1.07, index: 3, indexEnde: 1, hall: 0.25 });
    sinus(c, t, { freq: 90, freqEnde: 60, dauer: 0.35, laut: 0.3, hall: 0.1 });
  },
  // Tipp: heller, sauberer Glockenschlag
  richtig: (c, t) => {
    fm(c, t, hz(81), { dauer: 0.5, laut: 0.11, ratio: 1, index: 1.5, pan: -0.1, hall: 0.3 });
    fm(c, t + 0.07, hz(88), { dauer: 0.8, laut: 0.1, ratio: 3.5, index: 1.2, pan: 0.1, hall: 0.4 });
  },
  like: (c, t) => {
    sinus(c, t, { freq: 380, freqEnde: 900, dauer: 0.12, laut: 0.22, pan: -0.4, hall: 0.15 });
    [0, 0.05, 0.1].forEach((v, i) => fm(c, t + 0.04 + v, hz(91 + i * 3), { dauer: 0.35, laut: 0.05, ratio: 3.5, index: 1, pan: -0.4 + i * 0.2, hall: 0.4 }));
  },
  teilen: (c, t) => {
    rauschStoss(c, t - 0.05, { dauer: 0.28, von: 900, bis: 5000, q: 1.4, laut: 0.12, attack: 0.15, pan: -0.2, panBis: 0.6, hall: 0.25 });
    sinus(c, t + 0.05, { freq: 700, freqEnde: 1100, dauer: 0.12, laut: 0.12, hall: 0.2 });
  },
  folgen: (c, t) => {
    fm(c, t, hz(86), { dauer: 0.4, laut: 0.12, ratio: 1, index: 1.5, pan: 0.4, hall: 0.35 });
    fm(c, t + 0.1, hz(93), { dauer: 0.9, laut: 0.12, ratio: 3.5, index: 1.2, pan: 0.4, hall: 0.5 });
  },
  pling: (c, t) => fm(c, t, hz(91), { dauer: 1.2, laut: 0.1, ratio: 3.5, index: 1.4, hall: 0.5 }),

  // Der Stempel: tiefer Schlag + trockenes „Klatsch“ + Holz
  stempel: (c, t) => {
    t += 0.1;
    sinus(c, t, { freq: 150, freqEnde: 42, dauer: 0.5, laut: 0.75, hall: 0.25 });
    rauschStoss(c, t, { dauer: 0.09, typ: "bandpass", von: 1800, q: 0.7, laut: 0.5, hall: 0.35 });
    rauschStoss(c, t, { dauer: 0.035, typ: "highpass", von: 5000, laut: 0.25, hall: 0.1 });
    fm(c, t, hz(43), { dauer: 0.25, laut: 0.18, ratio: 2.76, index: 5, indexEnde: 0.5, hall: 0.2 });
  },

  // Zahl zählt hoch: schnelle, leise Klicks
  zaehlen: (c, t, e) => {
    const ende = e.bis || t + 1.5;
    for (let x = t, k = 0; x < ende - 0.05; k++) {
      fm(c, x, hz(84 + (k % 3)), { dauer: 0.04, laut: 0.05, ratio: 3, index: 1, pan: k % 2 ? 0.2 : -0.2, hall: 0.05 });
      x += 0.045 + 0.1 * Math.pow((x - t) / (ende - t), 2);   // wird zum Ende langsamer
    }
  },
  // Kasse: „Ka-Ching“
  kasse: (c, t) => {
    rauschStoss(c, t, { dauer: 0.05, typ: "highpass", von: 3000, laut: 0.2, hall: 0.05 });
    sinus(c, t, { freq: 180, freqEnde: 90, dauer: 0.12, laut: 0.25, hall: 0.05 });
    [0, 0.02].forEach((v, i) => fm(c, t + 0.07 + v, hz(96 + i * 4), { dauer: 0.9, laut: 0.11, ratio: 3.5, index: 1.6, pan: i ? 0.3 : -0.3, hall: 0.45 }));
  },

  // ERKENNUNGSTON – je nach Kanal
  erkennung: (c, t, e) => (e.variante === "sparen" ? JINGLE_SPAREN(c, t) : JINGLE_MASCHE(c, t)),
};

// „Cle-ver ge-spart“: fröhlich aufsteigend in Dur, endet mit Münz-Klingeln
function JINGLE_SPAREN(c, t) {
  const ep = (midi, x, d, l, pan) => {
    fm(c, x, hz(midi), { dauer: d, laut: l, ratio: 1, index: 1.8, indexEnde: 0.25, pan, hall: 0.3 });
    fm(c, x, hz(midi + 12), { dauer: d * 0.6, laut: l * 0.35, ratio: 3.5, index: 1.2, pan: -pan, hall: 0.4 });
  };
  ep(72, t, 0.35, 0.16, -0.25);         // C5  „Cle-“
  ep(76, t + 0.13, 0.35, 0.16, 0.25);   // E5  „-ver“
  ep(79, t + 0.26, 0.45, 0.17, 0);      // G5  „ge-“
  const z = t + 0.44;                   // „-spart“: C-Dur mit hoher Sexte (sonnig)
  [[60, -0.3], [64, 0.3], [67, -0.15], [72, 0.15], [81, 0]].forEach(([m, p]) =>
    fm(c, z, hz(m), { dauer: 2.0, laut: 0.08, ratio: 1, index: 1.4, indexEnde: 0.15, attack: 0.008, pan: p, hall: 0.5 }));
  sinus(c, z, { freq: hz(36), dauer: 1.3, laut: 0.3, hall: 0.12 });
  // Münzen klimpern links-rechts
  [0, 0.09, 0.2, 0.34].forEach((v, i) =>
    fm(c, z + 0.06 + v, hz(100 + (i % 2) * 3), { dauer: 0.5, laut: 0.06 * Math.pow(0.7, i), ratio: 3.7, index: 1.5, pan: i % 2 ? 0.7 : -0.7, hall: 0.45 }));
}

// ERKENNUNGSTON „Mas-che er-kannt“: d-Moll (Gefahr) → D-Dur (erkannt!)
function JINGLE_MASCHE(c, t) {
  {
    const ep = (midi, x, d, l, pan) => {
      fm(c, x, hz(midi), { dauer: d, laut: l, ratio: 1, index: 2.2, indexEnde: 0.3, pan, hall: 0.35 });          // warmes E-Piano
      fm(c, x, hz(midi + 12), { dauer: d * 0.7, laut: l * 0.3, ratio: 3.5, index: 1.3, pan: -pan, hall: 0.45 }); // Glockenschimmer
    };
    ep(74, t, 0.5, 0.16, -0.25);          // D5  „Mas-“
    ep(77, t + 0.15, 0.5, 0.16, 0.25);    // F5  „-che“   (Moll-Terz = Gefahr)
    ep(81, t + 0.30, 0.6, 0.17, 0);       // A5  „er-“
    const z = t + 0.5;                    // „-kannt“: D-Dur, F wird zu Fis = Auflösung
    [[62, -0.3], [66, 0.3], [69, -0.15], [74, 0.15], [78, 0]].forEach(([m, p]) =>
      fm(c, z, hz(m), { dauer: 2.4, laut: 0.085, ratio: 1, index: 1.6, indexEnde: 0.15, attack: 0.008, pan: p, hall: 0.55 }));
    sinus(c, z, { freq: hz(38), dauer: 1.6, laut: 0.35, hall: 0.15 });                                   // Tiefe
    rauschStoss(c, z - 0.35, { dauer: 0.4, typ: "bandpass", von: 2500, bis: 7000, q: 0.6, laut: 0.025, attack: 0.33, hall: 0.2 }); // Luft-Anlauf
    // Funkeln mit Echo, das links-rechts springt
    [0, 0.19, 0.38, 0.57].forEach((v, i) =>
      fm(c, z + 0.08 + v, hz(98), { dauer: 0.7, laut: 0.06 * Math.pow(0.55, i), ratio: 3.5, index: 1.1, pan: i % 2 ? 0.75 : -0.75, hall: 0.6 }));
  }
}

// Rendert alle Effekte in einen Stereo-AudioBuffer (passend zur Videolänge)
export async function effekteRendern(ereignisse, laenge, rate = 48000) {
  const ac = new (OAC())(2, Math.ceil((laenge + 1.5) * rate), rate);
  const summe = ac.createGain();
  const begrenzer = ac.createDynamicsCompressor();
  begrenzer.threshold.value = -8; begrenzer.knee.value = 6; begrenzer.ratio.value = 10;
  begrenzer.attack.value = 0.002; begrenzer.release.value = 0.15;
  summe.connect(begrenzer).connect(ac.destination);
  const hall = hallRaum(ac);
  const hallEingang = ac.createGain();
  const hallAusgang = ac.createGain(); hallAusgang.gain.value = 0.7;
  const hallFilter = ac.createBiquadFilter();   // Hall etwas dunkler, damit nichts zischt
  hallFilter.type = "lowpass"; hallFilter.frequency.value = 4200;
  hallEingang.connect(hall).connect(hallFilter).connect(hallAusgang).connect(summe);
  const ctx = { ac, trocken: summe, hallEingang };
  for (const e of ereignisse) {
    const f = EFFEKTE[e.art];
    if (f && e.t >= 0 && e.t < laenge + 0.5) f(ctx, e.t, e);
  }
  return ac.startRendering();
}

// Nur den Erkennungston (mit Stempel) erzeugen – zum Anhören
export function erkennungstonRendern(variante = "masche", rate = 48000) {
  return effekteRendern([{ t: 0.05, art: "stempel" }, { t: 0.25, art: "erkennung", variante }], 3.2, rate);
}
