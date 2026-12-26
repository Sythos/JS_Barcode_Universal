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
 * Sythos Barcode Suite — public API.
 *
 * Two functions carry the whole surface:
 *
 *   encode(text, { format })  ->  BitMatrix
 *   decode(image, { formats })  ->  Result[]
 *
 * Everything else is a renderer or a format-specific escape hatch. The core is
 * free of I/O and of any platform assumption: images go in as
 * `{ data, width, height }` with RGBA bytes, which is exactly what `ImageData`
 * is, so a canvas, an `OffscreenCanvas`, sharp, jimp and node-canvas all work
 * without an adapter.
 *
 * @module @sythos/js_barcode_universal
 */
import { BitMatrix } from './ts/core/bit-matrix.js';
import type { GS1CompositeComponent, GS1CompositeInput } from './ts/composite/index.js';
import type { DXFilmEdgeFields } from './ts/oned/dxfilmedge.js';
import type { DotCodeInput } from './ts/dotcode/encoder.js';
export { BitMatrix };
export { BarcodeError, EncodeError, NotFoundError, FormatError, ChecksumError, } from './ts/core/errors.js';
export { LuminanceSource } from './ts/image/luminance.js';
export { binarize, binarizeGlobal, binarizeHybrid } from './ts/image/binarizer.js';
export * from './ts/oned/index.js';
export { toSVG, toSVGDataURI } from './ts/render/svg.js';
export { toImageData, toCanvas } from './ts/render/image-data.js';
export { toPNG, toPNGDataURI } from './ts/render/png.js';
export { renderToCanvasAuto, isWebGL2Available } from './ts/render/index.js';
export { renderToCanvasAutoAsync, isWebGPUAvailable } from './ts/render/index.js';
export { encodeQR, decodeQR, detectQR, detectAndDecodeQR } from './ts/qr/index.js';
export { encodeDataMatrix, decodeDataMatrix, detectDataMatrix, detectAndDecodeDataMatrix, } from './ts/datamatrix/index.js';
export { encodeAztec, decodeAztec, detectAztec, detectAndDecodeAztec } from './ts/aztec/index.js';
export * from './ts/aztecrune/index.js';
export { encodePDF417, decodePDF417, detectPDF417, detectAndDecodePDF417 } from './ts/pdf417/index.js';
export * from './ts/compactpdf417/index.js';
export * from './ts/databar/index.js';
export {
    encodeMaxiCode,
    decodeMaxiCode,
    detectMaxiCode,
    detectAndDecodeMaxiCode,
} from './ts/maxicode/index.js';
export {
    encodeCodablockF,
    decodeCodablockF,
    detectCodablockF,
    detectAndDecodeCodablockF,
} from './ts/codablockf/index.js';
export {
    encodeCode16K,
    decodeCode16K,
    detectCode16K,
    detectAndDecodeCode16K,
} from './ts/code16k/index.js';
export * from './ts/dotcode/index.js';
export * from './ts/hanxin/index.js';
export { encodeMicroPDF417, decodeMicroPDF417, detectMicroPDF417, detectAndDecodeMicroPDF417, } from './ts/micropdf417/index.js';
export { encodeMicroQR, decodeMicroQR, detectMicroQR, detectAndDecodeMicroQR } from './ts/microqr/index.js';
export { encodeRMQR, decodeRMQR, detectRMQR, detectAndDecodeRMQR } from './ts/rmqr/index.js';
export { encodeFrameQR, decodeFrameQR, detectFrameQR, detectAndDecodeFrameQR, } from './ts/frameqr/index.js';
export {
    GS1_COMPOSITE_PROFILE,
    GS1_COMPOSITE_HOSTS,
    encodeGS1Composite,
    decodeGS1Composite,
    detectGS1Composite,
    detectAndDecodeGS1Composite,
} from './ts/composite/index.js';
export type {
    GS1CompositeHostFormat,
    GS1CompositeComponent,
    GS1Element,
    GS1CompositeInput,
    GS1CompositeOptions,
    GS1CompositeResult,
} from './ts/composite/index.js';
export type FormatInfo = {
    id: string;
    label: string;
    canWrite: boolean;
    canRead: boolean;
    kind: '1D' | '2D';
    role?: 'supplement';
};
export type EncodeInput = string | number | GS1CompositeInput | DXFilmEdgeFields | DotCodeInput
  | { postalCode: string; machineId: string }
  | { postalCode: string; addressLocator: string; customerInfo: string }
  | { countryCode: string; postalCode: string };
