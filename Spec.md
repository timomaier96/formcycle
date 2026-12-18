# Spec: Word/PDF zu FPX

## 1. Zweck

Die App wandelt ein Formular aus einem Word-Dokument (.docx) oder einer PDF-Datei in eine FPX-Datei um.

Ablauf:

1. Der Nutzer lädt ein Word- oder PDF-Formular in die App.
2. Die App erkennt Texte und Felder und baut daraus eine FPX-Datei.
3. Der Nutzer lädt die FPX-Datei herunter und importiert sie selbst in Formcycle.
4. Die eigentliche Feinarbeit am Formular macht der Nutzer danach in Formcycle.

So muss man das Formular in Formcycle nicht von Grund auf nachbauen.

## 2. Nutzer

- Nur eine Person: der Entwickler selbst.
- Kennt Formcycle und weiß, was Felder und Feldtypen sind.
- Die Bedienung muss deshalb nicht für Laien erklärt werden. Sie soll aber schnell und übersichtlich sein.

## 3. Funktionen

### Muss

1. **Datei laden:** Eine .docx- oder .pdf-Datei auswählen.
2. **Word lesen:** Überschriften, Absätze und Tabellen aus .docx auslesen.
3. **PDF lesen:** Text aus einfachen PDF-Dateien auslesen (PDFs mit normalem Text, nicht gescannt).
4. **Elemente erkennen:**
   - Überschriften → Überschrift
   - normale Absätze → Textbaustein
   - Lücken wie `____` oder `.....` nach einem Text → Textfeld (der Text davor wird zur Beschriftung)
   - Kästchen wie `☐`, `□` oder `[ ]` → Checkbox
   - Zeilen wie `Datum: ____` → Datumsfeld
   - **Echte Formularfelder in Word** (Inhaltssteuerelemente und alte Formularfelder) → passendes Feld (Textfeld, Checkbox, Datum, Auswahlliste)
   - **Echte Formularfelder in PDF** (ausfüllbare PDF) → passendes Feld (Textfeld, Checkbox, Auswahlliste, Optionsfelder). Der Feldname aus der PDF wird übernommen.
   - **Datentyp bei Textfeldern** aus der Beschriftung: E-Mail („E-Mail“, „Mailadresse“), Telefon („Telefon“, „Tel.“, „Handy“, „Mobil“, „Fax“), PLZ („PLZ“, „Postleitzahl“), Betrag („Betrag“, „€“, „Euro“, „Kosten“, „Gebühr“, „Einkommen“ …), Uhrzeit („Uhrzeit“, „Uhr“), Zahl („Anzahl“, „Menge“, „Alter“ …). Die Regeln sind vorsichtig: z. B. „Hausnummer“ bleibt Text, weil dort auch „12a“ stehen kann.
5. **Felder nachbearbeiten (Highlight 1):** Die erkannten Elemente stehen in einer Liste. Jedes Element kann man:
   - umbenennen (Beschriftung und technischer Name)
   - den Typ ändern (Überschrift, Text, Textfeld, Textbereich, Checkbox, Datum, Auswahlliste, Optionsfelder) und beim Textfeld den Datentyp („Textfeld · E-Mail“ usw.). Ändert man die Beschriftung, passt sich der Datentyp an – außer er wurde von Hand gewählt.
   - löschen
   - nach oben oder unten verschieben
   - als Pflichtfeld markieren
6. **Export:** Aus der Liste eine Datei bauen und herunterladen, wählbar im Menü „Herunterladen“:
   - **XDP** (empfohlen): offenes Adobe-Format (XFA 3.3), Import im Formcycle-Designer über „Mehr → Import“.
   - **FPX** (Entwurf): Formcycle-Export-Format, Aufbau noch nicht mit einer echten Datei bestätigt.
   - **Nacharbeits-Liste** (.txt): Liste zum Abhaken nach dem Import. Sie zeigt pro Feld, was in Formcycle noch einzustellen ist (Datentyp, Pflichtfeld, Datum/Auswahl prüfen). Grund: Beim XDP-Import gehen Datentypen und Pflichtfelder laut Formcycle-Hilfe oft verloren.
