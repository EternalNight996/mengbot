// Argon2id (version 0x13) in plain TypeScript: no native module, so a Windows
// server needs no build tools. The algorithm, memory layout and addressing are
// RFC 9106; the reference implementation (P-H-C/phc-winner-argon2) was used for
// the test vectors. Bitwarden uses this only when an account's KDF is Argon2id.
//
// The block mixing (the hot loop) works on 32-bit halves; BLAKE2b is written
// with BigInt because a derivation hashes only a few hundred bytes.
/** A parameter this implementation will not run: the message is for a person. */
export class Argon2Error extends Error {
  readonly code: "memory" | "iterations" | "parallelism" | "hash-length";

  constructor(code: "memory" | "iterations" | "parallelism" | "hash-length", message: string) {
    super(message);
    this.name = "Argon2Error";
    this.code = code;
  }
}

const MASK64 = (1n << 64n) - 1n;
const IV: readonly bigint[] = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const SIGMA: ReadonlyArray<readonly number[]> = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

function rotr64(value: bigint, bits: bigint): bigint {
  return ((value >> bits) | (value << (64n - bits))) & MASK64;
}

function gBig(v: bigint[], a: number, b: number, c: number, d: number, x: bigint, y: bigint): void {
  v[a] = (v[a]! + v[b]! + x) & MASK64;
  v[d] = rotr64(v[d]! ^ v[a]!, 32n);
  v[c] = (v[c]! + v[d]!) & MASK64;
  v[b] = rotr64(v[b]! ^ v[c]!, 24n);
  v[a] = (v[a]! + v[b]! + y) & MASK64;
  v[d] = rotr64(v[d]! ^ v[a]!, 16n);
  v[c] = (v[c]! + v[d]!) & MASK64;
  v[b] = rotr64(v[b]! ^ v[c]!, 63n);
}

function readLE64(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let i = 7; i >= 0; i--) value = (value << 8n) | BigInt(bytes[offset + i]!);
  return value;
}

/** Unkeyed BLAKE2b with an output length of 1..64 bytes; ours, since this Node build has no blake2b digest. */
export function blake2b(input: Uint8Array, outlen: number): Uint8Array {
  if (outlen < 1 || outlen > 64) throw new RangeError("BLAKE2b output must be 1..64 bytes");
  const h = IV.slice();
  h[0] = h[0]! ^ (0x01010000n ^ BigInt(outlen));
  const blocks = Math.max(1, Math.ceil(input.length / 128));
  let counter = 0n;
  for (let block = 0; block < blocks; block++) {
    const start = block * 128;
    const chunk = new Uint8Array(128);
    const take = Math.max(0, Math.min(128, input.length - start));
    chunk.set(input.subarray(start, start + take));
    counter += BigInt(take);
    const m: bigint[] = [];
    for (let i = 0; i < 16; i++) m.push(readLE64(chunk, i * 8));
    const v = h.concat(IV);
    v[12] = v[12]! ^ counter;
    if (block === blocks - 1) v[14] = v[14]! ^ MASK64;
    for (let round = 0; round < 12; round++) {
      const s = SIGMA[round % 10]!;
      gBig(v, 0, 4, 8, 12, m[s[0]!]!, m[s[1]!]!);
      gBig(v, 1, 5, 9, 13, m[s[2]!]!, m[s[3]!]!);
      gBig(v, 2, 6, 10, 14, m[s[4]!]!, m[s[5]!]!);
      gBig(v, 3, 7, 11, 15, m[s[6]!]!, m[s[7]!]!);
      gBig(v, 0, 5, 10, 15, m[s[8]!]!, m[s[9]!]!);
      gBig(v, 1, 6, 11, 12, m[s[10]!]!, m[s[11]!]!);
      gBig(v, 2, 7, 8, 13, m[s[12]!]!, m[s[13]!]!);
      gBig(v, 3, 4, 9, 14, m[s[14]!]!, m[s[15]!]!);
    }
    for (let i = 0; i < 8; i++) h[i] = h[i]! ^ v[i]! ^ v[i + 8]!;
  }
  const out = new Uint8Array(outlen);
  for (let i = 0; i < outlen; i++) out[i] = Number((h[i >> 3]! >> BigInt((i & 7) * 8)) & 0xffn);
  return out;
}

