// TikTok-Dienst für den Video-Maker – läuft kostenlos als Cloudflare Worker.
//
// Warum ein eigener kleiner Dienst? Für die TikTok-Schnittstelle braucht man einen geheimen
// Schlüssel (Client Secret). Der darf nicht auf die öffentliche Seite. Dieser Worker hält ihn
// geheim, meldet sich einmal bei TikTok an und erledigt danach:
//
//   GET  /login          einmal aufrufen und mit dem TikTok-Konto zustimmen
//   GET  /callback       Rücksprung von TikTok (nicht selbst aufrufen)
//   GET  /status         ist ein Konto verbunden?
//   GET  /videos         Liste der öffentlichen Videos (mit Aufrufen, Likes …)
//   POST /entwurf        Video als Entwurf in die TikTok-App schicken          (nur mit GitHub-Anmeldung)
//   GET  /entwurf?id=…   Stand des Entwurf-Uploads                              (nur mit GitHub-Anmeldung)
//   POST /plan           geplante Videos melden – für die Handy-Erinnerung     (nur mit GitHub-Anmeldung)
//   GET  /test-hinweis   schickt eine Test-Nachricht ans Handy                  (nur mit GitHub-Anmeldung)
//   alle 15 Minuten      Handy-Hinweise über ntfy:
//                          ✅ geplantes Video ist online   ⚠ geplantes Video fehlt nach 30 Min.
//                          🎉 Aufruf-Meilensteine          🚀 Video geht gerade viral
//                          👥 Follower-Meilensteine        📊 Tagesrückblick um 22 Uhr
//
// Einstellungen im Worker (siehe ANLEITUNG.md):
//   TIKTOK_CLIENT_KEY      (Geheimnis) Client Key aus dem TikTok-Entwicklerportal
//   TIKTOK_CLIENT_SECRET   (Geheimnis) Client Secret aus dem TikTok-Entwicklerportal
//   ERLAUBTE_SEITE         (Text) https://heinr2ch.github.io
//   GITHUB_NUTZER          (Text) heinr2ch – nur wer mit diesem GitHub-Konto angemeldet ist, darf hochladen
//   NTFY_THEMA             (Geheimnis) Name des Kanals in der ntfy-App fürs Handy
//   NTFY_TOKEN             (Geheimnis, optional) Zugangs-Token eines kostenlosen ntfy.sh-Kontos
//   TIKTOK                 (KV-Speicher) Anmelde-Daten, Video-Liste, Plan

const FELDER = "id,title,video_description,create_time,share_url,cover_image_url,duration,view_count,like_count,comment_count,share_count";
const CACHE_SEK = 120;            // so lange wird die Video-Liste zwischengespeichert
const MAX_SEITEN = 15;            // 15 × 20 = bis zu 300 Videos
const KULANZ_MIN = 30;            // so lange nach der geplanten Zeit warten, bevor ein Hinweis kommt
const MB = 1024 * 1024;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = {
      "Access-Control-Allow-Origin": env.ERLAUBTE_SEITE || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-GitHub-Token, X-Dateiname",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    try {
      const pfad = url.pathname;
      if (pfad === "/login") return login(url, env);
      if (pfad === "/callback") return await callback(url, env);
      if (pfad === "/status") {
        const t = await env.TIKTOK.get("token", "json");
        const lauf = await env.TIKTOK.get("lauf", "json");
        return json({ verbunden: !!t, seit: t?.verbunden || null, rechte: t?.rechte || "", hinweise: !!env.NTFY_THEMA, letzterLauf: lauf }, 200, cors);
      }
      if (pfad === "/videos") return json(await videos(env, url.searchParams.has("frisch")), 200, cors);

      // ab hier nur für dich (GitHub-Anmeldung aus dem Video-Maker)
      if (["/entwurf", "/entwurf-log", "/plan", "/test-hinweis"].includes(pfad)) {
        await githubPruefen(req, env);
        if (pfad === "/entwurf" && req.method === "POST") return json(await entwurfHochladen(req, env), 200, cors);
        if (pfad === "/entwurf") return json(await entwurfStand(env, url.searchParams.get("id")), 200, cors);
        if (pfad === "/entwurf-log") return json((await env.TIKTOK.get("uploads", "json")) || [], 200, cors);
        if (pfad === "/plan" && req.method === "POST") return json(await planSpeichern(req, env), 200, cors);
        if (pfad === "/test-hinweis") {
          await hinweis(env, "✅ Test vom Video-Maker", "Hinweise sind aktiv: Video online/fehlt, Meilensteine, viral, Follower und Tagesrückblick um 22 Uhr.");
          return json({ ok: true, ntfy: NTFY_LOG.splice(0) }, 200, cors);
        }
      }
      return seite("TikTok-Dienst", `<p>Dieser Dienst läuft. <a href="/login">Mit TikTok verbinden</a></p>`);
    } catch (e) {
      const status = e.code === "nicht_verbunden" ? 401 : e.code === "verboten" ? 403 : 502;
      return json({ fehler: e.message, code: e.code || "fehler" }, status, cors);
    }
  },

  // Zeitplan (in Cloudflare: Trigger → Cron „*/15 * * * *“)
  async scheduled(ereignis, env, ctx) {
    ctx.waitUntil(alle15Minuten(env));
  },
};