7. **Namensregeln (einheitliche technische Namen):**
   - **Wörterbuch:** Häufige Felder bekommen feste Standardnamen, z. B. „E-Mail-Adresse“ → `email`, „Vor- und Nachname“ → `name`, „Straße, Hausnummer“ → `strasse_hausnummer` (32 Einträge, im Fenster „Namensregeln“ einsehbar). Es zählt die ganze Beschriftung: „Ortsteil“ wird nicht zu `ort`.
   - **Gemerkte Regeln:** Ändert der Nutzer in der Liste einen technischen Namen oder wechselt zwischen Textfeld, Textbereich, Datum und Datentyp, merkt sich die App das für diese Beschriftung (im Browser-Speicher). Ab der nächsten Datei wird es automatisch angewendet. Ein Hinweis zeigt das an.
   - **Präfix je Feldtyp** (schaltbar): `tf_` Textfeld, `ta_` Textbereich, `cb_` Checkbox, `dt_` Datum, `sel_` Auswahlliste, `rb_` Optionsfelder.
   - **Reihenfolge:** von Hand vergeben > gemerkte Regel > Wörterbuch > Feldname aus der Vorlage > aus der Beschriftung gebildet. Nichtssagende Feldnamen aus PDFs („Text12“, „Kontrollkästchen3“, „Gruppe1“) werden nicht übernommen.
   - In der Liste zeigt ein farbiger Strich am Namen die Herkunft (blau = Wörterbuch, grün = gemerkte Regel, lila = von Hand).
   - Regeln als Datei sichern und wieder einlesen; einzelne oder alle Regeln löschen.
8. **E-Mail versenden:** Eingabefeld für die Empfänger-Adresse (mehrere mit Komma), Auswahl der Anhänge (XDP, FPX, Nacharbeits-Liste) und Knopf „E-Mail versenden“.
   - Die App erstellt eine fertige E-Mail-Datei (`<name>-email.eml`) mit Empfänger, Betreff, kurzem Text und den Anhängen. Outlook (klassisch) öffnet sie per Doppelklick als Entwurf; der Nutzer klickt auf „Senden“.
   - Knopf „Anderes Mail-Programm“: öffnet das Standard-Mail-Programm mit Empfänger, Betreff und Text (mailto) und lädt die Dateien herunter; der Nutzer hängt sie selbst an.
   - Adressen werden streng geprüft (kein Leerzeichen, kein Zeilenumbruch). Die zuletzt benutzte Adresse merkt sich der Browser.
   - **Grenze:** Eine reine Browser-App ohne Server kann E-Mails nicht selbst abschicken. Dafür bräuchte sie einen Mail-Server mit Zugangsdaten – das ist nach den Projektregeln ausgeschlossen.
9. **Fehlermeldungen:** Klare Meldung, wenn eine Datei nicht gelesen werden kann (z. B. gescanntes PDF, falsches Format, beschädigte Datei).

### Soll

1. **Drag & Drop mit Fortschritt (Highlight 2):** Datei einfach ins Fenster ziehen. Eine animierte Anzeige zeigt die Schritte **Lesen → Erkennen → Fertig**. Bei einem Fehler wird der Schritt rot.
2. Neues Element von Hand in die Liste einfügen.
3. Zähler: wie viele Elemente von welchem Typ erkannt wurden.
4. **Vorschau:** Knopf „Vorschau“ zeigt das Formular so, wie es in der XDP-Datei steht: dieselben Elemente, Typen, Beschriftungen, Optionen und Pflichtfelder in derselben Reihenfolge. Farben und Schriften legt das Design in Formcycle fest.

### Bewusst nicht

