'use strict';
/* Steuert die Oberfläche: Datei laden, Fortschritt, Liste bearbeiten, Vorschau, Export. */
(() => {
  const TYPEN = [
    ['ueberschrift', 'Überschrift'],
    ['text', 'Text'],
    ['textfeld', 'Textfeld'],
    ['textbereich', 'Textbereich'],
    ['checkbox', 'Checkbox'],
    ['datum', 'Datum'],
    ['auswahl', 'Auswahlliste'],
    ['radio', 'Optionsfelder'],
  ];
  const MIT_OPTIONEN = new Set(['auswahl', 'radio']);
  // Datentypen für Textfelder (im Typ-Menü als "Textfeld · …" wählbar)
  const DATENTYPEN = [
    ['email', 'E-Mail'],
    ['telefon', 'Telefon'],
    ['plz', 'PLZ'],
    ['zahl', 'Zahl'],
    ['betrag', 'Betrag'],
    ['uhrzeit', 'Uhrzeit'],
  ];
  const DATENTYP_NAME = Object.fromEntries(DATENTYPEN);
  const typSchluessel = el => (el.typ === 'textfeld' && el.datentyp ? `textfeld:${el.datentyp}` : el.typ);
  const typText = el => (el.typ === 'textfeld' && el.datentyp
    ? `Textfeld · ${DATENTYP_NAME[el.datentyp]}`
    : TYPEN.find(t => t[0] === el.typ)[1]);
  const FELD_TYPEN = Erkennung.FELD_TYPEN;

  // Symbole (feste Inhalte, keine Nutzerdaten)
  const ICONS = {
    ueberschrift: '<path d="M6 4v16M18 4v16M6 12h12"/>',
    text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    textfeld: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 10v4"/>',
    textbereich: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
    checkbox: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
    datum: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    auswahl: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="m13 11 2.5 2.5L18 11"/>',
    radio: '<circle cx="7" cy="8" r="3"/><circle cx="7" cy="16" r="3"/><circle cx="7" cy="8" r=".8" fill="currentColor"/><path d="M13 8h7M13 16h7"/>',
    email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    telefon: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    plz: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
    zahl: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
    betrag: '<path d="M17 6.5A6.5 6.5 0 1 0 17 17.5M4 10.5h9M4 13.5h9"/>',
    uhrzeit: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    hoch: '<path d="m6 15 6-6 6 6"/>',
    runter: '<path d="m6 9 6 6 6-6"/>',
    loeschen: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  };
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name];
    return s;
  }

  const $ = id => document.getElementById(id);
  const ablage = $('ablage'), eingabe = $('datei'), liste = $('liste');
  const zustand = { elemente: [], formularName: '', naechsteId: 1, beschaeftigt: false };
  const pause = ms => new Promise(r => setTimeout(r, ms));

  /** Baut HTML-Elemente. Text wird immer als Text eingefügt, nie als HTML. */
  function h(tag, eigenschaften = {}, ...inhalt) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(eigenschaften)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const i of inhalt) if (i != null) el.append(i);
    return el;
  }

  // ---------- Meldungen, Hinweise, Fortschritt ----------
  function meldung(text, art = 'fehler') {
    const m = $('meldung');
    m.querySelector('.meldung-text').textContent = text;
    m.className = 'meldung ' + art;
    m.hidden = !text;
  }

  let hinweisZeit;
  function hinweis(text) {
    let t = document.querySelector('.toast');
    if (!t) t = h('div', { class: 'toast', role: 'status' });
    // In einem offenen Fenster (Dialog) muss der Hinweis darin liegen, sonst ist er verdeckt
    const ort = document.querySelector('dialog[open]') || document.body;
    if (t.parentNode !== ort) ort.append(t);
    t.textContent = text;
    t.classList.add('sichtbar');
    clearTimeout(hinweisZeit);
    hinweisZeit = setTimeout(() => t.classList.remove('sichtbar'), 6000);
  }

  function schritt(name, status) {
    const li = document.querySelector(`[data-schritt="${name}"]`);
    if (status) li.dataset.status = status; else delete li.dataset.status;
    li.querySelector('.kreis').textContent = status === 'fertig' ? '✓' : status === 'fehler' ? '!' : li.dataset.nr;
    if (status) {
      $('status').textContent = `${li.querySelector('.schritt-name').textContent}: ${{ aktiv: 'läuft', fertig: 'erledigt', fehler: 'Fehler' }[status]}`;
    }
  }

  // ---------- Datei verarbeiten ----------
  function dateiArt(name, bytes) {
    const endung = (name.split('.').pop() || '').toLowerCase();
    const anfang = String.fromCharCode(...bytes.subarray(0, 1024));
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
      throw new LeseFehler('Das ist eine alte Word-Datei (.doc) oder eine passwortgeschützte Datei. Bitte in Word als .docx speichern (ohne Passwort) und erneut laden.');
    }
    if (anfang.includes('%PDF')) return 'pdf';
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      if (endung === 'docx' || endung === 'docm' || endung === 'dotx') return 'docx';
      throw new LeseFehler(`Dateien vom Typ .${endung} werden nicht unterstützt. Erlaubt sind .docx und .pdf.`);
    }
    if (endung === 'doc') throw new LeseFehler('Das alte Word-Format (.doc) wird nicht unterstützt. Bitte in Word als .docx speichern.');
    throw new LeseFehler(`Diese Datei kann nicht gelesen werden${endung ? ` (.${endung})` : ''}. Erlaubt sind Word-Dateien (.docx) und PDF-Dateien.`);
  }

  async function verarbeiten(datei) {
    if (zustand.beschaeftigt || !datei) return;
    if (zustand.elemente.length && !confirm('Die aktuelle Liste wird durch die neue Datei ersetzt. Weiter?')) return;
    zustand.beschaeftigt = true;
    meldung('');
    ['lesen', 'erkennen', 'fertig'].forEach(n => schritt(n, ''));
    const dn = $('dateiname');
    dn.textContent = datei.name;
    dn.hidden = false;

    let aktuell = 'lesen';
    try {
      schritt('lesen', 'aktiv');
      const [puffer] = await Promise.all([datei.arrayBuffer(), pause(350)]);
      const bytes = new Uint8Array(puffer);
      const art = dateiArt(datei.name, bytes);
      const zeilen = art === 'docx' ? Docx.lesen(bytes) : Pdf.lesen(bytes);
      schritt('lesen', 'fertig');

      aktuell = 'erkennen';
      schritt('erkennen', 'aktiv');
      await pause(450);
      const elemente = Erkennung.erkennen(zeilen);
      if (!elemente.length) throw new LeseFehler('Im Dokument wurden keine Inhalte gefunden.');
      const ausRegeln = Regeln.anwenden(elemente);
      schritt('erkennen', 'fertig');

      aktuell = 'fertig';
      await pause(150);
      schritt('fertig', 'fertig');

      zustand.elemente = elemente;
      zustand.naechsteId = Math.max(...elemente.map(e => e.id)) + 1;
      zustand.formularName = datei.name.replace(/\.[^.]+$/, '') || 'formular';
      const felder = elemente.filter(e => FELD_TYPEN.has(e.typ)).length;
      const namen = [
        ausRegeln.standard && `${ausRegeln.standard} aus dem Wörterbuch`,
        ausRegeln.gelernt && `${ausRegeln.gelernt} aus Ihren gemerkten Regeln`,
      ].filter(Boolean);
      meldung(`${elemente.length} Elemente erkannt, davon ${felder} Eingabefelder${namen.length ? ` (Namen: ${namen.join(', ')})` : ''}. Bitte prüfen und bei Bedarf anpassen.`, 'info');
      zeichnen();
      $('bereich-liste').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      if (!(e instanceof LeseFehler)) console.error(e);
      schritt(aktuell, 'fehler');
      meldung(e instanceof LeseFehler
        ? e.message
        : `Die Datei konnte nicht gelesen werden. Vielleicht ist sie beschädigt oder ungewöhnlich aufgebaut. (Technische Info: ${e.message})`);
    } finally {
      zustand.beschaeftigt = false;
    }
  }

  // ---------- Namensherkunft und Lernen ----------
  const HERKUNFT = {
    standard: 'Standardname aus dem Wörterbuch',
    gelernt: 'Name aus Ihren gemerkten Regeln',
    vorlage: 'Feldname aus der Vorlage-Datei',
    hand: 'Von Hand vergeben',
    beschriftung: 'Aus der Beschriftung gebildet',
  };
  const herkunftText = el =>
    `Technischer Name in Formcycle (nur a–z, 0–9 und _)${HERKUNFT[el.nameHerkunft] ? ` · ${HERKUNFT[el.nameHerkunft]}` : ''}`;

  function gemerkt(regel, was) {
    hinweis(Regeln.speicherOk
      ? `Gemerkt: ${was} für „${regel.beschriftung}“. Gilt ab der nächsten Datei. Ändern unter „Namensregeln“.`
      : 'Hinweis: Der Browser erlaubt kein Speichern. Die Regel gilt nur, bis die Seite geschlossen wird.');
  }

  // ---------- Liste zeichnen ----------
  function andereNamen(el) {
    return new Set(zustand.elemente.filter(e => e !== el).map(e => e.name));
  }

  function zeichnen(fokus) {
    const els = zustand.elemente;
    liste.replaceChildren(...els.map(zeileBauen));
    $('bereich-liste').hidden = false;
    $('bereich-email').hidden = false;
    $('email-senden').disabled = $('email-programm').disabled = els.length === 0;
    $('exportleiste').hidden = false;
    $('leer').hidden = els.length > 0;
    $('export-auf').disabled = els.length === 0;
    zaehlen();
    if (fokus) {
      const z = liste.querySelector(`[data-id="${fokus.id}"]`);
      if (z) {
        const ziel = z.querySelector(fokus.wo) || z.querySelector('select');
        ziel.focus();
        if (fokus.markieren) z.classList.add('bewegt');
      }
    }
  }

  function zeileBauen(el, index) {
    const anzahl = zustand.elemente.length;
    const istFeld = FELD_TYPEN.has(el.typ);

    const option = (wert, text) => h('option', { value: wert }, text);
    const gruppe = (label, ...optionen) => h('optgroup', { label }, ...optionen);
    const typWahl = h('select', {
      class: 'typ', 'aria-label': 'Typ und Datentyp',
      onchange: () => {
        const alterTyp = el.typ;
        const [typ, datentyp = ''] = typWahl.value.split(':');
        el.typ = typ;
        if (typ === 'textfeld') { el.datentyp = datentyp; el.datentypManuell = true; } else el.datentyp = '';
        if (!FELD_TYPEN.has(el.typ)) el.pflicht = false;
        // Feldname neu vorschlagen (Präfix hängt vom Typ ab), außer er wurde von Hand vergeben
        if (FELD_TYPEN.has(el.typ) && el.nameHerkunft !== 'hand') namenVorschlagen(el);
        // Wechsel zwischen Textfeld, Textbereich und Datum (oder Datentyp) für diese Beschriftung merken
        if (Regeln.LERN_TYPEN.has(alterTyp) && Regeln.LERN_TYPEN.has(el.typ)) {
          const regel = Regeln.merken(el.beschriftung, { typ: el.typ, datentyp: el.datentyp });
          if (regel) gemerkt(regel, `Typ „${typText(el)}“`);
        }
        zeichnen({ id: el.id, wo: '.typ' });
      },
    },
    gruppe('Inhalt', option('ueberschrift', 'Überschrift'), option('text', 'Text')),
    gruppe('Eingabefelder', ...TYPEN.filter(([t]) => FELD_TYPEN.has(t)).map(([t, name]) => option(t, name))),
    gruppe('Textfeld mit Datentyp', ...DATENTYPEN.map(([dt, name]) => option(`textfeld:${dt}`, `Textfeld · ${name}`))));
    typWahl.value = typSchluessel(el);
    const symbol = h('span', { class: 'typ-icon', title: typText(el) },
      icon(el.typ === 'textfeld' && el.datentyp ? el.datentyp : el.typ));

    const nameFeld = h('input', {
      type: 'text', class: 'name', value: el.name, spellcheck: false,
      'aria-label': 'Technischer Name',
      'data-herkunft': el.nameHerkunft || '',
      title: herkunftText(el),
      oninput: () => { el.name = nameFeld.value; el.nameHerkunft = 'hand'; },
      onchange: () => {
        const gewuenscht = Namen.slug(nameFeld.value);
        el.name = Namen.eindeutig(gewuenscht, andereNamen(el));
        nameFeld.value = el.name;
        nameFeld.dataset.herkunft = 'hand';
        nameFeld.title = herkunftText(el);
        // Namen für diese Beschriftung merken (nur bei Eingabefeldern)
        if (FELD_TYPEN.has(el.typ)) {
          const regel = Regeln.merken(el.beschriftung, { name: gewuenscht });
          if (regel) gemerkt(regel, `Name „${regel.name}“`);
        }
        zaehlen();
      },
    });
    function namenVorschlagen(e) {
      const v = Regeln.vorschlag(e, e.nameVorlage);
      e.name = Namen.eindeutig(Regeln.mitPraefix(v.basis, e.typ), andereNamen(e));
      e.nameHerkunft = v.herkunft;
    }

    const beschriftung = h('input', {
      type: 'text', class: 'beschriftung', value: el.beschriftung,
      'aria-label': 'Beschriftung', title: el.beschriftung,
      oninput: () => {
        el.beschriftung = beschriftung.value;
        beschriftung.title = beschriftung.value;
        if (el.nameHerkunft !== 'hand' && FELD_TYPEN.has(el.typ)) {
          const vorher = el.nameHerkunft;
          namenVorschlagen(el);
          nameFeld.value = el.name;
          nameFeld.dataset.herkunft = el.nameHerkunft;
          nameFeld.title = herkunftText(el);
          if (vorher !== el.nameHerkunft) zaehlen();
        }
        // Datentyp passt sich der Beschriftung an, solange er nicht von Hand gewählt wurde
        if (el.typ === 'textfeld' && !el.datentypManuell) {
          const neu = Erkennung.datentypRaten(beschriftung.value);
          if (neu !== (el.datentyp || '')) {
            el.datentyp = neu;
            typWahl.value = typSchluessel(el);
            symbol.replaceChildren(icon(neu || 'textfeld'));
            symbol.title = typText(el);
            zaehlen();
          }
        }
      },
    });

    const pflicht = h('input', {
      type: 'checkbox', checked: el.pflicht, disabled: !istFeld, role: 'switch',
      'aria-label': 'Pflichtfeld',
      title: istFeld ? 'Pflichtfeld' : 'Nur bei Eingabefeldern möglich',
      onchange: () => { el.pflicht = pflicht.checked; },
    });

    const knopf = (name, label, aus, aktion) => h('button', {
      type: 'button', class: 'icon ' + name, 'aria-label': label, title: label, disabled: aus, onclick: aktion,
    }, icon(name));

    const zeile = h('li', { class: 'zeile', 'data-typ': el.typ, 'data-id': String(el.id) },
      symbol,
      typWahl,
      beschriftung,
      nameFeld,
      h('label', { class: 'pflicht' }, pflicht),
      h('div', { class: 'aktionen' },
        knopf('hoch', 'Nach oben', index === 0, () => bewegen(index, -1)),
        knopf('runter', 'Nach unten', index === anzahl - 1, () => bewegen(index, 1)),
        knopf('loeschen', 'Löschen', false, () => loeschen(index)),
      ),
    );

    if (MIT_OPTIONEN.has(el.typ)) {
      const opt = h('input', {
        type: 'text', value: el.optionen.join('; '), placeholder: 'z. B. Ja; Nein; Vielleicht',
        'aria-label': 'Optionen, mit Semikolon getrennt',
        oninput: () => { el.optionen = opt.value.split(';').map(s => s.trim()).filter(Boolean); },
      });
      zeile.append(h('div', { class: 'optionen' }, h('span', {}, 'Optionen'), opt));
    }
    return zeile;
  }

  function zaehlen() {
    const els = zustand.elemente;
    const anzahl = {};
    for (const e of els) anzahl[e.typ] = (anzahl[e.typ] || 0) + 1;
    $('zaehler').replaceChildren(...TYPEN.filter(([t]) => anzahl[t]).map(([t, name]) =>
      h('span', { class: 'chip', style: `--farbe: var(--t-${t})` }, icon(t), `${anzahl[t]} ${name}`)));
    const mitDatentyp = els.filter(e => e.typ === 'textfeld' && e.datentyp).length;
    if (mitDatentyp) {
      $('zaehler').append(h('span', { class: 'chip', style: '--farbe: var(--t-textfeld)', title: 'Textfelder mit erkanntem Datentyp (E-Mail, Telefon, PLZ, Zahl, Betrag, Uhrzeit)' },
        icon('zahl'), `davon ${mitDatentyp} mit Datentyp`));
    }
    const herkunft = { standard: 0, gelernt: 0 };
    for (const e of els) if (FELD_TYPEN.has(e.typ) && e.nameHerkunft in herkunft) herkunft[e.nameHerkunft]++;
    if (herkunft.standard) {
      $('zaehler').append(h('span', { class: 'chip name-chip', 'data-herkunft': 'standard', title: HERKUNFT.standard }, `${herkunft.standard} ${herkunft.standard === 1 ? "Standardname" : "Standardnamen"}`));
    }
    if (herkunft.gelernt) {
      $('zaehler').append(h('span', { class: 'chip name-chip', 'data-herkunft': 'gelernt', title: HERKUNFT.gelernt }, `${herkunft.gelernt} ${herkunft.gelernt === 1 ? "Name" : "Namen"} aus Regeln`));
    }
    const felder = els.filter(e => FELD_TYPEN.has(e.typ)).length;
    $('export-anzahl').textContent = `${els.length} Elemente · ${felder} Eingabefelder`;
    $('export-name').textContent = zustand.formularName ? `Formular „${zustand.formularName}“` : '';
  }

  // ---------- Bearbeiten ----------
  function bewegen(index, richtung) {
    const els = zustand.elemente;
    const ziel = index + richtung;
    if (ziel < 0 || ziel >= els.length) return;
    [els[index], els[ziel]] = [els[ziel], els[index]];
    const wo = richtung < 0 ? (ziel === 0 ? '.runter' : '.hoch') : (ziel === els.length - 1 ? '.hoch' : '.runter');
    zeichnen({ id: els[ziel].id, wo, markieren: true });
  }

  function loeschen(index) {
    const els = zustand.elemente;
    els.splice(index, 1);
    const naechstes = els[Math.min(index, els.length - 1)];
    zeichnen(naechstes ? { id: naechstes.id, wo: '.loeschen' } : null);
    if (!naechstes) $('hinzufuegen').focus();
  }

  function hinzufuegen() {
    const el = {
      id: zustand.naechsteId++, typ: 'textfeld', beschriftung: 'Neues Feld',
      name: '', nameHerkunft: 'beschriftung', pflicht: false, optionen: [], datentyp: '', datentypManuell: false,
    };
    el.name = Namen.eindeutig(Regeln.mitPraefix('neues_feld', el.typ), andereNamen(el));
    zustand.elemente.push(el);
    zeichnen({ id: el.id, wo: '.beschriftung', markieren: true });
    const feld = liste.querySelector(`[data-id="${el.id}"] .beschriftung`);
    feld.select();
    feld.scrollIntoView({ block: 'nearest' });
  }

  // ---------- Export ----------
  function speichern(bytes, dateiname, mime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = h('a', { href: url, download: dateiname });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /** Namen vor dem Export sicher eindeutig und gültig machen. */
  function namenVorbereiten() {
    const vergeben = new Set();
    for (const e of zustand.elemente) e.name = Namen.eindeutig(Namen.slug(e.name || e.beschriftung), vergeben);
    zeichnen();
  }

  /** Baut eine Export-Datei: { name, mime, daten } */
  function exportDatei(format) {
    const els = zustand.elemente;
    const basis = zustand.formularName || 'formular';
    if (format === 'xdp') return { name: basis + '.xdp', mime: 'application/vnd.adobe.xdp+xml', daten: Xdp.erzeugen(els, basis) };
    if (format === 'fpx') return { name: basis + '.fpx', mime: 'application/octet-stream', daten: Fpx.erzeugen(els, basis) };
    return { name: basis + '-nacharbeit.txt', mime: 'text/plain;charset=utf-8', daten: new TextEncoder().encode(nacharbeitsListe(els, basis)) };
  }

  function exportieren(format) {
    if (!zustand.elemente.length) return;
    namenVorbereiten();
    const d = exportDatei(format);
    speichern(d.daten, d.name, d.mime);
    hinweis({
      xdp: `„${d.name}“ gespeichert. In Formcycle: Designer öffnen → Mehr → Import → Datei wählen, danach speichern.`,
      fpx: `„${d.name}“ gespeichert. Hinweis: Das FPX-Format ist noch ein Entwurf und nicht bestätigt.`,
      liste: `„${d.name}“ gespeichert. Damit können Sie nach dem Import in Formcycle abhaken, was noch einzustellen ist.`,
    }[format]);
  }

  /** Liste zum Abhaken: was nach dem Import in Formcycle noch eingestellt werden muss. */
  function nacharbeitsListe(els, basis) {
    const zeilen = [];
    const typName = { datum: 'Datum', auswahl: 'Auswahl (Optionen prüfen)', radio: 'Optionsfelder (Optionen prüfen)' };
    for (const e of els) {
      if (!FELD_TYPEN.has(e.typ)) continue;
      const aufgaben = [];
      if (e.typ === 'textfeld' && e.datentyp) aufgaben.push(`Datentyp „${DATENTYP_NAME[e.datentyp]}“ einstellen`);
      if (typName[e.typ]) aufgaben.push(`als ${typName[e.typ]} prüfen`);
      if (e.pflicht) aufgaben.push('Pflichtfeld einschalten');
      if (aufgaben.length) zeilen.push(`[ ] ${e.name.padEnd(28)} ${e.beschriftung}\n      → ${aufgaben.join(', ')}`);
    }
    const datum = new Date().toLocaleDateString('de-DE');
    return [
      `Nacharbeit in Formcycle – Formular „${basis}“`,
      `Erstellt am ${datum} mit „Word/PDF zu Formcycle“`,
      '',
      'Nach dem Import im Formcycle-Designer prüfen und einstellen:',
      '',
      ...(zeilen.length ? zeilen : ['(Keine Datentypen, Auswahlen oder Pflichtfelder – nichts nachzuarbeiten.)']),
      '',
      'Danach im Designer speichern.',
      '',
    ].join('\n');
  }

  // Export-Menü
  const menueKnopf = $('export-auf'), menue = $('export-liste');
  function menueSetzen(offen) {
    menue.hidden = !offen;
    menueKnopf.setAttribute('aria-expanded', String(offen));
    if (offen) menue.querySelector('.export-option').focus();
  }
  menueKnopf.addEventListener('click', () => menueSetzen(menue.hidden));
  menue.addEventListener('click', e => {
    const option = e.target.closest('.export-option');
    if (!option) return;
    menueSetzen(false);
    exportieren(option.dataset.format);
  });
  menue.addEventListener('keydown', e => {
    const optionen = [...menue.querySelectorAll('.export-option')];
    const i = optionen.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      optionen[(i + (e.key === 'ArrowDown' ? 1 : -1) + optionen.length) % optionen.length].focus();
    }
  });
  document.addEventListener('click', e => {
    if (!menue.hidden && !e.target.closest('.export-menue')) menueSetzen(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menue.hidden) { menueSetzen(false); menueKnopf.focus(); }
  });

  // ---------- Vorschau ----------
  // Die Vorschau wird aus der XDP-Datei gebaut, die auch heruntergeladen wird.
  // So zeigt sie genau die Felder, die Formcycle beim Import bekommt.
  const XFA = 'http://www.xfa.org/schema/xfa-template/3.3/';
  const kindVon = (el, name) => (el ? [...el.children].find(c => c.localName === name) || null : null);
  const textVon = el => {
    const wert = kindVon(el, 'value');
    return wert ? (kindVon(wert, 'text') || wert).textContent : '';
  };
  const breiteVon = el => `${Math.min(100, (parseFloat(el.getAttribute('w')) || 180) / 180 * 100)}%`;

  function vorschauAusXdp(bytes) {
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XDP-Datei ist kein gültiges XML.');
    const inhalt = [...doc.getElementsByTagNameNS(XFA, 'subform')].find(s => s.getAttribute('name') === 'inhalt');
    let nr = 0;

    const kopf = (el, id) => {
      const pflicht = kindVon(el, 'validate') && kindVon(el, 'validate').getAttribute('nullTest') === 'error';
      return h(id ? 'label' : 'span', { class: 'v-label', ...(id ? { for: id } : {}) },
        textVon(kindVon(el, 'caption')), pflicht ? h('span', { class: 'v-pflicht', title: 'Pflichtfeld' }, ' *') : null);
    };
    const pflichtVon = el => !!kindVon(el, 'validate') && kindVon(el, 'validate').getAttribute('nullTest') === 'error';
    const technisch = el => `Technischer Name: ${el.getAttribute('name')}`;

    function feld(f) {
      const id = 'v_' + ++nr;
      const ui = kindVon(f, 'ui') && kindVon(f, 'ui').firstElementChild;
      const pflicht = pflichtVon(f);
      const rahmen = (...x) => h('div', { class: 'v-feld', style: `max-width: ${breiteVon(f)}`, title: technisch(f) }, ...x);
      // Datentyp aus der Datei: Beschreibung (desc) bzw. Werttyp (value)
      const datentyp = (kindVon(f, 'desc') && kindVon(f, 'desc').textContent) || '';
      const wertTyp = kindVon(f, 'value') && kindVon(f, 'value').firstElementChild;
      switch (ui && ui.localName) {
        case 'textEdit': {
          if (ui.getAttribute('multiLine') === '1') return rahmen(kopf(f, id), h('textarea', { id, rows: '4', required: pflicht }));
          const art = { email: { type: 'email', placeholder: 'name@beispiel.de' },
            telefon: { type: 'tel', placeholder: '0841 123456' },
            plz: { type: 'text', inputmode: 'numeric', pattern: '\\d{5}', maxlength: '5', placeholder: '12345' } }[datentyp] || { type: 'text' };
          return rahmen(kopf(f, id), h('input', { ...art, id, required: pflicht }));
        }
        case 'numericEdit': {
          const komma = wertTyp && wertTyp.localName === 'decimal';
          return rahmen(kopf(f, id), h('input', { type: 'number', id, required: pflicht, step: komma ? '0.01' : '1', placeholder: komma ? '0,00 €' : '0' }));
        }
        case 'dateTimeEdit':
          return rahmen(kopf(f, id), h('input', { type: wertTyp && wertTyp.localName === 'time' ? 'time' : 'date', id, required: pflicht }));
        case 'choiceList': {
          const items = [...(kindVon(f, 'items') ? kindVon(f, 'items').children : [])].map(i => i.textContent);
          return rahmen(kopf(f, id), h('select', { id, required: pflicht }, ...items.map(o => h('option', { value: o }, o))));
        }
        case 'checkButton':
          return h('div', { class: 'v-feld v-check', title: technisch(f) },
            h('input', { type: 'checkbox', id, required: pflicht }), kopf(f, id));
        default:
          return null;
      }
    }

    const teile = [];
    for (const k of inhalt ? inhalt.children : []) {
      if (k.localName === 'draw') {
        const groesse = parseFloat(kindVon(k, 'font') && kindVon(k, 'font').getAttribute('size')) || 10;
        teile.push(groesse >= 13
          ? h('h2', { class: 'v-ueberschrift' }, textVon(k))
          : h('p', { class: 'v-text' }, textVon(k)));
      } else if (k.localName === 'field') {
        teile.push(feld(k));
      } else if (k.localName === 'exclGroup') {
        const gruppe = 'g_' + ++nr;
        const pflicht = pflichtVon(k);
        teile.push(h('fieldset', { class: 'v-feld v-gruppe', title: technisch(k) },
          h('legend', { class: 'v-label' }, textVon(kindVon(k, 'caption')), pflicht ? h('span', { class: 'v-pflicht' }, ' *') : null),
          ...[...k.children].filter(c => c.localName === 'field').map(opt => {
            const id = 'v_' + ++nr;
            return h('div', { class: 'v-check' },
              h('input', { type: 'radio', id, name: gruppe, required: pflicht }),
              h('label', { for: id, class: 'v-label' }, textVon(kindVon(opt, 'caption'))));
          })));
      }
    }
    return teile.filter(Boolean);
  }

  function vorschauZeigen() {
    $('vorschau-kopf').textContent = `Vorschau: ${zustand.formularName || 'Formular'}.xdp`;
    $('vorschau-info').textContent = '';
    let inhalt;
    try {
      inhalt = vorschauAusXdp(Xdp.erzeugen(zustand.elemente, zustand.formularName || 'formular'));
    } catch (e) {
      console.error(e);
      inhalt = [h('p', { class: 'v-leer' }, 'Die Vorschau konnte nicht erstellt werden: ' + e.message)];
    }
    $('vorschau-inhalt').replaceChildren(...(inhalt.length ? inhalt : [h('p', { class: 'v-leer' }, 'Die Liste ist leer.')]));
    $('vorschau').showModal();
    $('vorschau').querySelector('.vorschau-flaeche').scrollTop = 0;
  }

  $('vorschau-auf').addEventListener('click', vorschauZeigen);
  $('vorschau-zu').addEventListener('click', () => $('vorschau').close());
  // Klick auf den dunklen Hintergrund schließt die Vorschau
  $('vorschau').addEventListener('click', e => { if (e.target === $('vorschau')) $('vorschau').close(); });
  $('vorschau-form').addEventListener('submit', e => {
    e.preventDefault();
    $('vorschau-info').textContent = 'Alle Pflichtfelder sind ausgefüllt. (Nur Vorschau – es wird nichts gesendet.)';
  });

  // ---------- Datei-Ereignisse ----------
  eingabe.addEventListener('change', () => {
    const datei = eingabe.files[0];
    eingabe.value = '';
    verarbeiten(datei);
  });
  ablage.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); eingabe.click(); }
  });

  // Drag & Drop: im ganzen Fenster möglich, die Ablagefläche leuchtet auf
  let tiefe = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); if (tiefe++ === 0) ablage.classList.add('ueber'); });
  window.addEventListener('dragleave', e => { e.preventDefault(); if (--tiefe <= 0) { tiefe = 0; ablage.classList.remove('ueber'); } });
  window.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('drop', e => {
    e.preventDefault();
    tiefe = 0;
    ablage.classList.remove('ueber');
    const dateien = e.dataTransfer.files;
    if (!dateien.length) return;
    verarbeiten(dateien[0]).then(() => {
      if (dateien.length > 1 && zustand.elemente.length) {
        meldung(`Es wird immer nur eine Datei verarbeitet. Geladen wurde „${dateien[0].name}“.`, 'info');
      }
    });
  });

  $('hinzufuegen').addEventListener('click', hinzufuegen);

  // ---------- E-Mail versenden ----------
  // Der Browser kann nicht selbst senden: Wir bauen eine fertige E-Mail (.eml), die Outlook als Entwurf öffnet.
  const EMPFAENGER_SPEICHER = 'word-pdf-formcycle.empfaenger';
  const emailAn = $('email-an'), emailFehler = $('email-fehler');
  try { emailAn.value = localStorage.getItem(EMPFAENGER_SPEICHER) || ''; } catch { /* kein Speicher */ }

  function emailFehlerZeigen(text) {
    emailFehler.textContent = text;
    emailAn.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (text) emailAn.focus();
  }
  emailAn.addEventListener('input', () => { if (emailFehler.textContent) emailFehlerZeigen(''); });

  /** Prüft Adresse und Auswahl. Gibt { an, formate } zurück oder null (Fehler wird angezeigt). */
  function emailVorbereiten() {
    let an;
    try { an = Email.adressen(emailAn.value); } catch (e) { emailFehlerZeigen(e.message); return null; }
    const formate = ['xdp', 'fpx', 'liste'].filter(f => $('email-' + f).checked);
    if (!formate.length) { emailFehlerZeigen('Bitte mindestens einen Anhang auswählen.'); return null; }
    if (!zustand.elemente.length) { emailFehlerZeigen('Die Liste ist leer. Bitte zuerst eine Datei laden.'); return null; }
    emailFehlerZeigen('');
    try { localStorage.setItem(EMPFAENGER_SPEICHER, an.join(', ')); } catch { /* kein Speicher */ }
    namenVorbereiten();
    return { an, formate };
  }

  function emailTexte(dateien) {
    const basis = zustand.formularName || 'formular';
    const felder = zustand.elemente.filter(e => FELD_TYPEN.has(e.typ)).length;
    const betreff = `Formcycle-Import: ${basis}`;
    const text = [
      'Hallo,',
      '',
      `anbei die Import-Dateien für das Formular „${basis}“ (${zustand.elemente.length} Elemente, davon ${felder} Eingabefelder):`,
      '',
      ...dateien.map(n => `- ${n}`),
      '',
      'Import in Formcycle: Designer öffnen → Mehr → Import → XDP-Datei wählen, danach speichern.',
      'Hinweis: Das FPX-Format ist noch ein Entwurf und nicht mit einer echten Formcycle-Datei bestätigt.',
      '',
      'Erstellt mit „Word/PDF zu Formcycle“.',
    ].join('\n');
    return { betreff, text };
  }

  $('email-form').addEventListener('submit', e => {
    e.preventDefault();
    const v = emailVorbereiten();
    if (!v) return;
    const anhaenge = v.formate.map(exportDatei);
    const { betreff, text } = emailTexte(anhaenge.map(a => a.name));
    const name = `${zustand.formularName || 'formular'}-email.eml`;
    speichern(Email.erzeugen({ an: v.an, betreff, text, anhaenge }), name, 'message/rfc822');
    hinweis(`„${name}“ gespeichert. Öffnen Sie die Datei mit Doppelklick: Outlook zeigt die fertige E-Mail an ${v.an.join(', ')} mit ${anhaenge.length} ${anhaenge.length === 1 ? 'Anhang' : 'Anhängen'}. Dann auf „Senden“ klicken.`);
  });

  $('email-programm').addEventListener('click', () => {
    const v = emailVorbereiten();
    if (!v) return;
    const anhaenge = v.formate.map(exportDatei);
    for (const a of anhaenge) speichern(a.daten, a.name, a.mime);
    const { betreff, text } = emailTexte(anhaenge.map(a => a.name));
    location.href = Email.mailto(v.an, betreff, text + '\n\n(Bitte die heruntergeladenen Dateien noch anhängen.)');
    hinweis(`Mail-Programm wird geöffnet. Die ${anhaenge.length === 1 ? 'Datei liegt' : `${anhaenge.length} Dateien liegen`} im Download-Ordner – bitte selbst an die E-Mail anhängen.`);
  });

  // ---------- Namensregeln ----------
  const regelnDialog = $('regeln');
  const TYP_NAME = Object.fromEntries(TYPEN);

  /** Namen der aktuellen Liste nach geänderten Regeln neu vergeben (von Hand vergebene bleiben). */
  function listeNachRegeln(mitTypen = false) {
    if (!zustand.elemente.length) return;
    if (mitTypen) Regeln.anwenden(zustand.elemente); else Regeln.namenNeu(zustand.elemente);
    zeichnen();
  }

  function regelnZeichnen() {
    $('praefix').checked = Regeln.praefix;
    $('praefix-liste').textContent = Object.entries(Regeln.PRAEFIX)
      .map(([typ, p]) => `${p} ${TYP_NAME[typ]}`).join(' · ');

    const regeln = Regeln.liste();
    $('regeln-anzahl').textContent = regeln.length ? String(regeln.length) : '';
    $('regeln-leer').hidden = regeln.length > 0;
    $('regeln-leeren').disabled = regeln.length === 0;
    $('regeln-sichern').disabled = regeln.length === 0 && !Regeln.praefix;
    $('regeln-liste').replaceChildren(...regeln.map(r => h('tr', {},
      h('td', { class: 'regel-beschriftung', title: r.beschriftung }, r.beschriftung),
      h('td', {}, r.name ? h('code', {}, r.name) : '–'),
      h('td', {}, r.typ ? (r.typ === 'textfeld' && r.datentyp ? `Textfeld · ${DATENTYP_NAME[r.datentyp]}` : TYP_NAME[r.typ]) : '–'),
      h('td', {}, h('button', {
        type: 'button', class: 'icon loeschen', 'aria-label': `Regel für „${r.beschriftung}“ löschen`, title: 'Regel löschen',
        onclick: () => { Regeln.entfernen(r.key); regelnZeichnen(); listeNachRegeln(); },
      }, icon('loeschen'))),
    )));

    $('woerterbuch-anzahl').textContent = String(Regeln.WOERTERBUCH.length);
    if (!$('woerterbuch').children.length) {
      $('woerterbuch').replaceChildren(...Regeln.WOERTERBUCH.map(([name, , beispiele]) =>
        h('tr', {}, h('td', {}, beispiele), h('td', {}, h('code', {}, name)))));
    }
  }

  $('regeln-auf').addEventListener('click', () => { regelnZeichnen(); regelnDialog.showModal(); });
  $('regeln-zu').addEventListener('click', () => regelnDialog.close());
  regelnDialog.addEventListener('click', e => { if (e.target === regelnDialog) regelnDialog.close(); });

  $('praefix').addEventListener('change', () => {
    Regeln.praefixSetzen($('praefix').checked);
    regelnZeichnen();
    listeNachRegeln();
    hinweis(Regeln.praefix ? 'Präfix eingeschaltet. Die Feldnamen in der Liste wurden angepasst.' : 'Präfix ausgeschaltet. Die Feldnamen in der Liste wurden angepasst.');
  });

  $('regeln-leeren').addEventListener('click', () => {
    if (!confirm('Alle gemerkten Regeln löschen? Tipp: Vorher „Als Datei sichern“.')) return;
    Regeln.alleLoeschen();
    regelnZeichnen();
    listeNachRegeln();
  });

  $('regeln-sichern').addEventListener('click', () => {
    speichern(new TextEncoder().encode(Regeln.exportieren()), 'formcycle-namensregeln.json', 'application/json');
    hinweis('„formcycle-namensregeln.json“ gespeichert.');
  });

  $('regeln-laden').addEventListener('click', () => $('regeln-datei').click());
  $('regeln-datei').addEventListener('change', async () => {
    const datei = $('regeln-datei').files[0];
    $('regeln-datei').value = '';
    if (!datei) return;
    try {
      if (datei.size > 2_000_000) throw new LeseFehler('Die Datei ist zu groß für eine Regel-Datei.');
      const anzahl = Regeln.importieren(await datei.text());
      regelnZeichnen();
      listeNachRegeln(true);
      hinweis(`${anzahl} Regeln eingelesen und auf die Liste angewendet.`);
    } catch (e) {
      hinweis(e instanceof LeseFehler ? e.message : 'Die Regel-Datei konnte nicht gelesen werden.');
    }
  });
})();
