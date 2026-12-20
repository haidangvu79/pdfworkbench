// Mã hoá PDF theo chuẩn ISO 32000-1 (Standard Security Handler V=4, R=4, AES-128-CBC / AESV2).
// Chạy 100% trên máy, không phụ thuộc Web Crypto Secure Context (dùng được cả trên file:// lẫn PWA).
// Tương thích với Adobe Reader, macOS Preview, Chrome, Firefox, iOS Files và pdf.js.
import { PDFDocument, PDFName, PDFNumber, PDFDict, PDFArray, PDFString, PDFHexString, PDFStream, PDFRawStream } from 'pdf-lib';

const PAD = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

// ---------- MD5 (RFC 1321) ----------
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function md5(input) {
  const n = input.length;
  const padLen = ((n + 8) >>> 6) * 64 + 64;
  const buf = new Uint8Array(padLen);
  buf.set(input);
  buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  const bitLen = n * 8;
  dv.setUint32(padLen - 8, bitLen >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padLen; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      const s = MD5_S[i];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16), odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true); odv.setUint32(4, b0, true); odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
  return out;
}

// ---------- RC4 (chỉ dùng cho thuật toán tạo /O và /U của R=4) ----------
function rc4(key, data) {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
  }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

// ---------- AES-128-CBC (FIPS 197, PKCS#7 padding) ----------
const SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);
const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];
const xtime = a => ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff;

function expandKey128(key) {
  const rk = new Uint8Array(176);
  rk.set(key);
  for (let i = 16, r = 0; i < 176; i += 4) {
    let t0 = rk[i - 4], t1 = rk[i - 3], t2 = rk[i - 2], t3 = rk[i - 1];
    if ((i & 15) === 0) {
      const tmp = t0;
      t0 = SBOX[t1] ^ RCON[r++]; t1 = SBOX[t2]; t2 = SBOX[t3]; t3 = SBOX[tmp];
    }
    rk[i] = rk[i - 16] ^ t0; rk[i + 1] = rk[i - 15] ^ t1; rk[i + 2] = rk[i - 14] ^ t2; rk[i + 3] = rk[i - 13] ^ t3;
  }
  return rk;
}

function aes128Block(s, rk) {
  for (let i = 0; i < 16; i++) s[i] ^= rk[i];
  for (let round = 1; round <= 10; round++) {
    // SubBytes + ShiftRows
    const b0 = SBOX[s[0]], b1 = SBOX[s[5]], b2 = SBOX[s[10]], b3 = SBOX[s[15]];
    const b4 = SBOX[s[4]], b5 = SBOX[s[9]], b6 = SBOX[s[14]], b7 = SBOX[s[3]];
    const b8 = SBOX[s[8]], b9 = SBOX[s[13]], b10 = SBOX[s[2]], b11 = SBOX[s[7]];
    const b12 = SBOX[s[12]], b13 = SBOX[s[1]], b14 = SBOX[s[6]], b15 = SBOX[s[11]];
    s[0] = b0; s[1] = b1; s[2] = b2; s[3] = b3;
    s[4] = b4; s[5] = b5; s[6] = b6; s[7] = b7;
    s[8] = b8; s[9] = b9; s[10] = b10; s[11] = b11;
    s[12] = b12; s[13] = b13; s[14] = b14; s[15] = b15;
    if (round < 10) {
      // MixColumns
      for (let c = 0; c < 16; c += 4) {
        const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
        const t = a0 ^ a1 ^ a2 ^ a3;
        s[c] ^= t ^ xtime(a0 ^ a1);
        s[c + 1] ^= t ^ xtime(a1 ^ a2);
        s[c + 2] ^= t ^ xtime(a2 ^ a3);
        s[c + 3] ^= t ^ xtime(a3 ^ a0);
      }
    }
    const off = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
  }
}

function aes128CbcEncrypt(key, data) {
  const rk = expandKey128(key);
  const iv = new Uint8Array(16);
  crypto.getRandomValues(iv);
  const pad = 16 - (data.length % 16);
  const total = data.length + pad;
  const out = new Uint8Array(16 + total);
  out.set(iv, 0);
  const block = new Uint8Array(16);
  let prev = iv;
  for (let off = 0; off < total; off += 16) {
    for (let i = 0; i < 16; i++) {
      const idx = off + i;
      block[i] = (idx < data.length ? data[idx] : pad) ^ prev[i];
    }
    aes128Block(block, rk);
    out.set(block, 16 + off);
    prev = out.subarray(16 + off, 32 + off);
  }
  return out;
}

// ---------- Thuật toán chuẩn PDF V=4 R=4 ----------
function padPassword(str) {
  const bytes = [];
  for (const ch of String(str || '')) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xff) bytes.push(cp);
    else bytes.push(...new TextEncoder().encode(ch));
    if (bytes.length >= 32) break;
  }
  const out = new Uint8Array(32);
  const len = Math.min(bytes.length, 32);
  for (let i = 0; i < len; i++) out[i] = bytes[i];
  out.set(PAD.subarray(0, 32 - len), len);
  return out;
}

function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

