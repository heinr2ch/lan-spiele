// Musik-Bibliothek mit Stimmung und automatischer Empfehlung passend zum Skript.
//
// Die Stimmungswerte stammen aus einer Analyse jedes Songs (Tempo, Klangfarbe, Dynamik)
// plus Hörprüfung:
//   City Stroll   ~89 BPM, Boom Bap, viel Dynamik        → lässig, urban
//   Easy Baby     ~96 BPM, Moll-Färbung                   → cool, leicht geheimnisvoll
//   Little Tricks ~99 BPM, hell, gezupft                  → verspielt, schlau
//   Chill Hop     ~86 BPM, weich                          → entspannt, nachdenklich
//   Upbeat        ~117 BPM, sehr hell                     → fröhlich, motivierend
//   Bossa Nova    ~92 BPM, warm/dunkel, gleichmäßig       → gemütlich, jazzig
//   Synth Pop     ~129 BPM, hell, dicht komprimiert       → energisch, spannend, modern
//   Funky         ~103 BPM, groovig                       → frech, selbstbewusst
//   Hip-Hop Beat  ~96 BPM, Moll, mittel-dunkel            → cool, ernst
//   Hymn to the Streets ~76/152 BPM, hell, Hip-Hop        → selbstbewusst, kraftvoll
//   Happy Strings ~103 BPM, warme Zupf-Streicher, Dur     → fröhlich, herzlich
//   Mousey        ~108 BPM, sehr dunkel, Moll, comichaft  → verschmitzt, schleichend
//   Green Neon    ~112 BPM, hell, elektronisch            → modern, optimistisch
//   Sneaky Quirky ~144 BPM, Moll, schelmisch              → schelmisch, „auf leisen Sohlen“

