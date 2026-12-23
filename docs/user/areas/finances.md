---
description: "Haushaltsbuch mit Konten aus dem Bank-CSV, Kategorien und Regeln, Monatsbudgets und Vermögen: der Bereich Finanzen."
---

# Finanzen

Unter **Finanzen** führst du dein Haushaltsbuch: Konten mit den Buchungen aus dem CSV-Export deiner
Bank, Kategorien und Regeln, die die Buchungen automatisch zuordnen, Monatsbudgets und dein
Vermögen. Die Reiter heißen **Übersicht · Buchungen · Budgets · Konten · Vermögen · Verträge ·
Renten · Depots · Kategorien · Regeln**. Die Depots haben ein [eigenes Kapitel](./depots).

Deine Konten und Buchungen sieht nur du. Die Kategorien teilt der ganze Haushalt, damit es auch
gemeinsame Budgets geben kann.

## Konten

**Konto anlegen** mit Name, Art (Girokonto, Tagesgeld, Sparkonto, Kreditkarte, PayPal, Bargeld,
Verrechnungskonto für ein Depot, Sonstiges), IBAN und Anfangssaldo.

- Mit der **IBAN** erkennt Trackalizer Umbuchungen zwischen deinen eigenen Konten. Sie zählen
  weder als Einnahme noch als Ausgabe.
- Der **Anfangssaldo** ist der Kontostand vor der ersten Buchung. Der Saldo ist Anfangssaldo plus
  alle Buchungen. Bei Volksbank, ING und DKB liest Trackalizer ihn beim ersten Import aus der
  Datei.
- Bargeld buchst du von Hand. Ein **Bargeldkonto** lohnt sich, damit Abhebungen am Geldautomaten
  Umbuchungen sind und keine Ausgaben.

## CSV importieren

