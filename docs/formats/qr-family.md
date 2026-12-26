# QR family

The QR family in this SDK contains three separate runtime formats:

| Label | `id` | Write | Read | Geometry |
| --- | --- | :---: | :---: | --- |
| QR Code | `qr` | ✅ | ✅ | Square QR Model 2, versions 1–40. |
| Micro QR Code | `microqr` | ✅ | ✅ | Compact M1–M4 family. |
| rMQR Code | `rmqr` | ✅ | ✅ | 32 standard rectangular geometries. |

They share broad ideas such as masking and Reed–Solomon error correction, but
their function patterns, format information, capacity tables and detectors are
different. Do not treat one ID as a spelling variant of another.

## QR Code Model 2

The `qr` module implements the ordinary square QR Model 2 family, versions
1–40 and error-correction levels `L`, `M`, `Q` and `H`. When no version is
forced, the encoder selects the smallest version that fits the payload and the
requested options. It can use Numeric, Alphanumeric, Byte and Kanji modes when
the input and runtime provide the required character support. Byte handling can
use automatic charset selection, UTF-8 or ISO-8859-1.

```js
import {
  decodeQR,
  encodeQR,
} from '@sythos/js_barcode_universal/qr';

const matrix = encodeQR('https://www.sythos.net/', {
  ecc: 'H',
  charset: 'utf-8',
});

const decoded = decodeQR(matrix);
console.log(decoded.text);
```

### FNC1 separators when reading

The reader retains the FNC1 mode from the symbol. With FNC1 active, a single
`%` in an Alphanumeric segment becomes the group separator, character code 29
(`\u001D`). An escaped pair `%%` becomes one literal `%`. Without FNC1, percent
characters remain unchanged. The reader does not infer FNC1 from the payload.

Escapes apply within each Alphanumeric segment. A percent at the end of one
segment and a percent at the start of the next are two separate separators,
not an escaped pair. Byte segments retain their text and raw bytes; the FNC1
rule does not replace their percent characters. Numeric and Kanji decoding
also keep their existing behavior. ECI changes do not clear the FNC1 state.

FNC1 first position activates the GS1 separator rule. FNC1 second position
also activates the rule. The reader converts its eight-bit application
indicator and returns it before the payload in `text`: values 0–99 become two
digits, and values 165–190 or 197–222 become `A`–`Z` or `a`–`z` (ASCII plus 100).
Other values produce `FormatError`. The indicator does not change raw `bytes`
and is not exposed as metadata. This fix does not validate GS1 Application Identifiers or add a
GS1 QR writer option. `encodeQR()` still creates ordinary QR payloads.
FNC1 must occur once, after optional ECI or Structured Append headers and
immediately before the first data segment. Repeated FNC1, FNC1 after data,
or a header between FNC1 and the first data segment produces `FormatError`.
An empty data segment still counts as data. Later ECI changes remain supported.

### Byte text and ECI

The writer uses ECI 3 for non-ASCII ISO-8859-1 byte text and ECI 26 for UTF-8
byte text. ECI identifies the encoding. ASCII-only Latin-1 byte segments need
no ECI header. Numeric, Alphanumeric and Kanji modes keep their existing rules.
An ECI header uses 12 bits. A payload near a capacity limit can need a larger
version. A forced version that is too small produces `EncodeError`.

For a symbol without ECI, `decodeQR(matrix)` retains the compatibility policy:
try valid UTF-8 first, then use ISO-8859-1. This is a heuristic, not proof of
the original encoding. The bytes `C3 A9` can mean either `é` in UTF-8 or `Ã©`
in ISO-8859-1. Use a known encoding when the source does not supply ECI:

```js
const decodedLatin1 = decodeQR(matrix, { charset: 'iso-8859-1' });
const decodedUtf8 = decodeQR(matrix, { charset: 'utf-8' });
const compatibility = decodeQR(matrix, { charset: 'auto' });
```

