// Video-Maker – Skript lesen, Zeitplan berechnen und Bilder zeichnen (für alle Kanäle).
// Wird von der Oberfläche (app.js) benutzt. Läuft komplett im Browser.

export const B = 1080, H = 1920;

const ROT = "#e63946", GRUEN = "#2ec478", WEISS = "#ffffff", GRAU = "#969aaa",
  HELLGRAU = "#d7dae2", DUNKEL = "#181a22";

import { KANAELE, STANDARD_KANAL } from "./kanaele.js?v=bausteine3";

// Aktuelle Einstellungen = Werte des gewählten Kanals + Schalter
export const EINSTELLUNGEN = {
  ...KANAELE[STANDARD_KANAL],
  stempelAn: true,
  cta: true,          // Liken / Teilen / Folgen am Ende
  wasserzeichen: true,
};

export function kanalSetzen(id) {
  Object.assign(EINSTELLUNGEN, KANAELE[id] || KANAELE[STANDARD_KANAL]);
  hgCache = null;
}

const AKZENT = () => EINSTELLUNGEN.akzent;

// Ältere Safari-Versionen kennen roundRect noch nicht
if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(typeof r === "number" ? r : 0, w / 2, h / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
}

const GEWICHT = { Regular: 400, Medium: 500, Bold: 700, ExtraBold: 800, Black: 900 };

export async function schriftenLaden(basis = "fonts/") {
  const laden = Object.entries(GEWICHT).map(([name, w]) => {
    const f = new FontFace("Inter", `url(${basis}Inter-${name}.woff)`, { weight: String(w) });
    return f.load().then((ff) => document.fonts.add(ff));
  });
  await Promise.all(laden);
}

function font(ctx, gewicht, groesse) {
  ctx.font = `${GEWICHT[gewicht]} ${groesse}px Inter, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", Arial, sans-serif`;
  return groesse;
}

function breite(ctx, text) { return ctx.measureText(text).width; }

function umbrechen(ctx, text, maxBreite) {
  const zeilen = [];
  for (const absatz of String(text).split("\n")) {
    let zeile = "";
    for (const wort of absatz.split(/\s+/).filter(Boolean)) {
      const test = zeile ? zeile + " " + wort : wort;
      if (breite(ctx, test) <= maxBreite || !zeile) zeile = test;
      else { zeilen.push(zeile); zeile = wort; }
    }
    zeilen.push(zeile);
  }
  return zeilen;
}

const zh = (groesse, faktor = 1.25) => Math.round(groesse * 1.21 * faktor);

// Text nie über den Rand: ist er breiter als maxB, wird die Schrift für diesen Text kleiner.
// Ohne maxB gilt der sichere Bildbereich (RAND links/rechts frei).
const RAND = 80;
function text(ctx, t, x, y, farbe, maxB = B - RAND - x) {
  ctx.fillStyle = farbe;
  if (KREIS.ziel && t) kreisMerken(ctx, String(t), x, y, maxB);
  const w = breite(ctx, t);
  if (maxB > 0 && w > maxB) {
    globalThis.__schrumpf?.push(t);
    const alt = ctx.font;
    const g = Number((alt.match(/(\d+(?:\.\d+)?)px/) || [])[1] || 40);
    ctx.font = alt.replace(/(\d+(?:\.\d+)?)px/, Math.floor(g * maxB / w) + "px");
    ctx.fillText(t, x, y + (g - Math.floor(g * maxB / w)) * 0.45);   // kleinere Schrift optisch mittig halten
    ctx.font = alt;
    return;
  }
  ctx.fillText(t, x, y);
}

function textMitte(ctx, t, y, farbe, mitte = B / 2, maxB = 2 * Math.min(mitte - RAND, B - RAND - mitte)) {
  // in verschobenen Koordinaten (z. B. Stempel um 0,0) gibt es keinen sinnvollen Bildrand → keine Grenze
  if (!(maxB > 0)) maxB = Infinity;
  const w = Math.min(breite(ctx, t), maxB);
  text(ctx, t, mitte - w / 2, y, farbe, maxB);
}

function rr(ctx, x0, y0, x1, y1, r, fuellung, rand, randBreite) {
  ctx.beginPath();
  ctx.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  if (fuellung) { ctx.fillStyle = fuellung; ctx.fill(); }
  if (rand) { ctx.strokeStyle = rand; ctx.lineWidth = randBreite || 4; ctx.stroke(); }
}

function kreis(ctx, cx, cy, r, fuellung, rand, randBreite) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (fuellung) { ctx.fillStyle = fuellung; ctx.fill(); }
  if (rand) { ctx.strokeStyle = rand; ctx.lineWidth = randBreite || 4; ctx.stroke(); }
}

// ------------------------------------------------------------ Skript lesen
export function skriptLesen(quelltext) {
  const meta = { TITEL: "", HASHTAGS: "", BESCHREIBUNG: "", CAPTION: "" };
  const szenen = [];
  let aktuell = null;
  for (const roh of quelltext.replace(/^﻿/, "").split(/\r?\n/)) {
    const zeile = roh.trim();
    if (!zeile || zeile.startsWith("#")) continue;
    let m = zeile.match(/^\[(\w+)\s*(?::\s*(.*))?\]$/);
    if (m) {
      aktuell = { typ: m[1].toLowerCase(), titel: (m[2] || "").trim(), zeilen: [], sprich: [] };
      szenen.push(aktuell);
      continue;
    }
    m = zeile.match(/^(TITEL|HASHTAGS|BESCHREIBUNG|CAPTION)\s*:\s*(.*)$/i);
    if (m && !aktuell) { meta[m[1].toUpperCase()] = m[2].trim(); continue; }
    if (!aktuell) continue;
    m = zeile.match(/^SPRICH\s*:\s*(.*)$/i);
    if (m) { aktuell.sprich.push(m[1].trim()); continue; }
    m = zeile.match(/^(KREIS|MARKIEREN)\s*:\s*(.+)$/i);
    if (m) aktuell.kreis = m[2].trim();
    else aktuell.zeilen.push(zeile);
  }
  for (const s of szenen) {
    s.sprechtext = s.sprich.length ? s.sprich.join(" ")
      : ["hook", "schluss", "info"].includes(s.typ) ? s.zeilen.join(" ") : "";
  }
  return { meta, szenen };
}

export function vorlesetext(szenen) {
  return szenen.map((s) => s.sprechtext).filter(Boolean).join("\n\n");
}

// ------------------------------------------------------------- Zeitplan
function gewicht(t) {
  let g = t.length;
  g += 12 * (t.match(/[.!?…]/g) || []).length;
  g += 5 * (t.match(/[,;:–-]/g) || []).length;
  return Math.max(g, 1);
}

function untertitelStuecke(t, maxWoerter = 4) {
  const stuecke = [];
  let akt = [];
  for (const wort of t.split(/\s+/).filter(Boolean)) {
    akt.push(wort);
    if (akt.length >= maxWoerter || /[.!?…:,;]$/.test(wort)) { stuecke.push(akt.join(" ")); akt = []; }
  }
  if (akt.length) stuecke.push(akt.join(" "));
  return stuecke;
}

// Geschätzte Sprechdauer (für die Vorschau ohne Aufnahme): ca. 14 Zeichen pro Sekunde
// Geschätzte Sprechdauer: ca. 2,8 Wörter pro Sekunde (normales Sprechtempo) + Pausen an Satzenden und zwischen Szenen
export function geschaetzteDauer(szenen) {
  return szenen.reduce((s, x) => {
    if (!x.sprechtext) return s;
    const t = x.sprechtext;
    const woerter = t.split(/\s+/).filter(Boolean).length;
    return s + woerter / 2.8 + 0.25 * (t.match(/[.!?…]/g) || []).length + 0.1 * (t.match(/[,;:–]/g) || []).length + 0.35;
  }, 0);
}

// feste = genaue Dauer je Szene (z. B. von der KI-Stimme), sonst wird geschätzt
export function zeitplan(szenen, gesamt, puffer = 0.6, feste = null) {
  const gew = szenen.map((s) => (s.sprechtext ? gewicht(s.sprechtext) : 0));
  const summe = gew.reduce((a, b) => a + b, 0) || 1;
  let dauern = feste && feste.length === szenen.length
    ? feste.slice()
    : gew.map((g) => (g ? Math.max((gesamt * g) / summe, 1.2) : 0));
  const faktor = gesamt / (dauern.reduce((a, b) => a + b, 0) || 1);
  dauern = dauern.map((d) => d * faktor);
  const plan = [];
  let t = 0;
  szenen.forEach((s, i) => {
    let dauer = dauern[i];
    if (i === szenen.length - 1) dauer += puffer;
    if (dauer <= 0) return;
    const stuecke = untertitelStuecke(s.sprechtext);
    const sg = stuecke.map(gewicht);
    const ss = sg.reduce((a, b) => a + b, 0) || 1;
    let st = t;
    const teile = stuecke.map((x, k) => {
      const d = (dauern[i] * sg[k]) / ss;
      const teil = { text: x, start: st, dauer: d };
      st += d;
      return teil;
    });
    plan.push({ szene: s, start: t, dauer, teile });
    t += dauer;
  });
  return { plan, laenge: t };
}

// ------------------------------------------------------------- Zeichnen
let hgCache = null;
// Sicherer Bereich: TikTok schneidet am iPhone links/rechts ca. 55 px ab und legt oben
// Statusleiste + Suchleiste bis ca. y=225 drüber. Darum: Schriftzug darunter, Inhalt etwas kleiner.
const MARKE_Y = 232;
const INHALT_ZOOM = 0.86, INHALT_MITTE = 1010;
function inhaltSkalieren(ctx) {
  ctx.translate(B / 2, INHALT_MITTE); ctx.scale(INHALT_ZOOM, INHALT_ZOOM); ctx.translate(-B / 2, -INHALT_MITTE);
}

function hintergrund(ctx, muster = null) {
  if (!hgCache) {
    hgCache = document.createElement("canvas");
    hgCache.width = B; hgCache.height = H;
    const c = hgCache.getContext("2d");
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, EINSTELLUNGEN.hintergrund[0]);
    g.addColorStop(1, EINSTELLUNGEN.hintergrund[1]);
    c.fillStyle = g;
    c.fillRect(0, 0, B, H);
  }
  ctx.drawImage(hgCache, 0, 0);
  if (muster) muster();
  font(ctx, "ExtraBold", 34);
  const t = EINSTELLUNGEN.marke;
  const x = (B - breite(ctx, t) - 34) / 2;
  kreis(ctx, x + 11, MARKE_Y + 19, 11, AKZENT());
  text(ctx, t, x + 34, MARKE_Y, WEISS);
}

function warnsymbol(ctx, x, y, g, farbe = ROT, zeichenFarbe = WEISS) {
  ctx.beginPath();
  ctx.moveTo(x + g / 2, y);
  ctx.lineTo(x + g, y + g * 0.9);
  ctx.lineTo(x, y + g * 0.9);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.fillStyle = farbe;
  ctx.fill();
  font(ctx, "Black", Math.round(g * 0.55));
  textMitte(ctx, "!", y + g * 0.24, zeichenFarbe, x + g / 2);
}

function haken(ctx, x, y, r, farbe = GRUEN, strichFarbe = WEISS) {
  kreis(ctx, x + r, y + r, r, farbe);
  ctx.beginPath();
  ctx.moveTo(x + r * 0.55, y + r * 1.05);
  ctx.lineTo(x + r * 0.9, y + r * 1.4);
  ctx.lineTo(x + r * 1.5, y + r * 0.65);
  ctx.strokeStyle = strichFarbe;
  ctx.lineWidth = Math.max(4, r / 4);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.stroke();
}

function kreuz(ctx, x, y, r, farbe = ROT) {
  kreis(ctx, x + r, y + r, r, farbe);
  ctx.beginPath();
  ctx.moveTo(x + r * 0.62, y + r * 0.62); ctx.lineTo(x + r * 1.38, y + r * 1.38);
  ctx.moveTo(x + r * 1.38, y + r * 0.62); ctx.lineTo(x + r * 0.62, y + r * 1.38);
  ctx.strokeStyle = WEISS;
  ctx.lineWidth = Math.max(4, r / 4);
  ctx.lineCap = "round";
  ctx.stroke();
}

function handy(ctx, oben = 190, hoehe = 1140, br = 720) {
  const x0 = (B - br) / 2;
  rr(ctx, x0, oben, x0 + br, oben + hoehe, 90, "#08080a", "#464a56", 6);
  const rand = 22;
  const sx0 = x0 + rand, sy0 = oben + rand, sx1 = x0 + br - rand, sy1 = oben + hoehe - rand;
  rr(ctx, sx0, sy0, sx1, sy1, 70, "#14151b");
  rr(ctx, B / 2 - 90, sy0 + 18, B / 2 + 90, sy0 + 62, 22, "#000");
  font(ctx, "Bold", 30);
  text(ctx, "9:41", sx0 + 50, sy0 + 22, WEISS);
  ctx.fillStyle = WEISS;
  for (let i = 0; i < 4; i++) ctx.fillRect(sx1 - 140 + i * 14, sy0 + 50 - i * 7, 8, i * 7 + 1);
  rr(ctx, sx1 - 76, sy0 + 28, sx1 - 36, sy0 + 50, 6, null, WEISS, 3);
  ctx.fillRect(sx1 - 72, sy0 + 32, 24, 14);
  return [sx0, sy0 + 80, sx1, sy1];
}

