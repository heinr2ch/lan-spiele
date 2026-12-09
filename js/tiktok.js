// TikTok-Abgleich: holt die Liste der öffentlichen Videos (über den eigenen kleinen Dienst in tiktok/worker.js)
// und ordnet sie den Projekten zu – über den Link/die Video-ID oder über Titel und Caption.
//
// Wichtig: TikTok zeigt über die Schnittstelle nur Videos, die schon ÖFFENTLICH online sind.
// Geplante Videos sieht man dort nicht – „Geplant“ kommt deshalb weiter aus dem Video-Maker selbst.

import * as S from "./sync.js?v=bausteine3";

// Adresse des Dienstes (kann auf der Projekte-Seite überschrieben werden, wird dann im Browser gemerkt)
export const STANDARD_DIENST = "https://videomaker-tiktok.julian-heinrich243.workers.dev";
// Name des Kanals in der ntfy-App (Handy-Hinweise)
export const NTFY_THEMA = "clevergespart-0ac2b151d6";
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

// Anfragen, die nur für dich erlaubt sind – der Dienst prüft dafür deine GitHub-Anmeldung aus dem Video-Maker
async function privat(pfad, opt = {}) {
  const k = S.angemeldet();
  if (!k) throw new Error("Bitte zuerst im Video-Maker anmelden (oben „Anmelden“).");
  if (!dienst()) throw new Error("Der TikTok-Dienst ist noch nicht eingerichtet.");
  const r = await fetch(dienst() + pfad, { ...opt, headers: { "X-GitHub-Token": k.token, ...(opt.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || `TikTok-Dienst antwortet nicht (${r.status})`);
  return j;
}

// Video als Entwurf in die TikTok-App schicken. melden(text) zeigt den Fortschritt.
export async function entwurfSenden(blob, melden = () => {}) {
  melden("Wird zu TikTok geschickt …");
  const { id } = await privat("/entwurf", { method: "POST", headers: { "Content-Type": blob.type || "video/mp4" }, body: blob });
  for (let i = 0; i < 40; i++) {           // bis zu ~2 Minuten auf TikTok warten
    await new Promise((ok) => setTimeout(ok, 3000));
    let st;
    try { st = await privat("/entwurf?id=" + encodeURIComponent(id)); } catch (e) { continue; }
    if (st.status === "SEND_TO_USER_INBOX" || st.status === "PUBLISH_COMPLETE") return "fertig";
    if (st.status === "FAILED") throw new Error("TikTok hat das Video abgelehnt" + (st.grund ? `: ${st.grund}` : "."));
    melden("TikTok verarbeitet das Video …");
  }
  return "unterwegs";
}

// Geplante Videos an den Dienst melden (für die Handy-Erinnerung)
export async function planMelden(liste) {
  if (!S.angemeldet() || !dienst()) return;
  try { await privat("/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(liste) }); } catch (e) { /* nächstes Mal */ }
}
export const testHinweis = () => privat("/test-hinweis");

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

// eintraege: [{ id, titel, caption, link, tiktokId, nicht: [abgelehnte Video-IDs], plan: geplante Zeit }]  →  Map(projektId → video), Liste ohne Projekt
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
  // 3. Über die geplante Uhrzeit (± 15 Minuten), falls die Caption auf TikTok geändert wurde
  for (const e of eintraege) {
    if (treffer.has(e.id) || !e.plan) continue;
    const v = videos.find((x) => !vergeben.has(x.id) && !(e.nicht || []).includes(x.id) && Math.abs(x.zeit - e.plan) <= 15 * 60000);
    if (v) { treffer.set(e.id, v); vergeben.add(v.id); }
  }
  return { treffer, ohneProjekt: videos.filter((v) => !vergeben.has(v.id)) };
}
