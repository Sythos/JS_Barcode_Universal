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

import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, encodeEAN13WithAddon, toImageData } from '../src/index.js';

const OPTIONS = { formats: ['ean13', 'ean2', 'ean5'], binarizer: 'global' };

const imageOf = (base, addon) => toImageData(encodeEAN13WithAddon(base, addon), { scale: 3, margin: 6 });

// Put two images of equal width on top of each other.
function stack(top, bottom) {
  assert.equal(top.width, bottom.width);
  const data = new Uint8ClampedArray(top.data.length + bottom.data.length);
  data.set(top.data, 0);
  data.set(bottom.data, top.data.length);
  return { data, width: top.width, height: top.height + bottom.height };
}

const addonTexts = (results) => results.map((result) => result.addon && result.addon.text).sort();

test('decode keeps two EAN-13 results that differ only in the EAN-5 supplement', () => {
  const results = decode(stack(imageOf('9781234567897', '52999'), imageOf('9781234567897', '51234')), OPTIONS);
  assert.equal(results.length, 2);
  assert.ok(results.every((result) => result.format === 'ean13' && result.text === '9781234567897'));
  assert.deepEqual(addonTexts(results), ['51234', '52999']);
});

test('decode keeps two EAN-13 results that differ only in the EAN-2 supplement', () => {
  const results = decode(stack(imageOf('9781234567897', '05'), imageOf('9781234567897', '12')), OPTIONS);
  assert.equal(results.length, 2);
  assert.deepEqual(addonTexts(results), ['05', '12']);
});

test('decode returns one result when the same symbol is read twice', () => {
  const image = imageOf('9781234567897', '52999');
  const results = decode(stack(image, image), OPTIONS);
  assert.equal(results.length, 1);
  assert.equal(results[0].addon.text, '52999');
});
