---
description: "Adressbuch mit Geburtstagen, eigene Termine, Feiertage, abonnierte Kalender und Abfuhrtermine an einem Ort, mit Erinnerungen in der App."
---

# Kontakte und Kalender

**Kontakte** sind dein Adressbuch mit Geburtstagen und Jahrestagen. Der **Kalender** zeigt deine
eigenen Termine zusammen mit Geburtstagen, Feiertagen, abonnierten Kalendern, Abfuhrterminen und
den Fälligkeiten von Fahrzeugen und Inventar. Die Android-App erinnert dich daran.

## Kontakte

Jeder Kontakt erscheint als Karte mit Telefonnummern, E-Mail-Adressen, Adressen (mit Link zur
Karte bei OpenStreetMap), Geburtstag, weiteren Tagen und Notizen.

- **Neuer Kontakt** legt einen an: Vorname, Nachname, Spitzname, Firma, beliebig viele Nummern,
  Adressen und E-Mail-Adressen mit einer Art wie „Mobil“ oder „Zuhause“.
- **Geburtstag und weitere Tage:** Tag und Monat, das Jahr ist optional. Lass es leer, wenn du es
  nicht kennst. Unter „Weitere Tage (jährlich)“ trägst du etwa einen Hochzeitstag ein.
- **Gruppen:** frei benannt, etwa „Familie“ oder „Arbeit“, mehrere pro Kontakt. Mit Enter oder
  Komma fügst du eine Gruppe hinzu, schon benutzte werden vorgeschlagen. Über der Liste filtern die
  Gruppen-Chips.
- **Suche** nach Name, Firma, E-Mail oder Telefonnummer.
- **Favoriten:** Der Stern markiert einen Kontakt. Favoriten stehen oben und in der Kachel
  Kontakte der Übersicht, mit Knöpfen zum Anrufen und Schreiben. Darunter zeigt die Kachel den
  nächsten Geburtstag oder Jahrestag der kommenden 30 Tage.

In der App rufst du einen Kontakt direkt an, schreibst eine SMS oder öffnest die Adresse in deiner
Karten-App. Kontakte lassen sich dort auch bearbeiten.

<Shot name="contacts" alt="Kontakte mit Suche, Gruppen und Favoriten" />

## Kalender

Der Kalender hat drei Ansichten:

- **Monat:** sechs Wochen, bis zu drei Einträge je Tag, „+n weitere“ öffnet die Woche. Ein Klick
  auf einen Tag legt dort einen ganztägigen Termin an.
- **Woche:** Stundenraster mit einer Zeile für ganztägige Termine. Ein Klick auf eine Stunde legt
  einen Termin an.
- **Liste:** die nächsten 60 Tage.

Trackalizer merkt sich die zuletzt benutzte Ansicht. In der App gibt es **Liste** und **Monat**.

Geburtstage erscheinen mit einer Torte und dem Alter, etwa „Anna (41)“, Jahrestage mit einem
Herz. Ein Klick öffnet den Kontakt. Kalender mit einem Symbol zeigen es statt des Farbpunkts,
Abfuhrtermine je nach Abfallart als Tonne, Bio, Papier, Gelber Sack und so weiter.

<Shot name="calendar-month" alt="Monatsansicht des Kalenders mit Terminen, Geburtstagen und Fälligkeiten" />

### Termine

**Neuer Termin** öffnet den Dialog, im Web und in der App gleich:

- Titel, Kalender, **Ganztägig** oder mit Uhrzeit, Beginn und Ende, Ort, Notizen.
- **Wiederholen:** täglich, wöchentlich (an gewählten Wochentagen), monatlich, jährlich, jeweils
  alle n Tage, Wochen, Monate oder Jahre. Monatlich geht nach dem Tag des Monats („am 15.“) oder
  nach dem Wochentag („am ersten Sonntag“, „am letzten Freitag“). Die Wiederholung endet nie, an
  einem Datum oder nach einer Anzahl.
- **Erinnerungen:** wie im Kalender eingestellt oder eigene, etwa „1 Tag vorher“ oder bei
  ganztägigen Terminen „Am Vortag um 19:00“.

Änderst oder löschst du einen Termin einer Serie, fragt Trackalizer: **Nur diesen Termin** oder
**Alle Termine der Serie**. Wiederholte Termine behalten ihre Uhrzeit auch über die Zeitumstellung.

### Kalender verwalten

Unter **Kalender verwalten** legst du Kalender an und stellst sie ein:

