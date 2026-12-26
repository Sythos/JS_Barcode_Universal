import test from 'node:test';
import assert from 'node:assert/strict';
import { BitWriter } from '../src/js/core/bit-buffer.js';
import { BitMatrix } from '../src/js/core/bit-matrix.js';
import { FormatError } from '../src/js/core/errors.js';
import { GF256_QR } from '../src/js/core/galois-field.js';
import { rsEncode } from '../src/js/core/reed-solomon.js';
import { encodeRMQR } from '../src/js/rmqr/encoder.js';
import { decodeRMQR } from '../src/js/rmqr/decoder.js';
import { detectRMQR } from '../src/js/rmqr/detector.js';
import { RMQR_SIZES, dataModuleOrder, maskBit, validateTables, versionForSize } from '../src/js/rmqr/tables.js';

test('rMQR tables expose exactly the 32 standard geometries', () => {
  assert.equal(RMQR_SIZES.length, 32);
  assert.deepEqual(RMQR_SIZES[0], [43, 7]);
  assert.deepEqual(RMQR_SIZES.at(-1), [139, 17]);
  assert.deepEqual(validateTables(), []);
});

test('rMQR encoder and matrix decoder round-trip modes and ECC', () => {
  for (const [text, options] of [['123456789', { mode: 'numeric', version: 3 }], ['HELLO 123', { mode: 'alphanumeric', version: 4, ecc: 'H' }], ['Hello', { mode: 'byte', version: 2 }], ['é', { mode: 'byte', charset: 'utf-8', version: 1 }], ['あ', { mode: 'kanji', version: 1 }]]) {
    const matrix = encodeRMQR(text, options);
    const result = decodeRMQR(matrix);
    assert.equal(result.text, text);
    assert.equal(result.ecc, options.ecc || 'M');
  }
});

test('rMQR forced numeric mode round-trips every digit group length', () => {
  for (const text of ['0', '007', '0000', '12345', '9876543210']) {
    assert.equal(decodeRMQR(encodeRMQR(text, { mode: 'numeric' })).text, text);
  }
});

test('rMQR forced numeric mode rejects input that is not ASCII digits', () => {
  const invalid = ['12A', '123A56', '-12', '+12', '1.5', '1e2', '0x1', ' 12', '12 ', '12\n', '\t', '１２３', '١٢٣'];
  for (const text of invalid) {
    for (const version of [undefined, 3, 'R7x43']) {
      assert.throws(
        () => encodeRMQR(text, { mode: 'numeric', version }),
        { name: 'EncodeError', message: 'rMQR: numeric mode accepts digits only' },
        `${JSON.stringify(text)} version ${version}`,
      );
    }
  }
  assert.throws(() => encodeRMQR('', { mode: 'numeric' }), { name: 'EncodeError', message: 'rMQR: text must be a non-empty string' });
});

test('rMQR forced numeric mode rejects invalid input before any bit write', (t) => {
  const putBit = t.mock.method(BitWriter.prototype, 'putBit');
  assert.throws(() => encodeRMQR('12A', { mode: 'numeric' }), { name: 'EncodeError' });
  assert.equal(putBit.mock.callCount(), 0);
});

test('rMQR rejects an unsupported mode', () => {
  for (const mode of ['text', 'A', 2]) {
    assert.throws(() => encodeRMQR('A', { mode }), { name: 'EncodeError', message: `rMQR: unsupported mode ${mode}` });
  }
  assert.equal(decodeRMQR(encodeRMQR('A', { mode: 'auto' })).text, 'A');
});

test('all standard geometries encode and decode a minimal payload when forced', () => {
  for (let i = 1; i <= 32; i++) {
    const v = versionForSize(...RMQR_SIZES[i - 1]);
    const matrix = encodeRMQR('A', { version: i });
    assert.equal(matrix.width, v.width, v.name);
    assert.equal(matrix.height, v.height, v.name);
    assert.equal(decodeRMQR(matrix).text, 'A', v.name);
    const high = encodeRMQR('A', { version: i, ecc: 'H' });
    assert.equal(decodeRMQR(high).text, 'A', `${v.name}-H`);
  }
});

test('rMQR detector handles quiet zones and integer scale', () => {
  const symbol = encodeRMQR('HELLO', { version: 2 });
  const raster = symbol.withMargin(4).scale(3);
  const found = detectRMQR(raster);
  assert.equal(found.result.text, 'HELLO');
  assert.equal(found.scale, 3);
});

test('rMQR detector handles quarter-turn orientation', () => {
  const symbol = encodeRMQR('TURN', { version: 2 });
  const rotated = new BitMatrix(symbol.height, symbol.width);
  for (let y = 0; y < symbol.height; y++) for (let x = 0; x < symbol.width; x++) if (symbol.get(x, y)) rotated.set(symbol.height - 1 - y, x);
  const found = detectRMQR(rotated.withMargin(4));
  assert.equal(found.result.text, 'TURN');
  assert.ok(found.rotation === 1 || found.rotation === 3);
});

test('rMQR detector rejects unrelated raster', () => {
  const blank = new BitMatrix(139, 17);
  assert.throws(() => detectRMQR(blank), /rMQR/);
});

test('rMQR explicit ISO-8859-1 returns exact character values for every byte', () => {
  for (let code = 0; code < 256; code++) {
    const text = String.fromCharCode(code);
    const result = decodeRMQR(encodeRMQR(text, { mode: 'byte', charset: 'iso-8859-1' }));
    assert.equal(result.text.charCodeAt(0), code, `byte ${code}`);
    assert.equal(result.text.length, 1);
    assert.deepEqual([...result.bytes], [code]);
  }
  const range = String.fromCharCode(...Array.from({ length: 0x20 }, (_, i) => 0x80 + i));
  const result = decodeRMQR(encodeRMQR(range, { mode: 'byte', charset: 'iso-8859-1' }));
  assert.equal(result.text, range);
  assert.notEqual(result.text.charCodeAt(0), 0x20ac);
});

