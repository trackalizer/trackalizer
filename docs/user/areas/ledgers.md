---
description: "Offene Posten: laufende Konten mit einer Person wie einer Haushaltshilfe – Belastungen, Zahlungen und der Saldo dazwischen."
---

# Offene Posten

**Offene Posten** sind laufende Konten mit einer Person, zum Beispiel einer Haushaltshilfe:
wiederkehrende Belastungen wie Putzen oder eine Wäschepauschale auf der einen Seite, deine
Zahlungen und Einkäufe auf der anderen. Der Saldo sagt, wer wem wie viel schuldet.

## Ein Konto anlegen

**Neues Konto** legt ein Konto pro Person an: Name, optional der passende Kontakt, Notizen. Die
Übersicht zeigt je Konto den Saldo („Du schuldest Anna 45,00 €“, „Anna schuldet dir 12,00 €“
oder „Ausgeglichen“), die nächste Fälligkeit und die letzte Buchung.

Ein ausgeglichenes Konto, das nicht mehr gebraucht wird, **archivierst** du. Es verschwindet aus
der Liste, bleibt aber erhalten.

<Shot name="ledgers-list" alt="Zwei Konten mit offenem Betrag in beide Richtungen" />

## Buchungen

Eine **Buchung** hat ein Datum, eine Art, eine Beschreibung und einen Betrag zu Gunsten der Person
oder zu deinen Gunsten:

| Art | Beispiel | Wirkung |
|---|---|---|
| **Belastung** | Putzen | du schuldest mehr |
| **Zahlung** | Überweisung | du schuldest weniger |
| **Einkauf** | Wocheneinkauf für die Person, oder die Person hat für dich eingekauft | je nachdem, wer bezahlt hat |
| **Sonstiges** | alles andere | frei wählbar |

Die Buchungen sind nach Monaten gruppiert. Der aktuelle und der vorige Monat sind offen, ältere
zeigen zusammengeklappt „dazu“, „ab“ und den Saldo am Monatsende. Gelöscht wird nichts von
selbst: Der Saldo ist die Summe aller Buchungen, und der Verlauf beantwortet später Fragen.

Oben steht der **Durchschnitt pro Monat** der letzten bis zu drei vollen Monate. Liegt „ab“
deutlich unter „dazu“, wächst der Betrag, den du schuldest. So siehst du, ob ein Dauerauftrag zu
den Belastungen passt.

<Shot name="ledger-entries" alt="Buchungen eines Kontos nach Monaten mit Saldo am Monatsende" />

## Wiederkehrende Buchungen

Unter **Wiederkehrend** legst du Belastungen (etwa Putzen jeden Dienstag) und Zahlungen (deinen
Dauerauftrag) an: Betrag, erste Fälligkeit, Rhythmus wöchentlich an bestimmten Tagen, monatlich
oder jährlich.

- Am Fälligkeitstag bucht Trackalizer sie automatisch als echte Buchung, markiert mit
  „automatisch gebucht“.
- Fällt einmal etwas aus, löschst du die einzelne Buchung. Sie bleibt gelöscht.
- Ein neuer Betrag gilt ab der nächsten Fälligkeit, frühere Buchungen bleiben, wie sie sind.
- Beendest du eine wiederkehrende Buchung, bleiben ihre bisherigen Buchungen erhalten.

<Shot name="ledger-account" alt="Konto der Haushaltshilfe mit Saldo und wöchentlicher Buchung" />

## Einkäufe für eine Person

Kaufst du für jemanden ein, muss das nicht von Hand gebucht werden:

- **Einkaufsliste:** Ein Artikel kann „für“ eine Person sein. Abgehakte Artikel bucht
  **Als Einkauf buchen** mit dem Betrag vom Kassenbon auf ihr Konto.
- **Kassenbon:** Ordnest du Zeilen eines Bons einer Person zu, bucht **Bon erledigen** ihren
  Anteil samt Pfand als Einkauf, mit Text wie „Rewe: Milch, Brot“.
- **Vorrat:** **Für Person entnehmen** bucht Packungen aus dem Vorrat zum Durchschnittspreis.

Mehr dazu unter [Einkauf und Vorrat](./shopping).

## In der App

Die App zeigt die Konten mit Saldo und Buchungen und erfasst neue Buchungen, auch **Aus dem
Vorrat**. Konten und wiederkehrende Buchungen legst du im Browser an.
