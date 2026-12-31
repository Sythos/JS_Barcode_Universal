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
 * DX film edge barcode (Kodak, 1983/1990). The latent-image two-track code
 * printed along the edge of 35mm film below the sprocket holes: a fixed
 * "clock" track for scanner synchronization and a "data" track carrying the
 * film's DX product/generation code and, every half frame, the frame number.
 *
 * Structure verified directly from US Patent 4,965,628A ("Photographic Film
 * With Latent Image Multi-Field Bar Code and Eye-Readable Symbols," Eastman
 * Kodak, filed 1989, granted 1990) — read from its own page images, not
 * automated text extraction. The patent's own high-level summary states a
 * 7-bit frame-number field, which conflicts with the field width actually
 * used by every real-world sample and by the only known open-source
 * implementation; the field widths and separator-bit positions below follow
 * the real, working structure (6-bit frame number, one separator bit after
 * the product code, one after the half-frame flag), cross-checked against
 * Wikipedia's "DX encoding" article (itself citing a 2017 peer-reviewed
 * archival-science paper analyzing real film samples) and confirmed against
 * Zint's dxfilmedge.c as a black-box behavioural reference — not copied from
 * it. See `licenses/dx-film-edge-barcode.license`.
 *
 * @module oned/dxfilmedge
 */

import { BitMatrix } from '../core/bit-matrix.js';
import { EncodeError, FormatError } from '../core/errors.js';

const START_PATTERN = '101010'; // 6 bits
const STOP_PATTERN = '0101'; // 4 bits
const SHORT_LENGTH = 23; // no frame info: 6 + 7 + 1 + 4 + 1 + 4
const LONG_LENGTH = 31; // with frame info: 6 + 7 + 1 + 4 + 6 + 1 + 1 + 1 + 4

function clockTrack(length) {
  // The clock track carries no data: a fixed synchronization pattern
  // determined purely by the data track's length (short/no-frame-info vs
  // long/with-frame-info), reproduced from Zint's dxfilmedge.c as a
  // black-box behavioural reference.
  if (length === SHORT_LENGTH) return '11111010101010101010111';
  if (length === LONG_LENGTH) return '1111101010101010101010101010111';
  return null;
}

// Run widths of each clock track: 5 dark modules, single modules, 3 dark modules.
const CLOCK_WIDTHS = [SHORT_LENGTH, LONG_LENGTH].map((length) => ({
  length,
  widths: clockTrack(length).match(/1{2,}|0|1/g).map((run) => run.length),
}));

function toBits(value, width) {
  let bits = '';
  for (let shift = width - 1; shift >= 0; shift--) bits += (value >> shift) & 1;
  return bits;
}

function fromBits(bits) {
  return parseInt(bits, 2);
}

export interface DXFilmEdgeFields {
  productCode: number;
  generation: number;
  frameNumber?: number;
  halfFrame?: boolean;
}

/**
 * Encode a DX film edge barcode.
 *
 * @param {{productCode: number, generation: number, frameNumber?: number, halfFrame?: boolean}} fields
 * `productCode` (1-127) and `generation` (0-15) together form the DX
 * product/generation number. `frameNumber` (0-63), when supplied, adds the
 * half-frame-interval frame field and `halfFrame` flags the odd half of a
 * pair.
 * @returns {BitMatrix} Two rows: clock track (row 0), data track (row 1).
 */
export function encodeDXFilmEdge(fields) {
  const productCode = fields?.productCode;
  const generation = fields?.generation;
  if (!Number.isInteger(productCode) || productCode < 1 || productCode > 127) {
    throw new EncodeError('DX film edge productCode must be an integer 1-127');
  }
  if (!Number.isInteger(generation) || generation < 0 || generation > 15) {
    throw new EncodeError('DX film edge generation must be an integer 0-15');
  }
  const hasFrame = fields.frameNumber !== undefined && fields.frameNumber !== null;
  let frameNumber = 0;
  if (hasFrame) {
    frameNumber = fields.frameNumber;
    if (!Number.isInteger(frameNumber) || frameNumber < 0 || frameNumber > 63) {
      throw new EncodeError('DX film edge frameNumber must be an integer 0-63');
    }
  } else if (fields.halfFrame) {
    throw new EncodeError('DX film edge halfFrame requires frameNumber to be set');
  }

  let data = START_PATTERN;
  data += toBits(productCode, 7);
  data += '0'; // separator between product code and generation
  data += toBits(generation, 4);
  if (hasFrame) {
    data += toBits(frameNumber, 6);
    data += fields.halfFrame ? '1' : '0';
    data += '0'; // separator between half-frame flag and parity
  }

  let parity = 0;
  for (let i = START_PATTERN.length; i < data.length; i++) if (data[i] === '1') parity ^= 1;
  data += String(parity);
  data += STOP_PATTERN;

  const expected = hasFrame ? LONG_LENGTH : SHORT_LENGTH;
  if (data.length !== expected) {
    throw new EncodeError('DX film edge: internal bit layout mismatch');
  }
  const clock = clockTrack(data.length);

  const matrix = new BitMatrix(data.length, 2);
  for (let x = 0; x < data.length; x++) {
    if (clock[x] === '1') matrix.set(x, 0);
    if (data[x] === '1') matrix.set(x, 1);
  }
  return matrix;
}

