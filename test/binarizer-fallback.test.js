import assert from 'node:assert/strict';
import test from 'node:test';
import * as bundle from '../bundle/sythos-barcode.esm.js';
import { decode, decodeStrict, encode } from '../src/index.js';
import { toImageData } from '../src/js/render/image-data.js';
import { binarizeGlobal, binarizeHybrid } from '../src/js/image/binarizer.js';
import { LuminanceSource } from '../src/js/image/luminance.js';
import { decodeOneD } from '../src/js/oned/index.js';

function raster(format, text, options = {}) {
  return toImageData(encode(text, { format, ...options }), { scale: 8, margin: 8 });
}

test('public decode retries global thresholding for large QR and PDF417 rasters', () => {
  const cases = [
    ['qr', 'https://www.sythos.net/', {}],
    ['pdf417', 'PDF417 automatic binarization fallback regression 0123456789', {}],
  ];

  for (const [format, text, options] of cases) {
    const image = raster(format, text, options);
    const results = decode(image, { formats: [format], binarizer: 'auto', tryHarder: true });
    assert.equal(results[0]?.text, text, `${format} auto fallback`);
    assert.equal(results.length, 1, `${format} fallback has no duplicates`);
  }
});

test('hybrid requests use the same focused QR fallback while global remains direct', () => {
  const text = 'https://www.sythos.net/';
  const image = raster('qr', text);

  assert.equal(
    decode(image, { formats: ['qr'], binarizer: 'hybrid', tryHarder: true })[0]?.text,
    text,
  );
  assert.equal(
    decode(image, { formats: ['qr'], binarizer: 'global', tryHarder: true })[0]?.text,
    text,
  );
  assert.equal(
    decodeStrict(image, { formats: ['qr'], binarizer: 'auto', tryHarder: true }).text,
    text,
  );
});

test('automatic binarization fallback preserves non-target formats and blank-image behavior', () => {
  const cases = [
    ['code128', 'CODE128-8X', {}],
    ['ean13', '5901234123457', {}],
    ['datamatrix', 'DATAMATRIX-8X', {}],
  ];

  for (const [format, text, options] of cases) {
    const results = decode(raster(format, text, options), {
      formats: [format], binarizer: 'auto', tryHarder: true,
    });
    assert.equal(results[0]?.text, text, `${format} remains readable`);
  }

  const white = { data: new Uint8ClampedArray(320 * 320 * 4).fill(255), width: 320, height: 320 };
  assert.deepEqual(decode(white, { binarizer: 'auto', tryHarder: true }), []);
});

const GTIN = '00012345678905';
// Format, value, module scale, expected text and one alias.
const TWO_D_RETRY_CASES = [
  ['aztecrune', '123', 8, '123', 'aztec-rune'],
  ['microqr', '123456', 8, '123456', 'micro-qr'],
  ['frameqr', '123456', 8, '123456', 'canvas-qr'],
  ['gs1databar-stacked', GTIN, 8, GTIN, 'databar-stacked'],
  ['gs1databar-stacked-omnidirectional', GTIN, 4, GTIN, 'databar-stacked-omni'],
  ['gs1databar-limited', GTIN, 8, GTIN, 'databar-limited'],
  ['gs1databar-expanded', '(01)00012345678905(17)260101', 4, '010001234567890517260101', 'databar-expanded'],
];

