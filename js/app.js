import { B, H, skriptLesen, vorlesetext, zeitplan, geschaetzteDauer, bildZeichnen, schriftenLaden, EINSTELLUNGEN, soundEreignisse, kanalSetzen, SZENEN_ARTEN } from "./render.js?v=bausteine3";
import { KANAELE, STANDARD_KANAL } from "./kanaele.js?v=bausteine3";
import { dekodieren, stimmeAufbereiten, Rekorder, RATE } from "./audio.js?v=bausteine3";
import { effekteRendern, erkennungstonRendern } from "./sfx.js?v=bausteine3";
import { SONGS, songEmpfehlen, songName } from "./musikwahl.js?v=bausteine3";
import { Studio } from "./studio.js?v=bausteine3";
import * as P from "./projekte.js?v=bausteine3";
import * as S from "./sync.js?v=bausteine3";
import * as T from "./tiktok.js?v=bausteine3";
import { uploadTexte, nameAusSkript, anzeigeName } from "./texte.js?v=bausteine3";
import { schnellMoeglich, schnellExport } from "./schnellexport.js?v=bausteine3";
import { Mischpult, linZuDb, sprechZeiten } from "./mischpult.js?v=bausteine3";
import { stimmenListe, erzeugen, zusammenfuegen, EMPFOHLEN } from "./tts.js?v=bausteine3";

const $ = (id) => document.getElementById(id);
const leinwand = $("leinwand");
const ctx = leinwand.getContext("2d");

const zustand = {
  meta: {}, szenen: [], plan: [], laenge: 0,
  stimme: null,      // aufbereiteter AudioBuffer
  musik: null,       // AudioBuffer
  musikName: "",
  vorschauZeit: 0, spielt: false,
  festeDauern: null, // genaue Szenen-Dauern bei KI-Stimme
  sfx: null, sfxSchluessel: "",
  musikDatei: null, musikSchluessel: "",
};

// ------------------------------------------------------------ Geräte-Hilfen
const IST_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// iPhone: Ton auch abspielen, wenn der Lautlos-Schalter an ist (ab iOS 16.4)
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* egal */ }

function neuerAudioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac;
  try { ac = new AC({ sampleRate: RATE }); } catch (e) { ac = new AC(); }
  if (ac.state === "suspended") ac.resume();
  return ac;
}

// Bildschirm während Aufnahme/Export nicht ausgehen lassen
let wachSperre = null;
async function wachHalten(an) {
  try {
    if (an && "wakeLock" in navigator && !wachSperre) wachSperre = await navigator.wakeLock.request("screen");
    if (!an && wachSperre) { await wachSperre.release(); wachSperre = null; }
  } catch (e) { wachSperre = null; }
}

async function kopieren(text, feld) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // Ersatzweg für ältere Browser
    const t = feld || Object.assign(document.createElement("textarea"), { value: text });
    if (!feld) { t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); }
    t.removeAttribute("readonly"); t.select(); t.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    if (feld) t.setAttribute("readonly", ""); else t.remove();
    return ok;
  }
}

let VORLAGE_TEXT = "";
let studio = null;
const mischpult = new Mischpult($("mischpult"), { onAenderung: () => spaeterSpeichern() });

// ---------------------------------------------------------------- Speichern
// Pro Kanal ein eigenes gespeichertes Skript (Masche erkannt behält den alten Speicherplatz)
const speicherName = (art) => (EINSTELLUNGEN.id === "masche" ? `masche-erkannt-${art}` : `videomaker-${EINSTELLUNGEN.id}-${art}`);
function speichern(t) { try { localStorage.setItem(speicherName("skript"), t); } catch (e) { /* egal */ } }
function laden() { try { return localStorage.getItem(speicherName("skript")); } catch (e) { return null; } }

async function textDatei(name) {
  const r = await fetch(`vorlagen/${EINSTELLUNGEN.id}/${name}.txt?v=bausteine3`);
  return r.text();
}

// ------------------------------------------------------------------ Skript
function skriptAktualisieren() {
  const quelle = $("skript").value;
  speichern(quelle);
  spaeterSpeichern();
  const info = $("skriptInfo");
  try {
    const { meta, szenen } = skriptLesen(quelle);
    zustand.meta = meta;
    zustand.szenen = szenen;
    const unbekannt = szenen.filter((s) => !SZENEN_ARTEN.includes(s.typ));
    const woerter = vorlesetext(szenen).split(/\s+/).filter(Boolean).length;
    const sek = Math.round(geschaetzteDauer(szenen));
    if (!quelle.trim()) {
      info.textContent = "Leeres Projekt – Skript einfügen, „Prompt für Claude kopieren“ nutzen oder oben eine Vorlage laden.";
      info.className = "info";
    } else if (!szenen.length) {
      info.textContent = "Noch keine Szene gefunden – fang mit [hook] an.";
      info.className = "info fehler";
    } else if (unbekannt.length) {
      info.textContent = `Unbekannte Szenen-Art: ${unbekannt.map((s) => "[" + s.typ + "]").join(", ")}`;
      info.className = "info fehler";
    } else {
      info.textContent = `${szenen.length} Szenen · ${woerter} Wörter · ca. ${sek} Sekunden` +
        (sek < 65 ? ` · zu kurz: für TikTok-Geld über 1 Minute nötig – ca. ${Math.ceil((68 - sek) * 2.8)} Wörter mehr` : " · über 1 Minute ✓");
      info.className = "info" + (sek < 65 ? " fehler" : " ok");
    }
    $("vorlesen").textContent = vorlesetext(szenen);
    if (studio) studio.teileSetzen(szenen);
    musikEmpfehlung();
    // Projektname automatisch aus dem Skript (solange nicht selbst umbenannt)
    if (zustand.projekt && !zustand.projekt.nameManuell) {
      const auto = nameAusSkript(quelle);
      if (auto && $("projektName").value !== auto) $("projektName").value = auto;
    }
  } catch (e) {
    info.textContent = "Fehler im Skript: " + e.message;
    info.className = "info fehler";
  }
  planBerechnen();
}

function festePassend() {
  const f = zustand.festeDauern;
  if (!f || !zustand.stimme) return null;
  const sprech = zustand.szenen.map((s) => s.sprechtext);
  if (f.texte.join("|") !== sprech.filter(Boolean).join("|")) return null; // Skript wurde geändert
  let k = 0;
  return sprech.map((t) => (t ? f.dauern[k++] : 0));
}

function planBerechnen() {
  const gesamt = zustand.stimme ? zustand.stimme.duration : Math.max(geschaetzteDauer(zustand.szenen), 1);
  // Mit Liken/Teilen/Folgen bleibt der Schluss etwas länger stehen
  const puffer = EINSTELLUNGEN.cta ? 2.4 : 0.6;
  const { plan, laenge } = zeitplan(zustand.szenen, gesamt, puffer, festePassend());
  zustand.plan = plan;
  zustand.laenge = laenge;
  $("vorschauInfo").textContent = zustand.stimme
    ? "Vorschau mit deiner Aufnahme."
    : "Vorschau mit geschätzter Sprechzeit – mit Aufnahme passt alles genau.";
  zeichnen(Math.min(zustand.vorschauZeit, laenge));
}

