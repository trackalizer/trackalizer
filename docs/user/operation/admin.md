---
description: "Systemeinstellungen für Admins: Benutzer, Datensicherung, Upload der Android-App, Anbindungen, Protokoll und Updates."
---

# Verwaltung

Die **Systemeinstellungen** gelten für die ganze Instanz und sind nur für Admins. Du öffnest sie
über das Profilmenü oben rechts. Sie haben die Abschnitte **Benutzer · Datensicherung ·
Android-App · Anbindungen · Protokoll**.

## Benutzer

Hier legst du mit **Konto anlegen** weitere Personen an (Name, E-Mail, Passwort mit mindestens
12 Zeichen) und gibst ihnen das Passwort. Die Liste zeigt je Konto, ob es Admin oder gesperrt ist,
wann es angelegt wurde und die letzte Anmeldung. Bei anderen Konten setzt du ein neues Passwort oder
sperrst sie. Mehr dazu, was Konten teilen und was nicht, steht in den
[ersten Schritten](../start/first-steps#weitere-personen).

## Datensicherung

Trackalizer sichert seine Datenbank selbst, auch während er läuft:

- **Täglich sichern** zu einer **Uhrzeit** (in der Zeitzone des Servers) und **Aufbewahren
  (Anzahl)**. Ältere Sicherungen werden gelöscht.
- **Jetzt sichern** für zwischendurch, etwa vor einem Update.
- Die Liste der Sicherungen mit Download und Löschen, darüber das Ergebnis der letzten Sicherung.
  Schlägt sie fehl, steht dort „Sicherung fehlgeschlagen“ mit dem Grund.

<Shot name="admin-backup" alt="Datensicherung: täglich mit Uhrzeit und Anzahl, Jetzt sichern" />

Wohin die Dateien gehen, wie du auf ein Netzlaufwerk sicherst und wie du eine Sicherung
wiederherstellst, steht unter [Installation → Daten und Sicherung](../start/installation#daten-und-sicherung).

::: tip Eine Sicherung ist noch keine Datensicherung
Die Sicherungen liegen auf demselben Server wie Trackalizer. Kopiere den Ordner `/backups`
regelmäßig woandershin, etwa auf ein NAS oder verschlüsselt in die Cloud. Und probiere einmal aus,
ob sich eine Sicherung wiederherstellen lässt.
:::

## Android-App

Die App kommt von deinem eigenen Server. Hier lädst du eine neu gebaute APK hoch oder entfernst
sie. Angezeigt werden Version und Build (aus der APK gelesen), Größe, Datum und SHA-256, dazu das
Code-Update, das der Server an die Apps verteilt. Gehören APK und Code-Update zu verschiedenen
App-Versionen, warnt die Seite. Herunterladen kann jedes Konto unter **Profil → Android-App**. Mehr
unter [Android-App](../start/android-app).

Die APK liegt im Datenordner, ist aber nicht Teil der Sicherungen.

## Anbindungen

Anbindungen für die ganze Instanz:

- **Polar:** die Zugangsdaten deiner Polar-App (Client-ID und Client-Secret) und die
  Rückrufadresse, die du bei Polar einträgst. Danach verbindet jedes Konto sein Polar selbst (siehe
  [Polar](../areas/body-activity#polar)).
- **Kurse & Dividenden:** ob der Server wochentags abends Kurse für die [Depots](../areas/depots#kurse)
  abruft und angekündigte Dividenden von DivvyDiary. Beides ist an. Die Börsen und DivvyDiary
  sehen dabei die ISINs.
- **MCP:** ob und von wo KI-Clients auf die Daten zugreifen dürfen, siehe
  [KI-Clients (MCP)](./mcp).

Persönliche Anbindungen wie Paperless, Open Food Facts oder die Verbindung zu Polar richtet jedes
Konto unter **Profil → Anbindungen** ein. Adressen im lokalen Netz (ein Paperless- oder
Kalenderserver zu Hause) darf nur ein Admin verwenden; andere Konten erreichen nur öffentliche
Adressen.

## Protokoll

Das **Protokoll** zeigt die Läufe der automatischen Abläufe der letzten 90 Tage: Backup (täglich),
Polar (stündlich je verbundenem Konto), Kalender-Abos und Abfuhrtermine, Wertpapierkurse (werktags
abends) und die an Open Food Facts gemeldeten Produkte (monatlich). Je Lauf stehen Zeit, Ergebnis
(OK, Teilweise, Fehler), Dauer und eine Zusammenfassung oder was fehlgeschlagen ist, etwa welcher
Kalender mit welchem Fehler. Du filterst nach Ablauf und **Nur Fehler**. Läufe, die nichts zu tun
hatten, stehen nicht drin.

Ist etwas nicht angekommen, etwa neue Abfuhrtermine oder Polar-Trainings, schau hier zuerst.

## Updates

Ein Update ist ein neues Image und ein Neustart des Containers:

```bash
docker compose pull
docker compose up -d
```

Baust du das Image selbst aus dem Repository, nimm stattdessen `git pull` und
`docker compose up -d --build`.

Mit Portainer oder einem ähnlichen Manager ziehst du das Image neu und startest den Stack neu
(bei einem Stack aus dem Repository: **Pull and redeploy** oder automatisch per Webhook).
Änderungen an der Datenbank laufen beim Start von selbst. Vorher **Jetzt sichern** schadet nicht.

Die Android-App bekommt neuen Code nach dem Update von selbst. Nur wenn sich am nativen Teil der
App etwas ändert, braucht es eine neue APK (siehe [Android-App → Updates](../start/android-app#updates)).