function le32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = value & 0xff;
  out[1] = (value >>> 8) & 0xff;
  out[2] = (value >>> 16) & 0xff;
  out[3] = (value >>> 24) & 0xff;
  return out;
}

function writeLE32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function prefixed(bytes: Uint8Array): Uint8Array {
  return concat([le32(bytes.length), bytes]);
}

/** The variable-length hash H' of RFC 9106, used for the first blocks and the tag. */
export function blake2bLong(input: Uint8Array, outlen: number): Uint8Array {
  const head = concat([le32(outlen), input]);
  if (outlen <= 64) return blake2b(head, outlen);
  const rounds = Math.ceil(outlen / 32) - 2;
  const out = new Uint8Array(outlen);
  let previous = blake2b(head, 64);
  out.set(previous.subarray(0, 32), 0);
  for (let i = 1; i < rounds; i++) {
    previous = blake2b(previous, 64);
    out.set(previous.subarray(0, 32), i * 32);
  }
  const tail = outlen - 32 * rounds;
  out.set(blake2b(previous, tail), 32 * rounds);
  return out;
}

// The BLAKE2b round on 32-bit halves. Every operation masks to 32 bits; the
// only 64-bit multiplication is the low 32-bit halves in fBlaMka.
function high32(a: number, b: number): number {
  const a0 = a & 0xffff, a1 = a >>> 16, b0 = b & 0xffff, b1 = b >>> 16;
  const p00 = Math.imul(a0, b0);
  const p01 = Math.imul(a0, b1);
  const p10 = Math.imul(a1, b0);
  const p11 = Math.imul(a1, b1);
  const middle = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  return (p11 + (p01 >>> 16) + (p10 >>> 16) + (middle >>> 16)) >>> 0;
}

