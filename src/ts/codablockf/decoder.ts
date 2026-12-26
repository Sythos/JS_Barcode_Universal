/*
 * Sythos Barcode Suite — Codablock-F reader
 *
 * MIT License
 * Copyright (c) 2026 Sythos
 * SPDX-License-Identifier: MIT
 *
 * Original work. No code from any other barcode implementation.
 */

import { BitMatrix } from '../core/bit-matrix.js';
import { FormatError } from '../core/errors.js';
import {
  code128Checksum,
  code128CodewordsModules,
  code128ValueFromModules,
  decodeCode128Values,
  sampleModules,
  scanStackedRows,
} from '../stacked128/common.js';
import { codablockFChecks } from './encoder.js';

const START_A = 103;
const CODE_B = 100;
const STOP = 106;
const PAD = 103;
const MIN_COLUMNS = 4;
const MAX_COLUMNS = 62;
const MAX_SEPARATOR_HEIGHT = 16;
/** Share of the module centres that must be dark on a separator line. */
const SEPARATOR_DARK_RATIO = 0.9;

export interface CodablockFDecodeResult {
  readonly format: 'codablockf';
  readonly text: string;
  readonly rows: number;
  readonly columns: number;
  readonly moduleSize: number;
  readonly checksum: true;
}

interface ParsedRow {
  readonly indicator: number;
  readonly columns: number;
  readonly data: number[];
}

interface CodablockFMetadataHint {
  readonly rows: number;
  readonly columns: number;
  readonly rowHeight: number;
  readonly separatorHeight: number;
}

/** Adjacent pixel lines that hold the same row. */
interface RowBand {
  readonly x: number;
  readonly moduleSize: number;
  readonly parsed: ParsedRow;
  readonly top: number;
  bottom: number;
}

function parseRow(row: Uint8Array, start: number, moduleSize: number, columns: number): ParsedRow | null {
  const count = columns + 4;
  const moduleCount = 11 * count + 13;
  const modules = sampleModules(row, start, moduleSize, moduleCount);
  if (!modules) return null;
  let offset = 0;
  const startValue = code128ValueFromModules(modules, offset);
  if (startValue !== START_A) return null;
  offset += 11;
  const selector = code128ValueFromModules(modules, offset);
  if (selector !== CODE_B) return null;
  offset += 11;
  const indicator = code128ValueFromModules(modules, offset);
  if (indicator === null || indicator < 1 || indicator > 44) return null;
  offset += 11;
  const data: number[] = [];
  for (let i = 0; i < columns; i++) {
    const value = code128ValueFromModules(modules, offset);
    if (value === null || value === STOP) return null;
    data.push(value);
    offset += 11;
  }
  const rowCheck = code128ValueFromModules(modules, offset);
  if (rowCheck === null || rowCheck >= 103) return null;
  const withoutRowCheck = [START_A, CODE_B, indicator, ...data];
  if (code128Checksum(withoutRowCheck) !== rowCheck) return null;
  offset += 11;
  const stop = modules.slice(offset, offset + 13);
  if (stop !== code128CodewordsModules([STOP])) return null;
  return { indicator, columns, data };
}

function rowBits(matrix: BitMatrix, y: number): string {
  let bits = '';
  for (let x = 0; x < matrix.width; x++) bits += matrix.get(x, y) ? '1' : '0';
  return bits;
}

function allDark(matrix: BitMatrix, y: number): boolean {
  if (y < 0 || y >= matrix.height) return false;
  for (let x = 0; x < matrix.width; x++) if (!matrix.get(x, y)) return false;
  return true;
}

function decodeRows(
  rowsByNumber: readonly ParsedRow[],
  rows: number,
  columns: number,
  moduleSize: number,
): CodablockFDecodeResult | null {
  if (rowsByNumber.length !== rows || rows < 2 || rows > 44) return null;
  const stream = rowsByNumber.flatMap((entry) => entry.data);
  if (stream.length < 2) return null;
  const checks = codablockFChecks(stream.slice(0, -2));
  if (stream[stream.length - 2] !== checks[0] || stream[stream.length - 1] !== checks[1]) return null;
  const body = stream.slice(0, -2);
  while (body.length > 0 && body[body.length - 1] === PAD) body.pop();
  const decoded = decodeCode128Values(104, body);
  if (!decoded) return null;
  return {
    format: 'codablockf',
    text: decoded.text,
    rows,
    columns,
    moduleSize,
    checksum: true,
  };
}

/** Validate an encoder-shaped matrix row by row, including every row-height pixel. */
function decodeCanonical(matrix: BitMatrix, metadata: CodablockFMetadataHint): CodablockFDecodeResult | null {
  const { rows, columns, rowHeight, separatorHeight } = metadata;
  if (!Number.isInteger(rows) || rows < 2 || rows > 44 ||
      !Number.isInteger(columns) || columns < MIN_COLUMNS || columns > MAX_COLUMNS) return null;
  const expectedWidth = 11 * (columns + 4) + 13;
  const expectedHeight = 2 + rows * rowHeight + (rows - 1) * separatorHeight;
  if (matrix.width !== expectedWidth || matrix.height !== expectedHeight) return null;
  if (!allDark(matrix, 0) || !allDark(matrix, matrix.height - 1)) return null;
  const parsedRows: ParsedRow[] = [];
  for (let row = 0; row < rows; row++) {
    const y = 1 + row * (rowHeight + separatorHeight);
    const source = rowBits(matrix, y);
    const parsed = parseRow(Uint8Array.from(source, (bit) => bit === '1' ? 1 : 0), 0, 1, columns);
    if (!parsed || parsed.indicator !== (row === 0 ? rows : row)) return null;
    for (let offset = 1; offset < rowHeight; offset++) {
      if (rowBits(matrix, y + offset) !== source) return null;
    }
    parsedRows.push(parsed);
    if (row < rows - 1) {
      for (let offset = 0; offset < separatorHeight; offset++) {
        if (!allDark(matrix, y + rowHeight + offset)) return null;
      }
    }
  }
  return decodeRows(parsedRows, rows, columns, 1);
}

