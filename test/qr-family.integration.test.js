import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode, listFormats } from '../src/index.js';
import { toImageData } from '../src/js/render/image-data.js';

test('public API exposes Micro QR, rMQR and Canvas QR capabilities', () => {
  const formats = new Map(listFormats().map((entry) => [entry.id, entry]));
  for (const id of ['microqr', 'rmqr', 'frameqr']) {
    assert.equal(formats.get(id)?.canWrite, true, `${id} write capability`);
    assert.equal(formats.get(id)?.canRead, true, `${id} read capability`);
  }
});

test('generic image pipeline reads Micro QR and rMQR', () => {
  const cases = [
    ['microqr', '12345', { version: 'M2', ecc: 'L' }],
    ['rmqr', 'rMQR SAMPLE', { ecc: 'M' }],
    ['frameqr', 'https://www.sythos.net/', {
      version: 5,
      canvas: { shape: 'square', size: 5 },
      frameqr: { canvas: { shape: 'square', size: 5 } },
    }],
  ];
  for (const [format, text, options] of cases) {
    const matrix = encode(text, { format, ...options });
    const image = toImageData(matrix, { scale: 2, margin: 2 });
    const results = decode(image, { formats: [format], binarizer: 'global' });
    assert.equal(results.length, 1, `${format}: one result`);
    assert.equal(results[0].format, format);
    assert.equal(results[0].text, text);
  }
});

test('root encode accepts the documented format options', () => {
  assert.equal(encode('12345', { format: 'microqr', version: 'M2', ecc: 'L' }).width, 13);
  const rectangular = encode('A', { format: 'rmqr', version: 'R7x43', charset: 'utf-8' });
  assert.deepEqual([rectangular.width, rectangular.height], [43, 7]);
  const matrix = encode('A', { format: 'datamatrix', shape: 'rectangular', encoding: 'base256' });
  assert.notEqual(matrix.width, matrix.height);
});

test('root encode rejects an invalid option value of the selected format', () => {
  for (const options of [
    { format: 'datamatrix', shape: 'circle' },
    { format: 'datamatrix', encoding: 'utf8' },
    { format: 'microqr', version: 'R7x43' },
    { format: 'microqr', mode: 'auto' },
    { format: 'rmqr', version: 'M2' },
    { format: 'rmqr', ecc: 'L' },
    { format: 'rmqr', charset: 'latin1' },
    { format: 'rmqr', mode: 'ascii' },
    { format: 'micropdf417', variant: 'matrix' },
    { format: 'code16k', mode: 'kanji' },
    { format: 'telepen', mode: 'kanji' },
    { format: 'dotcode', encoding: 'base256' },
    { format: 'maxicode', charset: 'utf-8' },
  ]) {
    assert.throws(() => encode('A', options), { name: 'EncodeError' }, JSON.stringify(options));
  }
});

test('root encode rejects an option that the selected format does not support', () => {
  for (const [format, options] of [
    ['qr', { shape: 'square' }],
    ['qr', { gs1: true }],
    ['qr', { scale: 4 }],
    ['datamatrix', { ecc: 'H' }],
    ['aztec', { version: 2 }],
    ['pdf417', { eci: 26 }],
    ['rmqr', { mask: 1 }],
    ['microqr', { charset: 'utf-8' }],
    ['maxicode', { version: 1 }],
    ['ean13', { wideRatio: 2 }],
    ['ean13', { fullAscii: true }],
    ['gs1databar14', { moduleScale: 2 }],
    ['standard2of5', { variant: 'iata' }],
    ['pzn7', { pzn8: true }],
    ['pzn7', { variant: 'pzn8' }],
    ['pzn', { variant: 'matrix' }],
    ['pzn', { variant: 'pzn7', pzn8: true }],
    ['telepennumeric', { mode: 'ascii' }],
    ['maxicode', { mode: 4, primary: { postalCode: '12345', countryCode: 840, serviceClass: 1 } }],
  ]) {
    assert.throws(
      () => encode('123456', { format, ...options }),
      { name: 'EncodeError', message: /does not support|disagree|applies only/ },
      `${format} ${JSON.stringify(options)}`,
    );
  }
});

test('root encode checks the options of every registered format', () => {
  for (const { id } of listFormats()) {
    const name = id === 'maxicode' ? 'shape' : 'primary';
    assert.throws(
      () => encode('1', { format: id, [name]: 'square' }),
      { name: 'EncodeError', message: `Format "${id}" does not support the option "${name}"` },
      id,
    );
  }
});

