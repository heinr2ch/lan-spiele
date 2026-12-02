// Schneller Export: Bilder werden so schnell gezeichnet und kodiert, wie das Gerät schafft
// (WebCodecs), statt das Video in Echtzeit aufzunehmen. Ergebnis: MP4 mit H.264 + AAC.
// Klappt etwas nicht, wirft die Funktion einen Fehler und app.js nimmt den alten Weg.

const FPS = 30;
const RATE = 48000;
const KANAELE = 2;

// ------------------------------------------------------------------ Unterstützung prüfen
async function videoKonfig(breite, hoehe) {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42E028"]) {
    const k = { codec, width: breite, height: hoehe, bitrate: 8_000_000, framerate: FPS, avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(k)).supported) return k; } catch (e) { /* nächster */ }
  }
  return null;
}

async function audioKonfig(testOpus) {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null;
  const codecs = testOpus ? ["mp4a.40.2", "opus"] : ["mp4a.40.2"];
  for (const codec of codecs) {
    const k = { codec, sampleRate: RATE, numberOfChannels: KANAELE, bitrate: 192_000 };
    try { if ((await AudioEncoder.isConfigSupported(k)).supported) return k; } catch (e) { /* nächster */ }
  }
  return null;
}

export async function schnellMoeglich(leinwand) {
  const testOpus = new URLSearchParams(location.search).has("testopus");
  return !!((await videoKonfig(leinwand.width, leinwand.height)) && (await audioKonfig(testOpus)));
}

// ------------------------------------------------------------------ Export
// zeichnen(t): malt das Bild für Zeitpunkt t auf die Leinwand
// tonRendern(): liefert einen fertigen AudioBuffer (48 kHz, Stereo) für das ganze Video
export async function schnellExport({ leinwand, laenge, zeichnen, tonRendern, fortschritt = () => {} }) {
  const testOpus = new URLSearchParams(location.search).has("testopus");
  const vk = await videoKonfig(leinwand.width, leinwand.height);
  const ak = await audioKonfig(testOpus);
  if (!vk || !ak) throw new Error("nicht unterstützt");

  // ---- Ton
  fortschritt(0, "Ton wird gemischt …");
  const ton = await tonRendern();
  const audioChunks = [];
  let audioBeschreibung = null;
  let fehler = null;
  const aenc = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !audioBeschreibung) audioBeschreibung = new Uint8Array(meta.decoderConfig.description);
      const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      audioChunks.push({ daten: d, zeit: chunk.timestamp, dauer: chunk.duration });
    },
    error: (e) => { fehler = e; },
  });
  aenc.configure(ak);
  const gesamt = Math.ceil(laenge * RATE);
  const links = ton.getChannelData(0);
  const rechts = ton.numberOfChannels > 1 ? ton.getChannelData(1) : links;
  const BLOCK = 4800;
  for (let i = 0; i < gesamt; i += BLOCK) {
    const n = Math.min(BLOCK, gesamt - i);
    const planar = new Float32Array(n * 2);
    planar.set(links.subarray(i, i + n), 0);
    planar.set(rechts.subarray(i, i + n), n);
    const ad = new AudioData({ format: "f32-planar", sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / RATE) * 1e6), data: planar });
    aenc.encode(ad);
    ad.close();
  }
  await aenc.flush();
  aenc.close();
  if (fehler) throw fehler;

  // ---- Bild
  const videoChunks = [];
  let videoBeschreibung = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !videoBeschreibung) videoBeschreibung = new Uint8Array(meta.decoderConfig.description);
      const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      videoChunks.push({ daten: d, zeit: chunk.timestamp, key: chunk.type === "key" });
    },
    error: (e) => { fehler = e; },
  });
  venc.configure(vk);
  const bilder = Math.ceil(laenge * FPS);
  const dauer = Math.round(1e6 / FPS);
  let letzteAnzeige = 0;
  for (let i = 0; i < bilder; i++) {
    if (fehler) throw fehler;
    zeichnen(Math.min(laenge, i / FPS));
    const frame = new VideoFrame(leinwand, { timestamp: Math.round((i * 1e6) / FPS), duration: dauer });
    venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
    frame.close();
    // nicht zu viele Bilder auf einmal in die Warteschlange
    while (venc.encodeQueueSize > 6) await new Promise((ok) => setTimeout(ok, 2));
    if (performance.now() - letzteAnzeige > 120) {
      letzteAnzeige = performance.now();
      fortschritt(i / bilder, `Video wird erstellt … ${Math.round((i / bilder) * 100)} %`);
      await new Promise((ok) => setTimeout(ok, 0));   // Oberfläche kurz atmen lassen
    }
  }
  await venc.flush();
  venc.close();
  if (fehler) throw fehler;
  if (!videoBeschreibung || !audioBeschreibung && ak.codec === "mp4a.40.2") throw new Error("Kodierer lieferte keine Beschreibung");

  fortschritt(1, "Datei wird gepackt …");
  return new Blob([mp4Bauen({
    breite: leinwand.width, hoehe: leinwand.height,
    video: videoChunks, videoBeschreibung,
    audio: audioChunks, audioBeschreibung, audioCodec: ak.codec,
    laenge,
  })], { type: "video/mp4" });
}

