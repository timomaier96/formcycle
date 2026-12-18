'use strict';
/*
 * Macht aus Zeilen (von Docx oder Pdf) eine Liste von Formular-Elementen.
 * Element: { id, typ, beschriftung, name, nameHerkunft, pflicht, optionen, datentyp, datentypManuell }
 * nameHerkunft: vorlage (Feldname aus der Datei), beschriftung, auto (Texte/Überschriften); später auch standard, gelernt, hand
 * Typen: ueberschrift, text, textfeld, textbereich, checkbox, datum, auswahl, radio (Optionsfelder)
 * Datentypen (nur bei Textfeld): '' (Text), email, telefon, plz, zahl, betrag, uhrzeit
 */
const Erkennung = (() => {
  // Datentyp an der Beschriftung erkennen. Reihenfolge zählt: das erste passende Muster gewinnt.
  // Bewusst vorsichtig: "Hausnummer" oder "Personalnummer" bleiben Text, weil sie Buchstaben enthalten können.
  const DATENTYP_MUSTER = [
    ['email', /e-?\s?mail|mail-?adresse/i],
    ['telefon', /telefon|\btel\b|\btel\.|handy|mobil(?:nummer|funk)?\b|\bfax\b|rufnummer|\bphone\b/i],
    ['plz', /\bplz\b|postleitzahl/i],
    ['betrag', /betrag|€|\beur\b|\beuro\b|kosten|preis|geb(?:ü|ue)hr|\bsumme\b|einkommen|gehalt|miete\b/i],
    ['uhrzeit', /uhrzeit|\buhr\b/i],
    ['zahl', /\banzahl\b|stückzahl|\bmenge\b|\balter\b|in jahren|\bpersonen\b/i],
  ];
  function datentypRaten(beschriftung, name = '') {
    const text = `${beschriftung} ${String(name).replace(/[_.]/g, ' ')}`;
    for (const [typ, muster] of DATENTYP_MUSTER) if (muster.test(text)) return typ;
    return '';
  }

  // Lücken (____ oder .....) und Kästchen (☐, [ ], Wingdings-Zeichen)
  const MARKER = /(_{3,}|\.{5,}|…{3,}|[☐☑☒□❑❒❏❐\uF06F\uF071\uF072\uF0A8\uF078\uF0FD\uF0FE]|\[\s?[xX]?\s?\])/g;
  const DATUM = /datum|geburtstag|\bgeb\.|\bdate\b/i;
  const HAT_INHALT = /[\p{L}\p{N}]/u;
  const FELD_TYPEN = new Set(['textfeld', 'textbereich', 'checkbox', 'datum', 'auswahl', 'radio']);

  function zerlegen(text, ziel) {
    let letzte = 0;
    for (const m of text.matchAll(MARKER)) {
      if (m.index > letzte) ziel.push({ t: 'text', v: text.slice(letzte, m.index) });
      ziel.push({ t: /^[_.…]/.test(m[0]) ? 'luecke' : 'box' });
      letzte = m.index + m[0].length;
    }
    if (letzte < text.length) ziel.push({ t: 'text', v: text.slice(letzte) });
  }

  function labelSaeubern(roh) {
    let t = String(roh || '').replace(/\s+/g, ' ').trim();
    const pflicht = /\*\s*:?\s*$/.test(t);
    t = t.replace(/[\s:*]+$/, '').replace(/^[\s:*,;\-–]+/, '').trim();
    return { text: t, pflicht };
  }

  /** Für Vergleiche: nur Buchstaben und Ziffern, klein. "Band-Nr.:" -> "bandnr" */
  const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const lesbar = name => String(name).replace(/[_.\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const istCheckbox = p => p.t === 'box' || (p.t === 'feld' && p.feld.typ === 'checkbox');

  function erkennen(zeilen) {
    const els = [];
    let id = 0;
    const neu = (typ, beschriftung, zeile, extra = {}) => ({
      id: ++id, typ, beschriftung, name: '', nameHerkunft: 'beschriftung', pflicht: false, optionen: [],
      datentyp: '', datentypManuell: false, _zeile: zeile, ...extra,
    });

    zeilen.forEach((z, zi) => {
      // 1. In Teile zerlegen: Text, Lücke, Kästchen, echtes Feld
      const roh = [];
      for (const s of z.segs) {
        if (s.kind === 'feld') roh.push({ t: 'feld', feld: s });
        else zerlegen(s.text, roh);
      }
      const teile = [];
      for (const t of roh) {
        const letzter = teile[teile.length - 1];
        if (t.t === 'text' && letzter && letzter.t === 'text') letzter.v += t.v;
        else teile.push({ ...t });
      }
      for (const t of teile) if (t.t === 'text') t.v = t.v.replace(/\s+/g, ' ').trim();
      const parts = teile.filter(t => t.t !== 'text' || t.v);
      if (!parts.length) return;

      // 2. Nur Text -> Überschrift oder Text
      if (parts.every(p => p.t === 'text')) {
        const text = parts.map(p => p.v).join(' ');
        if (HAT_INHALT.test(text)) els.push(neu(z.ueberschrift ? 'ueberschrift' : 'text', text, zi));
        return;
      }

      const labels = new Map();
      const benutzt = new Set();
      const letztes = els[els.length - 1];

      // 3. Zeile besteht nur aus einer Lücke oder einem Feld
      if (parts.length === 1 && !istCheckbox(parts[0])) {
        // Mehrere Lücken-Zeilen untereinander -> ein Textbereich
        if (parts[0].t === 'luecke' && letztes && letztes._luecke && letztes._amEnde) {
          if (letztes.typ === 'textfeld') letztes.typ = 'textbereich';
          return;
        }
        // Kurzer Text in der Zeile davor wird zur Beschriftung
        // (auch eine fette Zeile mit Doppelpunkt, z. B. "Antrag auf Erteilung einer:")
        // Bringt das Feld eine eigene Beschriftung mit, muss der Text dazu passen
        const eigene = parts[0].t === 'feld' ? norm(parts[0].feld.label) : '';
        const passt = letztes && eigene && norm(letztes.beschriftung).includes(eigene);
        const davor = letztes && letztes._zeile === zi - 1 && letztes.beschriftung.length <= 80 &&
          (letztes.typ === 'text' || (letztes.typ === 'ueberschrift' && (/:\s*$/.test(letztes.beschriftung) || passt)));
        if (davor && (!eigene || norm(letztes.beschriftung).includes(eigene) || /:\s*$/.test(letztes.beschriftung))) {
          labels.set(0, letztes.beschriftung);
          els.pop();
        }
      }

      // 3b. Texte, die nur aus Beschriftungen der Felder dieser Zeile bestehen (z. B. Tabellenköpfe), weglassen
      const feldLabels = parts.filter(p => p.t === 'feld').map(p => norm(p.feld.label)).filter(Boolean)
        .sort((a, b) => b.length - a.length);
      if (feldLabels.length) {
        parts.forEach((p, i) => {
          if (p.t !== 'text') return;
          let rest = norm(p.v);
          for (const l of feldLabels) rest = rest.split(l).join('');
          if (!rest) benutzt.add(i);
        });
      }

      // 4. Beschriftungen zuordnen (nur Texte mit Buchstaben oder Ziffern kommen in Frage)
      parts.forEach((p, i) => {
        if (p.t === 'text' || labels.has(i)) return;
        const vorOk = parts[i - 1] && parts[i - 1].t === 'text' && !benutzt.has(i - 1) && HAT_INHALT.test(parts[i - 1].v);
        const nachOk = parts[i + 1] && parts[i + 1].t === 'text' && !benutzt.has(i + 1) && HAT_INHALT.test(parts[i + 1].v);
        if (p.t === 'feld' && p.feld.label && !istCheckbox(p)) {
          // Feld mit eigener Beschriftung (PDF-Tooltip, Word-Titel): Text davor nur nehmen, wenn er dazu passt
          if (vorOk) {
            const v = norm(parts[i - 1].v), l = norm(p.feld.label);
            if (v === l || l.includes(v)) benutzt.add(i - 1);
            else if (v.includes(l)) { labels.set(i, parts[i - 1].v); benutzt.add(i - 1); }
          }
          return;
        }
        if (istCheckbox(p)) {
          // Bei Kästchen steht die Beschriftung meist dahinter: "☐ Ja"
          const nachGehoertZuFeld = nachOk && parts[i + 2] && !istCheckbox(parts[i + 2]) && parts[i + 2].t !== 'text';
          if (nachOk && !nachGehoertZuFeld) { labels.set(i, parts[i + 1].v); benutzt.add(i + 1); }
          else if (vorOk) { labels.set(i, parts[i - 1].v); benutzt.add(i - 1); }
          else if (nachOk) labels.set(i, parts[i + 1].v);
        } else if (vorOk) {
          // Bei Lücken und Feldern steht die Beschriftung davor: "Name: ____"
          labels.set(i, parts[i - 1].v);
          benutzt.add(i - 1);
        }
      });

      // 5. Elemente in der richtigen Reihenfolge anlegen
      let vorigerFeldTyp = null;
      parts.forEach((p, i) => {
        if (p.t === 'text') {
          if (!benutzt.has(i) && HAT_INHALT.test(p.v)) els.push(neu('text', p.v, zi));
          return;
        }
        const { text, pflicht } = labelSaeubern(labels.get(i));
        let typ, beschriftung = text, technisch = '', optionen = [];
        if (p.t === 'luecke') {
          // "vom ____ bis ____": kurzes Wort nach einem Datumsfeld -> auch Datum
          typ = DATUM.test(text) || (vorigerFeldTyp === 'datum' && /^(bis|und|-|–)$/i.test(text)) ? 'datum' : 'textfeld';
        }
        else if (p.t === 'box') typ = 'checkbox';
        else {
          typ = p.feld.typ;
          technisch = p.feld.name || '';
          optionen = [...(p.feld.optionen || [])];
          if (!beschriftung) beschriftung = labelSaeubern(p.feld.label).text;
          if (typ === 'textfeld' && DATUM.test(beschriftung + ' ' + technisch)) typ = 'datum';
        }
        if (!beschriftung) beschriftung = technisch ? lesbar(technisch) : 'Feld';
        vorigerFeldTyp = typ;
        els.push(neu(typ, beschriftung, zi, {
          pflicht, optionen, _technisch: technisch, _luecke: p.t === 'luecke', _amEnde: i === parts.length - 1,
        }));
      });
    });

    // 6. Technische Namen vergeben (eindeutig)
    const vergeben = new Set();
    const zaehler = { ueberschrift: 0, text: 0 };
    for (const e of els) {
      let basis;
      if (e._technisch) { basis = Namen.slug(e._technisch); e.nameHerkunft = 'vorlage'; e.nameVorlage = basis; }
      else if (FELD_TYPEN.has(e.typ)) basis = Namen.slug(e.beschriftung);
      else { basis = e.typ + '_' + ++zaehler[e.typ]; e.nameHerkunft = 'auto'; }
      e.name = Namen.eindeutig(basis, vergeben);
      // 7. Datentyp für Textfelder (nach der Beschriftung, sonst nach dem technischen Namen aus der Vorlage)
      if (e.typ === 'textfeld') e.datentyp = datentypRaten(e.beschriftung, e._technisch || '');
      for (const k of Object.keys(e)) if (k.startsWith('_')) delete e[k];
    }
    return els;
  }

  return { erkennen, datentypRaten, FELD_TYPEN };
})();
