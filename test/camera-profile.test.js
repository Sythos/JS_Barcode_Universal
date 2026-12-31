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
import test from 'node:test';
import {
  decode, encode, encodeCode11, encodeDataBar14, encodeEAN13WithAddon, encodeMSI, listFormats, toImageData,
} from '../src/index.js';
import { code25CheckDigit } from '../src/js/oned/code25.js';
import { CODE128, CODE93 } from '../src/js/oned/patterns.js';
import { PLESSEY_DIGIT_PATTERNS, plesseyCheckDigits } from '../src/js/oned/plessey.js';
import { DECODERS } from '../src/js/oned/reader.js';
import { TELEPEN_START_VALUE, telepenPattern } from '../src/js/oned/telepen.js';

function raster(matrix, scale = 3) {
  return toImageData(matrix, { scale, margin: 6 });
}

function solid(width, height, value) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([value, value, value, 255], i);
  return { data, width, height };
}

function procedural(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = pixel(x, y);
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

function rotate90(image) {
  const data = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const destination = (x * image.height + (image.height - 1 - y)) * 4;
      const source = (y * image.width + x) * 4;
      data.set(image.data.subarray(source, source + 4), destination);
    }
  }
  return { data, width: image.height, height: image.width };
}

function rotateByDegrees(image, degrees) {
  const radians = degrees * Math.PI / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const width = Math.ceil(Math.abs(image.width * cos) + Math.abs(image.height * sin));
  const height = Math.ceil(Math.abs(image.width * sin) + Math.abs(image.height * cos));
  const data = new Uint8ClampedArray(width * height * 4);
  const sourceCenterX = (image.width - 1) / 2;
  const sourceCenterY = (image.height - 1) / 2;
  const destinationCenterX = (width - 1) / 2;
  const destinationCenterY = (height - 1) / 2;
  for (let y = 0; y < height; y++) {
    const dy = y - destinationCenterY;
    for (let x = 0; x < width; x++) {
      const dx = x - destinationCenterX;
      const sourceX = Math.round(cos * dx + sin * dy + sourceCenterX);
      const sourceY = Math.round(-sin * dx + cos * dy + sourceCenterY);
      if (sourceX < 0 || sourceX >= image.width || sourceY < 0 || sourceY >= image.height) continue;
      const source = (sourceY * image.width + sourceX) * 4;
      data.set(image.data.subarray(source, source + 4), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const readable = listFormats().filter((format) => format.canRead).map((format) => format.id);
const camera = (image, formats = readable) => decode(image, {
  formats, profile: 'camera', tryHarder: true, binarizer: 'global',
});

test('camera profile rejects empty, textured and noisy frames', () => {
  let state = 0x12345678;
  const frames = [
    solid(96, 64, 255), solid(96, 64, 0), solid(96, 64, 127),
    procedural(96, 64, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? 96 : 160),
    procedural(96, 64, () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state >>> 24;
    }),
    procedural(96, 64, (x, y) => Math.min(255, Math.max(0, 60 + x * 2 + y + (x - 48) ** 2 / 18))),
  ];
  for (const frame of frames) assert.deepEqual(camera(frame), []);
});

test('camera profile returns validated EAN parents, optional supplements and quality metadata', () => {
  const plain = camera(raster(encode('9781234567897', { format: 'ean13' })), ['ean13', 'ean2', 'ean5']);
  assert.equal(plain.length, 1);
  assert.equal(plain[0].format, 'ean13');
  assert.equal(plain[0].text, '9781234567897');
  assert.equal(plain[0].addon, undefined);
  assert.ok(plain[0].confidence >= 0.9);
  assert.equal(plain[0].quality.quietZone, true);
  assert.equal(plain[0].quality.checksum, true);
  assert.ok(plain[0].quality.rows >= 2);
  assert.equal(plain[0].quality.consistency, 1);
  assert.ok(plain[0].bounds.width > 90);
  assert.equal(plain[0].rotation, 0);

  const two = camera(raster(encodeEAN13WithAddon('9781234567897', '05')), ['ean13', 'ean2', 'ean5']);
  assert.equal(two.length, 1);
  assert.equal(two[0].format, 'ean13');
  assert.equal(two[0].addon?.format, 'ean2');
  assert.equal(two[0].addon?.text, '05');
  const five = camera(raster(encodeEAN13WithAddon('9781234567897', '52999')), ['ean13', 'ean2', 'ean5']);
  assert.equal(five.length, 1);
  assert.equal(five[0].addon?.format, 'ean5');
  assert.equal(five[0].addon?.text, '52999');
});

test('camera profile reads complete 1D symbols at quarter turns without accepting fragments', () => {
  const source = raster(encode('9781234567897', { format: 'ean13' }));
  const clockwise = camera(rotate90(source), ['ean13']);
  assert.equal(clockwise.length, 1);
  assert.equal(clockwise[0].format, 'ean13');
  assert.equal(clockwise[0].text, '9781234567897');
  assert.equal(clockwise[0].rotation, 90);
  const counterclockwise = camera(rotate90(rotate90(rotate90(source))), ['ean13']);
  assert.equal(counterclockwise.length, 1);
  assert.equal(counterclockwise[0].text, '9781234567897');
  assert.equal(counterclockwise[0].rotation, 270);

  const shortCode39 = camera(raster(encode('A', { format: 'code39' })), ['code39']);
  assert.equal(shortCode39.length, 1);
  assert.equal(shortCode39[0].text, 'A');

  const clipped = raster(encode('8410066143504', { format: 'ean13' }));
  for (let y = 0; y < clipped.height; y++) {
    for (let x = Math.floor(clipped.width / 2); x < clipped.width; x++) {
      const pixel = (y * clipped.width + x) * 4;
      clipped.data[pixel] = clipped.data[pixel + 1] = clipped.data[pixel + 2] = 255;
    }
  }
  assert.deepEqual(camera(clipped, ['ean13', 'code11', 'msi', 'codabar']), []);
});

test('camera profile detects all 45-degree orientations without mutating or duplicating input', () => {
  const source = raster(encode('9781234567897', { format: 'ean13' }));
  const original = Uint8ClampedArray.from(source.data);
  for (const rotation of [0, 45, 90, 135, 180, 225, 270, 315]) {
    const image = rotateByDegrees(source, rotation);
    const found = camera(image, ['ean13']);
    assert.equal(found.length, 1, `${rotation} degrees should produce one result`);
    assert.equal(found[0].text, '9781234567897');
    assert.equal(found[0].rotation, rotation);
  }
  assert.deepEqual(source.data, original, 'decode must preserve the original input');
});

test('camera profile skips diagonal rotations that exceed the image limits', () => {
  // A 16384 x 1 frame expands to about 11586 x 11586 pixels at 45 degrees.
  // The decoder must skip that rotation and must not throw.
  const wide = { data: new Uint8ClampedArray(16384 * 4).fill(255), width: 16384, height: 1 };
  const tall = { data: new Uint8ClampedArray(16384 * 4).fill(255), width: 1, height: 16384 };
  for (const image of [wide, tall]) {
    assert.deepEqual(camera(image, ['ean13']), []);
    assert.deepEqual(camera(image, ['qr', 'datamatrix']), []);
  }
});

test('camera profile preserves check-validated Code 11 and MSI reads', () => {
  const code11 = camera(raster(encodeCode11('12345', { checkDigit: true })), ['code11']);
  assert.equal(code11.length, 1);
  assert.equal(code11[0].format, 'code11');
  assert.equal(code11[0].text, '12345');
  assert.equal(code11[0].quality.checksum, true);

  const msi = camera(raster(encodeMSI('12345', { checkDigit: true })), ['msi']);
  assert.equal(msi.length, 1);
  assert.equal(msi[0].format, 'msi');
  assert.equal(msi[0].text, '12345');
  assert.equal(msi[0].quality.checksum, true);
});

test('camera profile prioritizes an EAN parent over coincidental 1D candidates', () => {
  const image = raster(encode('9781234567897', { format: 'ean13' }));
  const results = camera(image);
  assert.equal(results.length, 1, JSON.stringify(results));
  assert.equal(results[0].format, 'ean13');
  assert.equal(results[0].text, '9781234567897');
});

const STRIP_SCALE = 3;
const STRIP_MARGIN = 6 * STRIP_SCALE;
// Leaves a light run of four modules next to the symbol.
const CLEAR_STRIP = STRIP_MARGIN - 4 * STRIP_SCALE;

function darkStrips(image, { left = 0, right = 0 }) {
  const data = Uint8ClampedArray.from(image.data);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (x >= left && x < image.width - right) continue;
      data.set([0, 0, 0, 255], (y * image.width + x) * 4);
    }
  }
  return { data, width: image.width, height: image.height };
}

function mirror(image) {
  const data = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const source = (y * image.width + x) * 4;
      data.set(image.data.subarray(source, source + 4), (y * image.width + image.width - 1 - x) * 4);
    }
  }
  return { data, width: image.width, height: image.height };
}

