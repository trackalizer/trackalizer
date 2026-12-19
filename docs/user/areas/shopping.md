---
description: "Einkaufsliste, Kassenbons, Vorrat und Preise: was fehlt, kommt auf die Liste, der Bon füllt den Vorrat und liefert Preise."
---

# Einkauf und Vorrat

Der Bereich **Einkaufsliste** hat vier Reiter: **Liste · Bons · Vorrat · Preise**. Zusammen
ergeben sie eine Kette: Was fehlt, steht auf der Liste. Der Kassenbon vom Einkauf liefert Preise,
füllt den Vorrat auf und bucht Einkäufe für andere. Was knapp wird, kommt von selbst wieder auf die
Liste.

## Einkaufsliste

Die Liste ist **gemeinsam für alle Konten** deiner Instanz, also für den ganzen Haushalt. Jeder
sieht, wer etwas hinzugefügt oder abgehakt hat. Web und App laden sie alle paar Sekunden neu.

- **Hinzufügen:** Name und Menge, etwa „Milch“ und „2“. Beim Tippen schlägt Trackalizer vor, was
  du früher gekauft hast, mit Menge und Laden von damals. Steht der Artikel schon auf der Liste,
  kommt er nicht doppelt dazu. **Häufig gekauft** zeigt deine Klassiker.
- **Läden:** Einem Artikel kannst du Läden zuordnen. Der Filter oben zeigt die Artikel eines Ladens
  und alle ohne Laden, die gelten überall. Läden legst du im Browser an und sortierst sie dort.
- **Abhaken:** Abgehakte Artikel bleiben einen Tag lang sichtbar, falls du dich vertippt hast, und
  verschwinden dann.
- **Für eine Person:** Ein Artikel kann „für“ eine Person deiner [offenen Posten](./ledgers)
  sein. Sind solche Artikel abgehakt, erscheint ein Hinweis mit **Als Einkauf buchen**. Du gibst
  den Betrag vom Kassenbon ein, und er wird auf ihrem Konto gebucht.

<Shot name="shopping-list" alt="Einkaufsliste mit Läden, Eingabezeile und häufig gekauften Artikeln" />

## Kassenbons

