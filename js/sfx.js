// Soundeffekte – werden komplett im Browser erzeugt (keine fremden Dateien, keine Rechte-Probleme).

const OAC = () => window.OfflineAudioContext || window.webkitOfflineAudioContext;

function ton(ac, ziel, t, { freq = 880, freqEnde = null, dauer = 0.15, typ = "sine", laut = 0.3, attack = 0.005 }) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = typ;
  o.frequency.setValueAtTime(freq, t);
  if (freqEnde) o.frequency.exponentialRampToValueAtTime(freqEnde, t + dauer);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(laut, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  o.connect(g).connect(ziel);
  o.start(t);
  o.stop(t + dauer + 0.05);
}

let rauschPuffer = null;
function rauschen(ac, ziel, t, { dauer = 0.4, von = 300, bis = 3000, laut = 0.25, q = 0.8 }) {
  if (!rauschPuffer || rauschPuffer.sampleRate !== ac.sampleRate) {
    rauschPuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = rauschPuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const q_ = ac.createBufferSource();
  q_.buffer = rauschPuffer;
  q_.loop = true;
  const f = ac.createBiquadFilter();
  f.type = "bandpass"; f.Q.value = q;
  f.frequency.setValueAtTime(von, t);
  f.frequency.exponentialRampToValueAtTime(bis, t + dauer);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(laut, t + dauer * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  q_.connect(f).connect(g).connect(ziel);
  q_.start(t);
  q_.stop(t + dauer + 0.05);
}

const EFFEKTE = {
  whoosh: (ac, z, t) => rauschen(ac, z, Math.max(0, t - 0.12), { dauer: 0.42, von: 250, bis: 2800, laut: 0.18 }),
  wumms: (ac, z, t) => {
    ton(ac, z, t, { freq: 140, freqEnde: 45, dauer: 0.5, laut: 0.55 });
    rauschen(ac, z, t, { dauer: 0.2, von: 1200, bis: 200, laut: 0.12 });
  },
  sms: (ac, z, t) => { ton(ac, z, t, { freq: 1320, dauer: 0.13, laut: 0.22 }); ton(ac, z, t + 0.13, { freq: 1760, dauer: 0.22, laut: 0.22 }); },
  empfangen: (ac, z, t) => ton(ac, z, t, { freq: 620, freqEnde: 980, dauer: 0.12, laut: 0.25 }),
  senden: (ac, z, t) => ton(ac, z, t, { freq: 900, freqEnde: 520, dauer: 0.1, laut: 0.18 }),
  mail: (ac, z, t) => { ton(ac, z, t, { freq: 880, dauer: 0.18, laut: 0.2 }); ton(ac, z, t + 0.1, { freq: 1175, dauer: 0.3, laut: 0.18 }); },
  klingeln: (ac, z, t, e) => {
    // zwei Töne im schnellen Wechsel, wie ein Handy-Klingeln
    const ende = e.bis || t + 1.4;
    for (let x = t; x < ende; x += 0.12) {
      ton(ac, z, x, { freq: 1046, dauer: 0.055, laut: 0.11, typ: "triangle" });
      ton(ac, z, x + 0.06, { freq: 1318, dauer: 0.055, laut: 0.11, typ: "triangle" });
    }
  },
  abheben: (ac, z, t) => ton(ac, z, t, { freq: 500, freqEnde: 800, dauer: 0.12, laut: 0.18 }),
  blase: (ac, z, t) => ton(ac, z, t, { freq: 520, freqEnde: 760, dauer: 0.1, laut: 0.18 }),
  falsch: (ac, z, t) => { ton(ac, z, t, { freq: 220, dauer: 0.16, laut: 0.22, typ: "square" }); ton(ac, z, t, { freq: 110, dauer: 0.2, laut: 0.25 }); },
  richtig: (ac, z, t) => { ton(ac, z, t, { freq: 880, dauer: 0.12, laut: 0.2 }); ton(ac, z, t + 0.08, { freq: 1318, dauer: 0.25, laut: 0.2 }); },
  pling: (ac, z, t) => ton(ac, z, t, { freq: 1568, dauer: 0.4, laut: 0.15 }),
  stempel: (ac, z, t) => {
    ton(ac, z, t + 0.1, { freq: 160, freqEnde: 40, dauer: 0.35, laut: 0.7 });
    rauschen(ac, z, t + 0.1, { dauer: 0.12, von: 2500, bis: 400, laut: 0.35, q: 0.6 });
  },
  // Erkennungston „Mas-che er-kannt“: drei kurze Töne und ein heller Akkord
  erkennung: (ac, z, t) => {
    const glocke = (f, x, d, l) => {
      ton(ac, z, x, { freq: f, dauer: d, laut: l, typ: "triangle" });
      ton(ac, z, x, { freq: f * 2, dauer: d * 0.6, laut: l * 0.35 });
    };
    glocke(659, t, 0.18, 0.2);          // E5  „Mas-“
    glocke(784, t + 0.13, 0.18, 0.2);   // G5  „-che“
    glocke(988, t + 0.26, 0.2, 0.2);    // H5  „er-“
    [1319, 1047, 784].forEach((f) => glocke(f, t + 0.42, 0.9, 0.14)); // E6+C6+G5 „-kannt“
  },
  erfolg: (ac, z, t) => [523, 659, 784, 1046].forEach((f, i) => ton(ac, z, t + i * 0.09, { freq: f, dauer: 0.45, laut: 0.16, typ: "triangle" })),
};

// Rendert alle Effekte in einen einzigen AudioBuffer (passend zur Videolänge)
export async function effekteRendern(ereignisse, laenge, rate = 48000) {
  const ac = new (OAC())(1, Math.ceil((laenge + 1) * rate), rate);
  const summe = ac.createGain();
  summe.gain.value = 1;
  const begrenzer = ac.createDynamicsCompressor();
  begrenzer.threshold.value = -10; begrenzer.ratio.value = 8;
  summe.connect(begrenzer).connect(ac.destination);
  for (const e of ereignisse) {
    const f = EFFEKTE[e.art];
    if (f && e.t >= 0 && e.t < laenge) f(ac, summe, e.t, e);
  }
  return ac.startRendering();
}