const EDGES = [
  { left: CLEAR_STRIP }, { right: CLEAR_STRIP }, { left: CLEAR_STRIP, right: CLEAR_STRIP },
];

const STRIP_CASES = [
  { formats: ['ean13'], format: 'ean13', text: '9781234567897', matrix: encode('9781234567897', { format: 'ean13' }) },
  { formats: ['ean8'], format: 'ean8', text: '96385074', matrix: encode('96385074', { format: 'ean8' }) },
  { formats: ['upca'], format: 'upca', text: '036000291452', matrix: encode('036000291452', { format: 'upca' }) },
  { formats: ['upce'], format: 'upce', text: '01234565', matrix: encode('01234565', { format: 'upce' }) },
  { formats: ['isbn'], format: 'ean13', text: '9780306406157', matrix: encode('9780306406157', { format: 'ean13' }) },
  { formats: ['jan'], format: 'ean13', text: '4901234567894', matrix: encode('4901234567894', { format: 'ean13' }) },
  { formats: ['ean13', 'ean2'], format: 'ean13', text: '9781234567897', addon: '05', matrix: encodeEAN13WithAddon('9781234567897', '05') },
  { formats: ['ean13', 'ean5'], format: 'ean13', text: '9781234567897', addon: '52999', matrix: encodeEAN13WithAddon('9781234567897', '52999') },
];

function assertSymbol(image, entry, x, width, label) {
  const found = camera(image, entry.formats);
  assert.equal(found.length, 1, `${label}: ${JSON.stringify(found)}`);
  assert.equal(found[0].format, entry.format, label);
  assert.equal(found[0].text, entry.text, label);
  assert.equal(found[0].addon?.text, entry.addon, label);
  assert.equal(found[0].quality.quietZone, true, label);
  assert.equal(found[0].bounds.x, x, label);
  assert.equal(found[0].bounds.width, width, label);
}

