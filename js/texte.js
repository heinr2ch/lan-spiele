// Texte zum Hochladen (Titel, Beschreibung, Hashtags, Sprechtext) aus einem Skript erzeugen.
import { skriptLesen, vorlesetext } from "./render.js?v=musik3";
import { KANAELE, STANDARD_KANAL } from "./kanaele.js?v=musik3";

export function uploadTexte(skript, kanalId) {
  const k = KANAELE[kanalId] || KANAELE[STANDARD_KANAL];
  const { meta, szenen } = skriptLesen(skript || "");
  let tags = (meta.HASHTAGS || k.hashtags).replace(/#maschenerkannt/gi, "#mascheerkannt");
  if (!tags.toLowerCase().includes(k.hashtag.toLowerCase())) tags = k.hashtag + " " + tags;   // Marken-Hashtag immer dabei
  return {
    titel: meta.TITEL || "",
    beschreibung: meta.BESCHREIBUNG || "",
    hashtags: tags,
    text: [meta.BESCHREIBUNG, tags].filter(Boolean).join("\n\n"),
    sprechtext: vorlesetext(szenen),
    woerter: vorlesetext(szenen).split(/\s+/).filter(Boolean).length,
  };
}

// Status eines Projekts: automatisch aus dem Fortschritt, „geplant“/„hochgeladen“ setzt man selbst
export const STATUS = {
  entwurf: { name: "Entwurf", farbe: "#6b7183", nr: 1 },
  eingesprochen: { name: "Eingesprochen", farbe: "#e0b400", nr: 2 },
  fertig: { name: "Video fertig", farbe: "#9b6bff", nr: 3 },
  geplant: { name: "Geplant", farbe: "#3d8bff", nr: 4 },
  hochgeladen: { name: "Hochgeladen", farbe: "#2ec478", nr: 5 },
};

export function projektStatus(p, videoAnzahl) {
  const v = p.veroeffentlichung;
  if (v?.stufe === "hochgeladen") return "hochgeladen";
  if (v?.stufe === "geplant") return v.zeit && v.zeit <= Date.now() ? "hochgeladen" : "geplant";
  if (videoAnzahl > 0) return "fertig";
  if (p.stimme || (p.takes || []).length) return "eingesprochen";
  return "entwurf";
}