// ----------------------------------------------------------------- Vorschau
function zeitText(s) {
  s = Math.max(0, s);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function zeichnen(t) {
  zustand.vorschauZeit = t;
  bildZeichnen(ctx, zustand.plan, t, $("animAn").checked);
  $("zeitleiste").value = zustand.laenge ? Math.round((t / zustand.laenge) * 1000) : 0;
  $("zeitAnzeige").textContent = `${zeitText(t)} / ${zeitText(zustand.laenge)}`;
}

let vorschauAudio = null;
function vorschauStop() {
  zustand.spielt = false;
  mischpult.trennen();
  $("vorschauBox").classList.remove("spielt");
  $("btnPlay").textContent = "▶ Vorschau";
  if (vorschauAudio) { try { vorschauAudio.ctx.close(); } catch (e) { /* egal */ } vorschauAudio = null; }
}

function vorschauStart() {
  if (zustand.vorschauZeit >= zustand.laenge - 0.05) zustand.vorschauZeit = 0;
  const ab = zustand.vorschauZeit;
  zustand.spielt = true;
  $("btnPlay").textContent = "❚❚ Pause";
  $("vorschauBox").classList.add("spielt");
  // AudioContext sofort anlegen (iPhone erlaubt Ton nur direkt nach dem Tippen)
  const ac = neuerAudioContext();
  vorschauAudio = { ctx: ac };
  let uhr = () => ab;
  $("vorschauInfo").textContent = "Ton wird vorbereitet …";
  tonVorbereiten().then(() => {
    $("vorschauInfo").textContent = zustand.stimme ? "Vorschau mit deiner Stimme." : "Vorschau mit geschätzter Sprechzeit.";
    if (!zustand.spielt || vorschauAudio?.ctx !== ac) return;
    const t0 = ac.currentTime + 0.05;
    const { busse } = tonAnschliessen(ac, ac.destination, t0, ab, true);
    mischpult.verbinden(busse);
    uhr = () => ab + Math.max(0, ac.currentTime - t0);
    requestAnimationFrame(schleife);
  });
  const schleife = () => {
    if (!zustand.spielt) return;
    const t = uhr();
    if (t >= zustand.laenge) { zeichnen(zustand.laenge); vorschauStop(); return; }
    zeichnen(Math.max(ab, t));
    requestAnimationFrame(schleife);
  };
}

// Soundeffekte passend zum aktuellen Plan berechnen (zwischengespeichert)
async function effekteVorbereiten() {
  if (!$("sfxAn").checked || !zustand.plan.length) { zustand.sfx = null; return; }
  const ereignisse = soundEreignisse(zustand.plan);
  const schluessel = JSON.stringify([ereignisse, zustand.laenge]);
  if (schluessel === zustand.sfxSchluessel && zustand.sfx) return;
  zustand.sfx = await effekteRendern(ereignisse, zustand.laenge, RATE);
  zustand.sfxSchluessel = schluessel;
}

// Gewählte Musik bereitstellen (erzeugt oder eigene Datei)
async function musikVorbereiten() {
  const wahl = $("musikWahl").value;
  if (!wahl) { zustand.musik = null; return; }
  if (wahl === "datei") { zustand.musik = zustand.musikDatei; return; }
  const schluessel = wahl;
  if (schluessel === zustand.musikSchluessel && zustand.musik) return;
  if (wahl.startsWith("song:")) {   // Songs liegen privat im Daten-Repo (nur nach Anmeldung)
    try {
      const blob = await S.privatHolen(`musik/${wahl.slice(5)}.m4a`, "audio/mp4");
      zustand.musik = await dekodieren(blob);
      zustand.musikSchluessel = schluessel;
    } catch (e) {
      zustand.musik = null;
      const t = e.status === 401
        ? "🎵 Die Songs sind privat gespeichert – bitte oben anmelden, dann ist die Musik da."
        : "🎵 Song konnte nicht geladen werden. Bist du online?";
      $("vorschauInfo").textContent = t;
      $("musikTipp").hidden = false;
      $("musikTipp").innerHTML = t;
      throw e;
    }
    return;
  }
  zustand.musik = null;   // unbekannte Auswahl (z. B. alte, entfernte Musik)
}

async function tonVorbereiten() {
  await Promise.all([
    effekteVorbereiten().catch(() => (zustand.sfx = null)),
    musikVorbereiten().catch(() => (zustand.musik = null)),
  ]);
}

let probe = null;
async function musikProbe() {
  const knopf = $("btnMusikProbe");
  if (probe) { try { probe.close(); } catch (e) { /* egal */ } probe = null; knopf.textContent = "▶ Reinhören"; return; }
  const ac = neuerAudioContext();
  probe = ac;
  knopf.textContent = "■ Stopp";
  await musikVorbereiten();
  if (probe !== ac || !zustand.musik) { knopf.textContent = "▶ Reinhören"; probe = null; return; }
  const q = ac.createBufferSource(); q.buffer = zustand.musik;
  q.loop = true;
  if (zustand.musik.loopEnd) { q.loopStart = zustand.musik.loopStart; q.loopEnd = zustand.musik.loopEnd; }
  const g = ac.createGain(); g.gain.value = Math.max(0.15, mischpult.gain("musik") * 2.5) * Math.max(0.3, mischpult.gain("gesamt"));
  q.connect(g).connect(ac.destination);
  q.start(ac.currentTime + 0.05, 0);
  q.stop(ac.currentTime + 10);
  q.onended = () => { if (probe === ac) { probe = null; knopf.textContent = "▶ Reinhören"; ac.close(); } };
}

// Stimme + Musik an ein Ziel anschließen (für Vorschau und Export)
function tonAnschliessen(ac, ziel, startZeit, ab = 0, mitPegel = false) {
  // Mischpult: jede Spur hat ihren Bus, alle laufen in den Gesamt-Bus
  const busse = {};
  const bus = (id, nach) => {
    const g = ac.createGain();
    g.gain.value = mischpult.gain(id);
    g.connect(nach);
    let analyser = null;
    if (mitPegel) { analyser = ac.createAnalyser(); analyser.fftSize = 1024; g.connect(analyser); }
    busse[id] = { gain: g, analyser };
    return g;
  };
  const gesamt = bus("gesamt", ziel);
  const stimmeBus = bus("stimme", gesamt), musikBus = bus("musik", gesamt), sfxBus = bus("sfx", gesamt);

  if (zustand.stimme) {
    const stimme = ac.createBufferSource();
    stimme.buffer = zustand.stimme;
    stimme.connect(stimmeBus);
    stimme.start(startZeit, Math.min(ab, zustand.stimme.duration));
  }
  if (zustand.sfx && $("sfxAn").checked) {
    const fx = ac.createBufferSource();
    fx.buffer = zustand.sfx;
    fx.connect(sfxBus);
    fx.start(startZeit, Math.min(ab, zustand.sfx.duration));
  }
  const ende = startZeit + (zustand.laenge - ab);
  if (zustand.musik) {
    const m = ac.createBufferSource();
    m.buffer = zustand.musik;
    m.loop = true;
    let versatz = ab % zustand.musik.duration;
    if (zustand.musik.loopEnd) {
      m.loopStart = zustand.musik.loopStart; m.loopEnd = zustand.musik.loopEnd;
      const ls = m.loopStart, le = m.loopEnd;
      versatz = ab < ls ? ab : ls + ((ab - ls) % (le - ls));
    }
    // Ein- und Ausblenden
    const g = ac.createGain();
    g.gain.setValueAtTime(0, startZeit);
    g.gain.linearRampToValueAtTime(1, startZeit + 1);
    g.gain.setValueAtTime(1, Math.max(startZeit + 1, ende - 1));
    g.gain.linearRampToValueAtTime(0, ende);
    // Ducking: Musik wird leiser, solange gesprochen wird
    const duck = ac.createGain();
    if (zustand.stimme && $("duckingAn").checked) {
      const { fenster, an } = sprechZeiten(zustand.stimme);
      const LEISE = 0.45;   // ca. −7 dB
      let stand = -1;
      for (let i = Math.floor(ab / fenster); i < an.length; i++) {
        if (an[i] === stand) continue;
        stand = an[i];
        const t = startZeit + Math.max(0, i * fenster - ab);
        if (i === Math.floor(ab / fenster)) duck.gain.setValueAtTime(stand ? LEISE : 1, startZeit);
        else duck.gain.setTargetAtTime(stand ? LEISE : 1, t, stand ? 0.06 : 0.25);
      }
    }
    m.connect(g).connect(duck).connect(musikBus);
    m.start(startZeit, versatz);
    m.stop(ende + 0.1);
  }
  return { ende, busse };
}

// ------------------------------------------------------------------- Stimme
async function stimmeSetzen(blob, quelle, feste = null) {
  zustand.festeDauern = feste;
  zustand.stimmeRoh = { blob, quelle: quelle.replace(/ \(gespeichert\)$/, "") };
  const info = $("stimmeInfo");
  info.className = "info";
  info.textContent = "Ton wird aufbereitet …";
  try {
    const roh = await dekodieren(blob);
    zustand.stimme = await stimmeAufbereiten(roh);
    const player = $("stimmePlayer");
    player.src = URL.createObjectURL(blob);
    player.hidden = false;
    info.textContent = `${quelle}: ${zustand.stimme.duration.toFixed(1)} Sekunden (Stille am Anfang/Ende gekürzt, Lautstärke angeglichen).`;
    info.className = "info ok";
    $("btnExport").disabled = false;
    $("exportInfo").textContent = "Alles bereit.";
    zustand.vorschauZeit = 0;
    planBerechnen();
    spaeterSpeichern();
  } catch (e) {
    zustand.festeDauern = null;
    zustand.stimmeRoh = null;
    info.textContent = "Konnte die Aufnahme nicht lesen: " + e.message;
    info.className = "info fehler";
  }
}

let rekorder = null, rekorderUhr = null;
async function aufnahmeKnopf() {
  const knopf = $("btnAufnahme");
  if (!rekorder) {
    try {
      vorschauStop();
      rekorder = new Rekorder();
      await rekorder.start();
    } catch (e) {
      rekorder = null;
      $("stimmeInfo").textContent = "Kein Zugriff aufs Mikrofon. Bitte im Browser erlauben.";
      $("stimmeInfo").className = "info fehler";
      return;
    }
    knopf.textContent = "■ Stopp";
    knopf.classList.add("laeuft");
    wachHalten(true);
    const box = $("vorlesen");
    box.classList.add("aufnahme-modus");
    box.scrollTop = 0;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    rekorderUhr = setInterval(() => { $("aufnahmeZeit").textContent = zeitText(rekorder.dauer()); }, 250);
  } else {
    clearInterval(rekorderUhr);
    const blob = await rekorder.stop();
    rekorder = null;
    knopf.textContent = "● Neu aufnehmen";
    knopf.classList.remove("laeuft");
    $("vorlesen").classList.remove("aufnahme-modus");
    wachHalten(false);
    await stimmeSetzen(blob, "Aufnahme");
  }
}

// ---------------------------------------------------------------- KI-Stimme
function tabWaehlen(ki) {
  $("tabKi").classList.toggle("aktiv", ki);
  $("tabSelbst").classList.toggle("aktiv", !ki);
  $("bereichKi").hidden = !ki;
  $("bereichSelbst").hidden = ki;
  $("vorlesen").hidden = !ki;
  if (!ki && studio && studio.analyser) studio.malen();
  if (ki && !tabWaehlen.geladen) {
    tabWaehlen.geladen = true;
    stimmenListe().then((liste) => {
      const sel = $("kiStimme");
      sel.innerHTML = "";
      for (const v of liste) sel.add(new Option(v.name, v.id, false, v.id === EMPFOHLEN));
    }).catch(() => { /* Standardstimme bleibt */ });
  }
}

async function kiErzeugen() {
  const texte = zustand.szenen.map((s) => s.sprechtext).filter(Boolean);
  const info = $("stimmeInfo");
  if (!texte.length) { info.textContent = "Erst ein Skript einfügen."; info.className = "info fehler"; return; }
  const knopf = $("btnKi");
  knopf.disabled = true;
  vorschauStop();
  wachHalten(true);
  info.className = "info";
  info.textContent = "KI-Stimme wird vorbereitet …";
  try {
    const wavs = await erzeugen(texte, $("kiStimme").value, ({ art, wert }) => {
      $("kiBalken").style.width = `${Math.round(wert * 100)}%`;
      info.textContent = art === "download"
        ? `Stimme wird geladen (nur beim ersten Mal): ${Math.round(wert * 100)} %`
        : `Spricht … ${Math.round(wert * 100)} %`;
    });
    const buffers = [];
    for (const w of wavs) buffers.push(await dekodieren(w));
    const { blob, dauern } = zusammenfuegen(buffers);
    await stimmeSetzen(blob, "KI-Stimme", { texte, dauern });
  } catch (e) {
    info.textContent = "KI-Stimme ging nicht: " + (e && e.message ? e.message : e) +
      " – Internetverbindung prüfen oder Chrome/Safari aktualisieren.";
    info.className = "info fehler";
  } finally {
    knopf.disabled = false;
    knopf.textContent = "✨ Neu erzeugen";
    wachHalten(false);
  }
}

// ------------------------------------------------------------------- Export
function videoFormat() {
  const liste = [
    ["video/mp4;codecs=avc1.640028,mp4a.40.2", "mp4"],
    ["video/mp4;codecs=avc1.4d0028,mp4a.40.2", "mp4"],
    ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "mp4"],
    ["video/mp4;codecs=avc1.42E01F,opus", "mp4"],
    ["video/mp4;codecs=avc1,mp4a", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ];
  return liste.find(([t]) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || null;
}

function dateiname() {
  const t = (zustand.meta.TITEL || "masche-erkannt").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  return t || "masche-erkannt";
}

// Ton für das ganze Video auf einmal berechnen (für den schnellen Export)
async function tonKomplett() {
  await tonVorbereiten();
  const off = new OfflineAudioContext(2, Math.ceil(zustand.laenge * 48000), 48000);
  tonAnschliessen(off, off.destination, 0, 0);
  return off.startRendering();
}

async function exportieren() {
  if (!zustand.stimme) return;
  if (await schnellMoeglich(leinwand)) {
    try { await schnellExportieren(); return; }
    catch (e) { console.warn("Schneller Export ging nicht, nehme den normalen Weg", e); }
  }
  await echtzeitExport();
}

async function schnellExportieren() {
  vorschauStop();
  planBerechnen();
  const knopf = $("btnExport");
  knopf.disabled = true;
  $("download").hidden = true;
  $("teilen").hidden = true;
  $("anTikTok").hidden = true; $("tiktokInfo").textContent = "";
  $("exportInfo").className = "info";
  $("exportInfo").textContent = "Video wird erstellt (Schnell-Modus) …";
  wachHalten(true);
  const t0 = performance.now();
  let blob;
  try {
    blob = await schnellExport({
      leinwand, laenge: zustand.laenge,
      zeichnen: (t) => bildZeichnen(ctx, zustand.plan, t, $("animAn").checked),
      tonRendern: tonKomplett,
      fortschritt: (anteil, text) => { $("balken").style.width = `${Math.round(anteil * 100)}%`; $("exportInfo").textContent = text; },
    });
  } finally {
    wachHalten(false);
    knopf.disabled = false;
    zeichnen(zustand.vorschauZeit || 0);
  }
  const sek = Math.max(1, Math.round((performance.now() - t0) / 1000));
  await exportFertig(blob, "mp4", `Fertig in ${sek} Sekunden!`, false);
}

async function echtzeitExport() {
  const format = videoFormat();
  if (!format) {
    $("exportInfo").textContent = "Dein Browser kann keine Videos aufnehmen. Bitte Chrome oder Edge nehmen.";
    $("exportInfo").className = "info fehler";
    return;
  }
  vorschauStop();
  planBerechnen();
  const knopf = $("btnExport");
  knopf.disabled = true;
  $("download").hidden = true;
  $("exportInfo").className = "info";
  $("exportInfo").textContent = IST_IOS
    ? "Video wird erstellt – dauert so lange wie das Video (dein Gerät kann den Schnell-Modus nicht). Bitte die App offen lassen und nicht wegwischen."
    : "Video wird erstellt – dauert so lange wie das Video (dein Browser kann den Schnell-Modus nicht). Bitte diesen Tab offen und sichtbar lassen.";
  $("teilen").hidden = true;
  $("anTikTok").hidden = true; $("tiktokInfo").textContent = "";
  wachHalten(true);
  let warVersteckt = false;
  const sichtbarkeit = () => { if (document.hidden) warVersteckt = true; };
  document.addEventListener("visibilitychange", sichtbarkeit);

  const ac = neuerAudioContext();
  await tonVorbereiten();
  const ziel = ac.createMediaStreamDestination();
  const bildStrom = leinwand.captureStream(30);
  const strom = new MediaStream([...bildStrom.getVideoTracks(), ...ziel.stream.getAudioTracks()]);
  const rec = new MediaRecorder(strom, { mimeType: format[0], videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 192_000 });
  const teile = [];
  rec.ondataavailable = (e) => e.data.size && teile.push(e.data);
  const fertig = new Promise((ok) => { rec.onstop = ok; });

  zeichnen(0);
  rec.start(500);
  const start = ac.currentTime + 0.3;
  tonAnschliessen(ac, ziel, start, 0);

  await new Promise((ok) => {
    const takt = () => {
      const t = ac.currentTime - start;
      if (t >= zustand.laenge) { zeichnen(zustand.laenge); ok(); return; }
      zeichnen(Math.max(0, t));
      $("balken").style.width = `${Math.max(0, (t / zustand.laenge) * 100)}%`;
      requestAnimationFrame(takt);
    };
    requestAnimationFrame(takt);
  });
  await new Promise((ok) => setTimeout(ok, 300));
  rec.stop();
  await fertig;
  bildStrom.getTracks().forEach((t) => t.stop());
  ac.close();
  wachHalten(false);
  document.removeEventListener("visibilitychange", sichtbarkeit);

  const blob = new Blob(teile, { type: format[0].split(";")[0] });
  await exportFertig(blob, format[1], warVersteckt
    ? "Fertig – aber die Seite war zwischendurch im Hintergrund. Das Video kann ruckeln, dann bitte nochmal erstellen."
    : "Fertig!" + (format[1] === "webm" ? " (WebM – YouTube und TikTok nehmen das auch an.)" : ""), warVersteckt);
}

async function exportFertig(blob, endung, meldung, problem) {
  const format = [blob.type, endung];
  const knopf = $("btnExport");
  const link = $("download");
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(blob);
  link.download = `${dateiname()}.${format[1]}`;
  link.textContent = `Video herunterladen (${format[1].toUpperCase()}, ${(blob.size / 1e6).toFixed(1)} MB)`;
  link.hidden = false;
  $("balken").style.width = "100%";
  $("exportInfo").textContent = meldung;
  $("exportInfo").className = problem ? "info fehler" : "info ok";

  // Teilen-Knopf (iPhone: „Video sichern“ in Fotos oder direkt an TikTok/YouTube)
  const datei = new File([blob], link.download, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [datei] })) {
    zustand.teilDatei = datei;
    $("teilen").hidden = false;
    if (IST_IOS) link.textContent = "Als Datei herunterladen";
  }
  knopf.disabled = false;
  knopf.textContent = "Nochmal erstellen";

  // Knopf „Als Entwurf zu TikTok“
  zustand.letzterBlob = blob;
  $("anTikTok").hidden = false;
  $("anTikTok").disabled = false;
  $("tiktokInfo").textContent = "";

  // Video im Projekt ablegen
  if (zustand.projekt) {
    try {
      await P.videoSpeichern({
        id: P.neueId(), projektId: zustand.projekt.id, kanal: EINSTELLUNGEN.id, name: link.download,
        titel: zustand.meta.TITEL || "", blob, typ: blob.type, erstellt: Date.now(), groesse: blob.size, dauer: zustand.laenge,
      });
      $("exportInfo").textContent += " Im Projekt gespeichert.";
      syncPlanen(3000);
      videosAnzeigen();
      P.projektSpeichern(projektSammeln()).catch(() => {});
    } catch (e) {
      $("exportInfo").textContent += " (Konnte nicht im Projekt gespeichert werden – Speicher voll? Bitte herunterladen.)";
    }
  }

  const texte = uploadTexte($("skript").value, EINSTELLUNGEN.id);
  $("upCaption").value = texte.caption;
  $("hochladen").hidden = false;
}

