'use strict';
/*
 * Namensregeln für technische Feldnamen:
 * 1. Gemerkte Regeln: Korrekturen des Nutzers (im Browser gespeichert, als Datei sicherbar).
 * 2. Wörterbuch: feste Standardnamen für häufige Felder (z. B. "E-Mail-Adresse" -> email).
 * 3. Präfix je Feldtyp (z. B. tf_ für Textfeld), wenn eingeschaltet.
 *
 * Herkunft eines Namens (el.nameHerkunft): gelernt, standard, vorlage (aus der PDF/Word-Datei),
 * beschriftung (aus der Beschriftung gebildet), hand (in der Liste von Hand geändert).
 */
const Regeln = (() => {
  const SPEICHER = 'word-pdf-formcycle.regeln.v1';
  const DATEI_ART = 'word-pdf-formcycle-regeln';

  // Präfixe je Feldtyp
  const PRAEFIX = {
    textfeld: 'tf_', textbereich: 'ta_', checkbox: 'cb_', datum: 'dt_', auswahl: 'sel_', radio: 'rb_',
  };
  const ALLE_PRAEFIXE = Object.values(PRAEFIX);

  // Diese Typen darf eine Regel setzen (Auswahl/Optionsfelder brauchen Optionen, darum nicht).
  const LERN_TYPEN = new Set(['textfeld', 'textbereich', 'datum']);
  const DATENTYPEN = new Set(['', 'email', 'telefon', 'plz', 'zahl', 'betrag', 'uhrzeit']);

  // Wörterbuch: Muster für die ganze (bereinigte) Beschriftung -> Standardname.
  // Beispiele stehen dabei, damit man im Regel-Fenster sieht, was erkannt wird.
  const WOERTERBUCH = [
    ['anrede', /^anrede$/, 'Anrede'],
    ['titel', /^(akademischer )?titel$/, 'Titel'],
    ['vorname', /^vornamen?$/, 'Vorname'],
    ['nachname', /^(nach|familien|zu)name$/, 'Nachname, Familienname'],
    ['name', /^(name|vor und (zu|nach)name|vorname und (zu|nach)name|vorname (zu|nach)name|(zu|nach)name vorname|name vorname|vollständiger name)$/, 'Name, Vor- und Nachname'],
    ['geburtsname', /^geburtsname$/, 'Geburtsname'],
    ['geburtsdatum', /^(geburtsdatum|geboren am|geb am|geb datum)$/, 'Geburtsdatum, geboren am'],
    ['geburtsort', /^geburtsort$/, 'Geburtsort'],
    ['firma', /^(firma|firmenname|unternehmen|name der firma|name des unternehmens)$/, 'Firma, Unternehmen'],
    ['strasse_hausnummer', /^(straße|strasse|str) (und )?(hausnummer|hausnr|haus nr|nr)$/, 'Straße, Hausnummer'],
    ['strasse', /^(straße|strasse|str)$/, 'Straße'],
    ['hausnummer', /^(hausnummer|hausnr|haus nr)$/, 'Hausnummer'],
    ['plz_ort', /^(plz|postleitzahl) (und )?(ort|wohnort)$/, 'PLZ, Ort'],
    ['plz', /^(plz|postleitzahl)$/, 'PLZ, Postleitzahl'],
    ['ort', /^(ort|wohnort|stadt)$/, 'Ort, Wohnort'],
    ['land', /^(land|staat)$/, 'Land'],
    ['email', /^(e ?mail|e ?mail adresse|mailadresse|mail)$/, 'E-Mail, E-Mail-Adresse'],
    ['telefon', /^(telefon|tel|telefonnummer|tel nr|telefon nr|rufnummer)$/, 'Telefon, Tel.'],
    ['mobil', /^(mobil|mobiltelefon|mobilnummer|handy|handynummer|mobilfunknummer)$/, 'Mobil, Handy'],
    ['fax', /^(fax|telefax|faxnummer|fax nr)$/, 'Fax'],
    ['iban', /^iban$/, 'IBAN'],
    ['bic', /^(bic|swift|bic swift|swift bic)$/, 'BIC'],
    ['kontoinhaber', /^(kontoinhaber|kontoinhaberin|kontoinhaber in)$/, 'Kontoinhaber'],
    ['bank', /^(bank|kreditinstitut|name der bank|geldinstitut)$/, 'Bank, Kreditinstitut'],
    ['steuer_id', /^(steuer id|steuer identifikationsnummer|steuerliche identifikationsnummer|steuer idnr)$/, 'Steuer-ID'],
    ['steuernummer', /^(steuernummer|steuer nr|st nr)$/, 'Steuernummer'],
    ['kundennummer', /^(kundennummer|kunden nr|kundennr)$/, 'Kundennummer'],
    ['aktenzeichen', /^(aktenzeichen|az|ihr zeichen|geschäftszeichen)$/, 'Aktenzeichen'],
    ['ort_datum', /^(ort (und )?datum|datum (und )?ort)$/, 'Ort, Datum'],
    ['datum', /^datum$/, 'Datum'],
    ['unterschrift', /^unterschrift$/, 'Unterschrift'],
    ['bemerkung', /^(bemerkung|bemerkungen|anmerkung|anmerkungen|sonstiges|hinweise)$/, 'Bemerkung, Anmerkungen'],
  ];

  /** Beschriftung für das Wörterbuch: klein, ohne Klammern, Satzzeichen zu Leerzeichen. "E-Mail-Adresse:" -> "e mail adresse" */
  const bereinigt = t => String(t || '').toLowerCase().replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  /** Schlüssel für gemerkte Regeln: nur Buchstaben und Ziffern. */
  const schluessel = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  // ---------- Speicher ----------
  let daten = { praefix: false, regeln: {} };
  try {
    const roh = JSON.parse(localStorage.getItem(SPEICHER) || 'null');
    if (roh && typeof roh === 'object') daten = pruefen(roh);
  } catch { /* kein Speicher verfügbar oder kaputt: mit leeren Regeln starten */ }

  let speicherOk = true;
  function sichern() {
    try { localStorage.setItem(SPEICHER, JSON.stringify(daten)); speicherOk = true; } catch { speicherOk = false; }
    return speicherOk;
  }

  /** Prüft fremde Daten (aus Speicher oder Datei) und übernimmt nur gültige Einträge. */
  function pruefen(roh) {
    const neu = { praefix: roh.praefix === true, regeln: {} };
    const quelle = roh.regeln && typeof roh.regeln === 'object' ? roh.regeln : {};
    for (const [k, r] of Object.entries(quelle)) {
      if (!r || typeof r !== 'object') continue;
      const key = schluessel(k);
      if (!key || key.length > 120) continue;
      const regel = { beschriftung: String(r.beschriftung || k).slice(0, 120) };
      if (typeof r.name === 'string' && r.name.trim()) regel.name = ohnePraefix(Namen.slug(r.name));
      if (typeof r.typ === 'string' && LERN_TYPEN.has(r.typ)) regel.typ = r.typ;
      if (typeof r.datentyp === 'string' && DATENTYPEN.has(r.datentyp)) regel.datentyp = r.datentyp;
      if (regel.name || regel.typ || 'datentyp' in regel) neu.regeln[key] = regel;
    }
    return neu;
  }

  // ---------- Namen ----------
  function ohnePraefix(name) {
    const p = ALLE_PRAEFIXE.find(x => name.startsWith(x) && name.length > x.length);
    return p ? name.slice(p.length) : name;
  }
  function mitPraefix(basis, typ) {
    const ohne = ohnePraefix(basis);
    return daten.praefix && PRAEFIX[typ] ? PRAEFIX[typ] + ohne : ohne;
  }
  function standardName(beschriftung) {
    const b = bereinigt(beschriftung);
    const treffer = WOERTERBUCH.find(([, muster]) => muster.test(b));
    return treffer ? treffer[0] : null;
  }

  // Automatische Feldnamen aus PDF/Word ("Text12", "Kontrollkästchen3", "Check Box 2") sagen nichts aus
  const NICHTSSAGEND = /^(text|textfeld|feld|field|fill|kontrollk\w*|check\s*box|checkbox|optionsfeld\w*|radio\s*button|gruppe|gruppieren|group|dropdown|drop\s*down|combo\s*box|list\s*box|untitled|unbenannt)[\s_.\-]*\d*$/i;

  /** Namensvorschlag ohne Präfix und ohne Eindeutigkeit: { basis, herkunft } */
  function vorschlag(el, vorlageName) {
    const regel = daten.regeln[schluessel(el.beschriftung)];
    if (regel && regel.name) return { basis: regel.name, herkunft: 'gelernt' };
    const std = standardName(el.beschriftung);
    if (std) return { basis: std, herkunft: 'standard' };
    if (vorlageName && !NICHTSSAGEND.test(vorlageName)) return { basis: Namen.slug(vorlageName), herkunft: 'vorlage' };
    return { basis: Namen.slug(el.beschriftung), herkunft: 'beschriftung' };
  }

  /**
   * Nach der Erkennung: gemerkte Typen/Datentypen anwenden und alle Feldnamen neu vergeben.
   * Gibt zurück, wie viele Namen aus Regeln und Wörterbuch kamen.
   */
  function anwenden(els) {
    const zahl = { gelernt: 0, standard: 0 };
    for (const el of els) {
      if (!Erkennung.FELD_TYPEN.has(el.typ)) continue;
      const regel = daten.regeln[schluessel(el.beschriftung)];
      if (regel && LERN_TYPEN.has(el.typ)) {
        if (regel.typ && regel.typ !== el.typ) el.typ = regel.typ;
        if (el.typ === 'textfeld' && 'datentyp' in regel) { el.datentyp = regel.datentyp; el.datentypManuell = true; }
        if (el.typ !== 'textfeld') el.datentyp = '';
      }
    }
    namenNeu(els, zahl);
    return zahl;
  }

  /**
   * Vergibt Feldnamen neu (z. B. nach dem Ein-/Ausschalten des Präfixes).
   * Von Hand geänderte Namen bleiben, wie sie sind. Ein Feldname aus der Vorlage (el.nameVorlage) dient als Rückfall.
   */
  function namenNeu(els, zahl = {}) {
    const vergeben = new Set(els.filter(e => e.nameHerkunft === 'hand').map(e => e.name));
    for (const el of els) {
      if (el.nameHerkunft === 'hand') continue;
      if (!Erkennung.FELD_TYPEN.has(el.typ)) { el.name = Namen.eindeutig(el.name, vergeben); continue; }
      const v = vorschlag(el, el.nameVorlage || null);
      el.name = Namen.eindeutig(mitPraefix(v.basis, el.typ), vergeben);
      el.nameHerkunft = v.herkunft;
      if (v.herkunft in zahl) zahl[v.herkunft]++;
    }
  }

  // ---------- Lernen ----------
  /**
   * Merkt sich eine Korrektur für diese Beschriftung.
   * was: { name } oder { typ, datentyp }. Gibt eine kurze Beschreibung zurück oder null.
   */
  function merken(beschriftung, was) {
    const key = schluessel(beschriftung);
    if (!key || key.length > 120 || !/\p{L}/u.test(beschriftung)) return null;
    const regel = { ...(daten.regeln[key] || {}), beschriftung: String(beschriftung).trim().slice(0, 120) };
    if ('name' in was) {
      const name = ohnePraefix(Namen.slug(was.name));
      if (regel.name === name) return null;
      regel.name = name;
    }
    if ('typ' in was) {
      if (!LERN_TYPEN.has(was.typ)) return null;
      const dt = was.typ === 'textfeld' ? (was.datentyp || '') : '';
      if (regel.typ === was.typ && regel.datentyp === dt) return null;
      regel.typ = was.typ;
      regel.datentyp = dt;
    }
    daten.regeln[key] = regel;
    sichern();
    return regel;
  }

  function liste() {
    return Object.entries(daten.regeln)
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => a.beschriftung.localeCompare(b.beschriftung, 'de'));
  }
  function entfernen(key) { delete daten.regeln[key]; sichern(); }
  function alleLoeschen() { daten.regeln = {}; sichern(); }
  function praefixSetzen(an) { daten.praefix = !!an; sichern(); }

  function exportieren() {
    return JSON.stringify({ art: DATEI_ART, version: 1, praefix: daten.praefix, regeln: daten.regeln }, null, 2);
  }
  /** Liest eine Regel-Datei ein und ergänzt die vorhandenen Regeln. Gibt die Anzahl neuer/geänderter Regeln zurück. */
  function importieren(text) {
    let roh;
    try { roh = JSON.parse(text); } catch { throw new LeseFehler('Die Datei ist keine gültige Regel-Datei (kein JSON).'); }
    if (!roh || roh.art !== DATEI_ART) throw new LeseFehler('Die Datei ist keine Regel-Datei dieser App.');
    const neu = pruefen(roh);
    const anzahl = Object.keys(neu.regeln).length;
    Object.assign(daten.regeln, neu.regeln);
    daten.praefix = neu.praefix;
    sichern();
    return anzahl;
  }

  return {
    PRAEFIX, LERN_TYPEN, WOERTERBUCH,
    get praefix() { return daten.praefix; },
    praefixSetzen, vorschlag, mitPraefix, ohnePraefix, standardName, anwenden, namenNeu,
    merken, liste, entfernen, alleLoeschen, exportieren, importieren,
    get speicherOk() { return speicherOk; },
  };
})();
