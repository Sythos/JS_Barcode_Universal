import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  decode,
  decodeCodablockF,
  detectAndDecodeCodablockF,
  encode,
  encodeCodablockF,
  listFormats,
  toImageData,
} from '../src/index.js';
import { BitMatrix } from '../src/js/core/bit-matrix.js';

test('Codablock-F writes and reads a stacked Code 128 payload', () => {
  const matrix = encodeCodablockF('CODEBLOCK-F / SYTHOS 12345', {
    rows: 3,
    columns: 12,
    rowHeight: 4,
  });
  assert.equal(matrix.height, 2 + 3 * 4 + 2);
  const result = decodeCodablockF(matrix);
  assert.equal(result.format, 'codablockf');
  assert.equal(result.text, 'CODEBLOCK-F / SYTHOS 12345');
  assert.equal(result.rows, 3);
  assert.equal(result.columns, 12);
  assert.equal(result.checksum, true);
});

test('Codablock-F detector and root image path preserve geometry checks', () => {
  const matrix = encodeCodablockF('STACKED DETECTOR', { rows: 2, columns: 10 });
  const detected = detectAndDecodeCodablockF(matrix);
  assert.ok(detected);
  assert.equal(detected.text, 'STACKED DETECTOR');
  assert.equal(detected.rows, 2);

  const image = toImageData(matrix.scale(2).withMargin(10));
  const root = decode(image, { formats: ['codablockf'] });
  assert.equal(root.length, 1);
  assert.equal(root[0].format, 'codablockf');
  assert.equal(root[0].text, 'STACKED DETECTOR');
});

test('Codablock-F rejects damaged rows and invalid dimensions', () => {
  const damaged = encodeCodablockF('DO NOT ACCEPT DAMAGE', { rows: 2, columns: 12 });
  damaged.flip(Math.floor(damaged.width / 2), 2);
  assert.throws(() => decodeCodablockF(damaged), /invalid|checks|framing/i);
  assert.throws(() => encodeCodablockF('x', { rows: 1 }), /rows/);
  assert.throws(() => encodeCodablockF('x', { columns: 3 }), /columns/);
  assert.equal(detectAndDecodeCodablockF(new BitMatrix(90, 20)), null);
});

test('Codablock-F is exposed by the registry and top-level dispatcher', () => {
  const entry = listFormats().find((format) => format.id === 'codablockf');
  assert.deepEqual(entry && { canWrite: entry.canWrite, canRead: entry.canRead }, {
    canWrite: true,
    canRead: true,
  });
  const matrix = encode('TOP LEVEL CODEBLOCK', { format: 'codablock-f', rows: 2, columns: 12 });
  assert.equal(decodeCodablockF(matrix).text, 'TOP LEVEL CODEBLOCK');
});

/** Return the pixel lines of a matrix, so that a test can change the layout. */
function toLines(matrix) {
  return Array.from({ length: matrix.height }, (_, y) =>
    Array.from({ length: matrix.width }, (_, x) => matrix.get(x, y)));
}

function fromLines(lines) {
  const matrix = new BitMatrix(lines[0].length, lines.length);
  lines.forEach((line, y) => line.forEach((dark, x) => { if (dark) matrix.set(x, y); }));
  return matrix;
}

function lightLines(width, count) {
  return Array.from({ length: count }, () => new Array(width).fill(false));
}

const LAYOUT_TEXT = 'ROW GEOMETRY 1234567890 ABCDEF';

/** A four-row symbol without writer metadata, at an integer module scale. */
function plainSymbol(rowHeight, scale, text = LAYOUT_TEXT) {
  return encodeCodablockF(text, { rows: 4, columns: 10, rowHeight }).scale(scale);
}

function assertRejected(lines) {
  const matrix = fromLines(lines);
  assert.equal(detectAndDecodeCodablockF(matrix), null);
  assert.throws(() => decodeCodablockF(matrix), /invalid|checks|framing/i);
}

test('Codablock-F reads a matrix without writer metadata', () => {
  for (const rowHeight of [1, 3]) {
    for (const scale of [1, 2, 3]) {
      const matrix = plainSymbol(rowHeight, scale).clone();
      assert.equal(matrix.codablockf, undefined);
      assert.equal(decodeCodablockF(matrix).text, LAYOUT_TEXT);
    }
  }
});

test('Codablock-F rejects swapped rows and missing bars without metadata', () => {
  for (const rowHeight of [1, 3]) {
    for (const scale of [1, 2, 3]) {
      const lines = toLines(plainSymbol(rowHeight, scale));
      const height = rowHeight * scale;
      const pitch = (rowHeight + 1) * scale;
      const rowTop = (row) => scale + row * pitch;

      const swapped = lines.slice();
      swapped.splice(rowTop(1), height, ...lines.slice(rowTop(2), rowTop(2) + height));
      swapped.splice(rowTop(2), height, ...lines.slice(rowTop(1), rowTop(1) + height));
      assertRejected(swapped);

      // The top bar, one inner separator and the bottom bar.
      for (const top of [0, rowTop(1) + height, lines.length - scale]) {
        const erased = lines.slice();
        erased.splice(top, scale, ...lightLines(lines[0].length, scale));
        assertRejected(erased);
        assertRejected([...lines.slice(0, top), ...lines.slice(top + scale)]);
      }
    }
  }
});

test('Codablock-F does not combine rows that do not touch', () => {
  const lines = toLines(plainSymbol(3, 2));
  const gap = lightLines(lines[0].length, 20);
  assertRejected([...lines.slice(0, 18), ...gap, ...lines.slice(18)]);

  // The upper half and the lower half come from two copies of one symbol.
  assertRejected([...lines.slice(0, 18), ...gap, ...lines.slice(16)]);
});

test('Codablock-F tolerates small damage on a scaled separator', () => {
  const matrix = plainSymbol(3, 3).clone();
  // Damage one of the three pixel lines and a few modules of the other lines.
  for (let x = 0; x < matrix.width; x++) matrix.unset(x, 12);
  for (let x = 30; x < 42; x++) matrix.unset(x, 13);
  assert.equal(decodeCodablockF(matrix).text, LAYOUT_TEXT);
});