// ----------------------------------------------------------- Claude-Prompt
async function promptKopieren() {
  const vorlage = VORLAGE_TEXT;
  const k = EINSTELLUNGEN;
  const prompt = `Schreib mir 5 Skripte für meinen Kanal „${k.name}“ (${k.thema}, TikTok/YouTube Shorts).
Themen: [HIER THEMEN EINTRAGEN – oder leer lassen, dann such passende aus]

Regeln:
- Genau dieses Format (jede Szene beginnt mit [art] oder [art: Titel], SPRICH: = Vorlesetext)
- Pro Skript 190–210 Wörter Vorlesetext (gesprochen ca. 75 Sekunden). Das ist Pflicht: unter 1 Minute ist unbrauchbar, lieber etwas mehr als zu wenig. Zähl die Wörter nach und verlängere zu kurze Skripte (z. B. ein konkretes Beispiel oder einen weiteren Tipp ergänzen).
- Aufbau: ${k.aufbau}
- ${k.regeln}
- Schluss immer: SPRICH: ${k.stempel.join(" ").replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase())}. ${k.schlusszeile}
- Direkt vor [schluss] immer eine Szene [kommentar: …] mit einer kurzen Frage an die Zuschauer, passend zum Thema, die zum Kommentieren einlädt (z. B. „Hast du so was schon erlebt?“, „Wie machst du das?“, „Hast du was dazugelernt?“, „Wem schickst du das als Erstes?“). Jedes Skript eine andere Frage. SPRICH: die Frage + „Schreib's in die Kommentare.“
${k.id === "duell" ? `- Jedes Skript hat mindestens einen [duell: Titel]-Baustein: Zeile „Teuer: Name | Preis“, Zeile „Clever: Name | Preis“, optional je Seite 1–2 Zeilen mit „-“ (kurze Info, z. B. „- 20 Wäschen“) und unten „= 65 € gespart“. Preise fair vergleichen (gleiche Menge, gleicher Zeitraum). SPRICH: erst beide Seiten vorstellen, dann das Urteil.
` : ""}- Überschriften in [titel] kurz halten: höchstens 3–4 Wörter bzw. ca. 22 Zeichen (lange Titel werden kleiner).
- Abwechslung: In jedem Skript 2–3 Bausteine aus der Vorlage einbauen (wo es zum Thema passt) und nicht in jedem Skript dieselben nehmen: ${k.id === "masche" ? "konto, bewertungen, suche, kianruf, eilmeldung, timer, webseite, quiz, checkliste, kalender" : k.id === "duell" ? "preisschild, waage, sparschwein, mythos, quiz, kalender, diagramm, bon, checkliste" : "mythos, preisschild, sparschwein, waage, timer, konto, quiz, checkliste, diagramm, bon, kalender"}. Auch die Reihenfolge der Szenen ruhig variieren.
- „Kreis: Text“ in eine Szene schreiben, um eine verdächtige oder wichtige Stelle rot einzukreisen (der Text muss genau so in der Szene stehen, z. B. die falsche Adresse in SMS, Mail, Webseite oder Suche). Höchstens 1–2 Mal pro Skript.
- Gern unterschiedliche Formate: „Richtig oder falsch?“ (gut mit [mythos]), „3 Fehler, die dich Geld kosten“, „Teuer gegen clever“, „Rechne mal mit“.
- Oben im Skript: TITEL (kurz, wird der Projektname), CAPTION und HASHTAGS. Die CAPTION ist der Text für TikTok: 1–3 kurze Zeilen mit passenden Emojis (z. B. ${{ masche: "🚨 ⚠️ 📲 🔒", duell: "🆚 💸 🏆 🧠" }[k.id] || "💰 💡 📉 🛒"}), macht neugierig, verrät nicht alles. Zeilen mit „ | “ trennen. Keine Hashtags in die CAPTION.
- Hashtags immer mit ${k.hashtag}
- Jedes Skript in einen eigenen Codeblock

Format-Vorlage:
${vorlage}`;
  const ok = await kopieren(prompt);
  const b = $("btnPrompt");
  b.textContent = ok ? "Kopiert ✓" : "Kopieren ging nicht";
  setTimeout(() => (b.textContent = "Prompt für Claude kopieren"), 2000);
}

