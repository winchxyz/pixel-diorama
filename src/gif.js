// A small GIF89a writer for palette frames.
//
// Frames arrive as RGBA bytes whose colours already come from a short palette,
// so nothing is lost: colours are indexed exactly, pixels that did not change
// since the previous frame are left transparent, and each frame only covers
// the box that changed.

const HSIZE = 5003;
const BITS = 12;

class Bytes {
  constructor() { this.buf = new Uint8Array(1 << 16); this.len = 0; }
  need(n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  u8(v) { this.need(1); this.buf[this.len++] = v; }
  u16(v) { this.need(2); this.buf[this.len++] = v & 255; this.buf[this.len++] = (v >> 8) & 255; }
  set(arr) { this.need(arr.length); this.buf.set(arr, this.len); this.len += arr.length; }
  done() { return this.buf.subarray(0, this.len); }
}

function lzw(out, pixels, codeSize) {
  const htab = new Int32Array(HSIZE).fill(-1);
  const codetab = new Int32Array(HSIZE);
  const block = new Uint8Array(255);
  let blockLen = 0;
  const initBits = codeSize + 1;
  const clearCode = 1 << codeSize;
  const eofCode = clearCode + 1;
  let freeEnt = clearCode + 2;
  let nBits = initBits;
  let maxCode = (1 << nBits) - 1;
  let clearFlag = false;
  let acc = 0;
  let accBits = 0;

  const flush = () => { if (blockLen) { out.u8(blockLen); out.set(block.subarray(0, blockLen)); blockLen = 0; } };
  const put = (c) => { block[blockLen++] = c; if (blockLen >= 254) flush(); };
  const emit = (code) => {
    acc |= code << accBits;
    accBits += nBits;
    while (accBits >= 8) { put(acc & 255); acc >>>= 8; accBits -= 8; }
    if (freeEnt > maxCode || clearFlag) {
      if (clearFlag) { nBits = initBits; maxCode = (1 << nBits) - 1; clearFlag = false; }
      else { nBits++; maxCode = nBits === BITS ? 1 << BITS : (1 << nBits) - 1; }
    }
    if (code === eofCode) {
      while (accBits > 0) { put(acc & 255); acc >>>= 8; accBits -= 8; }
      flush();
    }
  };

  out.u8(codeSize);
  let hshift = 0;
  for (let f = HSIZE; f < 65536; f *= 2) hshift++;
  hshift = 8 - hshift;
  emit(clearCode);
  let ent = pixels[0];
  const n = pixels.length;
  outer: for (let p = 1; p < n; p++) {
    const c = pixels[p];
    const fcode = (c << BITS) + ent;
    let i = (c << hshift) ^ ent;
    if (htab[i] === fcode) { ent = codetab[i]; continue; }
    if (htab[i] >= 0) {
      const disp = i === 0 ? 1 : HSIZE - i;
      do {
        i -= disp;
        if (i < 0) i += HSIZE;
        if (htab[i] === fcode) { ent = codetab[i]; continue outer; }
      } while (htab[i] >= 0);
    }
    emit(ent);
    ent = c;
    if (freeEnt < 1 << BITS) { codetab[i] = freeEnt++; htab[i] = fcode; }
    else { htab.fill(-1); freeEnt = clearCode + 2; clearFlag = true; emit(clearCode); }
  }
  emit(ent);
  emit(eofCode);
  out.u8(0);
}

export class GifWriter {
  // width/height are the source frame size; every pixel is repeated scale times
  constructor(width, height, scale = 1) {
    this.w = width;
    this.h = height;
    this.scale = scale;
    this.colors = new Map();   // rgb key -> index; index 0 is kept for "unchanged"
    this.table = [[0, 0, 0]];
    this.frames = new Bytes();
    this.prev = null;
  }

  _index(rgba) {
    const n = this.w * this.h;
    const idx = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const key = (rgba[j] << 16) | (rgba[j + 1] << 8) | rgba[j + 2];
      let k = this.colors.get(key);
      if (k === undefined) {
        if (this.table.length >= 256) throw new Error('More than 255 colours in the loop; lower the colour count.');
        k = this.table.length;
        this.table.push([rgba[j], rgba[j + 1], rgba[j + 2]]);
        this.colors.set(key, k);
      }
      idx[i] = k;
    }
    return idx;
  }

  addFrame(rgba, delayCs) {
    const idx = this._index(rgba);
    const { w, h, scale: s } = this;
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
    const prev = this.prev;
    if (prev) {
      x0 = w; y0 = h; x1 = -1; y1 = -1;
      for (let y = 0, i = 0; y < h; y++) {
        for (let x = 0; x < w; x++, i++) {
          if (idx[i] !== prev[i]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const px = new Uint8Array(bw * s * bh * s);
    let o = 0;
    for (let y = y0; y <= y1; y++) {
      const start = o;
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const v = prev && idx[i] === prev[i] ? 0 : idx[i];
        for (let k = 0; k < s; k++) px[o++] = v;
      }
      for (let k = 1; k < s; k++) { px.copyWithin(o, start, start + bw * s); o += bw * s; }
    }
    this.prev = idx;
    const f = this.frames;
    f.u8(0x21); f.u8(0xf9); f.u8(4);
    f.u8((1 << 2) | 1);            // leave the frame in place, index 0 is transparent
    f.u16(delayCs); f.u8(0); f.u8(0);
    f.u8(0x2c); f.u16(x0 * s); f.u16(y0 * s); f.u16(bw * s); f.u16(bh * s); f.u8(0);
    lzw(f, px, 8);
  }

  finish() {
    const bits = 8;
    const out = new Bytes();
    for (const ch of 'GIF89a') out.u8(ch.charCodeAt(0));
    out.u16(this.w * this.scale); out.u16(this.h * this.scale);
    out.u8(0x80 | 0x70 | (bits - 1)); out.u8(0); out.u8(0);
    for (let i = 0; i < 1 << bits; i++) {
      const c = this.table[i] || [0, 0, 0];
      out.u8(c[0]); out.u8(c[1]); out.u8(c[2]);
    }
    out.u8(0x21); out.u8(0xff); out.u8(11);
    for (const ch of 'NETSCAPE2.0') out.u8(ch.charCodeAt(0));
    out.u8(3); out.u8(1); out.u16(0); out.u8(0);
    out.set(this.frames.done());
    out.u8(0x3b);
    return out.done();
  }
}
