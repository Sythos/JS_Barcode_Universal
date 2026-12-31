import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decode, encode, toImageData } from '../src/index.js';
import {
  decodeDXFilmEdge,
  decodeDXFilmEdgeMatrix,
  encodeDXFilmEdge,
} from '../src/js/oned/dxfilmedge.js';

function rendered(matrix, options = {}) {
  return toImageData(matrix, { scale: 5, margin: 16, ...options });
}

test('encodeDXFilmEdge round-trips through the matrix decoder, with and without frame info', () => {
  const noFrame = encodeDXFilmEdge({ productCode: 79, generation: 7 });
  assert.equal(noFrame.width, 23);
  assert.equal(noFrame.height, 2);
  assert.deepEqual(decodeDXFilmEdgeMatrix(noFrame), {
    format: 'dxfilmedge', productCode: 79, generation: 7,
  });

  const withFrame = encodeDXFilmEdge({ productCode: 79, generation: 7, frameNumber: 23, halfFrame: true });
  assert.equal(withFrame.width, 31);
  assert.deepEqual(decodeDXFilmEdgeMatrix(withFrame), {
    format: 'dxfilmedge', productCode: 79, generation: 7, frameNumber: 23, halfFrame: true,
  });
});

test('encodeDXFilmEdge validates field ranges', () => {
  assert.throws(() => encodeDXFilmEdge({ productCode: 0, generation: 0 }), /productCode/);
  assert.throws(() => encodeDXFilmEdge({ productCode: 128, generation: 0 }), /productCode/);
  assert.throws(() => encodeDXFilmEdge({ productCode: 1, generation: 16 }), /generation/);
  assert.throws(() => encodeDXFilmEdge({ productCode: 1, generation: 0, frameNumber: 64 }), /frameNumber/);
  assert.throws(() => encodeDXFilmEdge({ productCode: 1, generation: 0, halfFrame: true }), /halfFrame/);
});

test('decodeDXFilmEdgeMatrix rejects a tampered parity bit and a tampered clock track', () => {
  const matrix = encodeDXFilmEdge({ productCode: 79, generation: 7 });

  const badParity = matrix.clone();
  const parityX = matrix.width - 4 - 1; // position just before the 4-bit stop pattern
  badParity.flip(parityX, 1);
  assert.equal(decodeDXFilmEdgeMatrix(badParity), null);

  const badClock = matrix.clone();
  badClock.flip(0, 0);
  assert.equal(decodeDXFilmEdgeMatrix(badClock), null);
});

test('DX Film Edge round-trips through the top-level dispatcher and image pipeline', () => {
  const matrix = encode({ productCode: 79, generation: 7, frameNumber: 23, halfFrame: true }, { format: 'dxfilmedge' });
  const [result] = decode(rendered(matrix), { formats: ['dxfilmedge'] });
  assert.equal(result.productCode, 79);
  assert.equal(result.generation, 7);
  assert.equal(result.frameNumber, 23);
  assert.equal(result.halfFrame, true);
});

test('image decode works across a range of scales and margins', () => {
  for (const scale of [3, 5, 8]) {
    for (const margin of [4, 15]) {
      for (const fields of [
        { productCode: 1, generation: 0 },
        { productCode: 127, generation: 15, frameNumber: 0, halfFrame: false },
        { productCode: 50, generation: 8, frameNumber: 63, halfFrame: true },
      ]) {
        const matrix = encodeDXFilmEdge(fields);
        const image = toImageData(matrix, { scale, margin });
        const [result] = decode(image, { formats: ['dxfilmedge'] });
        assert.ok(result, `scale=${scale} margin=${margin} ${JSON.stringify(fields)}`);
        assert.equal(result.productCode, fields.productCode);
        assert.equal(result.generation, fields.generation);
      }
    }
  }
});

test('DX Film Edge camera profile requires a measurable quiet zone', () => {
  const matrix = encodeDXFilmEdge({ productCode: 79, generation: 7, frameNumber: 23, halfFrame: true });
  const wide = rendered(matrix, { margin: 16 });
  assert.equal(decode(wide, { formats: ['dxfilmedge'], profile: 'camera' }).length, 1);

  const tight = rendered(matrix, { margin: 0 });
  assert.deepEqual(decode(tight, { formats: ['dxfilmedge'], profile: 'camera' }), []);
});

