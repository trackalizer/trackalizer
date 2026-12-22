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

## Mit Docker Compose starten

::: warning Alpha-Version
Trackalizer ist noch in der Alpha-Phase (Version 0.x). Er läuft beim Entwickler täglich, aber
eine neue Version kann Verhalten ändern oder einen Handgriff beim Update brauchen. Lies vor jedem
Update die [Änderungen](https://github.com/trackalizer/trackalizer/blob/main/CHANGELOG.md) und
richte die Datensicherung ein.
:::

Das fertige Image liegt in der GitHub Container Registry. Du brauchst nur die Compose-Datei und
eine `.env` daneben:

```bash
mkdir trackalizer && cd trackalizer
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/trackalizer/trackalizer/main/deploy/docker-compose.image.yml
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d
```

Öffne danach die Adresse aus `PUBLIC_URL` und lege dein Konto mit dem Setup-Code aus dem Log an
(`docker compose logs trackalizer`, siehe [Erste Schritte](./first-steps)).

Mit `TRACKALIZER_VERSION` in der `.env` wählst du die Version: Standard ist `0.3`, damit bekommst
du alle Updates der Reihe 0.3. Eine feste Version wie `0.3.0` bleibt stehen, bis du sie änderst.
Das empfehlen wir: Du aktualisierst dann bewusst und kannst vorher prüfen, dass das Image
wirklich aus diesem Repository gebaut wurde. Jedes Image trägt eine signierte Herkunftsangabe,
die die [GitHub CLI](https://cli.github.com/) prüft:

```bash
gh attestation verify oci://ghcr.io/trackalizer/trackalizer:0.3.0 -R trackalizer/trackalizer
```

::: details Image selbst bauen
Statt des fertigen Images kannst du es aus dem Repository bauen, etwa um eigene Änderungen
laufen zu lassen. Der erste Build dauert ein paar Minuten.

```bash
git clone https://github.com/trackalizer/trackalizer.git
cd trackalizer/deploy
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d --build
```

Aktualisieren mit `git pull` und `docker compose up -d --build`.
:::

## Einstellungen

Alle Einstellungen sind Umgebungsvariablen, in der Datei `.env` neben `docker-compose.yml` oder in
den Variablen des Stacks, wenn du Portainer oder einen ähnlichen Manager nutzt.

| Variable | Beispiel | Bedeutung |
|---|---|---|
| `PUBLIC_URL` | `https://track.example.com` | Die Adresse, die du im Browser öffnest. **Pflicht**, sonst klappen Anmeldung und Passkeys nicht. |
| `TRACKALIZER_PORT` | `3010` | Port auf dem Host (Standard `3010`) |
| `TRACKALIZER_BIND` | `127.0.0.1` | Adresse auf dem Host, unter der der Port erreichbar ist (Standard `0.0.0.0`, alle) |
| `TRACKALIZER_DATA_PATH` | `/opt/trackalizer` | Ordner auf dem Host für die Daten (Standard: ein Docker-Volume) |
| `TRACKALIZER_BACKUP_PATH` | `/mnt/backups/trackalizer` | Ordner oder Netzlaufwerk für die Sicherungen (Standard: ein Docker-Volume) |
| `USER_UID` / `USER_GID` | `1000` | Besitzer der Dateien auf dem Host (Standard `1000`, nicht `0`) |
| `TRUSTED_ORIGINS` | `http://192.168.1.5:3010` | Weitere Adressen, unter denen du Trackalizer öffnest, durch Kommas getrennt |
| `SETUP_TOKEN` | | Optional – eigener Setup-Code für das erste Konto (mindestens 12 Zeichen); sonst wird einer erzeugt und ins Log geschrieben |
| `TRUSTED_PROXIES` | `203.0.113.10` | Optional – die Reverse Proxys, deren `X-Forwarded-For` zählt (IPs oder CIDR-Netze, durch Kommas getrennt); ohne gilt jede lokale Adresse als Proxy |
| `AUTH_SECRET` | | Optional. Wird sonst beim ersten Start erzeugt und in der Datenbank gespeichert. |
| `TRACKALIZER_VERSION` | `0.3.0` | Version des Images (Standard `0.3`) |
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
3. Nur den Proxy nach außen freigeben, nicht den Port des Containers. Läuft der Proxy auf
   demselben Rechner, setze `TRACKALIZER_BIND=127.0.0.1`: Dann ist der Port von anderen Rechnern
   aus gar nicht erreichbar (Docker umgeht Firewalls wie ufw).
4. Das Hochladen der Android-App schickt etwa 40 MB in einer Anfrage. Erlaube dem Proxy so große
   Anfragen (nginx: `client_max_body_size 200m;`).
5. Der Proxy soll die Adresse des Clients in `X-Forwarded-For` mitgeben, damit der Anmeldeverlauf
   die richtigen IP-Adressen zeigt und der MCP-Zugriff „nur lokales Netz“ funktioniert. Hat der
   Proxy eine feste Adresse, trag sie in `TRUSTED_PROXIES` ein: Dann zählt nur sein Header, und
   eine Anfrage von ihm ohne Header gilt nicht als lokal.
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
Ordner nicht weiter und halte ihn privat: Trackalizer legt Datenbank und Sicherungen nur für
ihren Besitzer lesbar an, der Ordner selbst (oder die Freigabe auf dem NAS) sollte für andere
Benutzer ebenfalls nicht lesbar sein, etwa mit `chmod 700`. Hast du `AUTH_SECRET` selbst gesetzt,
bewahre auch diesen Wert sicher auf.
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
docker compose pull
docker compose up -d
```

Änderungen an der Datenbank laufen beim Start automatisch. Lies vorher die
[Änderungen](https://github.com/trackalizer/trackalizer/blob/main/CHANGELOG.md), solange die
Version mit `0.` beginnt. Auch die Android-App bekommt neuen Code vom aktualisierten Server (siehe
[Android-App](./android-app#updates)).

Mit Portainer oder einem ähnlichen Manager legst du einen Stack mit dem Inhalt der Compose-Datei an
und aktualisierst ihn, indem du das Image neu ziehst und den Stack neu startest.
