import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decode, encode, toImageData } from '../src/index.js';
import {
  decodeTelepen,
  decodeTelepenNumeric,
  encodeTelepen,
  encodeTelepenNumeric,
  telepenPattern,
  TELEPEN_MAX_LENGTH,
  TELEPEN_START_VALUE,
  TELEPEN_STOP_VALUE,
} from '../src/js/oned/telepen.js';

test('Telepen generates unique 16-module glyphs with documented guards', () => {
  const patterns = new Set();
  for (let value = 0; value < 128; value++) {
    const pattern = telepenPattern(value);
    assert.equal([...pattern].reduce((sum, width) => sum + Number(width), 0), 16);
    assert.equal(patterns.has(pattern), false);
    patterns.add(pattern);
  }
  assert.equal(telepenPattern(TELEPEN_START_VALUE), '111111111133');
  assert.equal(telepenPattern(TELEPEN_STOP_VALUE), '331111111111');
});

test('Telepen Alpha round-trips the complete seven-bit payload range', () => {
  const payload = String.fromCharCode(...Array.from({ length: 128 }, (_, value) => value));
  const decoded = decodeTelepen(encodeTelepen(payload).getRow(0));
  assert.ok(decoded);
  assert.equal(decoded.format, 'telepen');
  assert.equal(decoded.mode, 'ascii');
  assert.equal(decoded.text, payload);
});

test('Telepen Numeric supports digit pairs and digit-X pairs', () => {
  const payload = '00112738999X';
  const matrix = encodeTelepenNumeric(payload);
  const decoded = decodeTelepenNumeric(matrix.getRow(0));
  assert.deepEqual(decoded, { format: 'telepennumeric', text: payload, mode: 'numeric' });

  const publicImage = toImageData(encode(payload, { format: 'telepennumeric' }), {
    scale: 1,
    margin: 10,
    barHeight: 50,
  });
  const publicResult = decode(publicImage, { formats: ['telepennumeric'] });
  assert.equal(publicResult.length, 1);
  assert.equal(publicResult[0].text, payload);
  assert.equal(publicResult[0].format, 'telepennumeric');

  assert.throws(() => encodeTelepenNumeric('123'), /even number/);
  assert.doesNotThrow(() => encodeTelepenNumeric('1X'));
  assert.throws(() => encodeTelepenNumeric('X1'), /second position/);
});

test('Telepen generic image path handles scaling and strict corruption rejection', () => {
  const matrix = encodeTelepen('TELEPEN-CAMERA');
  const image = toImageData(matrix, { scale: 3, margin: 30, barHeight: 64 });
  const results = decode(image, { formats: ['telepen'] });
  assert.equal(results.length, 1);
  assert.equal(results[0].text, 'TELEPEN-CAMERA');

  const cameraResults = decode(image, { formats: ['telepen'], profile: 'camera' });
  assert.equal(cameraResults.length, 1);
  assert.equal(cameraResults[0].text, 'TELEPEN-CAMERA');

  const reversed = Uint8Array.from(matrix.scale(2).getRow(0)).reverse();
  assert.equal(decodeTelepen(reversed), null);

  const damaged = matrix.clone();
  damaged.flip(Math.floor(damaged.width / 2), 0);
  assert.equal(decodeTelepen(damaged.getRow(0)), null);
});

test('Telepen enforces the payload length boundary', () => {
  assert.doesNotThrow(() => encodeTelepen('A'.repeat(TELEPEN_MAX_LENGTH)));
  assert.throws(() => encodeTelepen('A'.repeat(TELEPEN_MAX_LENGTH + 1)), /limited/);
});

test('Telepen rejects an unsupported mode', () => {
  for (const options of [{ mode: 'kanji' }, { telepenMode: 'auto' }]) {
    assert.throws(() => encodeTelepen('1234', options), { name: 'EncodeError', message: /unsupported mode/ });
  }
  for (const mode of ['ascii', 'numeric']) assert.doesNotThrow(() => encodeTelepen('1234', { mode }));
});

/** A scanline with a dark object `gap` modules after the symbol. */
function rowWithClutter(matrix, gap, scale = 1) {
  const symbol = matrix.scale(scale).getRow(0);
  const lead = 10 * scale;
  const clutterStart = lead + symbol.length + gap * scale;
  const row = new Uint8Array(clutterStart + 8 * scale);
  row.set(symbol, lead);
  row.fill(1, clutterStart, clutterStart + 4 * scale);
  return row;
}

/** An RGBA image of one scanline repeated on several image rows. */
function imageFromRow(row, height = 40) {
  const data = new Uint8ClampedArray(row.length * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === 1) data.fill(0, (y * row.length + x) * 4, (y * row.length + x) * 4 + 3);
    }
  }
  return { data, width: row.length, height };
}

const QUIET_ZONE_CASES = [
  ['telepen', 'TELEPEN-z', encodeTelepen, decodeTelepen],
  ['telepennumeric', '00112738999X', encodeTelepenNumeric, decodeTelepenNumeric],
];

test('Telepen ignores dark content after the local quiet zone', () => {
  for (const [format, payload, encodeSymbol, decodeRow] of QUIET_ZONE_CASES) {
    const matrix = encodeSymbol(payload);
    for (const scale of [1, 3]) {
      for (const gap of [10, 40]) {
        const row = rowWithClutter(matrix, gap, scale);
        assert.equal(decodeRow(row)?.text, payload, `${format} scale ${scale} gap ${gap}`);
        for (const profile of [undefined, 'camera']) {
          const results = decode(imageFromRow(row), { formats: [format], profile });
          assert.deepEqual(results.map((result) => result.text), [payload]);
        }
      }
    }
  }
});

test('Telepen rejects dark content inside the quiet zone', () => {
  for (const [format, payload, encodeSymbol, decodeRow] of QUIET_ZONE_CASES) {
    const matrix = encodeSymbol(payload);
    for (const scale of [1, 3]) {
      for (const gap of [0, 1, 3, 9]) {
        const row = rowWithClutter(matrix, gap, scale);
        assert.equal(decodeRow(row), null, `${format} scale ${scale} gap ${gap}`);
        assert.deepEqual(decode(imageFromRow(row), { formats: [format] }), []);
      }
    }
  }
});

test('Telepen keeps stop, checksum and length checks before clutter', () => {
  const matrix = encodeTelepen('AB');

  const badStop = matrix.clone();
  badStop.flip(badStop.width - 2, 0);
  assert.equal(decodeTelepen(rowWithClutter(badStop, 20)), null);

  // A symbol without its checksum and Stop glyphs is a fragment.
  const fragment = rowWithClutter(matrix, 20);
  fragment.fill(0, 10 + matrix.width - 32, 10 + matrix.width);
  assert.equal(decodeTelepen(fragment), null);

  // Replace the checksum glyph with the checksum glyph of another payload.
  const badChecksum = rowWithClutter(matrix, 20);
  const other = encodeTelepen('AC').getRow(0);
  const checksumStart = matrix.width - 32;
  badChecksum.set(other.subarray(checksumStart, checksumStart + 16), 10 + checksumStart);
  assert.equal(decodeTelepen(badChecksum), null);

  const longest = 'A'.repeat(TELEPEN_MAX_LENGTH);
  assert.equal(decodeTelepen(rowWithClutter(encodeTelepen(longest), 10))?.text, longest);
});
