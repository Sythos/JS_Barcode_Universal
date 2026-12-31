import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { BitMatrix } from '../src/js/core/bit-matrix.js';
import { decode, encode, toImageData } from '../src/index.js';
import * as bundle from '../bundle/sythos-barcode.esm.js';
import {
  CODE16K_MAX_ROWS,
  CODE16K_MIN_ROWS,
  CODE16K_ROW_PAIRS,
  code16kDimensions,
  code16kModeNumber,
  decodeCode16K,
  detectAndDecodeCode16K,
  encodeCode16K,
  validateCode16KTables,
} from '../src/js/code16k/index.js';

test('Code 16K tables identify every legal row and preserve the 70-module width', () => {
  assert.deepEqual(validateCode16KTables(), []);
  assert.equal(CODE16K_ROW_PAIRS.length, CODE16K_MAX_ROWS);
  assert.equal(CODE16K_MIN_ROWS, 2);
  for (const pair of CODE16K_ROW_PAIRS) assert.equal(pair.length, 2);
  for (let row = 0; row < CODE16K_MAX_ROWS; row++) {
    const matrix = encodeCode16K(`ROW-${row + 1}`, { rows: CODE16K_MAX_ROWS });
    assert.equal(matrix.width, 70);
  }
});

test('Code 16K round-trips text, numeric compression and explicit row height', () => {
  const cases = [
    ['Hello Code 16K', {}],
    ['123456789012345678901234567890', { rows: 4, rowHeight: 5, separatorHeight: 2 }],
    ['Control\tValue', { mode: 'B', rows: 4 }],
    ['A\u0001Z', { mode: 'A', rows: 3 }],
  ];
  for (const [text, options] of cases) {
    const matrix = encodeCode16K(text, options);
    const result = decodeCode16K(matrix);
    assert.equal(result.format, 'code16k');
    assert.equal(result.text, text);
    assert.equal(result.checksum, true);
    assert.equal(result.columns, 5);
    const detected = detectAndDecodeCode16K(matrix);
    assert.ok(detected);
    assert.equal(detected.text, text);
    assert.equal(detected.moduleSize, 1);
  }
});

test('Code 16K public image API handles integer scaling and aliases', () => {
  const matrix = encode('PUBLIC CODE16K', { format: 'code16k' });
  const image = toImageData(matrix, { scale: 2, margin: 10 });
  const result = decode(image, { formats: ['code16k'], binarizer: 'global' });
  assert.equal(result.length, 1);
  assert.equal(result[0].format, 'code16k');
  assert.equal(result[0].text, 'PUBLIC CODE16K');

  const subpath = encodeCode16K('SUBPATH');
  assert.equal(decodeCode16K(subpath).text, 'SUBPATH');
});

test('Code 16K rejects damaged rows, bad checks and unsafe input', () => {
  const matrix = encodeCode16K('CHECKED DATA');
  const damaged = matrix.clone();
  damaged.flip(12, 4);
  assert.throws(() => decodeCode16K(damaged), /Code 16K/);
  assert.equal(detectAndDecodeCode16K(damaged), null);

  assert.throws(() => encodeCode16K('é'), /seven-bit ASCII/);
  assert.throws(() => encodeCode16K(new Uint8Array([0, 128])), /values from 0 to 127/);
  assert.throws(() => encodeCode16K('A'.repeat(200)), /between 2 and 16 rows|does not fit/);
  assert.throws(() => encodeCode16K('A', { rows: 1 }), /rows must be an integer in 2..16/);
  assert.throws(() => encodeCode16K('A', { mode: 5 }), /shift encoder/);
});

test('Code 16K detector rejects unrelated and incomplete matrices', () => {
  assert.equal(detectAndDecodeCode16K(new BitMatrix(70, 20)), null);
  const source = encodeCode16K('STRUCTURE');
  const cropped = new BitMatrix(source.width - 1, source.height);
  for (let y = 0; y < cropped.height; y++) {
    for (let x = 0; x < cropped.width; x++) if (source.get(x, y)) cropped.set(x, y);
  }
  assert.equal(detectAndDecodeCode16K(cropped), null);
});

test('Code 16K rejects an unsupported mode name', () => {
  for (const mode of ['kanji', 'numeric', 'a']) {
    assert.throws(() => encodeCode16K('1234', { mode }), { name: 'EncodeError', message: /mode must be A, B, C/ }, mode);
  }
  assert.doesNotThrow(() => encodeCode16K('1234', { mode: 'C' }));
});