for (const [format, value, scale, text, alias] of TWO_D_RETRY_CASES) {
  const expected = [`${format}:${text}`];

  test(`auto retries ${format} with the global threshold`, () => {
    const image = toImageData(encode(value, { format }), { scale, margin: 12 });
    assert.ok(image.width * image.height >= 200 * 200, 'auto uses the hybrid threshold');

    for (const tryHarder of [true, false]) {
      const control = decode(image, { formats: [format], binarizer: 'global', tryHarder });
      assert.deepEqual(summary(control), expected, 'global control');
      for (const extra of [{}, { binarizer: 'auto' }, { binarizer: 'hybrid' }]) {
        const results = decode(image, { formats: [format], tryHarder, ...extra });
        assert.deepEqual(summary(results), expected);
        // The retry keeps the format-specific fields.
        assert.deepEqual(results, control);
      }
      assert.deepEqual(summary(decode(image, { formats: [alias], tryHarder })), expected, alias);
      assert.deepEqual(
        summary(decode(image, { formats: ['pdf417', format, 'ean13'], tryHarder })),
        expected,
        'mixed format list',
      );
    }
    assert.deepEqual(summary(bundle.decode(image, { formats: [format] })), expected, 'ESM bundle');
  });

  test(`${format} gives one result at small and large scales`, () => {
    for (const size of [2, 3, 12]) {
      const image = toImageData(encode(value, { format }), { scale: size, margin: 12 });
      assert.deepEqual(summary(decode(image, { formats: [format] })), expected, `scale ${size}`);
    }
  });

  test(`the global retry rejects an incomplete ${format} symbol`, () => {
    const matrix = encode(value, { format });
    for (let y = 0; y < matrix.height; y++) {
      for (let x = matrix.width >> 1; x < matrix.width; x++) matrix.unset(x, y);
    }
    const image = toImageData(matrix, { scale, margin: 12 });
    assert.deepEqual(decode(image, { formats: [format] }), []);
  });
}

test('an explicit global 2D read makes one threshold pass', () => {
  const blank = { data: new Uint8ClampedArray(320 * 320 * 4).fill(255), width: 320, height: 320 };
  const formats = TWO_D_RETRY_CASES.map(([format]) => format);
  const single = { formats: ['ean13'], binarizer: 'global', tryHarder: false };
  assert.equal(countGreyReads(blank, { ...single, formats }), countGreyReads(blank, single));
  assert.deepEqual(decode(blank, { formats }), []);
});

test('an unfiltered search retries 2D formats and gives one result', () => {
  for (const [format, value, scale, text] of TWO_D_RETRY_CASES.slice(0, 2)) {
    const image = toImageData(encode(value, { format }), { scale, margin: 12 });
    assert.deepEqual(summary(decode(image, { tryHarder: false })), [`${format}:${text}`]);
  }
});

test('an unfiltered search does not report a Frame QR symbol two times', () => {
  const image = toImageData(encode('123456', { format: 'frameqr' }), { scale: 8, margin: 4 });
  assert.ok(image.width * image.height >= 200 * 200, 'auto uses the hybrid threshold');
  assert.deepEqual(summary(decode(image, { tryHarder: false })), ['qr:123456']);
});

const EAN_TEXT = '5901234123457';
const EAN_ONLY = { formats: ['ean13'] };

// Grainy paper. Each light block has sufficient contrast for the hybrid
// threshold, so the grain of the quiet zone becomes dark. The global threshold
// keeps the paper light. The image has more than 40,000 pixels, so `auto` uses
// the hybrid threshold first.
function grainy(matrix) {
  const image = toImageData(matrix, { scale: 3, margin: 20, barHeight: 40 });
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (image.data[i] === 255 && (x + y) % 2) image.data.fill(220, i, i + 3);
    }
  }
  return image;
}

const grainyEan = () => grainy(encode(EAN_TEXT, { format: 'ean13' }));

// Wide bars that fill the full image height. No scan row is near a horizontal
// bar edge, so the hybrid threshold loses the bar centres in each row. The
// camera profile reads many rows, so it needs this case.
function solidBars() {
  const scale = 16;
  const image = toImageData(encode('A', { format: 'code128' }), { scale, margin: 10, barHeight: 160 });
  const edge = 10 * scale * image.width * 4;
  return {
    data: image.data.slice(edge, image.data.length - edge),
    width: image.width,
    height: image.height - 20 * scale,
  };
}

function stack(top, bottom) {
  const width = Math.max(top.width, bottom.width);
  const height = top.height + bottom.height;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let offset = 0;
  for (const image of [top, bottom]) {
    for (let y = 0; y < image.height; y++) {
      data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), offset);
      offset += width * 4;
    }
  }
  return { data, width, height };
}