// ----------------------------------------------------------------- Projekte
let speicherTimer = null, laedt = false;
const letzterSchluessel = () => `videomaker-letztes-${EINSTELLUNGEN.id}`;
const datumText = (ms) => new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const mb = (b) => (b / 1e6).toFixed(b > 1e8 ? 0 : 1) + " MB";
const html = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function status(text, art = "") { $("speicherStatus").textContent = text; $("speicherStatus").className = "speicher-status " + art; }

function einstellungenHolen() {
  return {
    anim: $("animAn").checked, sfx: $("sfxAn").checked, stempel: $("stempelAn").checked, cta: $("ctaAn").checked, wasserzeichen: $("wasserzeichenAn").checked,
    mix: mischpult.holen(), ducking: $("duckingAn").checked, kiStimme: $("kiStimme").value,
    stimmfilter: studio ? studio.filterHolen() : undefined,
  };
}

function einstellungenSetzen(e) {
  e = e || { anim: true, sfx: true, stempel: true, cta: true, sfxLaut: "0.6", musikLaut: "0.1" };
  $("animAn").checked = e.anim !== false; $("sfxAn").checked = e.sfx !== false;
  $("stempelAn").checked = e.stempel !== false; $("ctaAn").checked = e.cta !== false;
  EINSTELLUNGEN.stempelAn = $("stempelAn").checked; EINSTELLUNGEN.cta = $("ctaAn").checked;
  $("wasserzeichenAn").checked = e.wasserzeichen !== false; EINSTELLUNGEN.wasserzeichen = $("wasserzeichenAn").checked;
  if (e.mix) mischpult.setzen(e.mix);
  else mischpult.setzen({ werte: {   // alte Projekte: frühere Regler übernehmen
    musik: e.musikLaut != null ? linZuDb(parseFloat(e.musikLaut)) : undefined,
    sfx: e.sfxLaut != null ? linZuDb(parseFloat(e.sfxLaut)) : undefined,
  } });
  $("duckingAn").checked = e.ducking !== false;
  if (studio) studio.filterSetzen(e.stimmfilter);
  if (e.kiStimme) {
    const sel = $("kiStimme");
    if (![...sel.options].some((o) => o.value === e.kiStimme)) sel.add(new Option(e.kiStimme, e.kiStimme));
    sel.value = e.kiStimme;
  }
}

function projektSammeln() {
  return {
    ...zustand.projekt,
    kanal: EINSTELLUNGEN.id,
    name: $("projektName").value.trim() || "Ohne Namen",
    nameManuell: !!zustand.projekt?.nameManuell,
    skript: $("skript").value,
    musikWahl: $("musikWahl").value,
    musikManuell: !!zustand.projekt?.musikManuell,
    musikDatei: zustand.musikDateiInfo || null,
    einstellungen: einstellungenHolen(),
    stimme: zustand.stimmeRoh ? { ...zustand.stimmeRoh, feste: zustand.festeDauern } : null,
    takes: studio ? studio.takesHolen() : (zustand.projekt.takes || []),
  };
}

