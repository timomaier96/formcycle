'use strict';
/*
 * Liest einfache PDF-Dateien ohne Bibliotheken.
 * - Text aus den Seiten (mit Position, damit Zeilen entstehen)
 * - echte Formularfelder (AcroForm)
 * Grenzen: keine gescannten PDFs, keine verschlüsselten PDFs, manche Schriften liefern keinen lesbaren Text.
 * Ergebnis wie bei Docx: [{ segs: [...], ueberschrift }]
 */
const Pdf = (() => {
  // ---------- Grundbausteine ----------
  class Ref { constructor(num) { this.num = num; } }
  class PStr { constructor(s) { this.s = s; } }
  class Op { constructor(op) { this.op = op; } }
  const ENDE = new Op('__ende__');

  const istWs = c => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\x00';
  const istTrenner = c => c === undefined || istWs(c) || '()<>[]{}/%'.includes(c);
  const ZAHL = /^[+-]?(\d+\.?\d*|\.\d+)$/;

  function bytesZuString(b) {
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return s;
  }

  class Lexer {
    constructor(s, pos = 0, refs = true) { this.s = s; this.pos = pos; this.refs = refs; }

    leer() {
      const s = this.s;
      for (;;) {
        const c = s[this.pos];
        if (c === undefined) return;
        if (istWs(c)) this.pos++;
        else if (c === '%') { while (this.pos < s.length && s[this.pos] !== '\n' && s[this.pos] !== '\r') this.pos++; }
        else return;
      }
    }

    wort() {
      const start = this.pos;
      while (!istTrenner(this.s[this.pos])) this.pos++;
      return this.s.slice(start, this.pos);
    }

    wert() {
      this.leer();
      const s = this.s;
      const c = s[this.pos];
      if (c === undefined) return ENDE;

      if (c === '/') {
        this.pos++;
        return this.wort().replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
      }
      if (c === '<' && s[this.pos + 1] === '<') {
        this.pos += 2;
        const d = Object.create(null);
        for (;;) {
          this.leer();
          if (this.pos >= s.length) return d;
          if (s[this.pos] === '>' && s[this.pos + 1] === '>') { this.pos += 2; return d; }
          const k = this.wert();
          if (typeof k !== 'string') continue;
          d[k] = this.wert();
        }
      }
      if (c === '<') {
        this.pos++;
        const ende = s.indexOf('>', this.pos);
        let hex = s.slice(this.pos, ende < 0 ? s.length : ende).replace(/[^0-9a-fA-F]/g, '');
        this.pos = ende < 0 ? s.length : ende + 1;
        if (hex.length % 2) hex += '0';
        let out = '';
        for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
        return new PStr(out);
      }
      if (c === '[') {
        this.pos++;
        const a = [];
        for (;;) {
          this.leer();
          if (this.pos >= s.length) return a;
          if (s[this.pos] === ']') { this.pos++; return a; }
          a.push(this.wert());
        }
      }
      if (c === '(') return this.literal();
      if (')>]{}'.includes(c)) { this.pos++; return new Op(c); }

      const w = this.wort();
      if (w === '') { this.pos++; return new Op(c); }
      if (ZAHL.test(w)) {
        const n = parseFloat(w);
        if (this.refs && /^\d+$/.test(w)) {
          const merk = this.pos;
          this.leer();
          const g = this.wort();
          if (/^\d+$/.test(g)) {
            this.leer();
            if (s[this.pos] === 'R' && istTrenner(s[this.pos + 1])) { this.pos++; return new Ref(n); }
          }
          this.pos = merk;
        }
        return n;
      }
      if (w === 'true') return true;
      if (w === 'false') return false;
      if (w === 'null') return null;
      return new Op(w);
    }

    literal() {
      const s = this.s;
      this.pos++;
      let tiefe = 1, out = '';
      while (this.pos < s.length) {
        const c = s[this.pos++];
        if (c === '\\') {
          const n = s[this.pos++];
          switch (n) {
            case 'n': out += '\n'; break;
            case 'r': out += '\r'; break;
            case 't': out += '\t'; break;
            case 'b': out += '\b'; break;
            case 'f': out += '\f'; break;
            case '\r': if (s[this.pos] === '\n') this.pos++; break;
            case '\n': break;
            default:
              if (n >= '0' && n <= '7') {
                let o = n;
                for (let k = 0; k < 2 && s[this.pos] >= '0' && s[this.pos] <= '7'; k++) o += s[this.pos++];
                out += String.fromCharCode(parseInt(o, 8) & 0xff);
              } else if (n !== undefined) out += n;
          }
        } else if (c === '(') { tiefe++; out += c; }
        else if (c === ')') { if (--tiefe === 0) break; out += c; }
        else out += c;
      }
      return new PStr(out);
    }
  }

  // ---------- Matrizen ----------
  const I = [1, 0, 0, 1, 0, 0];
  function mul(m, n) {
    return [
      m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
      m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
      m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
    ];
  }

  // ---------- Zeichen und Schriften ----------
  const WIN_ANSI_80 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
  const winAnsi = c => c < 32 ? '' : (c >= 0x80 && c <= 0x9f ? WIN_ANSI_80[c - 0x80] : String.fromCharCode(c));
  const SYMBOL_BOX = { 0x6f: '☐', 0x70: '☐', 0x71: '☐', 0x72: '☐', 0xa8: '☐', 0x78: '☒', 0xfd: '☒', 0xfe: '☑' };
  const GLYPHEN = {
    space: ' ', underscore: '_', period: '.', comma: ',', colon: ':', semicolon: ';', hyphen: '-',
    endash: '–', emdash: '—', adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', Adieresis: 'Ä',
    Odieresis: 'Ö', Udieresis: 'Ü', germandbls: 'ß', zero: '0', one: '1', two: '2', three: '3',
    four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', parenleft: '(', parenright: ')',
    slash: '/', quoteright: '’', quoteleft: '‘', quotesingle: "'", quotedbl: '"', ellipsis: '…',
    bullet: '•', at: '@', ampersand: '&', question: '?', exclam: '!', plus: '+', equal: '=',
    percent: '%', bracketleft: '[', bracketright: ']', eacute: 'é', egrave: 'è', agrave: 'à',
    section: '§', Euro: '€', asterisk: '*', numbersign: '#', quotedblleft: '“', quotedblright: '”',
    quotedblbase: '„',
  };
  function glyphZeichen(name) {
    if (name.length === 1) return name;
    if (GLYPHEN[name]) return GLYPHEN[name];
    const m = /^uni([0-9A-Fa-f]{4})/.exec(name) || /^u([0-9A-Fa-f]{4,6})$/.exec(name);
    return m ? String.fromCodePoint(parseInt(m[1], 16)) : '';
  }

  function utf16(hex) {
    while (hex.length % 4) hex = '0' + hex;
    let s = '';
    for (let i = 0; i < hex.length; i += 4) s += String.fromCharCode(parseInt(hex.substr(i, 4), 16));
    return s;
  }

  function cmapLesen(text) {
    const map = new Map();
    let bytes = 0;
    const cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
    if (cs) bytes = cs[1].length / 2;
    for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
        if (!bytes) bytes = m[1].length / 2;
        map.set(parseInt(m[1], 16), utf16(m[2]));
      }
    }
    for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]*)>|\[([^\]]*)\])/g)) {
        if (!bytes) bytes = m[1].length / 2;
        const lo = parseInt(m[1], 16), hi = Math.min(parseInt(m[2], 16), lo + 65535);
        if (m[3] !== undefined) {
          const basis = m[3].length > 4 ? m[3].slice(0, -4) : '';
          const letzt = parseInt(m[3].slice(-4) || '0', 16);
          for (let c = lo; c <= hi; c++) map.set(c, utf16(basis + (letzt + c - lo).toString(16).padStart(4, '0')));
        } else {
          const ziele = [...m[4].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => x[1]);
          ziele.forEach((z, i) => { if (lo + i <= hi) map.set(lo + i, utf16(z)); });
        }
      }
    }
    return { map, bytes };
  }

  /** Text aus Formularfeldern (UTF-16 mit BOM oder PDFDocEncoding). */
  function textString(v) {
    if (!(v instanceof PStr)) return typeof v === 'string' ? v : '';
    const s = v.s;
    if (s.startsWith('\xfe\xff')) {
      let out = '';
      for (let i = 2; i + 1 < s.length; i += 2) out += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
      return out;
    }
    if (s.startsWith('\xef\xbb\xbf')) {
      return new TextDecoder('utf-8').decode(Uint8Array.from(s.slice(3), ch => ch.charCodeAt(0)));
    }
    return s;
  }

  // ---------- Schutz (Verschlüsselung mit leerem Passwort) ----------
  const Schutz = (() => {
    const PAD = Uint8Array.from([
      0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
      0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
    ]);
    const LEER = new Uint8Array(0);
    const zuBytes = str => Uint8Array.from(str, c => c.charCodeAt(0) & 0xff);
    const gleich = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };
    const passwortFehler = () => new LeseFehler(
      'Die PDF ist mit einem Passwort zum Öffnen geschützt. Solche PDFs werden nicht unterstützt. Bitte eine Fassung ohne Passwort verwenden.');

    /** Passwort-Hash für AES-256 (PDF 2.0, Revision 5 und 6). */
    function hash2B(pw, salt, udata, r) {
      let k = Krypto.sha256(Krypto.verbinden(pw, salt, udata));
      if (r === 5) return k;
      let e = new Uint8Array([0]);
      let i = 0;
      while (i < 64 || e[e.length - 1] > i - 32) {
        const eins = Krypto.verbinden(pw, k, udata);
        const k1 = new Uint8Array(eins.length * 64);
        for (let j = 0; j < 64; j++) k1.set(eins, j * eins.length);
        e = Krypto.aesCbcVer(k.subarray(0, 16), k.subarray(16, 32), k1);
        let summe = 0;
        for (let j = 0; j < 16; j++) summe += e[j];
        const rest = summe % 3;
        k = rest === 0 ? Krypto.sha256(e) : rest === 1 ? Krypto.sha384(e) : Krypto.sha512(e);
        i++;
      }
      return k.subarray(0, 32);
    }

    /** Gibt null zurück (nicht verschlüsselt) oder Funktionen zum Entschlüsseln. */
    function pruefen(s, objekte) {
      const treffer = [...s.matchAll(/\/Encrypt\s*(\d+\s+\d+\s+R|<<)/g)];
      if (!treffer.length) return null;
      const t = treffer[treffer.length - 1];
      let dict, num = -1;
      if (t[1] === '<<') dict = new Lexer(s, t.index + t[0].length - 2).wert();
      else { num = parseInt(t[1], 10); dict = objekte.has(num) ? objekte.get(num).wert : null; }
      if (!dict || typeof dict !== 'object') {
        throw new LeseFehler('Die PDF ist verschlüsselt, aber die Angaben dazu fehlen. Die Datei ist vielleicht beschädigt.');
      }
      if (dict.Filter !== 'Standard') {
        throw new LeseFehler('Die PDF nutzt eine besondere Verschlüsselung (z. B. mit Zertifikat) und kann nicht gelesen werden.');
      }
      const V = Number(dict.V) || 0, R = Number(dict.R) || 0;
      const O = zuBytes(dict.O instanceof PStr ? dict.O.s : '');
      const U = zuBytes(dict.U instanceof PStr ? dict.U.s : '');
      const metadaten = dict.EncryptMetadata !== false;

      const verfahren = name => {
        if (V < 4) return 'V2';
        if (!name || name === 'Identity') return 'Identity';
        const cf = dict.CF && dict.CF[name];
        return cf && cf.CFM ? cf.CFM : 'None';
      };
      const stmV = verfahren(dict.StmF), strV = verfahren(dict.StrF);

      let key;
      if (R >= 5) {
        if (!gleich(hash2B(LEER, U.subarray(32, 40), LEER, R), U, 32)) throw passwortFehler();
        const zwischen = hash2B(LEER, U.subarray(40, 48), LEER, R);
        key = Krypto.aesCbcEnt(zwischen, new Uint8Array(16), zuBytes(dict.UE instanceof PStr ? dict.UE.s : ''), true);
      } else {
        let id = LEER;
        const ids = [...s.matchAll(/\/ID\s*\[/g)];
        if (ids.length) {
          const arr = new Lexer(s, ids[ids.length - 1].index + 3).wert();
          if (Array.isArray(arr) && arr[0] instanceof PStr) id = zuBytes(arr[0].s);
        }
        const n = R === 2 ? 5 : (Number(dict.Length) || 40) / 8;
        const P = Number(dict.P) | 0;
        const pBytes = Uint8Array.from([P & 0xff, (P >> 8) & 0xff, (P >> 16) & 0xff, (P >>> 24) & 0xff]);
        let h = Krypto.md5(Krypto.verbinden(PAD, O.subarray(0, 32), pBytes, id,
          R >= 4 && !metadaten ? Uint8Array.from([255, 255, 255, 255]) : LEER));
        if (R >= 3) for (let i = 0; i < 50; i++) h = Krypto.md5(h.subarray(0, n));
        key = h.slice(0, n);
        let ok;
        if (R === 2) ok = gleich(Krypto.rc4(key, PAD), U, 32);
        else {
          let x = Krypto.rc4(key, Krypto.md5(Krypto.verbinden(PAD, id)));
          for (let i = 1; i <= 19; i++) x = Krypto.rc4(key.map(b => b ^ i), x);
          ok = gleich(x, U, 16);
        }
        if (!ok) throw passwortFehler();
      }

      const objSchluessel = (num, gen, aes) => {
        if (R >= 5) return key;
        const e = Krypto.verbinden(key,
          Uint8Array.from([num & 0xff, (num >> 8) & 0xff, (num >> 16) & 0xff, gen & 0xff, (gen >> 8) & 0xff]),
          aes ? Uint8Array.from([0x73, 0x41, 0x6c, 0x54]) : LEER);
        return Krypto.md5(e).slice(0, Math.min(key.length + 5, 16));
      };
      const ent = (art, daten, num, gen) => {
        if (art === 'V2') return Krypto.rc4(objSchluessel(num, gen, false), daten);
        if (art === 'AESV2' || art === 'AESV3') {
          if (daten.length < 32) return LEER;
          return Krypto.aesCbcEnt(objSchluessel(num, gen, true), daten.subarray(0, 16), daten.subarray(16));
        }
        return daten; // Identity / None
      };
      const strings = (wert, num, gen) => {
        const geh = v => {
          if (v instanceof PStr) v.s = bytesZuString(ent(strV, zuBytes(v.s), num, gen));
          else if (Array.isArray(v)) v.forEach(geh);
          else if (v && typeof v === 'object' && !(v instanceof Ref) && !(v instanceof Op)) for (const k in v) geh(v[k]);
        };
        geh(wert);
      };
      return { num, metadaten, stream: (d, num, gen) => ent(stmV, d, num, gen), strings };
    }

    return { pruefen };
  })();

  // ---------- Dokument ----------
  function lesen(bytes) {
    const s = bytesZuString(bytes);
    if (!s.slice(0, 1024).includes('%PDF')) throw new LeseFehler('Das ist keine gültige PDF-Datei.');

    const objekte = new Map();

    // 1. Alle Objekte "n g obj ... endobj" einsammeln
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = re.exec(s))) {
      const lx = new Lexer(s, re.lastIndex);
      let wert;
      try { wert = lx.wert(); } catch { continue; }
      let stream = null;
      lx.leer();
      if (s.startsWith('stream', lx.pos)) {
        let p = lx.pos + 6;
        if (s[p] === '\r') p++;
        if (s[p] === '\n') p++;
        const len = wert && typeof wert.Length === 'number' ? wert.Length : -1;
        let ende;
        if (len >= 0 && p + len <= s.length && /^\s*endstream/.test(s.substr(p + len, 20))) {
          ende = p + len;
        } else {
          ende = s.indexOf('endstream', p);
          if (ende < 0) ende = s.length;
          while (ende > p && (s[ende - 1] === '\n' || s[ende - 1] === '\r')) ende--;
        }
        stream = bytes.subarray(p, ende);
        re.lastIndex = ende;
      } else {
        re.lastIndex = Math.max(re.lastIndex, lx.pos);
      }
      objekte.set(+m[1], { wert, stream, gen: +m[2] });
    }

    // 1b. Geschützte PDF: mit leerem Passwort entschlüsseln (nur "Rechte-Schutz", kein Öffnen-Passwort)
    const schutz = Schutz.pruefen(s, objekte);
    if (schutz) {
      for (const [num, o] of objekte) {
        if (num === schutz.num) continue;
        if (o.wert && typeof o.wert === 'object') schutz.strings(o.wert, num, o.gen);
        if (o.stream && !(o.wert && o.wert.Type === 'XRef')) {
          if (o.wert && o.wert.Type === 'Metadata' && !schutz.metadaten) continue;
          try { o.stream = schutz.stream(o.stream, num, o.gen); } catch { /* Stream bleibt unlesbar */ }
        }
      }
    }

    const aufloesen = (v, tiefe = 0) => {
      while (v instanceof Ref && tiefe++ < 20) v = objekte.has(v.num) ? objekte.get(v.num).wert : null;
      return v;
    };
    const streamVon = v => (v instanceof Ref ? objekte.get(v.num) : null);

    function streamDaten(o) {
      let daten = o.stream;
      let filter = aufloesen(o.wert && o.wert.Filter);
      if (!filter) return daten;
      if (!Array.isArray(filter)) filter = [filter];
      for (const f of filter.map(x => aufloesen(x))) {
        if (f === 'FlateDecode' || f === 'Fl') daten = Zip.inflate(daten, true);
        else if (f === 'ASCIIHexDecode' || f === 'AHx') {
          const hex = bytesZuString(daten).replace(/>.*$/s, '').replace(/[^0-9a-fA-F]/g, '');
          daten = Uint8Array.from({ length: hex.length >> 1 }, (_, i) => parseInt(hex.substr(i * 2, 2), 16));
        } else throw new Error('Filter nicht unterstützt: ' + f);
      }
      return daten;
    }

    // 2. Objekte in Objekt-Streams (moderne PDFs) dazunehmen
    for (const o of [...objekte.values()]) {
      if (!o.stream || !o.wert || o.wert.Type !== 'ObjStm') continue;
      try {
        const ds = bytesZuString(streamDaten(o));
        const anzahl = aufloesen(o.wert.N), first = aufloesen(o.wert.First);
        const lx = new Lexer(ds, 0, false);
        const paare = [];
        for (let i = 0; i < anzahl; i++) paare.push([lx.wert(), lx.wert()]);
        for (const [nr, off] of paare) {
          if (typeof nr !== 'number' || objekte.has(nr)) continue;
          objekte.set(nr, { wert: new Lexer(ds, first + off).wert(), stream: null });
        }
      } catch { /* defekten Objekt-Stream überspringen */ }
    }

    // 3. Katalog und Seiten finden
    let katalog = null;
    const roots = [...s.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
    if (roots.length) katalog = aufloesen(new Ref(+roots[roots.length - 1][1]));
    if (!katalog || katalog.Type !== 'Catalog') {
      katalog = [...objekte.values()].map(o => o.wert).find(w => w && w.Type === 'Catalog') || null;
    }

    const seiten = [];
    function seitenSammeln(ref, res, tiefe) {
      const n = aufloesen(ref);
      if (!n || typeof n !== 'object' || tiefe > 50) return;
      const r = n.Resources !== undefined ? n.Resources : res;
      if (n.Type === 'Pages' || n.Kids) {
        for (const k of aufloesen(n.Kids) || []) seitenSammeln(k, r, tiefe + 1);
      } else {
        seiten.push({ dict: n, res: r, num: ref instanceof Ref ? ref.num : -1 });
      }
    }
    if (katalog) seitenSammeln(katalog.Pages, null, 0);
    if (!seiten.length) {
      for (const [num, o] of objekte) {
        if (o.wert && o.wert.Type === 'Page') seiten.push({ dict: o.wert, res: o.wert.Resources, num });
      }
    }
    if (!seiten.length) throw new LeseFehler('In der PDF wurden keine Seiten gefunden. Die Datei ist vielleicht beschädigt.');

    // 4. Schriften
    const schriftCache = new Map();
    function schrift(res, name) {
      const fonts = aufloesen(aufloesen(res) && aufloesen(res).Font);
      const ref = fonts ? fonts[name] : null;
      const key = ref instanceof Ref ? ref.num : null;
      if (key !== null && schriftCache.has(key)) return schriftCache.get(key);
      const info = schriftBauen(aufloesen(ref));
      if (key !== null) schriftCache.set(key, info);
      return info;
    }
    function schriftBauen(f) {
      const info = { bytes: 1, map: null, diff: null, symbol: false, breiten: null, erste: 0, standardBreite: 500 };
      if (!f || typeof f !== 'object') return info;
      const base = String(aufloesen(f.BaseFont) || '');
      info.symbol = /wingding|symbol|dingbat/i.test(base);
      info.fett = /bold|black|heavy|semibold|demi/i.test(base);
      if (f.Subtype === 'Type0') {
        info.bytes = 2;
        info.standardBreite = 1000;
        const nachfahre = aufloesen((aufloesen(f.DescendantFonts) || [])[0]);
        if (nachfahre) {
          if (typeof aufloesen(nachfahre.DW) === 'number') info.standardBreite = aufloesen(nachfahre.DW);
          const w = aufloesen(nachfahre.W);
          if (Array.isArray(w)) {
            info.cidBreiten = new Map();
            for (let i = 0; i < w.length;) {
              const a = aufloesen(w[i]), b = aufloesen(w[i + 1]);
              if (Array.isArray(b)) { b.forEach((x, k) => info.cidBreiten.set(a + k, aufloesen(x))); i += 2; }
              else { const wert = aufloesen(w[i + 2]); for (let c = a; c <= b && c - a < 65536; c++) info.cidBreiten.set(c, wert); i += 3; }
            }
          }
        }
      } else {
        const breiten = aufloesen(f.Widths);
        if (Array.isArray(breiten)) { info.breiten = breiten.map(x => aufloesen(x)); info.erste = aufloesen(f.FirstChar) || 0; }
      }
      const tu = streamVon(f.ToUnicode);
      if (tu && tu.stream) {
        try {
          const cm = cmapLesen(bytesZuString(streamDaten(tu)));
          info.map = cm.map;
          // Nur zusammengesetzte Schriften (Type0) haben mehrere Bytes pro Zeichen.
          // Einfache Schriften haben immer 1 Byte, auch wenn die Tabelle etwas anderes behauptet.
          if (cm.bytes && f.Subtype === 'Type0') info.bytes = cm.bytes;
        } catch { /* ohne ToUnicode weiter */ }
      }
      const enc = aufloesen(f.Encoding);
      if (enc && typeof enc === 'object' && !Array.isArray(enc)) {
        const diffs = aufloesen(enc.Differences);
        if (Array.isArray(diffs)) {
          info.diff = new Map();
          let code = 0;
          for (const d of diffs) {
            if (typeof d === 'number') code = d;
            else if (typeof d === 'string') info.diff.set(code++, glyphZeichen(d));
          }
        }
      }
      return info;
    }
    function breite(f, code) {
      if (f.cidBreiten) return f.cidBreiten.has(code) ? f.cidBreiten.get(code) : f.standardBreite;
      if (f.breiten) { const w = f.breiten[code - f.erste]; if (typeof w === 'number' && w > 0) return w; }
      return f.standardBreite;
    }
    /** Dekodiert einen Text-String. Gibt Text und Breite (in Textraum-Einheiten, ohne Schriftgröße) zurück. */
    function dekodieren(f, str, ts) {
      let text = '', w = 0;
      const n = f.bytes;
      for (let i = 0; i < str.length; i += n) {
        let code = str.charCodeAt(i);
        if (n === 2) code = (code << 8) | (str.charCodeAt(i + 1) || 0);
        let ch;
        if (f.map && f.map.has(code)) ch = f.map.get(code);
        else if (f.diff && f.diff.has(code)) ch = f.diff.get(code);
        else if (n === 2) ch = '';
        else if (f.symbol) ch = SYMBOL_BOX[code] || '';
        else ch = winAnsi(code);
        text += ch;
        w += (breite(f, code) / 1000) * ts.groesse + ts.Tc + (n === 1 && code === 32 ? ts.Tw : 0);
      }
      return { text, w: w * ts.Tz };
    }

    // 5. Inhalt einer Seite abspielen und Textstücke mit Position sammeln
    function abspielen(daten, res, ctmStart, stuecke, tiefe) {
      const lx = new Lexer(daten, 0, false);
      const ops = [];
      let ctm = ctmStart;
      const stapel = [];
      let tm = I, lm = I, font = schriftBauen(null), TL = 0;
      const ts = { groesse: 0, Tc: 0, Tw: 0, Tz: 1 };

      const zeige = (text, w) => {
        const M = mul(tm, ctm);
        const groesse = Math.abs(ts.groesse * Math.hypot(M[2], M[3])) || Math.abs(ts.groesse);
        tm = mul([1, 0, 0, 1, w, 0], tm);
        const M2 = mul(tm, ctm);
        if (text) stuecke.push({ x: M[4], y: M[5], ende: M2[4], groesse, text, fett: !!font.fett });
      };
      const naechsteZeile = () => { lm = mul([1, 0, 0, 1, 0, -TL], lm); tm = lm; };
      const zeigeString = v => {
        if (!(v instanceof PStr)) return;
        const r = dekodieren(font, v.s, ts);
        zeige(r.text, r.w);
      };

      for (;;) {
        const v = lx.wert();
        if (v === ENDE) break;
        if (!(v instanceof Op)) { ops.push(v); continue; }
        const a = ops;
        switch (v.op) {
          case 'q': stapel.push(ctm); break;
          case 'Q': if (stapel.length) ctm = stapel.pop(); break;
          case 'cm': if (a.length >= 6) ctm = mul(a.slice(-6), ctm); break;
          case 'BT': tm = lm = I; break;
          case 'Tf': font = schrift(res, a[a.length - 2]); ts.groesse = Number(a[a.length - 1]) || 0; break;
          case 'Tc': ts.Tc = Number(a[0]) || 0; break;
          case 'Tw': ts.Tw = Number(a[0]) || 0; break;
          case 'Tz': ts.Tz = (Number(a[0]) || 100) / 100; break;
          case 'TL': TL = Number(a[0]) || 0; break;
          case 'Td': lm = mul([1, 0, 0, 1, Number(a[0]) || 0, Number(a[1]) || 0], lm); tm = lm; break;
          case 'TD': TL = -(Number(a[1]) || 0); lm = mul([1, 0, 0, 1, Number(a[0]) || 0, Number(a[1]) || 0], lm); tm = lm; break;
          case 'Tm': if (a.length >= 6) { lm = tm = a.slice(-6).map(Number); } break;
          case 'T*': naechsteZeile(); break;
          case 'Tj': zeigeString(a[0]); break;
          case "'": naechsteZeile(); zeigeString(a[0]); break;
          case '"': ts.Tw = Number(a[0]) || 0; ts.Tc = Number(a[1]) || 0; naechsteZeile(); zeigeString(a[2]); break;
          case 'TJ': {
            if (!Array.isArray(a[0])) break;
            let text = '', w = 0;
            for (const t of a[0]) {
              if (t instanceof PStr) { const r = dekodieren(font, t.s, ts); text += r.text; w += r.w; }
              else if (typeof t === 'number') {
                if (t < -200 && text && !text.endsWith(' ')) text += ' ';
                w -= (t / 1000) * ts.groesse * ts.Tz;
              }
            }
            zeige(text, w);
            break;
          }
          case 'Do': {
            if (tiefe > 3) break;
            const xo = aufloesen(aufloesen(res) && aufloesen(res).XObject);
            const ref = xo ? xo[a[0]] : null;
            const o = streamVon(ref);
            if (o && o.stream && o.wert && o.wert.Subtype === 'Form') {
              try {
                const matrix = Array.isArray(o.wert.Matrix) ? o.wert.Matrix.map(Number) : I;
                abspielen(bytesZuString(streamDaten(o)), o.wert.Resources || res, mul(matrix, ctm), stuecke, tiefe + 1);
              } catch { /* XObject überspringen */ }
            }
            break;
          }
          case 'ID': {
            // Bilddaten im Inhalt überspringen
            const ende = /\sEI(?=[\s]|$)/g;
            ende.lastIndex = lx.pos;
            const t = ende.exec(lx.s);
            lx.pos = t ? t.index + t[0].length : lx.s.length;
            break;
          }
        }
        ops.length = 0;
      }
    }

    // 6. Seite für Seite: Textstücke -> Zeilen
    const alleZeilen = [];
    seiten.forEach((seite, index) => {
      const inhalt = aufloesen(seite.dict.Contents);
      const refs = Array.isArray(inhalt) ? inhalt : [seite.dict.Contents];
      let daten = '';
      for (const r of refs) {
        const o = streamVon(r);
        if (!o || !o.stream) continue;
        try { daten += bytesZuString(streamDaten(o)) + '\n'; } catch { /* Teil überspringen */ }
      }
      const stuecke = [];
      abspielen(daten, seite.res, I, stuecke, 0);
      for (const z of zeilenBauen(stuecke)) { z.seite = index; alleZeilen.push(z); }
    });

    // 7. Formularfelder einsortieren
    const felder = formularFelder(katalog, seiten, aufloesen);
    const zeileBei = p => {
      const mitte = (p.y1 + p.y2) / 2;
      return alleZeilen
        .filter(z => z.seite === p.seite && z.y >= p.y1 - 3 && z.y <= p.y2 + 3)
        .sort((a, b) => Math.abs(a.y - mitte) - Math.abs(b.y - mitte))[0] || null;
    };
    for (const f of felder) {
      // Optionsfelder: der Text rechts neben jedem Knopf ist die Option
      if (f.optionsWidgets && f.optionsWidgets.length > 1) {
        f.feld.optionen = f.optionsWidgets.map(w => {
          const z = zeileBei(w);
          const text = z && z.teile
            .filter(t => t.seg.kind === 'text' && t.x >= w.x - 2)
            .sort((a, b) => a.x - b.x)[0];
          if (!text) return w.wert;
          z.teile.splice(z.teile.indexOf(text), 1);
          return text.seg.text;
        }).filter(Boolean);
      }
      const z = zeileBei(f);
      if (z) z.teile.push({ x: f.x, seg: f.feld });
      else alleZeilen.push({ seite: f.seite, y: (f.y1 + f.y2) / 2, groesse: 0, fett: false, teile: [{ x: f.x, seg: f.feld }] });
    }
    for (let i = alleZeilen.length - 1; i >= 0; i--) if (!alleZeilen[i].teile.length) alleZeilen.splice(i, 1);
    alleZeilen.sort((a, b) => (a.seite - b.seite) || (b.y - a.y));
    for (const z of alleZeilen) z.teile.sort((a, b) => a.x - b.x);

    // 7b. Umbrochene Absätze wieder zu einem Absatz zusammenfügen
    const nurText = z => z.teile.length === 1 && z.teile[0].seg.kind === 'text';
    for (let i = alleZeilen.length - 1; i > 0; i--) {
      const v = alleZeilen[i - 1], z = alleZeilen[i];
      if (!nurText(v) || !nurText(z) || v.seite !== z.seite || v.fett || z.fett) continue;
      const tv = v.teile[0].seg.text;
      const abstand = v.y - z.y;
      if (Math.abs(v.groesse - z.groesse) < 0.6 && abstand > 0 && abstand <= z.groesse * 1.7 &&
          Math.abs(v.teile[0].x - z.teile[0].x) <= 3 && tv.length >= 40 && !/[:.!?]$/.test(tv)) {
        v.teile[0].seg.text = tv + ' ' + z.teile[0].seg.text;
        alleZeilen.splice(i, 1);
      }
    }

    // 8. Überschriften: deutlich größer als der normale Text
    const haeufigkeit = new Map();
    for (const z of alleZeilen) {
      const g = Math.round(z.groesse);
      const len = z.teile.reduce((n, t) => n + (t.seg.kind === 'text' ? t.seg.text.length : 0), 0);
      if (g > 0) haeufigkeit.set(g, (haeufigkeit.get(g) || 0) + len);
    }
    let grundGroesse = 0, max = -1;
    for (const [g, n] of haeufigkeit) if (n > max) { max = n; grundGroesse = g; }

    const zeilen = alleZeilen.map(z => {
      const segs = [];
      for (const t of z.teile) {
        const letzter = segs[segs.length - 1];
        if (t.seg.kind === 'text' && letzter && letzter.kind === 'text') letzter.text += ' ' + t.seg.text;
        else segs.push(t.seg.kind === 'text' ? { kind: 'text', text: t.seg.text } : t.seg);
      }
      const text = segs.filter(x => x.kind === 'text').map(x => x.text).join(' ').trim();
      // Überschrift: deutlich größer als normaler Text, oder ganz fett und kurz
      const ueberschrift = grundGroesse > 0 && text.length > 0 && segs.every(x => x.kind === 'text') && (
        (z.groesse >= grundGroesse * 1.2 && text.length <= 120) ||
        (z.fett && z.groesse >= grundGroesse * 0.9 && text.length <= 80));
      return { segs, ueberschrift };
    });

    const hatInhalt = zeilen.some(z => z.segs.some(x => x.kind === 'feld' || /[\p{L}\p{N}]/u.test(x.text)));
    if (!hatInhalt) {
      throw new LeseFehler('In der PDF wurde kein lesbarer Text gefunden. Wahrscheinlich ist sie gescannt (nur Bilder). Gescannte PDFs werden nicht unterstützt.');
    }
    return zeilen;
  }

  /** Fasst Textstücke mit gleicher Höhe (y) zu Zeilen zusammen. */
  function zeilenBauen(stuecke) {
    const laeufe = [];
    let lauf = null;
    for (const f of stuecke) {
      const tol = Math.max(1.5, f.groesse * 0.35);
      const abstand = lauf ? f.x - lauf.ende : 0;
      // Großer Abstand = neue Spalte (oft sitzt dort ein Feld) -> eigenes Textstück
      if (lauf && Math.abs(f.y - lauf.y) <= tol && f.x >= lauf.x - 1 && abstand <= f.groesse * 2) {
        if (abstand > f.groesse * 0.2 && !/\s$/.test(lauf.text) && !/^\s/.test(f.text)) lauf.text += ' ';
        lauf.text += f.text;
        lauf.ende = Math.max(lauf.ende, f.ende);
        lauf.groesse = Math.max(lauf.groesse, f.groesse);
        if (f.text.trim()) lauf.fett = lauf.fett && f.fett;
      } else {
        lauf = { x: f.x, y: f.y, ende: f.ende, groesse: f.groesse, text: f.text, fett: f.fett || !f.text.trim() };
        laeufe.push(lauf);
      }
    }
    laeufe.sort((a, b) => b.y - a.y);
    const zeilen = [];
    for (const l of laeufe) {
      if (!l.text.trim()) continue;
      const z = zeilen[zeilen.length - 1];
      const tol = Math.max(1.5, l.groesse * 0.35);
      const teil = { x: l.x, seg: { kind: 'text', text: l.text.replace(/\s+/g, ' ').trim() } };
      if (z && Math.abs(z.y - l.y) <= tol) {
        z.teile.push(teil);
        z.groesse = Math.max(z.groesse, l.groesse);
        z.fett = z.fett && l.fett;
      } else zeilen.push({ y: l.y, groesse: l.groesse, fett: l.fett, teile: [teil] });
    }
    return zeilen;
  }

  /** Echte Formularfelder (AcroForm) mit Seite und Position. */
  function formularFelder(katalog, seiten, aufloesen) {
    const acro = katalog && aufloesen(katalog.AcroForm);
    if (!acro) return [];
    const seiteNachRef = new Map(), seiteNachAnnot = new Map();
    seiten.forEach((s, i) => {
      seiteNachRef.set(s.num, i);
      for (const a of aufloesen(s.dict.Annots) || []) if (a instanceof Ref) seiteNachAnnot.set(a.num, i);
    });

    const ergebnis = [];
    const gesehen = new Set();
    function geh(ref, eltern, tiefe) {
      if (ref instanceof Ref) { if (gesehen.has(ref.num)) return; gesehen.add(ref.num); }
      const n = aufloesen(ref);
      if (!n || typeof n !== 'object' || tiefe > 20) return;
      const teil = n.T !== undefined ? textString(aufloesen(n.T)) : null;
      const name = teil ? (eltern.name ? eltern.name + '.' + teil : teil) : eltern.name;
      const ft = n.FT !== undefined ? aufloesen(n.FT) : eltern.ft;
      const ff = n.Ff !== undefined ? aufloesen(n.Ff) : eltern.ff;
      const tu = n.TU !== undefined ? textString(aufloesen(n.TU)) : eltern.tu;
      const kids = aufloesen(n.Kids) || [];
      const feldKids = kids.filter(k => { const kn = aufloesen(k); return kn && kn.T !== undefined; });
      if (feldKids.length) { for (const k of feldKids) geh(k, { name, ft, ff, tu }, tiefe + 1); return; }

      const widgets = kids.length ? kids : [ref];
      // Position jedes Widgets (bei Optionsfeldern gibt es mehrere: eins pro Option)
      const positionen = [];
      for (const w of widgets) {
        const wn = aufloesen(w);
        const rect = wn && aufloesen(wn.Rect);
        if (!Array.isArray(rect) || rect.length !== 4) continue;
        const r = rect.map(x => Number(aufloesen(x)));
        let seite = wn.P instanceof Ref ? seiteNachRef.get(wn.P.num) : undefined;
        if (seite === undefined && w instanceof Ref) seite = seiteNachAnnot.get(w.num);
        const ap = aufloesen(wn.AP), normal = ap && aufloesen(ap.N);
        const wert = normal && typeof normal === 'object' ? Object.keys(normal).find(k => k !== 'Off') : undefined;
        positionen.push({ seite: seite === undefined ? 1e9 : seite, x: Math.min(r[0], r[2]), y1: Math.min(r[1], r[3]), y2: Math.max(r[1], r[3]), wert });
      }
      const pos = positionen[0] || { seite: 1e9, x: 0, y1: 0, y2: 0 };

      const flags = Number(ff) || 0;
      let typ, optionen = [];
      if (ft === 'Tx') typ = flags & 4096 ? 'textbereich' : 'textfeld';
      else if (ft === 'Btn') {
        if (flags & 65536) return; // Schaltfläche
        if (flags & 32768) {
          typ = 'radio'; // Optionsfelder (Radio-Buttons)
          for (const w of widgets) {
            const ap = aufloesen(aufloesen(w) && aufloesen(w).AP);
            const normal = ap && aufloesen(ap.N);
            if (normal && typeof normal === 'object') for (const k of Object.keys(normal)) if (k !== 'Off' && !optionen.includes(k)) optionen.push(k);
          }
        } else typ = 'checkbox';
      } else if (ft === 'Ch') {
        typ = 'auswahl';
        for (const o of aufloesen(n.Opt) || []) {
          const v = aufloesen(o);
          optionen.push(Array.isArray(v) ? textString(aufloesen(v[1])) : textString(v));
        }
      } else return; // Unterschrift oder unbekannt

      ergebnis.push({
        seite: pos.seite, x: pos.x, y1: pos.y1, y2: pos.y2,
        optionsWidgets: typ === 'radio' ? positionen : null,
        feld: { kind: 'feld', typ, name: name || '', label: tu || '', optionen: optionen.filter(Boolean) },
      });
    }
    for (const f of aufloesen(acro.Fields) || []) geh(f, { name: '', ft: undefined, ff: 0, tu: '' }, 0);
    return ergebnis;
  }

  return { lesen };
})();