/**
 * Every format this build supports.
 *
 * Writing and reading are listed separately on purpose. Writing a symbology is
 * a table lookup; reading one needs a detector that finds it in a photograph,
 * which is far more work. The two lists legitimately differ, and saying so
 * here is better than failing at call time.
 *
 * @returns {FormatInfo[]}
 */
export declare function listFormats(): FormatInfo[];
export type EncodeOptionsBase = {
    /** `DETECT` is the only level of Micro QR M1. */
    ecc?: 'L' | 'M' | 'Q' | 'H' | 'L1' | 'L2' | 'L3' | 'L4' | 1 | 2 | 3 | 4 | 'DETECT';
    /** A number, a Micro QR version (`M1` to `M4`) or an rMQR geometry (`R7x43`). */
    version?: number | string;
    checkDigit?: boolean;
    customerEncoding?: 'character' | 'numeric';
    custinfoenc?: 'character' | 'numeric';
    pzn8?: boolean;
    /** PZN, Code 25 or DataBar variant name, or a MicroPDF417 variant number 1-34. */
    variant?: 'pzn7' | 'pzn8' | 'standard' | 'industrial' | 'iata' | 'data-logic' | 'matrix'
        | 'omnidirectional' | 'truncated' | 'stacked' | 'expanded' | 'limited'
        | 'stacked-omnidirectional' | 'stacked-omni' | 'stackedomni' | number;
    wideRatio?: number;
    telepenMode?: 'ascii' | 'numeric';
    numeric?: boolean;
    fullAscii?: boolean;
    gs1?: boolean;
    layers?: number;
    compact?: boolean;
    eccPercent?: number;
    eccLevel?: number;
    columns?: number;
    rows?: number;
    rowHeight?: number;
    compaction?: 'auto' | 'text' | 'byte' | 'numeric';
    eci?: number;
    aspectRatio?: number;
    mode?: 0 | 1 | 2 | 3 | 4 | 5 | 'auto' | 'numeric' | 'alphanumeric' | 'text' | 'byte' | 'kanji'
        | 'ascii' | 'A' | 'B' | 'C';
    primary?: {
        postalCode: string;
        countryCode: number;
        serviceClass: number;
    };
    /** Data Matrix symbol shape. */
    shape?: 'any' | 'square' | 'rectangular';
    /** Data Matrix or DotCode payload encoding. */
    encoding?: 'ascii' | 'base256' | 'utf8' | 'latin1' | 'binary';
    /** Kanji mode selection of the FrameQR Code profile. */
    kanji?: boolean;
    /** DotCode width in modules. */
    width?: number;
    /** Code 16K, Codablock-F or DataBar Stacked separator height. */
    separatorHeight?: number;
    /** DataBar Stacked row heights and separator width. */
    topHeight?: number;
    bottomHeight?: number;
    separatorModules?: number;
    /** Codabar start and stop characters (A, B, C or D). */
    start?: string;
    stop?: string;
    /** Aztec Rune inverted polarity. */
    inverted?: boolean;
    linkage?: boolean;
    moduleScale?: number;
    scale?: number;
    height?: number;
    component?: GS1CompositeComponent;
    separatorGap?: 1 | 2 | 3;
    canvas?: {
        shape?: 'square' | 'circle' | 'diamond';
        size?: number;
        width?: number;
        height?: number;
        centerX?: number;
        centerY?: number;
        angle?: 0 | 90 | 180 | 270;
    };
};
export type QREncodeOptions = EncodeOptionsBase & {
    format?: 'qr' | 'qrcode';
    /** QR version 1-40. */
    version?: number;
    /** QR data mask 0-7. The best-scoring mask is used if omitted. */
    mask?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
    /** QR byte-mode interpretation. */
    charset?: 'auto' | 'utf-8' | 'iso-8859-1';
};
export type FrameQREncodeOptions = EncodeOptionsBase & {
    format: 'frameqr' | 'frame-qr' | 'canvas-qr';
    /** QR data mask 0-7. */
    mask?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
    /** QR byte-mode interpretation. */
    charset?: 'auto' | 'utf-8' | 'iso-8859-1';
};
export type OtherEncodeOptions = EncodeOptionsBase & {
    format: string;
    /** Han Xin data mask. */
    mask?: 0 | 1 | 2 | 3;
    /** rMQR, Aztec or MaxiCode character set. Each encoder has its own values. */
    charset?: 'auto' | 'utf-8' | 'iso-8859-1' | 'latin1';
};
export type EncodeOptions = QREncodeOptions | FrameQREncodeOptions | OtherEncodeOptions;
/**
 * Encode a payload into a barcode matrix.
 *
 * The result is a `BitMatrix` where a set bit is a dark module, with no quiet
 * zone — the renderers add that, because the right margin depends on the
 * output medium. Linear symbols come back one module tall; height is a
 * rendering decision, not an encoding one.
 *
 * @param {string | number | GS1CompositeInput} text
 * @param {object} [options]
 * @param {string} [options.format] Format id. Default 'qr'.
 * @param {'L'|'M'|'Q'|'H'|'L1'|'L2'|'L3'|'L4'|1|2|3|4} [options.ecc] QR or Han Xin error-correction level.
 * @param {number|string} [options.version] QR 1-40, Han Xin 1-3, Micro QR M1-M4 or rMQR geometry. Auto if omitted.
 * @param {boolean} [options.checkDigit] Append a check digit, where optional.
 * @param {'character'|'numeric'} [options.customerEncoding] Australia Post customer-data encoding.
 * @param {'character'|'numeric'} [options.custinfoenc] Australia Post compatibility alias.
 * @param {boolean} [options.pzn8] Select the eight-digit PZN profile.
 * @param {string|number} [options.variant] PZN, Code 25 or DataBar variant name, or MicroPDF417 variant number.
 * @param {number} [options.wideRatio] Wide-bar ratio for Code 25 variants.
 * @param {boolean} [options.fullAscii] Code 39 extended encoding.
 * @param {boolean} [options.gs1] Emit a leading FNC1.
 * @param {GS1CompositeComponent} [options.component] Bounded GS1 Composite component selection.
 * @param {1|2|3} [options.separatorGap] Composite separator rows.
 * @param {number} [options.layers] Aztec layer count; automatic if omitted.
 * @param {boolean} [options.compact] Force an Aztec Compact or Full symbol.
 * @param {number} [options.eccPercent] Requested Aztec error-correction percentage.
 * @param {number} [options.eccLevel] PDF417 error-correction level, 0-8.
 * @param {number} [options.columns] PDF417 columns, 1-30.
 * @param {number} [options.rows] PDF417 rows, 3-90.
 * @param {number} [options.rowHeight] PDF417 row height in modules.
 * @param {'auto'|'text'|'byte'|'numeric'} [options.compaction] PDF417 compaction mode.
 * @param {number} [options.eci] MicroPDF417 byte-compaction ECI assignment (3 or 26).
 * @param {number} [options.aspectRatio] Preferred MicroPDF417 symbol aspect ratio.
 * @param {0|1|2|3|4|5|6|7} [options.mask] QR data mask 0-7, or Han Xin data mask 0-3.
 * @param {string|number} [options.mode] MaxiCode or Code 16K mode, or Han Xin, Micro QR, rMQR or Telepen payload mode.
 * @param {object} [options.canvas] FrameQR Code artwork reservation.
 * @param {'square'|'circle'|'diamond'} [options.canvas.shape] Canvas shape.
 * @param {number} [options.canvas.size] Odd canvas size in QR modules.
 * @param {number} [options.canvas.width] Canvas width in QR modules.
 * @param {number} [options.canvas.height] Canvas height in QR modules.
 * @param {number} [options.canvas.centerX] Canvas centre X in QR modules.
 * @param {number} [options.canvas.centerY] Canvas centre Y in QR modules.
 * @param {0|90|180|270} [options.canvas.angle] Canvas quarter-turn.
 * @returns {BitMatrix}
 * @throws {EncodeError} If the selected format does not support an option or its value.
 */