async function jetztSpeichern() {
  clearTimeout(speicherTimer);
  if (!zustand.projekt || laedt) return;
  try {
    const p = projektSammeln();
    await P.projektSpeichern(p);
    zustand.projekt = p;
    status("✓ Gespeichert " + new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }), "ok");
    syncPlanen(20000);
  } catch (e) {
    status("⚠ Speichern ging nicht", "fehler");
  }
}

function spaeterSpeichern() {
  if (laedt || !zustand.projekt) return;
  status("Speichert …");
  clearTimeout(speicherTimer);
  speicherTimer = setTimeout(jetztSpeichern, 800);
}

function pfadAnzeigen() {
  const p = zustand.projekt;
  $("projektPfad").textContent = [EINSTELLUNGEN.name, p?.ordner].filter(Boolean).join("  ›  ");
}

function stimmeZuruecksetzen() {
  zustand.stimme = null; zustand.festeDauern = null; zustand.stimmeRoh = null;
  $("btnExport").disabled = true;
  $("btnExport").textContent = "Video erstellen";
  $("exportInfo").textContent = "Erst die Stimme aufnehmen oder erzeugen.";
  $("exportInfo").className = "info";
  $("stimmeInfo").textContent = "";
  $("stimmePlayer").hidden = true;
  $("download").hidden = true; $("teilen").hidden = true; $("hochladen").hidden = true; $("anTikTok").hidden = true; $("tiktokInfo").textContent = "";
  $("balken").style.width = "0";
}

async function projektOeffnen(p) {
  laedt = true;
  vorschauStop();
  zustand.projekt = p;
  try { localStorage.setItem(letzterSchluessel(), p.id); } catch (e) { /* egal */ }
  $("projektName").value = anzeigeName(p);
  pfadAnzeigen();
  $("skript").value = p.skript || "";
  einstellungenSetzen(p.einstellungen);
  $("musikWahl").value = p.musikWahl ?? EINSTELLUNGEN.musik;
  if ($("musikWahl").value !== (p.musikWahl ?? EINSTELLUNGEN.musik)) {   // alte, entfernte Musik → neu empfehlen
    $("musikWahl").value = EINSTELLUNGEN.musik; p.musikManuell = false;
  }
  zuletztSongsLaden(p.id);
  zustand.musikDateiInfo = p.musikDatei || null;
  zustand.musikDatei = null;
  if (p.musikDatei?.blob) {
    try { zustand.musikDatei = await dekodieren(p.musikDatei.blob); $("musikName").textContent = p.musikDatei.name; } catch (e) { /* egal */ }
  } else $("musikName").textContent = "";
  $("musikDateiReihe").hidden = $("musikWahl").value !== "datei";
  zustand.sfxSchluessel = ""; zustand.musikSchluessel = ""; zustand.vorschauZeit = 0;
  stimmeZuruecksetzen();
  skriptAktualisieren();
  try {
    if (studio) await studio.takesSetzen(p.takes);
    if (p.stimme?.blob) await stimmeSetzen(p.stimme.blob, p.stimme.quelle + " (gespeichert)", p.stimme.feste);
  } catch (e) { /* Stimme nicht lesbar */ }
  await videosAnzeigen();
  laedt = false;
  status("✓ Geöffnet", "ok");
}

async function projektNeu({ name, ordner = "", skript = "" } = {}) {
  await jetztSpeichern();
  // Kein Namens-Fenster mehr: der Name kommt automatisch aus dem Skript
  const p = {
    id: P.neueId(), kanal: EINSTELLUNGEN.id, name: (name || "").trim() || nameAusSkript(skript) || "Neues Projekt",
    nameManuell: !!(name && name.trim()), ordner,
    erstellt: Date.now(), skript, musikWahl: EINSTELLUNGEN.musik, einstellungen: null, stimme: null, takes: [],
  };
  await P.projektSpeichern(p);
  await projektOeffnen(p);
  $("fensterZu")?.click();
  $("projekteFenster").hidden = true;
}

// Beim Start / Kanalwechsel: zuletzt benutztes Projekt öffnen, sonst ein erstes anlegen
async function projektFuerKanalOeffnen() {
  let liste = [];
  try { liste = await P.projekteVonKanal(EINSTELLUNGEN.id); } catch (e) { /* kein Speicher */ }
  let id = null;
  try { id = localStorage.getItem(letzterSchluessel()); } catch (e) { /* egal */ }
  const u = new URL(location.href);
  if (u.searchParams.get("projekt")) { id = u.searchParams.get("projekt"); u.searchParams.delete("projekt"); history.replaceState(null, "", u); }
  const p = liste.find((x) => x.id === id) || liste.sort((a, b) => b.geaendert - a.geaendert)[0];
  if (p) return projektOeffnen(p);
  // altes, nur im Browser gemerktes Skript übernehmen – sonst Beispiel
  const skript = laden() || await textDatei("beispiel");
  const neu = {
    id: P.neueId(), kanal: EINSTELLUNGEN.id, name: "Erstes Projekt", ordner: "", erstellt: Date.now(),
    automatisch: skript, skript, musikWahl: EINSTELLUNGEN.musik, einstellungen: null, stimme: null, takes: [],
  };
  try { await P.projektSpeichern(neu); } catch (e) { /* ohne Speicher weiter */ }
  return projektOeffnen(neu);
}

// ---- fertige Videos des Projekts
async function videosAnzeigen() {
  const ziel = $("videoListe");
  if (!zustand.projekt) return;
  let videos = [];
  try { videos = await P.videosVonProjekt(zustand.projekt.id); } catch (e) { /* egal */ }
  $("videoAnzahl").textContent = videos.length;
  if (!videos.length) { ziel.innerHTML = `<div class="leer">Noch keine Videos. Bei Schritt 4 erstellen – sie landen dann automatisch hier.</div>`; return; }
  ziel.innerHTML = videos.map((v) => `
    <div class="video-zeile" data-id="${v.id}">
      <div class="infos">
        <div class="name">${html(v.titel || v.name)}</div>
        <div class="meta">${datumText(v.erstellt)} · ${Math.round(v.dauer || 0)} s · ${mb(v.groesse)}${v.blob ? "" : ` · <span class="wolke">☁ in der Cloud</span>`}</div>
      </div>
      <div class="zeile-knoepfe">
        <button data-v="ansehen" title="Ansehen">▶</button>
        <button data-v="laden" title="Herunterladen">⬇</button>
        ${navigator.canShare ? `<button data-v="teilen" title="Teilen / In Fotos sichern">↗</button>` : ""}
        <button data-v="tiktok" title="Als Entwurf in die TikTok-App schicken">🎵</button>
        <button data-v="loeschen" title="Löschen">🗑</button>
      </div>
    </div>`).join("");
}

async function videoAktion(aktion, id) {
  if (aktion === "tiktok") return anTikTok(id);
  const v = await P.videoLaden(id);
  if (!v) return;
  if (aktion === "loeschen") { /* braucht die Datei nicht */ }
  else if (!v.blob) {
    const knopf = document.querySelector(`.video-zeile[data-id="${id}"] [data-v="${aktion}"]`);
    if (knopf) knopf.textContent = "…";
    try { v.blob = await S.videoDateiHolen(v); }
    catch (e) { alert("Das Video konnte nicht aus der Cloud geladen werden. Bist du online?"); videosAnzeigen(); return; }
    videosAnzeigen();
    if (aktion === "teilen") { alert("Video ist jetzt geladen – bitte nochmal auf Teilen tippen."); return; }
  }
  if (aktion === "ansehen") {
    $("videoTitel").textContent = v.titel || v.name;
    $("videoPlayer").src = URL.createObjectURL(v.blob);
    $("videoFenster").hidden = false;
    $("videoPlayer").play().catch(() => {});
  }
  if (aktion === "laden") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(v.blob); a.download = v.name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  if (aktion === "teilen") {
    const f = new File([v.blob], v.name, { type: v.typ });
    try { await navigator.share({ files: [f], title: v.titel || v.name }); } catch (e) { /* abgebrochen */ }
  }
  if (aktion === "loeschen" && confirm(`Video „${v.titel || v.name}“ löschen? Das geht nicht rückgängig.`)) {
    await P.videoLoeschen(id);
    videosAnzeigen();
  }
}

