'use strict';
/*
 * Rechenverfahren zum Entschlüsseln geschützter PDFs (ohne Bibliotheken):
 * MD5, RC4, SHA-256, SHA-384, SHA-512, AES (128 und 256 Bit, CBC).
 * Wird nur für PDFs gebraucht, die ohne Passwort öffnen, aber "Rechte-Schutz" haben.
 */
const Krypto = (() => {
  // ---------- Hilfen ----------
  function verbinden(...teile) {
    const out = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
    let p = 0;
    for (const t of teile) { out.set(t, p); p += t.length; }
    return out;
  }

  // Konstanten aus Wurzeln der Primzahlen berechnen (statt lange Tabellen abzutippen)
  function primzahlen(n) {
    const p = [];
    for (let k = 2; p.length < n; k++) if (p.every(q => k % q)) p.push(k);
    return p;
  }
  function iwurzel(n, grad) {
    // ganzzahlige Wurzel per Newton-Verfahren (BigInt)
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / grad) + 1);
    const g = BigInt(grad);
    for (;;) {
      const y = ((g - 1n) * x + n / x ** (g - 1n)) / g;
      if (y >= x) return x;
      x = y;
    }
  }
  const PRIM = primzahlen(80);
  const bruch = (p, grad, bits) => iwurzel(BigInt(p) << BigInt(bits * grad), grad) & ((1n << BigInt(bits)) - 1n);

  // ---------- SHA-256 ----------
  const K256 = Uint32Array.from(PRIM.slice(0, 64), p => Number(bruch(p, 3, 32)));
  const H256 = Uint32Array.from(PRIM.slice(0, 8), p => Number(bruch(p, 2, 32)));

  function polstern(daten, block, laengeBytes) {
    const len = daten.length;
    let gesamt = len + 1 + laengeBytes;
    gesamt += (block - (gesamt % block)) % block;
    const m = new Uint8Array(gesamt);
    m.set(daten);
    m[len] = 0x80;
    const bits = BigInt(len) * 8n;
    for (let i = 0; i < 8; i++) m[gesamt - 1 - i] = Number((bits >> BigInt(8 * i)) & 0xffn);
    return m;
  }

  function sha256(daten) {
    const m = polstern(daten, 64, 8);
    const h = H256.slice();
    const w = new Uint32Array(64);
    const ror = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < m.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
        const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    const out = new Uint8Array(32);
    h.forEach((x, i) => { out[4 * i] = x >>> 24; out[4 * i + 1] = x >>> 16; out[4 * i + 2] = x >>> 8; out[4 * i + 3] = x; });
    return out;
  }

  // ---------- SHA-512 / SHA-384 (mit BigInt) ----------
  const M64 = (1n << 64n) - 1n;
  const K512 = PRIM.slice(0, 80).map(p => bruch(p, 3, 64));
  const H512 = PRIM.slice(0, 8).map(p => bruch(p, 2, 64));
  const H384 = PRIM.slice(8, 16).map(p => bruch(p, 2, 64));

  function sha512(daten, als384 = false) {
    const m = polstern(daten, 128, 16);
    const h = (als384 ? H384 : H512).slice();
    const ror = (x, n) => ((x >> n) | (x << (64n - n))) & M64;
    const w = new Array(80);
    for (let o = 0; o < m.length; o += 128) {
      for (let i = 0; i < 16; i++) {
        let x = 0n;
        for (let k = 0; k < 8; k++) x = (x << 8n) | BigInt(m[o + 8 * i + k]);
        w[i] = x;
      }
      for (let i = 16; i < 80; i++) {
        const s0 = ror(w[i - 15], 1n) ^ ror(w[i - 15], 8n) ^ (w[i - 15] >> 7n);
        const s1 = ror(w[i - 2], 19n) ^ ror(w[i - 2], 61n) ^ (w[i - 2] >> 6n);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M64;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 80; i++) {
        const t1 = (hh + (ror(e, 14n) ^ ror(e, 18n) ^ ror(e, 41n)) + ((e & f) ^ (~e & M64 & g)) + K512[i] + w[i]) & M64;
        const t2 = ((ror(a, 28n) ^ ror(a, 34n) ^ ror(a, 39n)) + ((a & b) ^ (a & c) ^ (b & c))) & M64;
        hh = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
      }
      [a, b, c, d, e, f, g, hh].forEach((x, i) => { h[i] = (h[i] + x) & M64; });
    }
    const out = new Uint8Array(64);
    h.forEach((x, i) => { for (let k = 0; k < 8; k++) out[8 * i + k] = Number((x >> BigInt(56 - 8 * k)) & 0xffn); });
    return als384 ? out.slice(0, 48) : out;
  }

  // ---------- MD5 ----------
  const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const MD5_K = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));
  function md5(daten) {
    const len = daten.length;
    let gesamt = len + 9;
    gesamt += (64 - (gesamt % 64)) % 64;
    const m = new Uint8Array(gesamt);
    m.set(daten);
    m[len] = 0x80;
    const bits = len * 8;
    for (let i = 0; i < 4; i++) m[gesamt - 8 + i] = (bits >>> (8 * i)) & 0xff;
    m[gesamt - 4] = Math.floor(len / 2 ** 29) & 0xff;
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const w = new Uint32Array(16);
    for (let o = 0; o < gesamt; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = m[o + 4 * i] | (m[o + 4 * i + 1] << 8) | (m[o + 4 * i + 2] << 16) | (m[o + 4 * i + 3] << 24);
      let a = a0, b = b0, c = c0, d = d0;
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const s = MD5_S[(i >> 4) * 4 + (i % 4)];
        const x = (a + f + MD5_K[i] + w[g]) | 0;
        a = d; d = c; c = b;
        b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      }
      a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
    }
    const out = new Uint8Array(16);
    [a0, b0, c0, d0].forEach((x, i) => { for (let k = 0; k < 4; k++) out[4 * i + k] = (x >>> (8 * k)) & 0xff; });
    return out;
  }

  // ---------- RC4 ----------
  function rc4(schluessel, daten) {
    const s = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (let i = 0, j = 0; i < 256; i++) {
      j = (j + s[i] + schluessel[i % schluessel.length]) & 0xff;
      [s[i], s[j]] = [s[j], s[i]];
    }
    const out = new Uint8Array(daten.length);
    for (let n = 0, i = 0, j = 0; n < daten.length; n++) {
      i = (i + 1) & 0xff;
      j = (j + s[i]) & 0xff;
      [s[i], s[j]] = [s[j], s[i]];
      out[n] = daten[n] ^ s[(s[i] + s[j]) & 0xff];
    }
    return out;
  }

  // ---------- AES ----------
  const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
  (() => {
    const rotl = (x, s) => ((x << s) | (x >>> (8 - s))) & 0xff;
    let p = 1, q = 1;
    do {
      p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      SBOX[p] = q ^ rotl(q, 1) ^ rotl(q, 2) ^ rotl(q, 3) ^ rotl(q, 4) ^ 0x63;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) INV[SBOX[i]] = i;
  })();
  const xtime = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
  function gmul(a, b) {
    let r = 0;
    while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
    return r;
  }
  const MUL = {};
  for (const f of [2, 3, 9, 11, 13, 14]) MUL[f] = Uint8Array.from({ length: 256 }, (_, i) => gmul(i, f));

  function schluesselPlan(key) {
    const nk = key.length / 4, nr = nk + 6, gesamt = 4 * (nr + 1);
    const w = new Uint8Array(gesamt * 4);
    w.set(key);
    let rcon = 1;
    for (let i = nk; i < gesamt; i++) {
      let t = w.slice((i - 1) * 4, i * 4);
      if (i % nk === 0) {
        t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
        rcon = xtime(rcon);
      } else if (nk > 6 && i % nk === 4) {
        t = t.map(b => SBOX[b]);
      }
      for (let j = 0; j < 4; j++) w[i * 4 + j] = w[(i - nk) * 4 + j] ^ t[j];
    }
    return { w, nr };
  }

  function blockVer(s, { w, nr }) {
    const t = new Uint8Array(16);
    for (let i = 0; i < 16; i++) s[i] ^= w[i];
    for (let r = 1; r <= nr; r++) {
      for (let c = 0; c < 4; c++) for (let z = 0; z < 4; z++) t[c * 4 + z] = SBOX[s[((c + z) % 4) * 4 + z]];
      if (r < nr) {
        for (let c = 0; c < 4; c++) {
          const a0 = t[c * 4], a1 = t[c * 4 + 1], a2 = t[c * 4 + 2], a3 = t[c * 4 + 3];
          s[c * 4] = MUL[2][a0] ^ MUL[3][a1] ^ a2 ^ a3;
          s[c * 4 + 1] = a0 ^ MUL[2][a1] ^ MUL[3][a2] ^ a3;
          s[c * 4 + 2] = a0 ^ a1 ^ MUL[2][a2] ^ MUL[3][a3];
          s[c * 4 + 3] = MUL[3][a0] ^ a1 ^ a2 ^ MUL[2][a3];
        }
      } else s.set(t);
      for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
    }
  }

  function blockEnt(s, { w, nr }) {
    const t = new Uint8Array(16);
    for (let i = 0; i < 16; i++) s[i] ^= w[nr * 16 + i];
    for (let r = nr - 1; r >= 0; r--) {
      for (let c = 0; c < 4; c++) for (let z = 0; z < 4; z++) t[((c + z) % 4) * 4 + z] = INV[s[c * 4 + z]];
      for (let i = 0; i < 16; i++) t[i] ^= w[r * 16 + i];
      if (r > 0) {
        for (let c = 0; c < 4; c++) {
          const a0 = t[c * 4], a1 = t[c * 4 + 1], a2 = t[c * 4 + 2], a3 = t[c * 4 + 3];
          s[c * 4] = MUL[14][a0] ^ MUL[11][a1] ^ MUL[13][a2] ^ MUL[9][a3];
          s[c * 4 + 1] = MUL[9][a0] ^ MUL[14][a1] ^ MUL[11][a2] ^ MUL[13][a3];
          s[c * 4 + 2] = MUL[13][a0] ^ MUL[9][a1] ^ MUL[14][a2] ^ MUL[11][a3];
          s[c * 4 + 3] = MUL[11][a0] ^ MUL[13][a1] ^ MUL[9][a2] ^ MUL[14][a3];
        }
      } else s.set(t);
    }
  }

  /** AES-CBC verschlüsseln, ohne Auffüllen (Länge muss ein Vielfaches von 16 sein). */
  function aesCbcVer(key, iv, daten) {
    const plan = schluesselPlan(key);
    const out = new Uint8Array(daten.length);
    let vorher = iv;
    for (let o = 0; o + 16 <= daten.length; o += 16) {
      const s = new Uint8Array(16);
      for (let i = 0; i < 16; i++) s[i] = daten[o + i] ^ vorher[i];
      blockVer(s, plan);
      out.set(s, o);
      vorher = s;
    }
    return out;
  }

  /** AES-CBC entschlüsseln. Auffüllung wird nur entfernt, wenn ohneAuffuellung = false. */
  function aesCbcEnt(key, iv, daten, ohneAuffuellung = false) {
    const plan = schluesselPlan(key);
    const laenge = daten.length - (daten.length % 16);
    const out = new Uint8Array(laenge);
    let vorher = iv;
    for (let o = 0; o < laenge; o += 16) {
      const block = daten.subarray(o, o + 16);
      const s = Uint8Array.from(block); // echte Kopie (Buffer.slice wäre nur eine Ansicht)
      blockEnt(s, plan);
      for (let i = 0; i < 16; i++) out[o + i] = s[i] ^ vorher[i];
      vorher = block;
    }
    if (ohneAuffuellung || !laenge) return out;
    const pad = out[laenge - 1];
    return pad >= 1 && pad <= 16 ? out.subarray(0, laenge - pad) : out;
  }

  return { md5, rc4, sha256, sha384: d => sha512(d, true), sha512: d => sha512(d), aesCbcVer, aesCbcEnt, verbinden };
})();
