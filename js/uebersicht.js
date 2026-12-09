// Projekt-Übersicht: alle Projekte aller Kanäle, Status, Texte zum Hochladen, Videos.
import * as P from "./projekte.js?v=bausteine3";
import * as S from "./sync.js?v=bausteine3";
import { KANAELE } from "./kanaele.js?v=bausteine3";
import { uploadTexte, STATUS, projektStatus, anzeigeName } from "./texte.js?v=bausteine3";
import * as T from "./tiktok.js?v=bausteine3";

const $ = (id) => document.getElementById(id);
const html = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mb = (b) => (b / 1048576).toFixed(1) + " MB";
const datum = (t, mitZeit = true) => t ? new Date(t).toLocaleString("de-DE", mitZeit ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }) : "–";
const zuLokal = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

let daten = [];          // [{ p, videos, status, texte }]
let statusFilter = "";
const offen = new Set(); // aufgeklappte Projekte
// TikTok-Abgleich: zustand = aus | laedt | ok | kein_dienst | nicht_verbunden | fehler
let tt = { zustand: "aus", videos: [], treffer: new Map(), ohneProjekt: [] };
const zahlFmt = (n) => n == null ? "–" : n.toLocaleString("de-DE");

// ------------------------------------------------------------------ Laden
async function laden() {
  const projekte = await P.alleProjekte();
  const videos = await P.alleVideos();
  daten = projekte.map((p) => {
    const vs = videos.filter((v) => v.projektId === p.id).sort((a, b) => b.erstellt - a.erstellt);
    return { p, name: anzeigeName(p), videos: vs, status: projektStatus(p, vs.length, tt.zustand === "ok", T.KULANZ_MIN), texte: uploadTexte(p.skript, p.kanal) };
  });
  zeichnen();
  leisteZeichnen();
}

// ------------------------------------------------------------------ TikTok-Abgleich
async function tiktokAbgleichen(frisch = false) {
  if (!T.dienst()) { tt = { ...tt, zustand: "kein_dienst" }; leisteZeichnen(); return; }
  tt = { ...tt, zustand: "laedt" };
  leisteZeichnen();
  try {
    const r = await T.videosHolen(frisch);
    tt = { ...tt, zustand: "ok", videos: r.videos || [], zeit: r.abgerufen || Date.now(), fehler: "" };
    await tiktokZuordnen();
  } catch (e) {
    tt = { ...tt, zustand: ["kein_dienst", "nicht_verbunden"].includes(e.code) ? e.code : "fehler", fehler: e.message, treffer: new Map(), ohneProjekt: [] };
  }
  await laden();
  planMelden();
}

// Geplante (noch nicht gefundene) Videos an den Dienst melden → Handy-Hinweis, falls eins nicht online geht
let planStand = "";
function planMelden() {
  const liste = daten.filter((d) => d.p.veroeffentlichung?.stufe === "geplant" && !d.p.veroeffentlichung.tiktokId && d.p.veroeffentlichung.zeit)
    .map((d) => ({ id: d.p.id, name: d.name, zeit: d.p.veroeffentlichung.zeit }));
  const stand = JSON.stringify(liste);
  if (stand === planStand) return;
  planStand = stand;
  T.planMelden(liste);
}

// Videos den Projekten zuordnen und Treffer im Projekt speichern (wird mit den anderen Geräten abgeglichen)
async function tiktokZuordnen() {
  const projekte = await P.alleProjekte();
  const eintraege = projekte.map((p) => {
    const t = uploadTexte(p.skript, p.kanal);
    const v = p.veroeffentlichung || {};
    return { id: p.id, titel: t.titel, caption: t.caption, link: v.link, tiktokId: v.tiktokId, nicht: v.tiktokNicht || [], plan: v.stufe === "geplant" ? v.zeit : null };
  });
  const { treffer, ohneProjekt } = T.zuordnen(eintraege, tt.videos);
  tt.treffer = treffer;
  tt.ohneProjekt = ohneProjekt;
  let geaendert = 0;
  for (const p of projekte) {
    const vid = treffer.get(p.id);
    if (!vid) continue;
    const v = p.veroeffentlichung || {};
    if (v.tiktokId === vid.id && v.link === vid.link && v.zeit === vid.zeit) continue;
    p.veroeffentlichung = { ...v, stufe: "hochgeladen", zeit: vid.zeit, link: vid.link, tiktokId: vid.id };
    await P.projektSpeichern(p);
    geaendert++;
  }
  if (geaendert) syncPlanen();
}

