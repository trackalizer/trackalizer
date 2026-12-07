---
description: "Trackalizer mit Docker installieren: ein Container, Daten in einer SQLite-Datei, Sicherungen, Reverse-Proxy und Updates."
---

# Installation

Trackalizer läuft als ein einziger Docker-Container. Die Daten liegen in einer SQLite-Datei im
Ordner `/data` des Containers, die Sicherungen in `/backups`.

## Voraussetzungen

- Ein Rechner oder Server mit Docker und Docker Compose, zum Beispiel ein Heimserver oder ein NAS.
- Eine Adresse mit HTTPS, unter der du Trackalizer öffnest, etwa `https://track.example.com`.
  Für die erste Anmeldung im Heimnetz reicht auch `http://<server>:3010`, Passkeys und die
  Android-App brauchen aber HTTPS. Dafür sorgt ein Reverse Proxy (siehe unten).
- Ein Klon des Repositorys. Das Image wird beim Start auf deinem Rechner gebaut, es gibt noch
  keines in einer Registry. Der erste Build dauert ein paar Minuten.

## Mit Docker Compose starten

```bash
git clone <repository-url> trackalizer
cd trackalizer/deploy
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d --build
```

Öffne danach die Adresse aus `PUBLIC_URL` und lege dein Konto an (siehe
[Erste Schritte](./first-steps)).

## Einstellungen

Alle Einstellungen sind Umgebungsvariablen, in der Datei `.env` neben `docker-compose.yml` oder in
den Variablen des Stacks, wenn du Portainer oder einen ähnlichen Manager nutzt.

| Variable | Beispiel | Bedeutung |
|---|---|---|
| `PUBLIC_URL` | `https://track.example.com` | Die Adresse, die du im Browser öffnest. **Pflicht**, sonst klappen Anmeldung und Passkeys nicht. |
| `TRACKALIZER_PORT` | `3010` | Port auf dem Host (Standard `3010`) |
| `TRACKALIZER_DATA_PATH` | `/opt/trackalizer` | Ordner auf dem Host für die Daten (Standard: ein Docker-Volume) |
| `TRACKALIZER_BACKUP_PATH` | `/mnt/backups/trackalizer` | Ordner oder Netzlaufwerk für die Sicherungen (Standard: ein Docker-Volume) |
| `USER_UID` / `USER_GID` | `1000` | Besitzer der Dateien auf dem Host (Standard `1000`) |
| `TRUSTED_ORIGINS` | `http://192.168.1.5:3010` | Weitere Adressen, unter denen du Trackalizer öffnest, durch Kommas getrennt |
| `AUTH_SECRET` | | Optional. Wird sonst beim ersten Start erzeugt und in der Datenbank gespeichert. |
| `TZ` | `Europe/Berlin` | Zeitzone, etwa für die Uhrzeit der Sicherung |

::: warning Nur unter PUBLIC_URL anmelden
Öffnest du Trackalizer unter einer anderen Adresse, verwirft der Browser die Anmeldung ohne
Fehlermeldung. Die Anmeldeseite warnt dann und verlinkt die richtige Adresse. Weitere Adressen
erlaubst du mit `TRUSTED_ORIGINS`.
:::

## Reverse Proxy und HTTPS

Für HTTPS stellst du einen Reverse Proxy vor Trackalizer, zum Beispiel Nginx Proxy Manager, Caddy
oder Traefik:

1. Einen Proxy-Host für deine Domain auf `http://<docker-host>:3010` anlegen, mit
   SSL-Zertifikat und erzwungenem HTTPS.
2. `PUBLIC_URL` auf genau diese Adresse setzen (`https://…`, ohne Schrägstrich am Ende) und den
   Container neu starten.
3. Nur den Proxy nach außen freigeben, nicht den Port des Containers.
4. Das Hochladen der Android-App schickt etwa 40 MB in einer Anfrage. Erlaube dem Proxy so große
   Anfragen (nginx: `client_max_body_size 200m;`).
5. Der Proxy soll die Adresse des Clients in `X-Forwarded-For` mitgeben, damit der Anmeldeverlauf
   die richtigen IP-Adressen zeigt.
6. Für Passkeys in der Android-App muss der Pfad `/.well-known/assetlinks.json` bis zu
   Trackalizer durchgereicht werden, und die Domain muss aus dem Internet erreichbar sein.

## Daten und Sicherung

Ohne weitere Einstellung legt Docker die Daten in einem benannten Volume ab. Mit
`TRACKALIZER_DATA_PATH` liegen sie in einem Ordner deiner Wahl. Der Container übergibt die Dateien
beim Start an `USER_UID`/`USER_GID` und läuft dann als dieser Benutzer.

Trackalizer sichert seine Datenbank selbst. Das richtest du in der Weboberfläche unter
**Systemeinstellungen → Datensicherung** ein: täglich zu einer Uhrzeit (Standard 02:30), wie viele
Sicherungen bleiben (Standard 14), dazu **Jetzt sichern** und ein Download je Sicherung. Die
Dateien heißen `trackalizer-<datum>-<uhrzeit>.db.gz` und landen in `/backups`, also im Volume
oder in `TRACKALIZER_BACKUP_PATH`.

::: danger Sicherungen sind vertraulich
Eine Sicherung enthält alles: deine Daten, die Passwort-Hashes und das Sitzungsgeheimnis. Gib den
Ordner nicht weiter. Hast du `AUTH_SECRET` selbst gesetzt, bewahre auch diesen Wert sicher auf.
:::

Auf einem Netzlaufwerk muss der Benutzer `USER_UID` (Standard 1000) schreiben dürfen. Schlägt
das fehl, zeigt die Seite „Sicherung fehlgeschlagen“ mit dem Grund.

### Wiederherstellen

1. Den Container stoppen.
2. Im Datenordner `trackalizer.db-wal` und `trackalizer.db-shm` beiseitelegen, sie gehören zur
   alten Datenbank.
3. Die Sicherung entpacken:

   ```bash
   gunzip -c trackalizer-20261107-023000.db.gz > /opt/trackalizer/trackalizer.db
   ```

4. Den Container wieder starten. Der Besitzer der Datei wird dabei gesetzt, und eine neuere
   Version bringt eine ältere Sicherung automatisch auf den aktuellen Stand.

## Aktualisieren

```bash
git pull
docker compose up -d --build
```

Änderungen an der Datenbank laufen beim Start automatisch. Auch die Android-App bekommt neuen Code
mit dem nächsten Build (siehe [Android-App](./android-app#updates)).

Mit Portainer legst du den Stack aus dem Git-Repository an (Compose-Pfad
`deploy/docker-compose.yml`) und aktualisierst ihn mit **Pull and redeploy** oder automatisch per
Webhook.