// Count the reads of the grey buffer of the direct source that decode() creates.
// Each full-frame threshold pass reads this buffer the same number of times.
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

const summary = (results) => results.map((result) => `${result.format}:${result.text}`);

test('auto retries 1D decoding with the global threshold', () => {
  const image = grainyEan();
  const source = LuminanceSource.fromImageData(image);

  assert.deepEqual(decodeOneD(binarizeHybrid(source), EAN_ONLY), [], 'the auto pass misses');
  assert.equal(decodeOneD(binarizeGlobal(source), EAN_ONLY).length, 1);

  for (const extra of [{}, { tryHarder: false }, { binarizer: 'auto' }]) {
    assert.deepEqual(summary(decode(image, { ...EAN_ONLY, ...extra })), [`ean13:${EAN_TEXT}`]);
  }
  assert.equal(decodeStrict(image, EAN_ONLY).text, EAN_TEXT);
});

test('the camera profile uses the 1D global retry in auto mode only', () => {
  const image = solidBars();
  const options = { formats: ['code128'], profile: 'camera' };

  assert.deepEqual(decode(image, { ...options, binarizer: 'hybrid' }), [], 'the auto pass misses');
  const results = decode(image, options);
  assert.deepEqual(summary(results), ['code128:A']);
  assert.ok(results[0].confidence > 0);
  assert.ok(results[0].bounds);
});

test('explicit hybrid and global settings do not use the auto-only 1D retry', () => {
  const image = grainyEan();
  const hybrid = { ...EAN_ONLY, binarizer: 'hybrid' };
  const global = { ...EAN_ONLY, binarizer: 'global' };

  assert.deepEqual(decode(image, hybrid), []);
  assert.deepEqual(summary(decode(image, global)), [`ean13:${EAN_TEXT}`]);
});

test('the 1D global retry adds one threshold pass only when auto misses', () => {
  const image = grainyEan();
  const onePass = countGreyReads(image, { ...EAN_ONLY, binarizer: 'global', tryHarder: false });
  const missed = countGreyReads(image, EAN_ONLY)
    - countGreyReads(image, { ...EAN_ONLY, binarizer: 'hybrid' });
  assert.equal(missed, onePass);

  const clean = raster('ean13', EAN_TEXT);
  assert.equal(
    countGreyReads(clean, EAN_ONLY),
    countGreyReads(clean, { ...EAN_ONLY, binarizer: 'hybrid' }),
  );
});

test('the 1D global retry reads the direct image only', () => {
  const image = grainyEan();
  for (let i = 0; i < image.data.length; i += 4) {
    image.data.fill(255 - image.data[i], i, i + 3);
  }
  assert.deepEqual(decode(image, EAN_ONLY), []);
});

test('the 1D global retry rejects a symbol with a bad check digit', () => {
  const damaged = encode(EAN_TEXT, { format: 'ean13' });
  const other = encode('4006381333931', { format: 'ean13' });
  // Replace the last digit (modules 85 to 91) with the digit of another symbol.
  for (let y = 0; y < damaged.height; y++) {
    for (let x = 85; x < 92; x++) {
      if (other.get(x, y)) damaged.set(x, y);
      else damaged.unset(x, y);
    }
  }
  assert.deepEqual(decode(grainy(damaged), EAN_ONLY), []);
});

test('the 1D global retry runs beside a 2D result for named formats', () => {
  const image = stack(toImageData(encode('BOTH', { format: 'qr' }), { scale: 4, margin: 8 }),
    grainyEan());
  assert.deepEqual(
    summary(decode(image, { formats: ['qr', 'ean13'] })),
    ['qr:BOTH', `ean13:${EAN_TEXT}`],
  );
  // Without a format list, a 2D result stays alone.
  assert.deepEqual(summary(decode(image)), ['qr:BOTH']);
});
