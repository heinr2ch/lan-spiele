// Prompt Studio: Anfrage an Claude zusammenklicken, Varianten pro Kategorie speichern (mit Sync),
// Claudes Antwort einfügen → Skripte werden automatisch Projekte.
import { EINSTELLUNGEN } from "./render.js?v=pstudio1";
import * as P from "./projekte.js?v=pstudio1";
import * as S from "./sync.js?v=pstudio1";
import * as T from "./tiktok.js?v=pstudio1";
import { nameAusSkript } from "./texte.js?v=pstudio1";
import { songEmpfehlen } from "./musikwahl.js?v=pstudio1";

const PFAD = "einstellungen/prompts.json";
const LOKAL = "videomaker-prompts";
const $ = (id) => document.getElementById(id);
const html = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const LAENGEN = {
  kurz: { name: "ca. 60 Sek.", woerter: "150–170" },
  mittel: { name: "ca. 80 Sek.", woerter: "200–230" },
  lang: { name: "ca. 95 Sek.", woerter: "240–270" },
};

// Bausteine zum Anhaken (hook, kommentar und schluss sind immer dabei)
export const BAUSTEINE = [
  ["Handy", [["sms", "SMS"], ["chat", "Chat"], ["anruf", "Anruf"], ["kianruf", "KI-Anruf"], ["mail", "Mail"], ["webseite", "Webseite"], ["suche", "Suche"], ["konto", "Banking-App"], ["bewertungen", "Bewertungen"]]],
  ["Karten", [["info", "Info"], ["warnung", "Warnung"], ["tipp", "Tipp"], ["checkliste", "Checkliste"], ["quiz", "Quiz"], ["mythos", "Mythos"], ["eilmeldung", "Eilmeldung"]]],
  ["Zahlen & Geld", [["vergleich", "Vorher/Nachher"], ["zahl", "Große Zahl"], ["diagramm", "Diagramm"], ["bon", "Kassenbon"], ["kalender", "Kalender"], ["preisschild", "Preisschild"], ["sparschwein", "Sparschwein"], ["waage", "Waage"], ["timer", "Countdown"], ["duell", "Duell"]]],
  ["Effekte", [["kreis", "Rot einkreisen"]]],
];

const STANDARD_BAUSTEINE = {
  masche: ["sms", "chat", "anruf", "kianruf", "mail", "webseite", "suche", "konto", "bewertungen", "warnung", "tipp", "checkliste", "quiz", "eilmeldung", "timer", "kalender", "kreis"],
  sparen: ["info", "tipp", "vergleich", "zahl", "diagramm", "bon", "kalender", "quiz", "checkliste", "mythos", "preisschild", "sparschwein", "waage", "timer", "konto"],
  duell: ["duell", "quiz", "zahl", "kalender", "diagramm", "bon", "checkliste", "tipp", "preisschild", "waage", "sparschwein", "mythos"],
};

const neueVariante = (kanal, name = "Standard") => ({
  id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
  name, anzahl: 5, laenge: "mittel", themen: "", trends: false,
  bausteine: [...(STANDARD_BAUSTEINE[kanal] || STANDARD_BAUSTEINE.sparen)],
  eigene: "", keineWdh: true, erfolge: true,
});

// ------------------------------------------------------------------ Speichern / Laden
let daten = { geaendert: 0, kanaele: {} };
let hochladenTimer = null;

function lokalLaden() {
  try { const d = JSON.parse(localStorage.getItem(LOKAL) || "null"); if (d && d.kanaele) daten = d; } catch (e) { /* egal */ }
}
function kanalDaten(kanal = EINSTELLUNGEN.id) {
  let k = daten.kanaele[kanal];
  if (!k || !k.varianten?.length) { const v = neueVariante(kanal); k = daten.kanaele[kanal] = { aktiv: v.id, varianten: [v] }; }
  if (!k.varianten.some((v) => v.id === k.aktiv)) k.aktiv = k.varianten[0].id;
  return k;
}
const aktiv = () => { const k = kanalDaten(); return k.varianten.find((v) => v.id === k.aktiv); };

function speichern() {
  daten.geaendert = Date.now();
  try { localStorage.setItem(LOKAL, JSON.stringify(daten)); } catch (e) { /* egal */ }
  clearTimeout(hochladenTimer);
  if (S.angemeldet()) hochladenTimer = setTimeout(() => S.jsonSpeichern(PFAD, daten, "Prompt Studio gespeichert").then(() => info("☁ gespeichert")).catch(() => info("☁ nicht gespeichert – später nochmal")), 1500);
}