// Build a symbol with valid Reed-Solomon codewords and arbitrary group values.
function symbolWithGroups(mode, count, groups) {
  const matrix = encodeRMQR('1', { version: 5 });
  const v = versionForSize(matrix.width, matrix.height);
  const layout = v.blockLayout('M');
  const writer = new BitWriter();
  writer.put(mode === 'numeric' ? 1 : 2, 3);
  writer.put(count, v.countBits(mode));
  for (const [value, bits] of groups) writer.put(value, bits);
  writer.put(0, 3);
  writer.padToByte();
  while (writer.toBytes().length < layout.totalDataCodewords) writer.put(0, 8);
  const data = writer.toBytes();
  let offset = 0;
  const blocks = layout.blocks.map((block) => {
    const part = Array.from(data.slice(offset, offset += block.data));
    return { data: part, ecc: rsEncode(part, block.ecc, GF256_QR, 0) };
  });
  const codewords = [];
  for (const key of ['data', 'ecc']) {
    for (let i = 0; i < Math.max(...blocks.map((b) => b[key].length)); i++) {
      for (const block of blocks) if (i < block[key].length) codewords.push(block[key][i]);
    }
  }
  dataModuleOrder(v.version).slice(0, codewords.length * 8).forEach(([x, y], bit) => {
    const on = ((codewords[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1;
    matrix.setValue(x, y, on !== Boolean(maskBit(x, y)));
  });
  return matrix;
}

test('rMQR decoder accepts the largest valid value of each group', () => {
  for (const [mode, count, groups, text] of [
    ['numeric', 3, [[999, 10]], '999'],
    ['numeric', 2, [[99, 7]], '99'],
    ['numeric', 1, [[9, 4]], '9'],
    ['alphanumeric', 2, [[2024, 11]], '::'],
    ['alphanumeric', 1, [[44, 6]], ':'],
  ]) {
    const result = decodeRMQR(symbolWithGroups(mode, count, groups));
    assert.equal(result.text, text);
    assert.equal(result.corrections, 0);
  }
});

test('rMQR decoder rejects out-of-range numeric and alphanumeric groups', () => {
  for (const [mode, count, bits, values] of [
    ['numeric', 3, 10, [1000, 1023]],
    ['numeric', 2, 7, [100, 127]],
    ['numeric', 1, 4, [10, 15]],
    ['alphanumeric', 2, 11, [2025, 2047]],
    ['alphanumeric', 1, 6, [45, 63]],
  ]) {
    for (const value of values) {
      const matrix = symbolWithGroups(mode, count, [[value, bits]]);
      assert.throws(() => decodeRMQR(matrix), FormatError, mode + ' ' + value);
    }
  }
});

test('rMQR ECI 3 writes ISO-8859-1 bytes', () => {
  const result = decodeRMQR(encodeRMQR('caf\u00e9', { mode: 'byte', eci: 3 }));
  assert.equal(result.text, 'caf\u00e9');
  assert.deepEqual([...result.bytes], [0x63, 0x61, 0x66, 0xe9]);
});

test('rMQR ECI 26 writes UTF-8 bytes', () => {
  for (const text of ['\u00e9', '\u20ac 5', 'ASCII text']) {
    for (const options of [{ mode: 'byte', eci: 26 }, { mode: 'byte', eci: 26, charset: 'utf-8' }]) {
      const result = decodeRMQR(encodeRMQR(text, options));
      assert.equal(result.text, text);
      assert.deepEqual([...result.bytes], [...new TextEncoder().encode(text)]);
    }
  }
});

test('rMQR ECI 26 keeps a leading U+FEFF', () => {
  const text = '\uFEFFABC';
  const result = decodeRMQR(encodeRMQR(text, { mode: 'byte' }));
  assert.equal(result.text, text);
  assert.deepEqual([...result.bytes], [...new TextEncoder().encode(text)]);
});

test('rMQR auto charset matches the default selection', () => {
  for (const text of ['\u00e9', '\u20ac', 'Hello']) {
    const result = decodeRMQR(encodeRMQR(text, { mode: 'byte', charset: 'auto' }));
    assert.equal(result.text, text);
    assert.deepEqual(result.bytes, decodeRMQR(encodeRMQR(text, { mode: 'byte' })).bytes);
  }
});

test('rMQR rejects invalid ECI, charset and conflicting combinations', () => {
  for (const version of [undefined, 10]) {
    for (const eci of [-1, 0, 1, 1.5, 3.5, 20, 200.7, 1000000, NaN, Infinity, '26']) {
      assert.throws(() => encodeRMQR('A', { version, eci }), /unsupported ECI assignment/, String(eci));
    }
    for (const charset of ['utf8', 'latin1', '']) {
      assert.throws(() => encodeRMQR('\u00e9', { version, charset }), /unsupported charset/, charset);
    }
    assert.throws(() => encodeRMQR('\u00e9', { version, eci: 3, charset: 'utf-8' }), /conflicts with ECI 3/);
    assert.throws(() => encodeRMQR('\u00e9', { version, eci: 26, charset: 'iso-8859-1' }), /conflicts with ECI 26/);
    assert.throws(() => encodeRMQR('\u20ac', { version, eci: 3 }), /not ISO-8859-1/);
  }
});
