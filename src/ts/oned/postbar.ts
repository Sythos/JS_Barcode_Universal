/*!
 * Sythos Barcode Suite
 *
 * MIT License
 *
 * Copyright (c) 2026 Sythos
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * SPDX-License-Identifier: MIT
 *
 * Original work. No code from any other barcode implementation.
 */

/**
 * Canada Post PostBar (CPC four-state bar code), profiles C10, D22 and G12.
 *
 * PostBar is a four-state height-coded bar alphabet (Tracker/Ascender/
 * Descender/full-Height, "T"/"A"/"D"/"H" below) carrying Reed-Solomon-
 * protected data. Every table, field layout and the RS parameters below were
 * read directly off the page images of US Patent 5,602,382A (Canada Post
 * Corporation, granted 11 Feb 1997) — not off any automated text/OCR
 * extraction of that PDF, which was found to garble the two-column tables
 * (both this project's own `pdftotext -layout` and an earlier web fetch
 * produced internally inconsistent results; the actual scanned pages are
 * completely legible). See `licenses/postbar.license`.
 *
 * The Table 1/Table 2 symbol tables, the field layouts, and the encode logic
 * were verified end to end against the patent's own fully worked PostBar.C10
 * example (DCI=Z, postal code K1S 5B6, machine ID DHAH): this module
 * reproduces the patent's stated 16-symbol codeword
 * `18 29 12 5 14 27 52 54 4 6 8 33 9 6 20 41` and bar sequence exactly (see
 * `test/postbar.test.js`), which is strong evidence the tables and bit
 * mapping were transcribed correctly, not merely self-consistent.
 *
 * Reed-Solomon runs over GF(64) with primitive polynomial X^6+X+1 — exactly
 * this SDK's existing `core/galois-field.js` `GF64` constant, reused as-is
 * rather than reimplemented, together with the existing generic
 * `core/reed-solomon.js` encoder/decoder.
 *
 * @module oned/postbar
 */

import { BitMatrix } from '../core/bit-matrix.js';
import { ChecksumError, EncodeError, FormatError } from '../core/errors.js';
import { GF64 } from '../core/galois-field.js';
import { rsDecode, rsEncode } from '../core/reed-solomon.js';

export type PostBarProfileId = 'postbarc10' | 'postbard22' | 'postbarg12';

// --- Table 1: 'A' (alphabetic, 3 bars) and 'N' (numeric, 2 bars) characters.
// Used only for the postal-code field, per the patent's own note that no A/N
// characters appear anywhere else.
const TABLE1_A: Readonly<Record<string, string>> = {
  A: 'HHD', B: 'HAH', C: 'HAA', D: 'HAD', E: 'HDH', F: 'HDA', G: 'HDD', H: 'HHA',
  I: 'AHA', J: 'AHD', K: 'AAH', L: 'AAA', M: 'HHH', N: 'ADH', O: 'ADA', P: 'ADD',
  Q: 'DHH', R: 'DHA', S: 'DHD', T: 'DAH', U: 'DAA', V: 'DAD', W: 'DDH', X: 'DDA',
  Y: 'DDD', Z: 'AHH',
};
const TABLE1_N: Readonly<Record<string, string>> = {
  0: 'HH', 1: 'HA', 2: 'HD', 3: 'AH', 4: 'AA', 5: 'AD', 6: 'DH', 7: 'DA', 8: 'DD', 9: 'TH',
};

// --- Table 2: 'Z' (alphanumeric, 3 bars) characters -- space, A-Z, 0-9.
const TABLE2_Z: Readonly<Record<string, string>> = {
  ' ': 'HHT',
  A: 'HHH', B: 'HHA', C: 'HHD', D: 'HAH', E: 'HAA', F: 'HAD', G: 'HDH', H: 'HDA',
  I: 'HDD', J: 'AHH', K: 'AHA', L: 'AHD', M: 'AAH', N: 'AAA', O: 'AAD', P: 'ADH',
  Q: 'ADA', R: 'ADD', S: 'DHH', T: 'DHA', U: 'DHD', V: 'DAH', W: 'DAA', X: 'DAD',
  Y: 'DDH', Z: 'DDA',
  0: 'DDD', 1: 'THH', 2: 'THA', 3: 'THD', 4: 'TAH', 5: 'TAA', 6: 'TAD', 7: 'TDH', 8: 'TDA', 9: 'TDD',
};