The `charset` option on the direct matrix decoder applies only without ECI.
An explicit ECI takes precedence. The image API keeps the default compatibility
policy. The new writer's ECI removes ambiguity for its non-ASCII byte text.
The `bytes` result always retains the raw byte-segment data. ISO-8859-1 maps
each byte to the same Unicode code point, including bytes `80`–`9F`.
Unknown `charset` options and invalid UTF-8 under an explicit `utf-8` choice
produce `FormatError`. Unknown ECI assignments or codecs unavailable in the
runtime retain the existing one-character-per-byte fallback; this does not
prove that the intended character encoding was decoded.

The public encoder options are `ecc`, `version`, `mask`, `charset` and
`kanji`. `mask` is normally selected by the penalty score; forcing it is useful
for fixtures and interoperability work, not usually for application code.
The root `encode()` and `decode()` functions select this family with
`format: 'qr'` or `formats: ['qr']`.

The QR reader validates format and version information, unmasks the data,
corrects Reed–Solomon blocks and rejects ambiguous or structurally invalid
symbols. The image detector can estimate a quadrilateral and sample a symbol
from a clean or mildly degraded image. The camera profile retries the fixed
eight in-plane orientations at 45-degree steps. That is not a guarantee for
arbitrary perspective, curved media, severe occlusion or a multi-symbol scene.

QR Model 1 is not silently treated as Model 2. It is deliberately absent from
the registry because the current evidence set does not contain the complete
placement figures and fixtures required for a trustworthy writer and reader.
See [Excluded formats](excluded-formats.md).

## Payload conventions (not separate symbologies)

None of the following are barcode symbologies — each is a structured
text/data convention that gets written *inside* an ordinary, unmodified
QR code payload and read back through the same `encodeQR`/`decodeQR`
above. They live at the `@sythos/js_barcode_universal/payloads` subpath
(shared with the Code 39- and PDF417-based conventions documented on
[Linear 1D](oned.md) and [PDF417 family](pdf417-family.md)), each
exporting a `build*` function (returns the payload string), an `encode*`
function (builds the string and calls `encodeQR` with it), a `parse*`
function (turns the payload string back into structured fields) and a
`decode*` function (decodes the QR symbol and parses its text in one
call).

