---
description: "Kilometerstände, Tanken und Kosten, Erinnerungen an HU, Inspektion und Reifen und ein Fahrtenbuch für das Finanzamt."
---

# Fahrzeuge

Unter **Fahrzeuge** führst du je Auto (oder Motorrad) km-Stände, Tanken und Kosten, Erinnerungen
an HU, Inspektion und Reifen und auf Wunsch ein **Fahrtenbuch für das Finanzamt**.

## Fahrzeug anlegen

**Fahrzeug anlegen** mit Name (etwa „Golf“), Kennzeichen, Modell, Antrieb (Benzin, Diesel,
Elektro, Hybrid, Autogas, Erdgas) und Notizen.

Die Liste zeigt je Fahrzeug Kennzeichen und Modell, den aktuellen km-Stand mit Datum, die nächste
fällige Erinnerung und, beim Fahrtenbuch, Lücken in der km-Kette. Archivierte Fahrzeuge stehen
eingeklappt darunter.

Ein Fahrzeug hat die Reiter **Übersicht · km-Stände** (bzw. **Fahrtenbuch**) **· Kosten ·
Erinnerungen · Einstellungen**.

## Übersicht

Oben stehen die fälligen Erinnerungen, darunter eine Tabelle **Pro Jahr**: gefahrene km, Kosten,
Kosten pro km, Verbrauch (l/100 km oder kWh/100 km) und beim Fahrtenbuch der dienstliche Anteil.

- Die **km** kommen aus km-Ständen, Tankstopps mit km-Stand und Fahrten. Der höchste Wert ist der
  aktuelle km-Stand.
- Der **Verbrauch** wird von voller Tankfüllung zu voller Tankfüllung gerechnet. Teilbetankungen
  dazwischen zählen mit.

<Shot name="vehicle-overview" alt="Fahrzeug-Übersicht: als Nächstes fällig und Kosten pro Jahr" />

## km-Stände

Ab und zu ein km-Stand reicht, für die km pro Jahr und für Erinnerungen nach km. Tankstopps mit
km-Stand zählen auch. Bei Fahrzeugen mit Fahrtenbuch ersetzt der Reiter **Fahrtenbuch** diesen
Reiter.

## Tanken und Kosten

**Tanken / Kosten** erfasst Datum, Art, Betrag und optional den km-Stand. Arten sind Tanken,
Laden, Inspektion / Wartung, Reparatur, Reifen, HU / AU, Versicherung, Kfz-Steuer, Parken,
Maut / Vignette, Wäsche / Pflege und Sonstiges.

Beim Tanken und Laden kommen Menge (Liter oder kWh) und **vollgetankt** bzw. **voll geladen**
dazu. Für den Verbrauch braucht es km-Stand und Menge.

<Shot name="vehicle-costs" alt="Tankstopps und Kosten, Tankstopps mit der bezahlten Buchung" />

### Verbindung zu den Finanzen

Führst du deine Konten unter [Finanzen](./finances):

- **Buchungen mit dem Kennzeichen** im Verwendungszweck, etwa die Kfz-Steuer oder die
  Versicherung, zählen automatisch als Kosten des Fahrzeugs (markiert mit „aus einer Buchung unter
  Finanzen“). Geändert werden sie unter **Finanzen → Buchungen**. Bei einer aufgeteilten
  Sammelbuchung zählt der Teil, dessen Notiz das Kennzeichen nennt.
- **Kartenzahlungen an der Tankstelle** werden nach dem Import automatisch dem Tankstopp
  zugeordnet, wenn sie eindeutig sind. Der Tankstopp zeigt dann „bezahlt: Konto, Datum“. Sonst
  bietet der Abschnitt **Bezahlt** passende Buchungen an („passt sicher“ oder „möglich“), die du mit
  **Zuordnen** verknüpfst.

## Erinnerungen

**Erinnerung anlegen:** Die Art (HU, Inspektion, Reifenwechsel, Sonstiges) füllt Bezeichnung und
die übliche Wiederholung vor: HU alle 24 Monate, Inspektion alle 12 Monate oder 15.000 km, Reifen
alle 6 Monate. Du trägst **Fällig am** und/oder **oder bei km** ein.

- Fällig ist, was zuerst kommt: das Datum oder der km-Stand. Erinnerungen nach km datiert
  Trackalizer über die km pro Tag des letzten Jahres.
