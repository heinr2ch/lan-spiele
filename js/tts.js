// KI-Stimme (Piper) – läuft komplett im Browser, kostenlos.
// Die Stimmen-Dateien (ca. 60 MB) werden beim ersten Mal geladen und dann im Browser gespeichert.

const BIBLIOTHEK = "https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm";

// Stimmen, deren Lizenz geprüft ist (Thorsten-Voice: CC0, auch für Kanäle mit Einnahmen frei)
export const EMPFOHLEN = "de_DE-thorsten-medium";
const BEKANNT = {
  "de_DE-thorsten-medium": "Thorsten (männlich) – empfohlen, frei nutzbar",
  "de_DE-thorsten-high": "Thorsten HD (männlich) – frei nutzbar, größerer Download",
  "de_DE-thorsten-low": "Thorsten schnell (männlich) – frei nutzbar, kleinerer Download",
  "de_DE-thorsten_emotional-medium": "Thorsten emotional (männlich)",
};

let tts = null;
async function bibliothek() {
  if (!tts) tts = await import(/* @vite-ignore */ BIBLIOTHEK);
  return tts;
}

export async function stimmenListe() {
  const t = await bibliothek();
  let ids = [];
  try {
    const alle = await t.voices();
    ids = (Array.isArray(alle) ? alle.map((v) => v.key || v) : Object.keys(alle))
      .filter((k) => typeof k === "string" && k.startsWith("de_DE"));
  } catch (e) { /* Liste nicht verfügbar */ }
  if (!ids.includes(EMPFOHLEN)) ids.unshift(EMPFOHLEN);
  ids.sort((a, b) => (a.includes("thorsten") ? 0 : 1) - (b.includes("thorsten") ? 0 : 1) || a.localeCompare(b));
  return ids.map((id) => ({
    id,
    name: BEKANNT[id] || `${id.replace("de_DE-", "").replace(/[-_]/g, " ")} – Lizenz vorher prüfen`,
  }));
}

// Zahlen und Zeichen so umschreiben, dass die Stimme sie gut ausspricht
function vorbereiten(text) {
  return text
    .replace(/\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*\uFE0F?/gu, "")  // Emojis nicht vorlesen
    .replace(/€/g, " Euro")
    .replace(/(\d)\.(\d{3})/g, "$1$2")          // 1.480 -> 1480
    .replace(/„|“|"/g, "")
    .replace(/–|—/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

// Erzeugt für jeden Textabschnitt eine WAV-Datei
export async function erzeugen(abschnitte, stimme, fortschritt) {
  const t = await bibliothek();
  const ergebnisse = [];
  for (let i = 0; i < abschnitte.length; i++) {
    const text = vorbereiten(abschnitte[i]);
    const wav = await t.predict({ text, voiceId: stimme }, (p) => {
      if (p && p.total) fortschritt({ art: "download", wert: p.loaded / p.total });
    });
    ergebnisse.push(wav);
    fortschritt({ art: "sprechen", wert: (i + 1) / abschnitte.length });
  }
  return ergebnisse;
}

// Mehrere AudioBuffer mit kurzen Pausen zu einer WAV-Datei zusammenfügen
export function zusammenfuegen(buffers, pause = 0.35) {
  const rate = buffers[0].sampleRate;
  const pauseN = Math.round(pause * rate);
  const laenge = buffers.reduce((a, b) => a + b.length, 0) + pauseN * (buffers.length - 1);
  const daten = new Float32Array(laenge);
  const dauern = [];
  let pos = 0;
  buffers.forEach((b, i) => {
    daten.set(b.getChannelData(0), pos);
    pos += b.length + (i < buffers.length - 1 ? pauseN : 0);
    dauern.push(b.duration + (i < buffers.length - 1 ? pause : 0));
  });
  return { blob: wavKodieren(daten, rate), dauern };
}

export function wavKodieren(daten, rate) {
  const puffer = new ArrayBuffer(44 + daten.length * 2);
  const v = new DataView(puffer);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + daten.length * 2, true); s(8, "WAVE");
  s(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, daten.length * 2, true);
  for (let i = 0; i < daten.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, daten[i])) * 0x7fff, true);
  return new Blob([puffer], { type: "audio/wav" });
}
