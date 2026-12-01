// Masche erkannt – Skript lesen, Zeitplan berechnen und Bilder zeichnen.
// Wird von der Oberfläche (app.js) benutzt. Läuft komplett im Browser.

export const B = 1080, H = 1920;

const ROT = "#e63946", GRUEN = "#2ec478", WEISS = "#ffffff", GRAU = "#969aaa",
  HELLGRAU = "#d7dae2", DUNKEL = "#181a22";

export const EINSTELLUNGEN = {
  kanalname: "MASCHE ERKANNT",
  schlusszeile: "Schick das jemandem, der es wissen muss.",
  hashtags: "#betrug #abzocke #maschenerkannt #verbraucherschutz #betrugsmasche #shorts",
};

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
  ctx.font = `${GEWICHT[gewicht]} ${groesse}px Inter, Arial, sans-serif`;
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

function text(ctx, t, x, y, farbe) {
  ctx.fillStyle = farbe;
  ctx.fillText(t, x, y);
}

function textMitte(ctx, t, y, farbe, mitte = B / 2) {
  text(ctx, t, mitte - breite(ctx, t) / 2, y, farbe);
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
  const meta = { TITEL: "", HASHTAGS: "", BESCHREIBUNG: "" };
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
    m = zeile.match(/^(TITEL|HASHTAGS|BESCHREIBUNG)\s*:\s*(.*)$/i);
    if (m && !aktuell) { meta[m[1].toUpperCase()] = m[2].trim(); continue; }
    if (!aktuell) continue;
    m = zeile.match(/^SPRICH\s*:\s*(.*)$/i);
    if (m) aktuell.sprich.push(m[1].trim());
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
export function geschaetzteDauer(szenen) {
  return szenen.reduce((s, x) => s + (x.sprechtext ? gewicht(x.sprechtext) : 0), 0) / 15;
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
function hintergrund(ctx) {
  if (!hgCache) {
    hgCache = document.createElement("canvas");
    hgCache.width = B; hgCache.height = H;
    const c = hgCache.getContext("2d");
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#10121a");
    g.addColorStop(1, "#1e0c10");
    c.fillStyle = g;
    c.fillRect(0, 0, B, H);
  }
  ctx.drawImage(hgCache, 0, 0);
  font(ctx, "ExtraBold", 34);
  const t = EINSTELLUNGEN.kanalname;
  const x = (B - breite(ctx, t) - 34) / 2;
  kreis(ctx, x + 11, 121, 11, ROT);
  text(ctx, t, x + 34, 102, WEISS);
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

function handy(ctx, oben = 200, hoehe = 1250, br = 720) {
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

function sichtbar(n, f) {
  if (n === 0) return 0;
  return Math.min(n, 1 + Math.floor(f * n * 1.05));
}

function zeichneHook(ctx, s) {
  const g = font(ctx, "Black", 92);
  const zeilen = umbrechen(ctx, s.zeilen.join(" "), B - 160);
  const lh = zh(g, 1.15);
  let y = (H - lh * zeilen.length) / 2 - 120;
  warnsymbol(ctx, B / 2 - 70, y - 220, 140);
  font(ctx, "Black", 92);
  for (const z of zeilen) { textMitte(ctx, z, y, WEISS); y += lh; }
  ctx.fillStyle = ROT;
  ctx.fillRect(B / 2 - 120, y + 30, 240, 12);
}

function zeichneInfo(ctx, s) {
  let g = font(ctx, "ExtraBold", 78);
  const zeilen = umbrechen(ctx, s.zeilen.join(" "), B - 180);
  const lh = zh(g, 1.18);
  let y = (H - lh * zeilen.length) / 2 - 150;
  if (s.titel) { font(ctx, "Bold", 40); textMitte(ctx, s.titel.toUpperCase(), y - 100, ROT); }
  font(ctx, "ExtraBold", 78);
  for (const z of zeilen) { textMitte(ctx, z, y, WEISS); y += lh; }
}

function zeichneSms(ctx, s, f) {
  const [sx0, sy0, sx1] = handy(ctx);
  font(ctx, "Medium", 32);
  textMitte(ctx, "Dienstag, 1. Dezember", sy0 + 10, HELLGRAU);
  font(ctx, "Bold", 150);
  textMitte(ctx, "9:41", sy0 + 40, WEISS);
  const absender = s.titel || "Unbekannt";
  let y = sy0 + 260;
  for (let i = 0; i < sichtbar(s.zeilen.length, f); i++) {
    font(ctx, "Regular", 31);
    const zeilen = umbrechen(ctx, s.zeilen[i], sx1 - sx0 - 100);
    const hoehe = 120 + zeilen.length * zh(31, 1.2);
    rr(ctx, sx0 + 24, y, sx1 - 24, y + hoehe, 34, "#343640");
    rr(ctx, sx0 + 50, y + 26, sx0 + 92, y + 68, 10, GRUEN);
    font(ctx, "Medium", 26);
    text(ctx, "NACHRICHTEN", sx0 + 108, y + 30, HELLGRAU);
    text(ctx, "jetzt", sx1 - 110, y + 30, HELLGRAU);
    font(ctx, "Bold", 32);
    text(ctx, absender, sx0 + 50, y + 78, WEISS);
    font(ctx, "Regular", 31);
    let ty = y + 120;
    for (const z of zeilen) { text(ctx, z, sx0 + 50, ty, HELLGRAU); ty += zh(31, 1.2); }
    y += hoehe + 20;
  }
}

function zeichneChat(ctx, s, f) {
  const [sx0, sy0, sx1, sy1] = handy(ctx);
  ctx.fillStyle = "#202c33"; ctx.fillRect(sx0, sy0, sx1 - sx0, 110);
  kreis(ctx, sx0 + 75, sy0 + 55, 35, "#5a606e");
  font(ctx, "Bold", 34); text(ctx, s.titel || "Unbekannt", sx0 + 130, sy0 + 22, WEISS);
  font(ctx, "Regular", 24); text(ctx, "online", sx0 + 130, sy0 + 64, HELLGRAU);
  ctx.fillStyle = "#0b141a"; ctx.fillRect(sx0, sy0 + 110, sx1 - sx0, sy1 - 60 - sy0 - 110);
  const g = font(ctx, "Regular", 36);
  const maxB = (sx1 - sx0) * 0.78;
  const blasen = s.zeilen.map((z) => {
    const eigen = z.startsWith(">");
    const zeilen = umbrechen(ctx, z.replace(/^[<>]+/, "").trim(), maxB - 50);
    const br = Math.max(...zeilen.map((zz) => breite(ctx, zz))) + 50;
    return { eigen, zeilen, br, hoehe: zeilen.length * zh(g, 1.2) + 34 };
  });
  const sicht = blasen.slice(0, sichtbar(blasen.length, f));
  const gesamt = sicht.reduce((a, b) => a + b.hoehe + 18, 0);
  let y = Math.max(sy0 + 140, sy1 - 90 - gesamt);
  for (const b of sicht) {
    const x0 = b.eigen ? sx1 - 30 - b.br : sx0 + 30;
    rr(ctx, x0, y, x0 + b.br, y + b.hoehe, 24, b.eigen ? "#005c4b" : "#202c33");
    let ty = y + 16;
    for (const zz of b.zeilen) { text(ctx, zz, x0 + 25, ty, WEISS); ty += zh(g, 1.2); }
    y += b.hoehe + 18;
  }
}

function zeichneAnruf(ctx, s, f) {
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
    const puls = (f * 6) % 1;
    kreis(ctx, cx, cy, 150 + 40 * puls, null, "#50546a", 4);
    kreis(ctx, cx, cy, 120, null, "#50546a", 4);
  }
  kreis(ctx, cx, cy, 110 * k, "#5a606e");
  kreis(ctx, cx, cy - 30 * k, 40 * k, "#969cac");
  ctx.beginPath(); ctx.arc(cx, cy + 80 * k, 75 * k, Math.PI, 0); ctx.fillStyle = "#969cac"; ctx.fill();
  font(ctx, "Medium", 28);
  if (!spricht) {
    const by = sy1 - 260;
    [[B / 2 - 190, ROT, "Ablehnen"], [B / 2 + 190, GRUEN, "Annehmen"]].forEach(([x, farbe, t]) => {
      kreis(ctx, x, by, 75, farbe);
      textMitte(ctx, t, by + 95, WEISS, x);
    });
  } else {
    const by = sy1 - 170;
    kreis(ctx, B / 2, by, 60, ROT);
    textMitte(ctx, "Auflegen", by + 75, WEISS);
    const rest = s.zeilen.slice(1);
    let y = sy0 + 590;
    font(ctx, "Medium", 32);
    for (const z of rest.slice(0, sichtbar(rest.length, (f - 0.25) / 0.75))) {
      const zeilen = umbrechen(ctx, "„" + z + "“", sx1 - sx0 - 120);
      const hoehe = zeilen.length * zh(32, 1.2) + 30;
      rr(ctx, sx0 + 40, y, sx1 - 40, y + hoehe, 24, "#343640");
      let ty = y + 15;
      for (const zz of zeilen) { text(ctx, zz, sx0 + 70, ty, WEISS); ty += zh(32, 1.2); }
      y += hoehe + 16;
    }
  }
}

function zeichneMail(ctx, s, f) {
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
  font(ctx, "Regular", 32);
  for (const absatz of rest.slice(0, sichtbar(rest.length, f))) {
    for (const z of umbrechen(ctx, absatz, sx1 - sx0 - 80)) { text(ctx, z, sx0 + 40, y, "#32323c"); y += zh(32, 1.25); }
    y += 18;
  }
  if (knopf && f > 0.5) {
    font(ctx, "Bold", 34);
    const tb = breite(ctx, knopf);
    rr(ctx, B / 2 - tb / 2 - 50, y + 20, B / 2 + tb / 2 + 50, y + 110, 16, ROT);
    text(ctx, knopf, B / 2 - tb / 2, y + 44, WEISS);
  }
}

function zeichneListe(ctx, s, f, art) {
  const warn = art === "warnung";
  const ueberschrift = (s.titel || (warn ? "Warnzeichen" : "So schützt du dich")).toUpperCase();
  const farbe = warn ? ROT : GRUEN;
  const x0 = 70, x1 = B - 70;
  font(ctx, "Bold", 50);
  const eintraege = s.zeilen.map((z) => z.replace(/^[-•*]\s*/, "").trim());
  const bloecke = eintraege.map((e) => umbrechen(ctx, e, x1 - x0 - 190));
  const inhalt = bloecke.reduce((a, b) => a + b.length * zh(50, 1.15) + 50, 0);
  const hoehe = 200 + inhalt + 40;
  const y0 = Math.max(220, (1380 - hoehe) / 2 + 100);
  rr(ctx, x0, y0, x1, y0 + hoehe, 44, DUNKEL, farbe, 6);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, hoehe, 44); ctx.clip();
  ctx.fillStyle = farbe; ctx.fillRect(x0, y0, x1 - x0, 150);
  ctx.restore();
  if (warn) warnsymbol(ctx, x0 + 45, y0 + 38, 76, WEISS, farbe);
  else haken(ctx, x0 + 45, y0 + 37, 38, WEISS, farbe);
  font(ctx, "Black", 58); text(ctx, ueberschrift, x0 + 150, y0 + 40, WEISS);
  let y = y0 + 200;
  font(ctx, "Bold", 50);
  for (const block of bloecke.slice(0, sichtbar(bloecke.length, f))) {
    if (warn) kreuz(ctx, x0 + 50, y + 2, 36); else haken(ctx, x0 + 50, y + 2, 36);
    font(ctx, "Bold", 50);
    for (const z of block) { text(ctx, z, x0 + 150, y, WEISS); y += zh(50, 1.15); }
    y += 50;
  }
}

function zeichneSchluss(ctx) {
  let y = 560;
  haken(ctx, B / 2 - 90, y - 260, 90);
  font(ctx, "Black", 120);
  for (const z of ["MASCHE", "ERKANNT."]) { textMitte(ctx, z, y, WEISS); y += 140; }
  ctx.fillStyle = ROT; ctx.fillRect(B / 2 - 140, y + 30, 280, 12);
  font(ctx, "Bold", 52);
  y += 110;
  for (const z of umbrechen(ctx, EINSTELLUNGEN.schlusszeile, B - 200)) { textMitte(ctx, z, y, HELLGRAU); y += zh(52, 1.2); }
}

const ZEICHNER = {
  hook: zeichneHook, info: zeichneInfo, sms: zeichneSms, chat: zeichneChat, anruf: zeichneAnruf,
  mail: zeichneMail, warnung: (c, s, f) => zeichneListe(c, s, f, "warnung"),
  tipp: (c, s, f) => zeichneListe(c, s, f, "tipp"), schluss: zeichneSchluss,
};
export const SZENEN_ARTEN = Object.keys(ZEICHNER);

function untertitel(ctx, t) {
  if (!t) return;
  const g = font(ctx, "Black", 70);
  const zeilen = umbrechen(ctx, t.toUpperCase(), B - 160);
  const lh = zh(g, 1.12);
  let y = 1560 - (lh * zeilen.length) / 2;
  ctx.lineJoin = "round";
  ctx.lineWidth = 16;
  ctx.strokeStyle = "#000";
  for (const z of zeilen) {
    const x = (B - breite(ctx, z)) / 2;
    ctx.strokeText(z, x, y);
    text(ctx, z, x, y, "#ffe63c");
    y += lh;
  }
}

export function bildZeichnen(ctx, plan, t) {
  ctx.textBaseline = "top";
  hintergrund(ctx);
  if (!plan.length) return;
  let abschnitt = plan[plan.length - 1];
  for (const p of plan) { if (t < p.start + p.dauer) { abschnitt = p; break; } }
  const s = abschnitt.szene;
  const f = Math.min(1, Math.max(0, (t - abschnitt.start) / abschnitt.dauer));
  (ZEICHNER[s.typ] || zeichneInfo)(ctx, s, f);
  if (!["hook", "schluss", "info"].includes(s.typ)) {
    const teil = abschnitt.teile.find((x) => t < x.start + x.dauer) || abschnitt.teile[abschnitt.teile.length - 1];
    if (teil) untertitel(ctx, teil.text);
  }
}