// ------------------------------------------------------------ Animation
const klemmen = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeOut = (x) => 1 - Math.pow(1 - klemmen(x), 3);
const easeBack = (x) => { x = klemmen(x); const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

// Ab welchem Anteil (0..1) der Szene ist Eintrag k von n sichtbar?
export function auftauchen(k, n, von = 0, spanne = 1) {
  return von + (spanne * k) / (n * 1.05);
}

function sichtbar(n, f, von = 0, spanne = 1) {
  if (n === 0 || f < von) return 0;
  return Math.min(n, 1 + Math.floor(((f - von) / spanne) * n * 1.05));
}

// Eintrag sanft einblenden: hochrutschen, leicht wachsen, einblenden
function einblenden(ctx, alterSek, ankerX, ankerY, zeichne) {
  const e = easeBack(alterSek / 0.32);
  const a = klemmen(alterSek / 0.18);
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(ankerX, ankerY + (1 - easeOut(alterSek / 0.3)) * 40);
  const sk = 0.82 + 0.18 * e;
  ctx.scale(sk, sk);
  ctx.translate(-ankerX, -ankerY);
  zeichne();
  ctx.restore();
}

// ------------------------------------------------------------ Szenen
function zeichneHook(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const g = font(ctx, "Black", 92);
  const zeilen = umbrechen(ctx, s.zeilen.join(" "), B - 160);
  const lh = zh(g, 1.15);
  let y = (H - lh * zeilen.length) / 2 - 120;
  // Warnsymbol springt rein und pulsiert leicht
  const puls = 1 + 0.06 * Math.sin(lokal * 5) * klemmen(lokal - 0.4);
  const rein = easeBack(lokal / 0.45);
  ctx.save();
  ctx.translate(B / 2, y - 150);
  ctx.scale(rein * puls, rein * puls);
  ctx.translate(-B / 2, -(y - 150));
  if (EINSTELLUNGEN.hookSymbol === "euro") muenze(ctx, B / 2, y - 150, 75);
  else if (EINSTELLUNGEN.hookSymbol === "vs") vsKnopf(ctx, B / 2, y - 150, 80);
  else warnsymbol(ctx, B / 2 - 70, y - 220, 140);
  ctx.restore();
  // Zeilen nacheinander
  font(ctx, "Black", 92);
  zeilen.forEach((z, i) => {
    const alter = lokal - 0.12 - i * 0.12;
    const yi = y + i * lh;
    if (alter > 0) einblenden(ctx, alter, B / 2, yi + lh / 2, () => { font(ctx, "Black", 92); textMitte(ctx, z, yi, WEISS); });
  });
  y += zeilen.length * lh;
  const strich = easeOut((lokal - 0.5) / 0.4);
  ctx.fillStyle = AKZENT();
  ctx.fillRect(B / 2 - 120 * strich, y + 30, 240 * strich, 12);
}

function zeichneInfo(ctx, s, f, dauer) {
  const lokal = f * dauer;
  let g = font(ctx, "ExtraBold", 78);
  const zeilen = umbrechen(ctx, s.zeilen.join(" "), B - 180);
  const lh = zh(g, 1.18);
  let y = (H - lh * zeilen.length) / 2 - 150;
  if (s.titel) {
    einblenden(ctx, lokal, B / 2, y - 80, () => { font(ctx, "Bold", 40); textMitte(ctx, s.titel.toUpperCase(), y - 100, AKZENT()); });
  }
  zeilen.forEach((z, i) => {
    const alter = lokal - 0.15 - i * 0.1;
    const yi = y + i * lh;
    if (alter > 0) einblenden(ctx, alter, B / 2, yi + lh / 2, () => { font(ctx, "ExtraBold", 78); textMitte(ctx, z, yi, WEISS); });
  });
}

function zeichneSms(ctx, s, f, dauer) {
  const [sx0, sy0, sx1] = handy(ctx);
  font(ctx, "Medium", 32);
  textMitte(ctx, "Dienstag, 1. Dezember", sy0 + 10, HELLGRAU);
  font(ctx, "Bold", 150);
  textMitte(ctx, "9:41", sy0 + 40, WEISS);
  const absender = s.titel || "Unbekannt";
  const n = s.zeilen.length;
  let y = sy0 + 260;
  for (let i = 0; i < sichtbar(n, f); i++) {
    font(ctx, "Regular", 31);
    const zeilen = umbrechen(ctx, s.zeilen[i], sx1 - sx0 - 100);
    const hoehe = 120 + zeilen.length * zh(31, 1.2);
    const alter = (f - auftauchen(i, n)) * dauer;
    const yy = y;
    einblenden(ctx, alter, B / 2, yy, () => {
      rr(ctx, sx0 + 24, yy, sx1 - 24, yy + hoehe, 34, "#343640");
      rr(ctx, sx0 + 50, yy + 26, sx0 + 92, yy + 68, 10, GRUEN);
      font(ctx, "Medium", 26);
      text(ctx, "NACHRICHTEN", sx0 + 108, yy + 30, HELLGRAU);
      text(ctx, "jetzt", sx1 - 110, yy + 30, HELLGRAU);
      font(ctx, "Bold", 32);
      text(ctx, absender, sx0 + 50, yy + 78, WEISS);
      font(ctx, "Regular", 31);
      let ty = yy + 120;
      for (const z of zeilen) { text(ctx, z, sx0 + 50, ty, HELLGRAU); ty += zh(31, 1.2); }
    });
    y += hoehe + 20;
  }
}

function tippAnzeige(ctx, x0, y, lokal) {
  rr(ctx, x0, y, x0 + 130, y + 70, 24, "#202c33");
  for (let k = 0; k < 3; k++) {
    const hub = Math.max(0, Math.sin(lokal * 9 - k * 0.9)) * 8;
    kreis(ctx, x0 + 38 + k * 27, y + 35 - hub, 9, "#8a96a0");
  }
}

function zeichneChat(ctx, s, f, dauer) {
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  ctx.fillStyle = "#202c33"; ctx.fillRect(sx0, sy0, sx1 - sx0, 110);
  kreis(ctx, sx0 + 75, sy0 + 55, 35, "#5a606e");
  font(ctx, "Bold", 34); text(ctx, s.titel || "Unbekannt", sx0 + 130, sy0 + 22, WEISS);
  font(ctx, "Regular", 24);
  ctx.fillStyle = "#0b141a"; ctx.fillRect(sx0, sy0 + 110, sx1 - sx0, sy1 - 60 - sy0 - 110);
  const g = font(ctx, "Regular", 36);
  const maxB = (sx1 - sx0) * 0.78;
  const blasen = s.zeilen.map((z) => {
    const eigen = z.startsWith(">");
    const zeilen = umbrechen(ctx, z.replace(/^[<>]+/, "").trim(), maxB - 50);
    const br = Math.max(...zeilen.map((zz) => breite(ctx, zz))) + 50;
    return { eigen, zeilen, br, hoehe: zeilen.length * zh(g, 1.2) + 34 };
  });
  const n = blasen.length;
  const anzahl = sichtbar(n, f);
  const sicht = blasen.slice(0, anzahl);
  // "schreibt …" kurz bevor die nächste fremde Nachricht kommt
  const naechste = blasen[anzahl];
  const bisNaechste = naechste ? (auftauchen(anzahl, n) - f) * dauer : 99;
  const tippt = naechste && !naechste.eigen && bisNaechste < 0.9;
  font(ctx, "Regular", 24);
  text(ctx, tippt ? "schreibt …" : "online", sx0 + 130, sy0 + 64, tippt ? GRUEN : HELLGRAU);
  const gesamt = sicht.reduce((a, b) => a + b.hoehe + 18, 0) + (tippt ? 88 : 0);
  let y = Math.max(sy0 + 140, sy1 - 90 - gesamt);
  sicht.forEach((b, i) => {
    const x0 = b.eigen ? sx1 - 30 - b.br : sx0 + 30;
    const alter = (f - auftauchen(i, n)) * dauer;
    const yy = y;
    einblenden(ctx, alter, b.eigen ? x0 + b.br : x0, yy + b.hoehe, () => {
      rr(ctx, x0, yy, x0 + b.br, yy + b.hoehe, 24, b.eigen ? "#005c4b" : "#202c33");
      font(ctx, "Regular", 36);
      let ty = yy + 16;
      for (const zz of b.zeilen) { text(ctx, zz, x0 + 25, ty, WEISS); ty += zh(g, 1.2); }
    });
    y += b.hoehe + 18;
  });
  if (tippt) tippAnzeige(ctx, sx0 + 30, y, f * dauer);
}

function zeichneAnruf(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  ctx.fillStyle = "#1c1e28"; ctx.fillRect(sx0, sy0 - 10, sx1 - sx0, sy1 - 60 - sy0 + 10);
  const spricht = s.zeilen.length > 1 && f > 0.25;
  const kopf = spricht ? `Anruf läuft · 0:${String(Math.floor(3 + f * 40)).padStart(2, "0")}` : "Eingehender Anruf";
  font(ctx, "Medium", 32); textMitte(ctx, kopf, sy0 + 60, HELLGRAU);
  font(ctx, "Bold", 64);
  umbrechen(ctx, s.titel || "Unbekannt", sx1 - sx0 - 80).forEach((z, i) => textMitte(ctx, z, sy0 + 130 + i * 78, WEISS));
  font(ctx, "Regular", 34); textMitte(ctx, s.zeilen[0] || "Mobil", sy0 + 300, HELLGRAU);
  const k = spricht ? 0.6 : 1;
  const cx = B / 2, cy = sy0 + (spricht ? 470 : 560);
  if (!spricht) {
    // Wellen breiten sich aus
    for (let w = 0; w < 3; w++) {
      const p = (lokal * 0.9 + w / 3) % 1;
      ctx.save();
      ctx.globalAlpha = 0.7 * (1 - p);
      kreis(ctx, cx, cy, 115 + p * 110, null, "#7a8099", 4);
      ctx.restore();
    }
  }
  kreis(ctx, cx, cy, 110 * k, "#5a606e");
  kreis(ctx, cx, cy - 30 * k, 40 * k, "#969cac");
  ctx.beginPath(); ctx.arc(cx, cy + 80 * k, 75 * k, Math.PI, 0); ctx.fillStyle = "#969cac"; ctx.fill();
  font(ctx, "Medium", 28);
  if (!spricht) {
    const by = sy1 - 260;
    const wackel = Math.sin(lokal * 22) * 6 * (Math.sin(lokal * 3) > 0 ? 1 : 0);
    [[B / 2 - 190, ROT, "Ablehnen", 0], [B / 2 + 190, GRUEN, "Annehmen", wackel]].forEach(([x, farbe, t, dx]) => {
      kreis(ctx, x + dx, by, 75, farbe);
      font(ctx, "Medium", 28);
      textMitte(ctx, t, by + 95, WEISS, x);
    });
  } else {
    const by = sy1 - 170;
    kreis(ctx, B / 2, by, 60, ROT);
    textMitte(ctx, "Auflegen", by + 75, WEISS);
    const rest = s.zeilen.slice(1);
    let y = sy0 + 590;
    rest.slice(0, sichtbar(rest.length, f, 0.25, 0.75)).forEach((z, i) => {
      font(ctx, "Medium", 32);
      const zeilen = umbrechen(ctx, "„" + z + "“", sx1 - sx0 - 120);
      const hoehe = zeilen.length * zh(32, 1.2) + 30;
      const alter = (f - auftauchen(i, rest.length, 0.25, 0.75)) * dauer;
      const yy = y;
      einblenden(ctx, alter, sx0 + 40, yy + hoehe, () => {
        rr(ctx, sx0 + 40, yy, sx1 - 40, yy + hoehe, 24, "#343640");
        font(ctx, "Medium", 32);
        let ty = yy + 15;
        for (const zz of zeilen) { text(ctx, zz, sx0 + 70, ty, WEISS); ty += zh(32, 1.2); }
      });
      y += hoehe + 16;
    });
  }
}

function zeichneMail(ctx, s, f, dauer) {
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  ctx.fillStyle = "#fafafc"; ctx.fillRect(sx0, sy0 - 10, sx1 - sx0, sy1 - 60 - sy0 + 10);
  const absender = s.titel || "Kundenservice";
  const betreff = s.zeilen[0] || "";
  let rest = s.zeilen.slice(1);
  let knopf = null;
  if (rest.length && rest[rest.length - 1].startsWith("!")) {
    knopf = rest[rest.length - 1].replace(/^!+/, "").trim();
    rest = rest.slice(0, -1);
  }
  kreis(ctx, sx0 + 80, sy0 + 70, 40, ROT);
  font(ctx, "Bold", 40); textMitte(ctx, absender[0].toUpperCase(), sy0 + 46, WEISS, sx0 + 80);
  font(ctx, "Bold", 32); text(ctx, absender, sx0 + 140, sy0 + 34, "#141418");
  font(ctx, "Regular", 26); text(ctx, "an mich", sx0 + 140, sy0 + 76, "#787882");
  font(ctx, "Bold", 42);
  let y = sy0 + 160;
  for (const z of umbrechen(ctx, betreff, sx1 - sx0 - 80)) { text(ctx, z, sx0 + 40, y, "#141418"); y += zh(42, 1.15); }
  y += 20;
  rest.slice(0, sichtbar(rest.length, f)).forEach((absatz, i) => {
    font(ctx, "Regular", 32);
    const zeilen = umbrechen(ctx, absatz, sx1 - sx0 - 80);
    const alter = (f - auftauchen(i, rest.length)) * dauer;
    const yy = y;
    ctx.save();
    ctx.globalAlpha = klemmen(alter / 0.4);
    for (const [j, z] of zeilen.entries()) text(ctx, z, sx0 + 40, yy + j * zh(32, 1.25), "#32323c");
    ctx.restore();
    y += zeilen.length * zh(32, 1.25) + 18;
  });
  if (knopf && f > 0.5) {
    font(ctx, "Bold", 34);
    const tb = breite(ctx, knopf);
    const alter = (f - 0.5) * dauer;
    const puls = 1 + 0.04 * Math.sin(alter * 6);
    einblenden(ctx, alter, B / 2, y + 65, () => {
      ctx.save();
      ctx.translate(B / 2, y + 65); ctx.scale(puls, puls); ctx.translate(-B / 2, -(y + 65));
      rr(ctx, B / 2 - tb / 2 - 50, y + 20, B / 2 + tb / 2 + 50, y + 110, 16, ROT);
      font(ctx, "Bold", 34);
      text(ctx, knopf, B / 2 - tb / 2, y + 44, WEISS);
      ctx.restore();
    });
  }
}

function zeichneListe(ctx, s, f, dauer, art) {
  const warn = art === "warnung";
  const ueberschrift = (s.titel || (warn ? EINSTELLUNGEN.titelWarnung : EINSTELLUNGEN.titelTipp)).toUpperCase();
  const farbe = warn ? ROT : GRUEN;
  const x0 = 70, x1 = B - 70;
  font(ctx, "Bold", 50);
  const eintraege = s.zeilen.map((z) => z.replace(/^[-•*]\s*/, "").trim());
  const bloecke = eintraege.map((e) => umbrechen(ctx, e, x1 - x0 - 190));
  const inhalt = bloecke.reduce((a, b) => a + b.length * zh(50, 1.15) + 50, 0);
  const hoehe = 200 + inhalt + 40;
  const y0 = Math.max(220, (1300 - hoehe) / 2 + 100);
  rr(ctx, x0, y0, x1, y0 + hoehe, 44, DUNKEL, farbe, 6);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, hoehe, 44); ctx.clip();
  ctx.fillStyle = farbe; ctx.fillRect(x0, y0, x1 - x0, 150);
  ctx.restore();
  const lokal = f * dauer;
  const wipp = warn ? Math.sin(lokal * 4) * 0.08 : 0;
  ctx.save();
  ctx.translate(x0 + 83, y0 + 72); ctx.rotate(wipp); ctx.translate(-(x0 + 83), -(y0 + 72));
  if (warn) warnsymbol(ctx, x0 + 45, y0 + 38, 76, WEISS, farbe);
  else haken(ctx, x0 + 45, y0 + 37, 38, WEISS, farbe);
  ctx.restore();
  {
    const platz = x1 - x0 - 150 - 40;
    font(ctx, "Black", 58);
    if (breite(ctx, ueberschrift) <= platz) text(ctx, ueberschrift, x0 + 150, y0 + 40, WEISS);
    else {
      // zu lang: zweizeilig in etwas kleinerer Schrift, notfalls zusätzlich verkleinert
      font(ctx, "Black", 44);
      const z = umbrechen(ctx, ueberschrift, platz);
      if (z.length <= 2) z.forEach((t, i) => text(ctx, t, x0 + 150, y0 + 75 - z.length * 25 + i * 50, WEISS, platz));
      else { font(ctx, "Black", 58); text(ctx, ueberschrift, x0 + 150, y0 + 40, WEISS, platz); }
    }
  }
  let y = y0 + 200;
  bloecke.slice(0, sichtbar(bloecke.length, f)).forEach((block, i) => {
    const alter = (f - auftauchen(i, bloecke.length)) * dauer;
    const yy = y;
    einblenden(ctx, alter, x0 + 86, yy + 38, () => {
      if (warn) kreuz(ctx, x0 + 50, yy + 2, 36); else haken(ctx, x0 + 50, yy + 2, 36);
      font(ctx, "Bold", 50);
      let ty = yy;
      for (const z of block) { text(ctx, z, x0 + 150, ty, WEISS); ty += zh(50, 1.15); }
    });
    y += block.length * zh(50, 1.15) + 50;
  });
}

// ------------------------------------------------------------ Spar-Szenen
const ZAHL_DAUER = 1.6;   // so lange zählt die Zahl hoch

// Euro-Münze (Einstiegssymbol beim Spar-Kanal)
function muenze(ctx, cx, cy, r) {
  kreis(ctx, cx, cy, r, "#f5c542");
  kreis(ctx, cx, cy, r * 0.82, null, "#d9a520", r * 0.08);
  font(ctx, "Black", Math.round(r * 1.1));
  ctx.textBaseline = "middle";
  textMitte(ctx, "€", cy + r * 0.04, "#8a5a00", cx);
  ctx.textBaseline = "top";
}

// Zahl aus Text lesen: "1.234,50 €" -> {wert: 1234.5, vor: "", nach: " €", nachkomma: 2}
function zahlLesen(t) {
  const m = String(t).match(/^(.*?)(\d[\d.]*(?:,\d+)?)(.*)$/);
  if (!m) return null;
  const roh = m[2];
  const nachkomma = roh.includes(",") ? roh.split(",")[1].length : 0;
  return { vor: m[1], nach: m[3], wert: parseFloat(roh.replace(/\./g, "").replace(",", ".")), nachkomma };
}

function zahlFormat(z, wert) {
  return z.vor + wert.toLocaleString("de-DE", { minimumFractionDigits: z.nachkomma, maximumFractionDigits: z.nachkomma }) + z.nach;
}

// [zahl: Ersparnis pro Jahr]  →  große Zahl, die hochzählt
function zeichneZahl(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const titel = (s.titel || "Ersparnis").toUpperCase();
  const zeile = s.zeilen[0] || "0 €";
  const z = zahlLesen(zeile);
  const p = easeOut(lokal / ZAHL_DAUER);
  const text_ = z ? zahlFormat(z, z.wert * p) : zeile;
  einblenden(ctx, lokal, B / 2, 520, () => { font(ctx, "Bold", 44); textMitte(ctx, titel, 500, HELLGRAU); });
  // Zahl springt bei Ende kurz auf
  const huepf = lokal > ZAHL_DAUER ? 1 + 0.12 * Math.max(0, 1 - (lokal - ZAHL_DAUER) / 0.25) : 1;
  let g = 190;
  font(ctx, "Black", g);
  const bw = breite(ctx, z ? zahlFormat(z, z.wert) : zeile);
  if (bw > B - 120) { g = Math.floor(g * (B - 120) / bw); font(ctx, "Black", g); }
  ctx.save();
  ctx.translate(B / 2, 700); ctx.scale(huepf, huepf); ctx.translate(-B / 2, -700);
  textMitte(ctx, text_, 700 - g * 0.6, AKZENT());
  ctx.restore();
  // Zusatzzeilen darunter (z. B. "= 30 € im Monat")
  font(ctx, "Bold", 46);
  s.zeilen.slice(1).forEach((zz, i) => {
    const alter = lokal - ZAHL_DAUER - 0.2 - i * 0.2;
    if (alter > 0) einblenden(ctx, alter, B / 2, 940 + i * 70, () => { font(ctx, "Bold", 46); textMitte(ctx, zz, 920 + i * 70, WEISS); });
  });
}

// [vergleich: Titel]  Zeile 1 = vorher (rot), Zeile 2 = nachher (Akzent). "Label: Wert"
function zeichneVergleich(ctx, s, f, dauer) {
  const lokal = f * dauer;
  if (s.titel) einblenden(ctx, lokal, B / 2, 300, () => { font(ctx, "Black", 58); textMitte(ctx, s.titel.toUpperCase(), 280, WEISS); });
  const karten = s.zeilen.slice(0, 2).map((z, i) => {
    const m = z.match(/^([^:]+):\s*(.*)$/);
    return { label: (m ? m[1] : i ? "Nachher" : "Vorher").trim(), wert: (m ? m[2] : z).trim(), farbe: i ? AKZENT() : ROT };
  });
  const x0 = 80, x1 = B - 80, h = 300;
  karten.forEach((k, i) => {
    const y = 420 + i * (h + 90);
    const alter = lokal - 0.15 - i * dauer * 0.35;
    if (alter <= 0) return;
    einblenden(ctx, alter, B / 2, y + h / 2, () => {
      rr(ctx, x0, y, x1, y + h, 40, DUNKEL, k.farbe, 6);
      font(ctx, "Bold", 40); text(ctx, k.label.toUpperCase(), x0 + 50, y + 40, k.farbe);
      let g = 96;
      font(ctx, "Black", g);
      const zeilen = umbrechen(ctx, k.wert, x1 - x0 - 100);
      if (zeilen.length > 1) { g = 72; font(ctx, "Black", g); }
      umbrechen(ctx, k.wert, x1 - x0 - 100).slice(0, 2).forEach((zz, j) => text(ctx, zz, x0 + 50, y + 105 + j * g * 1.1, WEISS));
      if (i === 0 && alter > 0) {
        // Vorher wird durchgestrichen, sobald „Nachher“ kommt
        const st = klemmen((lokal - 0.15 - dauer * 0.35) / 0.3);
        if (st > 0) { ctx.strokeStyle = ROT; ctx.lineWidth = 10; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x0 + 40, y + h / 2 + 20); ctx.lineTo(x0 + 40 + (x1 - x0 - 80) * st, y + h / 2 + 20); ctx.stroke(); }
      }
    });
    if (i === 0 && karten.length > 1) {
      // Pfeil nach unten zwischen den Karten
      const pa = klemmen((lokal - 0.15 - dauer * 0.35 + 0.2) / 0.3);
      if (pa > 0) { ctx.save(); ctx.globalAlpha *= pa; font(ctx, "Black", 70); textMitte(ctx, "↓", y + h + 5, HELLGRAU); ctx.restore(); }
    }
  });
}

