/*!
 * Sythos Barcode Suite — tests
 *
 * MIT License
 *
 * Copyright (c) 2026 Sythos
 *
 * SPDX-License-Identifier: MIT
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { decode } from '../src/index.js';
import { LuminanceSource } from '../src/js/image/luminance.js';

// Count the reads of the grey buffer of the source that decode() creates.
// Each full-frame threshold pass reads the buffer once.
function countGreyReads(image, options) {
  const original = LuminanceSource.fromImageData;
  let reads = 0;
  LuminanceSource.fromImageData = (...args) => {
    const source = original.apply(LuminanceSource, args);
    const grey = source.grey;
    Object.defineProperty(source, 'grey', {
      get() { reads++; return grey; },
    });
    return source;
  };
  try {
    decode(image, options);
  } finally {
    LuminanceSource.fromImageData = original;
  }
  return reads;
}

test('decode creates at most one global bit matrix for all format fallbacks', () => {
  const width = 320;
  const height = 320;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = ((i * 2654435761) >>> 24) & 0xff;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const image = { data, width, height };
  const base = { binarizer: 'auto', tryHarder: false };
  const reference = countGreyReads(image, { ...base, formats: ['datamatrix'] });
  const fallbacks = countGreyReads(image, {
    ...base,
    formats: ['datamatrix', 'aztec', 'micropdf417', 'codablockf', 'code16k'],
  });
  assert.equal(fallbacks, reference);
});