export interface DXFilmEdgeDecodeResult {
  format: 'dxfilmedge';
  productCode: number;
  generation: number;
  frameNumber?: number;
  halfFrame?: boolean;
}

function decodeTrack(matrix, row) {
  let bits = '';
  for (let x = 0; x < matrix.width; x++) bits += matrix.get(x, row) ? '1' : '0';
  return bits;
}

function decodeFromBits(clock: string, data: string): DXFilmEdgeDecodeResult | null {
  const length = data.length;
  if (length !== SHORT_LENGTH && length !== LONG_LENGTH) return null;
  if (clock !== clockTrack(length)) return null;
  if (data.slice(0, START_PATTERN.length) !== START_PATTERN) return null;
  if (data.slice(-STOP_PATTERN.length) !== STOP_PATTERN) return null;

  let parity = 0;
  for (let i = START_PATTERN.length; i < data.length - STOP_PATTERN.length - 1; i++) {
    if (data[i] === '1') parity ^= 1;
  }
  const parityBit = data[data.length - STOP_PATTERN.length - 1];
  if (String(parity) !== parityBit) return null;

  let cursor = START_PATTERN.length;
  const productCode = fromBits(data.slice(cursor, cursor + 7)); cursor += 7;
  cursor += 1; // separator
  const generation = fromBits(data.slice(cursor, cursor + 4)); cursor += 4;

  const result: DXFilmEdgeDecodeResult = { format: 'dxfilmedge', productCode, generation };
  if (length === LONG_LENGTH) {
    const frameNumber = fromBits(data.slice(cursor, cursor + 6)); cursor += 6;
    const halfFrame = data[cursor] === '1'; cursor += 1;
    Object.assign(result, { frameNumber, halfFrame });
  }
  return Object.freeze(result);
}

/** Decode one DX film edge symbol from a 2-row, one-pixel-per-module BitMatrix. Returns `null` if not a valid symbol. */
export function decodeDXFilmEdgeMatrix(matrix): DXFilmEdgeDecodeResult | null {
  if (!matrix || matrix.height !== 2) return null;
  return decodeFromBits(decodeTrack(matrix, 0), decodeTrack(matrix, 1));
}

export interface DXFilmEdgeOptions {
  profile?: 'camera';
}

interface DXFilmEdgeSpan {
  left: number; // first pixel column of the symbol
  right: number; // first pixel column after the symbol
  length: number; // modules
}

/** Find every run sequence in one image row that has the shape of a clock track. */
function findClockSpans(image, y: number): DXFilmEdgeSpan[] {
  // edges[i] to edges[i + 1] is one run. Even runs are dark, odd runs are light.
  const edges: number[] = [];
  let dark = false;
  for (let x = 0; x < image.width; x++) {
    if (image.get(x, y) !== dark) {
      edges.push(x);
      dark = !dark;
    }
  }
  if (dark) edges.push(image.width);

  const spans: DXFilmEdgeSpan[] = [];
  for (const { length, widths } of CLOCK_WIDTHS) {
    for (let first = 0; first + widths.length < edges.length; first += 2) {
      const left = edges[first];
      const right = edges[first + widths.length];
      const pitch = (right - left) / length;
      if (pitch < 1) continue;
      const tolerance = pitch / 2 + 0.5;
      if (widths.every((width, i) => Math.abs(edges[first + i + 1] - edges[first + i] - width * pitch) < tolerance)) {
        spans.push({ left, right, length });
      }
    }
  }
  return spans;
}