/** G of the Argon2 permutation: fBlaMka, rotate, four times; v holds 128 64-bit words as lo/hi pairs. */
function g32(v: Uint32Array, ia: number, ib: number, ic: number, id: number): void {
  let alo = v[2 * ia]!, ahi = v[2 * ia + 1]!;
  let blo = v[2 * ib]!, bhi = v[2 * ib + 1]!;
  let clo = v[2 * ic]!, chi = v[2 * ic + 1]!;
  let dlo = v[2 * id]!, dhi = v[2 * id + 1]!;
  // a = a + b + 2 * low32(a) * low32(b)
  {
    const pl = Math.imul(alo, blo) >>> 0;
    const ph = high32(alo, blo);
    const dl = (pl << 1) >>> 0, dh = ((ph << 1) | (pl >>> 31)) >>> 0;
    let lo = (alo + blo) >>> 0;
    let hi = (ahi + bhi + (lo < alo ? 1 : 0)) >>> 0;
    const carry = lo + dl > 0xffffffff ? 1 : 0;
    lo = (lo + dl) >>> 0;
    hi = (hi + dh + carry) >>> 0;
    alo = lo; ahi = hi;
  }
  // d = rotr64(d xor a, 32)
  { const lo = (dlo ^ alo) >>> 0; dlo = (dhi ^ ahi) >>> 0; dhi = lo; }
  // c = c + d + 2 * low32(c) * low32(d)
  {
    const pl = Math.imul(clo, dlo) >>> 0;
    const ph = high32(clo, dlo);
    const dl = (pl << 1) >>> 0, dh = ((ph << 1) | (pl >>> 31)) >>> 0;
    let lo = (clo + dlo) >>> 0;
    let hi = (chi + dhi + (lo < clo ? 1 : 0)) >>> 0;
    const carry = lo + dl > 0xffffffff ? 1 : 0;
    lo = (lo + dl) >>> 0;
    hi = (hi + dh + carry) >>> 0;
    clo = lo; chi = hi;
  }
  // b = rotr64(b xor c, 24)
  { const lo = (blo ^ clo) >>> 0, hi = (bhi ^ chi) >>> 0; blo = ((lo >>> 24) | (hi << 8)) >>> 0; bhi = ((hi >>> 24) | (lo << 8)) >>> 0; }
  // a = a + b + 2 * low32(a) * low32(b)
  {
    const pl = Math.imul(alo, blo) >>> 0;
    const ph = high32(alo, blo);
    const dl = (pl << 1) >>> 0, dh = ((ph << 1) | (pl >>> 31)) >>> 0;
    let lo = (alo + blo) >>> 0;
    let hi = (ahi + bhi + (lo < alo ? 1 : 0)) >>> 0;
    const carry = lo + dl > 0xffffffff ? 1 : 0;
    lo = (lo + dl) >>> 0;
    hi = (hi + dh + carry) >>> 0;
    alo = lo; ahi = hi;
  }
  // d = rotr64(d xor a, 16)
  { const lo = (dlo ^ alo) >>> 0, hi = (dhi ^ ahi) >>> 0; dlo = ((lo >>> 16) | (hi << 16)) >>> 0; dhi = ((hi >>> 16) | (lo << 16)) >>> 0; }
  // c = c + d + 2 * low32(c) * low32(d)
  {
    const pl = Math.imul(clo, dlo) >>> 0;
    const ph = high32(clo, dlo);
    const dl = (pl << 1) >>> 0, dh = ((ph << 1) | (pl >>> 31)) >>> 0;
    let lo = (clo + dlo) >>> 0;
    let hi = (chi + dhi + (lo < clo ? 1 : 0)) >>> 0;
    const carry = lo + dl > 0xffffffff ? 1 : 0;
    lo = (lo + dl) >>> 0;
    hi = (hi + dh + carry) >>> 0;
    clo = lo; chi = hi;
  }
  // b = rotr64(b xor c, 63) = rotate left by one
  { const lo = (blo ^ clo) >>> 0, hi = (bhi ^ chi) >>> 0; blo = ((lo << 1) | (hi >>> 31)) >>> 0; bhi = ((hi << 1) | (lo >>> 31)) >>> 0; }
  v[2 * ia] = alo; v[2 * ia + 1] = ahi;
  v[2 * ib] = blo; v[2 * ib + 1] = bhi;
  v[2 * ic] = clo; v[2 * ic + 1] = chi;
  v[2 * id] = dlo; v[2 * id + 1] = dhi;
}

/** The Argon2 permutation over a 1024-byte block: rows, then columns, of sixteen 64-bit words. */
function permute(block: Uint32Array): void {
  for (let row = 0; row < 8; row++) {
    const b = row * 16;
    g32(block, b, b + 4, b + 8, b + 12);
    g32(block, b + 1, b + 5, b + 9, b + 13);
    g32(block, b + 2, b + 6, b + 10, b + 14);
    g32(block, b + 3, b + 7, b + 11, b + 15);
    g32(block, b, b + 5, b + 10, b + 15);
    g32(block, b + 1, b + 6, b + 11, b + 12);
    g32(block, b + 2, b + 7, b + 8, b + 13);
    g32(block, b + 3, b + 4, b + 9, b + 14);
  }
  for (let column = 0; column < 8; column++) {
    const c = 2 * column;
    const w0 = c, w1 = c + 1, w2 = 16 + c, w3 = 16 + c + 1, w4 = 32 + c, w5 = 32 + c + 1, w6 = 48 + c, w7 = 48 + c + 1;
    const w8 = 64 + c, w9 = 64 + c + 1, w10 = 80 + c, w11 = 80 + c + 1, w12 = 96 + c, w13 = 96 + c + 1, w14 = 112 + c, w15 = 112 + c + 1;
    g32(block, w0, w4, w8, w12);
    g32(block, w1, w5, w9, w13);
    g32(block, w2, w6, w10, w14);
    g32(block, w3, w7, w11, w15);
    g32(block, w0, w5, w10, w15);
    g32(block, w1, w6, w11, w12);
    g32(block, w2, w7, w8, w13);
    g32(block, w3, w4, w9, w14);
  }
}

