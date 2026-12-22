---
description: "Das erste Konto anlegen, Sprache und Bereiche wählen, Körperdaten und KI einrichten: so startest du mit Trackalizer."
---

# Erste Schritte

## Das erste Konto

Beim ersten Aufruf zeigt die Anmeldeseite **Noch kein Konto? Erstes Konto anlegen**. Gib Name,
den **Setup-Code**, E-Mail und ein Passwort mit mindestens 12 Zeichen ein. Den Setup-Code
schreibt der Server beim Start in sein Log, solange es kein Konto gibt (`docker compose logs
trackalizer`, Zeile „Setup code for the first account“); hast du `SETUP_TOKEN` gesetzt, ist das
der Code. So kann nur, wer das Log des Servers sieht, das erste Konto anlegen. Dieses erste Konto
wird Admin. Danach ist
die Registrierung geschlossen, weitere Konten legst du unter **Systemeinstellungen → Benutzer**
an (siehe [Weitere Personen](#weitere-personen)).

## Sprache und Farbschema

Trackalizer gibt es auf Deutsch und Englisch, mit hellem und dunklem Farbschema. Ohne Auswahl
folgt es der Sprache und dem Farbschema deines Browsers. Umstellen kannst du beides im
Profilmenü oben rechts und schon auf der Anmeldeseite. Die Einstellung gilt für diesen Browser.

## Bereiche auswählen

Unter **Profil → Bereiche** schaltest du Bereiche ein und aus, die du nicht brauchst. Bis zu drei
Bereiche heftest du an: Sie stehen im Web immer oben in der Leiste und in der App unten in der
Tab-Leiste. Die übrigen findest du unter **Mehr**. Die Reihenfolge stellst du mit den Pfeilen
ein. Das gilt für Web und App gemeinsam, in der App erreichst du dieselbe Einstellung über das
Zahnrad oben rechts.

Die **Übersicht** zeigt eine Kachel je eingeschaltetem Bereich, zum Beispiel die Kalorien von
heute, das letzte Gewicht, die nächsten Termine und deine Lieblingskontakte.

<Shot name="profile-areas" alt="Bereiche im Profil: ein- und ausschalten, anheften und sortieren" />

## Körperdaten

Für automatisch berechnete Ernährungsziele braucht Trackalizer Geschlecht, Geburtsdatum, Größe
und dein Aktivitätsniveau. Du trägst sie unter **Profil → Körperdaten** ein, dort wählst du auch
die Formel für den Grundumsatz. Mehr dazu unter [Ziele](../areas/nutrition#ziele).

## Sicherheit

Unter **Profil → Sicherheit**:

- **Kennwort ändern.** Andere angemeldete Geräte werden danach abgemeldet. API-Tokens, verbundene
  KI-Apps, Passkeys und die Kalender-Adresse bleiben gültig. Hatte jemand anderes Zugang, entferne
  sie auch: Tokens und KI-Apps unter **Profil → API-Tokens**, Passkeys hier, die Adresse unter
  **Kalender → Kalender verwalten**.
- **Zwei-Faktor-Anmeldung.** Nach dem Passwort fragt Trackalizer zusätzlich einen 6-stelligen Code
  aus einer Authenticator-App, etwa Aegis, 2FAS oder deinem Passwortmanager. Beim Einrichten
  scannst du einen QR-Code, gibst den ersten Code ein und bekommst Backup-Codes. Bewahre sie
  sicher auf, sie werden nur einmal angezeigt. Bei der Anmeldung kannst du einem Gerät 30 Tage
  lang vertrauen.
- **Passkeys.** Anmelden ohne Passwort, mit Fingerabdruck, Gesichtserkennung oder einem
  Sicherheitsschlüssel. Passkeys gehen nur über HTTPS und sind an die Domain gebunden. Lege für
  jedes Gerät einen an, du kannst sie umbenennen und entfernen.

Unter **Profil → Geräte & Anmeldungen** siehst du, welche Geräte angemeldet sind, und meldest
einzelne oder alle anderen ab. Darunter steht der Anmeldeverlauf der letzten 180 Tage, auch mit
fehlgeschlagenen Versuchen.

## KI einrichten (optional)

Einige Funktionen nutzen ein KI-Modell: Gerichte aus Foto oder Beschreibung schätzen,
Nährwert-Etiketten abschreiben, Werte vom Bild der Waagen-App, Kassenbons, Tachostände und
Zapfsäulen lesen. Dafür nutzt Trackalizer deinen eigenen API-Zugang, die Kosten rechnet der
Anbieter direkt mit dir ab. Im Moment wird Anthropic (Claude) unterstützt.

Unter **Profil → KI** setzt du den Haken bei **KI-Funktionen aktivieren**, trägst deinen
API-Schlüssel ein und wählst Modell und Gründlichkeit. Mit „Verbindung testen“ prüfst du den
Schlüssel. Je Funktion kannst du ein eigenes Modell wählen. Zum Abschreiben von Etiketten reicht
meist ein kleines, günstiges Modell. Ohne KI bleiben diese Knöpfe einfach ausgeblendet, alles
andere funktioniert wie gewohnt.

Die KI speichert nie selbst etwas: Du siehst das Ergebnis immer erst zur Prüfung.

## Weitere Personen

Als Admin legst du unter **Systemeinstellungen → Benutzer** weitere Konten an (Name, E-Mail,
Passwort) und gibst das Passwort weiter. Die Person kann es danach im Profil ändern. Jedes Konto
sieht nur seine eigenen Daten. Gemeinsam genutzt werden die Lebensmitteldaten von Open Food Facts,
und eigene Lebensmittel und Gerichte der anderen sind mit „von …“ sichtbar und nutzbar, aber nur
von ihrem Besitzer änderbar.

Hier kannst du auch ein neues Passwort setzen oder ein Konto sperren. Löschen lässt sich ein Konto
nicht; beim Sperren bleiben seine Daten erhalten. Ein neues Passwort meldet das Konto auf allen
Geräten ab. Mit dem Haken darunter (Standard) löschst du auch alle anderen Zugänge, etwa wenn
jemand anderes in das Konto gekommen ist: API-Tokens, verbundene KI-Apps, Passkeys und die
Kalender-Adresse. Die Person legt sie danach neu an, und Geräte, denen sie bei der
Zwei-Faktor-Anmeldung vertraut hat, fragen wieder nach dem Code. Die Systemeinstellungen
(Benutzer, Datensicherung, App, Anbindungen, Protokoll) sehen nur Admins.

## Als Nächstes

- [Android-App](./android-app) installieren, für Barcodes, Health Connect und Erinnerungen.
- Mit der [Ernährung](../areas/nutrition) anfangen.