function leisteZeichnen() {
  const el = $("tiktokLeiste");
  const z = tt.zustand;
  if (z === "aus") { el.innerHTML = ""; return; }
  if (z === "laedt") { el.innerHTML = `<span>🎵 TikTok wird abgeglichen …</span>`; return; }
  if (z === "kein_dienst") {
    el.innerHTML = `<span>🎵 Der TikTok-Abgleich ist noch nicht eingerichtet.</span><button class="klein" data-t="einrichten">Einrichten</button>`;
    return;
  }
  if (z === "nicht_verbunden") {
    el.innerHTML = `<span>🎵 Dein TikTok-Konto ist noch nicht verbunden.</span>
      <a class="knopf-link klein haupt" href="${html(T.dienst())}/login" target="_blank" rel="noopener">Mit TikTok verbinden</a>
      <button class="klein" data-t="neu">Danach hier tippen ↻</button>`;
    return;
  }
  if (z === "fehler") {
    el.innerHTML = `<span>⚠ TikTok-Abgleich ging nicht: ${html(tt.fehler)}</span><button class="klein" data-t="neu">Nochmal</button><button class="klein" data-t="einrichten">Adresse ändern</button>`;
    return;
  }
  const fehlt = daten.filter((d) => d.status === "fehlt").length;
  el.innerHTML = `<span>🎵 TikTok: <b>${tt.videos.length}</b> Video${tt.videos.length === 1 ? "" : "s"} online · <b>${tt.treffer.size}</b> zugeordnet`
    + (fehlt ? ` · <b class="rot">${fehlt} nicht gefunden</b>` : "")
    + ` · abgeglichen ${new Date(tt.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}</span>
    <button class="klein" data-t="neu" title="Jetzt neu abgleichen">↻</button>`;
  ohneZeichnen();
  auswertungZeichnen();
}