test('root encode accepts unset options, false switches and renderer options', () => {
  const unused = { version: undefined, shape: null, gs1: false, checkDigit: false, margin: 4, barHeight: 20 };
  assert.equal(encode('A', { format: 'code93', ...unused }).width, encode('A', { format: 'code93' }).width);
  assert.equal(encode('590123412345', { format: 'ean13', checkDigit: true }).width, 95);
  assert.equal(encode('1234', { format: 'standard2of5', variant: 'standard' }).height, 1);
});

test('root encode accepts the supported options of each format', () => {
  const gtin = '00012345678905';
  const composite = { linear: { format: 'databar14', value: gtin }, data: '(10)A' };
  for (const [text, options] of [
    ['ABC-123', { format: 'code39', fullAscii: true, checkDigit: true, wideRatio: 2 }],
    ['A', { format: 'qr', ecc: 'H', version: 7, mask: 7, charset: 'utf-8', kanji: false }],
    ['A', { format: 'frameqr', ecc: 'H', version: 5, mask: 7, charset: 'utf-8', canvas: { shape: 'square', size: 5 } }],
    ['0101234567890128', { format: 'datamatrix', gs1: true, shape: 'square', encoding: 'ascii' }],
    ['A', { format: 'aztec', layers: 2, compact: true, eccPercent: 23, charset: 'utf-8' }],
    ['1', { format: 'aztecrune', inverted: true }],
    ['A', { format: 'pdf417', eccLevel: 2, rows: 10, columns: 3, rowHeight: 3, aspectRatio: 3, compaction: 'byte' }],
    ['A', { format: 'compactpdf417', compaction: 'text' }],
    ['A', { format: 'micropdf417', variant: 5, eci: 26, compaction: 'byte' }],
    ['A', { format: 'micropdf417', columns: 2, rowHeight: 2, aspectRatio: 2 }],
    ['1', { format: 'microqr', version: 'M1', ecc: 'DETECT' }],
    ['A', { format: 'microqr', version: 'M4', ecc: 'Q', mask: 3, mode: 'alphanumeric' }],
    ['A', { format: 'rmqr', version: 'R7x43', charset: 'utf-8', eci: 26, mode: 'byte' }],
    ['A', { format: 'dotcode', width: 21, height: 16, mask: 3, encoding: 'utf8', gs1: false }],
    ['A', { format: 'dotcode', columns: 21, rows: 16, aspectRatio: 1.5, encoding: 'latin1' }],
    ['A', { format: 'hanxin', ecc: 'L4', version: 3, mask: 3, mode: 'byte' }],
    ['A', { format: 'maxicode', mode: 2, primary: { postalCode: '12345', countryCode: 840, serviceClass: 1 } }],
    ['A', { format: 'maxicode', mode: 4, charset: 'latin1' }],
    ['1234', { format: 'code16k', mode: 'C', gs1: false, rows: 4, rowHeight: 8, separatorHeight: 1 }],
    ['A', { format: 'codablockf', rows: 4, columns: 10, rowHeight: 3, separatorHeight: 1 }],
    [gtin, { format: 'gs1databar14', variant: 'omnidirectional', linkage: false, height: 66 }],
    [gtin, { format: 'gs1databar-limited', variant: 'limited', moduleScale: 2, scale: 2, height: 20 }],
    [gtin, { format: 'gs1databar-stacked', topHeight: 5, separatorHeight: 1, bottomHeight: 7 }],
    [gtin, { format: 'gs1databar-stacked-omnidirectional', variant: 'stacked-omni', separatorModules: 3 }],
    [composite, { format: 'gs1composite', component: 'cc-b', separatorGap: 1, rowHeight: 2, moduleScale: 1 }],
    ['123456', { format: 'code128', gs1: true }],
    ['1234', { format: 'codabar', start: 'A', stop: 'B', wideRatio: 3 }],
    ['1234', { format: 'datalogic2of5', checkDigit: true, wideRatio: 3 }],
    ['1234', { format: 'telepen', mode: 'ascii', telepenMode: 'ascii' }],
    ['1234', { format: 'telepennumeric', numeric: true, mode: 'numeric' }],
    ['123456', { format: 'pzn', variant: 'pzn7', pzn8: false }],
    ['5956439111', { format: 'auspost', customerEncoding: 'numeric', custinfoenc: 'numeric' }],
  ]) {
    assert.ok(encode(text, options).width > 0, JSON.stringify(options));
  }
});

test('root encode rejects an invalid value of a supported option', () => {
  for (const format of ['itf', 'codabar', 'code11']) {
    for (const wideRatio of [0, 1, 2.5, 9]) {
      assert.throws(
        () => encode('1234', { format, wideRatio }),
        { name: 'EncodeError', message: /wide ratio/ },
        `${format} ${wideRatio}`,
      );
    }
  }
  assert.throws(() => encode('A', { format: 'microqr', ecc: 'L1' }), { name: 'EncodeError', message: /L, M, Q or DETECT/ });
});
