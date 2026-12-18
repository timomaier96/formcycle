'use strict';
/*
 * Baut eine fertige E-Mail als .eml-Datei (Standard-Format RFC 5322 / MIME) mit Anhängen.
 * Ein Browser kann ohne Server keine E-Mails selbst versenden. Darum:
 * Die .eml-Datei wird heruntergeladen. Outlook öffnet sie wegen "X-Unsent: 1" als Entwurf,
 * der Nutzer klickt nur noch auf "Senden".
 */
const Email = (() => {
  // Bewusst streng: keine Leerzeichen, Klammern, Anführungszeichen oder Zeilenumbrüche (Schutz vor Kopfzeilen-Tricks)
  const ADRESSE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

  /** Eine oder mehrere Adressen (getrennt mit , oder ;) prüfen. Gibt eine Liste zurück oder wirft LeseFehler. */
  function adressen(text) {
    const liste = String(text || '').split(/[,;]/).map(a => a.trim()).filter(Boolean);
    if (!liste.length) throw new LeseFehler('Bitte eine E-Mail-Adresse eintragen.');
    if (liste.length > 10) throw new LeseFehler('Bitte höchstens 10 Empfänger eintragen.');
    const falsch = liste.find(a => a.length > 254 || !ADRESSE.test(a));
    if (falsch) throw new LeseFehler(`„${falsch}“ ist keine gültige E-Mail-Adresse.`);
    return liste;
  }

  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const utf8 = t => new TextEncoder().encode(t);
  /** Base64 in Zeilen zu 76 Zeichen (Vorgabe für E-Mails). */
  const zeilen = b64 => b64.replace(/.{1,76}/g, '$&\r\n');
  /** Kopfzeilen-Text mit Umlauten (RFC 2047). */
  const kopfText = t => (/^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${base64(utf8(t))}?=`);
  /** Dateiname für die Kopfzeile: keine Anführungszeichen, Steuerzeichen oder Pfade. */
  const sichererName = n => String(n).replace(/[\x00-\x1f"\\/:*?<>|]+/g, '_').slice(0, 120) || 'datei';

  /**
   * @param {{an: string[], betreff: string, text: string, anhaenge: {name: string, mime: string, daten: Uint8Array}[]}} m
   * @returns {Uint8Array} Inhalt der .eml-Datei
   */
  function erzeugen(m) {
    const grenze = '----=_WordPdfFormcycle_' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    const teile = [
      `To: ${m.an.join(', ')}`,
      `Subject: ${kopfText(m.betreff)}`,
      `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
      'X-Unsent: 1',
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${grenze}"`,
      '',
      'Dies ist eine E-Mail im MIME-Format.',
      '',
      `--${grenze}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      zeilen(base64(utf8(m.text.replace(/\r?\n/g, '\r\n')))),
    ];
    for (const a of m.anhaenge) {
      const name = sichererName(a.name);
      teile.push(
        `--${grenze}`,
        `Content-Type: ${a.mime}; name="${kopfText(name)}"`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${kopfText(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        '',
        zeilen(base64(a.daten)),
      );
    }
    teile.push(`--${grenze}--`, '');
    return utf8(teile.join('\r\n'));
  }

  /** mailto-Link (ohne Anhänge, die kann mailto nicht). */
  function mailto(an, betreff, text) {
    return `mailto:${an.map(a => encodeURIComponent(a).replace(/%40/g, '@')).join(',')}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
  }

  return { adressen, erzeugen, mailto };
})();