// ------------------------------------------------------------------ Auswertung: was läuft gut?
function auswertungZeichnen() {
  const el = $("auswertung");
  const paare = daten.map((d) => ({ d, v: tt.treffer.get(d.p.id) })).filter((x) => x.v && x.v.aufrufe != null);
  const handy = `
  <details class="tiktok-ohne">
    <summary>📱 Handy-Hinweise</summary>
    <p class="klein-text">Du bekommst Nachrichten aufs Handy, wenn …<br>
      ✅ ein geplantes Video online ist · ⚠ es 30 Minuten nach der Zeit noch fehlt<br>
      🎉 ein Video 500, 1.000, 2.500, 5.000 … Aufrufe knackt · 🚀 ein Video gerade viral geht (1.000+ Aufrufe pro Stunde)<br>
      👥 du 100, 500, 1.000 … Follower erreichst · 📊 um 22 Uhr: dein Tagesrückblick</p>
    <ol class="klein-text">
      <li>App <b>ntfy</b> installieren (kostenlos, App Store / Play Store).</li>
      <li>In der App auf <b>+</b> tippen und als Thema eintragen: <code>${html(T.NTFY_THEMA)}</code></li>
      <li>Hier testen: <button class="klein" data-t="test">Test-Nachricht schicken</button> <span id="testInfo"></span></li>
      <li>Für Follower-Meilensteine: TikTok-Dienst einmal neu verbinden (<a href="${html(T.dienst())}/login" target="_blank">hier</a>) – dabei die Follower-Zahl freigeben.</li>
    </ol>
  </details>`;
  if (paare.length < 2) { el.innerHTML = handy; return; }

  const schnitt = (l, f) => l.length ? Math.round(l.reduce((a, x) => a + (f(x) || 0), 0) / l.length) : 0;
  const zeile = (name, l) => {
    const auf = schnitt(l, (x) => x.v.aufrufe);
    const inter = l.length ? (l.reduce((a, x) => a + (x.v.likes || 0) + (x.v.kommentare || 0) + (x.v.geteilt || 0), 0) / Math.max(1, l.reduce((a, x) => a + (x.v.aufrufe || 0), 0)) * 100) : 0;
    return { name, n: l.length, auf, inter };
  };
  const gruppen = (schluessel) => {
    const m = new Map();
    for (const x of paare) { const k = schluessel(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
    return [...m].map(([k, l]) => zeile(k, l)).sort((a, b) => b.auf - a.auf);
  };
  const tageszeit = (x) => { const h = new Date(x.v.zeit).getHours(); return h < 11 ? "Morgens (bis 11 Uhr)" : h < 17 ? "Mittags (11–17 Uhr)" : "Abends (ab 17 Uhr)"; };
  const tabelle = (titel, l) => {
    const max = Math.max(1, ...l.map((z) => z.auf));
    return `<h4>${titel}</h4><div class="aw-tabelle">${l.map((z) => `
      <div class="aw-zeile"><span class="aw-name">${html(z.name)} <small>(${z.n})</small></span>
        <span class="aw-balken"><i style="width:${Math.round(z.auf / max * 100)}%"></i></span>
        <span class="aw-zahl">👁 ${zahlFmt(z.auf)}</span><span class="aw-zahl klein-text">${z.inter.toFixed(1)} % Reaktionen</span></div>`).join("")}</div>`;
  };
  const top = [...paare].sort((a, b) => b.v.aufrufe - a.v.aufrufe).slice(0, 5);
  el.innerHTML = `
  <details class="tiktok-ohne" open>
    <summary>📊 Auswertung (${paare.length} Videos)</summary>
    <p class="klein-text">Durchschnittliche Aufrufe pro Video. „Reaktionen“ = Likes, Kommentare und Teilen im Verhältnis zu den Aufrufen.</p>
    ${tabelle("Nach Rubrik", gruppen((x) => KANAELE[x.d.p.kanal]?.name || x.d.p.kanal))}
    ${tabelle("Nach Uhrzeit", gruppen(tageszeit))}
    ${tabelle("Nach Länge", gruppen((x) => (x.v.dauer || 0) <= 30 ? "bis 30 Sekunden" : (x.v.dauer || 0) <= 60 ? "31–60 Sekunden" : "über 60 Sekunden"))}
    <h4>Top 5</h4>
    ${top.map((x, i) => `<div class="aw-top">${i + 1}. <a href="${html(x.v.link)}" target="_blank" rel="noopener">${html(x.d.name)}</a> · 👁 ${zahlFmt(x.v.aufrufe)} · ❤ ${zahlFmt(x.v.likes)}</div>`).join("")}
  </details>${handy}`;
}

$("auswertung").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-t=test]");
  if (!b) return;
  b.disabled = true;
  try { await T.testHinweis(); $("testInfo").textContent = "✓ verschickt – kommt sie an?"; }
  catch (err) { $("testInfo").textContent = "⚠ " + err.message; }
  b.disabled = false;
});

// Videos, die auf TikTok sind, aber zu keinem Projekt passen – hier von Hand zuordnen
function ohneZeichnen() {
  const el = $("tiktokOhne");
  // alte Videos von vor dem ersten Projekt (z. B. frühere Gaming-Videos) nicht anzeigen
  const start = Math.min(...daten.map((d) => d.p.erstellt || Infinity)) - 7 * 86400000;
  const liste = tt.ohneProjekt.filter((v) => v.zeit >= start);
  if (tt.zustand !== "ok" || !liste.length) { el.innerHTML = ""; return; }
  const frei = daten.filter((d) => !tt.treffer.has(d.p.id)).sort((a, b) => (b.p.geaendert || 0) - (a.p.geaendert || 0));
  const auswahl = `<option value="">Projekt zuordnen …</option>` + frei.map((d) => `<option value="${d.p.id}">${html(d.name)} (${STATUS[d.status].name})</option>`).join("");
  el.innerHTML = `
  <details class="tiktok-ohne">
    <summary>🎵 ${liste.length} Video${liste.length === 1 ? "" : "s"} auf TikTok ohne Projekt</summary>
    ${liste.map((v) => `
      <div class="tt-video" data-ttid="${html(v.id)}">
        ${v.cover ? `<img src="${html(v.cover)}" alt="" loading="lazy">` : ""}
        <div class="infos">
          <div class="name">${html(v.titel || v.text.split("\n")[0] || "Ohne Titel")}</div>
          <div class="meta">${datum(v.zeit)} · 👁 ${zahlFmt(v.aufrufe)} · <a href="${html(v.link)}" target="_blank" rel="noopener">ansehen ↗</a></div>
        </div>
        <select class="klein" data-t="zuordnen">${auswahl}</select>
      </div>`).join("")}
  </details>`;
}

