// Projekte – werden im Browser gespeichert (IndexedDB). Kein Server, nichts wird hochgeladen.
// Aufbau:  Kanal  →  (optional) Ordner  →  Projekt  →  Skript, Stimme, Einstellungen, fertige Videos

const DB_NAME = "videomaker";
const DB_VERSION = 1;
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((ok, fehler) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("projekte")) {
          const p = d.createObjectStore("projekte", { keyPath: "id" });
          p.createIndex("kanal", "kanal");
        }
        if (!d.objectStoreNames.contains("videos")) {
          const v = d.createObjectStore("videos", { keyPath: "id" });
          v.createIndex("projektId", "projektId");
        }
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fehler(req.error);
    });
  }
  return dbPromise;
}

function anfrage(store, modus, aktion) {
  return db().then((d) => new Promise((ok, fehler) => {
    const tx = d.transaction(store, modus);
    const r = aktion(tx.objectStore(store));
    tx.oncomplete = () => ok(r && "result" in r ? r.result : undefined);
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error || new Error("Speichern abgebrochen (Speicher voll?)"));
  }));
}

export const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Speicher möglichst dauerhaft machen (Browser löscht dann nicht so schnell)
export async function dauerhaftAnfragen() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch (e) { return false; }
}

export async function speicherBelegt() {
  try {
    const e = await navigator.storage.estimate();
    return { belegt: e.usage || 0, frei: e.quota || 0 };
  } catch (e) { return null; }
}

// ------------------------------------------------------------------ Projekte
export const projektSpeichern = (p) => anfrage("projekte", "readwrite", (s) => s.put({ ...p, geaendert: Date.now() }));
export const projektLaden = (id) => anfrage("projekte", "readonly", (s) => s.get(id));
export const projekteVonKanal = (kanal) => anfrage("projekte", "readonly", (s) => s.index("kanal").getAll(kanal));

export async function projektLoeschen(id) {
  const videos = await videosVonProjekt(id);
  for (const v of videos) await videoLoeschen(v.id);
  await anfrage("projekte", "readwrite", (s) => s.delete(id));
}

// ------------------------------------------------------------------ Videos
export const videoSpeichern = (v) => anfrage("videos", "readwrite", (s) => s.put(v));
export const videoLoeschen = (id) => anfrage("videos", "readwrite", (s) => s.delete(id));
export const videoLaden = (id) => anfrage("videos", "readonly", (s) => s.get(id));
export async function videosVonProjekt(projektId) {
  const liste = await anfrage("videos", "readonly", (s) => s.index("projektId").getAll(projektId));
  return liste.sort((a, b) => b.erstellt - a.erstellt);
}

// ------------------------------------------------------------------ Export / Import (Sicherung als Datei)
function blobZuText(blob) {
  return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
}
async function textZuBlob(dataUrl) { return (await fetch(dataUrl)).blob(); }

export async function projektExportieren(p) {
  const kopie = { ...p, format: "videomaker-projekt-1" };
  if (p.stimme?.blob) kopie.stimme = { ...p.stimme, blob: await blobZuText(p.stimme.blob) };
  if (p.musikDatei) kopie.musikDatei = { ...p.musikDatei, blob: await blobZuText(p.musikDatei.blob) };
  if (p.takes) kopie.takes = await Promise.all(p.takes.map(async (t) => ({ text: t.text, blob: await blobZuText(t.blob) })));
  return new Blob([JSON.stringify(kopie)], { type: "application/json" });
}

export async function projektImportieren(datei) {
  const p = JSON.parse(await datei.text());
  if (p.format !== "videomaker-projekt-1") throw new Error("Das ist keine Projekt-Datei vom Video-Maker.");
  if (p.stimme?.blob) p.stimme.blob = await textZuBlob(p.stimme.blob);
  if (p.musikDatei?.blob) p.musikDatei.blob = await textZuBlob(p.musikDatei.blob);
  if (p.takes) p.takes = await Promise.all(p.takes.map(async (t) => ({ text: t.text, blob: await textZuBlob(t.blob) })));
  delete p.format;
  p.id = neueId();
  p.erstellt = Date.now();
  return p;
}
