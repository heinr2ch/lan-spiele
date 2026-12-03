// Projekt-Übersicht: alle Projekte aller Kanäle, Status, Texte zum Hochladen, Videos.
import * as P from "./projekte.js?v=name1";
import * as S from "./sync.js?v=name1";
import { KANAELE } from "./kanaele.js?v=name1";
import { uploadTexte, STATUS, projektStatus, anzeigeName } from "./texte.js?v=name1";

const $ = (id) => document.getElementById(id);
const html = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mb = (b) => (b / 1048576).toFixed(1) + " MB";
const datum = (t, mitZeit = true) => t ? new Date(t).toLocaleString("de-DE", mitZeit ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }) : "–";
const zuLokal = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

let daten = [];          // [{ p, videos, status, texte }]
let statusFilter = "";
const offen = new Set(); // aufgeklappte Projekte

// ------------------------------------------------------------------ Laden
async function laden() {
  const projekte = await P.alleProjekte();
  const videos = await P.alleVideos();
  daten = projekte.map((p) => {
    const vs = videos.filter((v) => v.projektId === p.id).sort((a, b) => b.erstellt - a.erstellt);
    return { p, name: anzeigeName(p), videos: vs, status: projektStatus(p, vs.length), texte: uploadTexte(p.skript, p.kanal) };
  });
  zeichnen();
}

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
  const statusZeile = status === "geplant" ? `geplant für ${datum(v.zeit)}`
    : status === "hochgeladen" ? (v.zeit ? `am ${datum(v.zeit)}` : "") : "";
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
      </div>` : `<p class="klein-text">Automatisch: Entwurf → Eingesprochen → Video fertig. „Geplant“ oder „Hochgeladen“ setzt du hier selbst.</p>`}
    </section>

    <section class="pteil">
      <h3>Texte zum Hochladen</h3>
      ${kopierFeld("Titel", texte.titel)}
      ${kopierFeld("Beschreibung + Hashtags", texte.text, 4)}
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
          </div>
        </div>`).join("") : `<p class="klein-text">Noch kein Video erstellt.</p>`}
    </section>

    <div class="knoepfe">
      <a class="knopf-link klein haupt" href="index.html?kanal=${encodeURIComponent(p.kanal)}&projekt=${encodeURIComponent(p.id)}">✎ Im Video-Maker öffnen</a>
      <button class="klein" data-a="loeschen">🗑 Löschen</button>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ Aktionen
async function speichern(p) {
  await P.projektSpeichern(p);
  await laden();
  syncPlanen();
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
  if (a === "loeschen" && confirm(`Projekt „${d.name}“ mit allen Videos löschen? Das geht nicht rückgängig.`)) {
    await P.projektLoeschen(id);
    offen.delete(id);
    await laden(); syncPlanen();
  }
  const vid = el.closest("[data-vid]")?.dataset.vid;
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
    if (r && (r.runter || r.geloescht)) await laden();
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
