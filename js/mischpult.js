// Mischpult: Fader (in dB), Stummschalter und Pegelanzeigen für Stimme, Musik, Effekte und Gesamt.

export const KANAELE_MIX = [
  { id: "stimme", name: "Stimme", symbol: "🎙", standard: 0 },
  { id: "musik", name: "Musik", symbol: "🎵", standard: -20 },
  { id: "sfx", name: "Effekte", symbol: "✨", standard: -4.5 },
  { id: "gesamt", name: "Gesamt", symbol: "🔊", standard: 0 },
];
export const MIN_DB = -40, MAX_DB = 6;
const METER_MIN = -48, METER_MAX = 6;
const SKALA = [6, 0, -6, -12, -20, -30, -40];

export const dbZuLin = (db) => (db <= MIN_DB ? 0 : Math.pow(10, db / 20));
export const linZuDb = (v) => (v > 0 ? Math.max(MIN_DB, Math.min(MAX_DB, 20 * Math.log10(v))) : MIN_DB);

export class Mischpult {
  constructor(el, { onAenderung = () => {} } = {}) {
    this.el = el;
    this.onAenderung = onAenderung;
    this.werte = Object.fromEntries(KANAELE_MIX.map((k) => [k.id, k.standard]));
    this.stumm = {};
    this.busse = null;
    this.pegel = {};   // id → { db, spitze, spitzeZeit }
    this.bauen();
  }

  // ---- Werte
  gain(id) { return this.stumm[id] ? 0 : dbZuLin(this.werte[id]); }
  holen() { return { werte: { ...this.werte }, stumm: { ...this.stumm } }; }
  setzen(mix) {
    this.werte = Object.fromEntries(KANAELE_MIX.map((k) => [k.id, mix?.werte?.[k.id] ?? k.standard]));
    this.stumm = { ...(mix?.stumm || {}) };
    this.anzeigen();
    this.liveAnwenden();
  }
  zuruecksetzen() {
    this.setzen(null);
    this.onAenderung();
  }

