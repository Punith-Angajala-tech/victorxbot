/**
 * Minimal LZMA ("LZMA alone" / .lzma) decoder, ported from the LZMA SDK reference
 * decoder (LzmaSpec.cpp, public domain). Pure TypeScript so it runs in the edge
 * runtime without native modules. Used for Dukascopy .bi5 files.
 */

const PROB_INIT = 1024;
const TOP = 1 << 24;

class RangeDecoder {
  range = 0xffffffff;
  code = 0;
  pos: number;
  constructor(
    private buf: Uint8Array,
    start: number,
  ) {
    if (buf[start] !== 0) throw new Error("LZMA: corrupted range coder header");
    this.pos = start + 1;
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.next()) >>> 0;
    if (this.code === this.range) throw new Error("LZMA: corrupted stream");
  }
  private next(): number {
    const b = this.buf[this.pos++];
    if (b === undefined) throw new Error("LZMA: unexpected end of input");
    return b;
  }
  private normalize() {
    if (this.range < TOP) {
      this.range = (this.range * 256) >>> 0;
      this.code = ((this.code << 8) | this.next()) >>> 0;
    }
  }
  isFinishedOK() {
    return this.code === 0;
  }
  directBits(numBits: number): number {
    let res = 0;
    do {
      this.range = this.range >>> 1;
      const c = (this.code - this.range) >>> 0;
      let bit = 0;
      if (c >>> 31 === 0) {
        this.code = c;
        bit = 1;
      }
      this.normalize();
      res = res * 2 + bit;
    } while (--numBits);
    return res;
  }
  bit(probs: Uint16Array, i: number): number {
    const v = probs[i]!;
    const bound = (this.range >>> 11) * v;
    let symbol: number;
    if (this.code < bound) {
      probs[i] = v + ((2048 - v) >>> 5);
      this.range = bound >>> 0;
      symbol = 0;
    } else {
      probs[i] = v - (v >>> 5);
      this.code = (this.code - bound) >>> 0;
      this.range = (this.range - bound) >>> 0;
      symbol = 1;
    }
    this.normalize();
    return symbol;
  }
}

const probs = (n: number) => new Uint16Array(n).fill(PROB_INIT);

function treeDecode(rc: RangeDecoder, p: Uint16Array, numBits: number, offset = 0): number {
  let m = 1;
  for (let i = 0; i < numBits; i++) m = (m << 1) + rc.bit(p, offset + m);
  return m - (1 << numBits);
}

function treeReverse(rc: RangeDecoder, p: Uint16Array, numBits: number, offset = 0): number {
  let m = 1;
  let symbol = 0;
  for (let i = 0; i < numBits; i++) {
    const bit = rc.bit(p, offset + m);
    m = (m << 1) + bit;
    symbol |= bit << i;
  }
  return symbol;
}

class LenDecoder {
  choice = probs(2);
  low = Array.from({ length: 16 }, () => probs(8));
  mid = Array.from({ length: 16 }, () => probs(8));
  high = probs(256);
  decode(rc: RangeDecoder, posState: number): number {
    if (rc.bit(this.choice, 0) === 0) return treeDecode(rc, this.low[posState]!, 3);
    if (rc.bit(this.choice, 1) === 0) return 8 + treeDecode(rc, this.mid[posState]!, 3);
    return 16 + treeDecode(rc, this.high, 8);
  }
}