async function wolkeAbgleichen() {
  if (!S.angemeldet()) return;
  try {
    const w = await S.jsonHolen(PFAD);
    if (w && w.kanaele && (w.geaendert || 0) > (daten.geaendert || 0)) {
      daten = w;
      try { localStorage.setItem(LOKAL, JSON.stringify(daten)); } catch (e) { /* egal */ }
      zeichnen();
    } else if (daten.geaendert && (!w || (w.geaendert || 0) < daten.geaendert)) {
      await S.jsonSpeichern(PFAD, daten, "Prompt Studio gespeichert");
    }
  } catch (e) { /* offline – lokal reicht */ }
}

// ------------------------------------------------------------------ Prompt bauen
let erfolgsCache = null;
async function erfolgeHolen() {
  if (erfolgsCache) return erfolgsCache;
  try {
    const { videos } = await T.videosHolen();
    const grenze = Date.now() - 90 * 86400000;
    erfolgsCache = (videos || []).filter((v) => v.zeit > grenze && v.aufrufe != null)
      .sort((a, b) => b.aufrufe - a.aufrufe).slice(0, 3)
      .map((v) => ({ titel: (v.titel || v.text || "").replace(/#[\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 90), aufrufe: v.aufrufe }));
  } catch (e) { erfolgsCache = []; }
  return erfolgsCache;
}
let bisherCache = { kanal: null, namen: [] };
async function bisherigeThemen() {
  if (bisherCache.kanal === EINSTELLUNGEN.id) return bisherCache.namen;
  let namen = [];
  try { namen = (await P.projekteVonKanal(EINSTELLUNGEN.id)).sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0)).map((p) => p.name).filter((n) => n && !/^(Neues Projekt|Ohne Namen|Erstes Projekt)$/i.test(n)); } catch (e) { /* egal */ }
  bisherCache = { kanal: EINSTELLUNGEN.id, namen: [...new Set(namen)].slice(0, 60) };
  return bisherCache.namen;
}

let vorlageHolen = () => "";
export async function promptBauen(v = aktiv()) {
  const k = EINSTELLUNGEN;
  const L = LAENGEN[v.laenge] || LAENGEN.mittel;
  const bs = new Set(v.bausteine || []);
  const nutzbar = [...bs].filter((b) => b !== "kreis");
  const zeilen = [];
  zeilen.push(`Schreib mir ${v.anzahl} Skript${v.anzahl === 1 ? "" : "e"} für meinen Kanal „${k.name}“ (${k.thema}, TikTok/YouTube Shorts).`);
  if (v.themen.trim()) zeilen.push(`Themen: ${v.themen.trim()}${v.trends ? "\nRecherchiere zu diesen Themen vorher im Web aktuelle Fakten, Preise und Beispiele (Stand heute) und nutze sie." : ""}`);
  else if (v.trends) zeilen.push(`Themen: Such selbst ${v.anzahl === 1 ? "ein Thema" : v.anzahl + " verschiedene Themen"}, die gerade aktuell sind. Recherchiere dafür vorher im Web, was in Deutschland gerade passiert (neue Maschen, Preise, Trends, Saison, Nachrichten) und nutze aktuelle Fakten. Nenn am Ende kurz deine Quellen.`);
  else zeilen.push("Themen: Such passende, abwechslungsreiche Themen aus.");
  zeilen.push("", "Regeln:");
  zeilen.push("- Genau dieses Format (jede Szene beginnt mit [art] oder [art: Titel], SPRICH: = Vorlesetext)");
  zeilen.push(`- Pro Skript ${L.woerter} Wörter Vorlesetext (gesprochen ${L.name.replace("ca. ", "ca. ").replace("Sek.", "Sekunden")}). Das ist Pflicht: Zähl die Wörter nach und verlängere zu kurze Skripte (z. B. ein konkretes Beispiel oder einen weiteren Tipp ergänzen).`);
  // die Baustein-Beispiele im Kanal-Aufbau weglassen – welche erlaubt sind, regelt die Baustein-Zeile unten
  const aufbau = k.aufbau.replace(/\.?\s*Für Abwechslung[^.]*$/, "").replace(/\s*\([^)]*\)/g, "").replace(/\.?\s*Dazu passend z\. B\.[^.]*\./, ".");
  zeilen.push(`- Aufbau: ${aufbau}`);
  zeilen.push(`- ${k.regeln}`);
  zeilen.push(`- Schluss immer: SPRICH: ${k.stempel.join(" ").replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase())}. ${k.schlusszeile}`);
  zeilen.push("- Direkt vor [schluss] immer eine Szene [kommentar: …] mit einer kurzen Frage an die Zuschauer, passend zum Thema, die zum Kommentieren einlädt (z. B. „Hast du so was schon erlebt?“, „Wie machst du das?“, „Wem schickst du das als Erstes?“). Jedes Skript eine andere Frage. SPRICH: die Frage + „Schreib's in die Kommentare.“");
  if (k.id === "duell" || bs.has("duell")) zeilen.push("- [duell: Titel]-Baustein: Zeile „Teuer: Name | Preis“, Zeile „Clever: Name | Preis“, optional je Seite 1–2 Zeilen mit „-“ (kurze Info) und unten „= 65 € gespart“. Preise fair vergleichen (gleiche Menge, gleicher Zeitraum). SPRICH: erst beide Seiten vorstellen, dann das Urteil." + (k.id === "duell" ? " Jedes Skript hat mindestens ein [duell]." : ""));
  zeilen.push("- Überschriften in [titel] kurz halten: höchstens 3–4 Wörter bzw. ca. 22 Zeichen.");
  if (nutzbar.length) zeilen.push(`- Bausteine: Nutze außer hook, kommentar und schluss NUR diese: ${nutzbar.join(", ")}. In jedem Skript 2–3 davon, abwechselnd – nicht in jedem Skript dieselben. Die Reihenfolge der Szenen ruhig variieren.`);
  if (bs.has("kreis")) zeilen.push("- „Kreis: Text“ in eine Szene schreiben, um eine wichtige oder verdächtige Stelle rot einzukreisen (der Text muss genau so in der Szene stehen). Höchstens 1–2 Mal pro Skript.");
  else zeilen.push("- Keine „Kreis:“-Zeilen verwenden.");
  zeilen.push(`- Oben im Skript: TITEL (kurz, wird der Projektname), CAPTION und HASHTAGS. Die CAPTION ist der Text für TikTok: 1–3 kurze Zeilen mit passenden Emojis (z. B. ${{ masche: "🚨 ⚠️ 📲 🔒", duell: "🆚 💸 🏆 🧠" }[k.id] || "💰 💡 📉 🛒"}), macht neugierig, verrät nicht alles. Zeilen mit „ | “ trennen. Keine Hashtags in die CAPTION.`);
  zeilen.push(`- Hashtags immer mit ${k.hashtag}`);
  zeilen.push("- Jedes Skript in einen eigenen Codeblock (```), sonst nichts in die Codeblöcke.");
  if (v.erfolge) {
    const e = await erfolgeHolen();
    if (e.length) zeilen.push("", "Diese Videos liefen bisher am besten – orientiere dich an Thema, Hook und Stil, ohne sie zu kopieren:", ...e.map((x, i) => `${i + 1}. „${x.titel}“ (${x.aufrufe.toLocaleString("de-DE")} Aufrufe)`));
  }
  if (v.keineWdh) {
    const n = await bisherigeThemen();
    if (n.length) zeilen.push("", "Diese Themen gab es schon – bitte nicht wiederholen:", n.map((x) => "„" + x + "“").join(", "));
  }
  if (v.eigene.trim()) zeilen.push("", "Zusätzliche Regeln von mir (haben Vorrang):", v.eigene.trim());
  zeilen.push("", "Format-Vorlage:", vorlageHolen());
  return zeilen.join("\n");
}

// ------------------------------------------------------------------ Antwort einfügen → Projekte
export function skripteAusAntwort(text) {
  let teile = [...String(text).matchAll(/```[a-z]*\n?([\s\S]*?)```/gi)].map((m) => m[1].trim());
  if (!teile.length) teile = String(text).split(/(?=^\s*TITEL\s*:)/m).map((t) => t.trim());
  return teile.filter((t) => /\[\w+/.test(t) && /SPRICH\s*:/i.test(t));
}

let projekteGeaendert = () => {};
async function projekteAnlegen() {
  const skripte = skripteAusAntwort($("psAntwort").value);
  const out = $("psImportInfo");
  if (!skripte.length) { out.textContent = "Keine Skripte gefunden. Füge die ganze Antwort von Claude ein (mit den Codeblöcken)."; return; }
  const kanal = EINSTELLUNGEN.id, namen = [];
  for (const sk of skripte) {
    const p = {
      id: P.neueId(), kanal, name: nameAusSkript(sk) || "Neues Projekt", nameManuell: false, ordner: "",
      erstellt: Date.now(), skript: sk, musikWahl: songEmpfehlen(sk, kanal).song.id, musikManuell: false,
      einstellungen: null, stimme: null, takes: [],
    };
    await P.projektSpeichern(p);
    namen.push(p.name);
  }
  bisherCache.kanal = null;
  $("psAntwort").value = "";
  out.innerHTML = `✓ ${namen.length} Projekt${namen.length === 1 ? "" : "e"} angelegt: ${namen.map((n) => "<b>" + html(n) + "</b>").join(", ")}`;
  projekteGeaendert();
  if (S.angemeldet()) S.synchronisieren().catch(() => {});
}

// ------------------------------------------------------------------ Oberfläche
function info(t) { const e = $("psSpeicher"); if (e) { e.textContent = t; setTimeout(() => { if (e.textContent === t) e.textContent = ""; }, 3000); } }

let vorschauTimer = null;
function vorschauSpaeter() {
  clearTimeout(vorschauTimer);
  vorschauTimer = setTimeout(async () => {
    const p = await promptBauen();
    const f = $("psVorschau"); if (!f) return;
    f.value = p;
    $("psWoerter").textContent = `${p.split(/\s+/).length.toLocaleString("de-DE")} Wörter`;
  }, 200);
}

function zeichnen() {
  const box = $("psInhalt");
  if (!box || !$("promptStudio").open) return;
  const k = kanalDaten(), v = aktiv();
  box.innerHTML = `
    <div class="ps-zeile">
      <label>Variante für „${html(EINSTELLUNGEN.name)}“</label>
      <select id="psVariante">${k.varianten.map((x) => `<option value="${x.id}"${x.id === v.id ? " selected" : ""}>${html(x.name)}</option>`).join("")}</select>
      <button class="klein" data-ps="neu" title="Neue Variante (Kopie der aktuellen)">＋ Neu</button>
      <button class="klein" data-ps="umbenennen">✎</button>
      <button class="klein" data-ps="standard" title="Einstellungen dieser Variante auf Standard setzen">↺</button>
      <button class="klein" data-ps="loeschen"${k.varianten.length < 2 ? " disabled" : ""}>🗑</button>
      <span id="psSpeicher" class="ps-info"></span>
    </div>
    <div class="ps-raster">
      <div><label>Anzahl Skripte</label><input type="number" id="psAnzahl" min="1" max="10" value="${v.anzahl}"></div>
      <div><label>Länge</label><select id="psLaenge">${Object.entries(LAENGEN).map(([id, l]) => `<option value="${id}"${id === v.laenge ? " selected" : ""}>${l.name} (${l.woerter} Wörter)</option>`).join("")}</select></div>
    </div>
    <label>Themen (leer = Claude sucht selbst aus)</label>
    <textarea id="psThemen" rows="2" placeholder="z. B. Heizkosten, Paket-SMS, GTA 6">${html(v.themen)}</textarea>
    <label class="ps-check"><input type="checkbox" id="psTrends"${v.trends ? " checked" : ""}> Claude soll vorher im Web aktuelle Trends, Maschen und Preise recherchieren</label>
    <label>Bausteine, die Claude benutzen darf</label>
    <div class="ps-bausteine">${BAUSTEINE.map(([gruppe, liste]) => `<div class="ps-gruppe"><b>${gruppe}</b>${liste.map(([id, name]) => `<label class="ps-chip"><input type="checkbox" data-baustein="${id}"${v.bausteine.includes(id) ? " checked" : ""}>${name}</label>`).join("")}</div>`).join("")}</div>
    <label class="ps-check"><input type="checkbox" id="psKeineWdh"${v.keineWdh ? " checked" : ""}> Keine Wiederholungen – bisherige Projekt-Titel mitschicken</label>
    <label class="ps-check"><input type="checkbox" id="psErfolge"${v.erfolge ? " checked" : ""}> Aus Erfolgen lernen – deine 3 meistgesehenen Videos als Vorbild</label>
    <label>Eigene Regeln (freier Text)</label>
    <textarea id="psEigene" rows="3" placeholder="z. B. Immer ein konkretes Beispiel mit Namen. Kein Englisch. Hook als Frage.">${html(v.eigene)}</textarea>
    <details class="ps-vorschau"><summary>Fertiger Prompt ansehen <span id="psWoerter" class="ps-info"></span></summary><textarea id="psVorschau" rows="10" readonly></textarea></details>
    <div class="ps-zeile">
      <button id="psKopieren">📋 Prompt kopieren</button>
      <button id="psClaude" class="klein">Kopieren &amp; Claude öffnen ↗</button>
    </div>
    <label>Antwort von Claude hier einfügen</label>
    <textarea id="psAntwort" rows="4" placeholder="Die ganze Antwort einfügen – jedes Skript im Codeblock wird ein eigenes Projekt."></textarea>
    <div class="ps-zeile"><button id="psAnlegen" class="klein">➜ Skripte als Projekte anlegen</button> <span id="psImportInfo" class="ps-info"></span></div>`;
  vorschauSpaeter();
}

function aendern(fn) { fn(aktiv()); speichern(); vorschauSpaeter(); }

async function kopieren(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}

export function promptStudioStarten({ vorlage, nachImport }) {
  vorlageHolen = vorlage;
  projekteGeaendert = nachImport || (() => {});
  lokalLaden();
  const studio = $("promptStudio");
  studio.addEventListener("toggle", () => { if (studio.open) { zeichnen(); wolkeAbgleichen(); } });
  const box = $("psInhalt");
  box.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "psAnzahl") aendern((v) => (v.anzahl = Math.max(1, Math.min(10, parseInt(t.value) || 1))));
    else if (t.id === "psThemen") aendern((v) => (v.themen = t.value));
    else if (t.id === "psEigene") aendern((v) => (v.eigene = t.value));
  });
  box.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.id === "psVariante") { kanalDaten().aktiv = t.value; speichern(); zeichnen(); }
    else if (t.id === "psLaenge") aendern((v) => (v.laenge = t.value));
    else if (t.id === "psTrends") aendern((v) => (v.trends = t.checked));
    else if (t.id === "psKeineWdh") aendern((v) => (v.keineWdh = t.checked));
    else if (t.id === "psErfolge") aendern((v) => (v.erfolge = t.checked));
    else if (t.dataset.baustein) aendern((v) => {
      const s = new Set(v.bausteine); t.checked ? s.add(t.dataset.baustein) : s.delete(t.dataset.baustein); v.bausteine = [...s];
    });
  });
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const k = kanalDaten(), v = aktiv();
    if (b.dataset.ps === "neu") {
      const name = prompt("Name der neuen Variante:", "Neue Variante"); if (!name) return;
      const n = { ...structuredClone(v), id: neueVariante(EINSTELLUNGEN.id).id, name: name.trim() };
      k.varianten.push(n); k.aktiv = n.id; speichern(); zeichnen();
    } else if (b.dataset.ps === "umbenennen") {
      const name = prompt("Neuer Name:", v.name); if (!name) return;
      v.name = name.trim(); speichern(); zeichnen();
    } else if (b.dataset.ps === "standard") {
      if (!confirm(`„${v.name}“ auf die Standard-Einstellungen zurücksetzen?`)) return;
      Object.assign(v, { ...neueVariante(EINSTELLUNGEN.id), id: v.id, name: v.name }); speichern(); zeichnen();
    } else if (b.dataset.ps === "loeschen") {
      if (k.varianten.length < 2 || !confirm(`Variante „${v.name}“ löschen?`)) return;
      k.varianten = k.varianten.filter((x) => x.id !== v.id); k.aktiv = k.varianten[0].id; speichern(); zeichnen();
    } else if (b.id === "psKopieren" || b.id === "psClaude") {
      const ok = await kopieren(await promptBauen());
      if (b.id === "psClaude") window.open("https://claude.ai/new", "_blank", "noopener");
      const alt = b.textContent; b.textContent = ok ? "Kopiert ✓" : "Kopieren ging nicht"; setTimeout(() => (b.textContent = alt), 2000);
    } else if (b.id === "psAnlegen") {
      b.disabled = true; try { await projekteAnlegen(); } finally { b.disabled = false; }
    }
  });
}

// Bei Kanalwechsel neu zeichnen
export function promptStudioKanal() { bisherCache.kanal = null; zeichnen(); }
