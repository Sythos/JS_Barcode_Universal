/*!
 * Sythos Barcode Suite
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
 *
 * Original work. No code from any other barcode implementation.
 */

/**
 * AAMVA DL/ID Card Design Standard: not a barcode symbology -- a
 * structured text payload format for the PDF417 barcode on the back of
 * North American driver's licenses and ID cards, defined by the American
 * Association of Motor Vehicle Administrators. This module builds the
 * fixed header, subfile designator table and "DL"/"ID" subfile data
 * element lines, then encodes the result as an ordinary PDF417 symbol
 * (byte compaction, since the format embeds raw control characters).
 *
 * A structured-data builder like this is exactly what a real issuing
 * authority's own card-personalization system, or a business testing its
 * own age-verification/ID scanner against the standard, needs -- the
 * same kind of feature several existing open-source PDF417 tools already
 * provide. It carries no jurisdiction's real Issuer Identification
 * Number by default (`iin` is a required field, not defaulted to any
 * specific real jurisdiction) and produces only the data structure
 * itself, nothing resembling a physical card or its security features.
 *
 * Ported from the AAMVA "DL/ID Card Design Standard" (2020 edition, the
 * document's own bar codes are designated AAMVA Version "10"), read
 * directly from AAMVA's own published PDF: the fixed header (D.12.3),
 * subfile designator (D.12.4), the Table D.3 mandatory data elements,
 * and the worked example in D.13, whose header/offset/length values were
 * used to verify this module's own offset and length computation
 * (a Virginia sample: DL subfile at offset 41 length 278, second subfile
 * at offset 319 -- 41 + 278 -- confirming the layout end to end).
 *
 * @module payloads/aamva
 */

import { EncodeError, FormatError } from '../core/errors.js';
import { encodePDF417 } from '../pdf417/encoder.js';
import { decodePDF417 } from '../pdf417/decoder.js';

const DATA_ELEMENT_SEPARATOR = '\n'; // LF, ASCII 0x0A
const RECORD_SEPARATOR = '\x1e'; // RS, ASCII 0x1E
const SEGMENT_TERMINATOR = '\r'; // CR, ASCII 0x0D
const COMPLIANCE_INDICATOR = '@';
// The separators are control characters. A value must not contain a control character.
const CONTROL_CHARACTER = /[\x00-\x1f\x7f]/;

// '@' + LF + RS + CR + "ANSI " + iin(6) + aamvaVersion(2) + jurisdictionVersion(2) + numberOfEntries(2)
const HEADER_LENGTH = 21;
// Subfile type(2) + offset(4) + length(4).
const DESIGNATOR_LENGTH = 10;
// The largest value of a four-digit length field.
const MAX_SUBFILE_LENGTH = 9999;
// Versions 02 to 10 share this header layout. Version 01 has no jurisdiction version field.
const SUPPORTED_VERSION = /^(?:0[2-9]|10)$/;
// "DL", "ID" or a jurisdiction-specific "Z" subfile.
const SUBFILE_TYPE = /^(?:DL|ID|Z[A-Z])$/;

export interface AAMVAFields {
  /** 6-digit Issuer Identification Number assigned to the issuing jurisdiction by AAMVA. */
  iin: string;
  /** Two-digit AAMVA format version, '02' to '10'. Default '10' (this module's source document). */
  aamvaVersion?: string;
  /** Two-digit jurisdiction-specific version. Default '00'. */
  jurisdictionVersion?: string;
  /** 'DL' (driver license) or 'ID' (non-driver identification card). Default 'DL'. */
  documentType?: 'DL' | 'ID';

