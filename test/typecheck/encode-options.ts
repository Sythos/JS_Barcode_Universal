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

/**
 * Compile-time checks for the options of the generic `encode` function.
 * `tools/check-public-types.mjs` compiles this file. No test runner executes it.
 */

import { encode, type EncodeOptions, type QREncodeOptions } from '../../src/index.js';

// Valid: QR masks 0 to 7.
encode('A', { format: 'qr', mask: 0 });
encode('A', { format: 'qr', mask: 1 });
encode('A', { format: 'qr', mask: 2 });
encode('A', { format: 'qr', mask: 3 });
encode('A', { format: 'qr', mask: 4 });
encode('A', { format: 'qr', mask: 5 });
encode('A', { format: 'qr', mask: 6 });
encode('A', { format: 'qr', mask: 7 });
encode('A', { format: 'qrcode', mask: 7 });

// Valid: QR charsets.
encode('A', { format: 'qr', charset: 'auto' });
encode('A', { format: 'qr', charset: 'utf-8' });
encode('A', { format: 'qr', charset: 'iso-8859-1' });

// Valid: the default format is QR.
encode('A');
encode('A', {});
encode('A', { mask: 7, charset: 'utf-8' });

// Valid: options of other formats.
encode('A', { format: 'hanxin', mask: 3 });
encode('A', { format: 'maxicode', charset: 'latin1' });

// Valid: a format id and options that are known only at runtime.
declare const format: string;
declare const options: EncodeOptions;
declare const optionalOptions: EncodeOptions | undefined;
declare const qrOptions: QREncodeOptions;
encode('A', { format });
encode('A', { format, ecc: 'M' });
encode('A', options);
encode('A', optionalOptions);
encode('A', qrOptions);

// Invalid: options that the QR encoder rejects.
// @ts-expect-error The QR mask range is 0 to 7.
encode('A', { format: 'qr', mask: 8 });
// @ts-expect-error The QR encoder does not accept this charset.
encode('A', { format: 'qr', charset: 'latin1' });
// @ts-expect-error The QR encoder does not accept this charset.
encode('A', { format: 'qrcode', charset: 'latin1' });
// @ts-expect-error The default format is QR.
encode('A', { charset: 'latin1' });

// Invalid: an option that the Han Xin encoder rejects.
// @ts-expect-error The Han Xin mask range is 0 to 3.
encode('A', { format: 'hanxin', mask: 4 });

// Valid: the documented examples of README.md.
encode('ABC-123', { format: 'code39', fullAscii: true, checkDigit: true });
encode('https://example.com', { format: 'qr', ecc: 'H', version: 7 });
encode('0101234567890128', { format: 'datamatrix', gs1: true });
encode('A', { format: 'aztec', eccPercent: 23 });
encode('MICRO PDF417', { format: 'micropdf417', compaction: 'text' });
encode('12345', { format: 'microqr', version: 'M2', ecc: 'L' });
encode('rMQR SAMPLE', { format: 'rmqr', ecc: 'M' });
encode('A', { format: 'frameqr', canvas: { shape: 'square', size: 5 } });

// Valid: Data Matrix options.
encode('A', { format: 'datamatrix', shape: 'any', encoding: 'ascii' });
encode('A', { format: 'datamatrix', shape: 'square', encoding: 'base256' });
encode('A', { format: 'datamatrix', shape: 'rectangular' });

// Valid: Micro QR options.
encode('1', { format: 'microqr', version: 'M1', ecc: 'DETECT' });
encode('A', { format: 'microqr', version: 'M4', ecc: 'Q', mask: 3, mode: 'alphanumeric' });
encode('A', { format: 'microqr', mode: 'kanji' });

// Valid: rMQR geometry, character-set and ECI options.
encode('A', { format: 'rmqr', version: 'R7x43' });
encode('A', { format: 'rmqr', version: 32, ecc: 'H' });
encode('A', { format: 'rmqr', charset: 'auto' });
encode('A', { format: 'rmqr', charset: 'utf-8', eci: 26 });
encode('A', { format: 'rmqr', charset: 'iso-8859-1', eci: 3 });
encode('A', { format: 'rmqr', mode: 'alphanumeric' });

