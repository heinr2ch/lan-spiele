// KANÄLE – hier stehen alle Unterschiede zwischen den Kanälen.
// Neuen Kanal anlegen: Eintrag kopieren, Werte ändern, Ordner vorlagen/<id>/ mit beispiel.txt und vorlage.txt anlegen.

export const KANAELE = {
  masche: {
    id: "masche",
    name: "Masche erkannt",
    marke: "MASCHE ERKANNT",                 // Schriftzug oben im Video
    stempel: ["MASCHE", "ERKANNT"],          // Text im Stempel (2 Zeilen)
    hashtag: "#mascheerkannt",
    handle: "@clevergespart",   // gemeinsamer Kanal: Masche erkannt ist eine Rubrik von Clever gespart
    hashtags: "#betrug #abzocke #mascheerkannt #clevergespart #verbraucherschutz #betrugsmasche",
    schlusszeile: "Schick das jemandem, der es wissen muss.",
    akzent: "#e63946",                        // Markenfarbe
    hintergrund: ["#10121a", "#1e0c10"],      // Verlauf oben → unten
    hookSymbol: "warnung",                    // Symbol über dem Einstiegstext
    stempelAuf: ["sms", "chat", "anruf", "mail", "webseite"], // auf welchen Szenen der Stempel landen darf
    jingle: "masche",
    musik: "song:synth-pop",
    titelWarnung: "Warnzeichen",
    titelTipp: "So schützt du dich",
    thema: "Betrugsmaschen erkennen und sich schützen",
    aufbau: "Hook, Masche zeigen (sms/chat/anruf/mail/webseite), Warnzeichen, Tipps, Kommentar-Frage, Schluss. Für Abwechslung je Skript 1–2 der Bausteine quiz, checkliste, webseite oder diagramm einbauen",
    regeln: "Nur erfundene Namen, Nummern und Links, keine echten Firmenlogos",
  },
  sparen: {
    id: "sparen",
    name: "Clever gespart",
    marke: "CLEVER GESPART",
    stempel: ["CLEVER", "GESPART"],
    hashtag: "#clevergespart",
    handle: "@clevergespart",
    hashtags: "#sparen #geldsparen #spartipps #finanzen #clevergespart #shorts",
    schlusszeile: "Schick das jemandem, der sparen will.",
    akzent: "#22c55e",
    hintergrund: ["#0e1714", "#0b1f17"],
    hookSymbol: "euro",
    stempelAuf: ["zahl", "vergleich"],
    jingle: "sparen",
    musik: "song:city-stroll",
    titelWarnung: "Kostenfalle",
    titelTipp: "So sparst du",
    thema: "Spartipps für den Alltag und Geld sparen allgemein",
    aufbau: "Hook, Problem zeigen (z. B. sms/mail/bon mit Kosten), Vergleich vorher/nachher, Ersparnis als Zahl oder kalender, Kostenfallen, Tipps, Kommentar-Frage, Schluss. Für Abwechslung je Skript 1–2 der Bausteine quiz, checkliste, diagramm, bon oder kalender einbauen",
    regeln: "Nur erfundene Anbieter- und Produktnamen, realistische Beispielzahlen, keine Anlage- oder Finanzberatung",
  },
};

export const STANDARD_KANAL = "masche";
