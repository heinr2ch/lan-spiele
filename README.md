# Masche erkannt – Video-Maker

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

Weitere Szenen: `[sms: Absender]`, `[anruf: Anrufer]`, `[mail: Absender]`, `[info: Überschrift]` – alle Beispiele in `vorlagen/vorlage.txt`.

Schrift: Inter (SIL Open Font License, siehe `fonts/LIZENZ-Inter.txt`).
