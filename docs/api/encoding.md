# Encoding barcodes

Encoding starts with a payload and ends with a [`BitMatrix`](https://github.com/Sythos/JS_Barcode_Universal/blob/main/src/ts/core/bit-matrix.d.ts).
The matrix contains one bit per barcode module: a set bit is dark ink and an
unset bit is the light background. It has no quiet zone; choose that later in a
renderer.

For the smallest application-facing surface, use `encode()` from the package
root. For format-specific work, import the named encoder from the matching
public subpath.

## The general encoder

```ts
encode(text: string | number, options?: EncodeOptions): BitMatrix
```

The exported declaration spells the options out inline. These are the fields
currently accepted by the root facade:

| Option | Values | Used by |
| --- | --- | --- |
| `format` | A registry id such as `qr`, `datamatrix`, `code128` or `pdf417` | Selects the symbology. Default: `qr`. |
| `ecc` | QR `L`/`M`/`Q`/`H`, Han Xin `L1`–`L4` (or `1`–`4`), Micro QR M1 `DETECT` | QR-family and Han Xin error correction. rMQR permits `M` and `H`. |
| `version` | QR `1`–`40`, Han Xin `1`–`3`, Micro QR `M1`–`M4`, rMQR `1`–`32` or a geometry such as `R7x43` | A fixed version or geometry. |
| `checkDigit` | `boolean` | Optional check digits for supported linear writers. |
| `fullAscii` | `boolean` | Code 39 extended character mapping. |
| `gs1` | `boolean` | Emits a leading FNC1, for example for GS1-128. |
| `variant` | A name, or a MicroPDF417 number `1`–`34` | PZN, Code 25, DataBar and MicroPDF417 variants. |
| `start`, `stop` | `A`, `B`, `C`, `D` | Codabar start and stop characters. |
| `layers` | `number` | Forces Aztec layer selection. |
| `compact` | `boolean` | Forces the Aztec Compact or Full shape. |
| `eccPercent` | `number` | Requested Aztec error-correction percentage. |
| `inverted` | `boolean` | Aztec Rune polarity. |
| `eccLevel` | `0`–`8` | PDF417 error-correction level. |
| `columns` | `number` | PDF417-family, Codablock-F and DotCode column count. |
| `rows` | `3`–`90` for PDF417, `2`–`16` for Code 16K | Stacked symbol and DotCode row count. |
| `width`, `height` | `number` | DotCode dimensions. `height` also sets the DataBar height. |
| `rowHeight` | `number` | Stacked row height in modules. |
| `separatorHeight` | positive integer | Code 16K, Codablock-F and DataBar Stacked separator height. |
| `mode` | Micro QR and rMQR `numeric`/`alphanumeric`/`byte`/`kanji` (rMQR also `auto`), Han Xin `auto`/`numeric`/`text`/`byte`, MaxiCode `2`–`5`, Code 16K `A`/`B`/`C` or `0`–`4`, Telepen `ascii`/`numeric` | Payload or symbol mode. |
| `mask` | QR and FrameQR `0`–`7`; Micro QR, Han Xin and DotCode `0`–`3` | Data mask. |
| `charset` | QR, FrameQR and rMQR `auto`/`utf-8`/`iso-8859-1`, Aztec `utf-8`, MaxiCode `latin1` | Character set. |
| `shape` | `any`, `square`, `rectangular` | Data Matrix symbol shape. |
| `encoding` | Data Matrix `ascii`/`base256`, DotCode `utf8`/`latin1`/`binary` | Payload encoding. |
| `compaction` | `auto`, `text`, `byte`, `numeric` | PDF417 compaction preference. |
| `eci` | `3` or `26` | rMQR and MicroPDF417 ECI assignment. |
| `aspectRatio` | `number` | Preferred PDF417-family or DotCode aspect ratio. |
| `canvas`, `kanji` | Object, `boolean` | FrameQR Code canvas reservation; Kanji mode of QR and FrameQR. |
| `wideRatio` | `2`–`8` (Code 39: `2` or `3`) | Wide-bar ratio of Code 39, ITF, Codabar, Code 11 and Code 25. |

The formats share one public option type. A successful type check does not
prove that the selected format uses an option. `encode()` checks this at
runtime. It throws an `EncodeError` for an option or a value that the selected
format does not support.

The check has these exceptions:

- An unset option (`undefined` or `null`) is valid for every format.
- A `false` switch, for example `gs1: false`, is valid for every format.
- `checkDigit: true` is valid for a format with a mandatory check character.
- A name that is not an encode option, for example `margin`, is ignored.

A renderer option with the same name as an encode option is checked. For
example, pass `scale` to the renderer, not to `encode()`.

## Current format ids

Use these ids with the root encoder. The registry in the running package is the
final authority if a future release changes a capability flag:

| Kind | Format ids |
| --- | --- |
| 1D | `ean13`, `ean8`, `upca`, `isbn`, `upce`, `code128`, `gs1128`, `code39`, `code93`, `itf`, `itf14`, `codabar`, `code11`, `msi`, `pharmacode` |
| Supplements | `ean2`, `ean5` |
| 2D | `qr`, `datamatrix`, `aztec`, `aztecrune`, `pdf417`, `compactpdf417`, `micropdf417`, `microqr`, `rmqr`, `frameqr`, `maxicode`, `codablockf`, `code16k`, `dotcode`, `hanxin` |
| GS1 | `gs1databar14`, `gs1databar-limited`, `gs1databar-stacked`, `gs1databar-stacked-omnidirectional` |

The name alone does not mean “readable in every image”. Check
`listFormats()` at runtime; for example, Pharmacode is currently writable but
not enabled in the generic reader, while EAN-2 and EAN-5 are parent-bound
add-ons.

## A root-level example

```js
import {
  encode,
  toSVGDataURI,
} from '@sythos/js_barcode_universal';

const matrix = encode('https://www.sythos.net/', {
  format: 'qr',
  ecc: 'H',
});

const dataUri = toSVGDataURI(matrix, {
  scale: 8,
  margin: 4,
  dark: '#10131a',
  light: '#ffffff',
});

console.log(matrix.width, matrix.height);
console.log(dataUri.startsWith('data:image/svg+xml'));
// true
```

The QR encoder chooses the smallest version that fits unless `version` is
forced. A forced version can make a payload fail even when automatic selection
would succeed. Error correction consumes capacity too, so `H` is more robust
but usually needs a larger symbol than `L`.

## Direct format encoders

The same matrix contract is available without the general dispatcher:

```js
import { encodeDataMatrix } from '@sythos/js_barcode_universal/datamatrix';
import { encodeQR } from '@sythos/js_barcode_universal/qr';
import { encodeCode128 } from '@sythos/js_barcode_universal/oned';

const qr = encodeQR('direct QR', { ecc: 'M' });
const dataMatrix = encodeDataMatrix('direct Data Matrix');
const linear = encodeCode128('ABC-123456');

console.log(qr.width === qr.height); // true
console.log(dataMatrix.width > 0);   // true
console.log(linear.height);          // 1: render it with barHeight later
```

Useful direct families include:

| Import | Representative functions |
| --- | --- |
| `@sythos/js_barcode_universal/oned` | `encodeEAN13`, `encodeCode128`, `encodeCode39`, `encodeITF14`, Code 25 variants, `encodeCode32`, `encodePZN`, `encodeMSI`, `encodeTelepen`, `encodeTelepenNumeric`, `encodePharmacode`, `encodePostnet`, `encodePlanet`, `encodeRM4SCC`, `encodeKIX`, `encodeAustraliaPost`, `encodeJapanPost`, `encodeIMB`, add-on and GS1 helpers |
| `@sythos/js_barcode_universal/qr` | `encodeQR` |
| `@sythos/js_barcode_universal/datamatrix` | `encodeDataMatrix`, `encodeDataMatrixCodewords` |
| `@sythos/js_barcode_universal/aztec` | `encodeAztec` |
| `@sythos/js_barcode_universal/aztecrune` | `encodeAztecRune` |
| `@sythos/js_barcode_universal/pdf417` | `encodePDF417` and compaction helpers |
| `@sythos/js_barcode_universal/compactpdf417` | `encodeCompactPDF417` |
| `@sythos/js_barcode_universal/micropdf417` | `encodeMicroPDF417` |
| `@sythos/js_barcode_universal/microqr` | `encodeMicroQR` |
| `@sythos/js_barcode_universal/rmqr` | `encodeRMQR` |
| `@sythos/js_barcode_universal/frameqr` | `encodeFrameQR` |
| `@sythos/js_barcode_universal/codablockf` | `encodeCodablockF` |
| `@sythos/js_barcode_universal/code16k` | `encodeCode16K` |
| `@sythos/js_barcode_universal/hanxin` | `encodeHanXin`, `encodeHanXinBytes` |

These direct functions expose format-specific signatures. Their declarations
are the best reference for special payload types and options; the subpath map
is in [Subpath exports](subpath-exports.md).

## Linear symbols and supplements

Linear encoders return a one-module-tall matrix. This is intentional: the
renderer decides the physical bar height. For example:

```js
import {
  encodeEAN13WithAddon,
  encodeCode128,
} from '@sythos/js_barcode_universal/oned';
import { toImageData } from '@sythos/js_barcode_universal';

const ean = encodeEAN13WithAddon('5901234123457', '05');
const code128 = encodeCode128('0101234567890128', { gs1: true });

const retailImage = toImageData(ean, { scale: 4, margin: 9, barHeight: 96 });
const shippingImage = toImageData(code128, { scale: 3, margin: 10, barHeight: 72 });

console.log(retailImage.width, shippingImage.height);
```

Check digits are validated or generated according to the selected writer’s
contract. Do not treat a generated symbol as a proof that a product number is
assigned to your organisation; the SDK only handles the encoding rules.

## Payload limits are real limits

Every symbology has finite capacity. QR version, PDF417 rows/columns,
MicroPDF417 variants, Micro QR versions and rMQR sizes all constrain the
payload. A payload that does not fit must fail rather than be truncated. Bytes
are not the same as Unicode characters for byte-oriented formats, so test the
actual input and selected options.

Keep render dimensions bounded by the application. `scale`, `margin` and
`barHeight` become pixel allocations; do not pass untrusted values straight
from a request or form. The SDK applies its own validation, but an application
should still enforce a practical output budget before calling a renderer.