test('camera profile measures EAN/UPC quiet zones next to the symbol', () => {
  for (const entry of STRIP_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    const width = entry.matrix.width * STRIP_SCALE;
    for (const edges of EDGES) {
      const image = darkStrips(source, edges);
      const label = `${entry.formats} ${JSON.stringify(edges)}`;
      assertSymbol(image, entry, STRIP_MARGIN, width, label);
      // A mirrored image is read in reverse.
      assertSymbol(mirror(image), entry, source.width - STRIP_MARGIN - width, width, `${label} reversed`);
    }
  }
});

test('camera profile reads EAN/UPC symbols with edge strips at quarter turns', () => {
  for (const entry of STRIP_CASES) {
    let image = darkStrips(raster(entry.matrix, STRIP_SCALE), EDGES[2]);
    for (const rotation of [90, 180, 270]) {
      image = rotate90(image);
      const found = camera(image, entry.formats);
      assert.equal(found.length, 1, `${entry.formats} ${rotation}: ${JSON.stringify(found)}`);
      assert.equal(found[0].text, entry.text);
      assert.equal(found[0].addon?.text, entry.addon);
      // A half turn is also a reversed read of the native orientation.
      assert.equal(found[0].rotation, rotation);
      assert.equal(found[0].bounds.width, entry.matrix.width * STRIP_SCALE);
    }
  }
});

test('camera profile bounds the parent when the supplement is not requested', () => {
  const image = darkStrips(raster(encodeEAN13WithAddon('9781234567897', '52999'), STRIP_SCALE), EDGES[2]);
  const entry = { formats: ['ean13'], format: 'ean13', text: '9781234567897' };
  assertSymbol(image, entry, STRIP_MARGIN, 95 * STRIP_SCALE, 'parent only');
});

test('camera profile rejects invalid quiet zones, clipped symbols and noise with strips', () => {
  for (const entry of STRIP_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    // Two modules and one pixel short of three modules enter the quiet zone.
    for (const size of [STRIP_MARGIN, STRIP_MARGIN - 2 * STRIP_SCALE, STRIP_MARGIN - 3 * STRIP_SCALE + 1]) {
      for (const edges of [{ left: size }, { right: size }, { left: size, right: size }]) {
        const label = `${entry.formats} ${JSON.stringify(edges)}`;
        const found = camera(darkStrips(source, edges), entry.formats);
        // A strip that touches a supplement destroys it. The parent stays valid.
        if (entry.addon && size === STRIP_MARGIN && !edges.left) {
          assert.deepEqual(found.map((result) => [result.text, result.addon]), [[entry.text, undefined]], label);
        } else {
          assert.deepEqual(found, [], label);
        }
      }
    }
    const clipped = darkStrips(source, { left: CLEAR_STRIP, right: Math.floor(source.width / 3) });
    assert.deepEqual(camera(clipped, entry.formats.slice(0, 1)).filter((found) => found.addon), []);
    if (!entry.addon) assert.deepEqual(camera(clipped, entry.formats), [], `${entry.formats} clipped`);
    const fragment = darkStrips(source, { left: Math.floor(source.width / 3), right: CLEAR_STRIP });
    assert.deepEqual(camera(fragment, entry.formats), [], `${entry.formats} fragment`);
  }
  let state = 0x12345678;
  const noise = procedural(321, 90, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  });
  assert.deepEqual(camera(darkStrips(noise, EDGES[2]), STRIP_CASES.flatMap((entry) => entry.formats)), []);
});

const START_PATTERN_CASES = [
  { formats: ['code128'], format: 'code128', text: 'ABC-123456', matrix: encode('ABC-123456', { format: 'code128' }) },
  { formats: ['gs1128'], format: 'gs1128', text: '(01)09501101530003', matrix: encode('(01)09501101530003', { format: 'gs1128' }) },
  { formats: ['code39'], format: 'code39', text: 'CODE-39', matrix: encode('CODE-39', { format: 'code39' }) },
  { formats: ['code32'], format: 'code32', text: '01234567', matrix: encode('01234567', { format: 'code32' }) },
  { formats: ['italian-pharmacode'], format: 'code32', text: '01234567', matrix: encode('01234567', { format: 'code32' }) },
  { formats: ['pzn'], format: 'pzn', text: '123456', matrix: encode('123456', { format: 'pzn' }) },
  { formats: ['pzn7'], format: 'pzn', text: '123456', matrix: encode('123456', { format: 'pzn' }) },
  { formats: ['pzn8'], format: 'pzn', text: '1234567', matrix: encode('1234567', { format: 'pzn', pzn8: true }) },
  { formats: ['code93'], format: 'code93', text: 'CODE93', matrix: encode('CODE93', { format: 'code93' }) },
  { formats: ['codabar'], format: 'codabar', text: '40156', matrix: encode('40156', { format: 'codabar' }) },
];

test('camera profile measures quiet zones next to Code 128, Code 39, Code 93 and Codabar', () => {
  for (const entry of START_PATTERN_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    const width = entry.matrix.width * STRIP_SCALE;
    for (const edges of EDGES) {
      const image = darkStrips(source, edges);
      const label = `${entry.formats} ${JSON.stringify(edges)}`;
      assertSymbol(image, entry, STRIP_MARGIN, width, label);
      // A mirrored image is read in reverse.
      assertSymbol(mirror(image), entry, source.width - STRIP_MARGIN - width, width, `${label} reversed`);
    }
  }
});

