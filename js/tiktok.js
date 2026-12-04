// TikTok-Abgleich: holt die Liste der öffentlichen Videos (über den eigenen kleinen Dienst in tiktok/worker.js)
// und ordnet sie den Projekten zu – über den Link/die Video-ID oder über Titel und Caption.
//
// Wichtig: TikTok zeigt über die Schnittstelle nur Videos, die schon ÖFFENTLICH online sind.
// Geplante Videos sieht man dort nicht – „Geplant“ kommt deshalb weiter aus dem Video-Maker selbst.

// Adresse des Dienstes. Kann auch auf der Projekte-Seite eingetragen werden (wird dann im Browser gemerkt).
export const STANDARD_DIENST = "";
const DIENST_KEY = "videomaker-tiktok-dienst";
export const KULANZ_MIN = 30;   // so lange nach der geplanten Zeit warten, bevor „nicht gefunden“ angezeigt wird

export function dienst() {
  try { return (localStorage.getItem(DIENST_KEY) || STANDARD_DIENST).replace(/\/+$/, ""); } catch (e) { return STANDARD_DIENST; }
}
export function dienstSetzen(adresse) {
  try { adresse ? localStorage.setItem(DIENST_KEY, adresse.trim()) : localStorage.removeItem(DIENST_KEY); } catch (e) { /* egal */ }
}

export async function videosHolen(frisch = false) {
  const d = dienst();
  if (!d) { const f = new Error("Kein TikTok-Dienst eingetragen"); f.code = "kein_dienst"; throw f; }
  const r = await fetch(d + "/videos" + (frisch ? "?frisch=1" : ""), { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const f = new Error(j.fehler || "TikTok-Abgleich ging nicht"); f.code = j.code || "fehler"; throw f; }
  return j;   // { abgerufen, videos: [{ id, titel, text, zeit, link, cover, aufrufe, … }] }
}

// ------------------------------------------------------------------ Zuordnen
const ohneSchmuck = (t) => String(t || "")
  .toLowerCase()
  .replace(/#[\p{L}\p{N}_]+/gu, " ")              // Hashtags
  .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();
const woerter = (t) => new Set(ohneSchmuck(t).split(" ").filter((w) => w.length >= 4));

export const videoIdAusLink = (link) => (String(link || "").match(/\/video\/(\d{8,})/) || [])[1] || null;

function aehnlichkeit(projekt, video) {
  const vText = ohneSchmuck(video.titel + " " + video.text);
  const titel = ohneSchmuck(projekt.titel);
  if (titel.length >= 12 && vText.includes(titel)) return 1;
  const a = woerter(projekt.titel + " " + projekt.caption);
  const b = woerter(video.titel + " " + video.text);
  if (a.size < 3 || !b.size) return 0;
  let gleich = 0;
  for (const w of a) if (b.has(w)) gleich++;
  return gleich / Math.min(a.size, b.size);   // Anteil der gemeinsamen Wörter
}

// eintraege: [{ id, titel, caption, link, tiktokId, nicht: [abgelehnte Video-IDs] }]  →  Map(projektId → video), Liste ohne Projekt
export function zuordnen(eintraege, videos) {
  const treffer = new Map();
  const vergeben = new Set();
  const nachId = new Map(videos.map((v) => [v.id, v]));

  // 1. Sicher: gespeicherte Video-ID oder Link
  for (const e of eintraege) {
    const id = e.tiktokId || videoIdAusLink(e.link);
    if (id && nachId.has(id) && !vergeben.has(id)) { treffer.set(e.id, nachId.get(id)); vergeben.add(id); }
  }
  // 2. Über den Text – beste Paare zuerst
  const paare = [];
  for (const e of eintraege) {
    if (treffer.has(e.id) || (!e.titel && !e.caption)) continue;
    for (const v of videos) {
      if (vergeben.has(v.id) || (e.nicht || []).includes(v.id)) continue;
      const s = aehnlichkeit(e, v);
      if (s >= 0.6) paare.push({ e, v, s });
    }
  }
  paare.sort((x, y) => y.s - x.s);
  for (const { e, v } of paare) {
    if (treffer.has(e.id) || vergeben.has(v.id)) continue;
    treffer.set(e.id, v); vergeben.add(v.id);
  }
  return { treffer, ohneProjekt: videos.filter((v) => !vergeben.has(v.id)) };
}