$("tiktokLeiste").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-t]");
  if (!b) return;
  if (b.dataset.t === "einrichten") {
    const a = prompt("Adresse deines TikTok-Dienstes (steht in Cloudflare, z. B. https://videomaker-tiktok.deinname.workers.dev):", T.dienst());
    if (a === null) return;
    T.dienstSetzen(a);
  }
  await tiktokAbgleichen(true);
});

$("tiktokOhne").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-t=zuordnen]");
  if (!sel || !sel.value) return;
  const vid = tt.videos.find((v) => v.id === sel.closest("[data-ttid]").dataset.ttid);
  const d = daten.find((x) => x.p.id === sel.value);
  if (!vid || !d) return;
  const v = d.p.veroeffentlichung || {};
  d.p.veroeffentlichung = { ...v, link: vid.link, tiktokNicht: (v.tiktokNicht || []).filter((x) => x !== vid.id) };
  await P.projektSpeichern(d.p);
  await tiktokZuordnen();
  await laden();
  syncPlanen();
});

// ------------------------------------------------------------------ Anzeigen
function gefiltert() {
  const k = $("filterKanal").value;
  const q = $("suche").value.trim().toLowerCase();
  let l = daten.filter((d) => (!k || d.p.kanal === k));
  if (q) l = l.filter((d) => [d.name, d.p.ordner, d.texte.titel, d.p.skript].join(" ").toLowerCase().includes(q));
  return l;
}

function zeichnen() {
  const basis = gefiltert();
  // Status-Knöpfe mit Anzahl
  const zahl = (s) => basis.filter((d) => d.status === s).length;
  $("statusFilter").innerHTML = [`<button class="chip ${statusFilter ? "" : "aktiv"}" data-s="">Alle <b>${basis.length}</b></button>`,
    ...Object.entries(STATUS).map(([k, s]) => `<button class="chip ${statusFilter === k ? "aktiv" : ""}" data-s="${k}" style="--f:${s.farbe}"><i></i>${s.name} <b>${zahl(k)}</b></button>`)].join("");

  let l = statusFilter ? basis.filter((d) => d.status === statusFilter) : basis;
  const sort = $("sortierung").value;
  l = [...l].sort((a, b) =>
    sort === "name" ? a.name.localeCompare(b.name, "de")
    : sort === "erstellt" ? (b.p.erstellt || 0) - (a.p.erstellt || 0)
    : sort === "status" ? STATUS[a.status].nr - STATUS[b.status].nr || (b.p.geaendert || 0) - (a.p.geaendert || 0)
    : (b.p.geaendert || 0) - (a.p.geaendert || 0));

  $("liste").innerHTML = l.length ? l.map(karte).join("") : `<div class="leer">Keine Projekte gefunden.</div>`;
}

