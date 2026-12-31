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

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decode, encode, listFormats, toImageData } from '../src/index.js';

// Review of the readers that do not use the shared 1D scanline path. No reader
// rejects a decoded symbol because of dark strips at the image edges: the
// default profile and the camera profile give the same result.
const GTIN = '00012345678905';
const LOCATING = {
  qr: ['HELLO 254'],
  microqr: ['12345'],
  frameqr: ['HELLO 254'],
  datamatrix: ['HELLO 254'],
  aztec: ['HELLO 254'],
  aztecrune: ['25', '025'],
  pdf417: ['HELLO 254'],
  codablockf: ['HELLO 254'],
  code16k: ['HELLO 254'],
};
// These detectors use the bounds of all the dark pixels in the image, so they
// need an isolated symbol. Move a format to LOCATING when its detector finds
// the symbol between other dark objects.
const ISOLATED = {
  compactpdf417: ['HELLO 254'],
  micropdf417: ['HELLO 254'],
  rmqr: ['HELLO 254'],
  maxicode: ['HELLO 254'],
  dotcode: ['HELLO 254'],
  hanxin: ['HELLO 254'],
  gs1composite: [{ linear: { format: 'databar14', value: GTIN }, data: '(17)260101' }, '17260101'],
  'gs1databar-stacked': [GTIN],
  'gs1databar-stacked-omnidirectional': [GTIN],
  'gs1databar-limited': [GTIN],
  'gs1databar-expanded': ['(01)98898765432106(3202)012345', '01988987654321063202012345'],
};

const SCALE = 2;
const MARGIN = 8;
// The strips leave a light run of four modules next to the symbol.
const STRIP = (MARGIN - 4) * SCALE;

function image(format, value, { left = 0, right = 0 } = {}) {
  const result = toImageData(encode(value, { format }), { scale: SCALE, margin: MARGIN });
  for (let y = 0; y < result.height; y++) {
    for (let x = 0; x < result.width; x++) {
      if (x >= left && x < result.width - right) continue;
      result.data.set([0, 0, 0, 255], (y * result.width + x) * 4);
    }
  }
  return result;
}

// Remove the columns of the strips. The pixels of the symbol do not change.
function crop(source, { left = 0, right = 0 }) {
  const width = source.width - left - right;
  const data = new Uint8ClampedArray(width * source.height * 4);
  for (let y = 0; y < source.height; y++) {
    const start = (y * source.width + left) * 4;
    data.set(source.data.subarray(start, start + width * 4), y * width * 4);
  }
  return { data, width, height: source.height };
}

function texts(format, source, profile) {
  return decode(source, { formats: [format], profile, binarizer: 'global' }).map((result) => result.text);
}

const EDGES = [{ left: STRIP }, { right: STRIP }, { left: STRIP, right: STRIP }];

test('the strip review contains each readable 2D and multi-row DataBar format', () => {
  const expected = listFormats()
    .filter((format) => format.canRead && (format.kind === '2D' || /^gs1databar-/.test(format.id)))
    .map((format) => format.id);
  assert.deepEqual([...Object.keys(LOCATING), ...Object.keys(ISOLATED)].sort(), expected.sort());
});

test('the camera guide gives the review result for each format', () => {
  const guide = readFileSync(new URL('../docs/guides/camera-reading.md', import.meta.url), 'utf8');
  const rows = [...guide.matchAll(/^\| `([^`]+)` \| (Finds the symbol|Needs an isolated symbol) \|$/gm)];
  assert.deepEqual(rows.map(([, format, result]) => [format, result]), [
    ...Object.keys(LOCATING).map((format) => [format, 'Finds the symbol']),
    ...Object.keys(ISOLATED).map((format) => [format, 'Needs an isolated symbol']),
  ]);
});

for (const [format, [value, text = value]] of Object.entries(LOCATING)) {
  test(`${format} reads a symbol with dark strips in the default and camera profiles`, () => {
    for (const profile of [undefined, 'camera']) {
      for (const edges of [{}, ...EDGES]) {
        assert.deepEqual(texts(format, image(format, value, edges), profile), [text], `${profile} ${JSON.stringify(edges)}`);
      }
    }
  });
}

for (const [format, [value, text = value]] of Object.entries(ISOLATED)) {
  test(`${format} needs an isolated symbol in the default and camera profiles`, () => {
    for (const profile of [undefined, 'camera']) {
      assert.deepEqual(texts(format, image(format, value), profile), [text], `${profile}`);
      for (const edges of EDGES) {
        const source = image(format, value, edges);
        assert.deepEqual(texts(format, source, profile), [], `${profile} ${JSON.stringify(edges)}`);
        // The strips are the only cause: the same pixels without them are read.
        assert.deepEqual(texts(format, crop(source, edges), profile), [text], `${profile} ${JSON.stringify(edges)} cropped`);
      }
    }
  });
}