// Valid: PDF417, MicroPDF417, Aztec and Aztec Rune options.
encode('A', { format: 'pdf417', eccLevel: 2, rows: 10, columns: 3, rowHeight: 3, aspectRatio: 3, compaction: 'byte' });
encode('A', { format: 'compactpdf417', compaction: 'text' });
encode('A', { format: 'micropdf417', variant: 5, eci: 26, compaction: 'byte' });
encode('A', { format: 'micropdf417', columns: 2, rowHeight: 2, aspectRatio: 2 });
encode('A', { format: 'aztec', layers: 2, compact: true, charset: 'utf-8' });
encode('1', { format: 'aztecrune', inverted: true });

// Valid: FrameQR Code, DotCode and Han Xin options.
encode('A', { format: 'frameqr', ecc: 'H', version: 5, mask: 7, charset: 'utf-8', kanji: false });
encode('A', { format: 'frameqr', canvas: { width: 5, height: 5, centerX: 10, centerY: 10, angle: 90 } });
encode('A', { format: 'dotcode', width: 21, height: 16, mask: 3, encoding: 'utf8', gs1: false });
encode('A', { format: 'dotcode', columns: 21, rows: 16, aspectRatio: 1.5, encoding: 'latin1' });
encode('A', { format: 'hanxin', ecc: 'L4', version: 3, mode: 'byte' });

// Valid: MaxiCode and GS1 Composite options.
encode('A', { format: 'maxicode', mode: 2, primary: { postalCode: '12345', countryCode: 840, serviceClass: 1 } });
encode(
  { linear: { format: 'databar14', value: '00012345678905' }, data: '(10)A' },
  { format: 'gs1composite', component: 'cc-b', separatorGap: 1, rowHeight: 2, moduleScale: 1 },
);

// Valid: stacked formats.
encode('1234', { format: 'code16k', mode: 'C', rows: 4, rowHeight: 8, separatorHeight: 1 });
encode('A', { format: 'code16k', mode: 0 });
encode('A', { format: 'codablockf', rows: 4, columns: 10, rowHeight: 3, separatorHeight: 1 });

// Valid: DataBar options.
encode('00012345678905', { format: 'gs1databar14', variant: 'omnidirectional', linkage: false, height: 66 });
encode('00012345678905', { format: 'gs1databar-limited', moduleScale: 2, scale: 2 });
encode('00012345678905', { format: 'gs1databar-stacked', topHeight: 5, separatorHeight: 1, bottomHeight: 7 });
encode('00012345678905', { format: 'gs1databar-stacked-omnidirectional', variant: 'stacked-omni', separatorModules: 1 });

// Valid: linear format options.
encode('123456', { format: 'code128', gs1: true });
encode('1234', { format: 'codabar', start: 'A', stop: 'B', wideRatio: 3 });
encode('1234', { format: 'datalogic2of5', checkDigit: true, wideRatio: 3 });
encode('1234', { format: 'telepen', mode: 'ascii', telepenMode: 'ascii' });
encode('1234', { format: 'telepen', numeric: true });
encode('123456', { format: 'pzn', variant: 'pzn7', pzn8: false });
encode('12345', { format: 'auspost', customerEncoding: 'numeric', custinfoenc: 'numeric' });

// Invalid: the QR version is a number.
// @ts-expect-error The QR encoder does not accept a Micro QR version.
encode('A', { format: 'qr', version: 'M2' });
// @ts-expect-error The default format is QR.
encode('A', { version: 'R7x43' });
// @ts-expect-error Data Matrix does not have this shape.
encode('A', { format: 'datamatrix', shape: 'circle' });
// @ts-expect-error No encoder has this character set.
encode('A', { format: 'rmqr', charset: 'shift-jis' });
// @ts-expect-error The FrameQR Code mask range is 0 to 7.
encode('A', { format: 'frameqr', mask: 8 });
