---
layout: home
# The title already names the site; no "| Trackalizer" suffix.
titleTemplate: false
title: Trackalizer – Handbuch
hero:
  name: Trackalizer
  text: Handbuch
  tagline: Ernährung, Körper und Aktivität, Kalender, Haushalt, Fahrzeuge und Finanzen an einem Ort, auf deinem eigenen Server.
  actions:
    - theme: brand
      text: Installation
      link: /start/installation
    - theme: alt
      text: Erste Schritte
      link: /start/first-steps
features:
  - title: Ernährung
    details: Tagebuch mit Barcode und Open Food Facts, eigene Lebensmittel, Rezepte und Gerichte, Tagesziele aus deinen Daten, Schätzungen per KI.
    link: /areas/nutrition
  - title: Körper und Aktivität
    details: Wiegungen (auch vom Bild der Waagen-App), Schritte und Aktivkalorien aus Health Connect, Trainings von Polar, Energiebilanz.
    link: /areas/body-activity
  - title: Kontakte und Kalender
    details: Termine mit Wiederholungen, Geburtstage, Feiertage, ICS-Abos, Müllabfuhr und Erinnerungen in der App.
    link: /areas/calendar
  - title: Haushalt
    details: Offene Posten mit Personen, Einkaufsliste, Kassenbons, Preise, Vorräte und das Inventar mit Garantie und Wartung.
    link: /areas/shopping
  - title: Fahrzeuge
    details: Kilometerstände, Tanken und Kosten, Erinnerungen und das Fahrtenbuch fürs Finanzamt.
    link: /areas/vehicles
  - title: Finanzen und Depots
    details: Konten mit CSV-Import, Kategorien und Regeln, Budgets, Depots mit Kursen und Steuern, Vermögen.
    link: /areas/finances
---

## Was ist Trackalizer?

Trackalizer ist ein persönlicher Tracker, den du selbst betreibst: ein Docker-Container mit einer
SQLite-Datei. Deine Daten bleiben auf deinem Server. Du nutzt ihn im Browser und mit der
Android-App. Jedes Konto sieht nur seine eigenen Daten, eine Instanz kann aber mehrere Personen
haben, etwa einen Haushalt.

Der Name sagt, was er tut: **Track**ing, also alles mit wenig Aufwand erfassen, und **Analyz**ing,
also Zusammenhänge zwischen den Bereichen sehen, zum Beispiel Essen und Gewicht oder
Lebensmittelkosten aus den Kassenbons.

## So ist das Handbuch aufgebaut

- **Einstieg:** Installation mit Docker, das erste Konto und die Grundeinstellungen, die Android-App.
- **Bereiche:** ein Kapitel je Bereich, so wie er in der Navigation steht.
- **Betrieb:** Benutzer, Datensicherung, Updates und das Protokoll, KI-Clients über MCP.

Begriffe in **Fettschrift** mit Pfeilen, etwa **Profil → Sicherheit**, sind Wege durch die
Oberfläche. Das Profilmenü öffnest du über dein Bild oder deine Initialen oben rechts.
