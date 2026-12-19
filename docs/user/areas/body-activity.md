---
description: "Wiegungen und Körperwerte, Schritte, Aktivkalorien, Schlaf, Puls und Trainings – und wie sie in die Energiebilanz eingehen."
---

# Körper und Aktivität

Zwei Bereiche gehören zusammen: **Körper** sammelt deine Wiegungen und Körperwerte, **Aktivität**
die Werte, die ein Gerät einmal am Tag liefert, also Schritte, Aktivkalorien, Schlaf und Puls,
dazu deine Trainings. Beide speisen die [Ernährungsziele](./nutrition#ziele) und die
Energiebilanz.

## Woher die Werte kommen

| Quelle | Was | Wie |
|---|---|---|
| **Waagen-App per Bild** | Gewicht, Körperfett, Muskeln, Wasser, Knochen, Viszeralfett, Grundumsatz … | Ergebnisbild teilen, die KI liest es ([unten](#korperwerte-aus-einem-bild)) |
| **Gewicht von Hand** | Gewicht | Kachel Körper in der Übersicht |
| **Health Connect** (Android-App) | Schritte, Aktivkalorien, Ruhepuls, Schlafdauer | die App gleicht beim Öffnen ab ([unten](#health-connect)) |
| **Polar** | Aktivkalorien, Distanz, Aktivitätsstufen, Schlaf, Nachtpuls, HRV, Trainings | der Server holt stündlich ab ([unten](#polar)) |
| **MyFitnessPal-Import** | Wiegungen, Schritte, Trainings aus der Vergangenheit | siehe [Ernährung](./nutrition#daten-mitbringen-myfitnesspal) |

Neben jedem Wert steht, woher er kommt. Werte ohne Quelle hast du selbst eingetragen.

## Körper

Die Seite **Körper** zeigt oben den Verlauf und die letzten Werte je Messwert, darunter deine
letzten Messungen.

- **Verlauf:** Wähle über die Chips einen Messwert, etwa Gewicht oder Körperfett, und den
  Zeitraum (1 Monat, 3 Monate, 1 Jahr, Alles). Zeigst du auf einen Punkt oder tippst ihn an,
  stehen Wert und Datum über dem Diagramm.
- **Erklärung:** Unter dem Diagramm steht kurz, was der Wert bedeutet und wie du ihn liest. Werte,
  die eine Waage per Bioimpedanz schätzt (Körperfett, Muskeln, Wasser), sind ungenau. Vergleiche
  sie unter gleichen Bedingungen, etwa morgens nüchtern, und achte auf den Trend.
- **Messungen:** Eine Messung fasst die Werte eines Moments zusammen, also einer Wiegung. Der
  Mülleimer löscht sie, vorher fragt Trackalizer nach.

<Shot name="body-chart" alt="Verlauf des Gewichts über drei Monate mit Auswahl der Messwerte" />

### Gewicht eintragen

Am schnellsten trägst du das Gewicht in der Kachel **Körper** der Übersicht ein. Dort siehst du
auch das letzte Gewicht mit der Veränderung zur vorigen Messung und den Verlauf der letzten drei
Monate.

<Shot name="body-measurements" alt="Liste der Messungen, ältere nach Monaten zusammengefasst" />

### Körperwerte aus einem Bild

Viele Waagen, zum Beispiel über Huawei Health, geben ihre Werte nur in ihrer eigenen App heraus.
Trackalizer liest stattdessen das Ergebnisbild, mit allen Werten, auch der Muskelmasse:

1. In der Waagen-App das Messergebnis als Bild teilen und **Trackalizer** wählen, dann
   **Körperwerte (Waage)**. Oder in der App unter **Körper → Körperwerte aus Bild** ein Bild aus
   der Galerie wählen.
2. Die KI liest Datum, Uhrzeit und die Werte.
3. Du prüfst das Formular. Leere Felder werden nicht gespeichert, unplausible Werte verhindern das
   Speichern, bis du sie korrigierst.
4. Gespeichert wird eine Messung. Ist dieselbe Messung (gleiches Datum, gleiche Uhrzeit) schon da,
   fragt die App, ob sie sie **ersetzen** soll.

Dafür muss die [KI eingerichtet](../start/first-steps#ki-einrichten-optional) sein. Zum
Abschreiben reicht ein kleines, günstiges Modell.

## Aktivität

Die Seite **Aktivität** zeigt die Schritte und Aktivkalorien von heute, den Verlauf (ein Balken je
Tag) mit den letzten Werten, deine Trainings und die Quellen. In der App teilt ein Umschalter sie
in **Verlauf** und **Trainings** (mit Polar und Health Connect); ebenso **Körper** in **Verlauf**
und **Messungen**.

- **Aktivitätsstufen** (mit Polar): wie sich ein Tag auf Ruhe, Sitzen, niedrige, mittlere und
  hohe Aktivität verteilt. Wähle einen Tag, um seine Zeiten zu sehen.
- **Trainings** (mit Polar): Sportart, Beginn, Dauer, Distanz, Ø und maximaler Puls, kcal.
- **Quellen:** wann Health Connect und Polar zuletzt abgeglichen haben, mit **Polar jetzt
  abgleichen** und dem Weg zu den Einstellungen.

Die Aktivkalorien fließen in die Ernährungsziele, wenn du dort als Aktivität **gemessene
Aktivkalorien** wählst.

<Shot name="activity" alt="Aktivität: Schritte, Distanz und Aktivkalorien von heute, darunter der Verlauf der Schritte" />

### Health Connect

Health Connect ist die Sammelstelle von Android für Gesundheitsdaten. Dort landen die Schritte des
Handys und die Werte anderer Apps, etwa deiner Uhr. Ab Android 14 ist es eingebaut, davor gibt es
die App „Health Connect“ im Play Store.

1. In der App unter **Aktivität → Trainings** auf der Karte Health Connect **Zugriff erlauben** tippen und
   die Werte freigeben: Schritte, Aktivkalorien, Ruhepuls, Schlaf. Trackalizer liest nur, es
   schreibt nichts nach Health Connect.
2. Die App gleicht beim Öffnen ab und wenn sie wieder in den Vordergrund kommt, höchstens alle
   15 Minuten. **Jetzt abgleichen** startet es sofort. Der erste Abgleich holt die letzten
   30 Tage.
3. Die Karte zeigt nach dem Abgleich, welche App jeden Wert geliefert hat, oder „keine Daten in
   Health Connect“.

Health Connect fasst die Werte je Tag zusammen und rechnet Überschneidungen mehrerer Apps heraus.
Der heutige Wert wächst bei jedem Abgleich mit. Einen Abgleich im Hintergrund gibt es noch nicht:
Öffne die App ab und zu, damit die Werte aktuell bleiben.

### Polar

Mit einer Polar-Uhr holt der Server die Daten stündlich direkt bei Polar ab, auch ohne Handy:
Aktivkalorien, Distanz, Aktivitätszeit, Aktivitätsstufen, Schlafdauer und Schlaf-Score, Nachtpuls
und HRV aus Nightly Recharge sowie deine Trainings. Die Schritte kommen weiter über Health
Connect, dort sind Handy und Uhr schon zusammengeführt.

**Einmal für die Instanz (Admin):**

1. Unter [admin.polaraccesslink.com](https://admin.polaraccesslink.com/) mit deinem
   Polar-Flow-Konto einen Client anlegen.
2. Als Callback-Adresse die Adresse eintragen, die unter **Systemeinstellungen → Anbindungen →
   Polar** steht.
3. Client-ID und Client-Secret dort eintragen.

**Je Konto:** unter **Profil → Anbindungen → Polar** auf **Mit Polar verbinden** klicken und bei
Polar zustimmen. Die ersten Daten kommen sofort. Polar liefert die letzten 28 Tage, Trainings erst
ab der Verbindung. **Verbindung trennen** beendet den Abruf, die bisher geholten Werte bleiben.

Polar kennt keinen täglichen Ruhepuls. Am nächsten kommt der Nachtpuls. Meldet Polar fehlende
Zustimmungen, bestätigst du sie unter account.polar.com und verbindest neu.

## Messwerte im Überblick

| Bereich | Messwerte |
|---|---|
| Körper | Gewicht, Körperfett, Muskelmasse, Skelettmuskelmasse, Magermasse, Knochenmasse, Körperwasser, Protein, Viszeralfett, Grundumsatz, Herzfrequenz (von der Waage) |
| Aktivität | Schritte, Aktivkalorien, Distanz, Aktivitätszeit, Tagesziel, Inaktivitätsmarkierungen, Zeit je Aktivitätsstufe, Ruhepuls, Nachtpuls, HRV (Nacht), Schlafdauer, Schlaf-Score |

Die Skelettmuskelmasse umfasst nur die Muskeln, die du trainieren kannst. Sie ist der beste Wert,
um den Erfolg von Krafttraining zu verfolgen. Die Herzfrequenz, die eine Waage misst, ist kein
Ruhepuls und wird deshalb getrennt geführt.