  /** DCA: jurisdiction-specific vehicle class/group code. */
  vehicleClass: string;
  /** DCB: jurisdiction-specific restriction codes. */
  restrictions: string;
  /** DCD: jurisdiction-specific endorsement codes. */
  endorsements: string;
  /** DBA: expiration date, MMDDCCYY (US) or CCYYMMDD (Canada). */
  expirationDate: string;
  /** DCS: family name. */
  lastName: string;
  /** DAC: first name. */
  firstName: string;
  /** DAD: middle name(s), comma-separated if more than one. */
  middleName?: string;
  /** DBD: issue date, same date format as expirationDate. */
  issueDate: string;
  /** DBB: date of birth, same date format as expirationDate. */
  dateOfBirth: string;
  /** DBC: '1' male, '2' female, '9' not specified. */
  sex: '1' | '2' | '9';
  /** DAY: ANSI D-20 eye color code, e.g. 'BRO', 'BLU'. */
  eyeColor: string;
  /** DAU: height, e.g. '068 in' or '173 cm'. */
  height: string;
  /** DAG: street address line 1. */
  street1: string;
  /** DAH: street address line 2. */
  street2?: string;
  /** DAI: city. */
  city: string;
  /** DAJ: two-letter state/province/territory code. */
  state: string;
  /** DAK: postal code. */
  postalCode: string;
  /** DAQ: customer ID number assigned by the issuing authority. */
  customerId: string;
  /** DCF: document discriminator, unique per issued document. */
  documentDiscriminator: string;
  /** DCG: 'USA' or 'CAN'. */
  country: 'USA' | 'CAN';
  /** DDE/DDF/DDG: 'T' truncated, 'N' not truncated, 'U' unknown. Default 'N' for all three. */
  familyNameTruncation?: 'T' | 'N' | 'U';
  firstNameTruncation?: 'T' | 'N' | 'U';
  middleNameTruncation?: 'T' | 'N' | 'U';
  /** DCU: name suffix, e.g. 'JR', 'SR', '1ST'. */
  suffix?: string;
}

function requireField(value: string | undefined, name: string): string {
  if (!value) throw new EncodeError(`AAMVA: ${name} is required`);
  return value;
}

/** Builds the DL/ID subfile's data element lines (element ID directly followed by its value, one per line). */
function buildSubfileElements(fields: AAMVAFields): string {
  const elements: [string, string | undefined][] = [
    ['DAQ', requireField(fields.customerId, 'customerId')],
    ['DCS', requireField(fields.lastName, 'lastName')],
    ['DDE', fields.familyNameTruncation ?? 'N'],
    ['DAC', requireField(fields.firstName, 'firstName')],
    ['DDF', fields.firstNameTruncation ?? 'N'],
    ['DAD', fields.middleName ?? 'NONE'],
    ['DDG', fields.middleNameTruncation ?? 'N'],
    ['DCU', fields.suffix],
    ['DCA', requireField(fields.vehicleClass, 'vehicleClass')],
    ['DCB', requireField(fields.restrictions, 'restrictions')],
    ['DCD', requireField(fields.endorsements, 'endorsements')],
    ['DBD', requireField(fields.issueDate, 'issueDate')],
    ['DBB', requireField(fields.dateOfBirth, 'dateOfBirth')],
    ['DBA', requireField(fields.expirationDate, 'expirationDate')],
    ['DBC', requireField(fields.sex, 'sex')],
    ['DAU', requireField(fields.height, 'height')],
    ['DAY', requireField(fields.eyeColor, 'eyeColor')],
    ['DAG', requireField(fields.street1, 'street1')],
    ['DAH', fields.street2],
    ['DAI', requireField(fields.city, 'city')],
    ['DAJ', requireField(fields.state, 'state')],
    ['DAK', requireField(fields.postalCode, 'postalCode')],
    ['DCF', requireField(fields.documentDiscriminator, 'documentDiscriminator')],
    ['DCG', requireField(fields.country, 'country')],
  ];
  return elements
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([id, value]) => {
      if (CONTROL_CHARACTER.test(value)) throw new EncodeError(`AAMVA: element ${id} must not contain control characters`);
      return id + value;
    })
    .join(DATA_ELEMENT_SEPARATOR) + DATA_ELEMENT_SEPARATOR;
}