function karte({ p, name, videos, status, texte }) {
  const s = STATUS[status];
  const k = KANAELE[p.kanal];
  const v = p.veroeffentlichung || {};
  const tv = tt.treffer.get(p.id);
  const statusZeile = status === "geplant" ? `geplant für ${datum(v.zeit)}`
    : status === "fehlt" ? `geplant war ${datum(v.zeit)} – auf TikTok nicht gefunden`
    : tv ? `online seit ${datum(tv.zeit)} · 👁 ${zahlFmt(tv.aufrufe)}`
    : status === "hochgeladen" ? (v.zeit ? `am ${datum(v.zeit)}` : "") + (tt.zustand === "ok" && !v.tiktokId ? " · ⚠ auf TikTok nicht gefunden" : "") : "";
  const auf = offen.has(p.id);
  return `
  <article class="pkarte ${auf ? "auf" : ""}" data-id="${p.id}" style="--f:${s.farbe}">
    <div class="pkopf" data-a="umschalten">
      <div class="pinfo">
        <div class="pzeile1">
          <span class="badge" style="background:${s.farbe}">${s.name}</span>
          <span class="kanal-tag">${html(k?.name || p.kanal)}</span>
          ${p.ordner ? `<span class="ordner-tag">📁 ${html(p.ordner)}</span>` : ""}
        </div>
        <div class="pname">${html(name)}</div>
        ${texte.titel && texte.titel.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, "").trim() !== name ? `<div class="ptitel">${html(texte.titel)}</div>` : texte.titel ? "" : `<div class="ptitel">Noch kein Skript</div>`}
        <div class="pmeta">${statusZeile ? `<b>${statusZeile}</b> · ` : ""}geändert ${datum(p.geaendert || p.erstellt)} · ${videos.length} Video${videos.length === 1 ? "" : "s"} · ${texte.woerter} Wörter</div>
      </div>
      <span class="pfeil">${auf ? "▲" : "▼"}</span>
    </div>
    ${auf ? details(p, videos, status, texte) : ""}
  </article>`;
}

function kopierFeld(name, wert, zeilen = 2) {
  return `<label>${name}</label>
    <div class="kopierfeld"><textarea rows="${zeilen}" readonly>${html(wert)}</textarea><button class="klein" data-a="kopieren">Kopieren</button></div>`;
}

function details(p, videos, status, texte) {
  const v = p.veroeffentlichung || {};
  return `
  <div class="pdetails">
    <section class="pteil">
      <h3>Status</h3>
      ${v.tiktokId ? tiktokBox(p, v) : `
      <div class="status-wahl">
        <button class="klein ${!v.stufe ? "aktiv" : ""}" data-a="status" data-wert="">Automatisch</button>
        <button class="klein ${v.stufe === "geplant" ? "aktiv" : ""}" data-a="status" data-wert="geplant">📅 Geplant</button>
        <button class="klein ${v.stufe === "hochgeladen" ? "aktiv" : ""}" data-a="status" data-wert="hochgeladen">✅ Hochgeladen</button>
      </div>
      ${v.stufe ? `<div class="status-zeit">
        <label>${v.stufe === "geplant" ? "Geplant für" : "Hochgeladen am"}
          <input type="datetime-local" data-a="zeit" value="${v.zeit ? zuLokal(v.zeit) : ""}"></label>
        <label>Link (optional) <input type="url" data-a="link" placeholder="https://www.tiktok.com/…" value="${html(v.link || "")}"></label>
        ${v.link ? `<a href="${html(v.link)}" target="_blank" rel="noopener">Video öffnen ↗</a>` : ""}
      </div>` : `<p class="klein-text">Automatisch: Entwurf → Eingesprochen → Video fertig. „Geplant“ setzt du hier selbst – sobald das Video auf TikTok online ist, erkennt der TikTok-Abgleich das von allein.</p>`}`}
    </section>

    <section class="pteil">
      <h3>Texte zum Hochladen</h3>
      ${kopierFeld("Caption für TikTok", texte.caption, 7)}
      <details><summary>Sprechtext (${texte.woerter} Wörter)</summary>${kopierFeld("Sprechtext", texte.sprechtext, 8)}</details>
      <details><summary>Ganzes Skript</summary>${kopierFeld("Skript", p.skript || "", 12)}</details>
    </section>

    <section class="pteil">
      <h3>Videos</h3>
      ${videos.length ? videos.map((x) => `
        <div class="video-zeile" data-vid="${x.id}">
          <div class="infos">
            <div class="name">${html(x.titel || x.name)}</div>
            <div class="meta">${datum(x.erstellt)} · ${Math.round(x.dauer || 0)} s · ${mb(x.groesse || 0)}${x.blob ? "" : " · ☁ in der Cloud"}</div>
          </div>
          <div class="zeile-knoepfe">
            <button data-a="ansehen" title="Ansehen">▶</button>
            <button data-a="laden" title="Herunterladen">⬇</button>
            ${navigator.canShare ? `<button data-a="teilen" title="Teilen (z. B. an TikTok)">↗</button>` : ""}
            <button data-a="tiktok" title="Als Entwurf in die TikTok-App schicken">🎵</button>
          </div>
        </div>`).join("") : `<p class="klein-text">Noch kein Video erstellt.</p>`}
    </section>

    <div class="knoepfe">
      <a class="knopf-link klein haupt" href="index.html?kanal=${encodeURIComponent(p.kanal)}&projekt=${encodeURIComponent(p.id)}">✎ Im Video-Maker öffnen</a>
      <button class="klein" data-a="loeschen">🗑 Löschen</button>
    </div>
  </div>`;
}

