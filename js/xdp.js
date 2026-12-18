'use strict';
/*
 * Baut eine XDP-Datei (Adobe XFA 3.3, offen beschriebenes Format).
 * Formcycle kann XDP im Designer importieren: Designer öffnen -> Mehr -> Import.
 * Laut Formcycle-Doku müssen Datentypen und Pflichtfelder nach dem Import oft noch angepasst werden.
 *
 * Aufbau: ein Formular mit fließendem Layout (layout="tb"), Seite A4.
 * Formcycle verteilt die Elemente beim Import selbst; die Maße hier sind nur Startwerte.
 */
const Xdp = (() => {
  const BREITE = 180; // nutzbare Breite in mm (A4 minus Rand)

  const esc = t => String(t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  const SCHRIFT = '<font typeface="Arial" size="10pt"/>';
  const RAHMEN = '<border><edge stroke="lowered"/></border><margin/>';
  const ABSTAND = '<margin topInset="1mm" bottomInset="1mm" leftInset="0mm" rightInset="0mm"/>';

  function beschriftung(text, platz = 'top', reserve = '5mm') {
    return `<caption placement="${platz}" reserve="${reserve}"><para vAlign="middle"/>` +
      `<value><text>${esc(text)}</text></value></caption>`;
  }
  const pflicht = el => (el.pflicht ? '<validate nullTest="error"/>' : '');

  /*
   * Textfeld mit Datentyp. XFA hat eigene Typen für Zahl, Betrag und Uhrzeit.
   * Für E-Mail, Telefon und PLZ gibt es keinen XFA-Typ: dort steht der Datentyp als Beschreibung (desc)
   * im Feld, PLZ bekommt zusätzlich ein Prüfmuster (5 Ziffern).
   */
  function textfeld(el, n, t) {
    const dt = el.datentyp || '';
    const desc = dt ? `<desc><text name="datentyp">${esc(dt)}</text></desc>` : '';
    const kopf = (breite, ui) => `<field name="${n}" w="${breite}mm" h="13mm"><ui>${ui}</ui>${SCHRIFT}${ABSTAND}`;
    const ende = `${beschriftung(t)}${pflicht(el)}${desc}</field>`;
    switch (dt) {
      case 'zahl':
        return kopf(60, `<numericEdit>${RAHMEN}</numericEdit>`) + '<value><integer/></value>' + ende;
      case 'betrag':
        return kopf(60, `<numericEdit>${RAHMEN}</numericEdit>`) + '<value><decimal fracDigits="2" leadDigits="10"/></value>' +
          '<format><picture>num{zzz,zzz,zz9.99}</picture></format>' + ende;
      case 'uhrzeit':
        return kopf(40, `<dateTimeEdit>${RAHMEN}</dateTimeEdit>`) + '<value><time/></value>' +
          '<format><picture>time{HH:MM}</picture></format>' + ende;
      case 'plz':
        return kopf(40, `<textEdit>${RAHMEN}</textEdit>`) +
          `${beschriftung(t)}<validate formatTest="error"${el.pflicht ? ' nullTest="error"' : ''}><picture>text{99999}</picture></validate>${desc}</field>`;
      default: // Text, E-Mail, Telefon
        return kopf(BREITE, `<textEdit>${RAHMEN}</textEdit>`) + ende;
    }
  }

  function element(el) {
    const n = esc(el.name);
    const t = el.beschriftung;
    switch (el.typ) {
      case 'ueberschrift':
        return `<draw name="${n}" w="${BREITE}mm" minH="9mm"><ui><textEdit/></ui>` +
          `<value><text>${esc(t)}</text></value><font typeface="Arial" size="14pt" weight="bold"/>` +
          '<margin topInset="3mm" bottomInset="1mm" leftInset="0mm" rightInset="0mm"/></draw>';
      case 'text':
        return `<draw name="${n}" w="${BREITE}mm" minH="5mm"><ui><textEdit/></ui>` +
          `<value><text>${esc(t)}</text></value>${SCHRIFT}${ABSTAND}</draw>`;
      case 'textfeld':
        return textfeld(el, n, t);
      case 'textbereich':
        return `<field name="${n}" w="${BREITE}mm" h="30mm"><ui><textEdit multiLine="1">${RAHMEN}</textEdit></ui>` +
          `${SCHRIFT}${ABSTAND}${beschriftung(t)}${pflicht(el)}</field>`;
      case 'datum':
        return `<field name="${n}" w="80mm" h="13mm"><ui><dateTimeEdit>${RAHMEN}</dateTimeEdit></ui>` +
          `${SCHRIFT}${ABSTAND}<value><date/></value>` +
          '<format><picture>date{DD.MM.YYYY}</picture></format>' +
          `${beschriftung(t)}${pflicht(el)}</field>`;
      case 'checkbox':
        return `<field name="${n}" w="${BREITE}mm" h="7mm"><ui><checkButton size="4mm" shape="square">${RAHMEN}</checkButton></ui>` +
          `${SCHRIFT}${ABSTAND}${beschriftung(t, 'right', `${BREITE - 8}mm`)}` +
          `<items><integer>1</integer><integer>0</integer></items>${pflicht(el)}</field>`;
      case 'auswahl':
        return `<field name="${n}" w="${BREITE}mm" h="13mm"><ui><choiceList open="onEntry">${RAHMEN}</choiceList></ui>` +
          `${SCHRIFT}${ABSTAND}${beschriftung(t)}` +
          `<items>${el.optionen.map(o => `<text>${esc(o)}</text>`).join('')}</items>${pflicht(el)}</field>`;
      case 'radio':
        // Optionsfelder: eine Gruppe (exclGroup) mit je einem runden Knopf pro Option
        return `<exclGroup name="${n}" layout="tb" w="${BREITE}mm">${ABSTAND}${beschriftung(t)}${pflicht(el)}` +
          el.optionen.map((o, i) =>
            `<field name="${n}_${i + 1}" w="${BREITE}mm" h="7mm"><ui><checkButton size="4mm" shape="round">${RAHMEN}</checkButton></ui>` +
            `${SCHRIFT}${beschriftung(o, 'right', `${BREITE - 8}mm`)}<items><text>${esc(o)}</text></items></field>`).join('') +
          '</exclGroup>';
      default:
        return '';
    }
  }

  /** Gibt die XDP-Datei als Bytes (UTF-8) zurück. */
  function erzeugen(elemente, formularName) {
    const stempel = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<?xfa generator="Word-PDF-zu-Formcycle_1.0" APIVersion="3.3"?>',
      `<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/" timeStamp="${stempel}">`,
      '<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">',
      `<subform name="${esc(Namen.slug(formularName))}" layout="tb" locale="de_DE" restoreState="auto">`,
      '<pageSet>',
      '<pageArea name="Seite1" id="Seite1">',
      `<contentArea x="15mm" y="15mm" w="${BREITE}mm" h="267mm"/>`,
      '<medium stock="a4" short="210mm" long="297mm"/>',
      '</pageArea>',
      '</pageSet>',
      `<subform name="inhalt" layout="tb" w="${BREITE}mm">`,
      ...elemente.map(element).filter(Boolean),
      '</subform>',
      '</subform>',
      '</template>',
      '</xdp:xdp>',
      '',
    ].join('\n');
    return new TextEncoder().encode(xml);
  }

  return { erzeugen };
})();