// [duell: Titel]  – Teuer gegen Clever, oben/unten mit VS, zwei Stempel
//   Teuer: Markenwaschmittel | 107 €     (oder „… – 107 €“, der Preis darf auch fehlen)
//   - kleine Info zur Seite darüber (max. 2)
//   Clever: Eigenmarke | 42 €
//   = 65 € gespart
export const DUELL = { clever: 0.36, stempel1: 0.68, abstand: 0.75 };
export function duellZeiten(dauer) {
  const s1 = Math.min(DUELL.stempel1 * dauer, dauer - 1.6);
  return { clever: DUELL.clever * dauer, s1, s2: Math.min(s1 + DUELL.abstand, dauer - 0.7) };
}
function duellLesen(s) {
  const seiten = [], unten = [];
  let akt = null;
  for (const z of s.zeilen) {
    const m = z.match(/^(teuer|clever)\s*:\s*(.*)$/i);
    if (m) {
      let rest = m[2].trim(), preis = "";
      const t = rest.split(/\s+[|–]\s+/);
      if (t.length > 1) { preis = t.pop().trim(); rest = t.join(" – ").trim(); }
      else {
        const p = rest.match(/^(.*?)[,\s]+(\d[\d.,]*\s*(?:€|EUR|Euro)(?:\s*(?:\/|pro|im)\s*\S+)?)$/i);
        if (p) { rest = p[1].trim(); preis = p[2].trim(); }
      }
      akt = { art: m[1].toLowerCase(), name: rest, preis, infos: [] };
      seiten.push(akt);
    } else if (z.startsWith("=")) unten.push(z.slice(1).trim());
    else if (akt && /^[-•]/.test(z)) akt.infos.push(z.replace(/^[-•]\s*/, ""));
  }
  const teuer = seiten.find((x) => x.art === "teuer") || { name: "Teuer", preis: "", infos: [] };
  const clever = seiten.find((x) => x.art === "clever") || { name: "Clever", preis: "", infos: [] };
  return { teuer, clever, unten };
}

function vsKnopf(ctx, cx, cy, r) {
  kreis(ctx, cx, cy, r, AKZENT());
  kreis(ctx, cx, cy, r * 0.86, null, "rgba(0,0,0,0.25)", r * 0.07);
  font(ctx, "Black", Math.round(r * 0.9));
  ctx.textBaseline = "middle";
  textMitte(ctx, "VS", cy + 2, "#1a1405", cx);
  ctx.textBaseline = "top";
}

function zeichneDuell(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const { teuer, clever, unten } = duellLesen(s);
  const z = duellZeiten(dauer);
  if (s.titel) einblenden(ctx, lokal, B / 2, 300, () => { font(ctx, "Black", 54); textMitte(ctx, s.titel.toUpperCase(), 270, WEISS); });
  const infos = Math.max(teuer.infos.length, clever.infos.length, 0);
  const x0 = 90, x1 = B - 90, h = 300 + Math.min(2, infos) * 36 + (infos ? 6 : 0);
  const y1 = 350, y2 = y1 + h + 130, vsY = y1 + h + 65;
  const karten = [
    { k: teuer, y: y1, farbe: ROT, label: "TEUER", ab: 0.12, von: -1 },
    { k: clever, y: y2, farbe: AKZENT(), label: "CLEVER", ab: z.clever, von: 1 },
  ];
  karten.forEach(({ k, y, farbe, label, ab, von }, i) => {
    const alter = lokal - ab;
    if (alter <= 0) return;
    const e = easeOut(alter / 0.4);
    ctx.save();
    ctx.globalAlpha *= klemmen(alter / 0.2);
    ctx.translate(von * (1 - e) * 260, 0);
    const gewonnen = i === 1 && lokal >= z.s2;
    if (gewonnen) { ctx.shadowColor = farbe; ctx.shadowBlur = 40 + 15 * Math.sin(lokal * 6); }
    rr(ctx, x0, y, x1, y + h, 40, DUNKEL, farbe, gewonnen ? 9 : 6);
    ctx.shadowBlur = 0;
    // Etikett
    font(ctx, "Black", 34);
    const lb = breite(ctx, label) + 44;
    rr(ctx, x0 + 40, y + 34, x0 + 40 + lb, y + 90, 28, farbe);
    text(ctx, label, x0 + 62, y + 44, i ? "#1a1405" : WEISS);
    // Name
    let g = 52; font(ctx, "Bold", g);
    while (breite(ctx, k.name) > x1 - x0 - 80 && g > 34) { g -= 2; font(ctx, "Bold", g); }
    text(ctx, umbrechen(ctx, k.name, x1 - x0 - 80)[0] || "", x0 + 40, y + 114, WEISS);
    // Preis
    if (k.preis) {
      let gp = 112; font(ctx, "Black", gp);
      while (breite(ctx, k.preis) > x1 - x0 - 80 && gp > 60) { gp -= 4; font(ctx, "Black", gp); }
      text(ctx, k.preis, x0 + 40, y + 178, i ? farbe : WEISS);
    }
    font(ctx, "Medium", 32);
    k.infos.slice(0, 2).forEach((t, j) => text(ctx, "· " + t, x0 + 44, y + (k.preis ? 294 : 190) + j * 36, HELLGRAU));
    // Verlierer wird grau
    if (i === 0 && lokal >= z.s1) {
      rr(ctx, x0, y, x1, y + h, 40, `rgba(10,10,12,${0.5 * klemmen((lokal - z.s1) / 0.3)})`);
    }
    ctx.restore();
  });
  // VS in der Mitte
  const va = lokal - (z.clever - 0.1);
  if (va > 0) {
    const sk = easeBack(va / 0.35);
    ctx.save(); ctx.translate(B / 2, vsY); ctx.scale(sk, sk); ctx.translate(-B / 2, -vsY);
    vsKnopf(ctx, B / 2, vsY, 62);
    ctx.restore();
  }
  // Stempel
  stempel(ctx, x1 - 195, y1 + Math.min(262, h - 78), lokal - z.s1, 0.55, ["ZU", "TEUER"], ROT);
  stempel(ctx, x1 - 195, y2 + Math.min(262, h - 78), lokal - z.s2, 0.55, ["CLEVER", "GEWÄHLT"], AKZENT());
  // Münzregen über dem Gewinner
  const mr = lokal - z.s2 - 0.1;
  if (mr > 0 && mr < 2) {
    for (let k = 0; k < 12; k++) {
      const x = 130 + ((k * 397) % 820), start = (k % 4) * 0.12;
      const t = mr - start;
      if (t <= 0) continue;
      const yy = vsY - 60 + t * t * 700 + (k % 3) * 30;
      ctx.save();
      ctx.globalAlpha *= klemmen((1.9 - mr) / 0.4);
      ctx.translate(x, yy); ctx.scale(Math.cos(t * 6 + k), 1); ctx.translate(-x, -yy);
      muenze(ctx, x, yy, 26);
      ctx.restore();
    }
  }
  // Fazit unten
  if (unten.length) {
    const ua = lokal - z.s2 - 0.45;
    if (ua > 0) einblenden(ctx, ua, B / 2, y2 + h + 55, () => { font(ctx, "Black", 54); textMitte(ctx, unten[0], y2 + h + 30, AKZENT()); });
  }
}

// Das Markenzeichen: Stempel „MASCHE ERKANNT“
export function stempel(ctx, cx, cy, alter, groesse = 1, zeilen = null, farbe = null) {
  if (alter < 0) return;
  const e = klemmen(alter / 0.16);
  const sk = groesse * (1 + 1.3 * Math.pow(1 - e, 2));      // von groß auf Normalgröße „aufschlagen“
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.17);
  ctx.scale(sk, sk);
  ctx.globalAlpha *= klemmen(alter / 0.08) * 0.95;
  const w = 640, h = 300;
  // leichter Schatten, damit der Stempel auf jedem Hintergrund lesbar ist
  ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 30;
  rr(ctx, -w / 2, -h / 2, w / 2, h / 2, 28, "rgba(20,8,10,0.55)");
  ctx.shadowBlur = 0;
  const F = farbe || AKZENT();
  rr(ctx, -w / 2, -h / 2, w / 2, h / 2, 28, null, F, 14);
  rr(ctx, -w / 2 + 20, -h / 2 + 20, w / 2 - 20, h / 2 - 20, 16, null, F, 5);
  font(ctx, "Black", 112);
  ctx.textBaseline = "top";
  // Schrift so groß wie möglich, aber passend zur Stempelbreite
  const [z1, z2] = zeilen || EINSTELLUNGEN.stempel;
  let gr = 112;
  font(ctx, "Black", gr);
  const max = Math.max(breite(ctx, z1), breite(ctx, z2));
  if (max > w - 80) { gr = Math.floor(gr * (w - 80) / max); font(ctx, "Black", gr); }
  textMitte(ctx, z1, -6 - gr * 1.09, F, 0);
  textMitte(ctx, z2, -6, F, 0);
  ctx.restore();
}

// Wann knallt der Stempel auf die (letzte) Betrugs-Szene? null = gar nicht
export function stempelZeit(p) {
  const s = p.szene;
  if (!EINSTELLUNGEN.stempelAuf.includes(s.typ) || p.dauer < 2.2) return null;
  let a;
  if (s.typ === "zahl") a = ZAHL_DAUER / p.dauer;
  else if (s.typ === "vergleich") a = 0.55;
  else if (s.typ === "anruf") {
    const m = s.zeilen.length - 1;
    a = m > 0 ? auftauchen(m - 1, m, 0.25, 0.75) : 0.3;
  } else if (s.typ === "mail") a = 0.5;
  else if (s.typ === "webseite") a = s.zeilen.some((z) => /^warnung:/i.test(z)) ? WEB_WARNUNG : 0.5;
  else a = auftauchen(Math.max(0, s.zeilen.length - 1), Math.max(1, s.zeilen.length));
  const nachLetztem = p.start + a * p.dauer + 0.9;
  return Math.min(Math.max(nachLetztem, p.start + p.dauer - 1.6), p.start + p.dauer - 0.6);
}

function letzteBetrugsSzene(plan) {
  for (let i = plan.length - 1; i >= 0; i--) if (stempelZeit(plan[i]) !== null) return plan[i];
  return null;
}

// ------------------------------------------------------------ Liken / Teilen / Folgen
export const CTA_START = 1.25;                       // Sekunden nach Beginn des Schlusses
export const CTA_TIPPS = { like: 0.55, teilen: 0.95, folgen: 1.35 };

function herzPfad(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.9);
  ctx.bezierCurveTo(cx - r * 1.4, cy, cx - r * 1.05, cy - r * 1.05, cx, cy - r * 0.45);
  ctx.bezierCurveTo(cx + r * 1.05, cy - r * 1.05, cx + r * 1.4, cy, cx, cy + r * 0.9);
  ctx.closePath();
}

function teilenPfad(ctx, cx, cy, r) {
  // geschwungener Pfeil nach rechts
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.95, cy + r * 0.75);
  ctx.quadraticCurveTo(cx - r * 0.75, cy - r * 0.25, cx + r * 0.15, cy - r * 0.25);
  ctx.lineTo(cx + r * 0.15, cy - r * 0.75);
  ctx.lineTo(cx + r * 1.0, cy + r * 0.0);
  ctx.lineTo(cx + r * 0.15, cy + r * 0.75);
  ctx.lineTo(cx + r * 0.15, cy + r * 0.25);
  ctx.quadraticCurveTo(cx - r * 0.45, cy + r * 0.2, cx - r * 0.95, cy + r * 0.75);
  ctx.closePath();
}

function tippWelle(ctx, cx, cy, alter, farbe = WEISS) {
  if (alter < 0 || alter > 0.5) return;
  ctx.save();
  ctx.globalAlpha *= 1 - alter / 0.5;
  kreis(ctx, cx, cy, 70 + alter * 160, null, farbe, 5);
  ctx.restore();
}

function zeichneCta(ctx, lokal) {
  const c0 = lokal - CTA_START;
  if (c0 < 0) return;
  const y = 1180, abstand = 250;
  const xs = [B / 2 - abstand, B / 2, B / 2 + abstand];
  const tl = c0 - CTA_TIPPS.like, tt = c0 - CTA_TIPPS.teilen, tf = c0 - CTA_TIPPS.folgen;
  const huepf = (x) => (x >= 0 && x < 0.35 ? 1 + 0.35 * Math.sin((x / 0.35) * Math.PI) : 1);

  // ❤ Liken
  einblenden(ctx, c0, xs[0], y, () => {
    kreis(ctx, xs[0], y, 80, "rgba(255,255,255,0.08)");
    ctx.save();
    const sk = huepf(tl);
    ctx.translate(xs[0], y); ctx.scale(sk, sk); ctx.translate(-xs[0], -y);
    herzPfad(ctx, xs[0], y + 4, 44);
    if (tl >= 0) { ctx.fillStyle = "#ff2d55"; ctx.fill(); }
    else { ctx.strokeStyle = WEISS; ctx.lineWidth = 7; ctx.lineJoin = "round"; ctx.stroke(); }
    ctx.restore();
    // Funken
    if (tl >= 0 && tl < 0.6) {
      for (let k = 0; k < 8; k++) {
        const w = (k / 8) * Math.PI * 2, d = 60 + tl * 170;
        ctx.save(); ctx.globalAlpha *= 1 - tl / 0.6;
        kreis(ctx, xs[0] + Math.cos(w) * d, y + Math.sin(w) * d, 9 - tl * 10, k % 2 ? "#ff2d55" : "#ffe63c");
        ctx.restore();
      }
    }
    tippWelle(ctx, xs[0], y, tl, "#ff2d55");
    font(ctx, "Bold", 36); textMitte(ctx, "Liken", y + 100, WEISS, xs[0]);
  });

  // ↗ Teilen
  einblenden(ctx, c0 - 0.15, xs[1], y, () => {
    kreis(ctx, xs[1], y, 80, "rgba(255,255,255,0.08)");
    ctx.save();
    const wackel = tt >= 0 && tt < 0.5 ? Math.sin(tt * 40) * 0.25 * (1 - tt / 0.5) : 0;
    const sk = huepf(tt);
    ctx.translate(xs[1], y); ctx.rotate(wackel); ctx.scale(sk, sk); ctx.translate(-xs[1], -y);
    teilenPfad(ctx, xs[1], y, 46);
    ctx.fillStyle = tt >= 0 ? "#ffe63c" : WEISS; ctx.fill();
    ctx.restore();
    tippWelle(ctx, xs[1], y, tt, "#ffe63c");
    font(ctx, "Bold", 36); textMitte(ctx, "Teilen", y + 100, WEISS, xs[1]);
  });

  // + Folgen
  einblenden(ctx, c0 - 0.3, xs[2], y, () => {
    // Profilbild: kleiner Stempel im Kreis
    kreis(ctx, xs[2], y, 72, "#1a1c24", WEISS, 5);
    ctx.save();
    ctx.beginPath(); ctx.arc(xs[2], y, 68, 0, Math.PI * 2); ctx.clip();
    stempel(ctx, xs[2], y, 1, 0.2);
    ctx.restore();
    const sk = huepf(tf);
    const bx = xs[2], by = y + 70;
    ctx.save(); ctx.translate(bx, by); ctx.scale(sk, sk); ctx.translate(-bx, -by);
    if (tf >= 0) {
      haken(ctx, bx - 26, by - 26, 26, GRUEN);
    } else {
      kreis(ctx, bx, by, 26, "#ff2d55");
      ctx.fillStyle = WEISS;
      ctx.fillRect(bx - 13, by - 3.5, 26, 7); ctx.fillRect(bx - 3.5, by - 13, 7, 26);
    }
    ctx.restore();
    tippWelle(ctx, bx, by, tf, GRUEN);
    font(ctx, "Bold", 36); textMitte(ctx, tf >= 0 ? "Gefolgt!" : "Folgen", y + 112, WEISS, xs[2]);
  });
}

function zeichneSchluss(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const cta = EINSTELLUNGEN.cta;
  // Haken oben
  const rein = easeBack(lokal / 0.4);
  const hy = cta ? 330 : 430;
  ctx.save();
  ctx.translate(B / 2, hy); ctx.scale(rein, rein); ctx.translate(-B / 2, -hy);
  haken(ctx, B / 2 - 70, hy - 70, 70);
  ctx.restore();
  // Stempel als Markenzeichen
  stempel(ctx, B / 2, cta ? 610 : 760, lokal - 0.3, cta ? 1.1 : 1.25);
  let y = cta ? 860 : 1040;
  ctx.save();
  ctx.globalAlpha *= klemmen((lokal - 0.9) / 0.5);
  font(ctx, "Bold", cta ? 44 : 52);
  for (const z of umbrechen(ctx, EINSTELLUNGEN.schlusszeile, B - 200)) { textMitte(ctx, z, y, HELLGRAU); y += zh(cta ? 44 : 52, 1.2); }
  font(ctx, "Bold", 38);
  textMitte(ctx, EINSTELLUNGEN.hashtag, y + 24, AKZENT());
  ctx.restore();
  if (cta) zeichneCta(ctx, lokal);
}

// ------------------------------------------------------------ Neue Bausteine
// Zeile "Label: Wert" zerlegen
function labelWert(z) {
  const m = String(z).match(/^(.*?):\s*(.+)$/);
  return m ? { label: m[1].trim(), wert: m[2].trim() } : { label: "", wert: String(z).trim() };
}
const ohneStrich = (z) => z.replace(/^[-•]\s*/, "").trim();

