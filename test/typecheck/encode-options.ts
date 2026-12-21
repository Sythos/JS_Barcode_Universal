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
