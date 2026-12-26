/*!
 * Sythos Barcode Suite
 *
 * MIT License
 *
 * Copyright (c) 2026 Sythos
 * SPDX-FileCopyrightText: 2026 Sythos (https://www.sythos.net)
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
 *
 * Original work. No code from any other barcode implementation.
 */

/**
 * Option check of the generic `encode` function.
 *
 * All formats share one public option type, so the compiler cannot reject an
 * option of a different format. This module rejects it at runtime.
 *
 * @module encode-options
 */

import { EncodeError } from './core/errors.js';

type FormatRule = {
  /** Options that the encoder reads. */
  options: string[];
  /** Options that the format fixes. Only the listed values agree with the format. */
  fixed: Record<string, unknown[]>;
};

const RULES = new Map<string, FormatRule>();

function rule(formats: string, options: string, fixed: Record<string, unknown[]> = {}): void {
  const entry = { options: options ? options.split(' ') : [], fixed };
  for (const format of formats.split(' ')) RULES.set(format, entry);
}

// Two-dimensional and stacked formats.
rule('qr qrcode', 'ecc version mask charset kanji');
rule('frameqr frame-qr canvas-qr', 'ecc version mask charset kanji canvas');
rule('microqr micro-qr', 'ecc version mask mode');
rule('rmqr r-mqr rectangular-micro-qr', 'ecc version mode charset eci');
rule('datamatrix data-matrix', 'shape encoding gs1');
rule('aztec aztec-code', 'layers compact eccPercent charset');
rule('aztecrune aztec-rune rune', 'inverted');
rule('pdf417 pdf-417 compactpdf417 compact-pdf417 compact-pdf-417',
  'eccLevel rows columns rowHeight compaction aspectRatio');
rule('micropdf417 micro-pdf417 micro-pdf-417', 'variant columns rowHeight compaction eci aspectRatio');
rule('maxicode maxi-code', 'mode primary charset');
rule('codablockf codablock-f codablock', 'rows columns rowHeight separatorHeight');
rule('code16k code-16k', 'rows rowHeight separatorHeight mode gs1');
rule('dotcode dot-code', 'width height columns rows aspectRatio mask encoding gs1');
rule('hanxin han-xin', 'ecc version mask mode');

// GS1 DataBar and GS1 Composite.
rule('gs1databar14 gs1-databar14 databar', 'variant height linkage');
rule('gs1databar-stacked gs1-databar-stacked databar-stacked',
  'height topHeight bottomHeight separatorHeight moduleScale scale linkage', { variant: ['stacked'] });
rule('gs1databar-stacked-omnidirectional gs1-databar-stacked-omnidirectional databar-stacked-omni',
  'variant rowHeight height separatorModules linkage');
rule('gs1databar-limited gs1-databar-limited databar-limited',
  'height moduleScale scale linkage', { variant: ['limited'] });
rule('gs1databar-expanded gs1-databar-expanded databar-expanded',
  'height moduleScale scale linkage', { variant: ['expanded'] });
rule('gs1composite gs1-composite composite', 'component separatorGap rowHeight moduleScale');

// Linear formats. `checkDigit: true` agrees with a mandatory check character.
const checked = { checkDigit: [true] };
rule('ean13 ean8 upca upce isbn jan code93 itf14 itf6 code32 italian-pharmacode plessey japanpost japan-post',
  '', checked);
rule('fim pharmacode ean2 ean5 kix imb onecode usps-onecode postbarc10 postbard22 postbarg12 dxfilmedge', '');
rule('code128 gs1128', 'gs1', checked);
rule('code39', 'checkDigit fullAscii wideRatio');
rule('itf code11', 'checkDigit wideRatio');
rule('codabar', 'start stop wideRatio');
rule('msi postnet usps-postnet planet usps-planet rm4scc royalmail royal-mail', 'checkDigit');
rule('auspost australia-post australiapost', 'customerEncoding custinfoenc');
rule('code2of5 standard2of5 standard-2-of-5', 'checkDigit wideRatio', { variant: ['standard'] });
rule('industrial2of5 industrial-2-of-5', 'checkDigit wideRatio', { variant: ['industrial'] });
rule('iata2of5 iata-2-of-5', 'checkDigit wideRatio', { variant: ['iata'] });
rule('datalogic2of5', 'checkDigit wideRatio', { variant: ['data-logic', 'datalogic'] });
rule('matrix2of5', 'checkDigit wideRatio', { variant: ['matrix'] });
rule('pzn', 'pzn8 variant', checked);
rule('pzn7', '', { ...checked, variant: ['pzn7'] });
rule('pzn8', 'pzn8', { ...checked, variant: ['pzn8'] });
rule('telepen telepen-alpha', 'mode telepenMode numeric');
rule('telepennumeric telepen-numeric', '', { mode: ['numeric'], telepenMode: ['numeric'], numeric: [true] });

/** Every option name of the common type. Other names, for example `margin`, are not checked. */
const OPTION_NAMES = new Set(
  [...RULES.values()].flatMap((entry) => [...entry.options, ...Object.keys(entry.fixed)]),
);

/**
 * Reject an option that the selected format does not support. An unset option
 * and a `false` switch request nothing, so they are valid for every format.
 * An unknown format passes, because the dispatcher reports it.
 *
 * @throws {EncodeError}
 */
export function checkEncodeOptions(format: string, options: object): void {
  const entry = RULES.get(format);
  if (!entry) return;
  const values = options as Record<string, unknown>;
  for (const name of OPTION_NAMES) {
    const value = values[name];
    if (value === undefined || value === null || value === false || entry.options.includes(name)) continue;
    const fixed = entry.fixed[name];
    if (fixed?.includes(value)) continue;
    throw new EncodeError(fixed
      ? `Format "${format}" does not support the value "${String(value)}" of the option "${name}"`
      : `Format "${format}" does not support the option "${name}"`);
  }

  // These rules depend on the value of a supported option.
  if ((format === 'pzn' || format === 'pzn7' || format === 'pzn8') && values.variant !== undefined
    && values.variant !== null) {
    if (values.variant !== 'pzn7' && values.variant !== 'pzn8') {
      throw new EncodeError(`Format "${format}" does not support the value "${String(values.variant)}" of the option "variant"`);
    }
    if (values.variant === 'pzn7' && values.pzn8 === true) {
      throw new EncodeError('PZN: the options "variant" and "pzn8" disagree');
    }
  }
  if ((format === 'maxicode' || format === 'maxi-code') && values.primary !== undefined && values.primary !== null
    && values.mode !== 2 && values.mode !== 3) {
    throw new EncodeError('MaxiCode: the option "primary" applies only to modes 2 and 3');
  }
}