// ------------------------------------------------------------------ Anmeldung bei TikTok
async function login(url, env) {
  const state = crypto.randomUUID();
  await env.TIKTOK.put("state:" + state, "1", { expirationTtl: 600 });
  const ziel = new URL("https://www.tiktok.com/v2/auth/authorize/");
  ziel.searchParams.set("client_key", env.TIKTOK_CLIENT_KEY);
  ziel.searchParams.set("scope", "user.info.basic,user.info.stats,video.list,video.upload");
  ziel.searchParams.set("response_type", "code");
  ziel.searchParams.set("redirect_uri", url.origin + "/callback");
  ziel.searchParams.set("state", state);
  return Response.redirect(ziel.toString(), 302);
}

async function callback(url, env) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return seite("Nicht verbunden", `<p>TikTok meldet: ${esc(url.searchParams.get("error_description") || url.searchParams.get("error"))}</p>`);
  if (!code || !state || !(await env.TIKTOK.get("state:" + state))) return seite("Nicht verbunden", `<p>Der Link ist abgelaufen. <a href="/login">Nochmal versuchen</a></p>`);
  await env.TIKTOK.delete("state:" + state);
  const t = await tokenHolen(env, { grant_type: "authorization_code", code, redirect_uri: url.origin + "/callback" });
  await tokenMerken(env, t, Date.now());
  await env.TIKTOK.delete("videos");
  return seite("✅ Verbunden", `<p>Dein TikTok-Konto ist verbunden. Du kannst dieses Fenster schließen.</p><p style="color:#999">Rechte: ${esc(t.scope || "")}</p>`);
}

async function tokenHolen(env, felder) {
  const r = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, ...felder }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    const f = new Error("TikTok-Anmeldung ging nicht: " + (d.error_description || d.error || r.status));
    f.code = d.error === "invalid_grant" ? "nicht_verbunden" : "fehler";
    throw f;
  }
  return d;
}

async function tokenMerken(env, d, verbunden) {
  const jetzt = Date.now();
  await env.TIKTOK.put("token", JSON.stringify({
    access: d.access_token,
    accessBis: jetzt + (d.expires_in - 120) * 1000,
    refresh: d.refresh_token,
    refreshBis: jetzt + (d.refresh_expires_in || 0) * 1000,
    openId: d.open_id,
    rechte: d.scope || "",
    verbunden,
  }));
}

