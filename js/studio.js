// Voice-Studio: Skript in Teile zerlegen, jeden Teil einzeln aufnehmen,
// Live-Spektrum + Pegel, Countdown, Probehören, Wellenform. Läuft komplett im Browser.

import { dekodieren, zuschneiden, RATE, stimmeFiltern, FILTER_VORLAGEN, audioModus } from "./audio.js?v=bausteine3";
import { zusammenfuegen, wavKodieren } from "./tts.js?v=bausteine3";

const REGLER = [
  ["bass", "Bass", "dünn", "voll"],
  ["klarheit", "Klarheit", "weich", "präsent"],
  ["kompressor", "Kompressor", "natürlich", "gleichmäßig"],
  ["rauschen", "Rauschentferner", "aus", "stark"],
  ["raum", "Raum", "trocken", "Hall"],
];

const ART_NAME = {
  hook: "Einstieg", sms: "SMS", chat: "Chat", anruf: "Anruf", mail: "E-Mail",
  info: "Merksatz", warnung: "Warnzeichen", tipp: "Tipps", schluss: "Schluss",
  zahl: "Zahl", vergleich: "Vergleich",
};

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export class Studio {
  constructor(wurzel, { onFertig, onStatus, neuerAudioContext, onAenderung }) {
    this.w = wurzel;
    this.onFertig = onFertig;
    this.onAenderung = onAenderung || (() => {});
    this.vorrat = new Map();   // gespeicherte Aufnahmen aus einem Projekt: Text → take
    this.onStatus = onStatus || (() => {});
    this.neuerAC = neuerAudioContext;
    this.teile = [];          // { text, typ, take: {buffer, dauer} | null }
    this.aktiv = 0;
    this.ac = null; this.stream = null; this.analyser = null;
    this.rec = null; this.nimmtAuf = false;
    this.opt = { rausch: true, countdown: true };
    this.filter = { ...FILTER_VORLAGEN.natuerlich, vorlage: "natuerlich" };
    this.bauen();
  }

  // ------------------------------------------------------------ Oberfläche
  bauen() {
    this.w.innerHTML = `
      <div class="studio-start">
        <button class="aufnahme gross-knopf" data-a="start">🎙 Studio starten (Mikrofon erlauben)</button>
      </div>
      <div class="studio" hidden>
        <div class="studio-leiste">
          <select class="klein" data-a="mikro" title="Mikrofon"></select>
          <label class="schalter klein-schalter"><input type="checkbox" data-o="rausch" checked> Rauschfilter</label>
          <label class="schalter klein-schalter"><input type="checkbox" data-o="countdown" checked> Countdown</label>
        </div>
        <div class="studio-anzeige">
          <canvas class="spektrum" width="900" height="150"></canvas>
          <div class="pegel"><div class="pegel-balken"></div><div class="pegel-spitze"></div></div>
          <div class="pegel-text">Pegel</div>
          <div class="countdown" hidden></div>
        </div>
        <div class="prompter">
          <div class="prompter-kopf"></div>
          <div class="prompter-text"></div>
        </div>
        <div class="studio-knoepfe">
          <button class="klein" data-a="zurueck" title="Vorheriger Teil">◀</button>
          <button class="aufnahme rec-knopf" data-a="rec">● Aufnehmen</button>
          <button class="klein" data-a="hoeren" title="Diesen Teil anhören">▶ Anhören</button>
          <button class="klein" data-a="weiter" title="Nächster Teil">▶▶</button>
        </div>
        <div class="klein-text tasten-tipp">Tipp: Leertaste = Aufnahme starten/stoppen · Pfeiltasten = Teil wechseln</div>
        <div class="teil-liste"></div>
        <div class="filter-box">
          <div class="filter-kopf">🎚 Stimmfilter <span>wirkt nach der Aufnahme auf alle Teile – jederzeit änderbar</span></div>
          <div class="filter-vorlagen">
            ${Object.entries(FILTER_VORLAGEN).map(([k, v]) => `<button class="klein" data-vorlage="${k}">${v.name}</button>`).join("")}
          </div>
          <div class="filter-regler">
            ${REGLER.map(([k, n, links, rechts]) => `
              <label class="regler"><span class="regler-name">${n}</span>
                <span class="regler-zeile"><small>${links}</small><input type="range" min="0" max="1" step="0.05" data-f="${k}"><small>${rechts}</small></span>
              </label>`).join("")}
          </div>
          <div class="reihe filter-vergleich">
            <span class="klein-text">Aktueller Teil:</span>
            <button class="klein" data-a="vorher">▶ Vorher</button>
            <button class="klein" data-a="nachher">▶ Nachher</button>
            <span class="filter-status klein-text"></span>
          </div>
        </div>
        <div class="studio-fuss">
          <span class="fortschritt"></span>
          <button class="klein" data-a="alles">▶ Alles anhören</button>
        </div>
      </div>`;
    this.$ = (sel) => this.w.querySelector(sel);
    this.filterAnzeigen();
    this.w.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      const teilNr = e.target.closest("[data-teil]")?.dataset.teil;
      if (teilNr !== undefined && !a) { this.waehlen(+teilNr); return; }
      if (a === "start") this.starten();
      if (a === "rec") this.recKnopf();
      if (a === "hoeren") this.abspielen(this.aktiv);
      if (a === "zurueck") this.waehlen(this.aktiv - 1);
      if (a === "weiter") this.waehlen(this.aktiv + 1);
      if (a === "alles") this.allesAnhoeren();
      if (a === "vorher") this.vergleich(false);
      if (a === "nachher") this.vergleich(true);
      const v = e.target.closest("[data-vorlage]")?.dataset.vorlage;
      if (v) { this.filter = { ...FILTER_VORLAGEN[v], vorlage: v }; this.filterAnzeigen(); this.filterGeaendert(); }
      if (a === "teil-hoeren") this.abspielen(+e.target.closest("[data-nr]").dataset.nr);
      if (a === "teil-rec") { this.waehlen(+e.target.closest("[data-nr]").dataset.nr); this.recKnopf(); }
    });
    this.w.addEventListener("input", (e) => {
      const k = e.target.dataset.f;
      if (!k) return;
      this.filter[k] = parseFloat(e.target.value);
      this.filter.vorlage = "eigen";
      this.filterAnzeigen();
      this.filterGeaendert();
    });
    this.w.addEventListener("change", (e) => {
      if (e.target.dataset.o) { this.opt[e.target.dataset.o] = e.target.checked; if (e.target.dataset.o === "rausch") this.mikroOeffnen(); }
      if (e.target.dataset.a === "mikro") this.mikroOeffnen(e.target.value);
    });
    document.addEventListener("keydown", (e) => {
      if (this.$(".studio").hidden || this.w.closest("[hidden]")) return;
      if (["TEXTAREA", "INPUT", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); this.recKnopf(); }
      if (e.code === "ArrowRight" || e.code === "ArrowDown") { e.preventDefault(); this.waehlen(this.aktiv + 1); }
      if (e.code === "ArrowLeft" || e.code === "ArrowUp") { e.preventDefault(); this.waehlen(this.aktiv - 1); }
    });
  }

  // Skript-Teile setzen; bereits aufgenommene Teile mit gleichem Text bleiben erhalten
  teileSetzen(szenen) {
    const alt = new Map([...this.vorrat, ...this.teile.filter((t) => t.take).map((t) => [t.text, t.take])]);
    const neu = szenen.filter((s) => s.sprechtext);
    // Der Schluss-Satz ist in jedem Skript gleich – er soll trotzdem für jedes Video neu eingesprochen werden.
    // Er wird nur übernommen, wenn es dasselbe Skript ist (also auch andere Teile schon aufgenommen sind).
    const gleichesSkript = neu.some((s) => s.typ !== "schluss" && alt.has(s.sprechtext));
    this.teile = neu.map((s) => ({ text: s.sprechtext, typ: s.typ,
      take: s.typ === "schluss" && !gleichesSkript ? null : alt.get(s.sprechtext) || null }));
    this.aktiv = Math.min(this.aktiv, Math.max(0, this.teile.length - 1));
    this.zeichneListe();
  }

  // ------------------------------------------------------------ Mikrofon
  async starten() {
    audioModus(true);   // iPhone: sonst bleibt das Mikrofon gesperrt
    this.ac = this.neuerAC();
    try { this.ac.resume?.(); } catch (e) { /* egal */ }
    try {
      await this.mikroOeffnen();
    } catch (e) {
      const n = e && e.name;
      this.onStatus(n === "NotAllowedError"
        ? "Kein Zugriff aufs Mikrofon. iPhone: Einstellungen → Safari → Mikrofon → Erlauben, dann Seite neu laden."
        : `Mikrofon ließ sich nicht starten (${n || e}). Seite neu laden und nochmal versuchen.`, "fehler");
      return;
    }
    try { if (this.ac.state !== "running") await this.ac.resume(); } catch (e) { /* egal */ }
    this.$(".studio-start").hidden = true;
    this.$(".studio").hidden = false;
    this.mikrosAuflisten();
    this.zeichneListe();
    this.malen();
  }

  async mikroOeffnen(geraet) {
    if (this.nimmtAuf) return;
    if (geraet !== undefined) this.geraet = geraet;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: this.geraet ? { exact: this.geraet } : undefined,
        noiseSuppression: this.opt.rausch, echoCancellation: this.opt.rausch, autoGainControl: false, channelCount: 1,
      },
    });
    if (this.quelle) this.quelle.disconnect();
    this.quelle = this.ac.createMediaStreamSource(this.stream);
    this.analyser = this.ac.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.quelle.connect(this.analyser);
  }

  async mikrosAuflisten() {
    try {
      const geraete = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      const sel = this.$("[data-a=mikro]");
      sel.innerHTML = "";
      geraete.forEach((g, i) => sel.add(new Option(g.label || `Mikrofon ${i + 1}`, g.deviceId)));
      if (this.geraet) sel.value = this.geraet;
      sel.hidden = geraete.length < 2;
    } catch (e) { /* egal */ }
  }

  // ------------------------------------------------------------ Anzeige (Spektrum + Pegel)
  malen() {
    const cv = this.$(".spektrum");
    const c = cv.getContext("2d");
    const freq = new Uint8Array(1024), welle = new Float32Array(2048);
    let spitze = 0, spitzeZeit = 0, leiseSeit = 0;
    const schritt = () => {
      if (!this.analyser || this.$(".studio").hidden) { this.malt = false; return; }
      this.malt = true;
      this.analyser.getByteFrequencyData(freq);
      this.analyser.getFloatTimeDomainData(welle);
      const W = cv.width, H = cv.height;
      c.clearRect(0, 0, W, H);
      // logarithmische Balken 60 Hz – 12 kHz
      const n = 56, ny = this.ac.sampleRate / 2;
      const bw = W / n;
      for (let i = 0; i < n; i++) {
        const f0 = 60 * Math.pow(12000 / 60, i / n), f1 = 60 * Math.pow(12000 / 60, (i + 1) / n);
        const a = Math.floor((f0 / ny) * 1024), b = Math.max(a + 1, Math.floor((f1 / ny) * 1024));
        let m = 0; for (let k = a; k < b; k++) m = Math.max(m, freq[k]);
        const h = (m / 255) * (H - 6);
        const g = c.createLinearGradient(0, H, 0, H - h);
        g.addColorStop(0, this.nimmtAuf ? "#e63946" : "#2ec478");
        g.addColorStop(1, this.nimmtAuf ? "#ffb3ba" : "#ffe63c");
        c.fillStyle = g;
        c.beginPath();
        c.roundRect ? c.roundRect(i * bw + 2, H - h, bw - 4, h, 3) : c.rect(i * bw + 2, H - h, bw - 4, h);
        c.fill();
      }
      // Pegel
      let s = 0, p = 0;
      for (const v of welle) { s += v * v; p = Math.max(p, Math.abs(v)); }
      const rmsDb = 20 * Math.log10(Math.sqrt(s / welle.length) + 1e-9);
      const spDb = 20 * Math.log10(p + 1e-9);
      const jetzt = performance.now();
      if (spDb > spitze || jetzt - spitzeZeit > 1200) { spitze = spDb; spitzeZeit = jetzt; }
      const proz = (db) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      // Balken folgt der Lautstärke schnell nach oben und langsam nach unten
      this.anzeigeDb = Math.max(spDb, (this.anzeigeDb ?? -60) - 1.2);
      this.$(".pegel-balken").style.width = proz(this.anzeigeDb) + "%";
      this.$(".pegel-balken").style.background = spDb > -1 ? "#e63946" : spDb > -6 ? "#ffe63c" : "#2ec478";
      this.$(".pegel-spitze").style.left = proz(spitze) + "%";
      const txt = this.$(".pegel-text");
      if (spitze > -0.5) { txt.textContent = "Zu laut! Etwas weiter weg vom Mikro."; txt.className = "pegel-text warn"; }
      else if (this.nimmtAuf && rmsDb < -48) {
        if (!leiseSeit) leiseSeit = jetzt;
        if (jetzt - leiseSeit > 1500) { txt.textContent = "Sehr leise – etwas näher ans Mikro."; txt.className = "pegel-text warn"; }
      } else {
        leiseSeit = 0;
        txt.textContent = this.nimmtAuf ? `● Aufnahme läuft  ${fmt((jetzt - this.recStart) / 1000)}` : rmsDb > -50 ? "Pegel gut" : "Bereit";
        txt.className = "pegel-text" + (this.nimmtAuf ? " rec" : "");
      }
      requestAnimationFrame(schritt);
    };
    if (!this.malt) requestAnimationFrame(schritt);
  }

  // ------------------------------------------------------------ Aufnahme
  async recKnopf() {
    if (!this.stream || !this.teile.length) return;
    if (this.nimmtAuf) return this.stoppen();
    if (this.zaehlt) { this.zaehlt = false; this.$(".countdown").hidden = true; return; }
    if (this.opt.countdown) {
      this.zaehlt = true;
      const cd = this.$(".countdown");
      cd.hidden = false;
      for (const z of [3, 2, 1]) {
        if (!this.zaehlt) return;
        cd.textContent = z;
        this.piep(z === 1 ? 1100 : 750);
        await new Promise((r) => setTimeout(r, 700));
      }
      cd.hidden = true;
      if (!this.zaehlt) return;
      this.zaehlt = false;
    }
    this.aufnehmen();
  }

  piep(freq) {
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, this.ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, this.ac.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ac.currentTime + 0.12);
    o.connect(g).connect(this.ac.destination);
    o.start(); o.stop(this.ac.currentTime + 0.15);
  }

  aufnehmen() {
    const typen = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
    const typ = typen.find((t) => MediaRecorder.isTypeSupported(t)) || "";
    this.rec = new MediaRecorder(this.stream, typ ? { mimeType: typ } : undefined);
    this.stuecke = [];
    this.rec.ondataavailable = (e) => e.data.size && this.stuecke.push(e.data);
    this.rec.start(200);
    this.nimmtAuf = true;
    this.recStart = performance.now();
    const k = this.$(".rec-knopf");
    k.textContent = "■ Stopp"; k.classList.add("laeuft");
    this.w.classList.add("nimmt-auf");
  }

  async stoppen() {
    const nr = this.aktiv;
    const blob = await new Promise((ok) => {
      this.rec.onstop = () => ok(new Blob(this.stuecke, { type: this.rec.mimeType || "audio/webm" }));
      this.rec.stop();
    });
    this.nimmtAuf = false;
    const k = this.$(".rec-knopf");
    k.textContent = "● Aufnehmen"; k.classList.remove("laeuft");
    this.w.classList.remove("nimmt-auf");
    try {
      const roh = await dekodieren(blob);
      const buffer = zuschneiden(roh);
      if (buffer.duration < 0.3) throw new Error("zu kurz");
      this.teile[nr].take = { buffer, dauer: buffer.duration, blob };
      this.vorrat.set(this.teile[nr].text, this.teile[nr].take);
      this.onAenderung();
    } catch (e) {
      this.onStatus(`Teil ${nr + 1}: Aufnahme war leer oder zu leise – bitte nochmal.`, "fehler");
      this.zeichneListe();
      return;
    }
    // zum nächsten noch fehlenden Teil springen
    const naechster = this.teile.findIndex((t, i) => i > nr && !t.take);
    const irgendeiner = this.teile.findIndex((t) => !t.take);
    this.waehlen(naechster >= 0 ? naechster : irgendeiner >= 0 ? irgendeiner : nr);
    this.uebernehmenWennFertig();
  }

  async uebernehmenWennFertig() {
    if (!this.teile.length || this.teile.some((t) => !t.take)) return;
    const lauf = (this.lauf = (this.lauf || 0) + 1);
    let { blob, dauern } = zusammenfuegen(this.teile.map((t) => t.take.buffer));
    try {
      this.status("Filter werden angewendet …");
      const roh = await dekodieren(blob);
      const gefiltert = await stimmeFiltern(roh, this.filter);
      blob = wavKodieren(gefiltert.getChannelData(0), gefiltert.sampleRate);
      this.status("✓ Filter angewendet");
    } catch (e) {
      this.status("Filter ging nicht – Stimme ohne Filter übernommen");
    }
    if (lauf !== this.lauf) return;   // inzwischen neuer Durchlauf gestartet
    this.onFertig(blob, { texte: this.teile.map((t) => t.text), dauern });
  }

  // ---- Stimmfilter
  status(t) { const el = this.$(".filter-status"); if (el) el.textContent = t; }

  filterAnzeigen() {
    if (!this.$(".filter-box")) return;
    for (const b of this.w.querySelectorAll("[data-vorlage]")) b.classList.toggle("aktiv", b.dataset.vorlage === this.filter.vorlage);
    for (const r of this.w.querySelectorAll("[data-f]")) r.value = this.filter[r.dataset.f] ?? 0.5;
  }

  filterGeaendert() {
    this.onAenderung();
    clearTimeout(this.filterTimer);
    this.filterTimer = setTimeout(() => this.uebernehmenWennFertig(), 600);
  }

  filterHolen() { return { ...this.filter }; }

  filterSetzen(f) {
    this.filter = f && typeof f.bass === "number" ? { ...f } : { ...FILTER_VORLAGEN.natuerlich, vorlage: "natuerlich" };
    this.filterAnzeigen();
  }

  async vergleich(mitFilter) {
    const t = this.teile[this.aktiv];
    if (!t?.take) { this.status("Erst diesen Teil aufnehmen."); return; }
    if (!this.ac) this.ac = this.neuerAC();
    const buffer = mitFilter ? await stimmeFiltern(t.take.buffer, this.filter) : t.take.buffer;
    this.stopAbspielen();
    const q = this.ac.createBufferSource();
    q.buffer = buffer;
    q.connect(this.ac.destination);
    q.start();
    this.spieler = [q];
    this.status(mitFilter ? "▶ mit Filter" : "▶ ohne Filter");
  }

  // ------------------------------------------------------------ Abspielen
  abspielen(nr) {
    const t = this.teile[nr];
    if (!t?.take || !this.ac) return;
    this.stopAbspielen();
    const q = this.ac.createBufferSource();
    q.buffer = t.take.buffer;
    q.connect(this.ac.destination);
    q.start();
    this.spieler = [q];
  }

  allesAnhoeren() {
    if (!this.ac) return;
    this.stopAbspielen();
    let t = this.ac.currentTime + 0.05;
    this.spieler = [];
    for (const teil of this.teile) {
      if (!teil.take) continue;
      const q = this.ac.createBufferSource();
      q.buffer = teil.take.buffer;
      q.connect(this.ac.destination);
      q.start(t);
      t += teil.take.dauer + 0.35;
      this.spieler.push(q);
    }
  }

  stopAbspielen() { (this.spieler || []).forEach((q) => { try { q.stop(); } catch (e) { /* egal */ } }); this.spieler = []; }

  // ------------------------------------------------------------ Liste + Prompter
  waehlen(nr) {
    if (this.nimmtAuf || !this.teile.length) return;
    this.aktiv = Math.max(0, Math.min(this.teile.length - 1, nr));
    this.zeichneListe();
    this.w.querySelector(`[data-teil="${this.aktiv}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  zeichneListe() {
    if (!this.$(".teil-liste")) return;
    const t = this.teile[this.aktiv];
    this.$(".prompter-kopf").textContent = t ? `Teil ${this.aktiv + 1} von ${this.teile.length} · ${ART_NAME[t.typ] || t.typ}` : "";
    this.$(".prompter-text").textContent = t ? t.text : "Erst ein Skript einfügen.";
    const fertig = this.teile.filter((x) => x.take).length;
    this.$(".fortschritt").textContent = `${fertig} von ${this.teile.length} Teilen aufgenommen` +
      (fertig === this.teile.length && fertig ? " ✓" : "");
    this.$(".teil-liste").innerHTML = this.teile.map((x, i) => `
      <div class="teil ${i === this.aktiv ? "aktiv" : ""} ${x.take ? "fertig" : ""}" data-teil="${i}">
        <div class="teil-nr">${x.take ? "✓" : i + 1}</div>
        <div class="teil-inhalt">
          <div class="teil-art">${ART_NAME[x.typ] || x.typ}${x.take ? ` · ${x.take.dauer.toFixed(1)} s` : ""}</div>
          <div class="teil-text"></div>
          ${x.take ? `<canvas class="welle" width="400" height="34" data-w="${i}"></canvas>` : ""}
        </div>
        <div class="teil-knoepfe" data-nr="${i}">
          ${x.take ? `<button class="klein" data-a="teil-hoeren" title="Anhören">▶</button>` : ""}
          <button class="klein" data-a="teil-rec" title="${x.take ? "Neu aufnehmen" : "Aufnehmen"}">${x.take ? "↺" : "●"}</button>
        </div>
      </div>`).join("");
    this.teile.forEach((x, i) => {
      this.w.querySelector(`[data-teil="${i}"] .teil-text`).textContent = x.text;
      if (x.take) this.welleMalen(this.w.querySelector(`[data-w="${i}"]`), x.take.buffer);
    });
  }

  welleMalen(cv, buffer) {
    const c = cv.getContext("2d"), d = buffer.getChannelData(0);
    const W = cv.width, H = cv.height, schritt = Math.ceil(d.length / W);
    c.fillStyle = "#2ec478";
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let i = x * schritt; i < Math.min(d.length, (x + 1) * schritt); i += 8) m = Math.max(m, Math.abs(d[i]));
      const h = Math.max(1, m * H);
      c.fillRect(x, (H - h) / 2, 1, h);
    }
  }

  // ---- für Projekte: Aufnahmen holen / wiederherstellen
  takesHolen() {
    return this.teile.filter((t) => t.take?.blob).map((t) => ({ text: t.text, blob: t.take.blob }));
  }

  async takesSetzen(liste) {
    this.vorrat = new Map();
    for (const t of this.teile) t.take = null;
    for (const { text, blob } of liste || []) {
      try {
        const buffer = zuschneiden(await dekodieren(blob));
        this.vorrat.set(text, { buffer, dauer: buffer.duration, blob });
      } catch (e) { /* kaputte Aufnahme überspringen */ }
    }
    for (const t of this.teile) t.take = this.vorrat.get(t.text) || null;
    this.zeichneListe();
  }

  beenden() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