export declare function encode<F extends string>(
    text: EncodeInput,
    options?: EncodeOptions & { format?: F } & (F extends 'qr' | 'qrcode' ? QREncodeOptions : unknown),
): BitMatrix;
export type DecodeResult = {
    /** Decoded text. PostBar and DX Film Edge results do not have this field. */
    text?: string;
    format: string;
    /** PostBar postal code. */
    postalCode?: string;
    /** PostBar address locator. */
    addressLocator?: string;
    /** PostBar customer information. */
    customerInfo?: string;
    /** PostBar.G12 country code. */
    countryCode?: string;
    /** PostBar machine identifier. */
    machineId?: string;
    /** DX Film Edge product code. */
    productCode?: number;
    /** DX Film Edge generation. */
    generation?: number;
    /** DX Film Edge frame number. */
    frameNumber?: number;
    /** DX Film Edge half-frame flag. */
    halfFrame?: boolean;
    /**
     * Raw octets exposed by byte-oriented payload modes, before text decoding.
     */
    bytes?: Uint8Array;
    /**
     * PDF417 compaction segments in source order.
     */
    segments?: {
        mode: 'text' | 'byte' | 'numeric';
        text: string;
        bytes: Uint8Array;
        eci: number;
        latch: number | null;
        codewordStart: number;
        codewordEnd: number;
    }[];
    /**
     * Symbol version. Micro QR returns 'M1' to 'M4'. QR, rMQR, FrameQR and Han Xin return a number.
     */
    version?: number | 'M1' | 'M2' | 'M3' | 'M4';
    /**
     * Error-correction level of QR family and Han Xin symbols.
     */
    ecc?: string;
    /**
     * Aztec layer count.
     */
    layers?: number;
    /**
     * Whether an Aztec symbol is Compact.
     */
    compact?: boolean;
    /**
     * Reed–Solomon corrections applied by an Aztec decode.
     */
    corrections?: number;
    /**
     * PDF417 row count.
     */
    rows?: number;
    /**
     * PDF417 column count.
     */
    columns?: number;
    /**
     * PDF417 error-correction level.
     */
    eccLevel?: number;
    /**
     * PDF417 row height in modules.
     */
    rowHeight?: number;
    /** Detected integer module scale for stacked formats. */
    moduleSize?: number;
    /**
     * Codablock F and Code 16K return whether the checks passed.
     * GS1 DataBar Stacked, Limited and Expanded return the check value.
     */
    checksum?: boolean | number;
    /**
     * MicroPDF417 predefined variant number, or the GS1 DataBar variant name.
     */
    variant?: number | 'stacked' | 'stacked-omnidirectional' | 'limited' | 'expanded';
    /**
     * MicroPDF417 fixed error-correction codewords.
     */
    eccCodewords?: number;
    /**
     * FrameQR Code profile identifier.
     */
    profile?: string;
    /**
     * Whether the profile is certified by its originator.
     */
    certified?: boolean;
    /**
     * Canvas reservation metadata for the FrameQR Code profile.
     */
    canvas?: object;
    /**
     * Attached EAN/UPC supplement.
     */
    addon?: {
        format: 'ean2' | 'ean5';
        text: string;
        parity: string;
        checksum?: number;
    };
    /**
     * Camera-profile confidence from 0 to 1.
     */
    confidence?: number;
    /**
     * Camera-profile bounds in the scanned orientation.
     */
    bounds?: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    /**
     * Camera-profile orientation in degrees.
     */
    rotation?: 0 | 45 | 90 | 135 | 180 | 225 | 270 | 315;
    /**
     * Camera-profile validation evidence.
     */
    quality?: {
        quietZone: boolean;
        checksum: boolean | null;
        rows: number | null;
        consistency: number | null;
    };
    /**
     * Whether the physical symbol is classified as GS1.
     */
    gs1?: boolean;
    /**
     * GS1 symbology identifier.
     */
    symbologyIdentifier?: string;
    /**
     * Parsed GS1 Application Identifier fields.
     */
    elements?: Array<{
        ai: string;
        value: string;
        fixed?: boolean;
    }>;
    /**
     * Semantic GS1 parsing error after a valid physical read.
     */
    gs1ParseError?: string;
    /**
     * GS1 DataBar GTIN-14 payload.
     */
    gtin?: string;
    /**
     * GS1 DataBar linkage flag.
     */
    linkage?: boolean;
    /** Whether an optional numeric check digit was validated. */
    checkDigit?: boolean;
    /** PZN variant identified by the decoder. */
    pznVariant?: 'pzn7' | 'pzn8';
    /** Whether the bounded GS1 Composite component is CC-A or CC-B. */
    component?: 'cc-a' | 'cc-b';
    /** Selected MicroPDF417-derived composite component variant. */
    componentVariant?: number;
    componentRows?: number;
    componentColumns?: number;
    componentRowHeight?: number;
    separatorGap?: number;
    linearFormat?: string;
    linear?: Record<string, unknown>;
    /**
     * Payload or symbol mode. The values depend on the format:
     * MaxiCode 2 to 5, Code 16K 0 to 4, Micro QR 'numeric', 'alphanumeric', 'byte' or 'kanji',
     * Han Xin 'numeric', 'text' or 'byte', Telepen 'ascii' or 'numeric'.
     */
    mode?: 0 | 1 | 2 | 3 | 4 | 5 | 'numeric' | 'alphanumeric' | 'byte' | 'kanji' | 'text' | 'ascii';
    /** Data mask. QR and FrameQR use 0 to 7. rMQR uses 4. Micro QR, Han Xin and DotCode use 0 to 3. */
    mask?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
    /** Whether a Micro QR, MaxiCode, Han Xin, DotCode or Aztec Rune symbol has inverted modules. */
    inverted?: boolean;
    /** Whether a Micro QR symbol is mirrored. */
    mirrored?: boolean;
    /** Corrected bits of the Micro QR format information. */
    formatCorrections?: number;
    /** rMQR size name, for example 'R7x43'. */
    name?: string;
    /** Symbol corners in image coordinates, for two-dimensional results. */
    corners?: Array<{
        x: number;
        y: number;
    }>;
    /** Sampled module matrix. */
    matrix?: BitMatrix;
    /** Data Matrix corrections. It has the same value as `corrections`. */
    correctedErrors?: number;
    /** Data Matrix symbol size entry. */
    symbol?: {
        readonly width: number;
        readonly height: number;
        readonly rows: number;
        readonly columns: number;
        readonly regionWidth: number;
        readonly regionHeight: number;
        readonly dataRegionWidth: number;
        readonly dataRegionHeight: number;
        readonly dataRegionRows: number;
        readonly dataRegionColumns: number;
        readonly dataCodewords: number;
        readonly errorCodewords: number;
        readonly blockCount: number;
        readonly eccPerBlock: number;
        readonly dataBlockLengths: readonly number[];
    };
    /** Aztec error-correction share in percent. */
    eccPercent?: number;
    /** Aztec Rune value. */
    value?: number;
    /** Aztec Rune size in modules. */
    dimension?: number;
    /** Codewords of PDF417 family and Code 16K symbols. */
    codewords?: number[];
    /** Separator height of Code 16K and GS1 DataBar Stacked symbols. */
    separatorHeight?: number;
    /** Whether the Code 128 data starts with FNC1. */
    fnc1AtStart?: boolean;
    /** Text positions of the other FNC1 characters. */
    fnc1Positions?: number[];
    /** FrameQR Code canvas reservation. It has the same value as `canvas`. */
    frame?: object;
    /** FrameQR Code canvas damage report. */
    canvasDamage?: object;
    /** DotCode width in modules. */
    width?: number;
    /** DotCode height, or GS1 DataBar Limited and Expanded height. */
    height?: number;
    /** DotCode data codeword count. */
    dataCodewords?: number;
    /** DotCode error-correction codeword count. */
    errorCodewords?: number;
    /** DotCode byte encoding. */
    encoding?: 'utf8' | 'latin1';
    /** Element string of GS1 DataBar Expanded and GS1 Composite symbols. */
    raw?: string;
    /** Whether the GS1 DataBar check value is correct. */
    checksumValid?: boolean;
    /** GS1 DataBar Expanded data character count. */
    dataCharacters?: number;
    /** GS1 DataBar Expanded pair count. */
    pairs?: number;
    /** Module scale of GS1 DataBar and GS1 Composite symbols. */
    moduleScale?: number;
    /** GS1 DataBar Stacked top row height. */
    topHeight?: number;
    /** GS1 DataBar Stacked bottom row height. */
    bottomHeight?: number;
    /** GS1 DataBar Stacked Omnidirectional separator row count. */
    separatorModules?: number;
    /** GS1 DataBar detector score. */
    score?: number;
    /** GS1 DataBar decode result without the detector geometry. */
    result?: Record<string, unknown>;
    /** MaxiCode structured primary message for modes 2 and 3. */
    primary?: {
        postalCode: string;
        countryCode: number;
        serviceClass: number;
    };
};
/**
 * @typedef {object} DecodeResult
 * @property {string} [text] Decoded text. PostBar and DX Film Edge results do not have this field.
 * @property {string} format
 * @property {Uint8Array} [bytes] Raw octets exposed by byte-oriented payload modes, before text decoding.
 * @property {{mode: 'text'|'byte'|'numeric', text: string, bytes: Uint8Array, eci: number, latch: number|null, codewordStart: number, codewordEnd: number}[]} [segments] PDF417 compaction segments in source order.
 * @property {number|'M1'|'M2'|'M3'|'M4'} [version] Symbol version. Micro QR returns a string.
 * @property {string} [ecc] QR error-correction level.
 * @property {number} [layers] Aztec layer count.
 * @property {boolean} [compact] Whether an Aztec symbol is Compact.
 * @property {number} [corrections] Reed–Solomon corrections applied by an Aztec decode.
 * @property {number} [rows] PDF417 row count.
 * @property {number} [columns] PDF417 column count.
 * @property {number} [eccLevel] PDF417 error-correction level.
 * @property {number} [rowHeight] PDF417 row height in modules.
 * @property {number|'stacked'|'stacked-omnidirectional'|'limited'|'expanded'} [variant] MicroPDF417 variant number, or GS1 DataBar variant name.
 * @property {number} [eccCodewords] MicroPDF417 fixed error-correction codewords.
 * @property {string} [profile] FrameQR Code profile identifier.
 * @property {boolean} [certified] Whether the profile is certified by its originator.
 * @property {object} [canvas] Canvas reservation metadata for the FrameQR Code profile.
 * @property {{format:'ean2'|'ean5', text:string, parity:string, checksum?:number}} [addon] Attached EAN/UPC supplement.
 * @property {number} [confidence] Camera-profile confidence from 0 to 1.
 * @property {{x:number,y:number,width:number,height:number}} [bounds] Camera-profile bounds in the scanned orientation.
 * @property {0|45|90|135|180|225|270|315} [rotation] Camera-profile orientation in degrees.
 * @property {{quietZone:boolean,checksum:boolean|null,rows:number|null,consistency:number|null}} [quality] Camera-profile validation evidence.
 * @property {boolean} [gs1] Whether the physical symbol is classified as GS1.
 * @property {string} [symbologyIdentifier] GS1 symbology identifier.
 * @property {Array<{ai:string,value:string,fixed?:boolean}>} [elements] Parsed GS1 Application Identifier fields.
 * @property {string} [gs1ParseError] Semantic GS1 parsing error after a valid physical read.
 * @property {string} [gtin] GS1 DataBar GTIN-14 payload.
 * @property {boolean} [linkage] GS1 DataBar linkage flag.
 * @property {boolean} [checkDigit] Whether an optional numeric check digit was validated.
 * @property {'pzn7'|'pzn8'} [pznVariant] PZN variant identified by the decoder.
 * @property {0|1|2|3|4|5|6|7} [mask] Data mask.
 * @property {0|1|2|3|4|5|'numeric'|'alphanumeric'|'byte'|'kanji'|'text'|'ascii'} [mode] Payload or symbol mode. The values depend on the format.
 * @property {boolean} [inverted] Whether the symbol has inverted modules.
 * @property {string} [postalCode] PostBar postal code.
 * @property {string} [addressLocator] PostBar address locator.
 * @property {string} [customerInfo] PostBar customer information.
 * @property {string} [countryCode] PostBar.G12 country code.
 * @property {string} [machineId] PostBar machine identifier.
 * @property {number} [productCode] DX Film Edge product code.
 * @property {number} [generation] DX Film Edge generation.
 * @property {number} [frameNumber] DX Film Edge frame number.
 * @property {boolean} [halfFrame] DX Film Edge half-frame flag.
 */