/** Builds the full AAMVA 2D barcode payload: header, subfile designator table, and DL/ID subfile data. */
export function buildAAMVA(fields: AAMVAFields): string {
  const iin = requireField(fields.iin, 'iin');
  if (!/^\d{6}$/.test(iin)) throw new EncodeError('AAMVA: iin must be exactly 6 digits');
  const aamvaVersion = fields.aamvaVersion ?? '10';
  const jurisdictionVersion = fields.jurisdictionVersion ?? '00';
  const documentType = fields.documentType ?? 'DL';
  if (!SUPPORTED_VERSION.test(aamvaVersion)) throw new EncodeError('AAMVA: aamvaVersion must be from 02 to 10');
  if (!/^\d{2}$/.test(jurisdictionVersion)) throw new EncodeError('AAMVA: jurisdictionVersion must be exactly 2 digits');
  if (documentType !== 'DL' && documentType !== 'ID') throw new EncodeError('AAMVA: documentType must be DL or ID');

  const subfileBody = documentType + buildSubfileElements(fields) + SEGMENT_TERMINATOR;
  const subfileLength = subfileBody.length;
  if (subfileLength > MAX_SUBFILE_LENGTH) throw new EncodeError('AAMVA: the subfile is longer than 9999 characters');

  // Fixed header: @ + LF + RS + CR + "ANSI " + IIN(6) + version(2) + jurisdictionVersion(2) + numberOfEntries(2)
  const header = `${COMPLIANCE_INDICATOR}${DATA_ELEMENT_SEPARATOR}${RECORD_SEPARATOR}${SEGMENT_TERMINATOR}ANSI ${iin}${aamvaVersion}${jurisdictionVersion}01`;
  const designatorOffset = header.length + DESIGNATOR_LENGTH; // one subfile designator entry
  const designator = documentType + String(designatorOffset).padStart(4, '0') + String(subfileLength).padStart(4, '0');

  const payload = header + designator + subfileBody;
  // The subfile length counts characters. It equals the byte count only for ASCII text.
  if (/[^\x00-\x7f]/.test(payload)) throw new EncodeError('AAMVA: all field values must contain ASCII characters only');
  return payload;
}

/** Builds an AAMVA payload and encodes it as a PDF417 symbol using byte compaction. */
export function encodeAAMVA(fields: AAMVAFields, options: Record<string, unknown> = {}) {
  return encodePDF417(buildAAMVA(fields), { compaction: 'byte', ...options });
}

/** Reads a header field that must be exactly `width` decimal digits. */
function readDigits(text: string, start: number, width: number, name: string): string {
  const value = text.slice(start, start + width);
  if (value.length !== width || !/^\d+$/.test(value)) {
    throw new FormatError(`AAMVA: ${name} must be exactly ${width} digits`);
  }
  return value;
}

/**
 * Validates every subfile designator and subfile, and returns the single
 * "DL"/"ID" subfile. The subfiles must follow the designator table without
 * gaps, in table order, and must end where the payload ends.
 */
function readSubfiles(text: string, count: number): { documentType: 'DL' | 'ID'; body: string } {
  let expectedOffset = HEADER_LENGTH + count * DESIGNATOR_LENGTH;
  let document: { documentType: 'DL' | 'ID'; body: string } | undefined;

  for (let index = 0; index < count; index++) {
    const start = HEADER_LENGTH + index * DESIGNATOR_LENGTH;
    const type = text.slice(start, start + 2);
    if (!SUBFILE_TYPE.test(type)) throw new FormatError('AAMVA: invalid subfile type');
    const offset = Number(readDigits(text, start + 2, 4, 'subfile offset'));
    const length = Number(readDigits(text, start + 6, 4, 'subfile length'));
    if (offset !== expectedOffset) throw new FormatError(`AAMVA: invalid start of subfile ${type}`);
    expectedOffset = offset + length;
    if (expectedOffset > text.length) throw new FormatError(`AAMVA: truncated subfile ${type}`);

    const body = text.slice(offset, expectedOffset);
    // The only CR of a subfile is its last character.
    if (body.slice(0, 2) !== type || body.indexOf(SEGMENT_TERMINATOR) !== body.length - 1) {
      throw new FormatError(`AAMVA: malformed subfile ${type}`);
    }
    if (type === 'DL' || type === 'ID') {
      if (document) throw new FormatError('AAMVA: more than one DL/ID subfile');
      document = { documentType: type, body };
    }
  }

  if (expectedOffset !== text.length) throw new FormatError('AAMVA: data after the last subfile');
  if (!document) throw new FormatError('AAMVA: no DL/ID subfile');
  return document;
}