// Video als Entwurf in die TikTok-App schicken – Caption kommt in die Zwischenablage
async function anTikTok(id) {
  const knopf = document.querySelector(`.video-zeile[data-id="${id}"] [data-v="tiktok"]`);
  await entwurfSchicken(async () => {
    const v = await P.videoLaden(id);
    if (!v.blob) v.blob = await S.videoDateiHolen(v);
    return v.blob;
  }, knopf, null);
  if (knopf) knopf.textContent = "🎵";
}

// Video als Entwurf in die TikTok-App schicken – Caption kommt vorher in die Zwischenablage
async function entwurfSchicken(blobHolen, knopf, info) {
  const caption = uploadTexte($("skript").value, EINSTELLUNGEN.id).caption;
  try { await navigator.clipboard.writeText(caption); } catch (e) { /* egal */ }
  const melden = (t) => { if (info) info.textContent = t; else if (knopf) knopf.title = t; };
  const altText = knopf?.textContent;
  if (knopf) { knopf.disabled = true; if (!info) knopf.textContent = "…"; }
  let text;
  try {
    const blob = await blobHolen();
    const erg = await T.entwurfSenden(blob, melden);
    text = (erg === "fertig" ? "✅ Ist in deiner TikTok-App angekommen" : "📤 Ist hochgeladen – TikTok verarbeitet es noch, gleich in der App nachsehen")
      + " – in TikTok unter Posteingang → Systembenachrichtigungen antippen, kurz warten. Die Caption ist schon kopiert: in TikTok einfügen, passendes Cover wählen, planen – und danach hier auf der Projekte-Seite „Geplant“ mit Uhrzeit setzen.";
  } catch (e) { text = "⚠ TikTok: " + e.message; }
  if (info) { info.textContent = text; info.className = text.startsWith("⚠") ? "info fehler" : "info ok"; }
  else alert(text);
  if (knopf) { knopf.disabled = false; if (!info) knopf.textContent = altText; knopf.title = "Als Entwurf in die TikTok-App schicken"; }
}

// ---- Musik: Liste + Empfehlung nach Stimmung
function musikListeBauen() {
  const w = $("musikWahl");
  w.innerHTML = `<option value="">Keine Musik</option>` +
    SONGS.map((s) => `<option value="${s.id}">${s.name} – ${s.stimmung}</option>`).join("") +
    `<option value="datei">Eigene Datei …</option>`;
}

let zuletztSongs = [];
async function zuletztSongsLaden(ohneId) {
  try {
    const liste = (await P.projekteVonKanal(EINSTELLUNGEN.id))
      .filter((p) => p.id !== ohneId && p.musikWahl)
      .sort((a, b) => (b.geaendert || 0) - (a.geaendert || 0));
    zuletztSongs = liste.slice(0, 4).map((p) => p.musikWahl);
  } catch (e) { zuletztSongs = []; }
  musikEmpfehlung();
}

// Empfiehlt einen Song zur Stimmung des Skripts und wählt ihn vor, solange nicht selbst gewählt wurde
function musikEmpfehlung(erzwingen = false) {
  const tipp = $("musikTipp");
  const skript = $("skript").value;
  if (!skript.trim()) { tipp.hidden = true; return; }
  const { song, grund } = songEmpfehlen(skript, EINSTELLUNGEN.id, zustand.szenen || [], zuletztSongs);
  const manuell = !!zustand.projekt?.musikManuell && !erzwingen;
  const w = $("musikWahl");
  if (!manuell && !laedt && w.value !== song.id && w.value !== "datei") {
    w.value = song.id;
    zustand.musikSchluessel = "";
    $("musikDateiReihe").hidden = true;
    spaeterSpeichern();
  }
  tipp.hidden = false;
  if (w.value === song.id) {
    tipp.innerHTML = `💡 <b>${song.name}</b> passt zur Stimmung des Skripts (${grund})${manuell ? "" : " – automatisch gewählt"}.`;
  } else {
    tipp.innerHTML = `💡 Empfehlung für dieses Skript: <b>${song.name}</b> (${song.stimmung}) – wirkt ${grund}. <button class="klein" data-tipp="1">Übernehmen</button>`;
  }
}

// ---- Konto & Synchronisierung (GitHub)
let syncTimer = null;

function kontoAnzeigen() {
  const k = S.angemeldet();
  $("btnKonto").textContent = k ? `☁ ${k.name}` : "👤 Anmelden";
  $("btnKonto").classList.toggle("drin", !!k);
  $("hinweis").textContent = k ? "Projekte werden mit deinem privaten GitHub-Speicher abgeglichen." : "Läuft komplett in deinem Browser – nichts wird hochgeladen.";
  $("formAnmelden").hidden = !!k;
  $("formEinrichten").hidden = true;
  $("kontoDrin").hidden = !k;
  $("kontoTitel").textContent = k ? "Konto" : "Anmelden";
  if (k) $("kontoName").textContent = k.name;
  syncInfoAnzeigen();
}

function syncInfoAnzeigen(text) {
  if (text) { $("syncInfo").textContent = text; return; }
  const t = S.letzterSync();
  $("syncInfo").textContent = t ? "Zuletzt abgeglichen: " + new Date(t).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "Noch nicht abgeglichen.";
}

function syncPlanen(ms) {
  if (!S.angemeldet()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncJetzt(), ms);
}

async function syncJetzt(beimStart = false) {
  if (!S.angemeldet()) return;
  clearTimeout(syncTimer);
  const knopf = $("btnKonto");
  knopf.textContent = "☁ …";
  try {
    const r = await S.synchronisieren((t) => { if (t) { syncInfoAnzeigen(t); knopf.textContent = "☁ " + t; } });
    kontoAnzeigen();
    if (!r) return;
    if (r.hoch || r.runter || r.geloescht) syncInfoAnzeigen(`✓ Abgeglichen: ${r.hoch} hochgeladen, ${r.runter} geholt, ${r.geloescht} gelöscht.`);
    const aktuell = zustand.projekt?.id;
    if (aktuell && r.projekteGeholt.includes(aktuell)) {
      const p = await P.projektLaden(aktuell);
      if (p) { await projektOeffnen(p); status(beimStart ? "✓ Vom anderen Gerät aktualisiert" : "✓ Vom anderen Gerät aktualisiert", "ok"); }
    } else if (aktuell && !(await P.projektLaden(aktuell))) {
      zustand.projekt = null;
      await projektFuerKanalOeffnen();
    }
    videosAnzeigen();
    if (!$("projekteFenster").hidden) projekteAnzeigen();
  } catch (e) {
    kontoAnzeigen();
    knopf.textContent = "☁ ⚠";
    syncInfoAnzeigen(e.status === 401
      ? "⚠ Der GitHub-Schlüssel ist abgelaufen oder ungültig. Bitte abmelden und das Konto neu einrichten."
      : "⚠ Abgleich ging nicht (" + (e.message || e) + "). Wird später nochmal versucht.");
    syncPlanen(120000);
  }
}

function kontoVerbinden() {
  const fehler = (t) => ($("kontoFehler").textContent = t || "");
  $("btnKonto").addEventListener("click", () => { fehler(); kontoAnzeigen(); $("kontoFenster").hidden = false; });
  $("btnKontoZu").addEventListener("click", () => ($("kontoFenster").hidden = true));
  $("kontoFenster").addEventListener("click", (e) => { if (e.target.id === "kontoFenster") $("kontoFenster").hidden = true; });
  $("zuEinrichten").addEventListener("click", (e) => { e.preventDefault(); fehler(); $("formAnmelden").hidden = true; $("formEinrichten").hidden = false; $("kontoTitel").textContent = "Konto einrichten"; });
  $("zuAnmelden").addEventListener("click", (e) => { e.preventDefault(); fehler(); kontoAnzeigen(); });
  const fertig = async () => {
    $("anPasswort").value = ""; $("einPasswort").value = ""; $("einPasswort2").value = ""; $("einToken").value = "";
    kontoAnzeigen();
    await jetztSpeichern();
    // automatisch angelegte, unbenutzte Start-Projekte nicht in die Cloud schicken
    for (const p of await P.alleProjekte()) {
      const unbenutzt = p.automatisch !== undefined && p.skript === p.automatisch && !p.stimme && !(p.takes || []).length
        && !(await P.videosVonProjekt(p.id)).length;
      if (unbenutzt) await P.projektLoeschen(p.id, false);
    }
    await S.synchronisieren((t) => t && syncInfoAnzeigen(t)).catch(() => {});
    zustand.projekt = null;
    await projektFuerKanalOeffnen();
    await syncJetzt();
  };
  $("formAnmelden").addEventListener("submit", async (e) => {
    e.preventDefault(); fehler();
    const b = e.submitter; if (b) { b.disabled = true; b.textContent = "Prüfe …"; }
    try { await S.anmelden($("anName").value, $("anPasswort").value); await fertig(); }
    catch (err) { fehler(err.message); }
    finally { if (b) { b.disabled = false; b.textContent = "Anmelden"; } }
  });
  $("formEinrichten").addEventListener("submit", async (e) => {
    e.preventDefault(); fehler();
    if ($("einPasswort").value !== $("einPasswort2").value) { fehler("Die Passwörter sind nicht gleich."); return; }
    const b = e.submitter; if (b) { b.disabled = true; b.textContent = "Richte ein …"; }
    try { await S.einrichten($("einName").value, $("einPasswort").value, $("einToken").value, $("einRepo").value); await fertig(); }
    catch (err) { fehler(err.message); }
    finally { if (b) { b.disabled = false; b.textContent = "Konto einrichten"; } }
  });
  $("btnSync").addEventListener("click", () => syncJetzt());
  $("btnAbmelden").addEventListener("click", () => {
    if (!confirm("Abmelden? Deine Projekte bleiben auf diesem Gerät, werden aber nicht mehr abgeglichen.")) return;
    S.abmelden(); kontoAnzeigen();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - S.letzterSync() > 60000) syncJetzt();
  });
  kontoAnzeigen();
}