Mit eingerichteter [KI](../start/first-steps#ki-einrichten-optional) liest Trackalizer Kassenbons:

1. **Bon einlesen** (im Browser als Foto oder PDF, in der App mit der Kamera oder über Teilen →
   **Kassenbon**). Die KI liest Laden, Datum, Uhrzeit, Summe und die Zeilen mit Menge, Preis nach
   Rabatt und Pfand. Das Bild wird nicht gespeichert.
2. **Zeilen zuordnen:** Jede Zeile wird einem **Lebensmittel**, einem **Produkt** (etwas, das kein
   Lebensmittel ist, etwa Spülmittel) oder **Ignorieren** (Leergut, Coupon, Tüte) zugeordnet. In
   der App geht das zu Hause am schnellsten mit dem **Barcode der Packung**.
3. Trackalizer **lernt mit**: Einen Text, der bei diesem Laden immer dasselbe war, ordnet es beim
   nächsten Bon selbst zu. Stand ein Text schon für mehrere Sorten, schlägt es sie vor.
4. Fehlt die **Packungsgröße**, fragt Trackalizer danach, damit es den Preis pro 100 g, 100 ml oder
   Stück rechnen kann.
5. **Bon erledigen**, wenn alle Zeilen zugeordnet sind. Dabei werden Einkäufe für Personen gebucht
   und der Vorrat aufgefüllt.

Ergeben die Zeilen eine andere Summe als der Bon, weist Trackalizer darauf hin. Erledigte Bons
bleiben zum Nachsehen. Derselbe Bon (gleicher Laden, Tag, Uhrzeit und Summe) wird nicht zweimal
angelegt.

Hast du deine Bankkonten in Trackalizer, zeigt ein erledigter Bon, mit welcher Buchung er bezahlt
wurde, oder schlägt passende Buchungen vor. Kartenzahlungen werden nach dem Import automatisch
zugeordnet, wenn sie eindeutig sind (siehe [Finanzen](./finances#kassenbons-tanken-und-inventar)).

## Preise

**Preise** listet alles, was du gekauft hast, mit dem Durchschnittspreis pro 100 g, 100 ml oder
Stück aus den Käufen der letzten 90 Tage (sonst dem letzten Kauf). Ein Eintrag öffnet seine Käufe.

- **Preis eintragen** für Gekauftes ohne Bon, etwa vom Wochenmarkt: Lebensmittel oder Produkt,
  bezahlter Betrag für eine Anzahl Packungen oder eine Menge, Tag, wo gekauft. Solche Preise sind
  mit „von Hand“ markiert und lassen sich wieder löschen.
- **Produkte** verwaltest du auch hier: Name, Marke, Einheit (Stück, g, ml) und Packungsgröße. Lege
  je konkretem Artikel eines an, damit verschiedene Marken die Preise nicht vermischen.

Die Preise fließen in die **Kosten** im Ernährungstagebuch, je Eintrag, Mahlzeit und Tag, und in
die Kosten pro Portion bei Rezepten. Rezepte bekommen ihren Preis aus den Zutaten.

<Shot name="shopping-prices" alt="Preise je 100 g und je Packung mit letztem Kauf" />

## Vorrat

Der **Vorrat** zählt, was zu Hause ist, in Packungen.

- **Zum Vorrat hinzufügen:** ein Lebensmittel oder Produkt wählen (Produkte lassen sich hier auch
  neu anlegen) und angeben, wie viele Packungen jetzt da sind. In der App auch per Barcode.
- **Auffüllen:** Erledigte Bons füllen den Vorrat auf, mit allen Zeilen, deren Lebensmittel oder
  Produkt im Vorrat geführt wird und die nicht für eine Person sind.
- **Entnehmen:** **Selbst verbraucht** oder **Für Person entnehmen**. Letzteres bucht die Packungen
  zum Durchschnittspreis (oder einem Betrag deiner Wahl) als Einkauf auf ihr Konto. In der App
  trägt „−1“ eine angebrochene Packung aus.
- **Neu gezählt:** korrigiert den Bestand, wenn er nicht mehr stimmt.
- **Verlauf:** jede Änderung mit Datum, ob gezählt, vom Bon, entnommen oder verbraucht.

Die Liste zeigt den geschätzten Wert des Vorrats zu Durchschnittspreisen.

<Shot name="shopping-stock" alt="Vorrat in Packungen mit Mindestbestand und Reichweite in Tagen" />

### Mindestbestand und Nachbestellen

Je Vorratsartikel stellst du ein:

- **Mindestens (Packungen):** Fällt der Bestand darunter, kommt der Artikel auf die Einkaufsliste,
  unter dem Namen deiner Wahl, mit Menge und Laden vom letzten Mal. Einmal je Unterschreiten:
  Nimmst du ihn von Hand von der Liste, bleibt er weg, bis der Bestand wieder darüber war.
- **Verbrauch pro Tag:** Eine feste Menge, etwa Hundefutter, wird täglich automatisch abgebucht.
  Ohne Angabe misst Trackalizer den Verbrauch aus Entnahmen und Verbrauchtem der letzten 90 Tage
  (ab 14 Tagen Verlauf). Daraus folgt „reicht noch 12 Tage, bis 15.12.“.
- **Auf die Liste … Tage vor leer:** Der Artikel kommt so viele Tage vor dem Aufbrauchen auf die
  Liste.

## In der App

Die App hat oben einen Umschalter **Liste · Bons · Vorrat · Preise** (bei Bons mit der Zahl der
offenen). Dort findest du die Liste, die **Bons** (fotografieren oder teilen, offene und erledigte, Zeilen
zuordnen mit Lebensmittelsuche, Barcode, neuem Lebensmittel oder Produkt), **Vorrat** (per Suche
oder Barcode hinzufügen, entnehmen, neu zählen, „reicht bis“) und **Preise**. Läden verwaltest du
im Browser.