function reverseTable(table: Readonly<Record<string, string>>): Map<string, string> {
  const reversed = new Map<string, string>();
  for (const [symbol, bars] of Object.entries(table)) reversed.set(bars, symbol);
  return reversed;
}
const TABLE1_A_REV = reverseTable(TABLE1_A);
const TABLE1_N_REV = reverseTable(TABLE1_N);
const TABLE2_Z_REV = reverseTable(TABLE2_Z);

// --- Bar values: "The bar values (Vn) are assigned as follows: H=0; A=1;
// D=2; T=3" -- and, equivalently as 2 bits per bar, "H=00, A=01, D=10, T=11",
// used to pack three bars into one 6-bit GF(64) element.
const BAR_VALUE: Readonly<Record<string, number>> = { H: 0, A: 1, D: 2, T: 3 };
const VALUE_BAR = ['H', 'A', 'D', 'T'] as const;

// Row geometry for an 8-row-tall symbol, following this SDK's existing
// postal-family rendering convention (see oned/postal.ts's STATE_PROFILES):
// Tracker is centred, Ascender extends up, Descender extends down, H is full
// height. Keyed by the patent's own bar letters, not a numeric index, so the
// mapping cannot be silently transposed.
const BAR_ROWS: Readonly<Record<string, readonly [number, number]>> = {
  T: [3, 5], A: [0, 5], D: [3, 8], H: [0, 8],
};

function barsToInt(bars: string): number {
  let value = 0;
  for (const bar of bars) value = (value << 2) | BAR_VALUE[bar];
  return value;
}

function intToBars(value: number, barCount: number): string {
  let bars = '';
  for (let shift = (barCount - 1) * 2; shift >= 0; shift -= 2) {
    bars += VALUE_BAR[(value >> shift) & 3];
  }
  return bars;
}

interface PostBarField {
  name: string;
  /** Sequence of 'A' | 'N' | 'Z' position types, one per data character. */
  pattern: string;
}

interface PostBarProfile {
  id: PostBarProfileId;
  /** Fixed Data Content Identifier character for this profile (Table 2). */
  dci: string;
  fields: readonly PostBarField[];
  hasMachineId: boolean;
  /** Reed-Solomon check symbols (each symbol = 3 bars). */
  rsCheckSymbols: number;
}

const PROFILES: Readonly<Record<PostBarProfileId, PostBarProfile>> = {
  postbarc10: {
    id: 'postbarc10',
    dci: 'Z',
    fields: [{ name: 'postalCode', pattern: 'ANANAN' }],
    hasMachineId: true,
    rsCheckSymbols: 10,
  },
  postbard22: {
    id: 'postbard22',
    dci: 'C',
    fields: [
      { name: 'postalCode', pattern: 'ANANAN' },
      { name: 'addressLocator', pattern: 'ZZZZ' },
      { name: 'customerInfo', pattern: 'Z'.repeat(11) },
    ],
    hasMachineId: false,
    rsCheckSymbols: 4,
  },
  postbarg12: {
    id: 'postbarg12',
    dci: '1',
    fields: [
      { name: 'countryCode', pattern: 'NNN' },
      { name: 'postalCode', pattern: 'Z'.repeat(8) },
    ],
    hasMachineId: false,
    rsCheckSymbols: 4,
  },
};

function lookupChar(type: string, ch: string, label: string): string {
  const table = type === 'A' ? TABLE1_A : type === 'N' ? TABLE1_N : TABLE2_Z;
  const bars = table[ch];
  if (bars === undefined) throw new EncodeError(`PostBar ${label}: '${ch}' is not a valid ${type}-character`);
  return bars;
}

function reverseLookup(type: string, bars: string, label: string): string {
  const table = type === 'A' ? TABLE1_A_REV : type === 'N' ? TABLE1_N_REV : TABLE2_Z_REV;
  const ch = table.get(bars);
  if (ch === undefined) throw new FormatError(`PostBar ${label}: bar pattern '${bars}' is not a valid ${type}-character`);
  return ch;
}