export function lzmaDecompress(input: Uint8Array): Uint8Array {
  if (input.length < 13) throw new Error("LZMA: header too short");
  let d = input[0]!;
  if (d >= 9 * 5 * 5) throw new Error("LZMA: bad properties");
  const lc = d % 9;
  d = Math.floor(d / 9);
  const lp = d % 5;
  const pb = Math.floor(d / 5);
  const dictSize = (input[1]! | (input[2]! << 8) | (input[3]! << 16) | (input[4]! << 24)) >>> 0;

  let sizeKnown = false;
  let unpackSize = 0;
  for (let i = 0; i < 8; i++) {
    const b = input[5 + i]!;
    if (b !== 0xff) sizeKnown = true;
    unpackSize += b * 2 ** (8 * i);
  }
  if (!sizeKnown) unpackSize = Infinity;

  const rc = new RangeDecoder(input, 13);
  const out: number[] = [];
  const litProbs = probs(0x300 << (lc + lp));
  const posSlot = Array.from({ length: 4 }, () => probs(64));
  const posDecoders = probs(1 + 128 - 14);
  const align = probs(16);
  const isMatch = probs(12 << 4);
  const isRep = probs(12);
  const isRepG0 = probs(12);
  const isRepG1 = probs(12);
  const isRepG2 = probs(12);
  const isRep0Long = probs(12 << 4);
  const lenDecoder = new LenDecoder();
  const repLenDecoder = new LenDecoder();

  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;
  const pbMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;
  const getByte = (dist: number) => out[out.length - dist]!;

  const decodeLiteral = () => {
    const prev = out.length ? out[out.length - 1]! : 0;
    const litState = ((out.length & lpMask) << lc) + (prev >>> (8 - lc));
    const base = 0x300 * litState;
    let symbol = 1;
    if (state >= 7) {
      let matchByte = getByte(rep0 + 1);
      do {
        const matchBit = (matchByte >>> 7) & 1;
        matchByte <<= 1;
        const bit = rc.bit(litProbs, base + ((1 + matchBit) << 8) + symbol);
        symbol = (symbol << 1) | bit;
        if (matchBit !== bit) break;
      } while (symbol < 0x100);
    }
    while (symbol < 0x100) symbol = (symbol << 1) | rc.bit(litProbs, base + symbol);
    out.push(symbol - 0x100);
  };

  const decodeDistance = (len: number): number => {
    const lenState = Math.min(len, 3);
    const slot = treeDecode(rc, posSlot[lenState]!, 6);
    if (slot < 4) return slot;
    const numDirectBits = (slot >>> 1) - 1;
    let dist = (2 | (slot & 1)) * 2 ** numDirectBits;
    if (slot < 14) {
      dist += treeReverse(rc, posDecoders, numDirectBits, dist - slot);
    } else {
      dist += rc.directBits(numDirectBits - 4) * 16;
      dist += treeReverse(rc, align, 4);
    }
    return dist;
  };

  for (;;) {
    if (sizeKnown && unpackSize === 0 && rc.isFinishedOK()) break;
    const posState = out.length & pbMask;

    if (rc.bit(isMatch, (state << 4) + posState) === 0) {
      if (unpackSize === 0) throw new Error("LZMA: data after end");
      decodeLiteral();
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      unpackSize--;
      continue;
    }

    let len: number;
    if (rc.bit(isRep, state) !== 0) {
      if (unpackSize === 0 || out.length === 0) throw new Error("LZMA: invalid rep match");
      if (rc.bit(isRepG0, state) === 0) {
        if (rc.bit(isRep0Long, (state << 4) + posState) === 0) {
          state = state < 7 ? 9 : 11;
          out.push(getByte(rep0 + 1));
          unpackSize--;
          continue;
        }
      } else {
        let dist: number;
        if (rc.bit(isRepG1, state) === 0) dist = rep1;
        else {
          if (rc.bit(isRepG2, state) === 0) dist = rep2;
          else {
            dist = rep3;
            rep3 = rep2;
          }
          rep2 = rep1;
        }
        rep1 = rep0;
        rep0 = dist;
      }
      len = repLenDecoder.decode(rc, posState);
      state = state < 7 ? 8 : 11;
    } else {
      rep3 = rep2;
      rep2 = rep1;
      rep1 = rep0;
      len = lenDecoder.decode(rc, posState);
      state = state < 7 ? 7 : 10;
      rep0 = decodeDistance(len);
      if (rep0 === 0xffffffff) {
        if (!rc.isFinishedOK()) throw new Error("LZMA: bad end marker");
        break;
      }
      if (unpackSize === 0) throw new Error("LZMA: data after end");
      if (rep0 >= dictSize || rep0 >= out.length) throw new Error("LZMA: distance out of range");
    }

    len += 2;
    if (len > unpackSize) throw new Error("LZMA: match exceeds declared size");
    for (let i = 0; i < len; i++) out.push(getByte(rep0 + 1));
    unpackSize -= len;
  }
  return Uint8Array.from(out);
}