- Altes Word-Format (.doc), nur .docx.
- Gescannte PDFs oder Bilder (keine Texterkennung / OCR).
- Layout genau übernehmen (Spalten, Abstände, Schriftarten, Farben, Bilder, Logos).
- Logik in Formularen (Bedingungen, Berechnungen, Prüfregeln außer Pflichtfeld).
- Mehrere Dateien auf einmal.
- Speichern des Bearbeitungsstands zwischen zwei Sitzungen.
- Direktes Hochladen nach Formcycle.
- E-Mails direkt aus der App abschicken (ohne Mail-Programm) – braucht einen Server mit Zugangsdaten.

## 4. Daten

- **Eingabe:** eine .docx- oder .pdf-Datei vom eigenen Rechner.
- **Zwischenstand:** eine Liste von Elementen. Jedes Element hat:
  - `typ` (Überschrift, Text, Textfeld, Textbereich, Checkbox, Datum, Auswahlliste, Optionsfelder)
  - `beschriftung` (sichtbarer Text)
  - `optionen` (nur bei Auswahlliste: die möglichen Werte)
  - `name` (technischer Name, automatisch aus der Beschriftung gebildet, z. B. `vorname`)
  - `pflicht` (ja/nein)
  - `datentyp` (nur bei Textfeld: leer = Text, E-Mail, Telefon, PLZ, Zahl, Betrag, Uhrzeit)
- **Ausgabe:** eine XDP- oder FPX-Datei und auf Wunsch die Nacharbeits-Liste. Dateiname = Name der Eingabedatei mit Endung `.xdp`, `.fpx` bzw. `-nacharbeit.txt`.
- **Datentyp in der XDP:** Zahl → `numericEdit` mit `integer`, Betrag → `numericEdit` mit `decimal` (2 Nachkommastellen), Uhrzeit → `dateTimeEdit` mit `time`, PLZ → Textfeld mit Prüfmuster 5 Ziffern. E-Mail und Telefon haben in XFA keinen eigenen Typ: Sie stehen als Beschreibung (`desc`) im Feld.
- Alle Daten bleiben im Browser. Nichts wird ins Internet gesendet. Dauerhaft gespeichert werden nur die Namensregeln und die Präfix-Einstellung (im Browser-Speicher `localStorage`), keine Formularinhalte.
- **Regel-Datei** (`formcycle-namensregeln.json`): `{ art, version, praefix, regeln: { schlüssel: { beschriftung, name?, typ?, datentyp? } } }`. Beim Einlesen werden nur gültige Werte übernommen.

## 5. Oberfläche

Eine einzige Seite mit drei Bereichen:

1. **Oben: Ablagefläche**
   - Große Fläche „Datei hierher ziehen oder klicken“.
   - Darunter die Fortschrittsanzeige mit drei Schritten.
2. **Mitte: Elementliste**
   - Jede Zeile: Typ-Auswahl, Beschriftung, technischer Name, Pflicht-Haken, Knöpfe ↑ ↓ ✕.
   - Jeder Typ hat eine eigene Farbe, damit man die Liste schnell überblickt.
   - Knopf „Element hinzufügen“.
3. **Unten: Export**
   - Zähler der Elemente.
   - Knopf „FPX herunterladen“.

Sprache der Oberfläche: Deutsch.

## 6. Technik und Grenzen

- **Technik:** nur HTML, CSS und JavaScript. Keine externen Bibliotheken.
- **Start:** `index.html` im Browser öffnen. Kein Server, keine Installation, läuft offline.
- **Browser:** aktuelle Versionen von Chrome, Edge und Firefox.
- **Word lesen:** Eine .docx ist eine ZIP-Datei mit XML darin. Die App entpackt sie selbst (mit der Browser-Funktion `DecompressionStream`) und liest `word/document.xml`.
- **PDF lesen:** Die App liest die PDF-Datei selbst, entpackt die Textbereiche und holt den Text heraus. Das klappt nur bei einfachen PDFs. **Grenzen:**
  - Gescannte PDFs gehen nicht.
  - Bei besonderen Schriften kann der Text falsch oder leer sein.
  - PDFs, die ein Passwort zum Öffnen brauchen, gehen nicht. PDFs mit reinem Rechte-Schutz (öffnen ohne Passwort, z. B. viele Behörden-Formulare) werden entschlüsselt und gelesen.
