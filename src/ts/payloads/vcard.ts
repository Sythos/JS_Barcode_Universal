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
 * vCard 3.0 (RFC 2426): not a barcode symbology -- a plain-text contact-card
 * format commonly carried as a QR code payload. This module builds a
 * correctly escaped vCard 3.0 text block (the version most broadly
 * recognized by phone camera apps and dedicated QR readers) and encodes
 * it as an ordinary QR code; nothing here is specific to any particular
 * QR reader or "smart" QR product.
 *
 * Supported profile (version 3.0 only):
 * - Line endings: the builder separates lines with CRLF. The parser accepts
 *   CRLF, LF and CR. In a field value, CRLF, LF and CR are all one line break.
 *   The builder writes it as `\\n`, and the parser returns it as LF.
 * - Envelope: `BEGIN:VCARD` is the first line, `END:VCARD` is the last line and
 *   there is one `VERSION:3.0` line. Empty lines are ignored.
 * - Parameters: only `TEL` and `ADR` accept one `TYPE` parameter. Its value is
 *   a comma-separated list from the closed list of that property, without
 *   duplicates. Letter case is not significant.
 *
 * @module payloads/vcard
 */

import { EncodeError, FormatError } from '../core/errors.js';
import { encodeQR } from '../qr/encoder.js';
import { decodeQR } from '../qr/decoder.js';

export interface VCardPhone {
  number: string;
  /**
   * HOME, MSG, WORK, PREF, VOICE, FAX, CELL, VIDEO, PAGER, BBS, MODEM, CAR,
   * ISDN or PCS. A comma-separated list is permitted. Default 'CELL'.
   */
  type?: string;
}

export interface VCardAddress {
  /** DOM, INTL, POSTAL, PARCEL, HOME, WORK or PREF. A comma-separated list is permitted. Default 'WORK'. */
  type?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}

export interface VCardFields {
  firstName?: string;
  lastName?: string;
  organization?: string;
  title?: string;
  phones?: (VCardPhone | string)[];
  emails?: string[];
  url?: string;
  address?: VCardAddress;
  note?: string;
}

/** The closed lists of `TYPE` values (RFC 2426 §3.2.1 and §3.3.1). */
const TYPE_VALUES = {
  TEL: ['HOME', 'MSG', 'WORK', 'PREF', 'VOICE', 'FAX', 'CELL', 'VIDEO', 'PAGER', 'BBS', 'MODEM', 'CAR', 'ISDN', 'PCS'],
  ADR: ['DOM', 'INTL', 'POSTAL', 'PARCEL', 'HOME', 'WORK', 'PREF'],
};

/** The properties that this module reads or writes without parameters. */
const PLAIN_PROPERTIES = ['BEGIN', 'END', 'VERSION', 'N', 'FN', 'ORG', 'TITLE', 'EMAIL', 'URL', 'NOTE'];

/** True if every item of the `TYPE` list is supported and occurs only once. */
function isValidType(property: keyof typeof TYPE_VALUES, type: unknown): boolean {
  if (typeof type !== 'string') return false;
  const items = type.toUpperCase().split(',');
  return new Set(items).size === items.length && items.every((item) => TYPE_VALUES[property].includes(item));
}

function checkType(property: keyof typeof TYPE_VALUES, type: string): string {
  if (!isValidType(property, type)) {
    throw new EncodeError(`vCard: unsupported ${property} TYPE ${JSON.stringify(type)}`);
  }
  return type;
}

/** Escapes a vCard text value: backslash, comma, semicolon and line break (CRLF, LF or CR). */
function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r\n|\r|\n/g, '\\n');
}

