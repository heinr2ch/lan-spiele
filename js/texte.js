// Texte zum Hochladen (Titel, Beschreibung, Hashtags, Sprechtext) aus einem Skript erzeugen.
import { skriptLesen, vorlesetext } from "./render.js?v=bausteine3";
import { KANAELE, STANDARD_KANAL } from "./kanaele.js?v=bausteine3";

export function uploadTexte(skript, kanalId) {
  const k = KANAELE[kanalId] || KANAELE[STANDARD_KANAL];
  const { meta, szenen } = skriptLesen(skript || "");
  let tags = (meta.HASHTAGS || k.hashtags).replace(/#maschenerkannt/gi, "#mascheerkannt");
  if (!tags.toLowerCase().includes(k.hashtag.toLowerCase())) tags = k.hashtag + " " + tags;   // Marken-Hashtag immer dabei
  return {
    titel: meta.TITEL || "",
    beschreibung: meta.BESCHREIBUNG || "",
    hashtags: tags,
    caption: captionBauen(meta, szenen, tags, kanalId),
    sprechtext: vorlesetext(szenen),
    woerter: vorlesetext(szenen).split(/\s+/).filter(Boolean).length,
  };
}

// TikTok-Caption: CAPTION aus dem Skript, sonst aus Titel, Beschreibung und Kommentar-Frage gebaut – mit Emojis
const EMOJI = /\p{Extended_Pictographic}/u;
function captionBauen(meta, szenen, tags, kanalId) {
  const masche = kanalId === "masche", duell = kanalId === "duell";
  const frage = szenen.find((s) => s.typ === "kommentar")?.titel || "";
  let kern;
  if (meta.CAPTION) kern = meta.CAPTION.replace(/\s*\|\s*/g, "\n");   // „|“ = neue Zeile
  else {
    const titel = meta.TITEL || szenen.find((s) => s.typ === "hook")?.zeilen?.[0] || "";
    const teile = [];
    if (titel) teile.push(EMOJI.test(titel) ? titel : `${masche ? "🚨" : duell ? "🆚" : "💰"} ${titel}`);
    if (meta.BESCHREIBUNG) teile.push(`${masche ? "⚠️" : duell ? "🏆" : "💡"} ${meta.BESCHREIBUNG}`);
    kern = teile.join("\n\n");
  }
  const cta = frage
    ? `💬 ${frage} Schreib's in die Kommentare 👇`
    : masche ? "📲 Schick das an jemanden, der es wissen muss 👇"
    : duell ? "🤔 Teuer oder clever – was nimmst du? 👇" : "📌 Speichern, damit du es nicht vergisst 👇";
  return [kern, cta, tags].filter(Boolean).join("\n\n");
}

// Status eines Projekts: automatisch aus dem Fortschritt, „geplant“/„hochgeladen“ setzt man selbst
// oder kommt aus dem TikTok-Abgleich (js/tiktok.js).
export const STATUS = {
  entwurf: { name: "Entwurf", farbe: "#6b7183", nr: 1 },
  eingesprochen: { name: "Eingesprochen", farbe: "#e0b400", nr: 2 },
  fertig: { name: "Video fertig", farbe: "#9b6bff", nr: 3 },
  geplant: { name: "Geplant", farbe: "#3d8bff", nr: 4 },
  fehlt: { name: "Nicht auf TikTok", farbe: "#e63946", nr: 5 },
  hochgeladen: { name: "Online", farbe: "#2ec478", nr: 6 },
};

// tiktokAktiv: der TikTok-Abgleich hat gerade geklappt → eine verstrichene Planzeit ohne
// gefundenes Video heißt dann „Nicht auf TikTok“ (statt einfach „Online“ anzunehmen).
export function projektStatus(p, videoAnzahl, tiktokAktiv = false, kulanzMin = 30) {
  const v = p.veroeffentlichung;
  if (v?.tiktokId) return "hochgeladen";
  if (v?.stufe === "hochgeladen") return "hochgeladen";
  if (v?.stufe === "geplant") {
    if (!v.zeit || v.zeit > Date.now()) return "geplant";
    if (!tiktokAktiv) return "hochgeladen";
    return Date.now() > v.zeit + kulanzMin * 60000 ? "fehlt" : "geplant";
  }
  if (videoAnzahl > 0) return "fertig";
  if (p.stimme || (p.takes || []).length) return "eingesprochen";
  return "entwurf";
}

// Projektname aus dem Skript: Titel (ohne Emojis), sonst der Einstiegssatz
export function nameAusSkript(skript) {
  if (!skript || !skript.trim()) return "";
  const { meta, szenen } = skriptLesen(skript);
  let n = meta.TITEL || szenen.find((s) => s.typ === "hook")?.zeilen?.[0] || szenen[0]?.titel || "";
  n = n.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").trim().replace(/[.:;,–-]+$/, "").trim();
  if (n.length > 60) n = n.slice(0, 57).replace(/\s+\S*$/, "") + " …";
  return n;
}

// Name, der angezeigt wird: selbst vergebener Name oder automatisch aus dem Skript
export const anzeigeName = (p) => (p.nameManuell ? p.name : nameAusSkript(p.skript) || p.name || "Neues Projekt");
