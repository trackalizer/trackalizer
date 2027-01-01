---
description: "Wertpapierdepots verfolgen: Bestände, Wertentwicklung, Rendite, Dividenden und Steuern aus den Exporten von Scalable Capital und DKB."
---

# Depots

Unter **Finanzen → Depots** verfolgst du deine Wertpapierdepots: Bestände, Wertentwicklung,
Rendite, Dividenden und Steuern. Grundlage sind die Exporte deines Brokers. Eingebaut sind
Scalable Capital und die DKB.

Oben wählst du die Ansicht (**Übersicht · Positionen · Analyse · Dividenden · Steuern ·
Transaktionen · Depots**) und alle Depots oder eins. Kennzahlen, Diagramme und Spalten mit einem
Fragezeichen erklären auf Zeigen oder Tippen, was sie bedeuten und wie sie berechnet werden.

## Depot anlegen

In der Ansicht **Depots** legst du mit **Depot anlegen** ein Depot an: Name, Broker (Scalable
Capital, DKB, Sonstiger Broker), Depotnummer und **Verrechnungskonto**.

- Das **Verrechnungskonto** ist ein Konto unter [Finanzen](./finances#konten), auf das der Import
  Einzahlungen, Käufe, Verkäufe, Ausschüttungen und Gebühren bucht. Laufen die Sparpläne direkt
  vom Girokonto, bleibt es leer.
- Mit der **Depotnummer** liest Trackalizer Sparpläne, Käufe und Erträge aus Girobuchungen, die das
  Depot nennen (bei der DKB „Depot 0506…“).

## Export importieren

**Export importieren** zeigt erst eine Vorschau (neue Transaktionen, schon importierte,
übersprungene Zeilen) und importiert dann. Ein Import lässt sich wieder entfernen. Kennt Trackalizer
eine Buchungsart von Scalable nicht, nennt es sie mit Anzahl und Summe; diese Zeilen fehlen dann im
Depot und auf dem Verrechnungskonto.

- **Scalable Capital:** im Broker die Transaktionen als CSV exportieren. Die Datei enthält die
  ganze Geschichte seit Eröffnung: Käufe und Sparpläne, Verkäufe, Ausschüttungen, Gebühren,
  Kapitalmaßnahmen wie Splits und Fusionen.
- **DKB:** Die DKB bietet nur einen Depotexport mit den Beständen. Er setzt den Bestand zu seinem
  Tag. Die Transaktionen davor und danach liest Trackalizer aus den Buchungen des Girokontos
  (Sparpläne, Käufe, Erträge, Fondsverschmelzungen), auch aus [älteren
  Auszügen](./finances#altere-auszuge-aus-paperless).

## Kurse

Für den Depotwert braucht es Kurse. Sie kommen aus mehreren Quellen. Pro Tag zählt die beste:
von Hand vor DKB-Export vor Scalable vor den Börsen.

- **Von Hand:** in der Ansicht **Depots** auf den Kurs einer Position klicken, **Kurs eintragen**.
  Kurse von Hand, aus dem DKB-Export und über Claude gelten nur für deine eigenen Depots; die
  automatisch geholten teilen sich alle Konten. Ist für ein Wertpapier schon ein Kurs da, kann das
  deshalb darauf hindeuten, dass ein anderes Konto es hat oder hatte; wer und wie viel, siehst du
  nicht.
- **Automatisch:** Wochentags nach 23:15 Uhr holt der Server die Tageskurse aller Wertpapiere, die
  ein Depot hält oder hielt, von Lang & Schwarz (sonst Tradegate). Die Börsen sehen dabei die
  ISINs. Ein Admin schaltet das unter **Systemeinstellungen → Anbindungen → Kurse & Dividenden**
  ab.
- **Scalable über Claude:** Hast du Scalable als Connector in Claude, kann Claude über die
  MCP-Schnittstelle von Trackalizer die Kurse samt Monatsverlauf eintragen.

Weicht ein abgerufener Kurs mehr als 1,5 % vom Kurs des Brokers am selben Tag ab, wird die Position
markiert. Dann lohnt ein Blick auf ISIN, Split oder Kurs.

## Übersicht

- **Kennzahlen:** Depotwert (plus Cash), Investiert (Einstand der gehaltenen Stücke), Kursgewinn,
  Realisiert, Dividenden, Gebühren & Steuern, Gesamtertrag, Rendite p. a. (IZF), zeitgewichtet
  gesamt und Volatilität p. a.
- **Wertentwicklung:** Depotwert als Linie über dem investierten Kapital, in € oder zeitgewichtet in
  %, für YTD, 1, 3, 5 Jahre oder alles.
- **Aufteilung** als Ring nach Position, Art (ETF & Fonds, Aktien, Cash) oder Depot.
- **Top & Flop** seit Kauf.

**Positionen** fasst die Bestände über die Depots zusammen: Stück, Kurs mit Datum, Wert, Einstand,
Gewinn/Verlust, Gewicht, Dividenden, mit Filter nach Art und Sortierung. **Transaktionen** listet alle
Käufe, Verkäufe, Ausschüttungen und Gebühren mit Filter und Suche.

<Shot name="depot-overview" alt="Kennzahlen des Depots: Wert, Investiert, Kursgewinn, Dividenden, Rendite" />

<Shot name="depot-chart" alt="Wertentwicklung des Depots gegen das eingezahlte Geld" />

## Analyse

- **Rendite** als Heatmap (Monate × Jahre) oder als Balken je Jahr.
- **Wertentwicklung je Jahr:** Anfang, Ende, Einzahlungen, Dividenden, Gewinn, TWR und IZF.
- **Depotvergleich:** zeitgewichtete Rendite der Depots ab einem gemeinsamen Start.
- **Anlageklassen** oder **eigene Kategorien** (etwa Welt, Schwellenländer, Einzelaktien), die du
  den Wertpapieren selbst zuordnest.
- **Risiko:** Volatilität je Position.

## Dividenden

Kacheln zeigen Dividenden im laufenden Jahr und in 12 Monaten, Ø pro Monat, Dividendenrendite,
Rendite auf Einstand, Wachstum über 5 Jahre und was im Jahr und in den nächsten 12 Monaten erwartet
wird. Darunter Balken je Jahr, die Monate eines Jahres gegen das Vorjahr und eine Liste je
Wertpapier.

Der **Dividendenkalender** zeigt die nächsten 12 Monate. Geschätzt wird aus deinen bisherigen
Zahlungen. Angekündigte Dividenden von DivvyDiary (Zahltag und Betrag, in Euro zum EZB-Kurs)
ersetzen die Schätzung. Auch das schaltet ein Admin unter **Kurse & Dividenden** ab.

<Shot name="depot-dividends" alt="Dividendenkalender der nächsten zwölf Monate" />

## Steuern

Je **Steuerjahr**:

- **Sparer-Pauschbetrag** (1.000 €, bei Zusammenveranlagung 2.000 €) und seine Verteilung auf die
  **Freistellungsaufträge** je Depot: verteilt, ausgeschöpft, noch frei, nicht verteilt.
  Ausgeschöpft wird aus Dividenden, realisierten Gewinnen, Zinsen der Konten bei derselben Bank und
  der Vorabpauschale geschätzt. Zeigt die Bank einen anderen Wert, trägst du ihn als **Laut Bank**
  ein.
- **Vorabpauschale** für thesaurierende Fonds, für das Vorjahr und geschätzt fürs laufende Jahr.
  Den Basiszins trägt Trackalizer ein, wo er veröffentlicht ist; sonst trägst du ihn ein.
- **Altersvorsorgedepot:** Wähle beim Depot diese **Depotart**. In der Ansparphase fällt keine
  Steuer an, deshalb zählt es hier nicht mit, und von erwarteten Dividenden geht keine deutsche
  Steuer ab. Die Karte des Depots zeigt die [Förderung](#forderung-beim-altersvorsorgedepot).
- **Vorgemerkte Orders:** Holst du die Buchungen über eine
  [Buchungsquelle](./finances#buchungsquelle), fehlen bei Wertpapierorders Kurs und Stückzahl. Sie stehen dann
  oben in der **Übersicht** und zählen nur im Vermögen mit. Liegt die Kaufabrechnung der DKB in Paperless,
  ergänzt Trackalizer sie nach dem Abruf, einmal am Tag oder mit **In Paperless suchen**. Auch ein CSV-Import
  des Girokontos ergänzt sie; Verkäufe nur dieser.
- **Ertragsabrechnungen der DKB aus Paperless:** **Aus Paperless holen** liest Ausschüttungen,
  Vorabpauschalen und Fondsverschmelzungen mit Steuern und genutztem Freibetrag. Die Gutschriften
  auf dem Girokonto bekommen so ihre Steuer.

::: warning Schätzung
Die Steuerzahlen sind aus deinen Transaktionen geschätzt. Maßgeblich sind die
Steuerbescheinigungen deiner Banken.
:::

<Shot name="depot-taxes" alt="Freistellungsaufträge je Depot mit genutztem Betrag" />

## Ansicht Depots

Je Depot eine Karte mit Wert, Einstand, Gewinn, Ausschüttungen, Realisiert, Gebühren und dem Saldo
des Verrechnungskontos, die Bestände mit Kurs und Datum, verkaufte Positionen und Importe
eingeklappt. Hier importierst du, bearbeitest das Depot oder löschst es.

### Förderung beim Altersvorsorgedepot

Ein Altersvorsorgedepot zeigt ab 2027 für das laufende Jahr:

- **Eigenbeitrag:** die Einzahlungen ins Depot, abzüglich Auszahlungen.
- **Erwartete Grundzulage:** 50 % auf die ersten 360 €, 25 % auf den Rest bis 1.800 €, höchstens also
  540 €. Unter 120 € im Jahr gibt es keine Zulage.
- **Noch offen bis 1.800 €** und die Zulage, die dieser Betrag noch bringen würde.
- **Vorschau:** Trägst du beim Depot die **Sparrate im Monat** ein, steht hier, ob du damit dieses Jahr
  die volle Zulage erreichst. Gerechnet wird mit dem bisher Eingezahlten und der Rate für jeden restlichen
  Monat. Reicht es nicht, siehst du, was fehlt und welche Rate ab jetzt nötig wäre. Im Balken ist die
  Vorschau heller.

Frühere Jahre stehen eingeklappt darunter. Kinderzulage, der Bonus für unter 25-Jährige und die Regeln
für Ehepartner sind nicht eingerechnet. Die erwartete Zulage ist eine Schätzung und zählt nicht zum
Vermögen. Eine ausgezahlte Zulage erkennt Trackalizer noch nicht: Bucht der Broker sie als Einzahlung,
zählt sie als Eigenbeitrag. Kennt das Depot Käufe, aber keine Einzahlungen, fehlt die Anzeige.

Der Wert der Depots zählt im [Vermögen](./finances#vermogen) mit. Die App zeigt die Depots nur dort,
als Teil des Nettovermögens.