/** Builds an RFC 2426 vCard 3.0 text block from structured fields. */
export function buildVCard(fields: VCardFields): string {
  const { firstName = '', lastName = '', organization, title, phones, emails, url, address, note } = fields;
  if (!firstName && !lastName && !organization) {
    throw new EncodeError('vCard: at least one of firstName, lastName or organization is required');
  }
  const lines: string[] = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push(`N:${escapeText(lastName)};${escapeText(firstName)};;;`);
  const fullName = [firstName, lastName].filter(Boolean).join(' ') || organization || '';
  lines.push(`FN:${escapeText(fullName)}`);
  if (organization) lines.push(`ORG:${escapeText(organization)}`);
  if (title) lines.push(`TITLE:${escapeText(title)}`);
  for (const phone of phones ?? []) {
    const { number, type = 'CELL' } = typeof phone === 'string' ? { number: phone, type: undefined } : phone;
    lines.push(`TEL;TYPE=${checkType('TEL', type ?? 'CELL')}:${escapeText(number)}`);
  }
  for (const email of emails ?? []) lines.push(`EMAIL:${escapeText(email)}`);
  if (url) lines.push(`URL:${escapeText(url)}`);
  if (address) {
    const { type = 'WORK', street = '', city = '', state = '', zip = '', country = '' } = address;
    lines.push(
      `ADR;TYPE=${checkType('ADR', type ?? 'WORK')}:;;${escapeText(street)};${escapeText(city)};${escapeText(state)};${escapeText(zip)};${escapeText(country)}`,
    );
  }
  if (note) lines.push(`NOTE:${escapeText(note)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** Builds a vCard and encodes it as a QR code. `options` are passed through to `encodeQR` (e.g. `{ ecc: 'M' }`). */
export function encodeVCard(fields: VCardFields, options: Record<string, unknown> = {}) {
  return encodeQR(buildVCard(fields), options);
}

/** Reverses `escapeText`: unescapes `\\`, `\;`, `\,` and `\n`, character by character so an escape sequence is never split mid-way. */
function unescapeText(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      const next = value[i + 1];
      if (next === 'n') { out += '\n'; i++; continue; }
      if (next === '\\' || next === ',' || next === ';') { out += next; i++; continue; }
    }
    out += value[i];
  }
  return out;
}

/** Splits on an unescaped delimiter only -- an escaped delimiter (`\;`) or an escaped backslash (`\\`) is treated as a single unsplittable unit. */
function splitUnescaped(value: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      current += value[i] + value[i + 1];
      i++;
    } else if (value[i] === delimiter) {
      parts.push(current);
      current = '';
    } else {
      current += value[i];
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Parses a vCard 3.0 text block (as built by `buildVCard`) back into
 * structured fields. Scoped to the properties `buildVCard` itself emits --
 * not a general parser for arbitrary third-party vCards. Other properties
 * are ignored.
 *
 * @throws {FormatError} if the envelope, the version or a parameter is not valid.
 */
export function parseVCard(text: string): VCardFields {
  const fields: VCardFields = {};
  const phones: VCardPhone[] = [];
  const emails: string[] = [];

  const lines = text.split(/\r\n|\r|\n/).filter(Boolean);
  if (lines.length < 2 || lines[0] !== 'BEGIN:VCARD' || lines[lines.length - 1] !== 'END:VCARD') {
    throw new FormatError('vCard: missing BEGIN:VCARD or END:VCARD');
  }
  const body = lines.slice(1, -1);
  const versions = body.filter((line) => line.startsWith('VERSION:'));
  if (versions.length !== 1 || versions[0] !== 'VERSION:3.0') {
    throw new FormatError('vCard: exactly one VERSION:3.0 line is required');
  }

  for (const line of body) {
    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) continue;
    const head = line.slice(0, colonIndex);
    const value = line.slice(colonIndex + 1);
    const [property, ...params] = head.split(';');
    if (property === 'BEGIN' || property === 'END') {
      throw new FormatError('vCard: only one card is supported');
    }
    let type: string | undefined;
    if (property === 'TEL' || property === 'ADR') {
      if (params.length > 1) throw new FormatError(`vCard: ${property} permits only one TYPE parameter`);
      if (params.length === 1) {
        type = params[0].startsWith('TYPE=') ? params[0].slice('TYPE='.length) : undefined;
        if (!isValidType(property, type)) {
          throw new FormatError(`vCard: unsupported ${property} parameter ${JSON.stringify(params[0])}`);
        }
      }
    } else if (params.length && PLAIN_PROPERTIES.includes(property)) {
      throw new FormatError(`vCard: ${property} permits no parameters`);
    }

    switch (property) {
      case 'N': {
        const parts = splitUnescaped(value, ';').map(unescapeText);
        if (parts[0]) fields.lastName = parts[0];
        if (parts[1]) fields.firstName = parts[1];
        break;
      }
      case 'ORG':
        fields.organization = unescapeText(value);
        break;
      case 'TITLE':
        fields.title = unescapeText(value);
        break;
      case 'TEL':
        phones.push(type ? { number: unescapeText(value), type } : { number: unescapeText(value) });
        break;
      case 'EMAIL':
        emails.push(unescapeText(value));
        break;
      case 'URL':
        fields.url = unescapeText(value);
        break;
      case 'ADR': {
        const parts = splitUnescaped(value, ';').map(unescapeText);
        fields.address = {
          ...(type ? { type } : {}),
          ...(parts[2] ? { street: parts[2] } : {}),
          ...(parts[3] ? { city: parts[3] } : {}),
          ...(parts[4] ? { state: parts[4] } : {}),
          ...(parts[5] ? { zip: parts[5] } : {}),
          ...(parts[6] ? { country: parts[6] } : {}),
        };
        break;
      }
      case 'NOTE':
        fields.note = unescapeText(value);
        break;
      default:
        break; // BEGIN, VERSION, FN and END are structural/derived, not part of VCardFields
    }
  }

  if (phones.length) fields.phones = phones;
  if (emails.length) fields.emails = emails;
  return fields;
}

/** Decodes a QR symbol and parses its vCard payload back into structured fields. */
export function decodeVCard(matrix: unknown): VCardFields {
  return parseVCard(decodeQR(matrix).text);
}