test('camera profile skips a dark object before the quiet zone', () => {
  const margin = 14;
  const offset = margin * STRIP_SCALE;
  for (const entry of START_PATTERN_CASES) {
    const source = toImageData(entry.matrix, { scale: STRIP_SCALE, margin });
    // Bars of about one module. The last bar ends four modules before the symbol.
    for (const bars of [[5], [6], [7, 5]]) {
      const data = Uint8ClampedArray.from(source.data);
      for (const bar of bars) {
        for (let y = 0; y < source.height; y++) {
          for (let x = offset - bar * STRIP_SCALE; x < offset - (bar - 1) * STRIP_SCALE; x++) {
            data.set([0, 0, 0, 255], (y * source.width + x) * 4);
          }
        }
      }
      const image = { data, width: source.width, height: source.height };
      assertSymbol(image, entry, offset, entry.matrix.width * STRIP_SCALE, `${entry.formats} ${bars}`);
    }
  }
});

test('camera profile rejects invalid start-pattern symbols with strips', () => {
  for (const entry of START_PATTERN_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    for (const size of [STRIP_MARGIN, STRIP_MARGIN - 2 * STRIP_SCALE, STRIP_MARGIN - 3 * STRIP_SCALE + 1]) {
      for (const edges of [{ left: size }, { right: size }, { left: size, right: size }]) {
        assert.deepEqual(camera(darkStrips(source, edges), entry.formats), [],
          `${entry.formats} ${JSON.stringify(edges)}`);
      }
    }
    const third = Math.floor(source.width / 3);
    for (const edges of [{ left: CLEAR_STRIP, right: third }, { left: third, right: CLEAR_STRIP }]) {
      assert.deepEqual(camera(darkStrips(source, edges), entry.formats), [], `${entry.formats} clipped`);
    }
  }
  let state = 0x12345678;
  const noise = procedural(321, 90, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  });
  assert.deepEqual(camera(darkStrips(noise, EDGES[2]), START_PATTERN_CASES.flatMap((entry) => entry.formats)), []);
});

// Replace one symbol character with a different valid character.
function replaceModules(matrix, start, pattern) {
  const copy = matrix.clone();
  let x = start;
  for (let i = 0; i < pattern.length; i++) {
    for (let k = 0; k < Number(pattern[i]); k++, x++) {
      for (let y = 0; y < copy.height; y++) {
        if (i % 2 === 0) copy.set(x, y);
        else copy.unset(x, y);
      }
    }
  }
  return copy;
}

test('camera profile rejects wrong Code 128 and Code 93 check characters with strips', () => {
  const code128 = encode('AB', { format: 'code128' });
  // Start, two data characters and then the checksum.
  const badChecksum = replaceModules(code128, 3 * 11, CODE128[0]);
  const code93 = encode('AB', { format: 'code93' });
  // Start, two data characters and then the check characters C and K.
  const badC = replaceModules(code93, 3 * 9, CODE93['0']);
  const badK = replaceModules(code93, 4 * 9, CODE93['0']);
  for (const [format, matrix] of [['code128', badChecksum], ['code93', badC], ['code93', badK]]) {
    for (const edges of EDGES) {
      const image = darkStrips(raster(matrix, STRIP_SCALE), edges);
      assert.deepEqual(camera(image, [format]), []);
      assert.deepEqual(camera(mirror(image), [format]), []);
    }
  }
});

// Code 32 and PZN symbols are also valid Code 39 symbols.
function assertNoFalseFormat(found, entry, label) {
  const allowed = new Set([entry.format]);
  if (entry.format === 'code32' || entry.format === 'pzn') allowed.add('code39');
  const formats = found.map((result) => result.format);
  assert.ok(formats.includes(entry.format), `${label}: ${formats}`);
  assert.deepEqual(formats.filter((format) => !allowed.has(format)), [], `${label}: ${formats}`);
}

test('camera profile with all 1D formats reads no false start-pattern format', () => {
  const linear = listFormats().filter((format) => format.canRead && format.kind === '1D')
    .map((format) => format.id);
  for (const entry of START_PATTERN_CASES) {
    for (const edges of [{}, EDGES[2]]) {
      const image = darkStrips(raster(entry.matrix, STRIP_SCALE), edges);
      assertNoFalseFormat(camera(image, linear), entry, `${entry.formats} ${JSON.stringify(edges)}`);
    }
  }
});

test('camera profile with all readable formats reads no false start-pattern format', () => {
  // A module of one pixel keeps the 2D detectors fast.
  for (const entry of START_PATTERN_CASES.filter((value) => value.formats[0] === value.format)) {
    const image = toImageData(entry.matrix, { scale: 1, margin: 4, barHeight: 8 });
    assertNoFalseFormat(camera(image), entry, `${entry.formats}`);
  }
});

const withCheck = { checkDigit: true };

function symbolCase(format, text, matrix, filters = [format]) {
  return filters.map((filter) => ({ formats: [filter], format, text, matrix }));
}

const code25 = (format, text = '1234567') => encode(text, { format, ...withCheck });

const NARROW_CASES = [
  ...symbolCase('itf', '12345678', encode('12345678', { format: 'itf' })),
  ...symbolCase('itf', '15400141288763', encode('1540014128876', { format: 'itf14' }), ['itf14']),
  ...symbolCase('itf6', '123457', encode('12345', { format: 'itf6' })),
  ...symbolCase('industrial2of5', '1234567', code25('industrial2of5'),
    ['industrial2of5', 'industrial-2-of-5', 'code2of5', 'standard2of5', 'standard-2-of-5']),
  ...symbolCase('iata2of5', '1234567', code25('iata2of5'), ['iata2of5', 'iata-2-of-5']),
  ...symbolCase('datalogic2of5', '1234567', code25('datalogic2of5'),
    ['datalogic2of5', 'data-logic-2-of-5', 'chinapost', 'china-post']),
  ...symbolCase('matrix2of5', '1234567', code25('matrix2of5'), ['matrix2of5', 'matrix-2-of-5']),
  ...symbolCase('code11', '12345', encodeCode11('12345', withCheck)),
  ...symbolCase('msi', '1234567', encodeMSI('1234567', withCheck)),
  ...symbolCase('plessey', '9F0C2', encode('9F0C2', { format: 'plessey' })),
  ...['A', 'B', 'C', 'D', 'E'].flatMap((type) => symbolCase('fim', type, encode(type, { format: 'fim' }),
    ['fim', 'facing-identification-mark'])),
];

