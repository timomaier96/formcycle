'use strict';
/*
 * Liest eine Word-Datei (.docx) und gibt Zeilen zurück.
 * Jede Zeile: { segs: [ {kind:'text', text} | {kind:'feld', typ, name, label, optionen} ], ueberschrift }
 */
const Docx = (() => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  const kinder = (el, name) => el
    ? Array.from(el.childNodes).filter(n => n.nodeType === 1 && (!name || n.localName === name))
    : [];
  const kind = (el, name) => kinder(el, name)[0] || null;
  function attr(el, name) {
    if (!el) return null;
    return el.getAttribute('w:' + name) ?? el.getAttributeNS(W, name) ?? el.getAttribute(name);
  }
  const istAn = el => !!el && !['0', 'false', 'off'].includes(String(attr(el, 'val')).toLowerCase());

  // Kästchen aus Symbolschriften (Wingdings) -> Unicode
  const SYMBOL_BOX = { 0x6f: '☐', 0x71: '☐', 0x72: '☐', 0xa8: '☐', 0x78: '☒', 0xfd: '☒', 0xfe: '☑' };

  function xmlLesen(bytes) {
    const text = new TextDecoder('utf-8').decode(bytes);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) {
      throw new LeseFehler('Die Word-Datei ist beschädigt (XML nicht lesbar).');
    }
    return doc;
  }

  function lesen(bytes) {
    const zip = Zip.lesen(bytes);
    const dok = zip.get('word/document.xml');
    if (!dok) throw new LeseFehler('Das ist keine gültige Word-Datei (word/document.xml fehlt).');

    const stile = new Map();
    const stilDatei = zip.get('word/styles.xml');
    if (stilDatei) {
      try {
        for (const s of xmlLesen(stilDatei()).getElementsByTagNameNS(W, 'style')) {
          stile.set(attr(s, 'styleId'), String(attr(kind(s, 'name'), 'val') || '').toLowerCase());
        }
      } catch { /* ohne Stile weitermachen */ }
    }

    const body = xmlLesen(dok()).getElementsByTagNameNS(W, 'body')[0];
    if (!body) throw new LeseFehler('Die Word-Datei enthält keinen Inhalt.');
    const zeilen = [];
    bloecke(body, zeilen, { stile, inTabelle: false });
    return zeilen;
  }

  function bloecke(el, zeilen, ctx) {
    for (const k of kinder(el)) {
      switch (k.localName) {
        case 'p': {
          const z = absatz(k, ctx);
          if (z) zeilen.push(z);
          break;
        }
        case 'tbl':
          tabelle(k, zeilen, ctx);
          break;
        case 'sdt': {
          const feld = sdtFeld(k);
          if (feld) zeilen.push({ segs: [feld], ueberschrift: false });
          else bloecke(kind(k, 'sdtContent'), zeilen, ctx);
          break;
        }
        case 'customXml': case 'ins': case 'moveTo': case 'sdtContent':
          bloecke(k, zeilen, ctx);
          break;
      }
    }
  }

  /** Jede Tabellenzeile wird zu einer Zeile. Zellen werden mit Leerzeichen verbunden. */
  function tabelle(tbl, zeilen, ctx) {
    for (const tr of kinder(tbl, 'tr')) {
      const segs = [];
      for (const tc of kinder(tr, 'tc')) {
        const unter = [];
        bloecke(tc, unter, { ...ctx, inTabelle: true });
        for (const z of unter) {
          if (segs.length) segs.push({ kind: 'text', text: ' ' });
          segs.push(...z.segs);
        }
      }
      if (segs.length) zeilen.push({ segs, ueberschrift: false });
    }
  }

  function istUeberschriftStil(id, stile) {
    if (!id) return false;
    const name = stile.get(id) || id.toLowerCase();
    return /^(heading|überschrift|berschrift|title|titel|subtitle|untertitel)\s*\d*$/.test(name);
  }

  function absatz(p, ctx) {
    const pPr = kind(p, 'pPr');
    let ueberschrift = istUeberschriftStil(attr(kind(pPr, 'pStyle'), 'val'), ctx.stile);
    const gliederung = kind(pPr, 'outlineLvl');
    if (gliederung && Number(attr(gliederung, 'val')) < 9) ueberschrift = true;

    const st = { segs: [], stapel: [], alleFett: true, textLaenge: 0 };
    inhalt(p, st);

    const hatFeld = st.segs.some(s => s.kind === 'feld');
    const text = st.segs.filter(s => s.kind === 'text').map(s => s.text).join('');
    if (!text.trim() && !hatFeld) return null;

    // Kurzer, ganz fetter Absatz ohne Doppelpunkt am Ende -> Überschrift
    const t = text.trim();
    if (!ueberschrift && !ctx.inTabelle && !hatFeld && st.alleFett && st.textLaenge >= 3 &&
        t.length <= 80 && !/[:.,;]$/.test(t) && !/_{3,}|[☐☑☒□]/.test(t)) {
      ueberschrift = true;
    }
    return { segs: st.segs, ueberschrift };
  }

  function textAnhaengen(st, text) {
    const letzter = st.segs[st.segs.length - 1];
    if (letzter && letzter.kind === 'text') letzter.text += text;
    else st.segs.push({ kind: 'text', text });
  }

  function inhalt(el, st) {
    for (const k of kinder(el)) {
      switch (k.localName) {
        case 'r':
          lauf(k, st);
          break;
        case 'sdt': {
          const feld = sdtFeld(k);
          if (feld) st.segs.push(feld);
          else inhalt(kind(k, 'sdtContent'), st);
          break;
        }
        case 'hyperlink': case 'smartTag': case 'ins': case 'fldSimple':
        case 'customXml': case 'moveTo': case 'dir': case 'bdo': case 'sdtContent':
          inhalt(k, st);
          break;
      }
    }
  }

  function lauf(r, st) {
    const rPr = kind(r, 'rPr');
    const fett = istAn(kind(rPr, 'b'));
    const u = kind(rPr, 'u');
    const unterstrichen = !!u && attr(u, 'val') !== 'none';

    for (const c of kinder(r)) {
      const ln = c.localName;
      if (ln === 'fldChar') {
        const typ = attr(c, 'fldCharType');
        if (typ === 'begin') {
          const feld = ffFeld(kind(c, 'ffData'));
          if (feld) st.segs.push(feld);
          st.stapel.push({ formular: !!feld });
        } else if (typ === 'end') {
          st.stapel.pop();
        }
        continue;
      }
      // Anzeige-Text alter Formularfelder überspringen (das Feld selbst ist schon eingetragen)
      if (st.stapel.some(e => e.formular)) continue;

      let t = '';
      if (ln === 't') t = c.textContent;
      else if (ln === 'tab') t = '\t';
      else if (ln === 'br' || ln === 'cr') t = ' ';
      else if (ln === 'noBreakHyphen') t = '-';
      else if (ln === 'sym') t = SYMBOL_BOX[parseInt(attr(c, 'char') || '0', 16) & 0xff] || '';
      if (!t) continue;

      // Unterstrichene Tabs/Leerzeichen sind in Word-Formularen oft die Schreiblinie
      if (unterstrichen && /^[\s\u00a0]+$/.test(t) && (t.includes('\t') || t.length >= 3)) {
        t = '____';
      } else {
        t = t.replace(/\t/g, ' ');
      }
      textAnhaengen(st, t);
      if (/\S/.test(t)) {
        st.textLaenge += t.trim().length;
        if (!fett) st.alleFett = false;
      }
    }
  }

  /** Altes Word-Formularfeld (Legacy): Textfeld, Checkbox, Dropdown. */
  function ffFeld(ff) {
    if (!ff) return null;
    const name = attr(kind(ff, 'name'), 'val') || '';
    if (kind(ff, 'checkBox')) return { kind: 'feld', typ: 'checkbox', name, label: '', optionen: [] };
    const dd = kind(ff, 'ddList');
    if (dd) {
      const optionen = kinder(dd, 'listEntry').map(e => attr(e, 'val')).filter(Boolean);
      return { kind: 'feld', typ: 'auswahl', name, label: '', optionen };
    }
    const ti = kind(ff, 'textInput');
    const art = attr(kind(ti, 'type'), 'val');
    return { kind: 'feld', typ: art === 'date' ? 'datum' : 'textfeld', name, label: '', optionen: [] };
  }

  /** Inhaltssteuerelement (neues Word-Formularfeld). Gibt null zurück, wenn es kein Eingabefeld ist. */
  function sdtFeld(sdt) {
    const pr = kind(sdt, 'sdtPr');
    if (!pr) return null;
    const alias = attr(kind(pr, 'alias'), 'val') || '';
    const tag = attr(kind(pr, 'tag'), 'val') || '';
    const feld = typ => ({ kind: 'feld', typ, name: tag || alias, label: alias, optionen: [] });

    const namen = kinder(pr).map(k => k.localName);
    if (namen.includes('checkbox')) return feld('checkbox');
    if (namen.includes('date')) return feld('datum');
    const liste = kind(pr, 'dropDownList') || kind(pr, 'comboBox');
    if (liste) {
      const f = feld('auswahl');
      // Einträge mit leerem Wert sind Platzhalter wie "Wählen Sie ein Element aus."
      f.optionen = kinder(liste, 'listItem')
        .filter(li => attr(li, 'value') !== '')
        .map(li => attr(li, 'displayText') || attr(li, 'value'))
        .filter(Boolean);
      return f;
    }
    const text = kind(pr, 'text');
    if (text) return feld(['1', 'true'].includes(String(attr(text, 'multiLine'))) ? 'textbereich' : 'textfeld');
    if (namen.some(n => ['picture', 'docPartObj', 'docPartList', 'citation', 'bibliography', 'equation', 'group'].includes(n))) return null;
    if (namen.includes('showingPlcHdr')) return feld('textfeld');
    return null;
  }

  return { lesen };
})();
