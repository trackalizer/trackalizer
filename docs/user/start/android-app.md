---
description: "Die Android-App für unterwegs: Barcodes scannen, Fotos an die KI geben, Schritte aus Health Connect und Erinnerungen an Termine."
---

# Android-App

Die App hat dieselben Bereiche wie die Weboberfläche und ist fürs Erfassen unterwegs gedacht:
Barcodes scannen, Fotos an die KI geben, Schritte und Aktivkalorien aus Health Connect,
Erinnerungen an Termine. Seltene Einstellungen wie KI-Modelle, Sicherungen, Passkeys oder
Rezepte bleiben im Browser. Die App öffnet sie über **Einstellungen im Browser**.

Die App gibt es nicht im Play Store. Dein Server bietet sie selbst zum Download an.

## Installieren

1. Öffne im Browser des Handys deine Trackalizer-Adresse und gehe zu **Profil → Android-App**.
2. Lade die APK herunter und installiere sie. Android fragt einmal, ob der Browser Apps
   installieren darf.
3. Starte die App und gib die **Server-Adresse** ein, etwa `track.example.com`. Die App braucht
   HTTPS.
4. Melde dich mit E-Mail und Passwort an (bei Zwei-Faktor-Anmeldung mit Code) oder mit einem
   Passkey, den du im Web unter **Profil → Sicherheit** für diese Domain angelegt hast.

Steht unter **Profil → Android-App** noch keine App, muss ein Admin sie zuerst bauen und unter
**Systemeinstellungen → Android-App** hochladen. Wie man die APK baut, steht im Repository in
`deploy/README.md`, Abschnitt „Android app“. Die APK muss mit einem eigenen Release-Schlüssel
signiert sein: Ohne ihn bricht der Build ab, und der Server nimmt keine APK an, die mit dem
öffentlichen Debug-Schlüssel signiert ist.

## Sperre

Die App sperrt sich beim Öffnen und nach zwei Minuten im Hintergrund. Du entsperrst sie mit
Fingerabdruck, Gesichtserkennung oder der Displaysperre des Handys. Solange die Sperre aktiv ist,
lassen sich keine Screenshots machen, und in der Übersicht der zuletzt genutzten Apps bleibt die
Vorschau leer.

**Abmelden** unter **Mehr** löscht auch die zwischengespeicherten Daten und die geplanten
Erinnerungen auf dem Handy. Meldest du dich an einem anderen Server an, verwirft die App die
gespeicherte Anmeldung des bisherigen zuerst.

## Navigation

Unten in der Tab-Leiste stehen die **Übersicht**, bis zu drei angeheftete Bereiche und **Mehr**.
Unter **Mehr** findest du die übrigen Bereiche, die Ziele, **Einstellungen im Browser** und
**Abmelden**. Welche Bereiche angeheftet sind, stellst du über das Zahnrad oben rechts ein, die
Einstellung gilt auch fürs Web.

## Bilder an Trackalizer teilen

Trackalizer erscheint im Teilen-Menü von Android. Teilst du ein Bild, fragt die App „Was zeigt
das Bild?“ und öffnet die passende Funktion:

- **Körperwerte (Waage)**: das Ergebnisbild deiner Waagen-App, die KI liest Datum und Werte.
- **Gericht schätzen**: ein Foto vom Essen, für die KI-Schätzung.
- **Nährwerttabelle**: legt ein eigenes Lebensmittel mit den Werten vom Etikett an.
- **Termine**: Termine von einem Bild, zum Beispiel die Abfuhrtermine aus einem Schreiben.
- **Kassenbon**: liest die Positionen, die du dann Lebensmitteln oder Produkten zuordnest.
- **km-Stand (Tacho)** und **Tanken (Zapfsäule)** für die Fahrzeuge.

Die Auswahl vom letzten Mal steht oben.

Angeboten werden nur Bereiche, die eingeschaltet sind. Für alles, was die KI liest, muss sie
[eingerichtet](./first-steps#ki-einrichten-optional) sein.

## Erinnerungen

Erinnerungen an Termine plant die App als Benachrichtigungen direkt auf dem Handy, ohne
Push-Dienst. Sie lädt dafür jeweils die nächsten 30 Tage. Öffne die App also mindestens einmal
im Monat. Die Erlaubnis für Benachrichtigungen fragt die App, sobald die erste Erinnerung
ansteht.

## Updates

- **Neuer Code** kommt von selbst: Nach einem Update des Servers lädt die App ihn beim nächsten
  Start. Steht oben „Eine neue Version ist geladen“, übernimmt **Neu starten** sie sofort.
- **Eine neue App-Version** (eine neue APK) meldet die App mit „App-Version … ist verfügbar“.
  Mit **Installieren** lädt sie die APK vom Server und Android installiert sie.

Welche App-Version und welches Code-Update laufen, steht unten unter **Mehr**. Das ist bei
Fehlermeldungen hilfreich.

Die App lädt neuen Code von dem Server, für den die APK gebaut wurde (`TRACKALIZER_URL` beim
Bauen). Wer diese Adresse, ihre HTTPS-Verbindung (etwa den Reverse Proxy) oder das Docker-Image
des Servers kontrolliert, kann damit Code in der App ausführen und deine Anmeldung lesen.
Installiere die App deshalb nur von deinem eigenen Server. Meldest du dich an einem anderen
Server an als dem, von dem die App ihre Updates lädt, warnt sie vorher; ebenso warnt
**Systemeinstellungen → Android-App** nach dem Hochladen einer APK, die für eine andere Adresse
gebaut wurde.