function tiktokBox(p, v) {
  const tv = tt.treffer.get(p.id);
  return `<div class="tt-box">
    ${tv?.cover ? `<img src="${html(tv.cover)}" alt="" loading="lazy">` : ""}
    <div>
      <div><b>✅ Auf TikTok online</b> seit ${datum(v.zeit)}</div>
      ${tv ? `<div class="klein-text">👁 ${zahlFmt(tv.aufrufe)} Aufrufe · ❤ ${zahlFmt(tv.likes)} · 💬 ${zahlFmt(tv.kommentare)} · ↗ ${zahlFmt(tv.geteilt)}</div>` : ""}
      <div class="tt-knoepfe">
        ${v.link ? `<a href="${html(v.link)}" target="_blank" rel="noopener">Video öffnen ↗</a>` : ""}
        <button class="klein" data-a="tiktokLoesen">✕ Falsch zugeordnet</button>
      </div>
    </div>
  </div>`;
}

// Video als Entwurf in die TikTok-App schicken (Caption kommt in die Zwischenablage)
async function anTikTok(knopf, vid, caption) {
  try { await navigator.clipboard.writeText(caption); } catch (e) { /* egal */ }
  const alt = knopf.textContent;
  knopf.disabled = true; knopf.textContent = "…";
  try {
    const v = await videoDatei(vid);
    const erg = await T.entwurfSenden(v.blob, (t) => (knopf.title = t));
    alert((erg === "fertig" ? "✅ Das Video ist in deiner TikTok-App angekommen" : "📤 Das Video ist unterwegs zu deiner TikTok-App")
      + " – in TikTok unter Posteingang → Systembenachrichtigungen antippen, kurz warten.\n\nDie Caption ist kopiert – in TikTok einfügen, ein passendes Cover wählen und planen.");
  } catch (e) { alert("TikTok: " + e.message); }
  knopf.disabled = false; knopf.textContent = alt; knopf.title = "Als Entwurf in die TikTok-App schicken";
}

// ------------------------------------------------------------------ Aktionen
async function speichern(p) {
  await P.projektSpeichern(p);
  await laden();
  syncPlanen();
  planMelden();
}

async function videoDatei(id) {
  const v = await P.videoLaden(id);
  if (!v) return null;
  if (!v.blob) v.blob = await S.videoDateiHolen(v);
  return v;
}

