// Anmeldung + Synchronisierung über ein privates GitHub-Repo.
//
// Anmeldung: Name + Passwort entschlüsseln einen GitHub-Schlüssel, der verschlüsselt
// (AES-GCM, Schlüssel aus dem Passwort per PBKDF2) unter zugang/<name>.json auf der Seite liegt.
// Ohne Passwort ist die Datei wertlos.
//
// Daten-Repo:  projekte/<id>.json   Projekt (Aufnahmen nur als Verweis)
//              videos/<id>.json     Video-Infos (Datei nur als Verweis)
//              daten/<sha>          Aufnahmen, Musik, Videos (Inhalt = Git-Blob)

import * as P from "./projekte.js?v=pstudio1";

const API = "https://api.github.com";
const SEITEN_REPO = "heinr2ch/lan-spiele";
const KONTO_KEY = "videomaker-konto";
const ITER = 310000;

// ------------------------------------------------------------------ kleine Helfer
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const b64 = (bytes) => { let s = ""; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
export const nameSlug = (n) => n.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const shaCache = new WeakMap();
async function gitSha(blob) {
  if (shaCache.has(blob)) return shaCache.get(blob);
  const daten = new Uint8Array(await blob.arrayBuffer());
  const kopf = enc.encode(`blob ${daten.length}\0`);
  const alles = new Uint8Array(kopf.length + daten.length);
  alles.set(kopf); alles.set(daten, kopf.length);
  const sha = hex(await crypto.subtle.digest("SHA-1", alles));
  shaCache.set(blob, sha);
  return sha;
}

// ------------------------------------------------------------------ Verschlüsselung
async function aesSchluessel(passwort, salz, iter) {
  const basis = await crypto.subtle.importKey("raw", enc.encode(passwort), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salz, iterations: iter, hash: "SHA-256" },
    basis, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function verschluesseln(obj, passwort) {
  const salz = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await aesSchluessel(passwort, salz, ITER);
  const daten = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(obj)));
  return { format: "videomaker-zugang-1", iter: ITER, salz: b64(salz), iv: b64(iv), daten: b64(daten) };
}
async function entschluesseln(datei, passwort) {
  const k = await aesSchluessel(passwort, unb64(datei.salz), datei.iter);
  const klar = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(datei.iv) }, k, unb64(datei.daten));
  return JSON.parse(new TextDecoder().decode(klar));
}

// ------------------------------------------------------------------ Konto
let konto = null;
try { konto = JSON.parse(localStorage.getItem(KONTO_KEY) || "null"); } catch (e) { konto = null; }
export const angemeldet = () => konto;

function kontoMerken(k) {
  konto = k;
  try { localStorage.setItem(KONTO_KEY, JSON.stringify(k)); } catch (e) { /* egal */ }
}

export function abmelden() {
  konto = null;
  try { localStorage.removeItem(KONTO_KEY); localStorage.removeItem("videomaker-sync-stand"); } catch (e) { /* egal */ }
}

async function gh(pfad, opt = {}, token = konto?.token) {
  const r = await fetch(pfad.startsWith("http") ? pfad : API + pfad, {
    cache: "no-store",   // sonst liefert der Browser bis zu 60 s alte Stände → Abgleich klemmt
    ...opt,
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(opt.headers || {}) },
  });
  if (!r.ok) {
    let text = ""; try { text = (await r.json()).message || ""; } catch (e) { /* egal */ }
    const f = new Error(`GitHub ${r.status}: ${text}`);
    f.status = r.status;
    throw f;
  }
  return r;
}
const ghJson = async (pfad, opt, token) => (await gh(pfad, opt, token)).json();

