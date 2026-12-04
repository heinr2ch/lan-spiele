// TikTok-Abgleich für den Video-Maker – läuft kostenlos als Cloudflare Worker.
//
// Warum ein eigener kleiner Dienst? Für die TikTok-Schnittstelle braucht man einen geheimen
// Schlüssel (Client Secret). Der darf nicht auf die öffentliche Seite. Dieser Worker hält ihn
// geheim, meldet sich einmal bei TikTok an und liefert danach nur die Liste deiner öffentlichen Videos.
//
//   /login     → einmal aufrufen und mit dem TikTok-Konto zustimmen
//   /callback  → Rücksprung von TikTok (nicht selbst aufrufen)
//   /videos    → Liste der Videos als JSON (das ruft der Video-Maker ab)
//   /status    → zeigt, ob ein Konto verbunden ist
//
// Einstellungen im Worker (siehe ANLEITUNG.md):
//   TIKTOK_CLIENT_KEY      (Secret)  Client Key aus dem TikTok-Entwicklerportal
//   TIKTOK_CLIENT_SECRET   (Secret)  Client Secret aus dem TikTok-Entwicklerportal
//   ERLAUBTE_SEITE         (Variable) z. B. https://heinr2ch.github.io
//   TIKTOK                 (KV-Speicher) hier werden die Anmelde-Daten gespeichert

const FELDER = "id,title,video_description,create_time,share_url,cover_image_url,duration,view_count,like_count,comment_count,share_count";
const CACHE_SEK = 120;        // so lange wird die Liste zwischengespeichert
const MAX_SEITEN = 15;        // 15 × 20 = bis zu 300 Videos

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = {
      "Access-Control-Allow-Origin": env.ERLAUBTE_SEITE || "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    try {
      if (url.pathname === "/login") return login(url, env);
      if (url.pathname === "/callback") return await callback(url, env);
      if (url.pathname === "/videos") return json(await videos(env, url.searchParams.has("frisch")), 200, cors);
      if (url.pathname === "/status") {
        const t = await env.TIKTOK.get("token", "json");
        return json({ verbunden: !!t, seit: t?.verbunden || null }, 200, cors);
      }
      return seite("TikTok-Abgleich", `<p>Dieser Dienst läuft. <a href="/login">Mit TikTok verbinden</a></p>`);
    } catch (e) {
      return json({ fehler: e.message, code: e.code || "fehler" }, e.code === "nicht_verbunden" ? 401 : 502, cors);
    }
  },
};

// ------------------------------------------------------------------ Anmeldung
async function login(url, env) {
  const state = crypto.randomUUID();
  await env.TIKTOK.put("state:" + state, "1", { expirationTtl: 600 });
  const ziel = new URL("https://www.tiktok.com/v2/auth/authorize/");
  ziel.searchParams.set("client_key", env.TIKTOK_CLIENT_KEY);
  ziel.searchParams.set("scope", "user.info.basic,video.list");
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
  return seite("✅ Verbunden", `<p>Dein TikTok-Konto ist verbunden. Du kannst dieses Fenster schließen und im Video-Maker auf „TikTok abgleichen“ tippen.</p>`);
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

// ------------------------------------------------------------------ Helfer
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const seite = (titel, inhalt) => new Response(
  `<!DOCTYPE html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titel}</title>
  <body style="font-family:system-ui;background:#0d0e13;color:#eee;padding:40px;max-width:560px;margin:auto;line-height:1.5"><h1>${titel}</h1>${inhalt}
  <style>a{color:#3d8bff}</style></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8" } });