async function gueltigerToken(env) {
  const t = await env.TIKTOK.get("token", "json");
  if (!t) { const f = new Error("Noch kein TikTok-Konto verbunden."); f.code = "nicht_verbunden"; throw f; }
  if (Date.now() < t.accessBis) return t.access;
  const neu = await tokenHolen(env, { grant_type: "refresh_token", refresh_token: t.refresh });
  await tokenMerken(env, neu, t.verbunden);
  return neu.access_token;
}

// ------------------------------------------------------------------ Wer darf hochladen? (GitHub-Anmeldung)
async function githubPruefen(req, env) {
  const token = req.headers.get("X-GitHub-Token") || "";
  const verboten = (t) => { const f = new Error(t); f.code = "verboten"; return f; };
  if (!token) throw verboten("Bitte im Video-Maker anmelden.");
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (await env.TIKTOK.get("gh:" + hash)) return;
  const r = await fetch("https://api.github.com/user", { headers: { Authorization: "Bearer " + token, "User-Agent": "videomaker-tiktok", Accept: "application/vnd.github+json" } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.login || d.login.toLowerCase() !== String(env.GITHUB_NUTZER || "").toLowerCase()) throw verboten("Kein Zugriff – falsches Konto.");
  await env.TIKTOK.put("gh:" + hash, "1", { expirationTtl: 6 * 3600 });
}

// ------------------------------------------------------------------ Videos
async function videos(env, frisch) {
  if (!frisch) {
    const c = await env.TIKTOK.get("videos", "json");
    if (c && Date.now() - c.abgerufen < CACHE_SEK * 1000) return c;
  }
  const token = await gueltigerToken(env);
  const liste = [];
  let cursor = null;
  for (let i = 0; i < MAX_SEITEN; i++) {
    const r = await fetch("https://open.tiktokapis.com/v2/video/list/?fields=" + FELDER, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || (d.error && d.error.code !== "ok")) throw new Error("TikTok-Videoliste ging nicht: " + (d.error?.message || d.error?.code || r.status));
    liste.push(...(d.data?.videos || []));
    if (!d.data?.has_more) break;
    cursor = d.data.cursor;
  }
  const ergebnis = {
    abgerufen: Date.now(),
    videos: liste.map((v) => ({
      id: String(v.id),
      titel: v.title || "",
      text: v.video_description || "",
      zeit: (v.create_time || 0) * 1000,
      link: v.share_url || "",
      cover: v.cover_image_url || "",
      dauer: v.duration || 0,
      aufrufe: v.view_count ?? null,
      likes: v.like_count ?? null,
      kommentare: v.comment_count ?? null,
      geteilt: v.share_count ?? null,
    })),
  };
  await env.TIKTOK.put("videos", JSON.stringify(ergebnis));
  return ergebnis;
}

// ------------------------------------------------------------------ Entwurf in die TikTok-App schicken
async function entwurfHochladen(req, env) {
  const daten = await req.arrayBuffer();
  const groesse = daten.byteLength;
  if (groesse < 1000) throw new Error("Keine Video-Datei bekommen.");
  // TikTok-Regeln: bis 64 MB in einem Stück, sonst Stücke à 10 MB (das letzte nimmt den Rest)
  const stueck = groesse <= 64 * MB ? groesse : 10 * MB;
  const anzahl = groesse <= 64 * MB ? 1 : Math.floor(groesse / stueck);
  const token = await gueltigerToken(env);
  const r = await fetch("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: groesse, chunk_size: stueck, total_chunk_count: anzahl } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || (d.error && d.error.code !== "ok") || !d.data?.upload_url) {
    const f = new Error("TikTok nimmt den Entwurf nicht an: " + (d.error?.message || d.error?.code || r.status));
    if (d.error?.code === "scope_not_authorized") f.message = "Für Entwürfe fehlt noch die Freigabe – bitte den TikTok-Dienst neu verbinden (/login).";
    if (d.error?.code === "spam_risk_too_many_pending_share") f.message = "TikTok erlaubt nur 5 offene Entwürfe gleichzeitig. Öffne in TikTok unter Posteingang → Systembenachrichtigungen die wartenden Videos und speichere oder poste sie – oder versuch es morgen wieder.";
    throw f;
  }
  const typ = (req.headers.get("Content-Type") || "video/mp4").split(";")[0];
  const log = { zeit: Date.now(), id: d.data.publish_id, groesse, teile: [] };
  try {
    for (let i = 0; i < anzahl; i++) {
      const von = i * stueck;
      const bis = i === anzahl - 1 ? groesse : von + stueck;
      const letzter = i === anzahl - 1;
      let status = 0, bereich = "", text = "";
      for (let versuch = 1; versuch <= 4; versuch++) {      // bei Serverfehlern bis zu 4 Versuche
        const up = await fetch(d.data.upload_url, {
          method: "PUT",
          headers: { "Content-Type": typ, "Content-Length": String(bis - von), "Content-Range": `bytes ${von}-${bis - 1}/${groesse}` },
          body: new Uint8Array(daten, von, bis - von),
        });
        status = up.status; bereich = up.headers.get("Content-Range") || ""; text = (await up.text().catch(() => "")).slice(0, 200);
        log.teile.push({ teil: i + 1, versuch, status, bereich, text });
        if (status < 500) break;
        await new Promise((ok) => setTimeout(ok, 1500 * versuch));
      }
      const erwartet = letzter ? 201 : 206;
      if (status !== erwartet && !(letzter && status === 200)) {
        throw new Error(`Hochladen zu TikTok ging nicht (Teil ${i + 1}/${anzahl}: ${status}${bereich ? ", " + bereich : ""}${text ? ", " + text : ""}).`);
      }
    }
    log.ok = true;
    return { ok: true, id: d.data.publish_id };
  } catch (e) {
    log.fehler = e.message;
    throw e;
  } finally {
    const alt = (await env.TIKTOK.get("uploads", "json")) || [];
    await env.TIKTOK.put("uploads", JSON.stringify([log, ...alt].slice(0, 20)));
  }
}

async function entwurfStand(env, id) {
  if (!id) throw new Error("id fehlt");
  const token = await gueltigerToken(env);
  const r = await fetch("https://open.tiktokapis.com/v2/post/publish/status/fetch/", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ publish_id: id }),
  });
  const d = await r.json().catch(() => ({}));
  return { status: d.data?.status || "UNBEKANNT", grund: d.data?.fail_reason || "" };
}