export async function anmelden(name, passwort) {
  const slug = nameSlug(name);
  if (!slug) throw new Error("Bitte einen Namen eingeben.");
  const r = await fetch(`zugang/${slug}.json?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error("Diesen Namen gibt es nicht. (Gerade erst eingerichtet? Dann 1–2 Minuten warten.)");
  let inhalt;
  try { inhalt = await entschluesseln(await r.json(), passwort); } catch (e) { throw new Error("Passwort falsch."); }
  kontoMerken({ name: name.trim(), token: inhalt.token, repo: inhalt.repo });
  return konto;
}

// Einmalig: Name + Passwort festlegen, GitHub-Schlüssel verschlüsselt ablegen
export async function einrichten(name, passwort, token, repo) {
  const slug = nameSlug(name);
  if (!slug) throw new Error("Bitte einen Namen eingeben.");
  if (passwort.length < 10) throw new Error("Passwort bitte mindestens 10 Zeichen lang.");
  repo = repo.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
  try {
    const info = await ghJson(`/repos/${repo}`, {}, token.trim());
    if (!info.private) throw new Error(`Das Repo „${repo}“ ist öffentlich – bitte auf privat stellen, sonst kann jeder deine Projekte sehen.`);
  } catch (e) {
    if (e.status) throw new Error(`Kein Zugriff auf „${repo}“. Stimmt der GitHub-Schlüssel und hat er Zugriff auf dieses Repo?`);
    throw e;
  }
  const datei = await verschluesseln({ token: token.trim(), repo }, passwort);
  const pfad = `/repos/${SEITEN_REPO}/contents/zugang/${slug}.json`;
  let sha;
  try { sha = (await ghJson(pfad, {}, token.trim())).sha; } catch (e) { /* neu */ }
  try {
    await gh(pfad, {
      method: "PUT",
      body: JSON.stringify({ message: `Zugang für ${slug}`, content: btoa(JSON.stringify(datei, null, 1)), sha }),
    }, token.trim());
  } catch (e) {
    throw new Error(`Konnte die Anmeldung nicht auf der Seite ablegen. Der GitHub-Schlüssel braucht auch Schreibzugriff (Contents) auf „${SEITEN_REPO}“.`);
  }
  kontoMerken({ name: name.trim(), token: token.trim(), repo });
  return konto;
}

// ------------------------------------------------------------------ Blobs
const blobAusCache = new Map();

async function blobHolen(sha, typ) {
  if (blobAusCache.has(sha)) return blobAusCache.get(sha);
  const r = await gh(`/repos/${konto.repo}/git/blobs/${sha}`, { headers: { Accept: "application/vnd.github.raw" } });
  const b = new Blob([await r.arrayBuffer()], { type: typ || "" });
  shaCache.set(b, sha);
  blobAusCache.set(sha, b);
  return b;
}

export async function videoDateiHolen(v) {
  if (v.blob) return v.blob;
  if (!v.wolke || !konto) throw new Error("Video nicht verfügbar.");
  const blob = await blobHolen(v.wolke, v.typ);
  blobAusCache.delete(v.wolke);
  const neu = { ...v, blob };
  await P.videoSpeichern(neu);
  return blob;
}

// Projekt → Text für die Cloud (Aufnahmen werden zu Verweisen)
async function projektZuText(p) {
  const blobs = [];
  const verweis = async (b) => { const sha = await gitSha(b); blobs.push({ sha, blob: b }); return { blobSha: sha, typ: b.type }; };
  const k = { ...p };
  if (p.stimme?.blob) k.stimme = { ...p.stimme, blob: await verweis(p.stimme.blob) };
  if (p.musikDatei?.blob) k.musikDatei = { ...p.musikDatei, blob: await verweis(p.musikDatei.blob) };
  if (p.takes) k.takes = await Promise.all(p.takes.map(async (t) => ({ ...t, blob: await verweis(t.blob) })));
  const text = JSON.stringify(k);
  const { geaendert, ...ohneZeit } = k;
  const inhalt = await gitSha(new Blob([JSON.stringify(ohneZeit)]));
  return { text, inhalt, blobs, refs: blobs.map((b) => b.sha) };
}

async function textZuProjekt(text, vorhandene) {
  const k = JSON.parse(text);
  const zurueck = async (v) => (v && v.blobSha ? vorhandene.get(v.blobSha) || (await blobHolen(v.blobSha, v.typ)) : v);
  if (k.stimme?.blob) k.stimme.blob = await zurueck(k.stimme.blob);
  if (k.musikDatei?.blob) k.musikDatei.blob = await zurueck(k.musikDatei.blob);
  if (k.takes) for (const t of k.takes) t.blob = await zurueck(t.blob);
  return k;
}

async function videoZuText(v) {
  const sha = v.blob ? await gitSha(v.blob) : v.wolke;
  const { blob, wolke, ...rest } = v;
  return { text: JSON.stringify({ ...rest, blobSha: sha }), sha, blob: v.blob, refs: [sha] };
}

// ------------------------------------------------------------------ Private Dateien (z. B. Musik)
// Liegen im privaten Daten-Repo unter musik/…, damit sie nicht öffentlich herunterladbar sind.
// Einmal geladen, bleiben sie im Browser-Speicher (Cache), damit nicht jedes Mal neu geladen wird.
const CACHE = "videomaker-privat-v1";

export async function privatHolen(pfad, typ = "") {
  const schluessel = new Request(`https://privat.videomaker/${pfad}`);
  try {
    const c = await caches.open(CACHE);
    const r = await c.match(schluessel);
    if (r) return new Blob([await r.arrayBuffer()], { type: typ });
  } catch (e) { /* kein Cache verfügbar */ }
  if (!konto) { const f = new Error("Nicht angemeldet"); f.status = 401; throw f; }
  const r = await gh(`/repos/${konto.repo}/contents/${pfad}`, { headers: { Accept: "application/vnd.github.raw" } });
  const daten = await r.arrayBuffer();
  try { const c = await caches.open(CACHE); await c.put(schluessel, new Response(daten)); } catch (e) { /* egal */ }
  return new Blob([daten], { type: typ });
}

export async function privatHochladen(pfad, blob, nachricht = "Datei hinzugefügt") {
  if (!konto) throw new Error("Nicht angemeldet");
  const api = `/repos/${konto.repo}/contents/${pfad}`;
  let sha;
  try { sha = (await ghJson(api)).sha; } catch (e) { /* neu */ }
  const inhalt = b64(await blob.arrayBuffer());
  await gh(api, { method: "PUT", body: JSON.stringify({ message: nachricht, content: inhalt, sha }) });
  return true;
}

// Kleine JSON-Einstellungen (z. B. Prompt Studio) – ohne Cache, immer frisch
export async function jsonHolen(pfad) {
  if (!konto) return null;
  try {
    const r = await gh(`/repos/${konto.repo}/contents/${pfad}`, { headers: { Accept: "application/vnd.github.raw" } });
    return JSON.parse(await r.text());
  } catch (e) { if (e.status === 404) return null; throw e; }
}
export const jsonSpeichern = (pfad, obj, nachricht = "Einstellungen gespeichert") =>
  privatHochladen(pfad, new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" }), nachricht);

// ------------------------------------------------------------------ Synchronisieren
let laeuft = null;
export const letzterSync = () => Number(localStorage.getItem("videomaker-sync-zeit") || 0);

export function synchronisieren(melden = () => {}) {
  if (!konto) return Promise.resolve(null);
  if (!laeuft) {
    laeuft = (async () => {
      try { return await syncLauf(melden); }
      catch (e) { if (e.status === 422 || e.status === 409) return await syncLauf(melden); throw e; }  // jemand war schneller → nochmal
      finally { laeuft = null; }
    })();
  }
  return laeuft;
}

async function syncLauf(melden) {
  const R = `/repos/${konto.repo}`;
  melden("Verbinde …");
  const info = await ghJson(R);
  const zweig = info.default_branch || "main";

  let refSha;
  try { refSha = (await ghJson(`${R}/git/ref/heads/${zweig}`)).object.sha; }
  catch (e) {
    if (e.status !== 409 && e.status !== 404) throw e;
    // Leeres Repo: erste Datei anlegen
    await gh(`${R}/contents/README.md`, { method: "PUT", body: JSON.stringify({ message: "Video-Maker Daten", content: btoa("# Video-Maker Daten\n\nVom Video-Maker automatisch verwaltet. Bitte nicht von Hand ändern.\n") }) });
    refSha = (await ghJson(`${R}/git/ref/heads/${zweig}`)).object.sha;
  }
  const commit = await ghJson(`${R}/git/commits/${refSha}`);
  const baum = await ghJson(`${R}/git/trees/${commit.tree.sha}?recursive=1`);
  const entfernt = new Map();   // pfad → sha
  const vorhandeneShas = new Set();
  for (const e of baum.tree) if (e.type === "blob") { entfernt.set(e.path, e.sha); vorhandeneShas.add(e.sha); }

  let stand = {};
  try { stand = JSON.parse(localStorage.getItem("videomaker-sync-stand") || "{}"); } catch (e) { stand = {}; }
  let geloescht = [];
  try { geloescht = JSON.parse(localStorage.getItem("videomaker-geloescht") || "[]"); } catch (e) { geloescht = []; }
  const geloeschtSet = new Set(geloescht.map((g) => g.art + ":" + g.id));
  const erledigt = new Set();   // Löschungen, die in diesem Lauf wirklich durchgeführt wurden

  const aenderungen = [];        // Einträge für den neuen Git-Baum
  const neuerStand = {};
  const hochladen = new Map();   // sha → blob
  const ergebnis = { hoch: 0, runter: 0, geloescht: 0, projekteGeholt: [] };
  const remoteText = async (pfad) => (await gh(`${R}/git/blobs/${entfernt.get(pfad)}`, { headers: { Accept: "application/vnd.github.raw" } })).text();

  // ---- Projekte
  melden("Projekte abgleichen …");
  const lokal = new Map((await P.alleProjekte()).map((p) => [p.id, p]));
  const ids = new Set([...lokal.keys()]);
  for (const pfad of entfernt.keys()) { const m = pfad.match(/^projekte\/([\w-]+)\.json$/); if (m) ids.add(m[1]); }

  for (const id of ids) {
    const pfad = `projekte/${id}.json`;
    const L = lokal.get(id);
    const rs = entfernt.get(pfad);
    const alt = stand[pfad];
    if (!L) {
      if (!rs) continue;
      if (geloeschtSet.has("projekt:" + id) || (alt && alt.sha === rs)) {
        aenderungen.push({ path: pfad, mode: "100644", type: "blob", sha: null }); ergebnis.geloescht++; erledigt.add("projekt:" + id); continue;
      }
      const text = await remoteText(pfad);
      const p = await textZuProjekt(text, new Map());
      await P.projektRohSpeichern(p);
      const z = await projektZuText(p);
      neuerStand[pfad] = { sha: rs, inhalt: z.inhalt, refs: z.refs };
      ergebnis.runter++; ergebnis.projekteGeholt.push(id);
      continue;
    }
    const z = await projektZuText(L);
    const lokalGeaendert = !alt || alt.inhalt !== z.inhalt;
    if (!rs) {
      if (alt && !lokalGeaendert) {   // auf anderem Gerät gelöscht
        await P.projektLoeschen(id, false); ergebnis.geloescht++; continue;
      }
    } else if (!alt || alt.sha !== rs) {   // in der Cloud geändert
      const text = await remoteText(pfad);
      const remoteZeit = JSON.parse(text).geaendert || 0;
      if (!lokalGeaendert || remoteZeit > (L.geaendert || 0)) {
        const vorhandene = new Map(z.blobs.map((b) => [b.sha, b.blob]));
        const p = await textZuProjekt(text, vorhandene);
        await P.projektRohSpeichern(p);
        const z2 = await projektZuText(p);
        neuerStand[pfad] = { sha: rs, inhalt: z2.inhalt, refs: z2.refs };
        ergebnis.runter++; ergebnis.projekteGeholt.push(id);
        continue;
      }
    } else if (!lokalGeaendert) { neuerStand[pfad] = alt; continue; }
    // hochladen
    for (const b of z.blobs) if (!vorhandeneShas.has(b.sha)) hochladen.set(b.sha, b.blob);
    aenderungen.push({ path: pfad, mode: "100644", type: "blob", content: z.text });
    neuerStand[pfad] = { sha: await gitSha(new Blob([z.text])), inhalt: z.inhalt, refs: z.refs };
    ergebnis.hoch++;
  }

  // ---- Videos (ändern sich nicht, nur neu/gelöscht; Dateien werden erst bei Bedarf geladen)
  melden("Videos abgleichen …");
  const lokaleVideos = new Map((await P.alleVideos()).map((v) => [v.id, v]));
  const vids = new Set([...lokaleVideos.keys()]);
  for (const pfad of entfernt.keys()) { const m = pfad.match(/^videos\/([\w-]+)\.json$/); if (m) vids.add(m[1]); }
  for (const id of vids) {
    const pfad = `videos/${id}.json`;
    const L = lokaleVideos.get(id);
    const rs = entfernt.get(pfad);
    const alt = stand[pfad];
    if (!L && rs) {
      if (geloeschtSet.has("video:" + id) || (alt && alt.sha === rs)) { aenderungen.push({ path: pfad, mode: "100644", type: "blob", sha: null }); ergebnis.geloescht++; erledigt.add("video:" + id); continue; }
      const j = JSON.parse(await remoteText(pfad));
      const { blobSha, ...rest } = j;
      await P.videoSpeichern({ ...rest, blob: null, wolke: blobSha });
      neuerStand[pfad] = { sha: rs, refs: [blobSha] };
      ergebnis.runter++;
      continue;
    }
    if (L && !rs) {
      if (alt) { await P.videoLoeschen(id, false); ergebnis.geloescht++; continue; }
      const z = await videoZuText(L);
      if (z.blob && !vorhandeneShas.has(z.sha)) hochladen.set(z.sha, z.blob);
      aenderungen.push({ path: pfad, mode: "100644", type: "blob", content: z.text });
      neuerStand[pfad] = { sha: await gitSha(new Blob([z.text])), refs: z.refs };
      ergebnis.hoch++;
      continue;
    }
    if (L && rs) neuerStand[pfad] = alt && alt.sha === rs ? alt : { sha: rs, refs: [L.wolke || (L.blob ? await gitSha(L.blob) : null)].filter(Boolean) };
  }

  // ---- große Dateien hochladen
  let nr = 0;
  for (const [sha, blob] of hochladen) {
    nr++;
    melden(`Lade hoch ${nr}/${hochladen.size} (${(blob.size / 1048576).toFixed(1)} MB) …`);
    const inhalt = b64(await blob.arrayBuffer());
    const r = await ghJson(`${R}/git/blobs`, { method: "POST", body: JSON.stringify({ content: inhalt, encoding: "base64" }) });
    if (r.sha !== sha) console.warn("sha weicht ab", sha, r.sha);
    vorhandeneShas.add(r.sha);
    aenderungen.push({ path: `daten/${r.sha}`, mode: "100644", type: "blob", sha: r.sha });
  }

  // ---- nicht mehr benutzte Dateien wegräumen (nur wenn wir alle Verweise kennen)
  const pfadeDanach = new Set(entfernt.keys());
  for (const a of aenderungen) { if (a.sha === null) pfadeDanach.delete(a.path); else pfadeDanach.add(a.path); }
  const jsonPfade = [...pfadeDanach].filter((p) => /^(projekte|videos)\/.+\.json$/.test(p));
  if (jsonPfade.every((p) => neuerStand[p]?.refs)) {
    const gebraucht = new Set(jsonPfade.flatMap((p) => neuerStand[p].refs));
    for (const p of pfadeDanach) {
      const m = p.match(/^daten\/(\w+)$/);
      if (m && !gebraucht.has(m[1])) aenderungen.push({ path: p, mode: "100644", type: "blob", sha: null });
    }
  }

  // ---- ein Commit für alles
  const echte = aenderungen.filter((a) => !(a.sha === null && !entfernt.has(a.path)) && !(a.sha && entfernt.get(a.path) === a.sha));
  if (echte.length) {
    melden("Speichere in der Cloud …");
    const neuerBaum = await ghJson(`${R}/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: commit.tree.sha, tree: echte }) });
    const neu = await ghJson(`${R}/git/commits`, { method: "POST", body: JSON.stringify({ message: `Sync von ${geraetName()}`, tree: neuerBaum.sha, parents: [refSha] }) });
    await gh(`${R}/git/refs/heads/${zweig}`, { method: "PATCH", body: JSON.stringify({ sha: neu.sha, force: false }) });
  }

  try {
    localStorage.setItem("videomaker-sync-stand", JSON.stringify(neuerStand));
    // Löschungen behalten, bis sie wirklich in der Cloud angekommen sind (max. 30 Tage)
    let jetzt = [];
    try { jetzt = JSON.parse(localStorage.getItem("videomaker-geloescht") || "[]"); } catch (e) { jetzt = []; }
    const rest = jetzt.filter((g) => !erledigt.has(g.art + ":" + g.id) && (Date.now() - (g.zeit || Date.now())) < 30 * 86400000);
    localStorage.setItem("videomaker-geloescht", JSON.stringify(rest));
    localStorage.setItem("videomaker-sync-zeit", String(Date.now()));
  } catch (e) { /* egal */ }
  blobAusCache.clear();
  melden("");
  return ergebnis;
}

function geraetName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows-PC";
  if (/Mac/.test(ua)) return "Mac";
  return "Browser";
}