Bankdaten kommen aus dem **CSV-Export** deiner Bank, etwa einmal im Monat. Eine eigene
Bankverbindung hat Trackalizer bewusst nicht. Wer selbst einen Dienst betreibt, der Buchungen
abruft, kann ihn als [Buchungsquelle](#buchungsquelle) anbinden.

1. Am Konto **CSV importieren** und die Datei wählen.
2. Trackalizer erkennt das Format: Sparkasse (CSV-CAMT), Volksbank/Raiffeisenbank, DKB, ING,
   comdirect und PayPal. Die **Vorschau** zeigt Zeitraum, neue Buchungen, schon vorhandene,
   übersprungene (etwa vorgemerkte) und die Kategorie, die eine Regel vergeben würde.
3. Importieren. **Ohne Kategorie ansehen** führt zu dem, was noch zuzuordnen ist.

Überlappende Exporte sind kein Problem: Nur neue Buchungen kommen dazu. Ein Import lässt sich unter
**Importe** samt seinen Buchungen wieder entfernen.

**Unbekanntes Format**, etwa die Kreditkarte einer anderen Bank: Trackalizer zeigt die ersten Zeilen,
und du ordnest die Spalten einmal zu (Datum und Format, ein Betrag oder Ausgang und Eingang
getrennt, Dezimaltrennzeichen, Gegenpartei, Verwendungszweck, optional Saldo, Vorzeichen umkehren).
**Prüfen** zeigt das Ergebnis. Die Zuordnung wird für das Konto gespeichert.

Importierte Buchungen behalten Datum, Betrag und Texte der Bank. Du änderst nur Kategorie,
Aufteilung und Notiz.

### Buchungsquelle

Für Fortgeschrittene: Unter **Profil → Anbindungen → Buchungsquelle** trägst du Adresse und Token
eines eigenen Dienstes ein, der Buchungen bei deiner Bank abruft. Trackalizer liefert keinen solchen
Dienst mit; die Schnittstelle steht in der
[Entwicklerdoku](https://github.com/trackalizer/trackalizer/blob/main/docs/design/finances.md).
Adressen im lokalen Netz darf nur ein Admin eintragen.

Konten mit derselben IBAN bekommen dann den Knopf **Buchungen abrufen**. Du gibst jedes Mal die PIN
ein; Trackalizer reicht sie nur weiter und speichert sie nicht. Verlangt die Bank eine Freigabe,
bestätigst du sie in deiner Banking-App. Danach kommen nur neue Buchungen dazu, auch wenn du
zwischendurch eine CSV-Datei importierst. Trackalizer vergleicht den Kontostand mit dem der Bank und
zeigt einen Unterschied an. Rückgängig machst du einen Abruf unter **Importe**.

### Ältere Auszüge aus Paperless

Fehlen Monate vor dem ältesten Export und liegen die Kontoauszüge als PDF in
[Paperless-ngx](https://docs.paperless-ngx.com/), holt **Ältere Auszüge** am Konto sie nach. Das
braucht Paperless (unter **Profil → Anbindungen → Paperless**), eine deutsche IBAN am Konto und
[eingerichtete KI](../start/first-steps#ki-einrichten-optional).

Trackalizer findet die Auszüge über die Kontonummer. **Lesen** lässt die KI einen Auszug auslesen
und zeigt die Prüfung „alter Stand + Buchungen = neuer Stand“ mit den neuen Buchungen. Übernommen
wird nur, was aufgeht, und nur, was vor der ersten importierten Buchung liegt. Der Anfangssaldo
wandert entsprechend zurück. **Alle lesen und übernehmen** geht die Auszüge der Reihe nach durch.
Doppelt abgelegte oder überlappende Auszüge bringen nichts doppelt.

## Buchungen

Der Reiter **Buchungen** zeigt einen Monat (oder **Alle Monate**), nach Tagen. Du filterst nach Konto
und Kategorie, die Suche geht über alle Monate. Kleine Zeichen zeigen, woher eine Kategorie kommt:
von einer Regel, von einem Kassenbon, von einem Tankvorgang. „Ohne Kategorie“ ist gelb markiert.

Ein Klick öffnet die Buchung:

- **Kategorie** wählen oder **Umbuchung zwischen eigenen Konten** ankreuzen.
- **Aufteilen**: Eine Buchung in Teile mit eigener Kategorie (oder als Umbuchung), Betrag und
  Notiz zerlegen, etwa eine Sammelabbuchung der Versicherung. Trackalizer zeigt, was noch zu
  verteilen ist.
- **Als Regel merken**: Aus deiner Wahl wird eine Regel für künftige Buchungen, mit einem
  vorgeschlagenen Text aus der Gegenpartei.
- **Notiz**.

**Buchung hinzufügen** erfasst Bargeld und anderes ohne Import. Ausgaben mit Minus, etwa `-12,50`.

<Shot name="finance-bookings" alt="Buchungen nach Tagen mit Kategorie und Konto" />

## Kategorien

Kategorien haben zwei Ebenen, etwa **Mobilität › Tanken & Laden**. Eine Auswahl ist vorgegeben
(Wohnen, Essen, Mobilität, Gesundheit, Einkäufe, Freizeit, Versicherungen, Finanzen, Einnahmen,
Sonstiges mit Unterkategorien). Neue legt jeder an. Umbenennen (eine vorgegebene kann zu ihrem
ursprünglichen Namen zurück), verschieben, aus der Auswertung nehmen und löschen können nur Admins,
weil die Kategorien allen gehören. Beim Löschen verlieren die Buchungen aller diese Kategorie.

**Verschieben** hängt eine Unterkategorie unter einen anderen Bereich oder macht sie zu einem
eigenen Bereich, etwa „Server & Hosting“ von Wohnen nach „IT & Digitales“. Buchungen, Regeln,
Verträge und Budgets bleiben bei der Kategorie; nur ihre Summen zählen dann zum neuen Bereich. Ein
Bereich mit Unterkategorien bleibt, wo er ist.

**Aus der Auswertung nehmen** ist für Geld, das weder Einnahme noch Ausgabe ist, etwa ein Darlehen.
Solche Kategorien und ihre Unterkategorien zählen in keiner Summe.

## Regeln

Regeln ordnen importierte und neue Buchungen automatisch zu. Eine Regel hat Bedingungen, die alle
zutreffen müssen: **Gegenpartei enthält**, **Verwendungszweck enthält** oder **Gegenpartei oder
Zweck enthält**, einen Betrag von–bis, Ausgang oder Eingang und optional ein Konto. Ziel ist eine
Kategorie oder eine Umbuchung.

- Die **erste passende Regel** gilt. Mit den Pfeilen änderst du die Reihenfolge.
- Was du **von Hand** zugeordnet hast, ändert keine Regel.
- Regeln laufen beim Import, bei neuen Buchungen und nach jeder Änderung an den Regeln.
  **Regeln neu anwenden** stößt das von Hand an.

**Vorschläge** oben fassen häufige Buchungen ohne Kategorie zusammen, etwa alle von derselben
Gegenpartei, mit Anzahl und Summe. Du wählst die Kategorie, kürzt oder verlängerst bei Bedarf den
Text und legst die Regel an. Abhebungen am Geldautomaten werden als Umbuchung aufs Bargeldkonto
vorgeschlagen.

<Shot name="finance-rules" alt="Regeln: Suchtext und die Kategorie, die er setzt" />

## Übersicht

Die **Übersicht** zeigt einen Monat, ein Quartal oder ein Jahr (Umschalter, die Pfeile blättern;
ein Klick auf den Namen springt zu einem beliebigen Zeitraum):

- **Kacheln:** Einnahmen, Ausgaben, Saldo, **Angelegt** (Geld, das per Umbuchung ins Depot, aufs
  Tagesgeld oder aufs Sparkonto gegangen ist, abzüglich Entnahmen, mit Anlagequote) und die
  **Sparquote** (Saldo ÷ Einnahmen). Dazu, wie viele Buchungen noch ohne Kategorie sind.
- **Geldfluss:** ein Diagramm von den Einnahmen über das Budget zu den Ausgaben nach Kategorie und
  Unterkategorie, dazu, was angelegt wurde, und der Überschuss oder was aus Rücklagen kam. Zeigen hebt
  einen Weg hervor, ein Klick öffnet die Buchungen des Zeitraums, bei „Angelegt“ die Umbuchungen
  dahinter.
- **Kategorien:** Ausgaben oder Einnahmen, in € oder %, mit einem Ring.
- **Konten:** nach Art gruppiert mit Salden, Summe und, wenn vorhanden, Vermögen und Nettovermögen.
- **Endet demnächst:** Verträge, deren Vertragsende in den nächsten 60 Tagen liegt; ein Klick springt
  zum Vertrag. Ohne solche Verträge fehlt die Karte.
- **Monatsverlauf:** Einnahmen und Ausgaben der letzten 12 oder 24 Monate als Balken.

<Shot name="finance-flow" alt="Geldfluss eines Monats vom Einkommen über das Budget in die Kategorien" />

<Shot name="finance-categories" alt="Ausgaben eines Monats nach Kategorien mit Ring-Diagramm" />

## Budgets

Unter **Budgets** planst du einen Betrag pro Monat für eine Kategorie. Unterkategorien zählen mit.

- **Für mich** zählt deine Konten. **Haushalt** zählt die Konten aller. Alle sehen es, anlegen und
  ändern können es nur Admins.
  Bei einem Haushaltsbudget siehst du auch, wie viel davon auf deine Konten geht.
- Ein Betrag gilt ab dem gezeigten Monat. Frühere Monate behalten ihren. **Ab diesem Monat
  beenden** oder **Ganz löschen** beendet ein Budget.
- Jedes Budget zeigt „… von …“, „noch …“ oder „… drüber“ (gelb ab 80 %, rot darüber), einen
  Balken mit einem Strich dafür, wie viel des Monats vorbei ist, und kleine Balken der Vormonate.

Überschrittene oder fast aufgebrauchte Budgets erscheinen als Hinweis in der Übersicht und auf
der Startseite.

<Shot name="finance-budgets" alt="Budgets eines Monats: eines überschritten, eines fast ausgeschöpft" />

## Kassenbons, Tanken und Inventar

Die Finanzen verbinden sich mit anderen Bereichen:

- **Kassenbons:** Ein erledigter [Kassenbon](./shopping#kassenbons) wird nach dem Import
  automatisch seiner Kartenzahlung zugeordnet, wenn das eindeutig ist (Betrag, Tag, bei
  Kartenzahlungen auch die Uhrzeit, der Laden im Text). Die Buchung wird dann nach den Positionen
  aufgeteilt: Lebensmittel, Artikel nach ihrer Budget-Kategorie, Einkäufe für eine Person in deren
  Kategorie. Eine Kategorie von Hand hat Vorrang; **Nach Bon aufteilen** teilt trotzdem auf.
- **Tanken:** Kartenzahlungen an der Tankstelle werden dem [Tankvorgang](./vehicles#tanken-und-kosten)
  zugeordnet und bekommen „Tanken & Laden“. Fehlt der Tankvorgang, legst du ihn mit
  **Tankvorgang anlegen** direkt aus der Buchung an (Fahrzeug, km-Stand, Liter). Buchungen mit dem
  Kennzeichen im Verwendungszweck, etwa die Kfz-Steuer, zählen als Kosten des Fahrzeugs.
- **Inventar:** Ein [Gegenstand](./inventory#kaufbeleg) mit Budget-Kategorie gibt sie an seine
  verknüpfte Buchung weiter.

In der Buchung stehen dann **Bezahlte Bons**, **Bezahlter Tankvorgang** oder **Bezahlter
Gegenstand (Inventar)**, sonst passende Kandidaten zum **Zuordnen**.

## Vermögen

Der Reiter **Vermögen** zeigt Konten, Depots, Vermögenswerte, Verbindlichkeiten und das
**Nettovermögen**, dazu den Verlauf am Monatsende über 12 oder 24 Monate.

- **Vermögenswert oder Kredit** anlegen: Fahrzeug, Immobilie, Sonstiges oder Kredit / Darlehen.
  Ein Fahrzeug kannst du mit einem Fahrzeug aus [Fahrzeuge](./vehicles) verknüpfen, das dann seinen
  Wert zeigt.
- Werte trägst du von Hand ein, mit **Wert eintragen** (beim Kredit **Restschuld eintragen**), ab
  einem Tag. Verkauft oder abbezahlt: ab dem Tag 0 eintragen. Bis dahin zählt der alte Wert im
  Verlauf mit.
- Gegenstände aus dem [Inventar](./inventory#vermogen) mit **Im Vermögen zählen** stehen hier als Vermögenswert.

## Verträge

Der Reiter **Verträge** sammelt laufende Verträge mit Ausgaben: Wohnen (Miete), Versicherungen,
Telefon und Internet, Energie, Abos, Hosting und Domains, Mitgliedschaften, Spenden, Kredite, Steuern und Abgaben
(Kfz-Steuer, Hundesteuer, Rundfunkbeitrag). Oben stehen die Fixkosten pro Monat
und Jahr, die Zahl der laufenden Verträge und die nächste Kündigungsfrist. Ein Klick auf die
Fixkosten öffnet die **Aufschlüsselung**: ein Ring und eine Liste nach Art oder nach Kategorie, darunter die
Verträge (ein Klick springt zur Karte), umschaltbar zwischen Monat und Jahr (die nächsten 12 Monate,
geplante Preise eingerechnet), dazu die **Fixkostenquote**: welcher Anteil deines Einkommens der
letzten 12 Monate in Fixkosten geht. Die Verträge selbst stehen gruppiert **nach Art** oder
**nach Kategorie** (oberste Kategorie, z. B. alles unter „Wohnen“); der Schalter über der Liste
merkt sich deine Wahl.

- **Vorschläge aus den Buchungen:** Trackalizer sucht wiederkehrende Abbuchungen, die etwa gleich
  hoch sind und monatlich, vierteljährlich, halbjährlich oder jährlich kommen. Lastschriften
  erkennt es an Mandatsreferenz und Gläubiger-ID, PayPal-Zahlungen am Händler, sonst am Empfänger,
  und Gebühren der Bank ohne Empfänger am Anfang des Verwendungszwecks. Eine Jahresgebühr, die
  zwischen vielen anderen Zahlungen an denselben Empfänger auf den Cent gleich wiederkommt (etwa
  ein Abo beim Versandhändler), schlägt es als eigenen Vertrag mit genau diesem Betrag vor.
  **Buchungen anzeigen** zeigt in einem Fenster, aus welchen Buchungen ein Vorschlag stammt.
  **Übernehmen** öffnet den Vertrag schon ausgefüllt, **Ausblenden** blendet den Vorschlag aus;
  unter **Ausgeblendet** holst du ihn mit **Einblenden** zurück. Beim Übernehmen liest Trackalizer den Preisverlauf aus den Buchungen, frühere Erhöhungen
  eingeschlossen.
- **Vertrag anlegen** geht auch von Hand, etwa für einen Vertrag ohne Abbuchung. Ohne Bedingungen
  unter „Zuordnung der Buchungen“ bekommt er keine Buchungen.
- **Vertrag aus einer Buchung:** Findet die Erkennung einen Vertrag nicht (etwa weil die erste
  Abbuchung wegen einer Gutschrift niedriger war), öffne eine seiner Buchungen und wähle **Vertrag
  aus dieser Buchung anlegen**. Das Formular kommt mit Anbieter, Betrag, Kategorie, Konto und den
  Bedingungen der Buchung (Mandat, sonst Gegenpartei und Betragsspanne). Beim Speichern holt der
  Vertrag alle passenden Buchungen.
- **Zuordnung:** Neue Buchungen, die zu den Bedingungen eines Vertrags passen, ordnet Trackalizer
  ihm zu; in der Buchungsliste trägt die Buchung dann seinen Namen. Im Buchungsdialog wählst du
  unter **Vertrag** einen anderen oder „Kein Vertrag“; das bleibt dann so.
- **Sammelabbuchungen:** Bucht ein Anbieter mehrere Verträge in einer Lastschrift ab und hast du
  die Buchung aufgeteilt, mit der Vertragsnummer in der Notiz jedes Teils (etwa „12-345 Hausrat“),
  schlägt Trackalizer jeden Teil als eigenen Vertrag vor. Einzelne Abbuchungen mit dieser Nummer im
  Verwendungszweck zählen mit. Ein Vertrag braucht dafür unter „Zuordnung der Buchungen“ einen Text
  im Verwendungszweck, der in der Notiz des Teils steht; gezählt wird der Betrag des Teils.
- **Hinweise:** **Abbuchung fehlt**, wenn eine Zahlung deutlich überfällig ist. **Preis geändert**,
  wenn die letzten Buchungen einen anderen Betrag haben; erst mit **Übernehmen** gilt der neue
  Preis, der alte bleibt im Verlauf. **Preisverlauf aus den Buchungen lesen** (im Fenster
  „… Preise“) baut den Verlauf neu aus den Buchungen auf; ein geplanter Preis bleibt stehen.
  Darunter steht, was dabei herauskam, etwa „Keine Preisänderung gefunden“.
- **Gekündigt:** Trage bei **Vertragsende (gekündigt zum)** den letzten Tag ein. Bis dahin zeigt die
  Kachel „endet am …, verlängert sich nicht“ statt der Kündigungsfrist, und die Jahreskosten
  rechnen ihn nur noch bis dahin. Danach zählt der Vertrag als beendet.
- **Geplanter Preis:** Kostet ein Vertrag im ersten Jahr weniger oder ist eine Erhöhung
  angekündigt, trägst du beim Anlegen **Neuer Preis** und **gilt ab** ein, bei einem bestehenden
  Vertrag im Fenster „… Preise“ (aus dem Bearbeiten-Dialog über **Preise und geplante Preise
  bearbeiten**). Die Karte zeigt ihn an,
  ab 60 Tage vorher hervorgehoben; die Jahreskosten rechnen ihn ab seinem Tag schon ein, und an dem
  Tag wird er zum Preis des Vertrags. Dort unter **Preis eintragen** gehen auch mehrere angekündigte
  Erhöhungen und ältere Preise. Kommt die Abbuchung zum geplanten Betrag ein paar Tage später,
  gilt der Preis ab dieser Abbuchung; kommt sie mit einem anderen Betrag, ersetzt **Übernehmen**
  den geplanten Preis. Im Preisverlauf steht an jedem Preis, woher er kommt: **geplant**, **aus
  Buchung** oder **von Hand**.
- **Buchungen und Preise:** „… Buchungen“ und „… Preise“ in der Karte öffnen je ein Fenster: die
  Buchungen wie auf der Buchungsseite (ein Klick öffnet eine Buchung), den Preisverlauf mit Löschen
  und **Preisverlauf aus den Buchungen lesen**.
- **Kündigung:** Mit Mindestlaufzeit, Verlängerung und Kündigungsfrist (in Monaten, zum
  Laufzeitende, Monatsende oder beliebigen Tag) zeigt die Karte, bis wann du kündigen musst. Ab
  60 Tagen vorher ist der Hinweis hervorgehoben.

## Renten

Der Reiter **Renten** zeigt, was gesetzliche, betriebliche und private Vorsorge später zahlen
sollen. Das sind Prognosen der Anbieter; sie zählen nicht zum Vermögen.

- **Einlesen:** Auf [rentenuebersicht.de](https://www.rentenuebersicht.de) die Übersicht als
  **CSV-Datei** herunterladen und unter **CSV einlesen** auswählen. Erst zeigt Trackalizer, was
  übernommen würde: **neu** (ein Anspruch, den es noch nicht gibt), **neuer Stand** (ein neuer
  Stichtag eines bekannten Anspruchs) oder **schon da**. **… übernehmen** trägt das Neue ein. Lädst
  du die Übersicht jedes Jahr wieder herunter, wächst so der Verlauf – das Portal selbst merkt sich
  keine alten Stände.
- **Die Werte:** Je Anspruch die Monatsrente in vier Stufen: **garantiert** oder **prognostiziert**,
  jeweils **erreicht** (Stand heute) oder **erreichbar** (bei Rentenbeginn, wenn weiter eingezahlt
  wird). Darunter, wenn der Anbieter sie nennt, Einmalzahlung, Kapitalwert und das aktuelle
  Kapital, dazu der Stichtag – älter als 15 Monate ist er gelb markiert.
- **Summen:** Oben stehen die Monatsrenten aller Ansprüche zusammen, je Stufe. Weil Beginn, Dauer
  und Häufigkeit der Zahlungen verschieden sind, ist das nur ein grober Anhalt.
- **Vertrag:** Trägt ein Vertrag dieselbe Vertragsnummer wie das Aktenzeichen des Anspruchs, bietet
  die Karte **Mit Vertrag „…“ verknüpfen** an. Danach steht der Beitrag im Monat neben der
  erwarteten Rente. Im Bearbeiten-Dialog lässt sich jeder Vertrag wählen.
- **Rente und Kosten:** Die Karte unter den Summen stellt die erwartete Rente neben das,
  was du ausgibst: die **Fixkosten** deiner laufenden Verträge (ohne die Beiträge der
  Verträge, die mit einer Rente verknüpft sind – sie fallen im Ruhestand weg) und deine
  **Ø Ausgaben** der letzten 12 Monate mit Buchungen. Je Wert ein Balken, die beiden Maßstäbe als
  Striche, dazu der Anteil in Prozent. Die Prognose gilt für das Jahr des Rentenbeginns; die Zeile
  **Prognose in heutiger Kaufkraft** rechnet sie mit 2 % Inflation im Jahr auf heute zurück. Das
  **?** neben der Überschrift erklärt mit deinen eigenen Zahlen, was verglichen wird, wie Balken
  und Prozente zu lesen sind und was die Karte nicht wissen kann.
- **Kosten im Ruhestand:** Verträge mit einem Enddatum vor dem ersten Rentenbeginn – etwa ein
  Kredit – fallen von selbst weg. Was sich sonst ändert, trägst du am Vertrag unter **Im Ruhestand
  pro Monat** ein, in heutigem Geld: leer heißt wie heute, **0** heißt fällt weg (etwa eine
  Berufsunfähigkeitsversicherung), ein Betrag ersetzt den heutigen (etwa die Krankenversicherung).
  Dann misst die Karte an den **Fixkosten im Ruhestand** und den geschätzten **Ø Ausgaben im
  Ruhestand** (die Ausgaben ohne die Rentenbeiträge und mit denselben Änderungen); die heutigen
  Werte stehen klein daneben, und das **?** listet die Verträge, die sich ändern.
- **Abzüge im Ruhestand:** Die Renten sind brutto, im Ruhestand gehen noch Einkommensteuer und –
  bei gesetzlich Versicherten – Kranken- und Pflegeversicherung ab. Wie viel das ist, hängt von
  der Art der Rente und deinen übrigen Einkünften ab; Trackalizer rechnet das nicht selbst aus.
  Über **Abzüge festlegen** auf der Karte trägst du deine Schätzung in Prozent ein. Mit **Je Säule
  einen eigenen Satz** bekommt jede Säule einen eigenen Satz, denn gesetzliche, betriebliche und
  private Renten werden sehr verschieden belastet; eine Säule ohne eigenen Satz nimmt den
  allgemeinen. Gibst du an, ob du im Ruhestand gesetzlich oder privat krankenversichert bist,
  erklärt der Dialog, was bei dir von welcher Säule abgeht; die Sätze trägst du trotzdem selbst
  ein. Danach vergleicht die Karte netto, die Bruttowerte stehen klein daneben. Leer
  gelassen bleibt es beim Bruttovergleich.
- **Stände:** Unten auf jeder Karte öffnet **… Stände** ein Fenster mit allen gespeicherten
  Ständen: oben die erreichbare Rente als Balken über die Jahre, darunter die Liste.
- **Dokumente:** Ist Paperless verbunden, öffnet **Dokumente** auf jeder Karte ein Fenster mit den
  passenden Schreiben, nach Datum; ein Klick öffnet sie in Paperless. Gesucht wird nach
  dem Aktenzeichen, mit und ohne Leerzeichen. Findet das zu wenig oder zu viel, trag im
  Bearbeiten-Dialog unter **Paperless-Suche** einen eigenen Suchbegriff ein, etwa ein Tag.
- **Von Hand:** **Anspruch anlegen** für Vorsorge, die nicht im Portal steht, und **Stand
  eintragen** für einen Stichtag (etwa aus einem älteren Brief). Das Formular ist mit dem
  neuesten Stand vorbelegt, der Hinweis unter dem Stichtag nennt ihn. Wählst du einen Stichtag,
  der schon gespeichert ist, zeigt es dessen Werte, und Speichern ersetzt ihn. Im Fenster
  **… Stände** öffnet der Stift einen Stand direkt zum Bearbeiten.

## In der App

Der Reiter **Finanzen** der App hat oben einen Umschalter **Übersicht · Buchungen · Konten**. Er zeigt die Übersicht mit Zeitraum, Kacheln, Geldfluss (seitlich
scrollen, tippen statt zeigen), Kategorien und Konten, die Budgets des Monats (nur lesen), die
Buchungen (zuordnen, aufteilen, als Regel merken, von Hand hinzufügen), das Vermögen (Werte
eintragen, anlegen, bearbeiten), die Verträge (nur lesen): Fixkosten pro Monat und Jahr mit
der Aufschlüsselung nach Art oder Kategorie und dem Anteil am Einkommen, die Verträge mit ihren
Hinweisen und je Vertrag Laufzeit, Kündigungsfrist, Preisverlauf und Buchungen, und die Renten
(nur lesen): Monatsrenten zusammen, Rente und Kosten (im Ruhestand) und je Anspruch der neueste Stand,
Merkmale, Verlauf und die Dokumente in Paperless.
Konten, CSV-Import, Budgets, Kategorien, Regeln, Verträge und Vorschläge, Renten sowie die Depots
bearbeitest du im Browser.
