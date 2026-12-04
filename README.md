# Video-Maker für Faceless-Kanäle

Ein Werkzeug, mehrere Kanäle. Oben auf der Seite den **Kanal** wählen – oder direkt verlinken:

| Kanal | Thema | Link |
| --- | --- | --- |
| Masche erkannt | Betrugsmaschen erkennen | `?kanal=masche` |
| Clever gespart | Spartipps & Geld sparen | `?kanal=sparen` |

Jeder Kanal hat eigenen Namen, Farben, Stempel, Erkennungston, Musik, Vorlagen und Claude-Prompt – alle Funktionen sind gleich.

## Projekte

Oben „📂 Meine Projekte“: pro Kanal beliebig viele Projekte, optional in Ordnern. Ein Projekt speichert automatisch
Skript, Stimme (Studio-Teile oder KI-Stimme), Musik, Einstellungen und **alle fertigen Videos**.
Gespeichert wird im Browser (IndexedDB) – nur auf diesem Gerät. Mit ⬇ lässt sich ein Projekt als `.videomaker.json`
sichern und auf einem anderen Gerät wieder laden (ohne die fertigen Videos).

## TikTok-Abgleich

Die Projekte-Seite kann selbst nachsehen, welche Videos schon auf TikTok online sind (Status „Online“ mit Aufrufen,
„Nicht auf TikTok“, wenn ein geplantes Video fehlt). Einrichtung einmalig: siehe `tiktok/ANLEITUNG.md`.

## Neuen Kanal anlegen

1. In `js/kanaele.js` einen Eintrag kopieren und anpassen (Name, Stempel, Farben, Hashtags, Prompt-Thema …).
2. Ordner `vorlagen/<id>/` mit `beispiel.txt` und `vorlage.txt` anlegen.
3. Optional: Profilbild und Banner in `marke/<id>/`.

---

Macht aus einem Skript und deiner eigenen Sprachaufnahme ein fertiges Hochkant-Video (1080×1920) für YouTube Shorts und TikTok: Handy-Bildschirme (SMS, Chat, Anruf, E-Mail), Warnzeichen- und Tipp-Karten, große Untertitel, optionale Hintergrundmusik.

Läuft komplett im Browser – keine Installation, kein Server, nichts wird hochgeladen.

## So geht's

1. **Skript** einfügen (oder mit „Prompt für Claude kopieren“ neue Skripte schreiben lassen).
2. **Stimme:** selbst einsprechen (im Browser oder Aufnahme hochladen) oder eine kostenlose **KI-Stimme** erzeugen lassen (Piper, läuft im Browser; Stimme „Thorsten“ ist CC0 und frei nutzbar).
3. Optional **Musik** wählen.
4. **Video erstellen** – dauert so lange wie das Video. Tab dabei offen und sichtbar lassen.

Am besten in **Chrome oder Edge** benutzen.

## Skript-Format

```
TITEL: Titel fürs Hochladen
BESCHREIBUNG: Text fürs Hochladen
HASHTAGS: #betrug #shorts

[hook]
Großer Einstiegstext

[chat: Unbekannt]
< Nachricht vom Betrüger
> Deine Antwort
SPRICH: Das, was du vorliest (wird Untertitel).

[warnung: Warnzeichen]
- Punkt 1

[tipp: So schützt du dich]
- Punkt 1

[schluss]
SPRICH: Masche erkannt. Schick das jemandem, der es wissen muss.
```

Weitere Szenen: `[sms: Absender]`, `[anruf: Anrufer]`, `[mail: Absender]`, `[info: Überschrift]`, `[vergleich: Titel]` (Vorher/Nachher), `[zahl: Titel]` (hochzählende Zahl) – alle Beispiele in `vorlagen/<kanal>/vorlage.txt`.

Schrift: Inter (SIL Open Font License, siehe `fonts/LIZENZ-Inter.txt`).