/** Sample one pixel row at the module centres of a symbol span. */
function sampleTrack(image, { left, right, length }: DXFilmEdgeSpan, y: number): string {
  const pitch = (right - left) / length;
  let bits = '';
  for (let i = 0; i < length; i++) bits += image.get(Math.floor(left + (i + 0.5) * pitch), y) ? '1' : '0';
  return bits;
}

/** Return the rows `[top, bottom)` around `y` that give the same module samples. */
function trackBand(image, span: DXFilmEdgeSpan, y: number, bits: string) {
  let top = y, bottom = y + 1;
  while (top > 0 && sampleTrack(image, span, top - 1) === bits) top--;
  while (bottom < image.height && sampleTrack(image, span, bottom) === bits) bottom++;
  return { top, bottom };
}

/**
 * True when the dark pixels in row `y` continue for half a module beyond one end
 * of the symbol. A dark object after a light gap does not extend the track.
 */
function trackExtends(image, { left, right, length }: DXFilmEdgeSpan, y: number): boolean {
  const reach = Math.ceil((right - left) / length / 2);
  let before = 0, after = 0;
  while (before < reach && image.get(left - 1 - before, y)) before++;
  while (after < reach && image.get(right + after, y)) after++;
  return before === reach || after === reach;
}

/** True when both sides of the symbol have a light margin inside the image. */
function hasQuietZones(image, { left, right }: DXFilmEdgeSpan, top: number, bottom: number, margin: number): boolean {
  if (left < margin || image.width - right < margin) return false;
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < margin; x++) {
      if (image.get(left - 1 - x, y) || image.get(right + x, y)) return false;
    }
  }
  return true;
}

/** Validate the data track above (`side` -1) or below (`side` 1) one clock band. */
function decodeBesideClock(
  image, span: DXFilmEdgeSpan, clock: string, band: { top: number; bottom: number }, side: number, camera: boolean,
): DXFilmEdgeDecodeResult | null {
  const clockHeight = band.bottom - band.top;
  const half = Math.floor(clockHeight / 2);
  const y = side > 0 ? band.bottom + half : band.top - 1 - half;
  if (y < 0 || y >= image.height) return null;

  const data = sampleTrack(image, span, y);
  const result = decodeFromBits(clock, data);
  if (!result) return null;

  // The data track must end where the clock track ends.
  if (trackExtends(image, span, y)) return null;

  // The two tracks must touch and must have the same height.
  const track = trackBand(image, span, y, data);
  const tolerance = Math.max(1, clockHeight / 4);
  const gap = side > 0 ? track.top - band.bottom : band.top - track.bottom;
  if (gap > tolerance || Math.abs(track.bottom - track.top - clockHeight) > tolerance) return null;

  if (camera) {
    const top = Math.min(band.top, track.top);
    const bottom = Math.max(band.bottom, track.bottom);
    // The margin on each side is two track heights.
    if (!hasQuietZones(image, span, top, bottom, Math.ceil(bottom - top))) return null;
  }
  return result;
}

/**
 * Locate and decode one DX film edge symbol in a clean binary raster at
 * arbitrary pixel scale. The reader finds the clock track (above the data
 * track, or below it) by its run widths. It takes the symbol bounds from that
 * track only, so dark objects apart from the symbol have no effect. The camera
 * profile also requires a light margin on each side of the symbol. Returns
 * `[]` if not found.
 */
export function decodeDXFilmEdge(image, options: DXFilmEdgeOptions = {}): DXFilmEdgeDecodeResult[] {
  if (!image || image.width < 1 || image.height < 2) return [];
  const camera = options.profile === 'camera';
  // The end row of the last clock band for each span. All rows of one band give
  // the same result, so the reader validates each band one time.
  const bandEnds = new Map<string, number>();

  for (let y = 0; y < image.height; y++) {
    for (const span of findClockSpans(image, y)) {
      const key = `${span.left}:${span.right}:${span.length}`;
      if (y < bandEnds.get(key)) continue;
      const clock = sampleTrack(image, span, y);
      if (clock !== clockTrack(span.length)) continue;
      const band = trackBand(image, span, y, clock);
      bandEnds.set(key, band.bottom);
      for (const side of [1, -1]) {
        const result = decodeBesideClock(image, span, clock, band, side, camera);
        if (result) return [result];
      }
    }
  }
  return [];
}
