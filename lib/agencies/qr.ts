/**
 * Compact byte-mode QR encoder (versions 1-6, ECC M) that returns an SVG string.
 * Used only for public agency referral URLs; the payload contains no PII.
 */

const ECC_M_DATA_CODEWORDS = [0, 16, 28, 44, 64, 86, 108];
const ECC_M_EC_CODEWORDS = [0, 10, 16, 26, 36, 48, 64];
const ALIGNMENT = [0, 0, 18, 22, 26, 30, 34];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]!;
      next[j + 1] ^= gfMul(poly[j]!, GF_EXP[i]!);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGenerator(ecCount);
  const ecc = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ ecc[0]!;
    ecc.shift();
    ecc.push(0);
    if (factor === 0) continue;
    for (let i = 0; i < ecCount; i += 1) {
      ecc[i] ^= gfMul(gen[i + 1]!, factor);
    }
  }
  return ecc;
}

function chooseVersion(byteLength: number): number {
  for (let version = 1; version <= 6; version += 1) {
    const capacity = ECC_M_DATA_CODEWORDS[version]! - 2;
    if (byteLength <= capacity) return version;
  }
  throw new Error("QR payload is too long");
}

function encodeData(bytes: number[], version: number): number[] {
  const dataCodewords = ECC_M_DATA_CODEWORDS[version]!;
  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const byte of bytes) pushBits(byte, 8);
  const capacityBits = dataCodewords * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  const pads = [0xec, 0x11];
  let padIndex = 0;
  while (data.length < dataCodewords) {
    data.push(pads[padIndex % 2]!);
    padIndex += 1;
  }
  return data.concat(rsEncode(data, ECC_M_EC_CODEWORDS[version]!));
}

function sizeFor(version: number): number {
  return 21 + (version - 1) * 4;
}

function inFinder(row: number, col: number, size: number): boolean {
  return (row < 9 && col < 9) || (row < 9 && col >= size - 8) || (row >= size - 8 && col < 9);
}

function placeFinders(modules: (boolean | null)[][], reserved: boolean[][]) {
  const size = modules.length;
  const draw = (top: number, left: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const dark =
          r >= 0 &&
          r <= 6 &&
          c >= 0 &&
          c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        modules[rr]![cc] = dark;
        reserved[rr]![cc] = true;
      }
    }
  };
  draw(0, 0);
  draw(0, size - 7);
  draw(size - 7, 0);
}

function placeAlignment(modules: (boolean | null)[][], reserved: boolean[][], version: number) {
  if (version < 2) return;
  const pos = ALIGNMENT[version]!;
  const size = modules.length;
  if (inFinder(pos, pos, size)) return;
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      modules[pos + r]![pos + c] = dark;
      reserved[pos + r]![pos + c] = true;
    }
  }
}

function placeTiming(modules: (boolean | null)[][], reserved: boolean[][]) {
  const size = modules.length;
  for (let i = 8; i < size - 8; i += 1) {
    if (!reserved[6]![i]) {
      modules[6]![i] = i % 2 === 0;
      reserved[6]![i] = true;
    }
    if (!reserved[i]![6]) {
      modules[i]![6] = i % 2 === 0;
      reserved[i]![6] = true;
    }
  }
}

function reserveFormat(reserved: boolean[][]) {
  const size = reserved.length;
  for (let i = 0; i < 9; i += 1) {
    reserved[8]![i] = true;
    reserved[i]![8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8]![size - 1 - i] = true;
    reserved[size - 1 - i]![8] = true;
  }
  reserved[size - 8]![8] = true;
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function placeData(modules: (boolean | null)[][], reserved: boolean[][], codewords: number[], mask: number) {
  const size = modules.length;
  const bits: number[] = [];
  for (const word of codewords) {
    for (let i = 7; i >= 0; i -= 1) bits.push((word >> i) & 1);
  }
  let bitIndex = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (reserved[row]![c]) continue;
        const bit = bitIndex < bits.length ? bits[bitIndex]! === 1 : false;
        bitIndex += 1;
        modules[row]![c] = maskBit(mask, row, c) ? !bit : bit;
      }
    }
    upward = !upward;
  }
}

function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // ECC M = 00
  let bits = data << 10;
  const generator = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((bits >> i) & 1) bits ^= generator << (i - 10);
  }
  return ((data << 10) | bits) ^ 0b101010000010010;
}

function placeFormat(modules: (boolean | null)[][], mask: number) {
  const size = modules.length;
  const bits = formatBits(mask);
  const positionsA: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  const positionsB: [number, number][] = [
    [size - 1, 8],
    [size - 2, 8],
    [size - 3, 8],
    [size - 4, 8],
    [size - 5, 8],
    [size - 6, 8],
    [size - 7, 8],
    [8, size - 8],
    [8, size - 7],
    [8, size - 6],
    [8, size - 5],
    [8, size - 4],
    [8, size - 3],
    [8, size - 2],
    [8, size - 1],
  ];
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >> (14 - i)) & 1) === 1;
    const [r1, c1] = positionsA[i]!;
    const [r2, c2] = positionsB[i]!;
    modules[r1]![c1] = dark;
    modules[r2]![c2] = dark;
  }
}

function penalty(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;
  for (let r = 0; r < size; r += 1) {
    let run = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r]![c] === modules[r]![c - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let c = 0; c < size; c += 1) {
    let run = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r]![c] === modules[r - 1]![c]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const value = modules[r]![c];
      if (value === modules[r]![c + 1] && value === modules[r + 1]![c] && value === modules[r + 1]![c + 1]) {
        score += 3;
      }
    }
  }
  let dark = 0;
  for (const row of modules) for (const cell of row) if (cell) dark += 1;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

export function encodeQrMatrix(payload: string): boolean[][] {
  const bytes = Array.from(Buffer.from(payload, "utf8"));
  const version = chooseVersion(bytes.length);
  const size = sizeFor(version);
  const codewords = encodeData(bytes, version);
  let best: boolean[][] | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask += 1) {
    const modules: (boolean | null)[][] = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null));
    const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
    placeFinders(modules, reserved);
    placeAlignment(modules, reserved, version);
    placeTiming(modules, reserved);
    reserveFormat(reserved);
    placeData(modules, reserved, codewords, mask);
    placeFormat(modules, mask);
    const matrix = modules.map((row) => row.map((cell) => cell === true));
    const score = penalty(matrix);
    if (score < bestScore) {
      bestScore = score;
      best = matrix;
    }
  }
  return best!;
}

export function referralQrSvg(url: string, sizePx = 168): string {
  const matrix = encodeQrMatrix(url);
  const dim = matrix.length;
  const quiet = 2;
  const view = dim + quiet * 2;
  const cells: string[] = [];
  for (let r = 0; r < dim; r += 1) {
    for (let c = 0; c < dim; c += 1) {
      if (matrix[r]![c]) cells.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" />`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${view} ${view}" width="${sizePx}" height="${sizePx}" role="img" aria-label="Código QR del enlace de la agencia" shape-rendering="crispEdges"><rect width="${view}" height="${view}" fill="#F6F8F7"/><g fill="#0B5351">${cells.join("")}</g></svg>`;
}

export function agencyReferralUrl(code: string, origin = "https://vistoly.com"): string {
  return `${origin.replace(/\/$/, "")}/a/${code.trim().toUpperCase()}`;
}