/**
 * Find and decode every barcode in an image.
 *
 * Returns an array, empty when nothing is found — an image with no barcode is
 * an ordinary outcome for a camera frame, not an error, and throwing would
 * make the common scanning loop a try/catch.
 *
 * @param {{data: Uint8ClampedArray|Uint8Array|number[], width: number, height: number}} image
 * @param {object} [options]
 * @param {string[]} [options.formats] Restrict to these format ids.
 * @param {boolean} [options.tryHarder] Retry inverted and rotated. Default true.
 * @param {'global'|'hybrid'|'auto'} [options.binarizer]
 * @param {'camera'} [options.profile] Opt-in strict camera profile for validated 1D reads.
 * @param {object} [options.frameqr] FrameQR Code detector options when
 *   the profile marker is not preserved through image rendering.
 * @param {'character'|'numeric'} [options.customerEncoding] Australia Post customer-data encoding.
 * @param {'character'|'numeric'} [options.custinfoenc] Australia Post compatibility alias.
 * @returns {DecodeResult[]}
 */
export declare function decode(image: {
    data: Uint8ClampedArray | Uint8Array | number[];
    width: number;
    height: number;
}, options?: {
    formats?: string[];
    tryHarder?: boolean;
    binarizer?: 'global' | 'hybrid' | 'auto';
    profile?: 'camera';
    frameqr?: object;
    customerEncoding?: 'character' | 'numeric';
    custinfoenc?: 'character' | 'numeric';
}): DecodeResult[];
/**
 * Decode, or throw if nothing is found.
 *
 * @param {{data: Uint8ClampedArray|Uint8Array|number[], width: number, height: number}} image
 * @param {object} [options]
 * @returns {DecodeResult}
 */
export declare function decodeStrict(image: {
    data: Uint8ClampedArray | Uint8Array | number[];
    width: number;
    height: number;
}, options?: object): DecodeResult;
/** Library version, matching package.json. */
export declare const VERSION = "1.6.14";