function fieldBars(field: PostBarField, value: unknown): string {
  const text = String(value ?? '');
  if (text.length !== field.pattern.length) {
    throw new EncodeError(`PostBar ${field.name} must be exactly ${field.pattern.length} characters, got ${text.length}`);
  }
  let bars = '';
  for (let i = 0; i < field.pattern.length; i++) {
    bars += lookupChar(field.pattern[i], text[i].toUpperCase(), field.name);
  }
  return bars;
}

function parseFieldBars(field: PostBarField, bars: string, offset: number): { value: string; next: number } {
  let value = '';
  let cursor = offset;
  for (const type of field.pattern) {
    const width = type === 'N' ? 2 : 3;
    value += reverseLookup(type, bars.slice(cursor, cursor + width), field.name);
    cursor += width;
  }
  return { value, next: cursor };
}

function barsToMatrix(bars: string): BitMatrix {
  const matrix = new BitMatrix(bars.length * 2 - 1, 8);
  for (let i = 0; i < bars.length; i++) {
    const [top, bottom] = BAR_ROWS[bars[i]];
    const x = i * 2;
    for (let y = top; y < bottom; y++) matrix.set(x, y);
  }
  return matrix;
}

function encodeProfile(profile: PostBarProfile, fields: Record<string, unknown>): BitMatrix {
  let dataBars = TABLE2_Z[profile.dci];
  for (const field of profile.fields) dataBars += fieldBars(field, fields[field.name]);
  if (dataBars.length % 3 !== 0) {
    throw new EncodeError(`PostBar ${profile.id}: internal field layout is not symbol-aligned`);
  }
  const messageSymbols: number[] = [];
  for (let i = 0; i < dataBars.length; i += 3) messageSymbols.push(barsToInt(dataBars.slice(i, i + 3)));
  const parity = rsEncode(messageSymbols, profile.rsCheckSymbols, GF64, 1);
  let bars = 'AT' + dataBars + parity.map((symbol) => intToBars(symbol, 3)).join('');
  if (profile.hasMachineId) {
    const machineId = String(fields.machineId ?? '');
    if (!/^[0-3]{4}$/.test(machineId)) {
      throw new EncodeError('PostBar machineId must be exactly 4 quaternary digits (0-3)');
    }
    bars += [...machineId].map((digit) => VALUE_BAR[Number(digit)]).join('');
  }
  bars += 'AT';
  return barsToMatrix(bars);
}

/** Encode PostBar.C10 (CPC-internal, 56 bars). `postalCode` is 6 characters (ANANAN, e.g. "K1S5B6"); `machineId` is 4 quaternary digits ("0"-"3"). */
export function encodePostBarC10(fields: { postalCode: string; machineId: string }): BitMatrix {
  return encodeProfile(PROFILES.postbarc10, {
    postalCode: String(fields?.postalCode ?? '').replace(/\s+/g, ''),
    machineId: fields?.machineId,
  });
}

/** Encode PostBar.D22 (customer-applied domestic, 79 bars). `postalCode` is 6 characters (ANANAN); `addressLocator` is 4 alphanumeric/space characters; `customerInfo` is 11. */
export function encodePostBarD22(fields: { postalCode: string; addressLocator: string; customerInfo: string }): BitMatrix {
  return encodeProfile(PROFILES.postbard22, {
    postalCode: String(fields?.postalCode ?? '').replace(/\s+/g, ''),
    addressLocator: fields?.addressLocator,
    customerInfo: fields?.customerInfo,
  });
}

/** Encode PostBar.G12 (international, 49 bars). `countryCode` is 3 digits; `postalCode` is 8 alphanumeric/space characters (no A/N grammar for this profile). */
export function encodePostBarG12(fields: { countryCode: string; postalCode: string }): BitMatrix {
  return encodeProfile(PROFILES.postbarg12, {
    countryCode: fields?.countryCode,
    postalCode: fields?.postalCode,
  });
}

export interface PostBarDecodeResult {
  format: PostBarProfileId;
  postalCode: string;
  addressLocator?: string;
  customerInfo?: string;
  countryCode?: string;
  machineId?: string;
  corrections: number;
}

