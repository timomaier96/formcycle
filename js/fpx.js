'use strict';
/*
 * Baut die FPX-Datei.
 *
 * WICHTIG – ANNAHME:
 * Das echte FPX-Format von Formcycle ist nicht öffentlich beschrieben, und es lag keine Beispieldatei vor.
 * Dieser Teil baut ein ZIP mit zwei JSON-Dateien nach bestem Wissen.
 * Sobald eine echte, aus Formcycle exportierte FPX-Datei vorliegt, muss nur DIESE Datei angepasst werden:
 *   - TYP_ZUORDNUNG (welcher App-Typ welcher Formcycle-Typ ist)
 *   - elementBauen() (welche Eigenschaften ein Element hat)
 *   - erzeugen() (welche Dateien im ZIP liegen)
 */
const Fpx = (() => {
  const TYP_ZUORDNUNG = {
    ueberschrift: 'text',
    text: 'text',
    textfeld: 'textfield',
    textbereich: 'textarea',
    checkbox: 'checkbox',
    datum: 'textfield',
    auswahl: 'select',
    radio: 'radio',
  };

  const html = t => String(t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function elementBauen(el, index) {
    const basis = { id: 'el_' + (index + 1), type: TYP_ZUORDNUNG[el.typ], name: el.name };
    switch (el.typ) {
      case 'ueberschrift':
        return { ...basis, text: el.beschriftung, html: `<h2>${html(el.beschriftung)}</h2>` };
      case 'text':
        return { ...basis, text: el.beschriftung, html: `<p>${html(el.beschriftung)}</p>` };
      case 'datum':
        return { ...basis, label: el.beschriftung, required: el.pflicht, dataType: 'date' };
      case 'auswahl':
      case 'radio':
        return {
          ...basis, label: el.beschriftung, required: el.pflicht,
          options: el.optionen.map(o => ({ value: o, label: o })),
        };
      default: {
        const DATENTYP = { email: 'email', telefon: 'phone', plz: 'zip', zahl: 'integer', betrag: 'currency', uhrzeit: 'time' };
        const feld = { ...basis, label: el.beschriftung, required: el.pflicht };
        if (el.typ === 'textfeld' && DATENTYP[el.datentyp]) feld.dataType = DATENTYP[el.datentyp];
        return feld;
      }
    }
  }

  /** Gibt die FPX-Datei als Bytes zurück. */
  function erzeugen(elemente, formularName) {
    const enc = new TextEncoder();
    const manifest = {
      format: 'fpx',
      formatVersion: 1,
      generator: 'Word/PDF zu FPX',
      generatorVersion: '1.0',
      created: new Date().toISOString(),
      formName: formularName,
    };
    const formular = {
      name: formularName,
      pages: [{
        name: 'seite_1',
        title: 'Seite 1',
        elements: elemente.map(elementBauen),
      }],
    };
    return Zip.schreiben([
      { name: 'manifest.json', daten: enc.encode(JSON.stringify(manifest, null, 2)) },
      { name: 'form.json', daten: enc.encode(JSON.stringify(formular, null, 2)) },
    ]);
  }

  return { erzeugen };
})();