test('an unrequested DX Film Edge symbol is not returned when formats is restricted', () => {
  const matrix = encodeDXFilmEdge({ productCode: 79, generation: 7 });
  assert.deepEqual(decode(rendered(matrix), { formats: ['postbarc10'] }), []);
});

test('DX Film Edge rejects unrelated procedural raster without false positives', () => {
  let state = 0x1234abcd;
  for (let seed = 0; seed < 20; seed++) {
    state = (state * 1664525 + 1013904223 + seed) >>> 0;
    let local = state;
    const width = 80, height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      local = (local * 1664525 + 1013904223) >>> 0;
      const v = local >>> 24;
      data.set([v, v, v, 255], i * 4);
    }
    const result = decode({ data, width, height }, {
      formats: ['dxfilmedge'], tryHarder: true, binarizer: 'global',
    });
    assert.deepEqual(result, [], `noise seed ${seed}`);
  }
});

/** Return a copy of an image with one filled rectangle of the given grey level. */
function paint(image, x0, y0, width, height, level = 0) {
  const data = new Uint8ClampedArray(image.data);
  for (let y = y0; y < y0 + height; y++) {
    for (let x = x0; x < x0 + width; x++) data.set([level, level, level, 255], (y * image.width + x) * 4);
  }
  return { data, width: image.width, height: image.height };
}

/** Return a copy of an image with the rows `[top, bottom)` moved down on a light gap. */
function moveDown(image, top, bottom, offset) {
  const data = new Uint8ClampedArray(image.data);
  const stride = image.width * 4;
  data.fill(255, top * stride, (top + offset) * stride);
  data.set(image.data.subarray(top * stride, bottom * stride), (top + offset) * stride);
  return { data, width: image.width, height: image.height };
}

/** Return the pixel bounds of the dark pixels in a clean render. */
function darkBounds(image) {
  let left = image.width, right = 0, top = image.height, bottom = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4] < 128) {
        left = Math.min(left, x); right = Math.max(right, x + 1);
        top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      }
    }
  }
  return { left, right, top, bottom };
}

const CLUTTER_FIELDS = [
  { productCode: 79, generation: 7 },
  { productCode: 50, generation: 8, frameNumber: 63, halfFrame: true },
];

function readFields(image, profile) {
  return decode(image, { formats: ['dxfilmedge'], profile, binarizer: 'global' })
    .map((result) => [result.productCode, result.generation, result.frameNumber]);
}

test('DX Film Edge ignores dark objects outside the symbol and its margins', () => {
  for (const fields of CLUTTER_FIELDS) {
    const image = rendered(encodeDXFilmEdge(fields), { margin: 16 });
    const { top, bottom } = darkBounds(image);
    const height = bottom - top;
    const left = (source) => paint(source, 0, top, 8, height);
    const right = (source) => paint(source, source.width - 8, top, 8, height);
    const cluttered = {
      left: left(image),
      right: right(image),
      both: right(left(image)),
      above: paint(image, image.width >> 1, 0, 8, 8),
      below: paint(image, image.width >> 1, image.height - 8, 8, 8),
    };
    for (const [name, source] of Object.entries(cluttered)) {
      for (const profile of [undefined, 'camera']) {
        assert.deepEqual(
          readFields(source, profile),
          [[fields.productCode, fields.generation, fields.frameNumber]],
          `${name} ${profile ?? 'default'} ${JSON.stringify(fields)}`,
        );
      }
    }
  }
});

test('DX Film Edge camera profile rejects dark objects inside the margins', () => {
  for (const fields of CLUTTER_FIELDS) {
    const image = rendered(encodeDXFilmEdge(fields), { margin: 16 });
    const { left, right, top, bottom } = darkBounds(image);
    const height = bottom - top;
    const expected = [[fields.productCode, fields.generation, fields.frameNumber]];
    for (const x of [left - 9, right + 5]) {
      const source = paint(image, x, top, 4, height);
      assert.deepEqual(readFields(source), expected, `default x=${x}`);
      assert.deepEqual(readFields(source, 'camera'), [], `camera x=${x}`);
    }
  }
});