// Scratch blocks, reused between calls: a derivation is one synchronous run.
const mix = new Uint32Array(256);
const permuted = new Uint32Array(256);

/** out = G(X, Y), or out ^= G(X, Y) on a later pass (RFC 9106 3.5). */
function fillBlock(x: Uint32Array, xOffset: number, y: Uint32Array, yOffset: number, out: Uint32Array, outOffset: number, withXor: boolean): void {
  for (let i = 0; i < 256; i++) mix[i] = x[xOffset + i]! ^ y[yOffset + i]!;
  permuted.set(mix);
  permute(permuted);
  for (let i = 0; i < 256; i++) {
    const value = mix[i]! ^ permuted[i]!;
    out[outOffset + i] = withXor ? out[outOffset + i]! ^ value : value;
  }
}

export interface Argon2idOptions {
  password: Uint8Array;
  salt: Uint8Array;
  /** KiB, as the Argon2 API takes it (Bitwarden reports MiB; the caller converts). */
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  hashLength?: number;
  secret?: Uint8Array;
  associatedData?: Uint8Array;
}

const MAX_MEMORY_KIB = 4 * 1024 * 1024;
const MAX_ITERATIONS = 128;
const MAX_PARALLELISM = 32;
const MAX_HASH_LENGTH = 1024;