function decodeProfile(profile: PostBarProfile, bars: string): PostBarDecodeResult | null {
  if (bars.length !== profileBarCount(profile)) return null;
  if (bars.slice(0, 2) !== 'AT' || bars.slice(-2) !== 'AT') return null;

  const machineIdBars = profile.hasMachineId ? bars.slice(-6, -2) : '';
  const codedEnd = bars.length - 2 - (profile.hasMachineId ? 4 : 0);
  const coded = bars.slice(2, codedEnd);
  if (coded.length % 3 !== 0) return null;

  const symbols: number[] = [];
  for (let i = 0; i < coded.length; i += 3) symbols.push(barsToInt(coded.slice(i, i + 3)));

  let corrections: number;
  try {
    corrections = rsDecode(symbols, profile.rsCheckSymbols, GF64, 1, []);
  } catch (error) {
    if (error instanceof ChecksumError) return null;
    throw error;
  }

  const messageSymbols = symbols.slice(0, symbols.length - profile.rsCheckSymbols);
  const messageBars = messageSymbols.map((symbol) => intToBars(symbol, 3)).join('');

  let dci: string;
  try {
    dci = reverseLookup('Z', messageBars.slice(0, 3), 'DCI');
  } catch {
    return null;
  }
  if (dci !== profile.dci) return null;

  const result: Record<string, unknown> = { format: profile.id, corrections };
  let cursor = 3;
  for (const field of profile.fields) {
    const parsed = parseFieldBars(field, messageBars, cursor);
    result[field.name] = parsed.value;
    cursor = parsed.next;
  }
  if (profile.hasMachineId) {
    result.machineId = [...machineIdBars].map((bar) => BAR_VALUE[bar]).join('');
  }
  return result as unknown as PostBarDecodeResult;
}

function fieldBarLength(field: PostBarField): number {
  let length = 0;
  for (const type of field.pattern) length += type === 'N' ? 2 : 3;
  return length;
}

function profileBarCount(profile: PostBarProfile): number {
  return 2 + profile.rsCheckSymbols * 3
    + profile.fields.reduce((sum, field) => sum + fieldBarLength(field), 3)
    + (profile.hasMachineId ? 4 : 0) + 2;
}

/** A half-open range of adjacent dark columns or rows. */
interface Span {
  start: number;
  end: number;
}

function darkSpans(from: number, to: number, isDark: (position: number) => boolean): Span[] {
  const spans: Span[] = [];
  let start = -1;
  for (let position = from; position <= to; position++) {
    const dark = position < to && isDark(position);
    if (dark && start < 0) start = position;
    if (!dark && start >= 0) { spans.push({ start, end: position }); start = -1; }
  }
  return spans;
}

/** Classify each column run as a bar letter, using only the rows of one band. */
function classifyBars(image: BitMatrix, runs: readonly Span[], band: Span): string | null {
  let minY = band.end;
  let maxY = band.start;
  const boundsList: Array<{ top: number; bottom: number }> = [];
  for (const run of runs) {
    let top = band.end;
    let bottom = band.start;
    for (let x = run.start; x < run.end; x++) {
      for (let y = band.start; y < band.end; y++) {
        if (!image.get(x, y)) continue;
        if (y < top) top = y;
        if (y + 1 > bottom) bottom = y + 1;
      }
    }
    if (top === band.end) return null;
    minY = Math.min(minY, top); maxY = Math.max(maxY, bottom);
    boundsList.push({ top, bottom });
  }
  if (maxY <= minY) return null;
  const centre = (minY + maxY) / 2;
  const verticalUnit = (maxY - minY) / 8;

  let bars = '';
  for (const { top, bottom } of boundsList) {
    let best: string | null = null;
    let bestScore = Infinity;
    for (const letter of Object.keys(BAR_ROWS)) {
      const [rowTop, rowBottom] = BAR_ROWS[letter];
      const expectedTop = centre + (rowTop - 4) * verticalUnit;
      const expectedBottom = centre + (rowBottom - 4) * verticalUnit;
      const score = Math.abs(top - expectedTop) + Math.abs(bottom - expectedBottom);
      if (score < bestScore) { bestScore = score; best = letter; }
    }
    if (best === null || bestScore > Math.max(verticalUnit * 2.4, 1.5)) return null;
    bars += best;
  }
  return bars;
}

