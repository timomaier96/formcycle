'use strict';
/*
 * ZIP lesen und schreiben, Deflate entpacken.
 * Ohne Bibliotheken. Der Entpacker folgt dem Aufbau von "puff" (zlib).
 */
const Zip = (() => {
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function baum(laengen) {
    const count = new Uint16Array(16);
    for (const l of laengen) count[l]++;
    count[0] = 0;
    const offs = new Uint16Array(16);
    for (let i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
    const symbol = new Uint16Array(laengen.length);
    for (let s = 0; s < laengen.length; s++) if (laengen[s]) symbol[offs[laengen[s]]++] = s;
    return { count, symbol };
  }

  let fest = null;
  function festeBaeume() {
    if (!fest) {
      const l = new Uint8Array(288);
      l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
      fest = { l: baum(l), d: baum(new Uint8Array(30).fill(5)) };
    }
    return fest;
  }

  /**
   * Entpackt rohe Deflate-Daten ab Position start.
   * tolerant: Bei kaputtem Ende wird zurückgegeben, was bis dahin entpackt wurde.
   */
  function inflateRaw(data, start = 0, tolerant = false) {
    let pos = start, bitbuf = 0, bitcnt = 0;
    let out = new Uint8Array(Math.max(1024, (data.length - start) * 4));
    let olen = 0;

    function platz(n) {
      if (olen + n <= out.length) return;
      let groesse = out.length * 2;
      while (groesse < olen + n) groesse *= 2;
      const neu = new Uint8Array(groesse);
      neu.set(out.subarray(0, olen));
      out = neu;
    }
    function bits(n) {
      while (bitcnt < n) {
        if (pos >= data.length) throw new Error('Unerwartetes Datenende');
        bitbuf |= data[pos++] << bitcnt;
        bitcnt += 8;
      }
      const v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return v;
    }
    function dekodiere(h) {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bits(1);
        const c = h.count[len];
        if (code - c < first) return h.symbol[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error('Ungültiger Huffman-Code');
    }
    function codes(lc, dc) {
      for (;;) {
        let sym = dekodiere(lc);
        if (sym < 256) { platz(1); out[olen++] = sym; }
        else if (sym === 256) return;
        else {
          sym -= 257;
          if (sym >= 29) throw new Error('Ungültige Länge');
          const len = LBASE[sym] + bits(LEXT[sym]);
          const ds = dekodiere(dc);
          if (ds >= 30) throw new Error('Ungültiger Abstand');
          const dist = DBASE[ds] + bits(DEXT[ds]);
          if (dist > olen) throw new Error('Abstand zu groß');
          platz(len);
          for (let i = 0; i < len; i++) { out[olen] = out[olen - dist]; olen++; }
        }
      }
    }

    try {
      let letzter;
      do {
        letzter = bits(1);
        const typ = bits(2);
        if (typ === 0) {
          bitbuf = 0; bitcnt = 0;
          if (pos + 4 > data.length) throw new Error('Unerwartetes Datenende');
          const len = data[pos] | (data[pos + 1] << 8);
          pos += 4;
          if (pos + len > data.length) throw new Error('Unerwartetes Datenende');
          platz(len);
          out.set(data.subarray(pos, pos + len), olen);
          olen += len; pos += len;
        } else if (typ === 1) {
          const f = festeBaeume();
          codes(f.l, f.d);
        } else if (typ === 2) {
          const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
          const cl = new Uint8Array(19);
          for (let i = 0; i < ncode; i++) cl[ORDER[i]] = bits(3);
          const clBaum = baum(cl);
          const l = new Uint8Array(nlen + ndist);
          let i = 0;
          while (i < nlen + ndist) {
            const sym = dekodiere(clBaum);
            if (sym < 16) { l[i++] = sym; continue; }
            let wert = 0, rep;
            if (sym === 16) {
              if (i === 0) throw new Error('Ungültige Wiederholung');
              wert = l[i - 1]; rep = 3 + bits(2);
            } else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            if (i + rep > nlen + ndist) throw new Error('Zu viele Längen');
            while (rep--) l[i++] = wert;
          }
          codes(baum(l.subarray(0, nlen)), baum(l.subarray(nlen)));
        } else {
          throw new Error('Ungültiger Blocktyp');
        }
      } while (!letzter);
    } catch (e) {
      if (!tolerant || olen === 0) throw e;
    }
    return out.slice(0, olen);
  }

  /** Entpackt zlib-Daten (mit 2-Byte-Kopf) oder rohe Deflate-Daten. */
  function inflate(data, tolerant = false) {
    const zlib = data.length >= 2 && (data[0] & 0x0f) === 8 && ((data[0] << 8) | data[1]) % 31 === 0;
    return inflateRaw(data, zlib ? 2 : 0, tolerant);
  }

  const u16 = (b, p) => b[p] | (b[p + 1] << 8);
  const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;

  /** Liest eine ZIP-Datei. Gibt eine Map zurück: Dateiname -> Funktion, die die Bytes liefert. */
  function lesen(bytes) {
    let eocd = -1;
    for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
      if (u32(bytes, p) === 0x06054b50) { eocd = p; break; }
    }
    if (eocd < 0) throw new LeseFehler('Die Datei ist beschädigt oder keine gültige Word-Datei.');
    const anzahl = u16(bytes, eocd + 10);
    let p = u32(bytes, eocd + 16);
    const eintraege = new Map();
    const utf8 = new TextDecoder('utf-8');
    for (let n = 0; n < anzahl; n++) {
      if (u32(bytes, p) !== 0x02014b50) break;
      const methode = u16(bytes, p + 10);
      const csize = u32(bytes, p + 20);
      const nlen = u16(bytes, p + 28), elen = u16(bytes, p + 30), klen = u16(bytes, p + 32);
      const lokal = u32(bytes, p + 42);
      const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + klen;
      eintraege.set(name, () => {
        const start = lokal + 30 + u16(bytes, lokal + 26) + u16(bytes, lokal + 28);
        const roh = bytes.subarray(start, start + csize);
        if (methode === 0) return roh;
        if (methode === 8) return inflateRaw(roh);
        throw new LeseFehler('Die Word-Datei nutzt ein unbekanntes Packverfahren.');
      });
    }
    return eintraege;
  }

  let crcTabelle = null;
  function crc32(daten) {
    if (!crcTabelle) {
      crcTabelle = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTabelle[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < daten.length; i++) crc = crcTabelle[(crc ^ daten[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  /** Baut eine ZIP-Datei (ungepackt) aus [{name, daten: Uint8Array}]. */
  function schreiben(dateien) {
    const jetzt = new Date();
    const zeit = (jetzt.getHours() << 11) | (jetzt.getMinutes() << 5) | (jetzt.getSeconds() >> 1);
    const datum = ((jetzt.getFullYear() - 1980) << 9) | ((jetzt.getMonth() + 1) << 5) | jetzt.getDate();
    const enc = new TextEncoder();
    const teile = [], zentral = [];
    let offset = 0;

    for (const d of dateien) {
      const name = enc.encode(d.name);
      const crc = crc32(d.daten);
      const kopf = new DataView(new ArrayBuffer(30));
      kopf.setUint32(0, 0x04034b50, true);
      kopf.setUint16(4, 20, true);
      kopf.setUint16(6, 0x0800, true); // Namen in UTF-8
      kopf.setUint16(8, 0, true);      // ungepackt
      kopf.setUint16(10, zeit, true);
      kopf.setUint16(12, datum, true);
      kopf.setUint32(14, crc, true);
      kopf.setUint32(18, d.daten.length, true);
      kopf.setUint32(22, d.daten.length, true);
      kopf.setUint16(26, name.length, true);
      kopf.setUint16(28, 0, true);
      teile.push(new Uint8Array(kopf.buffer), name, d.daten);

      const z = new DataView(new ArrayBuffer(46));
      z.setUint32(0, 0x02014b50, true);
      z.setUint16(4, 20, true);
      z.setUint16(6, 20, true);
      z.setUint16(8, 0x0800, true);
      z.setUint16(10, 0, true);
      z.setUint16(12, zeit, true);
      z.setUint16(14, datum, true);
      z.setUint32(16, crc, true);
      z.setUint32(20, d.daten.length, true);
      z.setUint32(24, d.daten.length, true);
      z.setUint16(28, name.length, true);
      z.setUint32(42, offset, true);
      zentral.push(new Uint8Array(z.buffer), name);
      offset += 30 + name.length + d.daten.length;
    }

    const zentralGroesse = zentral.reduce((s, t) => s + t.length, 0);
    const ende = new DataView(new ArrayBuffer(22));
    ende.setUint32(0, 0x06054b50, true);
    ende.setUint16(8, dateien.length, true);
    ende.setUint16(10, dateien.length, true);
    ende.setUint32(12, zentralGroesse, true);
    ende.setUint32(16, offset, true);

    const alle = [...teile, ...zentral, new Uint8Array(ende.buffer)];
    const ergebnis = new Uint8Array(alle.reduce((s, t) => s + t.length, 0));
    let p = 0;
    for (const t of alle) { ergebnis.set(t, p); p += t.length; }
    return ergebnis;
  }

  return { inflate, inflateRaw, lesen, schreiben, crc32 };
})();