// ------------------------------------------------------------------ MP4-Datei bauen
// Einfache, nicht fragmentierte MP4: ftyp, moov (vorne, für schnellen Start), mdat.

const txt = (s) => [...s].map((c) => c.charCodeAt(0));
const u8 = (n) => [n & 255];
const u16 = (n) => [(n >> 8) & 255, n & 255];
const u24 = (n) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];

function box(typ, ...teile) {
  const inhalt = [];
  for (const t of teile) {
    if (t instanceof Uint8Array) for (let i = 0; i < t.length; i++) inhalt.push(t[i]);
    else for (const b of t) inhalt.push(b);
  }
  return [...u32(inhalt.length + 8), ...txt(typ), ...inhalt];
}
const vollBox = (typ, version, flags, ...teile) => box(typ, [version, ...u24(flags)], ...teile);
const MATRIX = [...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

function esds(asc) {
  const dsi = [0x05, asc.length, ...asc];
  const dcd = [0x04, 13 + dsi.length, 0x40, 0x15, ...u24(0), ...u32(192000), ...u32(192000), ...dsi];
  const sl = [0x06, 1, 0x02];
  const es = [0x03, 3 + dcd.length + sl.length, ...u16(0), 0, ...dcd, ...sl];
  return vollBox("esds", 0, 0, es);
}

function spur({ id, art, timescale, dauerMs, dauerTs, eintrag, zeiten, groessen, offsets, keys, breite, hoehe }) {
  const tkhd = vollBox("tkhd", 0, 3, u32(0), u32(0), u32(id), u32(0), u32(dauerMs), u32(0), u32(0), u16(0), u16(0),
    u16(art === "soun" ? 0x0100 : 0), u16(0), MATRIX, u32(art === "vide" ? breite << 16 : 0), u32(art === "vide" ? hoehe << 16 : 0));
  const mdhd = vollBox("mdhd", 0, 0, u32(0), u32(0), u32(timescale), u32(dauerTs), u16(0x55c4), u16(0));
  const hdlr = vollBox("hdlr", 0, 0, u32(0), txt(art), u32(0), u32(0), u32(0), txt(art === "vide" ? "VideoHandler\0" : "SoundHandler\0"));
  const kopf = art === "vide" ? vollBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)) : vollBox("smhd", 0, 0, u16(0), u16(0));
  const dinf = box("dinf", vollBox("dref", 0, 0, u32(1), vollBox("url ", 0, 1)));
  // stts: gleiche Dauern zusammenfassen
  const stts = [];
  for (const d of zeiten) { const l = stts[stts.length - 1]; if (l && l[1] === d) l[0]++; else stts.push([1, d]); }
  const teile = [
    vollBox("stsd", 0, 0, u32(1), eintrag),
    vollBox("stts", 0, 0, u32(stts.length), stts.flatMap(([n, d]) => [...u32(n), ...u32(d)])),
  ];
  if (keys) teile.push(vollBox("stss", 0, 0, u32(keys.length), keys.flatMap((k) => u32(k))));
  teile.push(
    vollBox("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1)),
    vollBox("stsz", 0, 0, u32(0), u32(groessen.length), groessen.flatMap((g) => u32(g))),
    vollBox("stco", 0, 0, u32(offsets.length), offsets.flatMap((o) => u32(o))),
  );
  return box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", kopf, dinf, box("stbl", ...teile))));
}