// [quiz: Frage?]  "- Antwort", richtige Antwort mit "*" davor
export const QUIZ = { antworten: 0.3, countdown: [0.38, 0.5, 0.62], aufloesung: 0.74 };
function zeichneQuiz(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const frage = s.titel || "Was meinst du?";
  // Frage oben
  font(ctx, "Black", 66);
  const fz = umbrechen(ctx, frage, B - 160);
  const lh = zh(66, 1.12);
  let y = 250;
  einblenden(ctx, lokal, B / 2, y + 60, () => {
    font(ctx, "Bold", 36); textMitte(ctx, "QUIZ", y - 60, AKZENT());
    font(ctx, "Black", 66); fz.forEach((z, i) => textMitte(ctx, z, y + i * lh, WEISS));
  });
  y += fz.length * lh + 60;
  const antworten = s.zeilen.map((z) => ({ richtig: /^\*/.test(z), text: z.replace(/^[*\-•]\s*/, "").trim() })).slice(0, 4);
  if (!antworten.some((a) => a.richtig) && antworten.length) antworten[0].richtig = true;
  const n = antworten.length;
  const h = n > 3 ? 118 : 140, gap = 26;
  const aufgeloest = f >= QUIZ.aufloesung;
  const ae = klemmen((f - QUIZ.aufloesung) * dauer / 0.3);
  antworten.forEach((a, i) => {
    const ab = auftauchen(i, n, 0.03, QUIZ.antworten);
    const alter = (f - ab) * dauer;
    if (alter <= 0) return;
    const yy = y + i * (h + gap);
    einblenden(ctx, alter, B / 2, yy + h / 2, () => {
      let rand = "rgba(255,255,255,0.25)", fuell = DUNKEL, alpha = 1;
      if (aufgeloest) {
        if (a.richtig) { rand = AKZENT(); fuell = mischen(DUNKEL, AKZENT(), 0.22 * ae); }
        else { rand = mischen("#555", ROT, ae); alpha = 1 - 0.45 * ae; }
      }
      ctx.save(); ctx.globalAlpha *= alpha;
      const puls = aufgeloest && a.richtig ? 1 + 0.04 * Math.sin(klemmen((f - QUIZ.aufloesung) * dauer / 0.35) * Math.PI) : 1;
      ctx.translate(B / 2, yy + h / 2); ctx.scale(puls, puls); ctx.translate(-B / 2, -(yy + h / 2));
      rr(ctx, 80, yy, B - 80, yy + h, 34, fuell, rand, 6);
      kreis(ctx, 80 + 70, yy + h / 2, 38, aufgeloest && a.richtig ? AKZENT() : "rgba(255,255,255,0.12)");
      font(ctx, "Black", 40); ctx.textBaseline = "middle";
      textMitte(ctx, "ABCD"[i], yy + h / 2 + 2, WEISS, 80 + 70);
      let g = 50; font(ctx, "Bold", g);
      if (breite(ctx, a.text) > B - 400) { g = Math.max(34, Math.floor(g * (B - 400) / breite(ctx, a.text))); font(ctx, "Bold", g); }
      text(ctx, a.text, 80 + 135, yy + h / 2 + 2, WEISS);
      if (aufgeloest) {
        if (a.richtig) haken(ctx, B - 80 - 100, yy + h / 2 - 34, 34);
        else kreuz(ctx, B - 80 - 100, yy + h / 2 - 34, 34);
      }
      ctx.textBaseline = "top";
      ctx.restore();
    });
  });
  // Countdown 3 – 2 – 1
  const cy = y + n * (h + gap) + 50;
  QUIZ.countdown.forEach((ab, i) => {
    const alter = (f - ab) * dauer;
    const bis = (i < 2 ? QUIZ.countdown[i + 1] : QUIZ.aufloesung) - ab;
    if (alter < 0 || f >= ab + bis) return;
    const rest = klemmen(1 - (f - ab) / bis);
    ctx.save();
    const sk = easeBack(alter / 0.25);
    ctx.translate(B / 2, cy + 55); ctx.scale(sk, sk); ctx.translate(-B / 2, -(cy + 55));
    kreis(ctx, B / 2, cy + 55, 55, "rgba(0,0,0,0.35)");
    ctx.beginPath(); ctx.arc(B / 2, cy + 55, 55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rest);
    ctx.strokeStyle = AKZENT(); ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.stroke();
    font(ctx, "Black", 64); ctx.textBaseline = "middle"; textMitte(ctx, String(3 - i), cy + 58, WEISS); ctx.textBaseline = "top";
    ctx.restore();
  });
}

// Farben mischen (#rrggbb)
function mischen(a, b, t) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * klemmen(t)).toString(16).padStart(2, "0")).join("");
}

// [checkliste: Titel]  "- Punkt" – Kästchen werden nacheinander abgehakt
function zeichneCheckliste(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const punkte = s.zeilen.map(ohneStrich).slice(0, 6);
  const x0 = 90, x1 = B - 90;
  font(ctx, "Bold", 48);
  const bloecke = punkte.map((p) => umbrechen(ctx, p, x1 - x0 - 200));
  const zl = zh(48, 1.12);
  const inhalt = bloecke.reduce((a, b) => a + b.length * zl + 56, 0);
  const hoehe = 190 + inhalt + 30;
  const y0 = Math.max(230, (1330 - hoehe) / 2 + 60);
  // Klemmbrett
  einblenden(ctx, lokal, B / 2, y0 + hoehe / 2, () => {
    rr(ctx, x0, y0, x1, y0 + hoehe, 36, "#f4f1ea");
    rr(ctx, B / 2 - 120, y0 - 34, B / 2 + 120, y0 + 30, 18, "#8d939f");
    rr(ctx, B / 2 - 60, y0 - 50, B / 2 + 60, y0 - 14, 14, null, "#8d939f", 8);
    font(ctx, "Black", 52);
    textMitte(ctx, (s.titel || "Checkliste").toUpperCase(), y0 + 70, "#1c1f27", B / 2, x1 - x0 - 80);
    ctx.fillStyle = AKZENT(); ctx.fillRect(B / 2 - 60, y0 + 140, 120, 8);
  });
  let y = y0 + 190;
  bloecke.forEach((block, i) => {
    const ab = auftauchen(i, bloecke.length, 0.05, 0.8);
    const alter = (f - ab) * dauer;
    const yy = y;
    y += block.length * zl + 56;
    if (alter <= 0) return;
    einblenden(ctx, alter, x0 + 90, yy + 30, () => {
      rr(ctx, x0 + 50, yy - 4, x0 + 118, yy + 64, 14, "#ffffff", "#1c1f27", 5);
      // Haken wird gezeichnet
      const h = klemmen((alter - 0.35) / 0.25);
      if (h > 0) {
        ctx.beginPath();
        const p1 = [x0 + 64, yy + 30], p2 = [x0 + 82, yy + 50], p3 = [x0 + 112, yy + 4];
        ctx.moveTo(...p1);
        if (h < 0.4) ctx.lineTo(p1[0] + (p2[0] - p1[0]) * h / 0.4, p1[1] + (p2[1] - p1[1]) * h / 0.4);
        else { ctx.lineTo(...p2); const k = (h - 0.4) / 0.6; ctx.lineTo(p2[0] + (p3[0] - p2[0]) * k, p2[1] + (p3[1] - p2[1]) * k); }
        ctx.strokeStyle = AKZENT(); ctx.lineWidth = 12; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
      }
      font(ctx, "Bold", 48);
      block.forEach((z, j) => text(ctx, z, x0 + 150, yy + j * zl, "#1c1f27"));
    });
  });
}

// [diagramm: Titel]  "Label: 120 €" – Balken wachsen, der größte in Markenfarbe; "= Text" darunter
function zeichneDiagramm(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const zusatz = s.zeilen.filter((z) => z.startsWith("="));
  const daten = s.zeilen.filter((z) => !z.startsWith("=")).slice(0, 6).map((z) => {
    const { label, wert } = labelWert(z);
    const zahl = zahlLesen(wert);
    return { label: label || wert, wert, zahl };
  });
  const max = Math.max(...daten.map((d) => (d.zahl ? d.zahl.wert : 0)), 1);
  if (s.titel) einblenden(ctx, lokal, B / 2, 300, () => { font(ctx, "Black", 58); textMitte(ctx, s.titel.toUpperCase(), 270, WEISS); });
  const x0 = 90, x1 = B - 90;
  const n = daten.length;
  const zeile = Math.min(170, 820 / Math.max(n, 1));
  const balkenH = Math.min(70, zeile * 0.42);
  let y = 420;
  daten.forEach((d, i) => {
    const ab = auftauchen(i, n, 0.03, 0.55);
    const alter = (f - ab) * dauer;
    const yy = y + i * zeile;
    if (alter <= 0) return;
    const p = easeOut(alter / 0.9);
    const istMax = d.zahl && d.zahl.wert === max;
    ctx.save();
    ctx.globalAlpha *= klemmen(alter / 0.2);
    font(ctx, "Bold", 40); text(ctx, d.label, x0, yy, HELLGRAU);
    const by = yy + 58;
    rr(ctx, x0, by, x1, by + balkenH, balkenH / 2, "rgba(255,255,255,0.07)");
    const w = Math.max(balkenH, (x1 - x0 - 230) * (d.zahl ? d.zahl.wert / max : 0.5) * p);
    rr(ctx, x0, by, x0 + w, by + balkenH, balkenH / 2, istMax ? AKZENT() : mischen("#3a3f4c", AKZENT(), 0.35));
    font(ctx, "Black", 46);
    const wt = d.zahl ? zahlFormat(d.zahl, d.zahl.wert * p) : d.wert;
    ctx.textBaseline = "middle"; text(ctx, wt, x0 + w + 24, by + balkenH / 2 + 2, WEISS); ctx.textBaseline = "top";
    ctx.restore();
  });
  zusatz.forEach((z, i) => {
    const alter = (f - 0.65) * dauer - i * 0.2;
    const yy = y + n * zeile + 30 + i * 70;
    if (alter > 0) einblenden(ctx, alter, B / 2, yy + 25, () => { font(ctx, "ExtraBold", 50); textMitte(ctx, z.replace(/^=\s*/, ""), yy, AKZENT()); });
  });
}

// [bon: Laden]  "Posten: 3,90 €" – Kassenbon läuft heraus, Summe wird automatisch berechnet; "= Text" unten
export const BON_SUMME = 0.72;
function zeichneBon(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const zusatz = s.zeilen.filter((z) => z.startsWith("=")).map((z) => z.replace(/^=\s*/, ""));
  const posten = s.zeilen.filter((z) => !z.startsWith("=")).slice(0, 8).map((z) => {
    const m = z.match(/^(.*?)[:\s]+(-?\d[\d.]*(?:,\d+)?\s*€?)$/);
    return m ? { name: m[1].trim(), preis: m[2].trim(), zahl: zahlLesen(m[2]) } : { name: z, preis: "", zahl: null };
  });
  const summe = posten.reduce((a, p) => a + (p.zahl ? p.zahl.wert : 0), 0);
  const x0 = 200, x1 = B - 200;
  const zl = 62;
  const hoehe = 230 + posten.length * zl + 170 + (zusatz.length ? 40 : 0);
  const y0 = 230;
  // Bon fährt von oben aus dem „Drucker“
  const raus = easeOut(lokal / 0.6);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y0 - 20, B, H); ctx.clip();
  ctx.translate(0, -(1 - raus) * hoehe * 0.6);
  // Papier mit Zickzack-Kante unten
  ctx.fillStyle = "#fbfaf6";
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + hoehe);
  for (let x = x1; x > x0; x -= 30) { ctx.lineTo(x - 15, y0 + hoehe + 18); ctx.lineTo(x - 30, y0 + hoehe); }
  ctx.closePath(); ctx.fill();
  font(ctx, "Black", 46); textMitte(ctx, (s.titel || "Kassenbon").toUpperCase(), y0 + 50, "#1c1f27", B / 2, x1 - x0 - 60);
  font(ctx, "Medium", 28); textMitte(ctx, "Beleg · Danke für Ihren Einkauf", y0 + 112, "#8a8f9c");
  const strich = (yy) => { ctx.setLineDash([10, 8]); ctx.strokeStyle = "#b9bdc7"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0 + 30, yy); ctx.lineTo(x1 - 30, yy); ctx.stroke(); ctx.setLineDash([]); };
  strich(y0 + 175);
  posten.forEach((p, i) => {
    const ab = auftauchen(i, posten.length, 0.08, BON_SUMME - 0.12);
    if (f < ab) return;
    const yy = y0 + 205 + i * zl;
    ctx.save(); ctx.globalAlpha *= klemmen((f - ab) * dauer / 0.15);
    font(ctx, "Medium", 38);
    let name = p.name;
    while (breite(ctx, name) > x1 - x0 - 260 && name.length > 3) name = name.slice(0, -2) + "…";
    text(ctx, name, x0 + 40, yy, "#1c1f27");
    font(ctx, "Bold", 38); text(ctx, p.preis, x1 - 40 - breite(ctx, p.preis), yy, "#1c1f27");
    ctx.restore();
  });
  const sy = y0 + 205 + posten.length * zl + 20;
  if (f >= BON_SUMME - 0.04) {
    strich(sy);
    const p = easeOut((f - BON_SUMME) * dauer / 0.8);
    const fmt = (w) => w.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
    font(ctx, "Black", 54);
    text(ctx, "SUMME", x0 + 40, sy + 30, "#1c1f27");
    const st = fmt(summe * Math.max(0, p));
    text(ctx, st, x1 - 40 - breite(ctx, st), sy + 30, f >= BON_SUMME ? ROT : "#1c1f27");
    if (zusatz.length && p >= 1) {
      ctx.save(); ctx.globalAlpha *= klemmen(((f - BON_SUMME) * dauer - 0.9) / 0.3);
      font(ctx, "Bold", 34); textMitte(ctx, zusatz[0], sy + 112, "#8a5a00");
      ctx.restore();
    }
  }
  ctx.restore();
  // Drucker-Schlitz
  rr(ctx, x0 - 50, y0 - 40, x1 + 50, y0 + 8, 24, "#2a2e38");
  rr(ctx, x0 - 10, y0 - 12, x1 + 10, y0 - 2, 5, "#000");
}

// [webseite: Seitenname]  1. Zeile = Adresse, "Feld: …" = Eingabefeld, "! Knopf", "Warnung: …" = roter Hinweis auf die Adresse
export const WEB_WARNUNG = 0.55;
function zeichneWebseite(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  const zeilen = s.zeilen.slice();
  const url = (zeilen.shift() || "beispiel.example").replace(/^url:\s*/i, "");
  const warnung = zeilen.find((z) => /^warnung:/i.test(z));
  const inhalt = zeilen.filter((z) => !/^warnung:/i.test(z));
  // Adressleiste
  rr(ctx, sx0 + 24, sy0 + 10, sx1 - 24, sy0 + 86, 26, "#2a2d36");
  font(ctx, "Medium", 30);
  ctx.textBaseline = "middle";
  let u = url; while (breite(ctx, u) > sx1 - sx0 - 150 && u.length > 4) u = u.slice(0, -2) + "…";
  const uy = sy0 + 49;
  // Schloss
  rr(ctx, sx0 + 50, uy - 6, sx0 + 72, uy + 14, 4, HELLGRAU);
  ctx.beginPath(); ctx.arc(sx0 + 61, uy - 6, 8, Math.PI, 0); ctx.strokeStyle = HELLGRAU; ctx.lineWidth = 4; ctx.stroke();
  text(ctx, u, sx0 + 90, uy + 2, HELLGRAU);
  ctx.textBaseline = "top";
  const warnAb = warnung ? WEB_WARNUNG : 2;
  const wa = klemmen((f - warnAb) * dauer / 0.3);
  if (wa > 0) {
    ctx.save(); ctx.globalAlpha *= wa;
    rr(ctx, sx0 + 20, sy0 + 6, sx1 - 20, sy0 + 90, 30, null, ROT, 7);
    ctx.restore();
  }
  // Seite
  const py = sy0 + 110;
  rr(ctx, sx0 + 10, py, sx1 - 10, py + 120, 0, "#1d4fd8");
  font(ctx, "Black", 44); ctx.textBaseline = "middle";
  textMitte(ctx, s.titel || "Login", py + 62, WEISS, (sx0 + sx1) / 2);
  ctx.textBaseline = "top";
  rr(ctx, sx0 + 10, py + 120, sx1 - 10, sy1 - 10, 0, "#f3f4f7");
  let y = py + 170;
  const n = inhalt.length;
  inhalt.forEach((z, i) => {
    const ab = auftauchen(i, n, 0.05, 0.45);
    const alter = (f - ab) * dauer;
    if (alter <= 0) return;
    const yy = y;
    const feld = z.match(/^feld:\s*(.*)$/i);
    const knopf = z.startsWith("!");
    if (feld) {
      einblenden(ctx, alter, (sx0 + sx1) / 2, yy + 45, () => {
        rr(ctx, sx0 + 50, yy, sx1 - 50, yy + 92, 18, WEISS, "#c5c9d3", 3);
        font(ctx, "Medium", 34); ctx.textBaseline = "middle"; text(ctx, feld[1], sx0 + 80, yy + 47, "#8a8f9c"); ctx.textBaseline = "top";
      });
      y += 120;
    } else if (knopf) {
      einblenden(ctx, alter, (sx0 + sx1) / 2, yy + 45, () => {
        rr(ctx, sx0 + 50, yy, sx1 - 50, yy + 96, 48, "#1d4fd8");
        font(ctx, "Black", 40); ctx.textBaseline = "middle"; textMitte(ctx, z.replace(/^!\s*/, ""), yy + 50, WEISS, (sx0 + sx1) / 2); ctx.textBaseline = "top";
      });
      y += 130;
    } else {
      const erste = i === 0;
      font(ctx, erste ? "Black" : "Medium", erste ? 46 : 34);
      const zz = umbrechen(ctx, z, sx1 - sx0 - 110);
      const lh = zh(erste ? 46 : 34, 1.15);
      einblenden(ctx, alter, (sx0 + sx1) / 2, yy + 20, () => {
        font(ctx, erste ? "Black" : "Medium", erste ? 46 : 34);
        zz.forEach((t, j) => text(ctx, t, sx0 + 55, yy + j * lh, erste ? "#11131a" : "#3b3f4a"));
      });
      y += zz.length * lh + 34;
    }
  });
  // roter Hinweis zur Adresse
  if (warnung && wa > 0) {
    const t = warnung.replace(/^warnung:\s*/i, "");
    einblenden(ctx, (f - warnAb) * dauer, B / 2, sy0 + 170, () => {
      font(ctx, "Black", 40);
      const w = breite(ctx, t) + 80;
      rr(ctx, B / 2 - w / 2, sy0 + 120, B / 2 + w / 2, sy0 + 210, 26, ROT);
      ctx.beginPath(); ctx.moveTo(B / 2 - 20, sy0 + 122); ctx.lineTo(B / 2, sy0 + 96); ctx.lineTo(B / 2 + 20, sy0 + 122); ctx.fillStyle = ROT; ctx.fill();
      ctx.textBaseline = "middle"; textMitte(ctx, t, sy0 + 167, WEISS); ctx.textBaseline = "top";
    });
  }
}