// ---- Projekt-Übersicht
async function projekteAnzeigen() {
  await jetztSpeichern();
  $("projekteTitel").textContent = `Meine Projekte · ${EINSTELLUNGEN.name}`;
  const liste = (await P.projekteVonKanal(EINSTELLUNGEN.id)).sort((a, b) => b.geaendert - a.geaendert);
  const anzahl = {};
  for (const p of liste) anzahl[p.id] = (await P.videosVonProjekt(p.id)).length;
  const ordner = [...new Set(liste.map((p) => p.ordner || ""))].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "de")));
  $("projektListe").innerHTML = !liste.length ? `<div class="leer">Noch keine Projekte.</div>` : ordner.map((o) => `
    <div class="ordner-kopf">${o ? "📁 " + html(o) : "Ohne Ordner"}</div>
    ${liste.filter((p) => (p.ordner || "") === o).map((p) => `
      <div class="projekt-zeile ${p.id === zustand.projekt?.id ? "aktuell" : ""}" data-id="${p.id}">
        <div class="infos">
          <div class="name">${html(anzeigeName(p))}</div>
          <div class="meta">geändert ${datumText(p.geaendert || p.erstellt)} · ${anzahl[p.id]} Video${anzahl[p.id] === 1 ? "" : "s"}${p.stimme ? " · Stimme ✓" : ""}</div>
        </div>
        <div class="zeile-knoepfe">
          ${p.id === zustand.projekt?.id ? "" : `<button data-p="oeffnen">Öffnen</button>`}
          <button data-p="umbenennen" title="Umbenennen">✎</button>
          <button data-p="ordner" title="In Ordner verschieben">↪</button>
          <button data-p="kopie" title="Duplizieren">⧉</button>
          <button data-p="datei" title="Als Datei sichern">⬇</button>
          <button data-p="loeschen" title="Löschen">🗑</button>
        </div>
      </div>`).join("")}`).join("");
  const sp = await P.speicherBelegt();
  $("speicherInfo").innerHTML = (sp ? `Speicher im Browser: ${mb(sp.belegt)} belegt. ` : "") +
    "Alles bleibt nur auf diesem Gerät. Wichtige Projekte mit ⬇ als Datei sichern – damit kannst du sie auch auf ein anderes Gerät holen." +
    (IST_IOS ? " <b>iPhone:</b> Video-Maker zum Home-Bildschirm hinzufügen, sonst kann Safari Daten nach einigen Tagen ohne Nutzung löschen." : "");
  $("projekteFenster").hidden = false;
}

async function ordnerFragen(aktuell = "") {
  const liste = [...new Set((await P.projekteVonKanal(EINSTELLUNGEN.id)).map((p) => p.ordner).filter(Boolean))];
  const antwort = prompt(`Ordner-Name (leer lassen = kein Ordner)${liste.length ? "\nVorhanden: " + liste.join(", ") : ""}`, aktuell);
  return antwort === null ? null : antwort.trim();
}