**"SPARQCode"** (a MSKYNET/Yahoo-era product name, see
[`docs/guides/legal-exclusions.md`](https://sythos.github.io/JS_Barcode_Universal/guides/legal-exclusions/)
for why it needed no license decision) named a curated set of
already-public payload conventions, not a bit-level format of its own.
`encodeSPARQCode` implements those same public conventions directly:

```js
import { encodeSPARQCode, decodeSPARQCode } from '@sythos/js_barcode_universal/payloads';

const url = encodeSPARQCode('url', { url: 'https://www.sythos.net/' });
const wifi = encodeSPARQCode('wifi', { ssid: 'Guest', password: 'letmein' });
const contact = encodeSPARQCode('bizcard', { firstName: 'Mario', lastName: 'Rossi', organization: 'Sythos' });

const read = decodeSPARQCode(wifi); // { type: 'wifi', fields: { ssid: 'Guest', ... } }
```

Supported `type` values: `'url'`, `'email'`, `'phone'`, `'sms'`, `'geo'`,
`'wifi'`, `'bizcard'`, `'youtube'`, `'googleplay'`, `'icalendar'`.
`decodeSPARQCode` (and its text-only counterpart `parseSPARQCodePayload`)
detects which of these ten conventions a payload follows and returns its
`type` alongside the same structured `fields` shape the matching
`encodeSPARQCode` call accepted.

The `'icalendar'` type escapes `summary`, `location` and `description` as
RFC 5545 section 3.3.11 specifies:

- A backslash, a semicolon and a comma get a backslash before them.
- A line break (CRLF, CR or LF) becomes `\n`. The parser returns it as LF.
- Other control characters (except TAB) and unpaired surrogates cause an
  `EncodeError`.

The parser reverses these escapes. An older payload without escapes still
parses. However, the parser reads `\\`, `\;`, `\,`, `\n` and `\N` in it as escapes.

**vCard** (version 3.0, RFC 2426) builds a correctly escaped vCard 3.0 contact card,
and reads one back with `decodeVCard`:

```js
import { encodeVCard, decodeVCard } from '@sythos/js_barcode_universal/payloads';

const matrix = encodeVCard({
  firstName: 'Mario', lastName: 'Rossi', organization: 'Sythos',
  phones: ['+39 02 1234567'], emails: ['mario@example.com'],
});

const fields = decodeVCard(matrix); // { firstName: 'Mario', lastName: 'Rossi', ... }
```

The vCard functions use these rules:

- The builder separates lines with CRLF. The parser accepts CRLF, LF and CR.
- CRLF, LF and CR in a field value are one line break. The parser returns LF.
- The card must start with `BEGIN:VCARD` and end with `END:VCARD`.
- The card must contain one `VERSION:3.0` line. Other versions are not supported.
- Only `TEL` and `ADR` accept one `TYPE` parameter.
- A `TYPE` value can be a comma-separated list without duplicates. Letter case is not important.

The permitted `TYPE` values are:

- `TEL`: `HOME`, `MSG`, `WORK`, `PREF`, `VOICE`, `FAX`, `CELL`, `VIDEO`,
  `PAGER`, `BBS`, `MODEM`, `CAR`, `ISDN`, `PCS`.
- `ADR`: `DOM`, `INTL`, `POSTAL`, `PARCEL`, `HOME`, `WORK`, `PREF`.

`buildVCard` throws `EncodeError` for an unsupported `TYPE` value.
`parseVCard` throws `FormatError` for text that does not obey these rules.

**Swiss QR-bill** (SIX Interbank Clearing's payment-slip QR payload)
builds and validates the fixed-line payload, including the IBAN/QR-IBAN
distinction and the Annex B "Modulo 10 recursive" QR-reference check
digit; `decodeSwissQR` reverses it, restoring the same 26-digit `QRR`
reference body a caller would pass back into `buildSwissQR`:

```js
import { encodeSwissQR, decodeSwissQR } from '@sythos/js_barcode_universal/payloads';

const matrix = encodeSwissQR({
  iban: 'CH9300762011623852957',
  creditor: { name: 'Sythos SA', street: 'Musterstrasse', buildingNumber: '1', postalCode: '8000', city: 'Zürich', country: 'CH' },
  amount: 199.95,
  currency: 'CHF',
  referenceType: 'NON',
  unstructuredMessage: 'Invoice 42',
});

const fields = decodeSwissQR(matrix); // { iban: 'CH9300762011623852957', creditor: { ... }, ... }
```

**SEPA / EPC QR Code** ("GiroCode", the European Payments Council's
EPC069-12 payload for initiating a SEPA Credit Transfer):

```js
import { encodeSEPAQR, decodeSEPAQR } from '@sythos/js_barcode_universal/payloads';

const matrix = encodeSEPAQR({
  name: 'Sythos SARL',
  iban: 'DE89370400440532013000',
  unstructuredReference: 'Invoice 42',
});

const fields = decodeSEPAQR(matrix); // { version: '002', name: 'Sythos SARL', iban: '...', ... }
```

Field lengths, the mandatory/optional-BIC rule and the trailing-empty-
field omission rule all follow EPC069-12 v3.1 exactly; see
[`licenses/payload-conventions.license`](https://github.com/Sythos/JS_Barcode_Universal/blob/main/licenses/payload-conventions.license)
for how each of the four QR-based conventions above, plus the VIN and
AAMVA conventions documented on their own format pages, was verified.

`parseSEPAQR` applies the same field length and control character rules as
`buildSEPAQR`. It throws `FormatError` for a field that breaks a rule.

## Micro QR Code

Micro QR uses a different symbol geometry and a much smaller capacity range.
The implementation covers the M1–M4 family and the supported Numeric,
Alphanumeric, Byte and Kanji payload paths. The public option set includes a
version (`'M1' | 'M2' | 'M3' | 'M4'`), its legal error-correction level and a
mask where applicable.

```js
import {
  decodeMicroQR,
  encodeMicroQR,
} from '@sythos/js_barcode_universal/microqr';

const matrix = encodeMicroQR('12345', {
  version: 'M2',
  ecc: 'L',
});

console.log(decodeMicroQR(matrix).text);
```

M1 supports numeric payloads but provides error detection only: it has no
correctable payload error-correction level in the same sense as M2–M4. ECI,
FNC1/GS1 and Structured Append are intentionally outside this API. A normal QR
Model 2 symbol must not be relabelled as Micro QR merely because it is small.

The detector accepts clean scaled rasters, inverted polarity and mild
projective sampling, with the fixed 45-degree camera orientation retries. It
does not claim arbitrary perspective, curved-media or multi-symbol robustness.

## rMQR Code

`rmqr` covers the 32 standard rectangular geometries in the checked-in table.
It supports M/H error correction and Numeric, Alphanumeric, Byte and Kanji
payloads, plus the implemented ECI path for byte payloads.

The `eci` option accepts 3 (ISO-8859-1) or 26 (UTF-8). The writer uses the
matching byte encoding. The `charset` option accepts `auto`, `iso-8859-1` or
`utf-8`. The writer rejects a `charset` value that conflicts with `eci`.
Without these options, the writer uses ISO-8859-1 when the text permits it.
Otherwise, it uses UTF-8 with ECI 26.
With `mode: 'numeric'`, the encoder accepts only the ASCII digits `0` to `9`.
It throws `EncodeError` for all other input.

```js
import {
  decodeRMQR,
  encodeRMQR,
} from '@sythos/js_barcode_universal/rmqr';

const matrix = encodeRMQR('rMQR SAMPLE', {
  ecc: 'M',
});

console.log(decodeRMQR(matrix).text);
```

The encoder can be constrained by the available geometry/version options when
an installation has a fixed rectangular area. The detector expects a quiet
zone and enough scale to resolve modules, and supports the fixed camera
orientation retry policy. Arbitrary photographic perspective and multi-symbol
scenes remain outside the documented guarantee.

## What the three formats do not share

| Question | QR Model 2 | Micro QR | rMQR |
| --- | --- | --- | --- |
| Symbol shape | Square | Small square | Rectangular |
| Registry ID | `qr` | `microqr` | `rmqr` |
| ECC levels | `L`, `M`, `Q`, `H` | M1 uses error detection only; M2–M4 use their legal levels | `M`, `H` |
| Version/geometry | 1–40 | M1–M4 | 32 fixed geometries |
| ECI/feature scope | Charset/byte path as exposed by QR encoder | ECI, FNC1/GS1 and Structured Append out of scope | ECI byte path implemented; check options for exact payload constraints |
| Native DENSO SQRC | Not included | Not included | Not included |

The table is a product boundary, not a claim that every QR-compatible scanner
will accept every variant. An application that needs a vendor-specific feature
must use the vendor’s licensed implementation or a separately validated
adapter.

## Independent checks and legal boundary

ZXing and other independent implementations may be used as black-box
verification tools, as recorded in [`NOTICE.md`](https://github.com/Sythos/JS_Barcode_Universal/blob/main/NOTICE.md). No external
barcode source code or tables are shipped as runtime dependencies. Standard,
patent and trademark questions remain subject to the review labels in
[`LICENSE`](https://github.com/Sythos/JS_Barcode_Universal/blob/main/LICENSE) and the individual files under
[`licenses/`](https://github.com/Sythos/JS_Barcode_Universal/tree/main/licenses/).