// [kalender: Titel]  "60 € pro Monat", optional "12 Monate", "= Text" – Monate blättern, Summe wächst
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export const KAL = { von: 0.12, bis: 0.72 };
function kalenderDaten(s) {
  const zusatz = s.zeilen.filter((z) => z.startsWith("=")).map((z) => z.replace(/^=\s*/, ""));
  const rest = s.zeilen.filter((z) => !z.startsWith("="));
  const mz = rest.find((z) => /monate?\b/i.test(z) && !/pro\s+monat/i.test(z));
  const monate = Math.max(1, Math.min(36, mz ? parseInt(mz, 10) || 12 : 12));
  const betragZeile = rest.find((z) => z !== mz) || "50 € pro Monat";
  return { zusatz, monate, betragZeile, zahl: zahlLesen(betragZeile.replace(/\s*pro\s+monat.*$/i, "").replace(/\s*\/\s*monat.*$/i, "")) };
}
function zeichneKalender(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const k = kalenderDaten(s);
  if (s.titel) einblenden(ctx, lokal, B / 2, 280, () => { font(ctx, "Black", 58); textMitte(ctx, s.titel.toUpperCase(), 250, WEISS); });
  const fort = klemmen((f - KAL.von) / (KAL.bis - KAL.von));
  const stand = Math.min(k.monate, Math.floor(fort * k.monate + 1e-6));
  const nr = Math.max(0, Math.min(k.monate - 1, stand === 0 ? 0 : stand - 1));
  // Blatt-Umschlag-Animation
  const proMonat = (KAL.bis - KAL.von) / k.monate;
  const imBlatt = fort >= 1 ? 1 : klemmen(((f - KAL.von) % proMonat) / proMonat / 0.5);
  const x0 = 300, x1 = B - 300, y0 = 360, y1 = 760;
  einblenden(ctx, lokal, B / 2, (y0 + y1) / 2, () => {
    rr(ctx, x0, y0, x1, y1, 36, "#fbfaf6");
    ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 36); ctx.clip();
    ctx.fillStyle = AKZENT(); ctx.fillRect(x0, y0, x1 - x0, 120);
    ctx.restore();
    for (const rx of [x0 + 110, x1 - 110]) { rr(ctx, rx - 14, y0 - 34, rx + 14, y0 + 30, 14, "#8d939f"); }
    const sk = stand > 0 && fort < 1 ? 0.6 + 0.4 * easeOut(imBlatt) : 1;
    ctx.save(); ctx.translate(B / 2, y0 + 60); ctx.scale(1, sk); ctx.translate(-B / 2, -(y0 + 60));
    font(ctx, "Black", 54); ctx.textBaseline = "middle";
    textMitte(ctx, MONATE[nr % 12].toUpperCase(), y0 + 62, WEISS);
    ctx.restore();
    ctx.save(); ctx.translate(B / 2, y0 + 228); ctx.scale(1, sk); ctx.translate(-B / 2, -(y0 + 228));
    font(ctx, "Black", 150); textMitte(ctx, String(nr + 1), y0 + 232, "#1c1f27");
    ctx.restore();
    font(ctx, "Bold", 34); textMitte(ctx, nr === 0 ? "Monat" : "Monate", y0 + 355, "#8a8f9c");
    ctx.textBaseline = "top";
  });
  // Summe
  const z = k.zahl;
  const summe = z ? z.wert * stand : 0;
  const huepf = fort >= 1 ? 1 + 0.1 * Math.max(0, 1 - ((f - KAL.bis) * dauer) / 0.3) : 1;
  ctx.save();
  ctx.globalAlpha *= klemmen(lokal / 0.4);
  font(ctx, "Bold", 40); textMitte(ctx, k.betragZeile, 820, HELLGRAU);
  ctx.translate(B / 2, 960); ctx.scale(huepf, huepf); ctx.translate(-B / 2, -960);
  let g = 150; font(ctx, "Black", g);
  const endText = z ? zahlFormat({ ...z, nachkomma: 0 }, z.wert * k.monate) : "";
  if (breite(ctx, endText) > B - 140) { g = Math.floor(g * (B - 140) / breite(ctx, endText)); font(ctx, "Black", g); }
  textMitte(ctx, z ? zahlFormat({ ...z, nachkomma: 0 }, summe) : "", 960 - g * 0.55, AKZENT());
  ctx.restore();
  k.zusatz.forEach((zz, i) => {
    const alter = (f - KAL.bis) * dauer - 0.4 - i * 0.2;
    if (alter > 0) einblenden(ctx, alter, B / 2, 1140 + i * 66, () => { font(ctx, "Bold", 46); textMitte(ctx, zz, 1120 + i * 66, WEISS); });
  });
}

// [kommentar: Frage an die Zuschauer]  – Kommentar-Aufruf vor dem Schluss
function zeichneKommentar(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const frage = s.titel || s.zeilen.join(" ") || "Was meinst du?";
  // Sprechblase mit Kommentar-Symbol
  const sk = easeBack(lokal / 0.45) * (1 + 0.04 * Math.sin(lokal * 4) * klemmen(lokal - 0.5));
  ctx.save(); ctx.translate(B / 2, 380); ctx.scale(sk, sk); ctx.translate(-B / 2, -380);
  rr(ctx, B / 2 - 110, 300, B / 2 + 110, 470, 60, AKZENT());
  ctx.beginPath(); ctx.moveTo(B / 2 - 40, 465); ctx.lineTo(B / 2 - 75, 520); ctx.lineTo(B / 2 + 5, 468); ctx.fillStyle = AKZENT(); ctx.fill();
  for (const dx of [-55, 0, 55]) kreis(ctx, B / 2 + dx, 385, 17, WEISS);
  ctx.restore();
  // Frage
  font(ctx, "Black", 74);
  const zz = umbrechen(ctx, frage, B - 170);
  const lh = zh(74, 1.12);
  zz.forEach((z, i) => {
    const alter = lokal - 0.3 - i * 0.12;
    const yy = 600 + i * lh;
    if (alter > 0) einblenden(ctx, alter, B / 2, yy + lh / 2, () => { font(ctx, "Black", 74); textMitte(ctx, z, yy, WEISS); });
  });
  // Kommentarfeld mit Tipp-Animation
  const fy = 620 + zz.length * lh + 60;
  const alter = lokal - 0.9;
  if (alter > 0) {
    einblenden(ctx, alter, B / 2, fy + 50, () => {
      rr(ctx, 110, fy, B - 110, fy + 104, 52, "rgba(255,255,255,0.1)", "rgba(255,255,255,0.25)", 3);
      font(ctx, "Medium", 38); ctx.textBaseline = "middle";
      const vorlage = "Schreib's in die Kommentare";
      const n = Math.min(vorlage.length, Math.floor(alter * 22));
      text(ctx, vorlage.slice(0, n) + (Math.floor(lokal * 2.5) % 2 ? "|" : ""), 160, fy + 54, HELLGRAU);
      ctx.textBaseline = "top";
    });
    // Pfeil nach unten (zur Kommentar-Leiste)
    ctx.save(); ctx.globalAlpha *= klemmen((alter - 0.6) / 0.3);
    font(ctx, "Black", 80); textMitte(ctx, "↓", fy + 130 + Math.sin(lokal * 5) * 10, AKZENT());
    ctx.restore();
  }
}

// ============================================================ Neue Bausteine (Dez. 2026)
const ROT_HELL = "#ff6b6b";

// Text kürzen, bis er passt (mit …)
function kuerzen(ctx, t, maxB) {
  if (breite(ctx, t) <= maxB) return t;
  while (t.length > 3 && breite(ctx, t + "…") > maxB) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}
function zeileMitPrefix(zeilen, prefix) {
  const z = zeilen.find((x) => x.toLowerCase().startsWith(prefix + ":"));
  return z ? z.slice(prefix.length + 1).trim() : "";
}
function warnBanner(ctx, t, y, alter, x0 = 90, x1 = B - 90) {
  if (!t || alter <= 0) return;
  einblenden(ctx, alter, B / 2, y + 50, () => {
    font(ctx, "Black", 42);
    const z = umbrechen(ctx, t, x1 - x0 - 150);
    const h = 40 + z.length * zh(42, 1.1);
    rr(ctx, x0, y, x1, y + h, 30, ROT);
    warnsymbol(ctx, x0 + 24, y + h / 2 - 34, 66, WEISS, ROT);
    z.forEach((zz, i) => text(ctx, zz, x0 + 110, y + 20 + i * zh(42, 1.1), WEISS, x1 - x0 - 140));
  });
}

// ---------- [konto: Meine Bank]  Banking-App, Abbuchungen erscheinen, Kontostand fällt
//   Kontostand: 1.240,00 €
//   - Streaming Plus: 39,90 €        (- = Abbuchung, + = Gutschrift)
//   = Wohin ist mein Geld?
export const KONTO = { von: 0.12, bis: 0.75 };
function kontoLesen(s) {
  let start = null, fazit = "";
  const buchungen = [];
  for (const z of s.zeilen) {
    let m = z.match(/^kontostand\s*:\s*(.+)$/i);
    if (m) { start = zahlLesen(m[1]); continue; }
    if (z.startsWith("=")) { fazit = z.slice(1).trim(); continue; }
    m = z.match(/^([-+•])?\s*(.*?)\s*[:|]\s*([-+−]?\s*\d[\d.]*(?:,\d+)?\s*(?:€|EUR|Euro)?)\s*$/i);
    if (m) {
      const plus = m[1] === "+" || /^\s*\+/.test(m[3]);
      const roh = m[3].replace(/^[-+−\s]+/, "");
      const b = zahlLesen(roh);
      buchungen.push({ name: m[2], betrag: b ? b.wert : 0, plus, roh: (plus ? "+" : "−") + roh + (/€|eur/i.test(roh) ? "" : " €") });
    }
  }
  return { start: start || { vor: "", nach: " €", wert: 0, nachkomma: 2 }, buchungen: buchungen.slice(0, fazit ? 4 : 5), fazit };
}
function zeichneKonto(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  const { start, buchungen, fazit } = kontoLesen(s);
  const n = buchungen.length, sp = KONTO.bis - KONTO.von;
  font(ctx, "Black", 36); text(ctx, s.titel || "Mein Konto", sx0 + 40, sy0 + 6, WEISS, sx1 - sx0 - 80);
  const ky = sy0 + 70;
  rr(ctx, sx0 + 24, ky, sx1 - 24, ky + 230, 34, "#1f2a44");
  font(ctx, "Medium", 28); text(ctx, "Kontostand", sx0 + 60, ky + 34, HELLGRAU);
  const sn = sichtbar(n, f, KONTO.von, sp);
  let stand = start.wert, letzteAlter = 9;
  for (let i = 0; i < sn; i++) {
    const alter = (f - auftauchen(i, n, KONTO.von, sp)) * dauer;
    stand += (buchungen[i].plus ? 1 : -1) * buchungen[i].betrag * easeOut((alter - 0.15) / 0.5);
    letzteAlter = alter;
  }
  const gefallen = stand < start.wert - 0.005;
  const wackel = letzteAlter < 0.5 ? Math.sin(letzteAlter * 60) * 6 * (0.5 - letzteAlter) * 2 : 0;
  font(ctx, "Black", 78);
  text(ctx, zahlFormat(start, stand), sx0 + 60 + wackel, ky + 78, gefallen ? ROT_HELL : WEISS, sx1 - sx0 - 120);
  font(ctx, "Medium", 26); text(ctx, "DE•• •••• •••• 4417", sx0 + 60, ky + 178, GRAU);
  font(ctx, "Bold", 32); text(ctx, "Umsätze", sx0 + 40, ky + 268, WEISS);
  let y = ky + 326;
  for (let i = 0; i < sn; i++) {
    const b = buchungen[i];
    const alter = (f - auftauchen(i, n, KONTO.von, sp)) * dauer;
    const yy = y;
    einblenden(ctx, alter, B / 2, yy + 50, () => {
      rr(ctx, sx0 + 24, yy, sx1 - 24, yy + 100, 24, "#22242d", b.plus ? null : `rgba(230,57,70,${0.8 * klemmen(1 - alter / 1.2)})`, 4);
      kreis(ctx, sx0 + 82, yy + 50, 30, b.plus ? "rgba(46,196,120,.22)" : "rgba(230,57,70,.22)");
      ctx.textBaseline = "middle";
      font(ctx, "Black", 38); textMitte(ctx, b.plus ? "+" : "−", yy + 50, b.plus ? GRUEN : ROT_HELL, sx0 + 82, 50);
      font(ctx, "Bold", 30);
      const pw = breite(ctx, b.roh);
      text(ctx, kuerzen(ctx, b.name, sx1 - sx0 - 200 - pw), sx0 + 130, yy + 50, WEISS);
      text(ctx, b.roh, sx1 - 50 - pw, yy + 50, b.plus ? GRUEN : ROT_HELL);
      ctx.textBaseline = "top";
    });
    y += 114;
  }
  if (fazit && f > KONTO.bis) einblenden(ctx, (f - KONTO.bis) * dauer, B / 2, sy1 - 80, () => {
    font(ctx, "Black", 44); textMitte(ctx, fazit, sy1 - 104, ROT_HELL, B / 2, sx1 - sx0 - 60);
  });
}

// ---------- [bewertungen: Shopname]  Fake-Bewertungen, die verdächtig gleich klingen
//   5: Super Shop, schnelle Lieferung!
//   Warnung: Alle am selben Tag geschrieben!
export const BEW = { von: 0.08, bis: 0.5, warnung: 0.6 };
const BEW_NAMEN = ["Max M.", "Lisa K.", "Tom R.", "Anna S.", "Jan P."];
function sternPfad(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const w = -Math.PI / 2 + (i * Math.PI) / 5, rr_ = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(w) * rr_, cy + Math.sin(w) * rr_);
  }
  ctx.closePath();
}
function sterne(ctx, x, cy, r, n) {
  for (let i = 0; i < 5; i++) { sternPfad(ctx, x + r + i * r * 2.3, cy, r); ctx.fillStyle = i < n ? "#f5c542" : "#4a4e5a"; ctx.fill(); }
}
function zeichneBewertungen(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const warnung = zeileMitPrefix(s.zeilen, "warnung");
  const liste = s.zeilen.filter((z) => !/^warnung:/i.test(z)).slice(0, 4).map((z) => {
    const m = z.match(/^([1-5])\s*[:|]\s*(.*)$/);
    return m ? { n: +m[1], t: m[2] } : { n: 5, t: z.replace(/^[-•]\s*/, "") };
  });
  const schnitt = liste.length ? liste.reduce((a, b) => a + b.n, 0) / liste.length : 5;
  einblenden(ctx, lokal, B / 2, 330, () => {
    font(ctx, "Black", 54); textMitte(ctx, (s.titel || "Bewertungen").toUpperCase(), 270, WEISS);
    font(ctx, "Black", 44); const st = schnitt.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const w = breite(ctx, st) + 20 + 5 * 2.3 * 22;
    text(ctx, st, B / 2 - w / 2, 350, WEISS); sterne(ctx, B / 2 - w / 2 + breite(ctx, st) + 20, 374, 22, Math.round(schnitt));
  });
  const n = liste.length, warnAlter = warnung ? (f - BEW.warnung) * dauer : -1;
  liste.forEach((b, i) => {
    const alter = (f - auftauchen(i, n, BEW.von, BEW.bis - BEW.von)) * dauer;
    if (alter <= 0) return;
    const y = 450 + i * 196;
    einblenden(ctx, alter, B / 2, y + 90, () => {
      rr(ctx, 90, y, B - 90, y + 178, 30, DUNKEL, warnAlter > 0 ? ROT : "#2c2f3a", warnAlter > 0 ? 6 : 3);
      kreis(ctx, 150, y + 58, 34, ["#5865f2", "#2ec478", "#e67e22", "#9b59b6", "#16a085"][i % 5]);
      ctx.textBaseline = "middle";
      font(ctx, "Black", 32); textMitte(ctx, BEW_NAMEN[i % 5][0], y + 59, WEISS, 150, 60);
      font(ctx, "Bold", 32); text(ctx, BEW_NAMEN[i % 5], 205, y + 40, WEISS);
      sterne(ctx, 205, y + 80, 15, b.n);
      font(ctx, "Medium", 28); const d = "vor 1 Tag"; text(ctx, d, B - 120 - breite(ctx, d), y + 40, warnAlter > 0 ? ROT_HELL : GRAU);
      ctx.textBaseline = "top";
      font(ctx, "Medium", 32); text(ctx, kuerzen(ctx, "„" + b.t + "“", B - 260), 120, y + 116, HELLGRAU);
    });
  });
  warnBanner(ctx, warnung, 450 + n * 196 + 6, warnAlter);
}