/** Argon2id, version 0x13, as RFC 9106 describes it (the mode Bitwarden uses). */
export function argon2id(options: Argon2idOptions): Uint8Array {
  const password = options.password;
  const salt = options.salt;
  const secret = options.secret ?? new Uint8Array(0);
  const associatedData = options.associatedData ?? new Uint8Array(0);
  const hashLength = options.hashLength ?? 32;
  const parallelism = options.parallelism;
  const iterations = options.iterations;
  const memoryKiB = options.memoryKiB;
  if (!Number.isInteger(parallelism) || parallelism < 1 || parallelism > MAX_PARALLELISM) {
    throw new Argon2Error("parallelism", "The Argon2 parallelism must be between 1 and 32 lanes.");
  }
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    throw new Argon2Error("iterations", "The Argon2 iterations must be between 1 and 128 passes.");
  }
  if (!Number.isInteger(memoryKiB) || memoryKiB < 8 * parallelism || memoryKiB > MAX_MEMORY_KIB) {
    throw new Argon2Error("memory", "The Argon2 memory must be at least 8 KiB per lane and at most 4 GiB.");
  }
  if (!Number.isInteger(hashLength) || hashLength < 4 || hashLength > MAX_HASH_LENGTH) {
    throw new Argon2Error("hash-length", "The Argon2 tag length must be between 4 and 1024 bytes.");
  }
  const memoryBlocks = 4 * parallelism * Math.floor(memoryKiB / (4 * parallelism));
  const laneLength = memoryBlocks / parallelism;
  const segmentLength = laneLength / 4;
  const version = 0x13;
  const type = 2;

  const initial = blake2b(concat([
    le32(parallelism), le32(hashLength), le32(memoryKiB), le32(iterations), le32(version), le32(type),
    prefixed(password), prefixed(salt), prefixed(secret), prefixed(associatedData),
  ]), 64);

  const memory = new Uint32Array(memoryBlocks * 256);
  for (let lane = 0; lane < parallelism; lane++) {
    for (const index of [0, 1]) {
      const seed = new Uint8Array(initial.length + 8);
      seed.set(initial, 0);
      writeLE32(seed, initial.length, index);
      writeLE32(seed, initial.length + 4, lane);
      const bytes = blake2bLong(seed, 1024);
      const offset = (lane * laneLength + index) * 256;
      for (let i = 0; i < 256; i++) memory[offset + i] = bytes[4 * i]! | (bytes[4 * i + 1]! << 8) | (bytes[4 * i + 2]! << 16) | (bytes[4 * i + 3]! << 24);
    }
  }

  const zero = new Uint32Array(256);
  const input = new Uint32Array(256);
  const addresses = new Uint32Array(256);
  const nextAddresses = () => {
    input[12] = (input[12]! + 1) >>> 0;
    if (input[12] === 0) input[13] = (input[13]! + 1) >>> 0;
    fillBlock(zero, 0, input, 0, addresses, 0, false);
    fillBlock(zero, 0, addresses, 0, addresses, 0, false);
  };

  for (let pass = 0; pass < iterations; pass++) {
    for (let slice = 0; slice < 4; slice++) {
      for (let lane = 0; lane < parallelism; lane++) {
        // Argon2id: the first half of the first pass is data-independent, the rest data-dependent.
        const independent = pass === 0 && slice < 2;
        if (independent) {
          input.fill(0);
          input[0] = pass; input[2] = lane; input[4] = slice;
          input[6] = memoryBlocks; input[8] = iterations; input[10] = type;
          if (pass === 0 && slice === 0) nextAddresses();
        }
        const startingIndex = pass === 0 && slice === 0 ? 2 : 0;
        for (let index = startingIndex; index < segmentLength; index++) {
          const current = lane * laneLength + slice * segmentLength + index;
          const previous = current % laneLength === 0 ? current + laneLength - 1 : current - 1;
          let j1: number;
          let j2: number;
          if (independent) {
            if (index % 128 === 0) nextAddresses();
            // One address is a 64-bit word: its low half picks the block, its high half the lane.
            const address = (index % 128) * 2;
            j1 = addresses[address]!;
            j2 = addresses[address + 1]!;
          } else {
            j1 = memory[previous * 256]!;
            j2 = memory[previous * 256 + 1]!;
          }
          const refLane = pass === 0 && slice === 0 ? lane : (j2 >>> 0) % parallelism;
          let area: number;
          if (pass === 0) {
            if (slice === 0) area = index - 1;
            else if (refLane === lane) area = slice * segmentLength + index - 1;
            else area = slice * segmentLength + (index === 0 ? -1 : 0);
          } else if (refLane === lane) {
            area = laneLength - segmentLength + index - 1;
          } else {
            area = laneLength - segmentLength + (index === 0 ? -1 : 0);
          }
          let relative = high32(j1, j1);
          relative = (area - 1 - high32(area >>> 0, relative)) >>> 0;
          const start = pass !== 0 && slice !== 3 ? (slice + 1) * segmentLength : 0;
          const reference = refLane * laneLength + ((start + relative) % laneLength);
          fillBlock(memory, previous * 256, memory, reference * 256, memory, current * 256, pass !== 0);
        }
      }
    }
  }

  const finalBlock = new Uint32Array(256);
  finalBlock.set(memory.subarray((laneLength - 1) * 256, laneLength * 256));
  for (let lane = 1; lane < parallelism; lane++) {
    const offset = (lane * laneLength + laneLength - 1) * 256;
    for (let i = 0; i < 256; i++) finalBlock[i] = finalBlock[i]! ^ memory[offset + i]!;
  }
  const bytes = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) {
    const value = finalBlock[i]!;
    bytes[4 * i] = value & 0xff; bytes[4 * i + 1] = (value >>> 8) & 0xff;
    bytes[4 * i + 2] = (value >>> 16) & 0xff; bytes[4 * i + 3] = (value >>> 24) & 0xff;
  }
  return blake2bLong(bytes, hashLength);
}