/** The bar string of one candidate and the image area that gives it. */
interface Candidate {
  bars: string;
  columns: Span;
  rows: Span;
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Find all PostBar candidates. A candidate is a group of
 * column runs with a profile's bar count. A space of two bar widths or more
 * separates it from other dark pixels. The camera profile also requires that
 * space between the candidate and the left and right image edges.
 */
function findCandidates(image: BitMatrix, camera: boolean): Candidate[] {
  if (image.width < 3 || image.height < 4 || image.width > 20000 || image.height > 20000) return [];
  const darkRow = (y: number, runs: readonly Span[]): boolean => {
    for (const run of runs) {
      for (let x = run.start; x < run.end; x++) if (image.get(x, y)) return true;
    }
    return false;
  };
  // Search the full height first. Then search each horizontal band alone, so
  // that a mark above or below a symbol does not join its columns.
  const whole: Span = { start: 0, end: image.height };
  const rowBands = darkSpans(0, image.height, (y) => darkRow(y, [{ start: 0, end: image.width }]));
  const regions = rowBands.length > 1 ? [whole, ...rowBands] : [whole];
  const barCounts = new Set(Object.values(PROFILES).map(profileBarCount));

  const candidates: Candidate[] = [];
  for (const region of regions) {
    const runs = darkSpans(0, image.width, (x) => {
      for (let y = region.start; y < region.end; y++) if (image.get(x, y)) return true;
      return false;
    });
    for (const count of barCounts) {
      for (let first = 0; first + count <= runs.length; first++) {
        const group = runs.slice(first, first + count);
        const widths = group.map((run) => run.end - run.start).sort((a, b) => a - b);
        const quiet = widths[widths.length >> 1] * 2;

        const before = first > 0 ? runs[first - 1].end : camera ? 0 : -Infinity;
        const after = first + count < runs.length ? runs[first + count].start : camera ? image.width : Infinity;
        if (group[0].start - before < quiet || after - group[count - 1].end < quiet) continue;
        // A group that holds all the runs has no other pixels to separate.
        if (count < runs.length
          && group.some((run, i) => i > 0 && run.start - group[i - 1].end >= quiet)) continue;

        // Join row spans that are closer than the quiet distance.
        const bands: Span[] = [];
        for (const span of darkSpans(region.start, region.end, (y) => darkRow(y, group))) {
          const last = bands[bands.length - 1];
          if (last && span.start - last.end < quiet) last.end = span.end;
          else bands.push(span);
        }
        // A scratch can cut the bars of one symbol. Also read the full height.
        if (bands.length > 1) bands.push({ start: bands[0].start, end: bands[bands.length - 1].end });
        const columns = { start: group[0].start, end: group[count - 1].end };
        for (const band of bands) {
          const bars = classifyBars(image, group, band);
          if (bars !== null) candidates.push({ bars, columns, rows: band });
        }
      }
    }
  }
  return candidates;
}

export interface PostBarOptions {
  profile?: 'camera';
}

/** Decode a PostBar raster, trying every known profile. Returns [] if none match. */
export function decodePostBar(image: BitMatrix, options: PostBarOptions = {}): PostBarDecodeResult[] {
  const readings: Array<Candidate & { result: PostBarDecodeResult }> = [];
  for (const candidate of findCandidates(image, options.profile === 'camera')) {
    for (const profile of Object.values(PROFILES)) {
      const result = decodeProfile(profile, candidate.bars);
      if (result) readings.push({ ...candidate, result });
    }
  }
  const results: PostBarDecodeResult[] = [];
  const seen = new Set<string>();
  for (const { result, columns, rows } of readings) {
    // Readings of the same area show one symbol. Drop those with more corrections.
    if (readings.some((other) => other.result.corrections < result.corrections
      && overlaps(other.columns, columns) && overlaps(other.rows, rows))) continue;
    const key = JSON.stringify(result);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(result);
  }
  return results;
}