// ---------- [suche: Suchbegriff]  Suche tippt sich selbst, die Anzeige ist die Falle
//   ! kfz-steuer-online.example | KFZ-Steuer jetzt online bezahlen   (! = Anzeige)
//   zoll.de | Kfz-Steuer – Zoll online
//   Warnung: Die Anzeige ist die Falle!
export const SUCHE = { tippen: 0.25, ergebnisse: 0.3, warnung: 0.66 };
function zeichneSuche(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  const begriff = s.titel || "suchbegriff";
  const warnung = zeileMitPrefix(s.zeilen, "warnung");
  const treffer = s.zeilen.filter((z) => !/^warnung:/i.test(z)).slice(0, 4).map((z) => {
    const anzeige = z.startsWith("!");
    const [url, titel] = z.replace(/^!\s*/, "").split(/\s*\|\s*/);
    return { anzeige, url: url || "", titel: titel || url || "" };
  });
  // Logo-freier Suchkopf
  font(ctx, "Black", 54); textMitte(ctx, "Suche", sy0 + 20, WEISS);
  const by = sy0 + 110;
  rr(ctx, sx0 + 30, by, sx1 - 30, by + 92, 46, "#2a2d36", "#4a4e5a", 3);
  kreis(ctx, sx0 + 86, by + 42, 17, null, HELLGRAU, 5);
  ctx.strokeStyle = HELLGRAU; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(sx0 + 98, by + 54); ctx.lineTo(sx0 + 112, by + 68); ctx.stroke();
  const nz = Math.min(begriff.length, Math.floor(begriff.length * klemmen(f / SUCHE.tippen)));
  font(ctx, "Medium", 36); ctx.textBaseline = "middle";
  text(ctx, begriff.slice(0, nz) + (f < SUCHE.ergebnisse && Math.floor(lokal * 2.5) % 2 ? "|" : ""), sx0 + 136, by + 47, WEISS, sx1 - sx0 - 200);
  ctx.textBaseline = "top";
  const warnAlter = warnung ? (f - SUCHE.warnung) * dauer : -1;
  let y = by + 140;
  treffer.forEach((t, i) => {
    const alter = (f - SUCHE.ergebnisse - i * 0.04) * dauer;
    font(ctx, "Bold", 36);
    const tz = umbrechen(ctx, t.titel, sx1 - sx0 - 100).slice(0, 2);
    const h = 74 + tz.length * zh(36, 1.15) + 24;
    const yy = y;
    if (alter > 0) einblenden(ctx, alter, B / 2, yy + h / 2, () => {
      const falle = t.anzeige && warnAlter > 0;
      rr(ctx, sx0 + 24, yy, sx1 - 24, yy + h, 22, falle ? "rgba(230,57,70,.14)" : "#1b1d24", falle ? ROT : null, 6);
      let x = sx0 + 50;
      if (t.anzeige) { font(ctx, "Black", 26); text(ctx, "Gesponsert", x, yy + 22, WEISS); x += breite(ctx, "Gesponsert") + 16; }
      font(ctx, "Medium", 28); text(ctx, kuerzen(ctx, t.url, sx1 - 50 - x), x, yy + 24, "#9aa0a6");
      font(ctx, "Bold", 36);
      tz.forEach((z, k) => text(ctx, z, sx0 + 50, yy + 70 + k * zh(36, 1.15), "#8ab4f8"));
    });
    y += h + 18;
  });
  if (warnung && warnAlter > 0) {
    einblenden(ctx, warnAlter, B / 2, sy1 - 90, () => { font(ctx, "Black", 40); textMitte(ctx, warnung, sy1 - 110, ROT_HELL, B / 2, sx1 - sx0 - 60); });
  }
}

// ---------- [kianruf: Mama]  Anruf mit KI-Stimme, wird entlarvt
//   „Ich hatte einen Unfall, ich brauche Geld!“
//   Warnung: Das ist eine KI-Stimme!
export const KIANRUF = { abheben: 0.16, warnung: 0.66 };
function zeichneKianruf(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  const name = s.titel || "Mama";
  const warnung = zeileMitPrefix(s.zeilen, "warnung");
  const saetze = s.zeilen.filter((z) => !/^warnung:/i.test(z)).slice(0, 2);
  const ab = f >= KIANRUF.abheben, entlarvt = warnung && f >= KIANRUF.warnung;
  font(ctx, "Black", 66); textMitte(ctx, name, sy0 + 40, WEISS);
  font(ctx, "Medium", 34);
  const sek = Math.max(0, Math.floor(lokal - KIANRUF.abheben * dauer));
  textMitte(ctx, ab ? `00:${String(sek).padStart(2, "0")}` : "ruft an …", sy0 + 130, HELLGRAU);
  // Profilbild mit pulsierenden Ringen
  const cy = sy0 + 330;
  if (!ab) for (let r = 0; r < 2; r++) { const p = (lokal * 0.9 + r * 0.5) % 1; kreis(ctx, B / 2, cy, 100 + p * 70, null, `rgba(255,255,255,${0.35 * (1 - p)})`, 4); }
  kreis(ctx, B / 2, cy, 100, entlarvt ? "#5a1d22" : "#3a3f4d");
  ctx.textBaseline = "middle"; font(ctx, "Black", 90); textMitte(ctx, name[0].toUpperCase(), cy + 4, WEISS); ctx.textBaseline = "top";
  // Wellenform der Stimme
  if (ab) {
    const wy = cy + 200, n = 26, x0 = sx0 + 70, w = (sx1 - sx0 - 140) / n;
    for (let i = 0; i < n; i++) {
      const a = (0.25 + 0.75 * Math.abs(Math.sin(lokal * 7 + i * 0.9) * Math.sin(lokal * 3.1 + i * 0.37))) * (entlarvt ? 0.6 : 1);
      const h = 14 + a * 110;
      rr(ctx, x0 + i * w + 4, wy - h / 2, x0 + (i + 1) * w - 4, wy + h / 2, 6, entlarvt ? ROT : GRUEN);
    }
    let y = wy + 110;
    saetze.forEach((t, i) => {
      const alter = (f - auftauchen(i, saetze.length, KIANRUF.abheben + 0.04, KIANRUF.warnung - KIANRUF.abheben - 0.06)) * dauer;
      if (alter <= 0) return;
      font(ctx, "Medium", 34);
      const z = umbrechen(ctx, t, sx1 - sx0 - 120).slice(0, 3);
      const h = 40 + z.length * zh(34, 1.15), yy = y;
      einblenden(ctx, alter, B / 2, yy + h / 2, () => {
        rr(ctx, sx0 + 30, yy, sx1 - 30, yy + h, 28, "#2a2d36");
        font(ctx, "Medium", 34); z.forEach((zz, k) => text(ctx, zz, sx0 + 60, yy + 20 + k * zh(34, 1.15), WEISS));
      });
      y += h + 16;
    });
  }
  if (!entlarvt) kreis(ctx, B / 2, sy1 - 90, 52, ROT);   // Auflegen-Knopf
  else {
    const a = (f - KIANRUF.warnung) * dauer;
    stempel(ctx, B / 2, cy - 20, a, 0.62, ["KI-STIMME", "ERKANNT"], ROT);
    warnBanner(ctx, warnung, sy1 - 180, a - 0.5, sx0 + 24, sx1 - 24);
  }
}

// ---------- [eilmeldung: Schlagzeile]  rotes Nachrichten-Laufband
//   weitere Zeilen = Texte im Laufband
function zeichneEilmeldung(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const kopf = s.titel || s.zeilen[0] || "Eilmeldung";
  const ticker = (s.titel ? s.zeilen : s.zeilen.slice(1)).filter(Boolean);
  // Balken oben
  const e = easeOut(lokal / 0.35);
  ctx.save(); ctx.translate((1 - e) * -B, 0);
  rr(ctx, 90, 330, B - 90, 430, 18, ROT);
  font(ctx, "Black", 58); ctx.textBaseline = "middle";
  text(ctx, "EILMELDUNG", 130, 382, WEISS);
  const live = "LIVE"; font(ctx, "Black", 34); const lw = breite(ctx, live);
  rr(ctx, B - 130 - lw - 50, 357, B - 130, 407, 12, WEISS);
  kreis(ctx, B - 130 - lw - 26, 382, 9, Math.floor(lokal * 2) % 2 ? ROT : "#ffb3b8");
  text(ctx, live, B - 130 - lw - 6 - 4, 384, ROT);
  ctx.textBaseline = "top"; ctx.restore();
  // Schlagzeile
  rr(ctx, 90, 450, B - 90, 900, 18, "#101a33");
  font(ctx, "Black", 70);
  const z = umbrechen(ctx, kopf, B - 260).slice(0, 4);
  const lh = zh(70, 1.12);
  const y0 = 675 - (z.length * lh) / 2;
  z.forEach((t, i) => { const a = lokal - 0.3 - i * 0.12; if (a > 0) einblenden(ctx, a, B / 2, y0 + i * lh + lh / 2, () => { font(ctx, "Black", 70); textMitte(ctx, t, y0 + i * lh, WEISS, B / 2, B - 260); }); });
  font(ctx, "Medium", 28);
  text(ctx, "Stand: heute · " + new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr", 130, 850, GRAU);
  // Laufband
  if (ticker.length) {
    const ty = 940;
    rr(ctx, 90, ty, B - 90, ty + 90, 0, "#f4f1ea");
    ctx.save(); ctx.beginPath(); ctx.rect(250, ty, B - 340, 90); ctx.clip();
    font(ctx, "Bold", 40); ctx.textBaseline = "middle";
    const band = ticker.map((t) => "+++ " + t + " ").join("") + "+++ ";
    const bw = breite(ctx, band);
    let x = B - 90 - ((lokal * 220) % bw);
    for (let k = 0; k < 3; k++) { ctx.fillStyle = "#1c1f27"; ctx.fillText(band, x + k * bw, ty + 47); }
    ctx.restore();
    rr(ctx, 90, ty, 250, ty + 90, 0, ROT);
    font(ctx, "Black", 34); ctx.textBaseline = "middle"; textMitte(ctx, "NEU", ty + 47, WEISS, 170, 140);
    ctx.textBaseline = "top";
  }
}

// ---------- [mythos: Behauptung]  Karte dreht sich: FALSCH oder RICHTIG
//   Falsch: Erklärung   (oder  Richtig: Erklärung)
export const MYTHOS = { dreh: 0.42 };
function zeichneMythos(ctx, s, f, dauer) {
  const lokal = f * dauer;
  let urteil = "falsch", erkl = "";
  for (const z of s.zeilen) { const m = z.match(/^(falsch|richtig|stimmt nicht|stimmt)\s*:\s*(.*)$/i); if (m) { urteil = /^(richtig|stimmt)$/i.test(m[1]) ? "richtig" : "falsch"; erkl = m[2]; } }
  const behauptung = s.titel || s.zeilen.find((z) => !/^(falsch|richtig|stimmt)/i.test(z)) || "";
  const richtig = urteil === "richtig", farbe = richtig ? GRUEN : ROT;
  const td = (f - MYTHOS.dreh) * dauer;            // Sekunden seit Drehbeginn
  const dreh = klemmen(td / 0.5);
  const rueck = dreh >= 0.5;
  const sx = Math.abs(Math.cos(dreh * Math.PI));
  const x0 = 110, x1 = B - 110, y0 = 380, y1 = 1180;
  const rein = easeBack(lokal / 0.45);
  ctx.save();
  ctx.translate(B / 2, (y0 + y1) / 2); ctx.scale(sx * rein, rein * (1 + 0.04 * Math.sin(dreh * Math.PI))); ctx.translate(-B / 2, -(y0 + y1) / 2);
  if (!rueck) {
    rr(ctx, x0, y0, x1, y1, 46, "#f4f1ea");
    rr(ctx, B / 2 - 170, y0 + 50, B / 2 + 170, y0 + 120, 35, "#1c1f27");
    font(ctx, "Black", 38); ctx.textBaseline = "middle"; textMitte(ctx, "STIMMT DAS?", y0 + 86, WEISS); ctx.textBaseline = "top";
    font(ctx, "Black", 220); textMitte(ctx, "?", y0 + 150 + Math.sin(lokal * 4) * 8, AKZENT());
    font(ctx, "Black", 62);
    const z = umbrechen(ctx, "„" + behauptung + "“", x1 - x0 - 100).slice(0, 5);
    z.forEach((t, i) => textMitte(ctx, t, y0 + 450 + i * zh(62, 1.1), "#1c1f27", B / 2, x1 - x0 - 80));
  } else {
    rr(ctx, x0, y0, x1, y1, 46, DUNKEL, farbe, 8);
    ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 46); ctx.clip(); ctx.fillStyle = farbe; ctx.fillRect(x0, y0, x1 - x0, 300); ctx.restore();
    if (richtig) haken(ctx, B / 2 - 70, y0 + 40, 70, "#17824d"); else kreuz(ctx, B / 2 - 70, y0 + 40, 70, "#8b1d26");
    font(ctx, "Black", 74); textMitte(ctx, richtig ? "RICHTIG" : "FALSCH", y0 + 200, WEISS);
    font(ctx, "Bold", 50);
    const z = umbrechen(ctx, erkl, x1 - x0 - 100).slice(0, 7);
    z.forEach((t, i) => { const a = td - 0.5 - i * 0.1; if (a > 0) { ctx.save(); ctx.globalAlpha *= klemmen(a / 0.25); textMitte(ctx, t, y0 + 360 + i * zh(50, 1.15), WEISS, B / 2, x1 - x0 - 80); ctx.restore(); } });
  }
  ctx.restore();
}

// ---------- [preisschild: Produkt]  alter Preis wird durchgestrichen, neuer springt rein
//   Vorher: 89,99 €
//   Jetzt: 49,99 €
//   = Wirklich ein Schnäppchen?
export const PREIS = { streichen: 0.3, neu: 0.45 };
function zeichnePreisschild(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const alt = zeileMitPrefix(s.zeilen, "vorher") || zeileMitPrefix(s.zeilen, "statt");
  const neu = zeileMitPrefix(s.zeilen, "jetzt") || zeileMitPrefix(s.zeilen, "nachher");
  const fazit = (s.zeilen.find((z) => z.startsWith("=")) || "").slice(1).trim();
  const za = zahlLesen(alt), zn = zahlLesen(neu);
  const rabatt = za && zn && za.wert > 0 ? Math.round((1 - zn.wert / za.wert) * 100) : null;
  // Schild an einer Schnur, schwingt aus
  const schwing = Math.sin(lokal * 3.2) * 0.07 * Math.exp(-lokal * 0.7) + 0.02;
  const ax = B / 2, ay = 320;
  ctx.save();
  ctx.translate(ax, ay); ctx.rotate(schwing); ctx.translate(-ax, -ay);
  ctx.strokeStyle = HELLGRAU; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax, ay + 90); ctx.stroke();
  kreis(ctx, ax, ay, 10, HELLGRAU);
  const x0 = 170, x1 = B - 170, y0 = ay + 90, y1 = y0 + 720;
  ctx.beginPath();
  ctx.moveTo(ax, y0); ctx.lineTo(x1, y0 + 120); ctx.lineTo(x1, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y0 + 120); ctx.closePath();
  ctx.fillStyle = "#fff4c2"; ctx.fill(); ctx.strokeStyle = "#d6c47a"; ctx.lineWidth = 6; ctx.stroke();
  kreis(ctx, ax, y0 + 60, 22, "#14151b");
  font(ctx, "Black", 54);
  umbrechen(ctx, s.titel || "Angebot", x1 - x0 - 80).slice(0, 2).forEach((t, i) => textMitte(ctx, t, y0 + 140 + i * zh(54, 1.1), "#1c1f27", ax, x1 - x0 - 60));
  font(ctx, "Black", 100);
  const ya = y0 + 300;
  textMitte(ctx, alt, ya, "#6b6f7b", ax, x1 - x0 - 60);
  const st = easeOut((f - PREIS.streichen) * dauer / 0.3);
  if (st > 0) {
    const w = Math.min(breite(ctx, alt), x1 - x0 - 60);
    ctx.strokeStyle = ROT; ctx.lineWidth = 12; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(ax - w / 2 - 10, ya + 70); ctx.lineTo(ax - w / 2 - 10 + (w + 20) * st, ya + 50); ctx.stroke();
  }
  const na = (f - PREIS.neu) * dauer;
  if (na > 0) einblenden(ctx, na, ax, y0 + 520, () => { font(ctx, "Black", 140); textMitte(ctx, neu, y0 + 450, ROT, ax, x1 - x0 - 50); });
  ctx.restore();
  if (rabatt && na > 0.3) {
    const sk = easeBack((na - 0.3) / 0.35);
    ctx.save(); ctx.translate(x1 + 10, y0 + 170); ctx.rotate(0.25); ctx.scale(sk, sk);
    sternPfad(ctx, 0, 0, 120); ctx.fillStyle = ROT; ctx.fill();
    font(ctx, "Black", 56); ctx.textBaseline = "middle"; textMitte(ctx, `-${rabatt} %`, 4, WEISS, 0, 190); ctx.textBaseline = "top";
    ctx.restore();
  }
  if (fazit && na > 0.8) einblenden(ctx, na - 0.8, B / 2, 1250, () => { font(ctx, "Black", 54); textMitte(ctx, fazit, 1230, AKZENT()); });
}