- **Erledigt** mit Tag und km-Stand. Mit Wiederholung wird die nächste ab diesem Tag und km-Stand
  geplant.
- Erinnerungen stehen im Kalender **Fahrzeuge** (siehe [Kontakte und Kalender](./calendar)) und
  kommen 7 Tage vorher und am Tag als Benachrichtigung in die App.

## Fahrtenbuch für das Finanzamt

Fährst du einen Dienstwagen oder setzt Fahrten von der Steuer ab, kann ein Fahrzeug ein
Fahrtenbuch nach den Regeln des Finanzamts führen. Du schaltest es unter **Einstellungen →
Fahrtenbuch für das Finanzamt führen** ein, mit dem Tag und dem km-Stand zu Beginn.

::: warning Kein Zurück, sobald Fahrten eingetragen sind
Solange es keine Fahrten gibt, geht es mit **Zurück zu privat** wieder zurück. Mit eingetragenen
Fahrten bleibt das Fahrtenbuch bestehen, und das Fahrzeug lässt sich nur noch archivieren, nicht
löschen. Das Fahrtenbuch muss aufbewahrt werden.
:::

### Fahrten eintragen

**Fahrt eintragen:** Art (Dienstlich, Wohnung–Arbeit, Privat), Datum, **km Beginn** (aus dem Ende
der letzten Fahrt vorbelegt), **km Ende** oder **oder gefahrene km**, eine Bemerkung (etwa „Umweg
wegen Stau“). Dienstliche Fahrten brauchen dazu **Reiseziel**, **Reisezweck** und
**Geschäftspartner**.

Trackalizer achtet darauf, was das Finanzamt erwartet:

- **Lückenlose km-Kette:** Fehlen km zwischen zwei Fahrten, erscheint eine Warnung „Lücken im
  Fahrtenbuch“. Trag die fehlenden Fahrten nach, auch private.
- Abgelehnt werden Fahrten in der Zukunft, vor dem Beginn des Fahrtenbuchs, mit km, die sich mit
  einer anderen Fahrt überschneiden, und solche, deren Datum und km nicht zur Reihenfolge passen.
- **Zeitpunkt der Erfassung:** wird gespeichert. Fahrten, die erst mehr als 7 Tage später erfasst
  wurden, sind markiert.

### Ändern und stornieren

Fahrten lassen sich nicht löschen:

- **Fahrt ändern** braucht einen Grund. Der bisherige Stand bleibt gespeichert; „n× geändert“ öffnet
  den Verlauf mit jeder Änderung, ihrem Grund und dem alten Stand.
- Eine falsche Fahrt wird mit Grund **storniert**. Sie bleibt durchgestrichen sichtbar.

### Export

Je Jahr exportierst du das Fahrtenbuch als **CSV** (für Excel) oder über **Drucken / PDF**. Beides
enthält den Zeitpunkt der Erfassung, Änderungen und Stornos.

## Fotos statt Abtippen

Mit [eingerichteter KI](../start/first-steps#ki-einrichten-optional) liest die App Fotos aus:

- **Vom Tacho ablesen:** der Gesamt-km-Stand. Meilen werden umgerechnet.
- **Zapfsäule fotografieren:** Betrag, Liter und Literpreis von der Zapfsäule oder der
  Tankquittung.

Das geht beim km-Stand, bei der Fahrt und beim Tanken oder über **Teilen** an Trackalizer mit
**km-Stand (Tacho)** bzw. **Tanken (Zapfsäule)**. Kommt das Bild über Teilen, fragst du
**Welches Fahrzeug?**. Liegt der km-Stand unter dem letzten oder weit darüber, weist Trackalizer
darauf hin, falls es das falsche Fahrzeug ist. Danach geht es mit **Fahrt bis hier eintragen** oder
**Tanken mit diesem km-Stand** weiter.

## In der App

Die App zeigt die Fahrzeuge mit Übersicht, erfasst km-Stände, Fahrten und Kosten (auch per Foto),
zeigt unter einem Umschalter **Übersicht · Fahrtenbuch** (bzw. **km-Stände**) **· Kosten** die
letzten Einträge, storniert Fahrten und hakt Erinnerungen ab. Erinnerungen anlegen, der
Export und die Einstellungen gehen im Browser.