async function projektAktion(aktion, id) {
  const istAktuell = id === zustand.projekt?.id;
  const p = istAktuell ? projektSammeln() : await P.projektLaden(id);
  if (!p) return;
  if (aktion === "oeffnen") { await jetztSpeichern(); await projektOeffnen(p); $("projekteFenster").hidden = true; return; }
  if (aktion === "umbenennen") {
    const n = prompt("Neuer Name (leer lassen = automatisch aus dem Skript):", anzeigeName(p));
    if (n === null) return;
    p.name = n.trim() || anzeigeName({ ...p, nameManuell: false });
    p.nameManuell = !!n.trim();
    if (istAktuell) { $("projektName").value = p.name; zustand.projekt.nameManuell = p.nameManuell; }
  }
  if (aktion === "ordner") {
    const o = await ordnerFragen(p.ordner || "");
    if (o === null) return;
    p.ordner = o;
  }
  if (aktion === "kopie") {
    const kopie = { ...p, id: P.neueId(), name: p.name + " (Kopie)", erstellt: Date.now() };
    await P.projektSpeichern(kopie);
    return projekteAnzeigen();
  }
  if (aktion === "datei") {
    const blob = await P.projektExportieren(p);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name.replace(/[^\wäöüÄÖÜß -]+/g, "").trim() || "projekt"}.videomaker.json`;
    document.body.appendChild(a); a.click(); a.remove();
    return;
  }
  if (aktion === "loeschen") {
    const n = (await P.videosVonProjekt(id)).length;
    if (!confirm(`Projekt „${p.name}“${n ? ` mit ${n} Video${n === 1 ? "" : "s"}` : ""} löschen? Das geht nicht rückgängig.`)) return;
    await P.projektLoeschen(id);
    if (istAktuell) { zustand.projekt = null; await projektFuerKanalOeffnen(); }
    return projekteAnzeigen();
  }
  await P.projektSpeichern(p);
  if (istAktuell) { zustand.projekt = p; pfadAnzeigen(); }
  projekteAnzeigen();
}

async function projektDateiLaden(datei) {
  try {
    const p = await P.projektImportieren(datei);
    if (!KANAELE[p.kanal]) p.kanal = EINSTELLUNGEN.id;
    await P.projektSpeichern(p);
    $("projekteFenster").hidden = true;
    if (p.kanal !== EINSTELLUNGEN.id) {
      try { localStorage.setItem(`videomaker-letztes-${p.kanal}`, p.id); } catch (e) { /* egal */ }
      await kanalWechseln(p.kanal);
    } else {
      await jetztSpeichern();
      await projektOeffnen(p);
    }
  } catch (e) {
    alert("Projekt konnte nicht geladen werden: " + e.message);
  }
}

function projektKnoepfeVerbinden() {
  $("projektName").addEventListener("input", () => {
    if (zustand.projekt) zustand.projekt.nameManuell = !!$("projektName").value.trim();   // leer = wieder automatisch
    spaeterSpeichern();
  });
  $("projektName").addEventListener("change", () => { if (!$("projektName").value.trim()) skriptAktualisieren(); });
  $("btnProjekte").addEventListener("click", projekteAnzeigen);
  $("btnNeu").addEventListener("click", () => projektNeu());
  $("btnNeu2").addEventListener("click", () => projektNeu());
  $("btnDuplizieren").addEventListener("click", async () => {
    await jetztSpeichern();
    const p = projektSammeln();
    const kopie = { ...p, id: P.neueId(), name: p.name + " (Kopie)", erstellt: Date.now() };
    await P.projektSpeichern(kopie);
    await projektOeffnen(kopie);
  });
  $("btnOrdner").addEventListener("click", async () => {
    const o = await ordnerFragen(zustand.projekt?.ordner || "");
    if (o === null) return;
    zustand.projekt.ordner = o;
    pfadAnzeigen();
    jetztSpeichern();
  });
  $("btnFensterZu").addEventListener("click", () => ($("projekteFenster").hidden = true));
  $("projekteFenster").addEventListener("click", (e) => {
    if (e.target.id === "projekteFenster") { $("projekteFenster").hidden = true; return; }
    const b = e.target.closest("[data-p]");
    if (b) projektAktion(b.dataset.p, b.closest("[data-id]").dataset.id);
  });
  $("dateiProjekt").addEventListener("change", (e) => { if (e.target.files[0]) projektDateiLaden(e.target.files[0]); e.target.value = ""; });
  $("videoListe").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (b) videoAktion(b.dataset.v, b.closest("[data-id]").dataset.id);
  });
  const videoZu = () => { $("videoFenster").hidden = true; $("videoPlayer").pause(); };
  $("btnVideoZu").addEventListener("click", videoZu);
  $("videoFenster").addEventListener("click", (e) => { if (e.target.id === "videoFenster") videoZu(); });
  // Einstellungen → automatisch speichern
  for (const id of ["animAn", "sfxAn", "stempelAn", "ctaAn", "wasserzeichenAn", "duckingAn", "musikWahl", "kiStimme"]) $(id).addEventListener("change", spaeterSpeichern);
  $("duckingAn").addEventListener("change", spaeterSpeichern);
  $("mixZurueck").addEventListener("click", () => mischpult.zuruecksetzen());
  document.addEventListener("visibilitychange", () => { if (document.hidden) jetztSpeichern(); });
  window.addEventListener("pagehide", () => jetztSpeichern());
  P.dauerhaftAnfragen();
}

// -------------------------------------------------------------------- Kanal
function kanalOberflaeche() {
  const k = EINSTELLUNGEN;
  document.title = `${k.name} – Video-Maker`;
  $("markeText").textContent = k.marke;
  document.documentElement.style.setProperty("--rot", k.akzent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", k.hintergrund[0]);
  $("kanalWahl").value = k.id;
  $("musikWahl").value = k.musik;
  $("musikDateiReihe").hidden = $("musikWahl").value !== "datei";
}

async function kanalWechseln(id, ersterStart = false) {
  if (!ersterStart) await jetztSpeichern();
  vorschauStop();
  kanalSetzen(id);
  try { localStorage.setItem("videomaker-kanal", id); } catch (e) { /* egal */ }
  const u = new URL(location.href);
  if (u.searchParams.get("kanal") !== id) { u.searchParams.set("kanal", id); history.replaceState(null, "", u); }
  kanalOberflaeche();
  textDatei("vorlage").then((t) => (VORLAGE_TEXT = t));
  await projektFuerKanalOeffnen();
}

// -------------------------------------------------------------------- Start
async function start() {
  musikListeBauen();
  if (IST_IOS && !navigator.standalone) $("iosTipp").hidden = false;
  await schriftenLaden("fonts/");
  // Kanal: aus Link (?kanal=sparen), sonst zuletzt benutzt
  const sel = $("kanalWahl");
  for (const k of Object.values(KANAELE)) sel.add(new Option(k.name, k.id));
  let kanal = new URL(location.href).searchParams.get("kanal");
  if (!KANAELE[kanal]) { try { kanal = localStorage.getItem("videomaker-kanal"); } catch (e) { kanal = null; } }
  const startKanal = KANAELE[kanal] ? kanal : STANDARD_KANAL;
  kanalSetzen(startKanal);
  sel.addEventListener("change", () => kanalWechseln(sel.value));

  let warte;
  $("skript").addEventListener("input", () => { clearTimeout(warte); warte = setTimeout(skriptAktualisieren, 250); });
  $("vorlagen").addEventListener("change", async (e) => {
    if (!e.target.value) return;
    if ($("skript").value.trim() && !confirm("Aktuelles Skript ersetzen?")) { e.target.value = ""; return; }
    $("skript").value = await textDatei(e.target.value);
    e.target.value = "";
    skriptAktualisieren();
  });
  $("btnPrompt").addEventListener("click", promptKopieren);
  $("btnLeeren").addEventListener("click", () => {
    const feld = $("skript");
    if (feld.value.trim() && !confirm("Skript wirklich leeren?")) return;
    vorschauStop();
    feld.value = "";
    zustand.vorschauZeit = 0;
    skriptAktualisieren();
    feld.focus();
  });
  studio = new Studio($("studio"), {
    neuerAudioContext,
    onFertig: (blob, feste) => stimmeSetzen(blob, "Studio-Aufnahme", feste),
    onAenderung: () => spaeterSpeichern(),
    onStatus: (text, art) => { $("stimmeInfo").textContent = text; $("stimmeInfo").className = "info " + (art || ""); },
  });
  studio.teileSetzen(zustand.szenen);
  $("tabSelbst").addEventListener("click", () => tabWaehlen(false));
  $("tabKi").addEventListener("click", () => tabWaehlen(true));
  $("btnKi").addEventListener("click", kiErzeugen);
  $("dateiStimme").addEventListener("change", (e) => e.target.files[0] && stimmeSetzen(e.target.files[0], e.target.files[0].name));
  $("dateiMusik").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      zustand.musikDatei = await dekodieren(f);
      zustand.musikDateiInfo = { name: f.name, blob: f };
      $("musikWahl").value = "datei";
      spaeterSpeichern();
      $("musikName").textContent = f.name;
      $("musikName").className = "info ok";
    } catch (err) {
      $("musikName").textContent = "Konnte die Musik nicht lesen.";
      $("musikName").className = "info fehler";
    }
  });
  const musikAnzeige = () => { $("musikDateiReihe").hidden = $("musikWahl").value !== "datei"; };
  musikAnzeige();
  $("musikWahl").addEventListener("change", () => {
    musikAnzeige();
    zustand.musikSchluessel = "";
    if (zustand.projekt) zustand.projekt.musikManuell = true;   // selbst gewählt → nicht mehr automatisch wechseln
    musikEmpfehlung();
  });
  $("musikTipp").addEventListener("click", (e) => {
    const a = e.target.closest("[data-tipp]")?.dataset.tipp;
    if (!a) return;
    if (zustand.projekt) zustand.projekt.musikManuell = false;
    musikEmpfehlung(true);
    spaeterSpeichern();
  });
  $("btnMusikProbe").addEventListener("click", musikProbe);
  $("btnJingle").addEventListener("click", async () => {
    const ac = neuerAudioContext();
    const puffer = await erkennungstonRendern(EINSTELLUNGEN.jingle, RATE);
    const q = ac.createBufferSource(); q.buffer = puffer;
    const g = ac.createGain(); g.gain.value = Math.max(0.4, mischpult.gain("sfx"));
    q.connect(g).connect(ac.destination);
    q.start(ac.currentTime + 0.05);
    q.onended = () => ac.close();
  });
  $("animAn").addEventListener("change", () => zeichnen(zustand.vorschauZeit));
  $("wasserzeichenAn").addEventListener("change", () => {
    EINSTELLUNGEN.wasserzeichen = $("wasserzeichenAn").checked;
    zeichnen(zustand.vorschauZeit);
  });
  $("ctaAn").addEventListener("change", () => {
    EINSTELLUNGEN.cta = $("ctaAn").checked;
    zustand.sfxSchluessel = "";
    planBerechnen();
  });
  $("stempelAn").addEventListener("change", () => {
    EINSTELLUNGEN.stempelAn = $("stempelAn").checked;
    zustand.sfxSchluessel = "";
    zeichnen(zustand.vorschauZeit);
  });
  $("btnPlay").addEventListener("click", () => (zustand.spielt ? vorschauStop() : vorschauStart()));
  $("vorschauKlick").addEventListener("click", () => (zustand.spielt ? vorschauStop() : vorschauStart()));
  const grossUmschalten = (an) => {
    const box = $("vorschauBox");
    an = an ?? !box.classList.contains("vollansicht");
    box.classList.toggle("vollansicht", an);
    document.body.classList.toggle("vorschau-offen", an);
    $("btnGross").textContent = an ? "✕" : "⛶";
  };
  $("btnGross").addEventListener("click", (e) => { e.stopPropagation(); grossUmschalten(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("vorschauBox").classList.contains("vollansicht")) grossUmschalten(false); });
  $("zeitleiste").addEventListener("input", (e) => { vorschauStop(); zeichnen((e.target.value / 1000) * zustand.laenge); });
  $("btnExport").addEventListener("click", exportieren);
  $("anTikTok").addEventListener("click", () => {
    if (!zustand.letzterBlob) return;
    entwurfSchicken(async () => zustand.letzterBlob, $("anTikTok"), $("tiktokInfo"));
  });
  $("teilen").addEventListener("click", async () => {
    try {
      await navigator.share({ files: [zustand.teilDatei], title: zustand.meta.TITEL || EINSTELLUNGEN.name });
    } catch (e) { /* abgebrochen */ }
  });
  document.querySelectorAll("[data-kopie]").forEach((b) =>
    b.addEventListener("click", async () => {
      await kopieren($(b.dataset.kopie).value, $(b.dataset.kopie));
      b.textContent = "✓";
      setTimeout(() => (b.textContent = "Kopieren"), 1500);
    }));
  projektKnoepfeVerbinden();
  kontoVerbinden();
  if (S.angemeldet() && !S.letzterSync()) { try { await S.synchronisieren(); } catch (e) { /* später nochmal */ } }
  await kanalWechseln(startKanal, true);
  syncJetzt(true);
}

start();