test('camera profile measures quiet zones next to 2 of 5, Code 11, MSI, Plessey and FIM', () => {
  for (const entry of NARROW_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    const width = entry.matrix.width * STRIP_SCALE;
    for (const edges of EDGES) {
      const image = darkStrips(source, edges);
      const label = `${entry.formats} ${entry.text} ${JSON.stringify(edges)}`;
      assertSymbol(image, entry, STRIP_MARGIN, width, label);
      // A mirrored image is read in reverse.
      assertSymbol(mirror(image), entry, source.width - STRIP_MARGIN - width, width, `${label} reversed`);
    }
  }
});

test('camera profile rejects invalid narrow-element symbols with strips', () => {
  for (const entry of NARROW_CASES) {
    const source = raster(entry.matrix, STRIP_SCALE);
    for (const size of [STRIP_MARGIN, STRIP_MARGIN - 2 * STRIP_SCALE, STRIP_MARGIN - 3 * STRIP_SCALE + 1]) {
      for (const edges of [{ left: size }, { right: size }, { left: size, right: size }]) {
        assert.deepEqual(camera(darkStrips(source, edges), entry.formats), [],
          `${entry.formats} ${entry.text} ${JSON.stringify(edges)}`);
      }
    }
    // Cut at many positions, so that some cuts are in a wide space.
    for (let cut = STRIP_MARGIN + STRIP_SCALE; cut < source.width / 2; cut += STRIP_SCALE) {
      for (const edges of [{ left: cut, right: CLEAR_STRIP }, { left: CLEAR_STRIP, right: cut }]) {
        const image = darkStrips(source, edges);
        assert.deepEqual(camera(image, entry.formats), [],
          `${entry.formats} ${entry.text} clipped ${JSON.stringify(edges)}`);
      }
    }
  }
  let state = 0x12345678;
  const noise = procedural(321, 90, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  });
  const checker = procedural(321, 90, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? 96 : 160);
  const filters = NARROW_CASES.flatMap((entry) => entry.formats);
  assert.deepEqual(camera(darkStrips(noise, EDGES[2]), filters), []);
  for (const format of ['fim', 'plessey']) {
    for (const frame of [noise, checker]) {
      assert.deepEqual(camera(darkStrips(frame, EDGES[2]), [format]), [], format);
    }
  }
});

test('camera profile rejects wrong check values of 2 of 5, Code 11, MSI and Plessey with strips', () => {
  const wrong = (text) => `${text}${(code25CheckDigit(text) + 1) % 10}`;
  const cases = ['industrial2of5', 'iata2of5', 'datalogic2of5', 'matrix2of5']
    .map((format) => [format, encode(wrong('1234567'), { format })]);
  // The C check of 12345 is 5 and the MSI check of 1234567 is 4.
  cases.push(['code11', encodeCode11('123456', { checkDigit: false })]);
  cases.push(['msi', encodeMSI('12345670', { checkDigit: false })]);
  // Start, data digits and then the two check characters, each 16 modules wide.
  const plessey = encode('12', { format: 'plessey' });
  const [c1] = plesseyCheckDigits([1, 2]);
  cases.push(['plessey', replaceModules(plessey, 3 * 16, PLESSEY_DIGIT_PATTERNS[(c1 + 1) % 16])]);
  for (const [format, matrix] of cases) {
    for (const edges of EDGES) {
      const image = darkStrips(raster(matrix, STRIP_SCALE), edges);
      assert.deepEqual(camera(image, [format]), [], format);
      assert.deepEqual(camera(mirror(image), [format]), [], format);
    }
  }
});

test('camera profile skips a dark object before the quiet zone of a narrow-element symbol', () => {
  const margin = 20;
  const offset = margin * STRIP_SCALE;
  for (const entry of NARROW_CASES) {
    const source = toImageData(entry.matrix, { scale: STRIP_SCALE, margin });
    // Bars of one module that end six modules before the symbol.
    for (const bars of [[7], [9, 7], [13, 11, 9, 7]]) {
      const data = Uint8ClampedArray.from(source.data);
      for (const bar of bars) {
        for (let y = 0; y < source.height; y++) {
          for (let x = offset - bar * STRIP_SCALE; x < offset - (bar - 1) * STRIP_SCALE; x++) {
            data.set([0, 0, 0, 255], (y * source.width + x) * 4);
          }
        }
      }
      const image = { data, width: source.width, height: source.height };
      assertSymbol(image, entry, offset, entry.matrix.width * STRIP_SCALE, `${entry.formats} ${bars}`);
    }
  }
});

test('camera profile with all formats reads no false narrow-element format', () => {
  const linear = listFormats().filter((format) => format.canRead && format.kind === '1D')
    .map((format) => format.id);
  for (const entry of NARROW_CASES.filter((value) => value.formats[0] === value.format)) {
    // ITF-6 symbols are also valid ITF symbols.
    const allowed = entry.format === 'itf6' ? ['itf', 'itf6'] : [entry.format];
    for (const [image, formats] of [
      [raster(entry.matrix, STRIP_SCALE), linear],
      [darkStrips(raster(entry.matrix, STRIP_SCALE), EDGES[2]), linear],
      // A module of one pixel keeps the 2D detectors fast.
      [toImageData(entry.matrix, { scale: 1, margin: 10, barHeight: 8 }), readable],
    ]) {
      const found = camera(image, formats).map((result) => result.format);
      const label = `${entry.formats} ${entry.text}: ${found}`;
      assert.ok(found.includes(entry.format), label);
      assert.deepEqual(found.filter((format) => !allowed.includes(format)), [], label);
    }
  }
});