function mp4Bauen({ breite, hoehe, video, videoBeschreibung, audio, audioBeschreibung, audioCodec, laenge }) {
  video.sort((a, b) => a.zeit - b.zeit);
  audio.sort((a, b) => a.zeit - b.zeit);

  // Reihenfolge in mdat: nach Zeit verschachtelt
  const reihe = [];
  let vi = 0, ai = 0;
  while (vi < video.length || ai < audio.length) {
    if (ai >= audio.length || (vi < video.length && video[vi].zeit <= audio[ai].zeit)) reihe.push(["v", vi++]);
    else reihe.push(["a", ai++]);
  }

  const vTs = 90000;
  const vZeiten = video.map((c, i) => Math.round(((i + 1 < video.length ? video[i + 1].zeit : c.zeit + 1e6 / FPS) - c.zeit) * vTs / 1e6) || Math.round(vTs / FPS));
  const aZeiten = audio.map((c) => Math.round(((c.dauer || 0) * RATE) / 1e6) || 1024);
  const keys = video.map((c, i) => (c.key ? i + 1 : 0)).filter(Boolean);
  const dauerMs = Math.round(laenge * 1000);

  const avc1 = box("avc1", u32(0), u16(0), u16(1), new Array(16).fill(0), u16(breite), u16(hoehe),
    u32(0x00480000), u32(0x00480000), u32(0), u16(1), new Array(32).fill(0), u16(0x18), u16(0xffff),
    box("avcC", videoBeschreibung));
  const audioEintrag = audioCodec === "opus"
    ? box("Opus", u32(0), u16(0), u16(1), u32(0), u32(0), u16(2), u16(16), u16(0), u16(0), u32(RATE << 16 >>> 0),
      box("dOps", [0, 2, ...u16(312), ...u32(RATE), ...u16(0), 0]))
    : box("mp4a", u32(0), u16(0), u16(1), u32(0), u32(0), u16(2), u16(16), u16(0), u16(0), u32((RATE << 16) >>> 0), esds([...audioBeschreibung]));

  const bauen = (vOff, aOff) => {
    const ftyp = box("ftyp", txt("isom"), u32(512), txt("isom"), txt("iso2"), txt("avc1"), txt("mp41"));
    const mvhd = vollBox("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(dauerMs), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(3));
    const moov = box("moov", mvhd,
      spur({ id: 1, art: "vide", timescale: vTs, dauerMs, dauerTs: Math.round(laenge * vTs), eintrag: avc1, zeiten: vZeiten, groessen: video.map((c) => c.daten.length), offsets: vOff, keys, breite, hoehe }),
      spur({ id: 2, art: "soun", timescale: RATE, dauerMs, dauerTs: aZeiten.reduce((a, b) => a + b, 0), eintrag: audioEintrag, zeiten: aZeiten, groessen: audio.map((c) => c.daten.length), offsets: aOff }));
    return { ftyp, moov };
  };

  // erst mit Platzhaltern bauen, um die Größe von moov zu kennen
  const leer = bauen(video.map(() => 0), audio.map(() => 0));
  const kopfGroesse = leer.ftyp.length + leer.moov.length + 8;
  const vOff = new Array(video.length), aOff = new Array(audio.length);
  let pos = kopfGroesse, mdatGroesse = 0;
  for (const [art, i] of reihe) {
    const c = art === "v" ? video[i] : audio[i];
    if (art === "v") vOff[i] = pos; else aOff[i] = pos;
    pos += c.daten.length; mdatGroesse += c.daten.length;
  }
  const { ftyp, moov } = bauen(vOff, aOff);

  const datei = new Uint8Array(ftyp.length + moov.length + 8 + mdatGroesse);
  let p = 0;
  datei.set(ftyp, p); p += ftyp.length;
  datei.set(moov, p); p += moov.length;
  datei.set([...u32(mdatGroesse + 8), ...txt("mdat")], p); p += 8;
  for (const [art, i] of reihe) { const d = (art === "v" ? video[i] : audio[i]).daten; datei.set(d, p); p += d.length; }
  return datei;
}