// Stimmungs-Achsen (0..1)
// spannung: Druck/Ernst · energie: Tempo/Antrieb · locker: entspannt-lässig
// verspielt: neugierig/clever · froh: positiv/feiernd · warm: gemütlich/Alltag
export const SONGS = [
  { id: "song:city-stroll", name: "City Stroll", stimmung: "lässig, urban",
    w: { spannung: 0.3, energie: 0.45, locker: 0.85, verspielt: 0.35, froh: 0.4, warm: 0.45 },
    themen: /einkauf|supermarkt|stadt|bahn|ticket|alltag|miete|wohnung|handy/ },
  { id: "song:easy-baby", name: "Easy Baby", stimmung: "cool, leicht geheimnisvoll",
    w: { spannung: 0.6, energie: 0.45, locker: 0.65, verspielt: 0.4, froh: 0.25, warm: 0.3 },
    themen: /versteckt|heimlich|kleingedruckt|trick|abo|vertrag|gebühr/ },
  { id: "song:little-tricks", name: "Little Tricks", stimmung: "verspielt, schlau",
    w: { spannung: 0.2, energie: 0.55, locker: 0.55, verspielt: 1, froh: 0.6, warm: 0.4 },
    themen: /trick|hack|quiz|wusstest|clever|kniff|regel/ },
  { id: "song:chill-hop", name: "Chill Hop", stimmung: "entspannt, nachdenklich",
    w: { spannung: 0.25, energie: 0.25, locker: 0.9, verspielt: 0.3, froh: 0.35, warm: 0.6 },
    themen: /strom|heiz|wasser|dusch|standby|energie|ruhe|routine|gewohnheit/ },
  { id: "song:upbeat", name: "Upbeat", stimmung: "fröhlich, motivierend",
    w: { spannung: 0.1, energie: 0.85, locker: 0.5, verspielt: 0.6, froh: 1, warm: 0.4 },
    themen: /weihnacht|geschenk|urlaub|ersparnis|gespart|ziel|sparplan|bonus|motivation/ },
  { id: "song:bossa-nova", name: "Bossa Nova", stimmung: "gemütlich, jazzig",
    w: { spannung: 0.1, energie: 0.3, locker: 0.8, verspielt: 0.35, froh: 0.55, warm: 1 },
    themen: /kaffee|bäcker|essen|kochen|restaurant|frühstück|wein|café|genuss/ },
  { id: "song:synth-pop", name: "Synth Pop", stimmung: "energisch, spannend, modern",
    w: { spannung: 0.85, energie: 1, locker: 0.2, verspielt: 0.3, froh: 0.3, warm: 0.1 },
    themen: /online|internet|app|link|daten|hacker|phishing|passwort|e-mail|sms|konto gesperrt|bank/ },
  { id: "song:funky", name: "Funky", stimmung: "frech, selbstbewusst",
    w: { spannung: 0.5, energie: 0.75, locker: 0.6, verspielt: 0.55, froh: 0.6, warm: 0.35 },
    themen: /abzocke|frech|dreist|fehler|reinfallen|tanken|auto|shop|rabatt|angebot/ },
  { id: "song:hiphop-beat", name: "Hip-Hop Beat", stimmung: "cool, ernst",
    w: { spannung: 0.65, energie: 0.5, locker: 0.55, verspielt: 0.2, froh: 0.15, warm: 0.25 },
    themen: /polizei|anruf|bank|konto|geld weg|erpress|schulden/ },
  { id: "song:hymn-streets", name: "Hymn to the Streets", stimmung: "selbstbewusst, kraftvoll",
    w: { spannung: 0.45, energie: 0.85, locker: 0.4, verspielt: 0.25, froh: 0.5, warm: 0.2 },
    themen: /ziel|motivation|durchziehen|challenge|no-spend|haushaltsbuch|disziplin|plan/ },
  { id: "song:happy-strings", name: "Happy Strings", stimmung: "fröhlich, herzlich",
    w: { spannung: 0.05, energie: 0.5, locker: 0.6, verspielt: 0.8, froh: 0.95, warm: 0.75 },
    themen: /familie|kinder|basteln|selbst machen|adventskalender|oma|geschenk/ },
  { id: "song:mousey", name: "Mousey", stimmung: "verschmitzt, schleichend",
    w: { spannung: 0.45, energie: 0.4, locker: 0.45, verspielt: 1, froh: 0.4, warm: 0.4 },
    themen: /heimlich|versteckt|kleingedruckt|kostenfalle|schleich|unbemerkt/ },
  { id: "song:green-neon", name: "Green Neon", stimmung: "modern, optimistisch",
    w: { spannung: 0.25, energie: 0.8, locker: 0.45, verspielt: 0.45, froh: 0.7, warm: 0.2 },
    themen: /led|technik|refurbished|cashback|digital|laptop|elektro|smart/ },
  { id: "song:sneaky-quirky", name: "Sneaky Quirky", stimmung: "schelmisch, auf leisen Sohlen",
    w: { spannung: 0.7, energie: 0.6, locker: 0.3, verspielt: 0.9, froh: 0.25, warm: 0.15 },
    themen: /betrüger|fake|gefälscht|gewinnspiel|trickser|reingelegt/ },
];

const ACHSEN = ["spannung", "energie", "locker", "verspielt", "froh", "warm"];

// Wörter, die eine Stimmung im Skript anzeigen
const WOERTER = {
  spannung: /betrug|betrüger|abzocke|polizei|gesperrt|achtung|gefahr|hacker|phishing|gefälscht|falsch|warnung|dringend|sofort handeln|tan\b|pin\b|enkeltrick|schock|angst|letzte warnung|masche/g,
  energie: /sofort|schnell|jetzt|stopp|online|handy|app|internet|klick|countdown|nur heute|sekunden/g,
  locker: /einfach|entspannt|ganz ohne|ohne verzicht|alltag|nebenbei|gewohnheit/g,
  verspielt: /quiz|rätsel|wusstest|glaubst du|trick|hack|regel|challenge|rate/g,
  froh: /geschenk|weihnacht|urlaub|freu|bonus|gewinn|mehr geld|übrig|feier|belohn|geschafft/g,
  warm: /kaffee|essen|kochen|bäcker|zuhause|wasser|dusche|mama|oma|gemütlich|frühstück/g,
};