- **FPX schreiben:** Die App baut die ZIP-Datei selbst.
- **Großes Risiko FPX-Format:** Es gibt keine offizielle Beschreibung und keine Beispieldatei. Die App baut das Format nach bestem Wissen. Der erste Import in Formcycle muss getestet werden. Wahrscheinlich sind danach Anpassungen nötig. Der FPX-Teil wird deshalb im Code klar getrennt, damit er leicht zu ändern ist.
- **Erkennung:** Die Erkennung arbeitet mit festen Regeln (Muster wie `____` oder `☐`). Sie ist nicht perfekt. Darum gibt es die Nachbearbeitung.
- **Sicherheit:** Keine Passwörter oder Schlüssel in Dateien.

## 7. Abnahmekriterien

Die App ist fertig, wenn alle Punkte erfüllt sind:

1. `index.html` öffnet sich im Browser ohne Fehler, auch ohne Internet.
2. Eine .docx mit Überschrift, zwei Absätzen, drei Lücken (`Name: ____`, `Ort: ____`, `Datum: ____`) und zwei Kästchen (`☐`) wird geladen. In der Liste stehen danach: 1 Überschrift, 2 Texte, 2 Textfelder, 1 Datumsfeld, 2 Checkboxen.
3. Eine einfache Text-PDF mit demselben Inhalt liefert dieselbe Liste (kleine Abweichungen bei Leerzeichen sind erlaubt).
4. Ein ausfüllbares Word-Formular und eine ausfüllbare PDF mit je einem Textfeld, einer Checkbox und einer Auswahlliste werden geladen. Alle drei Felder stehen mit richtigem Typ in der Liste.
5. Ein gescanntes PDF oder eine falsche Datei (z. B. .jpg) führt zu einer verständlichen Fehlermeldung. Die App stürzt nicht ab.
6. In der Liste kann man ein Element umbenennen, den Typ ändern, löschen, verschieben und als Pflichtfeld markieren. Die Änderungen sind sofort sichtbar.
7. Datei per Drag & Drop ablegen funktioniert. Die Fortschrittsanzeige läuft sichtbar durch Lesen → Erkennen → Fertig.
8. Im Menü „Herunterladen“ speichert „XDP-Datei“ eine gültige `.xdp`-Datei (XML) und „FPX-Datei“ eine `.fpx`-Datei, beide mit dem Namen der Eingabedatei.
9. Die FPX-Datei ist eine gültige ZIP-Datei und enthält alle Elemente aus der Liste in der richtigen Reihenfolge.
10. Der Code nutzt keine externen Bibliotheken und lädt nichts aus dem Internet.
11. Eine .docx mit den Feldern „E-Mail“, „Telefon“, „PLZ“, „Anzahl Personen“, „Betrag in Euro“ und „Uhrzeit“ liefert diese Felder mit dem passenden Datentyp. Die Vorschau zeigt passende Eingaben (E-Mail, Telefon, Zahl, Uhrzeit). Die Nacharbeits-Liste nennt jedes dieser Felder.
12. Namen ändern und Typ wechseln wird gemerkt und nach dem Neuladen der Seite bei derselben Beschriftung angewendet. Präfix ein/aus ändert die Namen in der Liste sofort. Regeln sichern, alle löschen und wieder einlesen ergibt denselben Stand.
13. Bei „E-Mail versenden“ mit gültiger Adresse entsteht eine .eml-Datei, deren Anhänge genau den heruntergeladenen Export-Dateien entsprechen. Ungültige Adressen (leer, ohne @, mit Leerzeichen oder Zeilenumbruch) werden mit einer Meldung abgelehnt.
14. Offener Punkt: Der Import der FPX-Datei in Formcycle wird getestet. Wenn er fehlschlägt, ist das kein Fehler dieser Runde, sondern ein Auftrag für die nächste Runde (mit Beispiel-FPX).