/**
 * Parses an AAMVA DL/ID payload of version 02 to 10 back into structured
 * fields. The parser validates the header and all subfiles. It returns the
 * fields of the "DL"/"ID" subfile only, not of jurisdiction-specific subfiles.
 * In that subfile, it rejects control characters inside a value, duplicate
 * elements and empty mandatory elements.
 */
export function parseAAMVA(text: string): AAMVAFields {
  if (
    text[0] !== COMPLIANCE_INDICATOR
    || text.slice(1, 4) !== `${DATA_ELEMENT_SEPARATOR}${RECORD_SEPARATOR}${SEGMENT_TERMINATOR}`
    || text.slice(4, 9) !== 'ANSI '
  ) {
    throw new FormatError('AAMVA: not a recognized DL/ID payload');
  }

  const iin = readDigits(text, 9, 6, 'iin');
  const aamvaVersion = readDigits(text, 15, 2, 'aamvaVersion');
  if (!SUPPORTED_VERSION.test(aamvaVersion)) throw new FormatError(`AAMVA: unsupported version ${aamvaVersion}`);
  const jurisdictionVersion = readDigits(text, 17, 2, 'jurisdictionVersion');
  const count = Number(readDigits(text, 19, 2, 'number of entries'));
  if (count === 0) throw new FormatError('AAMVA: number of entries must not be zero');

  const { documentType, body: subfileBody } = readSubfiles(text, count);

  const elements: Record<string, string> = {};
  for (const line of subfileBody.slice(2, -1).split(DATA_ELEMENT_SEPARATOR)) {
    if (CONTROL_CHARACTER.test(line)) throw new FormatError('AAMVA: control character in a data element');
    if (line.length < 3) continue;
    const id = line.slice(0, 3);
    if (elements[id] !== undefined) throw new FormatError(`AAMVA: duplicate element ${id}`);
    elements[id] = line.slice(3);
  }
  const get = (id: string, name: string): string => {
    const value = elements[id];
    if (value === undefined) throw new FormatError(`AAMVA: missing mandatory element ${id} (${name})`);
    if (value === '') throw new FormatError(`AAMVA: empty mandatory element ${id} (${name})`);
    return value;
  };

  return {
    iin,
    aamvaVersion,
    jurisdictionVersion,
    documentType,
    vehicleClass: get('DCA', 'vehicleClass'),
    restrictions: get('DCB', 'restrictions'),
    endorsements: get('DCD', 'endorsements'),
    expirationDate: get('DBA', 'expirationDate'),
    lastName: get('DCS', 'lastName'),
    firstName: get('DAC', 'firstName'),
    ...(elements.DAD && elements.DAD !== 'NONE' ? { middleName: elements.DAD } : {}),
    issueDate: get('DBD', 'issueDate'),
    dateOfBirth: get('DBB', 'dateOfBirth'),
    sex: get('DBC', 'sex') as '1' | '2' | '9',
    eyeColor: get('DAY', 'eyeColor'),
    height: get('DAU', 'height'),
    street1: get('DAG', 'street1'),
    ...(elements.DAH ? { street2: elements.DAH } : {}),
    city: get('DAI', 'city'),
    state: get('DAJ', 'state'),
    postalCode: get('DAK', 'postalCode'),
    customerId: get('DAQ', 'customerId'),
    documentDiscriminator: get('DCF', 'documentDiscriminator'),
    country: get('DCG', 'country') as 'USA' | 'CAN',
    ...(elements.DDE ? { familyNameTruncation: elements.DDE as 'T' | 'N' | 'U' } : {}),
    ...(elements.DDF ? { firstNameTruncation: elements.DDF as 'T' | 'N' | 'U' } : {}),
    ...(elements.DDG ? { middleNameTruncation: elements.DDG as 'T' | 'N' | 'U' } : {}),
    ...(elements.DCU ? { suffix: elements.DCU } : {}),
  };
}

/** Decodes a PDF417 symbol and parses its AAMVA DL/ID payload back into structured fields. */
export function decodeAAMVA(matrix: unknown): AAMVAFields {
  return parseAAMVA(decodePDF417(matrix).text);
}