const GS1_VALUE = '0100012345678905';
// The check characters (the last two values) are calculated by hand from the
// modulo-107 rules: the weights start at 2 for C1 and at 1 for C2.
const GS1_B_CODEWORDS = [10, 102, 99, 1, 0, 1, 23, 45, 67, 89, 5, 103, 103, 35, 91];
const GS1_C_CODEWORDS = [11, 102, 1, 0, 1, 23, 45, 67, 89, 5, 103, 103, 103, 4, 49];

/** Compile the TypeScript source in memory and import it. */
async function importTypeScript() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/ts/index.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    write: false,
    logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

/** Return each public write path with the readers of the same implementation. */
async function code16kPaths() {
  const implementations = [
    ['JavaScript', { decode, decodeCode16K, encode, encodeCode16K, toImageData }],
    ['TypeScript', await importTypeScript()],
    ['ESM bundle', bundle],
  ];
  return implementations.flatMap(([name, api]) => {
    const readImage = (matrix) => {
      const image = api.toImageData(matrix, { scale: 2, margin: 10 });
      const hits = api.decode(image, { formats: ['code16k'], binarizer: 'global' });
      assert.equal(hits.length, 1);
      return hits[0];
    };
    const readers = { read: api.decodeCode16K, readImage };
    return [
      { name: `${name} encodeCode16K`, write: (options) => api.encodeCode16K(GS1_VALUE, options), ...readers },
      ...['code16k', 'code-16k'].map((format) => ({
        name: `${name} encode ${format}`,
        write: (options) => api.encode(GS1_VALUE, { format, ...options }),
        ...readers,
      })),
    ];
  });
}

test('Code 16K writes GS1 data for each compatible GS1 request', async () => {
  const cases = [
    [{ gs1: true }, 3, GS1_B_CODEWORDS],
    [{ mode: 'B', gs1: true }, 3, GS1_B_CODEWORDS],
    [{ mode: 'C', gs1: true }, 4, GS1_C_CODEWORDS],
    [{ mode: 3, gs1: true }, 3, GS1_B_CODEWORDS],
    [{ mode: 4, gs1: true }, 4, GS1_C_CODEWORDS],
    [{ mode: 3 }, 3, GS1_B_CODEWORDS],
    [{ mode: 4 }, 4, GS1_C_CODEWORDS],
  ];
  for (const { name, write, read, readImage } of await code16kPaths()) {
    for (const [options, mode, codewords] of cases) {
      const label = `${name} ${JSON.stringify(options)}`;
      const matrix = write(options);
      const direct = read(matrix);
      assert.deepEqual(direct.codewords, codewords, label);
      assert.equal(direct.mode, mode, label);
      for (const hit of [direct, readImage(matrix)]) {
        assert.equal(hit.text, GS1_VALUE, label);
        assert.equal(hit.symbologyIdentifier, ']K1', label);
        assert.equal(hit.gs1, true, label);
      }
    }
  }
});

test('Code 16K rejects a GS1 request that conflicts with the mode', async () => {
  const paths = await code16kPaths();
  for (const mode of ['A', 0, 1, 2]) {
    const expected = { name: 'EncodeError', message: /does not support GS1 data/ };
    for (const { name, write } of paths) {
      assert.throws(() => write({ mode, gs1: true }), expected, `${name} ${mode}`);
    }
    assert.throws(() => code16kDimensions(GS1_VALUE, { mode, gs1: true }), expected, `${mode}`);
    assert.throws(() => code16kModeNumber(mode, true), expected, `${mode}`);
  }
  for (const mode of [5, 6]) {
    for (const { name, write } of paths) {
      assert.throws(() => write({ mode, gs1: true }), { name: 'EncodeError', message: /shift encoder/ }, `${name} ${mode}`);
    }
  }
});

test('Code 16K writes ordinary data without a GS1 request', async () => {
  const cases = [[undefined, 1], ['A', 0], ['B', 1], ['C', 2], [0, 0], [1, 1], [2, 2]];
  for (const { name, write, read, readImage } of await code16kPaths()) {
    for (const [mode, expected] of cases) {
      for (const gs1 of [undefined, false]) {
        const label = `${name} ${mode} ${gs1}`;
        const matrix = write({ mode, gs1 });
        const direct = read(matrix);
        assert.equal(direct.mode, expected, label);
        assert.equal(direct.codewords.includes(102), false, label);
        for (const hit of [direct, readImage(matrix)]) {
          assert.equal(hit.text, GS1_VALUE, label);
          assert.equal(hit.symbologyIdentifier, ']K0', label);
          assert.equal(hit.gs1, undefined, label);
        }
      }
    }
  }
});