test('the FIM filter reads no part of a GS1-128 symbol', () => {
  for (const serial of ['0003', '0110', '0217', '0324', '0385', '0407']) {
    const matrix = encode(`(01)0950110153${serial}`, { format: 'gs1128' });
    const image = raster(matrix, STRIP_SCALE);
    assert.deepEqual(decode(image, { formats: ['fim'] }), [], serial);
    assert.deepEqual(camera(image, ['fim']), [], serial);
  }
});

test('camera profile reports a Code 39 check digit only when it tests one', () => {
  const image = raster(encode('CODE39', { format: 'code39' }), STRIP_SCALE);
  assert.equal(camera(image, ['code39'])[0].quality.checksum, null);
  const checked = raster(encode('CODE39', { format: 'code39', checkDigit: true }), STRIP_SCALE);
  const found = decode(checked, {
    formats: ['code39'], profile: 'camera', binarizer: 'global', checkDigit: true,
  });
  assert.equal(found[0].text, 'CODE39');
  assert.equal(found[0].quality.checksum, true);
});

const SPAN_MARGIN = 16;

// Telepen ends with a light module after the last bar. DataBar-14 starts with
// a light module before the first bar. `lead` and `trail` are the smallest
// valid quiet zones in modules, measured from the bars.
const telepenCase = (filter, format, text) => ({
  formats: [filter], format, text, matrix: encode(text, { format }), first: 0, lead: 4, trail: 11,
});
const dataBarCase = (filter, variant, text = '00012345678905') => ({
  formats: [filter], format: 'gs1databar14', text, matrix: encodeDataBar14(text, { variant }), first: 1, lead: 3, trail: 3,
});

const SPAN_CASES = [
  ...['telepen', 'telepen-alpha'].map((filter) => telepenCase(filter, 'telepen', 'TELEPEN-z')),
  ...['telepennumeric', 'telepen-numeric'].map((filter) => telepenCase(filter, 'telepennumeric', '00112738999X')),
  ...['gs1databar14', 'databar', 'gs1-databar14'].flatMap((filter) =>
    ['omnidirectional', 'truncated'].map((variant) => dataBarCase(filter, variant))),
];

/** Render with light runs of `left` and `right` modules between the bars and the strips. */
function spanImage(entry, left, right, margin = SPAN_MARGIN) {
  const full = toImageData(entry.matrix, { scale: STRIP_SCALE, margin });
  // Keep at most six light modules above and below the symbol. The scan rows
  // are far apart in a high image and can miss a truncated symbol.
  const cut = Math.max(0, margin - 6) * STRIP_SCALE;
  const source = {
    data: full.data.slice(cut * full.width * 4, (full.height - cut) * full.width * 4),
    width: full.width,
    height: full.height - 2 * cut,
  };
  const x = (margin + entry.first) * STRIP_SCALE;
  const width = (entry.matrix.width - 1) * STRIP_SCALE;
  const image = darkStrips(source, {
    left: left == null ? 0 : x - left * STRIP_SCALE,
    right: right == null ? 0 : source.width - x - width - right * STRIP_SCALE,
  });
  return { image, x, width };
}

test('camera profile measures quiet zones next to Telepen and DataBar-14', () => {
  for (const entry of SPAN_CASES) {
    const { lead, trail } = entry;
    for (const [left, right] of [[lead, null], [null, trail], [lead, trail], [12, 12]]) {
      const { image, x, width } = spanImage(entry, left, right);
      const label = `${entry.formats} ${left} ${right}`;
      assertSymbol(image, entry, x, width, label);
      // A mirrored image is read in reverse.
      assertSymbol(mirror(image), entry, image.width - x - width, width, `${label} reversed`);
    }
  }
});

test('camera profile reads DataBar-14 with narrow and wide quiet zones', () => {
  for (const variant of ['omnidirectional', 'truncated']) {
    const entry = dataBarCase('gs1databar14', variant);
    for (const margin of [1, 6, 40, 150]) {
      const { image, x, width } = spanImage(entry, null, null, margin);
      assertSymbol(image, entry, x, width, `${variant} ${margin}`);
    }
    for (const light of [3, 40, 140]) {
      const { image, x, width } = spanImage(entry, light, light, 150);
      assertSymbol(image, entry, x, width, `${variant} strips ${light}`);
    }
  }
});