// ------------------------------------------------------------------ Handy-Erinnerung
// Der Video-Maker meldet die geplanten Videos: [{ id, name, zeit }]
async function planSpeichern(req, env) {
  const neu = await req.json();
  if (!Array.isArray(neu)) throw new Error("Liste erwartet");
  const alt = (await env.TIKTOK.get("plan", "json")) || [];
  const gemeldet = new Map(alt.filter((p) => p.gemeldet).map((p) => [p.id + "@" + p.zeit, p.gemeldet]));
  const plan = neu.slice(0, 200).map((p) => ({
    id: String(p.id), name: String(p.name || "").slice(0, 120), zeit: Number(p.zeit) || 0,
    gemeldet: gemeldet.get(p.id + "@" + p.zeit) || null,
  }));
  await env.TIKTOK.put("plan", JSON.stringify(plan));
  return { ok: true, anzahl: plan.length };
}

const normal = (t) => String(t || "").toLowerCase().replace(/#[\p{L}\p{N}_]+/gu, " ").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();

// Protokoll des letzten Laufs – sichtbar unter /status (hilft bei der Fehlersuche)
const NTFY_LOG = [];
async function alle15Minuten(env) {
  const lauf = { start: Date.now(), schritt: "videos holen", fehler: [] };
  if (!env.NTFY_THEMA) { lauf.fehler.push("NTFY_THEMA fehlt"); await env.TIKTOK.put("lauf", JSON.stringify(lauf)); return; }
  await env.TIKTOK.put("lauf", JSON.stringify(lauf));
  let liste;
  try { liste = (await videos(env, true)).videos; }
  catch (e) { lauf.fehler.push("Videos: " + e.message); await env.TIKTOK.put("lauf", JSON.stringify(lauf)); return; }
  // nur die letzten 60 Tage auswerten (alte Videos kosten nur Rechenzeit)
  const neu = liste.filter((v) => v.zeit > Date.now() - 60 * 86400000);
  for (const [name, a] of [["plan", () => planPruefen(env, liste)], ["statistik", () => statistik(env, neu)]]) {
    lauf.schritt = name;
    try { await a(); } catch (e) { lauf.fehler.push(name + ": " + e.message); }
  }
  lauf.schritt = "fertig";
  lauf.ende = Date.now();
  lauf.videos = liste.length;
  lauf.ntfy = NTFY_LOG.splice(0);
  await env.TIKTOK.put("lauf", JSON.stringify(lauf));
}

const uhrzeit = (ms) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const zahl = (n) => Number(n || 0).toLocaleString("de-DE");

async function planPruefen(env, liste) {
  const plan = (await env.TIKTOK.get("plan", "json")) || [];
  const jetzt = Date.now();
  // offen = noch nichts gemeldet, oder als fehlend gemeldet (kommt vielleicht doch noch)
  const offen = plan.filter((p) => p.zeit && p.zeit <= jetzt && p.zeit > jetzt - 24 * 3600000 && p.gemeldet !== "online");
  let geaendert = false;
  const vergeben = new Set();
  // erst nach Namen zuordnen, dann nach Uhrzeit – jedes Video nur einmal
  const treffer = new Map();
  for (const p of offen) {
    const name = normal(p.name);
    const v = name.length >= 12 && liste.find((v) => !vergeben.has(v.id) && normal(v.titel + " " + v.text).includes(name));
    if (v) { treffer.set(p, v); vergeben.add(v.id); }
  }
  for (const p of offen.sort((a, b) => a.zeit - b.zeit)) {
    if (treffer.has(p)) continue;
    const v = liste.find((v) => !vergeben.has(v.id) && Math.abs(v.zeit - p.zeit) <= 20 * 60000);
    if (v) { treffer.set(p, v); vergeben.add(v.id); }
  }
  for (const p of offen) {
    const v = treffer.get(p);
    if (v) {
      // die „ist online“-Meldung kommt aus statistik() (jedes neue Video) – hier nur merken
      p.gemeldet = "online"; geaendert = true;
    } else if (!p.gemeldet && p.zeit + KULANZ_MIN * 60000 < jetzt) {
      await hinweis(env, "⚠ Video nicht online", `„${p.name}“ war für ${uhrzeit(p.zeit)} Uhr geplant, ist aber nicht auf TikTok zu sehen.`, ["warning"], 4);
      p.gemeldet = "fehlt"; geaendert = true;
    }
  }
  if (geaendert) await env.TIKTOK.put("plan", JSON.stringify(plan));
}

// ------------------------------------------------------------------ Meilensteine, viral, Follower, Tagesrückblick
const AUFRUF_STUFEN = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000];
const FOLLOWER_STUFEN = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
const VIRAL_PRO_STUNDE = 1000;     // so viele neue Aufrufe in einer Stunde = „geht gerade viral“
const VIRAL_PAUSE_STD = 6;         // danach frühestens wieder melden
const RUECKBLICK_STUNDE = 22;

