---
description: "Deine Trackalizer-Daten per MCP mit einem KI-Client abfragen: Claude, ChatGPT oder eine lokale KI, mit API-Tokens und Rechten."
---

# KI-Clients (MCP)

Trackalizer hat keinen eigenen Chat. Stattdessen stellt er deine Daten über **MCP** (Model Context
Protocol) bereit, und du fragst sie mit einem KI-Client deiner Wahl ab: Claude Code, Claude Desktop,
claude.ai, ChatGPT oder eine lokale KI. Zum Beispiel:

- „Wie viel Eiweiß hatte ich im Schnitt letzte Woche, und an welchen Tagen zu wenig?“
- „Passt mein Kalorienziel noch zu meinem Gewichtsverlauf?“
- „Was habe ich dieses Jahr für Lebensmittel ausgegeben, und welche Läden waren am teuersten?“
- „Welche Buchungen der letzten drei Monate haben noch keine Kategorie? Schlag Regeln vor.“

Der Client sieht dieselben Daten wie du in der App, nur die deines Kontos.

## Zugang einschalten

Ein Admin legt unter **Systemeinstellungen → Anbindungen → MCP** fest, von wo der Zugang erreichbar
ist:

| Erreichbar | Bedeutung |
|---|---|
| **Aus** | Der MCP-Server antwortet niemandem. |
| **Nur im lokalen Netz** (Standard) | Nur Geräte mit privater Adresse: Heimnetz, VPN wie Tailscale, Docker-Netz. |
| **Auch von außen (Internet)** | Jeder mit gültigem Token, auch über das Internet, wenn die Instanz dort erreichbar ist. |

Die Seite zeigt die Adresse des MCP-Servers (`https://<deine-adresse>/api/mcp`), die Adresse, die
der Server für deinen Browser sieht, und ob sie als lokal gilt. Unter **Feste Adressen außerhalb des
Heimnetzes** trägst du IPs oder Netze ein (eine pro Zeile), die bei „Nur im lokalen Netz“ trotzdem
dürfen, etwa die feste IP deines Büros.

<Shot name="mcp-settings" alt="MCP-Einstellungen: Adresse, Erreichbarkeit und feste Adressen" />

::: tip Lokal reicht meistens
Claude Code, Claude Desktop und lokale KIs laufen auf deinem Rechner und kommen im Heimnetz oder
über VPN an Trackalizer. „Auch von außen“ brauchst du nur für claude.ai und ChatGPT, weil diese
Dienste aus dem Internet zugreifen.
:::

## Mit einem API-Token (Claude Code, Claude Desktop, lokale KI)

Unter **Profil → API-Tokens** legst du mit **Token erstellen** einen Token an: einen Namen (etwa
„Claude Code am Laptop“) und die **Rechte**:

- **Nur lesen:** alle Bereiche lesen. Für Fragen reicht das.
- **Lesen und Messwerte schreiben:** dazu Messwerte eintragen und löschen (etwa Gewichte aus einer
  Tabelle; gelöscht werden nur Werte, die dieser Token geschrieben hat) und unter Finanzen
  Kategorien, Regeln und die Zuordnung von Buchungen ändern und Verträge anlegen, etwa beim
  gemeinsamen Durchgehen der Buchungen ohne Kategorie.

Der Token wird **nur einmal** angezeigt, kopiere ihn gleich. Die Seite zeigt dazu einen fertigen
Befehl für Claude Code:

```bash
claude mcp add --transport http trackalizer https://track.example.com/api/mcp --header "Authorization: Bearer trk_…"
```

Andere Clients brauchen dieselben zwei Angaben: die Adresse und den Token als Header
`Authorization: Bearer …`.

Die Liste zeigt je Token, wann er erstellt und zuletzt benutzt wurde und von welcher IP. Die Rechte
änderst du jederzeit. Das gilt ab der nächsten Anfrage. Neue Werkzeuge sieht ein Client nach dem
erneuten Verbinden (Claude Code: `/mcp` → Reconnect). Löschst du einen Token, hat er keinen Zugriff
mehr. Geschriebene Werte bleiben und sind mit dem Namen des Tokens gekennzeichnet.

<Shot name="mcp-tokens" alt="API-Tokens: Name und Rechte, darunter die Adresse für claude.ai und ChatGPT" />

## claude.ai und ChatGPT

Diese Apps brauchen keinen Token, sie melden sich selbst an:

1. Ein Admin stellt MCP auf **Auch von außen (Internet)**, und Trackalizer muss aus dem Internet
   erreichbar sein. Vorher nimmt Trackalizer keine neuen Apps an.
2. In claude.ai oder ChatGPT einen Connector mit der Adresse aus **Profil → API-Tokens** anlegen
   (Kasten „claude.ai, ChatGPT & Co.“).
3. Die App schickt dich zu Trackalizer. Nach der Anmeldung zeigt **Zugriff freigeben**, welche App
   fragt, und die Rechte (**Nur lesen** oder **Lesen und schreiben**). **Zulassen** führt zurück
   zur App.

Die Freigabe steht danach als **App-Anmeldung** in der Liste der API-Tokens. Dort änderst du die
Rechte oder beendest den Zugriff.

## Sicherheit

- Jede Anfrage wird protokolliert: Zeit, Token, IP, Client, Werkzeug mit Argumenten und Ergebnis,
  90 Tage lang. Deine eigenen siehst du unter **Profil → API-Tokens**, Admins alle (auch abgewiesene)
  unter **Systemeinstellungen → Anbindungen → MCP**.
- Eine Adresse außerhalb des Heimnetzes, die 10-mal in einer Stunde einen falschen Token schickt,
  wird für eine Stunde gesperrt. Gesperrte Adressen stehen oben im Protokoll.
- Tokens gesperrter Konten werden abgewiesen. Trackalizer speichert von einem Token nur einen
  Fingerabdruck, nicht den Token selbst.
- Dateien wie Tabellen oder Kontoauszüge schickt der Client nicht an Trackalizer. Die KI liest sie
  bei dir und schickt nur die Werte.

::: warning Was die KI sieht, sieht auch ihr Anbieter
Fragst du claude.ai, ChatGPT oder einen anderen Dienst, gehen die gelesenen Daten an diesen
Anbieter. Mit einer lokalen KI bleibt alles bei dir.
:::