function concat(...arrays) {
  const total = arrays.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

function computeO(userPwd, ownerPwd) {
  let h = md5(padPassword(ownerPwd || userPwd));
  for (let i = 0; i < 50; i++) h = md5(h);
  let data = padPassword(userPwd);
  const k = new Uint8Array(16);
  for (let iter = 0; iter < 20; iter++) {
    for (let j = 0; j < 16; j++) k[j] = h[j] ^ iter;
    data = rc4(k, data);
  }
  return data;
}

function computeFileKey(userPwd, O, P, id0) {
  const pBytes = new Uint8Array(4);
  new DataView(pBytes.buffer).setInt32(0, P, true);
  let h = md5(concat(padPassword(userPwd), O, pBytes, id0));
  for (let i = 0; i < 50; i++) h = md5(h);
  return h;
}

function computeU(fileKey, id0) {
  let data = md5(concat(PAD, id0));
  const k = new Uint8Array(16);
  for (let iter = 0; iter < 20; iter++) {
    for (let j = 0; j < 16; j++) k[j] = fileKey[j] ^ iter;
    data = rc4(k, data);
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return concat(data, salt);
}

function objectKey(fileKey, objNum, genNum) {
  const input = new Uint8Array(25);
  input.set(fileKey, 0);
  input[16] = objNum & 0xff;
  input[17] = (objNum >>> 8) & 0xff;
  input[18] = (objNum >>> 16) & 0xff;
  input[19] = genNum & 0xff;
  input[20] = (genNum >>> 8) & 0xff;
  // "sAlT" bắt buộc cho AES theo ISO 32000-1 §7.6.2
  input[21] = 0x73; input[22] = 0x41; input[23] = 0x6c; input[24] = 0x54;
  return md5(input);
}

function encryptObject(obj, key) {
  if (obj instanceof PDFString) return PDFHexString.of(toHex(aes128CbcEncrypt(key, obj.asBytes())));
  if (obj instanceof PDFHexString) return PDFHexString.of(toHex(aes128CbcEncrypt(key, obj.asBytes())));
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i), nv = encryptObject(v, key);
      if (nv !== v) obj.set(i, nv);
    }
    return obj;
  }
  if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) {
      const nv = encryptObject(v, key);
      if (nv !== v) obj.set(k, nv);
    }
    return obj;
  }
  if (obj instanceof PDFStream) {
    encryptObject(obj.dict, key);
    const raw = obj instanceof PDFRawStream ? obj.contents : obj.getContents();
    const enc = aes128CbcEncrypt(key, raw);
    if (obj instanceof PDFRawStream) {
      obj.contents = enc;
      obj.dict.set(PDFName.of('Length'), PDFNumber.of(enc.length));
      return obj;
    }
    obj.dict.set(PDFName.of('Length'), PDFNumber.of(enc.length));
    return PDFRawStream.of(obj.dict, enc);
  }
  return obj;
}

/**
 * Mã hoá bytes PDF bằng mật khẩu người dùng (AES-128-CBC, V=4, R=4).
 * @param {Uint8Array} bytes
 * @param {{ userPassword: string, ownerPassword?: string, allowPrint?: boolean, allowCopy?: boolean }} opts
 */
export async function encryptPdf(bytes, { userPassword, ownerPassword = '', allowPrint = true, allowCopy = true } = {}) {
  const pwd = String(userPassword || '');
  if (!pwd) throw new Error('Password required');
  // ownerPassword ngẫu nhiên mạnh nếu người dùng không đặt riêng
  const owner = ownerPassword || toHex(crypto.getRandomValues(new Uint8Array(16)));
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const id0 = new Uint8Array(16);
  crypto.getRandomValues(id0);
  // Bảng 22 ISO 32000-1: bit 1-2 = 0, bit 7-8 = 1, bit 13-32 = 1 (-3904)
  let P = -3904;
  if (allowPrint) P |= 0x0004 | 0x0800; // in chất lượng thấp & cao
  if (allowCopy) P |= 0x0010 | 0x0200;  // sao chép & hỗ trợ tiếp cận
  P |= 0;

  const O = computeO(pwd, owner);
  const fileKey = computeFileKey(pwd, O, P, id0);
  const U = computeU(fileKey, id0);

  // mã hoá mọi chuỗi & luồng trong các đối tượng gián tiếp (trừ từ điển /Encrypt sẽ thêm sau)
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    const key = objectKey(fileKey, ref.objectNumber, ref.generationNumber);
    const nv = encryptObject(obj, key);
    if (nv !== obj) doc.context.assign(ref, nv);
  }

  const encryptDict = doc.context.obj({
    Filter: PDFName.of('Standard'),
    V: 4,
    R: 4,
    Length: 128,
    P,
    O: PDFHexString.of(toHex(O)),
    U: PDFHexString.of(toHex(U)),
    CF: doc.context.obj({
      StdCF: doc.context.obj({
        AuthEvent: PDFName.of('DocOpen'),
        CFM: PDFName.of('AESV2'),
        Length: 16,
      }),
    }),
    StmF: PDFName.of('StdCF'),
    StrF: PDFName.of('StdCF'),
  });
  const encRef = doc.context.register(encryptDict);
  doc.context.trailerInfo.Encrypt = encRef;
  const idHex = PDFHexString.of(toHex(id0));
  doc.context.trailerInfo.ID = doc.context.obj([idHex, idHex]);
  // useObjectStreams: false bắt buộc để mỗi đối tượng có (objNum, genNum) riêng & bảng xref chuẩn
  return doc.save({ useObjectStreams: false });
}