const SZENEN_WIRKUNG = {
  warnung: { spannung: 0.5 }, webseite: { spannung: 0.6, energie: 0.2 }, anruf: { spannung: 0.5 },
  sms: { spannung: 0.2 }, mail: { spannung: 0.2 }, chat: { locker: 0.2 },
  quiz: { verspielt: 0.8, energie: 0.2 }, checkliste: { verspielt: 0.3, locker: 0.2 },
  zahl: { froh: 0.15 }, kalender: { froh: 0.3 }, bon: { warm: 0.3, verspielt: 0.2 },
  vergleich: {}, diagramm: { verspielt: 0.2 }, tipp: { locker: 0.3 },
};

// Grundstimmung je Kanal
const KANAL_GRUND = {
  masche: { spannung: 1, energie: 0.6, locker: 0.15, verspielt: 0.2, froh: 0, warm: 0 },
  sparen: { spannung: 0.15, energie: 0.35, locker: 0.6, verspielt: 0.4, froh: 0.3, warm: 0.35 },
  duell: { spannung: 0.35, energie: 0.8, locker: 0.35, verspielt: 0.5, froh: 0.3, warm: 0.1 },
};

export function skriptStimmung(skript, kanal, szenen = []) {
  const text = (skript || "").toLowerCase();
  const m = { ...(KANAL_GRUND[kanal] || KANAL_GRUND.sparen) };
  const woerter = Math.max(60, text.split(/\s+/).length);
  for (const a of ACHSEN) {
    const treffer = (text.match(WOERTER[a]) || []).length;
    m[a] += Math.min(1.2, (treffer / woerter) * 40);   // etwa 1 Treffer pro 33 Wörter ≈ +1,2
  }
  for (const s of szenen) {
    const w = SZENEN_WIRKUNG[s.typ];
    if (w) for (const [a, v] of Object.entries(w)) m[a] += v * 0.35;
  }
  return m;
}

// Bester Song + Begründung. zuletzt = Song-IDs der letzten Projekte (für Abwechslung)
export function songEmpfehlen(skript, kanal, szenen = [], zuletzt = []) {
  const m = skriptStimmung(skript, kanal, szenen);
  const text = (skript || "").toLowerCase();
  // Ähnlichkeit der Stimmungs-Profile (mittelwertbereinigt, damit das Besondere zählt)
  const zentriert = (v) => { const mw = ACHSEN.reduce((a, k) => a + v[k], 0) / ACHSEN.length; return ACHSEN.map((k) => v[k] - mw); };
  const aehnlich = (a, b) => { const d = a.reduce((x, v, i) => x + v * b[i], 0); const n = Math.hypot(...a) * Math.hypot(...b); return n ? d / n : 0; };
  const mz = zentriert(m);
  const ergebnis = SONGS.map((s) => {
    let punkte = aehnlich(mz, zentriert(s.w));
    if (s.themen.test(text)) punkte += 0.3;
    const wie = zuletzt.indexOf(s.id);
    if (wie === 0) punkte -= 0.25; else if (wie > 0 && wie < 3) punkte -= 0.12;   // nicht immer denselben Song
    return { song: s, punkte };
  }).sort((a, b) => b.punkte - a.punkte);
  const top = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => ({
    spannung: "spannend", energie: "schwungvoll", locker: "locker", verspielt: "verspielt", froh: "positiv", warm: "gemütlich",
  }[k]));
  return { song: ergebnis[0].song, grund: top.join(" & "), rangliste: ergebnis };
}

export const songName = (id) => SONGS.find((s) => s.id === id)?.name || "";
export const istSong = (id) => SONGS.some((s) => s.id === id);