  // ---- Oberfläche
  bauen() {
    this.el.innerHTML = KANAELE_MIX.map((k) => `
      <div class="mix-kanal ${k.id === "gesamt" ? "gesamt" : ""}" data-id="${k.id}">
        <div class="mix-name">${k.symbol} ${k.name}</div>
        <div class="mix-db">0 dB</div>
        <div class="mix-mitte">
          <div class="mix-skala">${SKALA.map((d) => `<span style="top:${this.yAnteil(d) * 100}%">${d === -40 ? "∞" : (d > 0 ? "+" : "") + d}</span>`).join("")}</div>
          <div class="mix-fader" tabindex="0" role="slider" aria-label="${k.name}" aria-valuemin="${MIN_DB}" aria-valuemax="${MAX_DB}">
            <div class="mix-schiene"></div>
            <div class="mix-nullstrich" style="top:${this.yAnteil(0) * 100}%"></div>
            <div class="mix-knopf"></div>
          </div>
          <canvas class="mix-meter" width="28" height="200"></canvas>
        </div>
        <button class="mix-stumm klein" title="Stumm">M</button>
      </div>`).join("");

    for (const kanal of this.el.querySelectorAll(".mix-kanal")) {
      const id = kanal.dataset.id;
      const fader = kanal.querySelector(".mix-fader");
      const setzeAusY = (clientY) => {
        const r = fader.getBoundingClientRect();
        const a = Math.max(0, Math.min(1, (clientY - r.top) / r.height));
        let db = MAX_DB - a * (MAX_DB - MIN_DB);
        db = Math.round(db * 2) / 2;
        if (Math.abs(db) < 0.75) db = 0;   // rastet bei 0 dB ein
        this.wertSetzen(id, db);
      };
      fader.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        fader.setPointerCapture(e.pointerId);
        fader.classList.add("aktiv");
        setzeAusY(e.clientY);
        const bewegen = (ev) => setzeAusY(ev.clientY);
        const los = () => { fader.classList.remove("aktiv"); fader.removeEventListener("pointermove", bewegen); fader.removeEventListener("pointerup", los); fader.removeEventListener("pointercancel", los); };
        fader.addEventListener("pointermove", bewegen);
        fader.addEventListener("pointerup", los);
        fader.addEventListener("pointercancel", los);
      });
      fader.addEventListener("dblclick", () => this.wertSetzen(id, KANAELE_MIX.find((k) => k.id === id).standard));
      fader.addEventListener("wheel", (e) => { e.preventDefault(); this.wertSetzen(id, this.werte[id] + (e.deltaY < 0 ? 0.5 : -0.5)); }, { passive: false });
      fader.addEventListener("keydown", (e) => {
        const schritt = e.shiftKey ? 3 : 0.5;
        if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); this.wertSetzen(id, this.werte[id] + schritt); }
        if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); this.wertSetzen(id, this.werte[id] - schritt); }
      });
      kanal.querySelector(".mix-stumm").addEventListener("click", () => {
        this.stumm[id] = !this.stumm[id];
        this.anzeigen(); this.liveAnwenden(); this.onAenderung();
      });
    }
    this.anzeigen();
  }

  yAnteil(db) { return (MAX_DB - Math.max(MIN_DB, Math.min(MAX_DB, db))) / (MAX_DB - MIN_DB); }

  wertSetzen(id, db) {
    db = Math.max(MIN_DB, Math.min(MAX_DB, db));
    if (db === this.werte[id]) return;
    this.werte[id] = db;
    this.anzeigen(); this.liveAnwenden(); this.onAenderung();
  }

  anzeigen() {
    for (const kanal of this.el.querySelectorAll(".mix-kanal")) {
      const id = kanal.dataset.id;
      const db = this.werte[id];
      kanal.querySelector(".mix-knopf").style.top = `${this.yAnteil(db) * 100}%`;
      kanal.querySelector(".mix-db").textContent = this.stumm[id] ? "stumm" : db <= MIN_DB ? "−∞" : `${db > 0 ? "+" : ""}${db.toFixed(1).replace(".", ",")} dB`;
      kanal.querySelector(".mix-fader").setAttribute("aria-valuenow", db);
      kanal.classList.toggle("ist-stumm", !!this.stumm[id]);
      kanal.querySelector(".mix-stumm").classList.toggle("an", !!this.stumm[id]);
    }
  }

  // ---- Verbindung zur laufenden Vorschau (für Live-Änderungen und Pegel)
  verbinden(busse) {
    this.busse = busse;
    this.pegel = {};
    if (!this.laeuft) { this.laeuft = true; requestAnimationFrame(() => this.meterSchleife()); }
  }
  trennen() { this.busse = null; }

  liveAnwenden() {
    if (!this.busse) return;
    for (const [id, b] of Object.entries(this.busse)) {
      try { b.gain.gain.setTargetAtTime(this.gain(id), b.gain.context.currentTime, 0.03); } catch (e) { /* egal */ }
    }
  }

  meterSchleife() {
    const jetzt = performance.now();
    let aktiv = false;
    for (const kanal of this.el.querySelectorAll(".mix-kanal")) {
      const id = kanal.dataset.id;
      const p = this.pegel[id] || (this.pegel[id] = { db: METER_MIN, spitze: METER_MIN, spitzeZeit: 0, letzte: jetzt });
      let ziel = METER_MIN;
      const an = this.busse?.[id]?.analyser;
      if (an) {
        if (!this.puffer || this.puffer.length !== an.fftSize) this.puffer = new Float32Array(an.fftSize);
        an.getFloatTimeDomainData(this.puffer);
        let max = 0;
        for (let i = 0; i < this.puffer.length; i++) { const v = Math.abs(this.puffer[i]); if (v > max) max = v; }
        ziel = max > 0 ? Math.max(METER_MIN, 20 * Math.log10(max)) : METER_MIN;
      }
      const dt = (jetzt - p.letzte) / 1000; p.letzte = jetzt;
      p.db = ziel > p.db ? ziel : Math.max(ziel, p.db - 26 * dt);   // schnell hoch, langsam runter
      if (p.db >= p.spitze || jetzt - p.spitzeZeit > 1200) { p.spitze = p.db; p.spitzeZeit = jetzt; }
      if (p.db > METER_MIN + 0.5 || p.spitze > METER_MIN + 0.5) aktiv = true;
      this.meterMalen(kanal.querySelector(".mix-meter"), p);
    }
    if (this.busse || aktiv) requestAnimationFrame(() => this.meterSchleife());
    else this.laeuft = false;
  }

  meterMalen(c, p) {
    const x = c.getContext("2d");
    const w = c.width, h = c.height;
    const y = (db) => h * (METER_MAX - Math.max(METER_MIN, Math.min(METER_MAX, db))) / (METER_MAX - METER_MIN);
    x.clearRect(0, 0, w, h);
    x.fillStyle = "#0b0c11"; x.fillRect(0, 0, w, h);
    // Segmente
    for (let s = 0; s < h; s += 5) {
      const db = METER_MAX - (s / h) * (METER_MAX - METER_MIN);
      const an = y(p.db) <= s;
      const farbe = db > -3 ? "#ff3b3b" : db > -12 ? "#ffd60a" : "#22c55e";
      x.fillStyle = an ? farbe : "#1a1d26";
      x.fillRect(3, s, w - 6, 3);
    }
    // Spitzenwert
    if (p.spitze > METER_MIN + 0.5) {
      x.fillStyle = p.spitze > -1 ? "#ff3b3b" : "#ffffff";
      x.fillRect(3, Math.max(0, y(p.spitze) - 1), w - 6, 3);
    }
  }
}

// Sprach-Hüllkurve für automatisches Ducking: wann wird gesprochen?
const huellCache = new WeakMap();
export function sprechZeiten(buffer, fenster = 0.05) {
  if (huellCache.has(buffer)) return huellCache.get(buffer);
  const d = buffer.getChannelData(0);
  const n = Math.max(1, Math.floor(fenster * buffer.sampleRate));
  const anzahl = Math.ceil(d.length / n);
  const an = new Uint8Array(anzahl);
  for (let i = 0; i < anzahl; i++) {
    let s = 0; const a = i * n, b = Math.min(d.length, a + n);
    for (let j = a; j < b; j += 4) s += d[j] * d[j];
    an[i] = Math.sqrt(s / Math.max(1, (b - a) / 4)) > 0.02 ? 1 : 0;
  }
  // kurze Pausen (< 0,35 s) überbrücken, damit die Musik nicht pumpt
  const halten = Math.round(0.35 / fenster);
  const ergebnis = new Uint8Array(anzahl);
  let zuletzt = -1e9;
  for (let i = 0; i < anzahl; i++) { if (an[i]) zuletzt = i; ergebnis[i] = i - zuletzt <= halten ? 1 : 0; }
  const r = { fenster, an: ergebnis };
  huellCache.set(buffer, r);
  return r;
}