const stufe = (wert, stufen) => stufen.filter((s) => wert >= s).length;   // 0 = noch keine erreicht
const kurz = (v) => (v.titel || v.text || "Dein Video").replace(/#[\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Dein Video";
function berlin(ms) {
  const t = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(new Date(ms));
  const g = (n) => t.find((x) => x.type === n)?.value;
  return { datum: `${g("year")}-${g("month")}-${g("day")}`, stunde: Number(g("hour")) % 24 };
}

async function follower(env) {
  const t = await env.TIKTOK.get("token", "json");
  if (!t || !String(t.rechte).includes("user.info.stats")) return null;   // Freigabe fehlt → einfach überspringen
  const token = await gueltigerToken(env);
  const r = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=follower_count", { headers: { Authorization: "Bearer " + token } });
  const d = await r.json().catch(() => ({}));
  return d.data?.user?.follower_count ?? null;
}

async function statistik(env, liste) {
  const jetzt = Date.now();
  const st = (await env.TIKTOK.get("statistik", "json")) || { v: {}, f: null, tag: null };
  const erster = !st.start;            // beim allerersten Lauf nur merken, nichts melden
  st.start = st.start || jetzt;
  const STUFEN_VERSION = 2;            // Stufen geändert → Stand einmal still neu setzen (keine doppelten Meldungen)
  if (st.stufen !== STUFEN_VERSION) {
    for (const v of liste) if (st.v[v.id] && v.aufrufe != null) st.v[v.id].m = stufe(v.aufrufe, AUFRUF_STUFEN);
    st.stufen = STUFEN_VERSION;
  }
  const meldungen = [];

  for (const v of liste) {
    if (v.aufrufe == null) continue;
    if (!st.v[v.id] && !erster && v.zeit > jetzt - 24 * 3600000) {
      // neu aufgetaucht = geplantes (oder direkt gepostetes) Video ist jetzt online
      meldungen.push(["✅ Video ist online", `„${kurz(v)}“ ist seit ${uhrzeit(v.zeit)} Uhr auf TikTok zu sehen.`, ["white_check_mark"], 3, v.link]);
    }
    const s = st.v[v.id] || (st.v[v.id] = { m: stufe(v.aufrufe, AUFRUF_STUFEN), h: [], viral: 0 });
    // Meilenstein
    const m = stufe(v.aufrufe, AUFRUF_STUFEN);
    if (m > s.m) {
      if (!erster) meldungen.push(["🎉 " + zahl(AUFRUF_STUFEN[m - 1]) + " Aufrufe!", `„${kurz(v)}“ hat ${zahl(AUFRUF_STUFEN[m - 1])} Aufrufe geknackt (jetzt ${zahl(v.aufrufe)}, ${zahl(v.likes)} Likes).`, ["tada"], 4, v.link]);
      s.m = m;
    }
    // viral: Zuwachs in der letzten Stunde
    s.h = [...s.h.filter(([t]) => t > jetzt - 2 * 3600000), [jetzt, v.aufrufe]];
    const alt = s.h.find(([t]) => t <= jetzt - 55 * 60000);
    if (alt) {
      const plus = v.aufrufe - alt[1];
      const proStd = Math.round(plus / ((jetzt - alt[0]) / 3600000));
      if (proStd >= VIRAL_PRO_STUNDE && jetzt - (s.viral || 0) > VIRAL_PAUSE_STD * 3600000) {
        meldungen.push(["🚀 Video geht gerade ab", `„${kurz(v)}“: +${zahl(proStd)} Aufrufe in der letzten Stunde (jetzt ${zahl(v.aufrufe)}). Guter Moment, auf Kommentare zu antworten!`, ["rocket"], 5, v.link]);
        s.viral = jetzt;
      }
    }
  }
  // alte Videos ohne Daten nicht ewig mitschleppen
  const ids = new Set(liste.map((v) => v.id));
  for (const id of Object.keys(st.v)) if (!ids.has(id)) delete st.v[id];

  // Follower
  let fol = null;
  try { fol = await follower(env); } catch (e) { /* egal */ }
  if (fol != null) {
    const m = stufe(fol, FOLLOWER_STUFEN);
    if (st.f == null) st.f = m;
    else if (m > st.f) {
      meldungen.push(["👥 " + zahl(FOLLOWER_STUFEN[m - 1]) + " Follower!", `Clever gespart hat jetzt ${zahl(fol)} Follower. Weiter so!`, ["busts_in_silhouette"], 4]);
      st.f = m;
    }
  }

  // Tagesrückblick: Stand zu Tagesbeginn merken, um 22 Uhr vergleichen
  const b = berlin(jetzt);
  const stand = () => ({ datum: b.datum, aufrufe: Object.fromEntries(liste.map((v) => [v.id, [v.aufrufe || 0, v.likes || 0, v.kommentare || 0]])), follower: fol, gesendet: false });
  if (!st.tag || st.tag.datum !== b.datum) st.tag = stand();
  else if (b.stunde >= RUECKBLICK_STUNDE && !st.tag.gesendet) {
    let aufrufe = 0, likes = 0, komm = 0, bestes = null;
    for (const v of liste) {
      const [a0, l0, k0] = st.tag.aufrufe[v.id] || [0, 0, 0];
      const plus = (v.aufrufe || 0) - a0;
      aufrufe += plus; likes += (v.likes || 0) - l0; komm += (v.kommentare || 0) - k0;
      if (!bestes || plus > bestes.plus) bestes = { v, plus };
    }
    const neu = liste.filter((v) => berlin(v.zeit).datum === b.datum).length;
    const zeilen = [
      `👀 ${zahl(aufrufe)} Aufrufe · ❤️ ${zahl(likes)} Likes · 💬 ${zahl(komm)} Kommentare`,
      neu ? `🎬 ${neu} neue${neu === 1 ? "s" : ""} Video${neu === 1 ? "" : "s"} heute` : "🎬 heute kein neues Video",
    ];
    if (fol != null && st.tag.follower != null) zeilen.push(`👥 ${fol - st.tag.follower >= 0 ? "+" : ""}${zahl(fol - st.tag.follower)} Follower (jetzt ${zahl(fol)})`);
    if (bestes && bestes.plus > 0) zeilen.push(`🏆 Bestes Video: „${kurz(bestes.v)}“ (+${zahl(bestes.plus)})`);
    meldungen.push(["📊 Dein Tag auf TikTok", zeilen.join("\n"), ["bar_chart"], 3, "https://heinr2ch.github.io/lan-spiele/projekte.html"]);
    st.tag.gesendet = true;
  }

  await env.TIKTOK.put("statistik", JSON.stringify(st));
  for (const m of meldungen.slice(0, 8)) await hinweis(env, ...m);
}

async function hinweis(env, titel, text, tags = ["clapper"], prio = 3, link = "") {
  if (!env.NTFY_THEMA) throw new Error("Für Handy-Hinweise fehlt NTFY_THEMA.");
  const kopf = { "Content-Type": "application/json" };
  if (env.NTFY_TOKEN) kopf.Authorization = "Bearer " + env.NTFY_TOKEN;   // optional: eigenes ntfy-Konto (höhere Limits)
  const r = await fetch("https://ntfy.sh/", {
    method: "POST",
    headers: kopf,
    body: JSON.stringify({ topic: env.NTFY_THEMA, title: titel, message: text, tags, priority: prio, click: link || "https://heinr2ch.github.io/lan-spiele/projekte.html" }),
  });
  const eintrag = { titel, status: r.status };
  if (!r.ok) eintrag.antwort = (await r.text().catch(() => "")).slice(0, 200);
  NTFY_LOG.push(eintrag);
  if (!r.ok) throw new Error(`ntfy antwortet ${r.status}: ${eintrag.antwort}`);
}

// ------------------------------------------------------------------ Helfer
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const seite = (titel, inhalt) => new Response(
  `<!DOCTYPE html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titel}</title>
  <body style="font-family:system-ui;background:#0d0e13;color:#eee;padding:40px;max-width:560px;margin:auto;line-height:1.5"><h1>${titel}</h1>${inhalt}
  <style>a{color:#3d8bff}</style></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8" } });