$("liste").addEventListener("click", async (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const a = el.dataset.a;
  const id = el.closest("[data-id]")?.dataset.id;
  const d = daten.find((x) => x.p.id === id);
  if (a === "umschalten") { offen.has(id) ? offen.delete(id) : offen.add(id); zeichnen(); return; }
  if (a === "kopieren") {
    const feld = el.parentElement.querySelector("textarea");
    try { await navigator.clipboard.writeText(feld.value); } catch (err) { feld.select(); document.execCommand("copy"); }
    el.textContent = "✓"; setTimeout(() => (el.textContent = "Kopieren"), 1500);
    return;
  }
  if (!d) return;
  if (a === "status") {
    const wert = el.dataset.wert;
    const alt = d.p.veroeffentlichung || {};
    d.p.veroeffentlichung = wert ? { ...alt, stufe: wert, zeit: wert === "hochgeladen" ? (alt.zeit && alt.zeit <= Date.now() ? alt.zeit : Date.now()) : (alt.zeit && alt.zeit > Date.now() ? alt.zeit : null) } : null;
    await speichern(d.p);
  }
  if (a === "tiktokLoesen") {
    const v = d.p.veroeffentlichung || {};
    d.p.veroeffentlichung = { tiktokNicht: [...(v.tiktokNicht || []), v.tiktokId].filter(Boolean) };
    await P.projektSpeichern(d.p);
    if (tt.zustand === "ok") await tiktokZuordnen();
    await laden(); syncPlanen();
    return;
  }
  if (a === "loeschen" && confirm(`Projekt „${d.name}“ mit allen Videos löschen? Das geht nicht rückgängig.`)) {
    await P.projektLoeschen(id);
    offen.delete(id);
    await laden(); syncPlanen();
  }
  const vid = el.closest("[data-vid]")?.dataset.vid;
  if (vid && a === "tiktok") {
    await anTikTok(el, vid, d.texte.caption);
    return;
  }
  if (vid && ["ansehen", "laden", "teilen"].includes(a)) {
    const alt = el.textContent; el.textContent = "…";
    let v;
    try { v = await videoDatei(vid); } catch (err) { alert("Video konnte nicht geladen werden. Bist du online?"); }
    el.textContent = alt;
    if (!v) return;
    if (a === "ansehen") {
      $("videoTitel").textContent = v.titel || v.name;
      $("videoPlayer").src = URL.createObjectURL(v.blob);
      $("videoDialog").showModal();
      $("videoPlayer").play().catch(() => {});
    }
    if (a === "laden") {
      const l = document.createElement("a");
      l.href = URL.createObjectURL(v.blob); l.download = v.name;
      document.body.appendChild(l); l.click(); l.remove();
    }
    if (a === "teilen") {
      try { await navigator.share({ files: [new File([v.blob], v.name, { type: v.typ })], title: v.titel || v.name }); }
      catch (err) { if (err.name !== "AbortError") alert("Teilen ging nicht – dieses Video ist evtl. erst jetzt geladen worden. Bitte nochmal tippen."); }
    }
    laden();
  }
});

$("liste").addEventListener("change", async (e) => {
  const el = e.target;
  const id = el.closest("[data-id]")?.dataset.id;
  const d = daten.find((x) => x.p.id === id);
  if (!d) return;
  const v = { ...(d.p.veroeffentlichung || {}) };
  if (el.dataset.a === "zeit") v.zeit = el.value ? new Date(el.value).getTime() : null;
  else if (el.dataset.a === "link") v.link = el.value.trim();
  else return;
  d.p.veroeffentlichung = v;
  if (el.dataset.a === "link" && tt.zustand === "ok") {
    await P.projektSpeichern(d.p);
    await tiktokZuordnen();
    await laden(); syncPlanen();
    return;
  }
  await speichern(d.p);
});

$("statusFilter").addEventListener("click", (e) => {
  const b = e.target.closest("[data-s]");
  if (!b) return;
  statusFilter = b.dataset.s;
  zeichnen();
});
for (const id of ["filterKanal", "sortierung"]) $(id).addEventListener("change", zeichnen);
$("suche").addEventListener("input", zeichnen);
$("videoZu").addEventListener("click", () => { $("videoPlayer").pause(); $("videoDialog").close(); });

// ------------------------------------------------------------------ Sync
let syncTimer = null;
function syncPlanen(ms = 3000) {
  if (!S.angemeldet()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncJetzt, ms);
}
async function syncJetzt() {
  const k = S.angemeldet();
  if (!k) { $("syncZeile").textContent = "Nur auf diesem Gerät · im Video-Maker anmelden, um alle Geräte abzugleichen"; return; }
  $("btnSync").hidden = false;
  $("btnSync").disabled = true;
  try {
    const r = await S.synchronisieren((t) => t && ($("syncZeile").textContent = "☁ " + t));
    if (r && (r.runter || r.geloescht)) { if (tt.zustand === "ok") await tiktokZuordnen(); await laden(); }
    $("syncZeile").textContent = `☁ ${k.name} · abgeglichen ${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (e) {
    $("syncZeile").textContent = "⚠ Abgleich ging nicht – später nochmal";
  }
  $("btnSync").disabled = false;
}
$("btnSync").addEventListener("click", syncJetzt);

// ------------------------------------------------------------------ Start
for (const [id, k] of Object.entries(KANAELE)) $("filterKanal").add(new Option(k.name, id));
await laden();
syncJetzt();
tiktokAbgleichen();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && tt.zustand === "ok" && Date.now() - tt.zeit > 5 * 60000) tiktokAbgleichen();
});