test('DX Film Edge ignores a detached dark object near one end of the data track', () => {
  for (const fields of CLUTTER_FIELDS) {
    const image = rendered(encodeDXFilmEdge(fields), { margin: 16 });
    const { left, right, top, bottom } = darkBounds(image);
    const trackHeight = (bottom - top) / 2;
    for (const gap of [1, 2]) {
      for (const x of [left - gap - 8, right + gap]) {
        assert.deepEqual(
          readFields(paint(image, x, top + trackHeight, 8, trackHeight)),
          [[fields.productCode, fields.generation, fields.frameNumber]],
          `gap=${gap} x=${x}`,
        );
      }
    }
  }
});

test('DX Film Edge validates each tall clock band only one time', () => {
  const matrix = encodeDXFilmEdge({ productCode: 79, generation: 7 });
  // A symbol without margins fails the camera profile. Count the pixel reads.
  const countReads = (trackHeight) => {
    let count = 0;
    const image = {
      width: matrix.width * 2,
      height: trackHeight * 2,
      get(x, y) {
        count++;
        return matrix.get(Math.floor(x / 2), Math.floor(y / trackHeight));
      },
    };
    assert.deepEqual(decodeDXFilmEdge(image, { profile: 'camera' }), []);
    return count;
  };
  // Double height gives about double reads. Quadratic work gives four times the reads.
  assert.ok(countReads(400) < countReads(200) * 3);
});

test('DX Film Edge finds a valid symbol below a rejected symbol in the same columns', () => {
  const valid = encodeDXFilmEdge({ productCode: 79, generation: 7 });
  const invalid = valid.clone();
  invalid.flip(valid.width - 5, 1); // parity bit
  // Rows 0 and 1 hold the invalid symbol, row 2 is light, rows 3 and 4 hold the valid symbol.
  const image = {
    width: valid.width,
    height: 5,
    get: (x, y) => (y < 2 ? invalid.get(x, y) : valid.get(x, y - 3)),
  };
  assert.deepEqual(decodeDXFilmEdge(image), [{ format: 'dxfilmedge', productCode: 79, generation: 7 }]);
});

test('DX Film Edge rejects clipped symbols and invalid track geometry', () => {
  for (const fields of CLUTTER_FIELDS) {
    const image = rendered(encodeDXFilmEdge(fields), { margin: 16 });
    const { left, right, top, bottom } = darkBounds(image);
    const width = right - left;
    const trackHeight = (bottom - top) / 2;
    const middle = top + trackHeight;
    const invalid = {
      'clipped left': paint(image, 0, top, left + 5, bottom - top, 255),
      'clipped right': paint(image, right - 5, top, image.width - right + 5, bottom - top, 255),
      'no clock track': paint(image, left, top, width, trackHeight, 255),
      'no data track': paint(image, left, middle, width, trackHeight, 255),
      'short data track': paint(image, left, bottom - 2, width, 2, 255),
      'gap between tracks': moveDown(image, middle, bottom, 4),
      'long data track': paint(image, right, middle, 10, trackHeight),
    };
    for (const [name, source] of Object.entries(invalid)) {
      assert.deepEqual(readFields(source), [], `${name} ${JSON.stringify(fields)}`);
    }
  }
});

test('DX Film Edge decodes at one pixel per module and with the data track above', () => {
  for (const fields of CLUTTER_FIELDS) {
    const matrix = encodeDXFilmEdge(fields);
    const image = rendered(matrix, { scale: 1, margin: 16 });
    assert.equal(readFields(image).length, 1, 'scale 1');

    const flipped = matrix.clone();
    for (let x = 0; x < matrix.width; x++) {
      if (matrix.get(x, 0) !== matrix.get(x, 1)) {
        flipped.flip(x, 0);
        flipped.flip(x, 1);
      }
    }
    assert.equal(readFields(rendered(flipped), 'camera').length, 1, 'data track above');
  }
});
