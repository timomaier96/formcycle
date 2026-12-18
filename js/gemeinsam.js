'use strict';
/* Gemeinsame Hilfen für alle Teile der App. */

/** Fehler, deren Text direkt dem Nutzer gezeigt werden kann. */
class LeseFehler extends Error {}

const Namen = {
  /** Macht aus einer Beschriftung einen technischen Namen, z. B. "Straße & Nr." -> "strasse_nr". */
  slug(text) {
    let s = String(text || '')
      .toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (s.length > 40) s = s.slice(0, 40).replace(/_+$/, '');
    if (!s) s = 'feld';
    if (/^[0-9]/.test(s)) s = 'f_' + s;
    return s;
  },

  /** Hängt _2, _3 ... an, bis der Name noch nicht vergeben ist. Trägt ihn dann als vergeben ein. */
  eindeutig(basis, vergeben) {
    let name = basis;
    let i = 2;
    while (vergeben.has(name)) name = basis + '_' + i++;
    vergeben.add(name);
    return name;
  },
};