function isSeparatorLine(image: BitMatrix, band: RowBand, y: number): boolean {
  const modules = 11 * (band.parsed.columns + 4) + 13;
  const centre = Math.floor((band.moduleSize - 1) / 2);
  let dark = 0;
  for (let index = 0; index < modules; index++) {
    if (image.get(band.x + index * band.moduleSize + centre, y)) dark++;
  }
  return dark >= modules * SEPARATOR_DARK_RATIO;
}

/** Accept a separator between two rows. Allow less than one module of damaged lines. */
function separates(image: BitMatrix, upper: RowBand, lower: RowBand): boolean {
  const slack = Math.floor(upper.moduleSize / 2);
  const lines = lower.top - upper.bottom - 1;
  if (lines < 1 || lines > MAX_SEPARATOR_HEIGHT * upper.moduleSize + slack) return false;
  let dark = 0;
  for (let y = upper.bottom + 1; y < lower.top; y++) {
    if (isSeparatorLine(image, upper, y)) dark++;
  }
  return dark > 0 && lines - dark <= slack;
}

/** Find the outer bar above (step -1) or below (step 1) a row. */
function hasOuterBar(image: BitMatrix, band: RowBand, step: -1 | 1): boolean {
  const edge = step < 0 ? band.top : band.bottom;
  for (let offset = 1; offset <= Math.floor(band.moduleSize / 2) + 1; offset++) {
    if (isSeparatorLine(image, band, edge + step * offset)) return true;
  }
  return false;
}

/** Join the scanned lines into physical rows, in top-to-bottom order. */
function collectBands(image: BitMatrix): RowBand[] {
  const minimumModules = 11 * (MIN_COLUMNS + 4) + 13;
  const candidates = scanStackedRows(image, minimumModules, (row, start, moduleSize) => {
    for (let columns = MIN_COLUMNS; columns <= MAX_COLUMNS; columns++) {
      const parsed = parseRow(row, start, moduleSize, columns);
      if (parsed) return parsed;
    }
    return null;
  }, 2200);

  const bands: RowBand[] = [];
  for (const { x, y, moduleSize, parsed } of candidates) {
    const band = bands.find((entry) => entry.moduleSize === moduleSize &&
      Math.abs(entry.x - x) <= Math.floor(moduleSize / 2) &&
      y - entry.bottom <= moduleSize + 1 &&
      entry.parsed.indicator === parsed.indicator &&
      entry.parsed.columns === parsed.columns &&
      entry.parsed.data.every((value, index) => value === parsed.data[index]));
    if (band) band.bottom = y;
    else bands.push({ x, moduleSize, parsed, top: y, bottom: y });
  }
  return bands;
}

/**
 * Read a symbol from the raster only. The rows must be in order, have the same
 * geometry and touch each other through separator bars.
 */
function assemble(image: BitMatrix): CodablockFDecodeResult | null {
  const bands = collectBands(image);
  for (const first of bands) {
    const { indicator: rows } = first.parsed;
    const { moduleSize } = first;
    if (rows < 2 || !hasOuterBar(image, first, -1)) continue;
    const chain = [first];
    for (let row = 1; row < rows; row++) {
      const upper = chain[chain.length - 1];
      const lower = bands.find((entry) => entry.parsed.indicator === row &&
        entry.parsed.columns === first.parsed.columns &&
        entry.moduleSize === moduleSize &&
        Math.abs(entry.x - upper.x) <= Math.floor(moduleSize / 2) &&
        Math.abs((entry.bottom - entry.top) - (first.bottom - first.top)) <= moduleSize &&
        separates(image, upper, entry));
      if (!lower) break;
      chain.push(lower);
    }
    if (chain.length !== rows || !hasOuterBar(image, chain[rows - 1], 1)) continue;
    const decoded = decodeRows(chain.map((band) => band.parsed), rows, first.parsed.columns, moduleSize);
    if (decoded) return decoded;
  }
  return null;
}

/** Decode a Codablock-F matrix or throw when its structure is invalid. */
export function decodeCodablockF(matrix: BitMatrix): CodablockFDecodeResult {
  const metadata = (matrix as BitMatrix & { codablockf?: CodablockFMetadataHint }).codablockf;
  if (metadata) {
    const canonical = decodeCanonical(matrix, metadata);
    if (canonical) return canonical;
    throw new FormatError('Codablock-F: invalid rows, checks or Code 128 framing');
  }
  const result = assemble(matrix);
  if (!result) throw new FormatError('Codablock-F: invalid rows, checks or Code 128 framing');
  return result;
}

/** Locate and decode one Codablock-F symbol in a binarized raster. */
export function detectCodablockF(image: BitMatrix): CodablockFDecodeResult | null {
  return assemble(image);
}

/** Alias used by the generic image decoder. */
export const detectAndDecodeCodablockF = detectCodablockF;