test('camera profile rejects invalid Telepen and DataBar-14 symbols with strips', () => {
  for (const entry of SPAN_CASES) {
    const { lead, trail } = entry;
    for (const [left, right] of [
      [0, null], [1, null], [lead - 1, null], [null, 0], [null, 1], [null, trail - 1], [lead - 1, trail - 1],
    ]) {
      const { image } = spanImage(entry, left, right);
      assert.deepEqual(camera(image, entry.formats), [], `${entry.formats} ${left} ${right}`);
    }
  }
  for (const entry of SPAN_CASES.filter((value) => value.formats[0] === value.format)) {
    for (let cut = 1; cut < entry.matrix.width / 2; cut += 3) {
      for (const [left, right] of [[-cut, 12], [12, -cut]]) {
        const { image } = spanImage(entry, left, right);
        assert.deepEqual(camera(image, entry.formats), [], `${entry.formats} clipped ${left} ${right}`);
      }
    }
    // One changed module in the middle of the symbol.
    const damaged = entry.matrix.clone();
    for (let y = 0; y < damaged.height; y++) damaged.flip(48, y);
    const { image } = spanImage({ ...entry, matrix: damaged }, 12, 12);
    assert.deepEqual(camera(image, entry.formats), [], `${entry.formats} damaged`);
  }
  let state = 0x12345678;
  const noise = procedural(321, 90, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  });
  const checker = procedural(321, 90, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? 96 : 160);
  for (const frame of [noise, checker]) {
    assert.deepEqual(camera(darkStrips(frame, EDGES[2]), SPAN_CASES.flatMap((entry) => entry.formats)), []);
  }
});

test('camera profile rejects wrong Telepen and DataBar-14 check values with strips', () => {
  // Start, two data glyphs and then the check glyph, each 16 modules wide.
  const alpha = replaceModules(encode('AB', { format: 'telepen' }), 3 * 16, telepenPattern(1));
  const numeric = replaceModules(encode('1234', { format: 'telepennumeric' }), 3 * 16, telepenPattern(1));
  // The left half of one symbol and the right half of a different symbol.
  const dataBar = encodeDataBar14('00012345678905').clone();
  const other = encodeDataBar14('09501101530003');
  for (let y = 0; y < dataBar.height; y++) {
    for (let x = 49; x < dataBar.width; x++) if (dataBar.get(x, y) !== other.get(x, y)) dataBar.flip(x, y);
  }
  for (const [format, matrix, first] of [['telepen', alpha, 0], ['telepennumeric', numeric, 0], ['gs1databar14', dataBar, 1]]) {
    const { image } = spanImage({ matrix, first }, 12, 12);
    assert.deepEqual(camera(image, [format]), [], format);
    assert.deepEqual(camera(mirror(image), [format]), [], format);
  }
});

test('camera profile skips a false start before Telepen and DataBar-14', () => {
  for (const entry of SPAN_CASES) {
    const margin = 60;
    const { image, x, width } = spanImage(entry, null, null, margin);
    // A Telepen start glyph that ends 12 modules before the symbol.
    let bar = x - (12 + 13) * STRIP_SCALE;
    [...telepenPattern(TELEPEN_START_VALUE)].slice(0, -1).forEach((modules, index) => {
      const end = bar + Number(modules) * STRIP_SCALE;
      for (let y = 0; index % 2 === 0 && y < image.height; y++) {
        for (let i = bar; i < end; i++) image.data.set([0, 0, 0, 255], (y * image.width + i) * 4);
      }
      bar = end;
    });
    assertSymbol(image, entry, x, width, `${entry.formats}`);
  }
});

test('camera profile with all 1D formats reads no false Telepen or DataBar-14 format', () => {
  const linear = listFormats().filter((format) => format.canRead && format.kind === '1D')
    .map((format) => format.id);
  for (const entry of SPAN_CASES.filter((value) => value.formats[0] === value.format)) {
    // The two Telepen modes have the same guards.
    const allowed = entry.format.startsWith('telepen') ? ['telepen', 'telepennumeric'] : [entry.format];
    const found = camera(spanImage(entry, 12, 12).image, [...linear, entry.format]).map((result) => result.format);
    assert.ok(found.includes(entry.format), `${entry.format}: ${found}`);
    assert.deepEqual(found.filter((format) => !allowed.includes(format)), [], `${entry.format}: ${found}`);
  }
});

test('every decoder of the shared 1D path has a strip test', () => {
  const tested = new Set([STRIP_CASES, START_PATTERN_CASES, NARROW_CASES, SPAN_CASES]
    .flat().map((entry) => entry.formats[0]));
  const identifiers = DECODERS.map(([id]) => id);
  assert.equal(identifiers.length, 23);
  assert.deepEqual(identifiers.filter((id) => !tested.has(id)), []);
});

const ALL_CASES = [...STRIP_CASES, ...START_PATTERN_CASES, ...NARROW_CASES, ...SPAN_CASES];
// The filter names of the shared 1D path that are not decoder identifiers.
const ALIASES = [
  'isbn', 'jan', 'gs1128', 'italian-pharmacode', 'pzn7', 'pzn8', 'itf14',
  'standard2of5', 'standard-2-of-5', 'code2of5', 'industrial-2-of-5', 'iata-2-of-5',
  'data-logic-2-of-5', 'chinapost', 'china-post', 'matrix-2-of-5', 'facing-identification-mark',
  'telepen-alpha', 'telepen-numeric', 'databar', 'gs1-databar14',
];
// The reader examines no check character for these formats in this table.
const NO_CHECKSUM = new Set(['code39', 'codabar', 'itf', 'fim']);
const TABLE_MARGIN = 16;
const LIGHT = 12;

/** Dark strips at the left and right edges. A `border` also has them above and below. */
function tableImage(entry, border = false, scale = STRIP_SCALE) {
  const image = toImageData(entry.matrix, { scale, margin: TABLE_MARGIN, barHeight: 12 * scale });
  const size = (TABLE_MARGIN - LIGHT) * scale;
  const framed = darkStrips(image, { left: size, right: size });
  for (let y = 0; border && y < image.height; y++) {
    if (y >= size && y < image.height - size) continue;
    for (let x = 0; x < image.width; x++) framed.data.set([0, 0, 0, 255], (y * image.width + x) * 4);
  }
  // Telepen and DataBar-14 have one light module that is not in the span.
  const width = entry.matrix.width - (entry.first === undefined ? 0 : 1);
  return { image: framed, x: (TABLE_MARGIN + (entry.first ?? 0)) * scale, width: width * scale };
}

