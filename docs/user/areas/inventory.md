---
description: "Das Inventar: Seriennummern, Kaufdatum und Rechnung, Gewährleistung und Garantie, Wartung und Reparaturen deiner Geräte."
---

# Inventar

Im **Inventar** hältst du fest, was du besitzt und wofür du später die Angaben brauchst: den
Mähroboter, den Fernseher, die Bohrmaschine. Seriennummer, wann und wo gekauft, die Rechnung,
Gewährleistung und Garantie, Wartung und Reparaturen.

## Gegenstände

**Gegenstand anlegen** mit:

- Name, Kategorie (frei, etwa „Garten“, früher benutzte werden vorgeschlagen), Hersteller, Modell,
  Seriennummer, Ort (etwa „Keller“ oder „Gartenhaus“), Notizen.
- Kaufdatum, Preis und wo gekauft.
- **Gewährleistung und Garantie** (siehe unten).

Die Liste ist nach Kategorien gruppiert und zeigt je Gegenstand Hersteller und Modell, den Ort, bis
wann er abgesichert ist (markiert, wenn das in den nächsten 60 Tagen endet) und die nächste
Wartung. Die Suche findet Name, Hersteller, Modell und Seriennummer. Der Filter
**Unvollständig** zeigt Gegenstände ohne Rechnung oder Buchung.

**Status:** In Benutzung, Defekt, Verkauft oder Entsorgt, jeweils mit Datum. Verkauftes und
Entsorgtes bleibt erhalten und steht eingeklappt unten in der Liste.

<Shot name="inventory-list" alt="Inventar nach Kategorien mit Gewährleistung, die bald endet" />

## Gewährleistung und Garantie

Trackalizer hält beides auseinander, wie es das deutsche Recht tut:

- **Gewährleistung (Händler):** gesetzlich, gegenüber dem Händler, ab Kaufdatum. Bei Neuware
  24 Monate. Keine zum Beispiel bei privat gebraucht Gekauftem.
- **Garantie (Hersteller):** freiwillig vom Hersteller, oft länger nach einer Registrierung. Du
  trägst das Enddatum ein, oder „n Monate ab Kauf“ füllt es aus.

Der Gegenstand zeigt beide Enden mit den verbleibenden Tagen. Solange er in Benutzung oder defekt
ist, stehen die Enden im Kalender **Inventar** und erinnern dich eine Woche vorher.

<Shot name="inventory-item" alt="Ein Gegenstand mit Angaben, Gewährleistung und Garantie" />

## Dokumente aus Paperless

Nutzt du [Paperless-ngx](https://docs.paperless-ngx.com/), verknüpfst du Rechnung, Garantieschein,
Anleitung oder anderes mit **Aus Paperless verknüpfen**. Die Suche ist mit Hersteller, Modell oder
Name vorbelegt. Trackalizer liest nur und ändert nichts in Paperless. **In Paperless öffnen**
springt zum Dokument.

Paperless richtest du unter **Profil → Anbindungen → Paperless** ein: Adresse, API-Token (in
Paperless unter Profil → API-Auth-Token) und optional ein **Freigabe-Tag**. Mit Tag sieht
Trackalizer nur Dokumente, die ihn tragen, ohne alles, was der Token sieht. **Verbindung testen**
zeigt, wie viele Dokumente freigegeben sind. Ohne Paperless bleibt
der Abschnitt ausgeblendet.

## Kaufbeleg

Optional verknüpfst du den Gegenstand mit seinem **Kassenbon** (ein erledigter Bon rund um das
Kaufdatum) und seiner **Bankbuchung**. Trackalizer schlägt Buchungen vor: zuerst eine mit der
Bestellnummer aus der Rechnung in Paperless, dann eine über genau den Preis (bis 120 Tage vor dem
Kauf, für Vorkasse), dann höhere Sammelbuchungen.

- Hat der Gegenstand eine **Budget-Kategorie**, übernimmt die verknüpfte Buchung sie samt Namen als
  Notiz, außer du hast sie von Hand kategorisiert. Eine Sammelbuchung wird aufgeteilt: der Preis in
  die Kategorie des Gegenstands, der Rest nach den Regeln.
- Brauchst du keinen Beleg, etwa bar bezahlt oder geschenkt, setzt du **Keine Rechnung nötig** oder
  **Keine Buchung nötig**. Dann gilt der Gegenstand nicht als unvollständig.

## Vermögen

**Im Vermögen zählen** legt einen Vermögenswert mit dem Preis am Kaufdatum an. Spätere Werte
trägst du dort ein. Das ist nur für Wertvolles gedacht und standardmäßig aus.

## Wartung und Verlauf

- **Aufgabe:** Titel (etwa „Messer tauschen“), fällig am, optional wiederholen alle n Monate.
  **Erledigt** mit Datum, optional Kosten und Notiz. Eine wiederkehrende Aufgabe wird danach neu
  angelegt, gerechnet ab dem Erledigt-Tag.
- **Verlauf:** Erledigte Aufgaben und Einträge wie „Akku getauscht“ oder eine Reparatur, mit den
  Kosten insgesamt.

Fälligkeiten stehen im Kalender **Inventar** und kommen als Erinnerung in die App.

## In der App

Die App zeigt die Liste und die Gegenstände wie im Browser (ein Gegenstand mit dem Umschalter
**Details · Wartung**), öffnet Paperless-Dokumente im Browser,
legt Gegenstände an und bearbeitet sie, hakt Aufgaben ab und trägt Verlauf ein. Dokumente, Belege,
Buchungen und das Vermögen verknüpfst du im Browser.
