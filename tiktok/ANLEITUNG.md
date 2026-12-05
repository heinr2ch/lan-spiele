# TikTok-Abgleich einrichten

Der Video-Maker kann selbst nachsehen, welche Projekte schon auf TikTok online sind.
Dafür braucht es einmalig zwei kostenlose Dinge: eine **TikTok-Entwickler-App** und einen kleinen **Cloudflare-Dienst**,
der den geheimen TikTok-Schlüssel aufbewahrt. Dauer: ca. 20 Minuten.

> Gut zu wissen: TikTok verrät über die Schnittstelle nur Videos, die **schon öffentlich online** sind.
> Geplante Videos sieht man dort nicht. „Geplant“ trägst du weiter im Video-Maker ein –
> der Abgleich merkt dann, sobald das Video wirklich online ist (oder meldet „Nicht auf TikTok“, wenn es 30 Minuten nach der geplanten Zeit noch fehlt).

---

## 1. Cloudflare-Dienst anlegen

1. Auf **dash.cloudflare.com** kostenlos registrieren.
2. Links **Workers & Pages** → **Erstellen** → **Worker** → Name: `videomaker-tiktok` → **Bereitstellen**.
3. **Code bearbeiten** → alles löschen → den Inhalt von `tiktok/worker.js` einfügen → **Bereitstellen**.
4. Die Adresse oben notieren, z. B. `https://videomaker-tiktok.deinname.workers.dev`.
5. Links **Speicher & Datenbanken** → **KV** → **Namespace erstellen** → Name: `videomaker-tiktok`.
6. Zurück zum Worker → **Einstellungen** → **Bindungen** → **Bindung hinzufügen** → **KV-Namespace**
   → Variablenname: `TIKTOK` → Namespace: `videomaker-tiktok` → speichern.

## 2. TikTok-Entwickler-App anlegen

1. Auf **developers.tiktok.com** mit dem TikTok-Konto anmelden (Entwicklerkonto anlegen, falls gefragt).
2. Oben rechts aufs Profilbild → **Manage apps** → **Connect an app** → Name z. B. `Video-Maker`.
3. Links auf **Sandbox** umschalten und eine Sandbox erstellen.
   (Sandbox heißt: keine Prüfung durch TikTok nötig – funktioniert für bis zu 10 eigene Konten.)
4. **Add products** → **Login Kit** hinzufügen.
   - Bei **Login Kit → Web → Redirect URI** eintragen: deine Cloudflare-Adresse + `/callback`,
     z. B. `https://videomaker-tiktok.deinname.workers.dev/callback`
5. Unter **Scopes** prüfen, dass `user.info.basic`, `user.info.stats` (für Follower-Hinweise) und `video.list` angehakt sind
   (falls `video.list` fehlt: zusätzlich das Produkt **Display API** / **TikTok API** hinzufügen).
6. **Sandbox settings → Target users → Add account** → dein Konto **@clevergespart** hinzufügen.
   (Kann bis zu einer Stunde dauern, bis es angezeigt wird.)
7. **Apply changes** klicken.
8. Oben **Client key** und **Client secret** kopieren.

## 3. Schlüssel in Cloudflare eintragen

Worker → **Einstellungen** → **Variablen und Geheimnisse** → **Hinzufügen**:

| Name | Typ | Wert |
| --- | --- | --- |
| `TIKTOK_CLIENT_KEY` | Geheimnis | Client key aus TikTok |
| `TIKTOK_CLIENT_SECRET` | Geheimnis | Client secret aus TikTok |
| `ERLAUBTE_SEITE` | Text | `https://heinr2ch.github.io` |

→ **Bereitstellen**.

## 4. TikTok-Konto verbinden

Deine Cloudflare-Adresse + `/login` im Browser öffnen, z. B.
`https://videomaker-tiktok.deinname.workers.dev/login` → mit @clevergespart anmelden → zustimmen.
Es erscheint „✅ Verbunden“. Das musst du nur einmal machen (die Verbindung hält ein Jahr und erneuert sich selbst).

## 5. Im Video-Maker eintragen

Im Video-Maker auf **📂 Projekte** → oben bei „TikTok-Abgleich“ auf **Einrichten** → Cloudflare-Adresse einfügen.

Tipp: Gib Claude die Adresse – dann wird sie fest eingetragen und gilt automatisch auf allen Geräten (PC und iPhone).

---

## Was der Abgleich macht

- Beim Öffnen der Projekte-Seite holt er die Liste deiner öffentlichen TikTok-Videos.
- Jedes Video wird einem Projekt zugeordnet – über den Link (falls eingetragen) oder über Titel und Caption.
- Gefundene Projekte bekommen den Status **Online** mit Datum, Link und Aufrufen. Das wird wie alles andere auf deine anderen Geräte übertragen.
- **Geplant**, aber 30 Minuten nach der Zeit nicht auf TikTok → Status **Nicht auf TikTok** (rot).
- Falsch zugeordnet? Im Projekt auf **✕ Falsch zugeordnet** tippen.
- Videos auf TikTok, die zu keinem Projekt passen, stehen ganz unten und lassen sich dort von Hand zuordnen.