test('camera profile reads each 1D identifier and alias with strips or a frame border', () => {
  const filters = new Set(ALL_CASES.map((entry) => entry.formats[0]));
  assert.deepEqual([...DECODERS.map(([id]) => id), ...ALIASES].filter((id) => !filters.has(id)), []);
  for (const entry of ALL_CASES) {
    for (const border of [false, true]) {
      const { image, x, width } = tableImage(entry, border);
      const label = `${entry.formats} ${entry.text} border ${border}`;
      assertSymbol(image, entry, x, width, label);
      const [{ bounds, rotation, quality, confidence }] = camera(image, entry.formats);
      const top = TABLE_MARGIN * STRIP_SCALE;
      assert.ok(bounds.y >= top && bounds.y + bounds.height <= image.height - top, `${label} ${JSON.stringify(bounds)}`);
      assert.ok(bounds.height > (image.height - 2 * top) / 2, `${label} ${JSON.stringify(bounds)}`);
      assert.equal(rotation, 0, label);
      const checksum = NO_CHECKSUM.has(entry.format) ? null : true;
      assert.equal(quality.checksum, checksum, label);
      assert.ok(quality.rows >= 3, label);
      assert.equal(quality.consistency, 1, label);
      assert.ok(Math.abs(confidence - (checksum ? 1 : 0.8)) < 1e-9, label);
    }
  }
});

test('camera profile with all readable formats gives one result for an image with strips', () => {
  // These symbols are also valid symbols of their base format.
  const BASE = { code32: 'code39', pzn: 'code39', itf6: 'itf' };
  // Telepen Numeric has the guards of Telepen Alpha and needs an explicit filter.
  const entries = ALL_CASES.filter((entry) => entry.formats[0] === entry.format && entry.format !== 'telepennumeric');
  for (const entry of new Map(entries.map((value) => [value.format, value])).values()) {
    // A module of one pixel keeps the 2D detectors fast.
    const found = camera(tableImage(entry, false, 1).image);
    const base = BASE[entry.format];
    assert.deepEqual(found.map((result) => result.format).sort(), [entry.format, ...(base ? [base] : [])].sort());
    assert.equal(found.find((result) => result.format === entry.format).text, entry.text);
  }
});

function noiseFrame(width, height, seed) {
  let state = seed;
  return procedural(width, height, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  });
}

const checkerFrame = (width, height, shift = 3) =>
  procedural(width, height, (x, y) => ((x >> shift) + (y >> shift)) % 2 ? 96 : 160);

test('camera profile reads nothing in noise and checkerboard frames with strips', () => {
  const linear = listFormats().filter((format) => format.canRead && format.kind === '1D')
    .map((format) => format.id);
  const strips = { left: 6, right: 6 };
  for (const frame of [noiseFrame(321, 90, 0x12345678), ...[2, 3, 4].map((shift) => checkerFrame(321, 90, shift))]) {
    assert.deepEqual(camera(darkStrips(frame, strips), linear), []);
  }
  // Small frames keep the 2D detectors fast.
  for (const frame of [noiseFrame(96, 40, 0x12345678), checkerFrame(96, 40)]) {
    assert.deepEqual(camera(darkStrips(frame, strips)), []);
  }
});

test('camera profile with all 1D formats reads nothing in clipped frames with strips', () => {
  const linear = listFormats().filter((format) => format.canRead && format.kind === '1D')
    .map((format) => format.id);
  for (const entry of ALL_CASES.filter((value) => value.formats[0] === value.format && !value.addon)) {
    const { image } = tableImage(entry);
    const third = Math.floor(image.width / 3);
    for (const edges of [{ left: third }, { right: third }]) {
      assert.deepEqual(camera(darkStrips(image, edges), linear), [], `${entry.format} ${JSON.stringify(edges)}`);
    }
  }
});

test('camera profile rejects MSI and Codabar reads whose element widths do not agree', () => {
  // A checkerboard at 225 degrees has bars and spaces of almost equal width.
  for (const size of [0, 6, 9]) {
    const image = darkStrips(checkerFrame(321, 90), { left: size, right: size });
    assert.deepEqual(camera(image, ['msi']), [], `strips ${size}`);
  }
  // Each frame gave a false Codabar character. The first one was at 225 degrees.
  for (const [width, height, seed] of [
    [160, 90, 64955], [96, 90, 473602713], [160, 90, 3388970315], [240, 90, 3352094653],
  ]) {
    const image = darkStrips(noiseFrame(width, height, seed), { left: 6, right: 6 });
    assert.deepEqual(camera(image, ['codabar']), [], `${width}x${height} ${seed}`);
  }
});

test('camera profile reads short MSI and Codabar symbols at all orientations', () => {
  for (const [format, text, matrix] of [
    ['msi', '0', encodeMSI('0', withCheck)], ['msi', '9', encodeMSI('9', withCheck)],
    ['codabar', '+', encode('+', { format: 'codabar' })],
    ['codabar', '6', encode('6', { format: 'codabar', wideRatio: 2 })],
  ]) {
    for (const rotation of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const image = rotateByDegrees(toImageData(matrix, { scale: STRIP_SCALE, margin: 12, barHeight: 60 }), rotation);
      const found = camera(image, [format]);
      assert.deepEqual(found.map((result) => [result.text, result.rotation]), [[text, rotation]], `${format} ${text} ${rotation}`);
    }
  }
});
