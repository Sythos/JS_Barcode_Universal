/*!
 * Sythos Barcode Suite — tests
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
 */

/**
 * Compile-time checks for the values of `DecodeResult`.
 * `tools/check-public-types.mjs` compiles this file. No test runner executes it.
 */

import type { DecodeResult } from '../../src/index.js';

declare const result: DecodeResult;

// Valid: results of specific formats, with their runtime values.
export const samples: DecodeResult[] = [
  { format: 'microqr', version: 'M1', mode: 'numeric', mask: 3, mirrored: false, formatCorrections: 0 },
  { format: 'microqr', version: 'M2', mode: 'alphanumeric' },
  { format: 'microqr', version: 'M3', mode: 'byte' },
  { format: 'microqr', version: 'M4', mode: 'kanji' },
  { format: 'qr', version: 40, mask: 7 },
  { format: 'rmqr', version: 1, mask: 4, name: 'R7x43' },
  { format: 'code16k', mode: 0, checksum: true, separatorHeight: 1, fnc1Positions: [] },
  { format: 'code16k', mode: 1, codewords: [1, 2], fnc1AtStart: true },
  { format: 'maxicode', mode: 5 },
  { format: 'telepen', mode: 'ascii' },
  { format: 'hanxin', version: 1, mode: 'text', mask: 3 },
  { format: 'dotcode', encoding: 'latin1', width: 13, height: 10 },
  { format: 'gs1databar-stacked', variant: 'stacked', checksum: 74, topHeight: 5 },
  { format: 'gs1databar-stacked-omnidirectional', variant: 'stacked-omnidirectional', separatorModules: 3 },
  { format: 'gs1databar-limited', variant: 'limited', checksum: 74, checksumValid: true, score: 1 },
  { format: 'gs1databar-expanded', variant: 'expanded', raw: '01', pairs: 5, dataCharacters: 9 },
  { format: 'micropdf417', variant: 1 },
  { format: 'aztec', eccPercent: 23 },
  { format: 'aztecrune', value: 55, dimension: 11 },
  { format: 'datamatrix', correctedErrors: 0, corners: [{ x: 0, y: 0 }] },
];

// Valid: check the format, then narrow the value without a cast.
if (result.format === 'microqr') {
  if (typeof result.version === 'string') {
    const version: 'M1' | 'M2' | 'M3' | 'M4' = result.version;
    void version;
  }
  if (typeof result.mode === 'string') {
    const mode: 'numeric' | 'alphanumeric' | 'byte' | 'kanji' | 'text' | 'ascii' = result.mode;
    void mode;
  }
}
if (result.format === 'code16k' && typeof result.mode === 'number') {
  const mode: 0 | 1 | 2 | 3 | 4 | 5 = result.mode;
  void mode;
}
if (result.format === 'gs1databar-limited') {
  if (typeof result.checksum === 'number') {
    const checksum: number = result.checksum;
    void checksum;
  }
  if (typeof result.variant === 'string') {
    const variant: string = result.variant;
    void variant;
  }
}

// Valid: structured fields have accurate types.
const blocks: readonly number[] | undefined = result.symbol?.dataBlockLengths;
const cornerX: number | undefined = result.corners?.[0]?.x;
const sampled: boolean | undefined = result.matrix?.get(0, 0);
void blocks;
void cornerX;
void sampled;

// Invalid: values that no decoder returns.
// @ts-expect-error Micro QR has no version M5.
export const badVersion: DecodeResult = { format: 'microqr', version: 'M5' };
// @ts-expect-error No decoder returns mode 6.
export const badMode: DecodeResult = { format: 'code16k', mode: 6 };
// @ts-expect-error No decoder returns mask 8.
export const badMask: DecodeResult = { format: 'qr', mask: 8 };
// @ts-expect-error No decoder returns this variant.
export const badVariant: DecodeResult = { format: 'gs1databar-limited', variant: 'other' };