// ---------- [sparschwein: Titel]  Münzen fallen rein, Betrag zählt hoch
//   600 €
//   = nur mit 50 € im Monat
export const SCHWEIN = { bis: 0.72 };
function zeichneSparschwein(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const ziel = zahlLesen(s.zeilen.find((z) => /\d/.test(z) && !z.startsWith("=")) || "100 €") || { vor: "", nach: " €", wert: 100, nachkomma: 0 };
  const fazit = (s.zeilen.find((z) => z.startsWith("=")) || "").slice(1).trim();
  const p = easeOut(klemmen(f / SCHWEIN.bis));
  if (s.titel) einblenden(ctx, lokal, B / 2, 300, () => { font(ctx, "Black", 58); textMitte(ctx, s.titel.toUpperCase(), 270, WEISS); });
  const cx = B / 2 - 20, cy = 760, rx = 270, ry = 205;
  const huepf = f > SCHWEIN.bis ? Math.abs(Math.sin((f - SCHWEIN.bis) * dauer * 8)) * 18 * Math.exp(-(f - SCHWEIN.bis) * dauer * 3) : 0;
  ctx.save(); ctx.translate(0, -huepf);
  const ROSA = "#f7a1b5", DUNKELROSA = "#e07a93";
  // Beine, Schwanz, Ohr
  for (const dx of [-170, -70, 70, 170]) rr(ctx, cx + dx - 32, cy + ry - 60, cx + dx + 32, cy + ry + 60, 18, DUNKELROSA);
  ctx.strokeStyle = DUNKELROSA; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(cx - rx - 20, cy - 30, 26, 0.3, Math.PI * 1.7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + 90, cy - ry + 30); ctx.lineTo(cx + 150, cy - ry - 70); ctx.lineTo(cx + 210, cy - ry + 60); ctx.fillStyle = DUNKELROSA; ctx.fill();
  // Körper mit Füllstand
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = ROSA; ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
  const fy = cy + ry - 2 * ry * p * 0.85;
  ctx.fillStyle = "rgba(245,197,66,0.55)";
  ctx.beginPath(); ctx.moveTo(cx - rx, fy);
  for (let x = -rx; x <= rx; x += 20) ctx.lineTo(cx + x, fy + Math.sin(x / 30 + lokal * 4) * 6);
  ctx.lineTo(cx + rx, cy + ry); ctx.lineTo(cx - rx, cy + ry); ctx.closePath(); ctx.fill();
  ctx.restore();
  // Schnauze, Auge, Schlitz
  ctx.beginPath(); ctx.ellipse(cx + rx - 10, cy + 20, 58, 72, 0, 0, Math.PI * 2); ctx.fillStyle = DUNKELROSA; ctx.fill();
  kreis(ctx, cx + rx - 22, cy + 2, 10, "#8a3d50"); kreis(ctx, cx + rx - 22, cy + 40, 10, "#8a3d50");
  kreis(ctx, cx + 160, cy - 70, 14, "#1c1f27");
  rr(ctx, cx - 70, cy - ry + 18, cx + 70, cy - ry + 38, 10, "#8a3d50");
  ctx.restore();
  // fallende Münzen
  if (f < SCHWEIN.bis + 0.02) {
    const takt = 0.38;
    for (let k = 0; k < 3; k++) {
      const t = ((lokal + k * takt / 3) % takt) / takt;
      const y = 280 + t * (cy - ry + 28 - 280);
      ctx.save(); ctx.globalAlpha *= klemmen((1 - t) / 0.15);
      ctx.translate(cx, y); ctx.scale(Math.cos(t * 9 + k), 1); ctx.translate(-cx, -y);
      muenze(ctx, cx, y, 34); ctx.restore();
    }
  }
  // Betrag
  font(ctx, "Black", 120);
  textMitte(ctx, zahlFormat(ziel, ziel.wert * p), 1020, f > SCHWEIN.bis ? AKZENT() : WEISS);
  if (fazit && f > SCHWEIN.bis) einblenden(ctx, (f - SCHWEIN.bis) * dauer, B / 2, 1200, () => { font(ctx, "Bold", 48); textMitte(ctx, fazit, 1180, HELLGRAU); });
}

// ---------- [waage: Titel]  Waage kippt zur Seite mit mehr Gewicht
//   Links: Neu kaufen
//   - Garantie
//   Rechts: Gebraucht
//   - 40 % günstiger
//   Gewinner: Rechts   (optional, sonst gewinnt die Seite mit mehr Punkten)
export const WAAGE = { von: 0.08, bis: 0.55, kippen: 0.62 };
function waageLesen(s) {
  const seiten = { links: { name: "", punkte: [] }, rechts: { name: "", punkte: [] } };
  let akt = null, gewinner = null;
  for (const z of s.zeilen) {
    let m = z.match(/^(links|rechts)\s*:\s*(.*)$/i);
    if (m) { akt = seiten[m[1].toLowerCase()]; akt.name = m[2]; continue; }
    m = z.match(/^gewinner\s*:\s*(links|rechts)/i);
    if (m) { gewinner = m[1].toLowerCase(); continue; }
    if (akt && /^[-•]/.test(z)) akt.punkte.push(z.replace(/^[-•]\s*/, ""));
  }
  seiten.links.punkte = seiten.links.punkte.slice(0, 3); seiten.rechts.punkte = seiten.rechts.punkte.slice(0, 3);
  gewinner = gewinner || (seiten.rechts.punkte.length >= seiten.links.punkte.length ? "rechts" : "links");
  return { ...seiten, gewinner };
}
function zeichneWaage(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const { links, rechts, gewinner } = waageLesen(s);
  if (s.titel) einblenden(ctx, lokal, B / 2, 300, () => { font(ctx, "Black", 56); textMitte(ctx, s.titel.toUpperCase(), 270, WEISS); });
  const alle = [...links.punkte.map((t) => ["l", t]), ...rechts.punkte.map((t) => ["r", t])];
  const ka = (f - WAAGE.kippen) * dauer;
  const kipp = (gewinner === "rechts" ? 1 : -1) * 0.14 * (ka > 0 ? 1 - Math.exp(-ka * 4) * Math.cos(ka * 9) : 0);
  const px = B / 2, py = 560, halb = 330, haenge = 250;
  // Ständer
  ctx.fillStyle = "#8d939f";
  ctx.fillRect(px - 14, py, 28, 1180 - py);
  rr(ctx, px - 170, 1170, px + 170, 1210, 20, "#8d939f");
  kreis(ctx, px, py, 26, AKZENT());
  const ende = (r) => [px + r * halb * Math.cos(kipp), py + r * halb * Math.sin(kipp)];
  const [lx, ly] = ende(-1), [rx_, ry_] = ende(1);
  ctx.strokeStyle = "#d7dae2"; ctx.lineWidth = 18; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(rx_, ry_); ctx.stroke();
  const schale = (x, y, seite, name, punkte, art) => {
    const sy = y + haenge, sieg = ka > 0.4 && gewinner === art;
    ctx.strokeStyle = HELLGRAU; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 150, sy); ctx.moveTo(x, y); ctx.lineTo(x + 150, sy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 165, sy); ctx.quadraticCurveTo(x, sy + 90, x + 165, sy); ctx.closePath();
    ctx.fillStyle = sieg ? AKZENT() : "#8d939f"; ctx.fill();
    // Name über der Schale
    font(ctx, "Black", 40); textMitte(ctx, name.toUpperCase(), sy + 70, sieg ? AKZENT() : WEISS, x, 330);
    // Gewichte (Punkte) auf der Schale gestapelt
    punkte.forEach((t, i) => {
      const k = alle.findIndex((a) => a[0] === seite && a[1] === t);
      const alter = (f - auftauchen(k, alle.length, WAAGE.von, WAAGE.bis - WAAGE.von)) * dauer;
      if (alter <= 0) return;
      const yy = sy - 70 - i * 66;
      einblenden(ctx, alter, x, yy + 28, () => {
        font(ctx, "Bold", 30);
        const w = Math.min(300, breite(ctx, t) + 50);
        rr(ctx, x - w / 2, yy, x + w / 2, yy + 56, 18, sieg ? "rgba(46,196,120,.25)" : "#2a2d36", sieg ? GRUEN : "#4a4e5a", 3);
        ctx.textBaseline = "middle"; textMitte(ctx, t, yy + 29, WEISS, x, w - 30); ctx.textBaseline = "top";
      });
    });
    if (sieg) haken(ctx, x - 34, sy + 130, 34, GRUEN);
  };
  schale(lx, ly, "l", links.name || "Links", links.punkte, "links");
  schale(rx_, ry_, "r", rechts.name || "Rechts", rechts.punkte, "rechts");
}

// ---------- [timer: Titel]  Countdown tickt runter
//   3 Tage          (auch: 12 Stunden, 30 Minuten, 90 Sekunden)
//   = Danach verlängert sich dein Abo um 12 Monate
function timerSekunden(t) {
  const m = String(t).match(/(\d+(?:,\d+)?)\s*(tage?n?|d|stunden?|std|h|minuten?|min|sekunden?|sek|s)\b/i);
  if (!m) return 3 * 86400;
  const n = parseFloat(m[1].replace(",", "."));
  const e = m[2].toLowerCase();
  return Math.round(n * (/^(tag|d)/.test(e) ? 86400 : /^(stu|std|h)/.test(e) ? 3600 : /^(min)/.test(e) ? 60 : 1));
}
function zeichneTimer(ctx, s, f, dauer) {
  const lokal = f * dauer;
  const gesamt = timerSekunden(s.zeilen.find((z) => !z.startsWith("=")) || "");
  const fazit = (s.zeilen.find((z) => z.startsWith("=")) || "").slice(1).trim();
  const rest = Math.max(0, gesamt - Math.floor(lokal));
  const teile = [Math.floor(rest / 86400), Math.floor(rest / 3600) % 24, Math.floor(rest / 60) % 60, rest % 60];
  const namen = ["TAGE", "STD", "MIN", "SEK"];
  const ab = gesamt >= 86400 ? 0 : gesamt >= 3600 ? 1 : 2;
  if (s.titel) einblenden(ctx, lokal, B / 2, 330, () => { font(ctx, "Black", 58); umbrechen(ctx, s.titel.toUpperCase(), B - 200).slice(0, 2).forEach((t, i) => textMitte(ctx, t, 290 + i * 70, WEISS)); });
  // Wecker
  const cx = B / 2, cy = 640, r = 150, puls = 1 + 0.05 * Math.max(0, 1 - (lokal % 1) / 0.25);
  ctx.save(); ctx.translate(cx, cy); ctx.scale(puls, puls); ctx.translate(-cx, -cy);
  kreis(ctx, cx, cy, r, DUNKEL, ROT, 14);
  for (let i = 0; i < 12; i++) { const w = (i / 12) * Math.PI * 2; ctx.strokeStyle = HELLGRAU; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(cx + Math.cos(w) * (r - 22), cy + Math.sin(w) * (r - 22)); ctx.lineTo(cx + Math.cos(w) * (r - 38), cy + Math.sin(w) * (r - 38)); ctx.stroke(); }
  const zw = (lokal % 60) / 60 * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = ROT; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(zw) * (r - 40), cy + Math.sin(zw) * (r - 40)); ctx.stroke();
  ctx.strokeStyle = WEISS; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(-2.1) * 70, cy + Math.sin(-2.1) * 70); ctx.stroke();
  kreis(ctx, cx, cy, 14, ROT);
  ctx.restore();
  // Ziffern
  const felder = teile.slice(ab), n = felder.length, fw = 190, gap = 30;
  const x0 = B / 2 - (n * fw + (n - 1) * gap) / 2, fy = 860;
  felder.forEach((wert, i) => {
    const x = x0 + i * (fw + gap);
    const sekFeld = i === n - 1, blitz = sekFeld ? Math.max(0, 1 - (lokal % 1) / 0.3) : 0;
    rr(ctx, x, fy, x + fw, fy + 200, 26, DUNKEL, blitz > 0 ? `rgba(230,57,70,${0.4 + 0.6 * blitz})` : "#2c2f3a", 5);
    font(ctx, "Black", 110); ctx.textBaseline = "middle";
    textMitte(ctx, String(wert).padStart(2, "0"), fy + 92, sekFeld ? ROT_HELL : WEISS, x + fw / 2, fw - 20);
    ctx.textBaseline = "top";
    font(ctx, "Bold", 28); textMitte(ctx, namen[ab + i], fy + 160, GRAU, x + fw / 2, fw - 20);
  });
  if (fazit) { const a = lokal - 0.8; if (a > 0) einblenden(ctx, a, B / 2, 1160, () => { font(ctx, "Black", 46); umbrechen(ctx, fazit, B - 220).slice(0, 2).forEach((t, i) => textMitte(ctx, t, 1120 + i * 58, ROT_HELL)); }); }
}