| Art | Was |
|---|---|
| **Eigener Kalender** | für deine Termine, einer ist von Anfang an da |
| **Geburtstage** | kommt von selbst aus den Kontakten, lässt sich nur ausblenden |
| **Feiertage** | Land und Bundesland wählen. Deutschland nach Bundesland, Österreich landesweit. Die gesetzlichen Feiertage werden berechnet, nicht abgerufen. Feiertage einzelner Städte oder Gemeinden fehlen. |
| **Kalender abonnieren** | eine `.ics`- oder `webcal`-Adresse, etwa Schulferien oder Vereinstermine. Wird alle 12 Stunden neu abgerufen. |
| **Abfuhrtermine** | Entsorger, Ort, Straße und Hausnummer aus dem Verzeichnis des Entsorgers |
| **Fahrzeuge**, **Inventar** | kommen von selbst mit dem ersten Fahrzeug oder Gegenstand: Fälligkeiten wie HU, Wartungen, Ende von Gewährleistung und Garantie |

Für jeden Kalender stellst du Name, Farbe und Symbol ein, dazu Erinnerungen für alle seine
Termine, ob er angezeigt wird (ausgeblendete Kalender erinnern auch nicht) und ob er in den
Kalender fürs Handy kommt (siehe unten). Abonnierte Kalender und Abfuhrtermine zeigen, wann sie
zuletzt abgerufen wurden, mit **Jetzt abrufen**. Ihre Termine lassen sich in Trackalizer nicht
ändern.

::: info Abfuhrtermine
Rund 175 Landkreise, Städte und Entsorger in Deutschland lassen sich direkt abrufen, vor allem
über AWIDO, abfall.io, Jumomind/MyMüll, AbfallNavi und C-Trace. Such im Feld
**Entsorger** nach deinem Landkreis oder deiner Stadt und wähl dann Ort, Straße und Hausnummer;
gibt es nur einen Eintrag, wählt Trackalizer ihn selbst. Fehlt dein Entsorger, abonnierst du
seinen ICS-Kalender, falls er einen anbietet. Kommen die Termine per Brief, liest die KI sie aus
einem Foto (siehe unten). Abfuhrtermine erinnern standardmäßig am Vorabend um 19:00.
:::

Adressen im eigenen Netz darf nur ein Admin abonnieren. So kann niemand über den Server das
Heimnetz abtasten.

<Shot name="calendar-settings" alt="Kalender verwalten: eigene, Geburtstage, Fahrzeuge, Inventar und Feiertage" />

### Termine aus einem Bild

Mit eingerichteter [KI](../start/first-steps#ki-einrichten-optional) liest Trackalizer Termine aus
einem Foto oder PDF, etwa einem Schreiben des Entsorgers, einem Ferienplan oder einem Spielplan:

1. **Termine aus Bild** im Kalender oder unter Kalender verwalten (in der App im Kalender oder
   über Teilen → **Termine**).
2. Bild oder PDF wählen, optional einen Hinweis für die KI („nur Papier“, „nur Heimspiele“) und das
   Jahr, falls das Schreiben keines nennt.
3. Die Liste prüfen: Datum, Uhrzeit und Titel korrigieren, abgewählte Zeilen werden nicht
   eingetragen. Ohne Uhrzeit ist ein Termin ganztägig.
4. In einen eigenen Kalender eintragen oder einen neuen anlegen, mit Farbe, Symbol und
   Erinnerungen.

### Im Kalender des Handys anzeigen

Unten unter **Kalender verwalten** erzeugst du eine geheime Adresse, die Kalender-Apps abonnieren
können: in Google Kalender mit „Per URL hinzufügen“, auf Android etwa mit ICSx⁵, bei Apple mit
„Kalenderabo hinzufügen“. Sie enthält alle Kalender mit „In den Kalender fürs Handy übernehmen“,
mit Wiederholungen und Erinnerungen.

::: warning Adresse nicht weitergeben
Wer die Adresse kennt, sieht deine Termine. **Neue Adresse** macht die alte ungültig,
**Ausschalten** beendet alle Abos.
:::

## In der App

- **Liste** (60 Tage) und **Monat** mit farbigen Punkten und dem gewählten Tag darunter.
- **+** und ein Tipp auf einen eigenen Termin öffnen den Termin-Dialog. Geburtstage, Abos und
  Abfuhrtermine öffnen nur zum Lesen.
- Kalender verwalten und Abos einrichten geht im Browser.
- **Erinnerungen** kommen als Benachrichtigung aufs Handy, ohne Push-Dienst. Die App plant sie für
  die nächsten 30 Tage, öffne sie also mindestens einmal im Monat (siehe
  [Android-App](../start/android-app#erinnerungen)). Hast du Benachrichtigungen abgelehnt, zeigt
  der Kalender einen Hinweis mit dem Weg in die Einstellungen.