// ---------- Rot einkreisen: Zeile „Kreis: Text“ in einer beliebigen Szene
// Der Text wird beim Zeichnen gesucht, dann rot eingekreist (mit Pfeil) und leicht herangezoomt.
export const KREIS_AB = 0.55;
const KREIS = { ziel: null, basis: null, box: null };
function kreisMerken(ctx, t, x, y, maxB) {
  const ziel = KREIS.ziel.toLowerCase();
  let idx = t.toLowerCase().indexOf(ziel), laenge = ziel.length;
  if (idx < 0) {   // Ziel wurde umgebrochen: ersten Teil suchen
    const anfang = ziel.split(/\s+/).slice(0, 2).join(" ");
    if (anfang.length < 4) return;
    idx = t.toLowerCase().indexOf(anfang); laenge = anfang.length;
    if (idx < 0) return;
  }
  const g = Number((ctx.font.match(/(\d+(?:\.\d+)?)px/) || [])[1] || 40);
  const ganz = breite(ctx, t), faktor = maxB > 0 && ganz > maxB ? maxB / ganz : 1;
  const x0 = x + breite(ctx, t.slice(0, idx)) * faktor, w = breite(ctx, t.substr(idx, laenge)) * faktor;
  const y0 = ctx.textBaseline === "middle" ? y - g * 0.6 : y - g * 0.05;
  const m = KREIS.basis.inverse().multiply(ctx.getTransform());
  const pts = [[x0, y0], [x0 + w, y0], [x0, y0 + g * 1.2 * faktor], [x0 + w, y0 + g * 1.2 * faktor]].map(([px, py]) => m.transformPoint(new DOMPoint(px, py)));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  KREIS.box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
function kreisZoom(s, f, dauer) {
  const b = s._kreisBox;
  if (!b) return null;
  const a = (f - KREIS_AB) * dauer;
  return { cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, z: 1 + 0.12 * easeOut(a / 0.5) };
}
function kreisZeichnen(ctx, b, alter) {
  if (alter <= 0) return;
  const p = easeOut(alter / 0.45);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const rx = (b.x1 - b.x0) / 2 + 34, ry = (b.y1 - b.y0) / 2 + 26;
  ctx.save();
  ctx.strokeStyle = ROT; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 8;
  // handgezeichnet: etwas mehr als eine Runde, leicht schief
  ctx.beginPath();
  const n = 60, umlauf = 2.15 * Math.PI * p;
  for (let i = 0; i <= n; i++) {
    const w = -2.4 + (umlauf * i) / n;
    const wackel = 1 + 0.05 * Math.sin(i * 0.7) + 0.06 * (i / n);
    const x = cx + Math.cos(w) * rx * wackel, y = cy + Math.sin(w) * ry * wackel + Math.cos(w) * 6;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // Pfeil von rechts unten
  const pa = easeOut((alter - 0.35) / 0.3);
  if (pa > 0) {
    const ex = cx + rx * 0.75, ey = cy + ry * 0.85, sx = ex + 150, sy = ey + 140;
    const hx = sx + (ex - sx) * pa, hy = sy + (ey - sy) * pa;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx - 10, (sy + hy) / 2 + 20, hx, hy); ctx.stroke();
    if (pa > 0.9) {
      const w = Math.atan2(hy - sy, hx - sx);
      ctx.beginPath();
      ctx.moveTo(hx - Math.cos(w - 0.5) * 34, hy - Math.sin(w - 0.5) * 34); ctx.lineTo(hx, hy); ctx.lineTo(hx - Math.cos(w + 0.5) * 34, hy - Math.sin(w + 0.5) * 34);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------ Hintergrund-Muster
// Jede Szene bekommt ein eigenes, dezentes Muster in der Kanalfarbe (sanft überblendet).
let musterCache = null;
const MUSTER_ANZAHL = 5;
function musterBauen() {
  const liste = [];
  const F = AKZENT();
  for (let v = 0; v < MUSTER_ANZAHL; v++) {
    const c = document.createElement("canvas");
    c.width = B; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = F; x.strokeStyle = F;
    if (v === 1) {            // Punkteraster
      x.globalAlpha = 0.09;
      for (let yy = 40; yy < H; yy += 64) for (let xx = (yy / 64) % 2 ? 32 : 0; xx < B + 64; xx += 64) { x.beginPath(); x.arc(xx, yy, 4, 0, Math.PI * 2); x.fill(); }
    } else if (v === 2) {     // schräge Streifen
      x.globalAlpha = 0.05; x.lineWidth = 34;
      for (let d = -H; d < B + H; d += 120) { x.beginPath(); x.moveTo(d, 0); x.lineTo(d + H, H); x.stroke(); }
    } else if (v === 3) {     // weiche Lichtflecken
      for (const [cx, cy, r] of [[120, 380, 520], [980, 1250, 620], [900, 160, 300]]) {
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, F + "33"); g.addColorStop(1, F + "00");
        x.fillStyle = g; x.fillRect(0, 0, B, H);
      }
    } else if (v === 4) {     // Ringe
      x.globalAlpha = 0.07; x.lineWidth = 3;
      for (let r = 120; r < 1600; r += 110) { x.beginPath(); x.arc(B + 80, H * 0.45, r, 0, Math.PI * 2); x.stroke(); }
    }
    liste.push(c);
  }
  return liste;
}
function musterZeichnen(ctx, plan, abschnitt, t, animiert) {
  if (!musterCache || musterCache.farbe !== AKZENT()) { musterCache = { farbe: AKZENT(), bilder: musterBauen() }; }
  const idx = plan.indexOf(abschnitt);
  const v = (i) => (i <= 0 ? 0 : 1 + ((i - 1) % (MUSTER_ANZAHL - 1)));
  const neu = v(idx), alt = v(idx - 1);
  const e = animiert ? easeOut((t - abschnitt.start) / 0.6) : 1;
  ctx.save();
  if (e < 1 && alt !== 0) { ctx.globalAlpha = 1 - e; ctx.drawImage(musterCache.bilder[alt], 0, 0); }
  if (neu !== 0) { ctx.globalAlpha = e; ctx.drawImage(musterCache.bilder[neu], 0, 0); }
  ctx.restore();
}

const ZEICHNER = {
  hook: zeichneHook, info: zeichneInfo, sms: zeichneSms, chat: zeichneChat, anruf: zeichneAnruf,
  mail: zeichneMail, warnung: (c, s, f, d) => zeichneListe(c, s, f, d, "warnung"),
  tipp: (c, s, f, d) => zeichneListe(c, s, f, d, "tipp"), schluss: zeichneSchluss,
  zahl: zeichneZahl, vergleich: zeichneVergleich,
  quiz: zeichneQuiz, checkliste: zeichneCheckliste, diagramm: zeichneDiagramm, bon: zeichneBon,
  webseite: zeichneWebseite, kalender: zeichneKalender, kommentar: zeichneKommentar,
  duell: zeichneDuell,
  konto: zeichneKonto, bewertungen: zeichneBewertungen, suche: zeichneSuche, kianruf: zeichneKianruf,
  eilmeldung: zeichneEilmeldung, mythos: zeichneMythos, preisschild: zeichnePreisschild,
  sparschwein: zeichneSparschwein, waage: zeichneWaage, timer: zeichneTimer,
};
export const SZENEN_ARTEN = Object.keys(ZEICHNER);
const HANDY_SZENEN = ["sms", "chat", "anruf", "mail", "webseite", "konto", "suche", "kianruf"];

const UT_Y = 1430;   // Mitte der Untertitel

export const EMOJI = /\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*\uFE0F?/gu;

// Karaoke-Untertitel: das gerade gesprochene Wort leuchtet gelb, Zahlen/Euro in Kanalfarbe
const UT_ZAHL = /\d|€|euro|prozent|%/i;
function untertitel(ctx, t, alter, anteil = 1) {
  t = (t || "").replace(EMOJI, "").replace(/\s+/g, " ").trim();   // Emojis im Untertitel weglassen
  if (!t) return;
  const g = font(ctx, "Black", 70);
  // TikTok-sicherer Bereich: nicht zu weit unten (Beschreibung) und nicht ganz rechts (Knöpfe)
  const zeilen = umbrechen(ctx, t.toUpperCase(), B - 280);
  const lh = zh(g, 1.12);
  let y = UT_Y - (lh * zeilen.length) / 2;
  // aktuelles Wort: nach Buchstaben gewichtet
  const woerter = zeilen.flatMap((z) => z.split(" "));
  const gew = woerter.map((w) => w.length + 2), summe = gew.reduce((a, b) => a + b, 0);
  let aktiv = woerter.length - 1, acc = 0;
  for (let i = 0; i < woerter.length; i++) { acc += gew[i]; if (anteil * summe < acc) { aktiv = i; break; } }
  // kurzer "Plopp" bei jedem neuen Untertitel
  const sk = 1 + 0.12 * (1 - easeOut(alter / 0.14));
  ctx.save();
  ctx.translate(B / 2, UT_Y); ctx.scale(sk, sk); ctx.translate(-B / 2, -UT_Y);
  ctx.lineJoin = "round";
  ctx.lineWidth = 16;
  ctx.strokeStyle = "#000";
  const leer = breite(ctx, " ");
  let k = 0;
  for (const z of zeilen) {
    let x = (B - breite(ctx, z)) / 2;
    for (const w of z.split(" ")) {
      const ww = breite(ctx, w);
      const istAktiv = k === aktiv;
      const farbe = istAktiv ? "#ffe63c" : UT_ZAHL.test(w) ? AKZENT() : WEISS;
      ctx.strokeText(w, x, y); ctx.fillStyle = farbe; ctx.fillText(w, x, y);
      x += ww + leer; k++;
    }
    y += lh;
  }
  ctx.restore();
}

export function bildZeichnen(ctx, plan, t, animiert = true) {
  ctx.textBaseline = "top";
  ctx.globalAlpha = 1;
  if (!plan.length) { hintergrund(ctx); return; }
  let abschnitt = plan[plan.length - 1];
  for (const p of plan) { if (t < p.start + p.dauer) { abschnitt = p; break; } }
  hintergrund(ctx, () => musterZeichnen(ctx, plan, abschnitt, t, animiert));
  const s = abschnitt.szene;
  const lokal = Math.max(0, t - abschnitt.start);
  const f = klemmen(lokal / abschnitt.dauer);
  const dauer = abschnitt.dauer;
  const zeichner = ZEICHNER[s.typ] || zeichneInfo;
  // Stempel auf der letzten Betrugs-Szene
  const stempelP = EINSTELLUNGEN.stempelAn && animiert ? letzteBetrugsSzene(plan) : null;
  const stempelT = stempelP === abschnitt ? stempelZeit(abschnitt) : null;
  const stempelAlter = stempelT !== null ? t - stempelT : -1;
  ctx.save();
  inhaltSkalieren(ctx);
  if (stempelAlter > 0.1 && stempelAlter < 0.45) {
    // kurzes Wackeln beim Aufschlag
    const st = (0.45 - stempelAlter) * 26;
    ctx.translate(Math.sin(stempelAlter * 90) * st, Math.cos(stempelAlter * 70) * st);
  }
  if (animiert) {
    // Szenenwechsel: von unten hereingleiten und einblenden
    const e = easeOut(lokal / 0.35);
    ctx.globalAlpha = e;
    ctx.translate(0, (1 - e) * 70);
    // Ganz leichter Zoom bei Handy-Szenen
    if (HANDY_SZENEN.includes(s.typ)) {
      const z = 1 + 0.035 * f;
      ctx.translate(B / 2, 825); ctx.scale(z, z); ctx.translate(-B / 2, -825);
    }
    const kz = s.kreis ? kreisZoom(s, f, dauer) : null;
    if (kz) { ctx.translate(kz.cx, kz.cy); ctx.scale(kz.z, kz.z); ctx.translate(-kz.cx, -kz.cy); }
    if (s.kreis) { KREIS.ziel = s.kreis; KREIS.basis = ctx.getTransform(); KREIS.box = null; }
    zeichner(ctx, s, f, dauer);
    if (s.kreis) {
      KREIS.ziel = null;
      if (KREIS.box) s._kreisBox = KREIS.box;
      if (s._kreisBox) kreisZeichnen(ctx, s._kreisBox, lokal - KREIS_AB * dauer);
    }
  } else {
    zeichner(ctx, s, 1, 1000);
  }
  ctx.restore();
  if (stempelAlter >= 0) {
    // Bei Zahl und Vergleich unter den Inhalt, sonst mittig aufs Handy
    let [sy, sg] = { zahl: [1150, 0.85], vergleich: [1200, 0.75] }[s.typ] || [760, 1];
    // eingekreiste Stelle nicht zudecken: Stempel darüber oder darunter
    const kb = s._kreisBox;
    if (kb && Math.abs((kb.y0 + kb.y1) / 2 - sy) < 260) { sy = (kb.y0 + kb.y1) / 2 > 760 ? 470 : 1100; sg = Math.min(sg, 0.85); }
    ctx.save(); inhaltSkalieren(ctx);
    stempel(ctx, B / 2, sy, stempelAlter, sg);
    ctx.restore();
  }
  if (EINSTELLUNGEN.wasserzeichen && s.typ !== "schluss") wasserzeichen(ctx, t, abschnitt, animiert);
  if (!["hook", "schluss", "info"].includes(s.typ)) {
    const teil = abschnitt.teile.find((x) => t < x.start + x.dauer) || abschnitt.teile[abschnitt.teile.length - 1];
    if (teil) untertitel(ctx, teil.text, animiert ? t - teil.start : 1, animiert ? klemmen((t - teil.start) / teil.dauer) : 1);
  }
}

// ------------------------------------------------------------ Wasserzeichen
// Kleines @Handle senkrecht am linken Rand (dort liegen weder Inhalte noch TikTok-Knöpfe).
// Es wechselt alle paar Sekunden sanft die Höhe, damit man es nicht einfach wegschneiden kann.
const WZ_TAKT = 9;            // Sekunden pro Position
const WZ_ORTE = [760, 1180];  // Mitte des Schriftzugs (y)
const WZ_X = 100;            // weit genug drin, damit TikTok es am iPhone nicht abschneidet

export function wasserzeichen(ctx, t, abschnitt, animiert = true) {
  const text = EINSTELLUNGEN.handle;
  if (!text) return;
  let alpha = 1;
  let y = WZ_ORTE[0];
  if (animiert) {
    const runde = Math.floor(t / WZ_TAKT);
    const imTakt = t - runde * WZ_TAKT;
    y = WZ_ORTE[runde % WZ_ORTE.length];
    alpha = Math.min(klemmen(imTakt / 0.6), klemmen((WZ_TAKT - imTakt) / 0.6));   // weich ein- und ausblenden
    if (t < 0.6) alpha = 1;   // erstes Bild (Vorschaubild) schon mit Wasserzeichen
  }
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha * 0.72;
  ctx.translate(WZ_X, y);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = "middle";
  font(ctx, "Bold", 27);
  const w = breite(ctx, text);
  const h = 46, punkt = 16;
  const gesamt = 16 + punkt + 12 + w + 22;
  const x0 = -gesamt / 2;
  rr(ctx, x0, -h / 2, x0 + gesamt, h / 2, h / 2, "rgba(0,0,0,0.30)", "rgba(255,255,255,0.14)", 2);
  // kleines Marken-Symbol: Kreis in der Akzentfarbe mit Glanzpunkt
  ctx.fillStyle = AKZENT();
  ctx.beginPath(); ctx.arc(x0 + 16 + punkt / 2, 0, punkt / 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.beginPath(); ctx.arc(x0 + 16 + punkt / 2 - 3, -3, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x0 + 16 + punkt + 12, 2);
  ctx.restore();
}

// ------------------------------------------------------------ Sound-Ereignisse
// Wann soll welcher Effekt erklingen? (passt zu den Animationen oben)
export function soundEreignisse(plan) {
  const liste = [];
  plan.forEach((p, idx) => {
    const s = p.szene, d = p.dauer, t0 = p.start;
    const bei = (anteil) => t0 + anteil * d;
    if (idx > 0) liste.push({ t: t0, art: "whoosh" });
    switch (s.typ) {
      case "hook": liste.push({ t: t0 + 0.05, art: "wumms" }); break;
      case "duell": {
        const z = duellZeiten(d);
        liste.push({ t: t0 + 0.12, art: "whoosh" }, { t: t0 + z.clever, art: "whoosh" }, { t: t0 + z.clever + 0.05, art: "wumms" });
        liste.push({ t: t0 + z.s1, art: "stempel" }, { t: t0 + z.s1 + 0.05, art: "falsch" });
        liste.push({ t: t0 + z.s2, art: "stempel" }, { t: t0 + z.s2 + 0.1, art: "kasse" }, { t: t0 + z.s2 + 0.15, art: "richtig" });
        break;
      }
      case "sms": s.zeilen.forEach((_, i) => liste.push({ t: bei(auftauchen(i, s.zeilen.length)) + 0.05, art: "sms" })); break;
      case "chat": s.zeilen.forEach((z, i) => liste.push({ t: bei(auftauchen(i, s.zeilen.length)), art: z.startsWith(">") ? "senden" : "empfangen" })); break;
      case "mail": liste.push({ t: t0 + 0.1, art: "mail" }); break;
      case "anruf": {
        const ende = s.zeilen.length > 1 ? bei(0.25) : t0 + d;
        for (let r = t0 + 0.15; r < ende - 0.3; r += 2.2) liste.push({ t: r, art: "klingeln", bis: Math.min(r + 1.4, ende - 0.1) });
        if (s.zeilen.length > 1) {
          liste.push({ t: bei(0.25), art: "abheben" });
          const rest = s.zeilen.length - 1;
          for (let i = 0; i < rest; i++) liste.push({ t: bei(auftauchen(i, rest, 0.25, 0.75)), art: "blase" });
        }
        break;
      }
      case "warnung": s.zeilen.forEach((_, i) => liste.push({ t: bei(auftauchen(i, s.zeilen.length)), art: "falsch" })); break;
      case "tipp": s.zeilen.forEach((_, i) => liste.push({ t: bei(auftauchen(i, s.zeilen.length)), art: "richtig" })); break;
      case "info": liste.push({ t: t0 + 0.1, art: "pling" }); break;
      case "zahl": liste.push({ t: t0 + 0.05, art: "zaehlen", bis: t0 + ZAHL_DAUER }, { t: t0 + ZAHL_DAUER, art: "kasse" }); break;
      case "vergleich":
        liste.push({ t: t0 + 0.15, art: "falsch" });
        if (s.zeilen.length > 1) liste.push({ t: t0 + 0.15 + d * 0.35, art: "richtig" });
        break;
      case "quiz": {
        const n = Math.min(4, s.zeilen.length);
        for (let i = 0; i < n; i++) liste.push({ t: bei(auftauchen(i, n, 0.03, QUIZ.antworten)), art: "blase" });
        for (const c of QUIZ.countdown) liste.push({ t: bei(c), art: "senden" });
        liste.push({ t: bei(QUIZ.aufloesung), art: "richtig" });
        break;
      }
      case "checkliste": {
        const n = Math.min(6, s.zeilen.length);
        for (let i = 0; i < n; i++) liste.push({ t: bei(auftauchen(i, n, 0.05, 0.8)) + 0.4, art: "senden" });
        break;
      }
      case "diagramm": {
        const n = Math.min(6, s.zeilen.filter((z) => !z.startsWith("=")).length);
        for (let i = 0; i < n; i++) liste.push({ t: bei(auftauchen(i, n, 0.03, 0.55)), art: "blase" });
        break;
      }
      case "bon": {
        const n = Math.min(8, s.zeilen.filter((z) => !z.startsWith("=")).length);
        for (let i = 0; i < n; i++) liste.push({ t: bei(auftauchen(i, n, 0.08, BON_SUMME - 0.12)), art: "senden" });
        liste.push({ t: bei(BON_SUMME), art: "zaehlen", bis: bei(BON_SUMME) + 0.8 }, { t: bei(BON_SUMME) + 0.8, art: "kasse" });
        break;
      }
      case "webseite":
        liste.push({ t: t0 + 0.1, art: "pling" });
        if (s.zeilen.some((z) => /^warnung:/i.test(z))) liste.push({ t: bei(WEB_WARNUNG), art: "falsch" });
        break;
      case "kalender":
        liste.push({ t: bei(KAL.von), art: "zaehlen", bis: bei(KAL.bis) }, { t: bei(KAL.bis), art: "kasse" });
        break;
      case "kommentar": liste.push({ t: t0 + 0.05, art: "blase" }, { t: t0 + 0.9, art: "pling" }); break;
      case "konto": {
        const { buchungen } = kontoLesen(s);
        liste.push({ t: t0 + 0.1, art: "pling" });
        buchungen.forEach((b, i) => liste.push({ t: bei(auftauchen(i, buchungen.length, KONTO.von, KONTO.bis - KONTO.von)) + 0.05, art: b.plus ? "richtig" : "falsch" }));
        break;
      }
      case "bewertungen": {
        const n = Math.min(4, s.zeilen.filter((z) => !/^warnung:/i.test(z)).length);
        for (let i = 0; i < n; i++) liste.push({ t: bei(auftauchen(i, n, BEW.von, BEW.bis - BEW.von)), art: "blase" });
        if (s.zeilen.some((z) => /^warnung:/i.test(z))) liste.push({ t: bei(BEW.warnung), art: "falsch" });
        break;
      }
      case "suche": {
        const n = Math.min(14, (s.titel || "").length);
        for (let i = 0; i < n; i++) liste.push({ t: t0 + (i / n) * SUCHE.tippen * d, art: "tick" });
        liste.push({ t: bei(SUCHE.ergebnisse), art: "blase" });
        if (s.zeilen.some((z) => /^warnung:/i.test(z))) liste.push({ t: bei(SUCHE.warnung), art: "falsch" });
        break;
      }
      case "kianruf": {
        const ab = bei(KIANRUF.abheben);
        for (let r = t0 + 0.1; r < ab - 0.3; r += 2.2) liste.push({ t: r, art: "klingeln", bis: Math.min(r + 1.4, ab - 0.1) });
        liste.push({ t: ab, art: "abheben" });
        if (s.zeilen.some((z) => /^warnung:/i.test(z))) liste.push({ t: bei(KIANRUF.warnung), art: "stempel" }, { t: bei(KIANRUF.warnung) + 0.1, art: "falsch" });
        break;
      }
      case "eilmeldung": liste.push({ t: t0 + 0.05, art: "wumms" }, { t: t0 + 0.35, art: "pling" }); break;
      case "mythos":
        liste.push({ t: t0 + 0.05, art: "blase" }, { t: bei(MYTHOS.dreh), art: "whoosh" });
        liste.push({ t: bei(MYTHOS.dreh) + 0.3, art: s.zeilen.some((z) => /^(richtig|stimmt)\s*:/i.test(z)) ? "richtig" : "falsch" });
        break;
      case "preisschild": liste.push({ t: bei(PREIS.streichen), art: "senden" }, { t: bei(PREIS.neu), art: "kasse" }); break;
      case "sparschwein": liste.push({ t: t0 + 0.05, art: "zaehlen", bis: bei(SCHWEIN.bis) }, { t: bei(SCHWEIN.bis), art: "kasse" }); break;
      case "waage": {
        const n = s.zeilen.filter((z) => /^[-•]/.test(z)).length;
        for (let i = 0; i < Math.min(6, n); i++) liste.push({ t: bei(auftauchen(i, n, WAAGE.von, WAAGE.bis - WAAGE.von)), art: "blase" });
        liste.push({ t: bei(WAAGE.kippen), art: "wumms" }, { t: bei(WAAGE.kippen) + 0.45, art: "richtig" });
        break;
      }
      case "timer": for (let k = 1; k < Math.floor(d); k++) liste.push({ t: t0 + k, art: "tick" }); break;
      case "schluss":
        liste.push({ t: t0 + 0.3, art: "stempel" }, { t: t0 + 0.42, art: "erkennung", variante: EINSTELLUNGEN.jingle });
        if (EINSTELLUNGEN.cta) {
          const c = t0 + CTA_START;
          liste.push({ t: c, art: "blase" }, { t: c + 0.15, art: "blase" }, { t: c + 0.3, art: "blase" },
            { t: c + CTA_TIPPS.like, art: "like" }, { t: c + CTA_TIPPS.teilen, art: "teilen" }, { t: c + CTA_TIPPS.folgen, art: "folgen" });
        }
        break;
    }
  });
  for (const p of plan) if (p.szene.kreis) liste.push({ t: p.start + KREIS_AB * p.dauer, art: "kritzel" });
  const letzte = EINSTELLUNGEN.stempelAn ? letzteBetrugsSzene(plan) : null;
  if (letzte) liste.push({ t: stempelZeit(letzte), art: "stempel" });
  return liste;
}
