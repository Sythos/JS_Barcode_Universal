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

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildVCard, encodeVCard, parseVCard, decodeVCard,
  vinCheckDigit, validateVIN, encodeVIN,
  buildSPARQCodePayload, encodeSPARQCode, parseSPARQCodePayload, decodeSPARQCode,
  buildSwissQR, encodeSwissQR, parseSwissQR, decodeSwissQR, qrReferenceCheckDigit, validateIBAN, isQrIban,
  buildSEPAQR, encodeSEPAQR, parseSEPAQR, decodeSEPAQR,
  buildAAMVA, encodeAAMVA, parseAAMVA, decodeAAMVA,
} from '../src/js/payloads/index.js';
import { decodeQR } from '../src/js/qr/index.js';
import { decodeOneD } from '../src/js/oned/reader.js';
import { decodePDF417 } from '../src/js/pdf417/index.js';
import { BitMatrix } from '../src/js/core/bit-matrix.js';
import { EncodeError, FormatError } from '../src/js/core/errors.js';

/** Stretch a 1-module-tall barcode into a scannable image. */
function stretch(matrix, scale = 3, height = 20) {
  const wide = matrix.scale(scale);
  const out = new BitMatrix(wide.width + 20 * scale, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < wide.width; x++) {
      if (wide.get(x, 0)) out.set(x + 10 * scale, y);
    }
  }
  return out;
}

test('vCard: builds a correctly escaped RFC 2426 block and round-trips through QR', () => {
  const text = buildVCard({
    firstName: 'Mario', lastName: 'Rossi, Jr;\\', organization: 'Sythos',
    phones: ['+391234567890', { number: '+390612345', type: 'WORK' }],
    emails: ['mario@example.com'],
    url: 'https://example.com',
    address: { street: 'Via Roma 1', city: 'Roma', zip: '00100', country: 'IT' },
    note: 'line1\nline2',
  });
  assert.match(text, /BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(text, /N:Rossi\\, Jr\\;\\\\;Mario;;;/);
  assert.match(text, /TEL;TYPE=CELL:\+391234567890/);
  assert.match(text, /TEL;TYPE=WORK:\+390612345/);
  assert.match(text, /NOTE:line1\\nline2/);
  assert.match(text, /END:VCARD$/);

  const matrix = encodeVCard({ firstName: 'Mario', lastName: 'Rossi' });
  const decoded = decodeQR(matrix).text;
  assert.equal(decoded, buildVCard({ firstName: 'Mario', lastName: 'Rossi' }));
});

test('vCard: requires at least a name or organization', () => {
  assert.throws(() => buildVCard({}), EncodeError);
});

test('vCard: parseVCard reverses buildVCard, decodeVCard round-trips through QR', () => {
  const fields = {
    firstName: 'Mario', lastName: 'Rossi, Jr;\\', organization: 'Sythos', title: 'CEO',
    phones: [{ number: '+391234567890', type: 'CELL' }, { number: '+390612345', type: 'WORK' }],
    emails: ['mario@example.com', 'mario2@example.com'],
    url: 'https://example.com',
    address: { type: 'WORK', street: 'Via Roma 1', city: 'Roma', state: 'RM', zip: '00100', country: 'IT' },
    note: 'line1\nline2',
  };
  const text = buildVCard(fields);
  assert.deepEqual(parseVCard(text), fields);

  const matrix = encodeVCard(fields);
  assert.deepEqual(decodeVCard(matrix), fields);
});

test('vCard: CRLF, LF and CR in a value are one line break', () => {
  for (const eol of ['\r\n', '\n', '\r']) {
    const text = buildVCard({ firstName: 'A', note: `x${eol}EMAIL:y`, phones: [`1${eol}2`] });
    assert.match(text, /NOTE:x\\nEMAIL:y\r\n/);
    assert.deepEqual(parseVCard(text), {
      firstName: 'A', phones: [{ number: '1\n2', type: 'CELL' }], note: 'x\nEMAIL:y',
    });
  }
});

test('vCard: parser accepts CRLF, LF and CR line separators', () => {
  const text = buildVCard({ firstName: 'A', title: 'T' });
  for (const eol of ['\r\n', '\n', '\r']) {
    assert.deepEqual(parseVCard(text.replaceAll('\r\n', eol) + eol), { firstName: 'A', title: 'T' });
  }
});

test('vCard: TYPE values come from a closed list', () => {
  for (const type of ['BOGUS', '', 'CELL\r\nEMAIL:x@y', 'CELL:x', 'CELL;PREF', 'WORK,work']) {
    assert.throws(() => buildVCard({ firstName: 'A', phones: [{ number: '1', type }] }), EncodeError, type);
    assert.throws(() => buildVCard({ firstName: 'A', address: { type } }), EncodeError, type);
  }
  assert.throws(() => buildVCard({ firstName: 'A', address: { type: 'CELL' } }), EncodeError);

  const fields = {
    firstName: 'A', phones: [{ number: '1', type: 'work,Voice' }], address: { type: 'home', city: 'Roma' },
  };
  assert.deepEqual(parseVCard(buildVCard(fields)), fields);
});

test('vCard: parser rejects invalid or duplicate parameters', () => {
  const card = (line) => ['BEGIN:VCARD', 'VERSION:3.0', line, 'END:VCARD'].join('\r\n');
  const bad = [
    'TEL;TYPE=BOGUS:1', 'TEL;TYPE=:1', 'TEL;TYPE=CELL;TYPE=HOME:1', 'TEL;PREF:1',
    'ADR;TYPE=CELL:;;a;;;;', 'EMAIL;TYPE=HOME:a@b', 'NOTE;CHARSET=UTF-8:x',
  ];
  for (const line of bad) assert.throws(() => parseVCard(card(line)), FormatError, line);
});

test('vCard: parser requires a complete version 3.0 envelope', () => {
  const bad = [
    [], ['hello'], ['TEL:1'],
    ['VERSION:3.0', 'N:A;;;;', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'N:A;;;;'],
    ['BEGIN:VCARD', 'N:A;;;;', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:4.0', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'VERSION:3.0', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'END:VCARD', 'TEL:1'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'END:VCARD'],
  ];
  for (const lines of bad) assert.throws(() => parseVCard(lines.join('\r\n')), FormatError, lines.join('|'));
});

test('VIN: check digit matches a known-good reference VIN', () => {
  assert.equal(validateVIN('1M8GDM9AXKP042788'), true);
  assert.equal(vinCheckDigit('1M8GDM9A0KP042788'), 'X');
});

test('VIN: rejects I, O and Q, and wrong lengths', () => {
  assert.throws(() => vinCheckDigit('1M8GDM9AIKP042788'), EncodeError);
  assert.throws(() => vinCheckDigit('SHORT'), EncodeError);
});

test('VIN: encodes through Code 39 and round-trips via the scanline reader', () => {
  const vin = '1M8GDM9AXKP042788';
  const matrix = encodeVIN(vin);
  const results = decodeOneD(stretch(matrix), { formats: ['code39'] });
  assert.equal(results[0]?.text, vin);
});

test('VIN: computeCheckDigit inserts the correct digit at position 9', () => {
  const matrix = encodeVIN('1M8GDM9A0KP042788', { computeCheckDigit: true });
  const results = decodeOneD(stretch(matrix), { formats: ['code39'] });
  assert.equal(results[0]?.text, '1M8GDM9AXKP042788');
});

test('SPARQCode: every data type builds the expected public-convention payload', () => {
  assert.equal(buildSPARQCodePayload('url', { url: 'https://sythos.net/' }), 'https://sythos.net/');
  assert.equal(buildSPARQCodePayload('phone', { number: '+123' }), 'tel:+123');
  assert.equal(buildSPARQCodePayload('sms', { number: '+123', message: 'hi' }), 'sms:+123?body=hi');
  assert.equal(buildSPARQCodePayload('geo', { latitude: 45.1, longitude: 7.2 }), 'geo:45.1,7.2');
  assert.equal(
    buildSPARQCodePayload('email', { address: 'a@b.com', subject: 'Hi' }),
    'mailto:a@b.com?subject=Hi',
  );
  assert.equal(
    buildSPARQCodePayload('youtube', { videoId: 'abc123' }),
    'https://www.youtube.com/watch?v=abc123',
  );
  assert.equal(
    buildSPARQCodePayload('googleplay', { packageName: 'com.example.app' }),
    'https://play.google.com/store/apps/details?id=com.example.app',
  );
  assert.equal(
    buildSPARQCodePayload('wifi', { ssid: 'Guest;Net', password: 'p:w' }),
    'WIFI:T:WPA;S:Guest\\;Net;P:p\\:w;;',
  );
  assert.match(buildSPARQCodePayload('icalendar', {
    summary: 'Meet', start: new Date('2026-01-01T10:00:00Z'), end: new Date('2026-01-01T11:00:00Z'),
  }), /BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nBEGIN:VEVENT\r\nSUMMARY:Meet\r\nDTSTART:20260101T100000Z\r\nDTEND:20260101T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR/);
});

test('SPARQCode: encodeSPARQCode round-trips through QR', () => {
  const matrix = encodeSPARQCode('url', { url: 'https://sythos.net/' });
  assert.equal(decodeQR(matrix).text, 'https://sythos.net/');
});

test('SPARQCode: SMS message round-trips without a second decode', () => {
  for (const message of ['100%', '%20', 'a+b', 'a b', '50% off + 100%20 a b']) {
    const payload = buildSPARQCodePayload('sms', { number: '+123', message });
    assert.deepEqual(parseSPARQCodePayload(payload), { type: 'sms', fields: { number: '+123', message } });
  }
});

test('SPARQCode: parseSPARQCodePayload reverses each convention, decodeSPARQCode round-trips', () => {
  assert.deepEqual(parseSPARQCodePayload('https://sythos.net/'), { type: 'url', fields: { url: 'https://sythos.net/' } });
  assert.deepEqual(parseSPARQCodePayload('tel:+123'), { type: 'phone', fields: { number: '+123' } });
  assert.deepEqual(parseSPARQCodePayload('sms:+123?body=hi'), { type: 'sms', fields: { number: '+123', message: 'hi' } });
  assert.deepEqual(parseSPARQCodePayload('geo:45.1,7.2'), { type: 'geo', fields: { latitude: 45.1, longitude: 7.2 } });
  assert.deepEqual(
    parseSPARQCodePayload('mailto:a@b.com?subject=Hi'),
    { type: 'email', fields: { address: 'a@b.com', subject: 'Hi' } },
  );
  assert.deepEqual(
    parseSPARQCodePayload('https://www.youtube.com/watch?v=abc123'),
    { type: 'youtube', fields: { videoId: 'abc123' } },
  );
  assert.deepEqual(
    parseSPARQCodePayload('https://play.google.com/store/apps/details?id=com.example.app'),
    { type: 'googleplay', fields: { packageName: 'com.example.app' } },
  );
  assert.deepEqual(
    parseSPARQCodePayload('WIFI:T:WPA;S:Guest\\;Net;P:p\\:w;;'),
    { type: 'wifi', fields: { encryption: 'WPA', ssid: 'Guest;Net', password: 'p:w' } },
  );

  const icalPayload = buildSPARQCodePayload('icalendar', {
    summary: 'Meet', start: new Date('2026-01-01T10:00:00Z'), end: new Date('2026-01-01T11:00:00Z'),
  });
  assert.deepEqual(parseSPARQCodePayload(icalPayload), {
    type: 'icalendar',
    fields: { summary: 'Meet', start: new Date('2026-01-01T10:00:00Z'), end: new Date('2026-01-01T11:00:00Z') },
  });

  const bizPayload = buildSPARQCodePayload('bizcard', { firstName: 'Mario', lastName: 'Rossi' });
  assert.deepEqual(parseSPARQCodePayload(bizPayload), { type: 'bizcard', fields: { firstName: 'Mario', lastName: 'Rossi' } });

  const matrix = encodeSPARQCode('phone', { number: '+123' });
  assert.deepEqual(decodeSPARQCode(matrix), { type: 'phone', fields: { number: '+123' } });
});

const calendarTimes = { start: new Date('2026-01-01T10:00:00Z'), end: new Date('2026-01-01T11:00:00Z') };

test('SPARQCode: calendar text uses RFC 5545 escapes', () => {
  const payload = buildSPARQCodePayload('icalendar', {
    ...calendarTimes, summary: 'a\\b;c,d', location: 'e\r\nf\rg\nh', description: 'i\nDTSTART:19990101T000000Z',
  });
  assert.deepEqual(payload.split('\r\n').slice(3, 8), [
    'SUMMARY:a\\\\b\\;c\\,d',
    'DTSTART:20260101T100000Z',
    'DTEND:20260101T110000Z',
    'LOCATION:e\\nf\\ng\\nh',
    'DESCRIPTION:i\\nDTSTART:19990101T000000Z',
  ]);
});

test('SPARQCode: calendar text round-trips, with each line break read as LF', () => {
  for (const [input, expected = input] of [
    ['a\nb'], ['a\r\nb', 'a\nb'], ['a\rb', 'a\nb'], ['C:\\new\\;,'], ['\\n'], ['end\\'],
    ['x;y,z'], ['tab\there'], ['Caff\u00e8 \u{1F600}'], ['a\nDTSTART:19990101T000000Z'],
  ]) {
    const fields = { ...calendarTimes, summary: input, location: input, description: input };
    const parsed = { ...calendarTimes, summary: expected, location: expected, description: expected };
    assert.deepEqual(
      parseSPARQCodePayload(buildSPARQCodePayload('icalendar', fields)),
      { type: 'icalendar', fields: parsed },
    );
    assert.deepEqual(decodeSPARQCode(encodeSPARQCode('icalendar', fields)), { type: 'icalendar', fields: parsed });
  }
});

test('SPARQCode: calendar text rejects characters that iCalendar TEXT cannot hold', () => {
  for (const bad of ['a\u0000b', 'a\u000bb', 'a\u001fb', 'a\u007fb', 'a\ud800b', 'a\udc00']) {
    for (const key of ['summary', 'location', 'description']) {
      assert.throws(
        () => encodeSPARQCode('icalendar', { ...calendarTimes, summary: 'ok', [key]: bad }),
        { name: 'EncodeError' },
      );
    }
  }
});

test('SPARQCode: existing calendar payloads still parse', () => {
  const payload = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'SUMMARY:Lunch, then talk; room C:\\temp',
    'DTSTART:20260101T100000Z', 'DTEND:20260101T110000Z', 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  assert.deepEqual(parseSPARQCodePayload(payload), {
    type: 'icalendar', fields: { summary: 'Lunch, then talk; room C:\\temp', ...calendarTimes },
  });
});

test('Swiss QR-bill: Annex B check digit matches the specification\'s own worked example', () => {
  assert.equal(qrReferenceCheckDigit('21000000000313947143000901'), '7');
});

test('Swiss QR-bill: IBAN and QR-IBAN validation', () => {
  assert.equal(validateIBAN('CH9300762011623852957'), true);
  assert.equal(validateIBAN('CH0000000000000000000'), false);
  assert.equal(isQrIban('CH9300762011623852957'), false);
  assert.equal(isQrIban('CH4431999123000889012'), true);
});

test('Swiss QR-bill: builds the fixed 4.2.2 structure and round-trips through QR', () => {
  const text = buildSwissQR({
    iban: 'CH9300762011623852957',
    creditor: { name: 'Sythos SA', street: 'Musterstrasse', buildingNumber: '1', postalCode: '8000', city: 'Zurich', country: 'CH' },
    amount: 199.95,
    currency: 'CHF',
    referenceType: 'NON',
    unstructuredMessage: 'Test invoice',
  });
  const lines = text.split('\r\n');
  assert.deepEqual(lines.slice(0, 4), ['SPC', '0200', '1', 'CH9300762011623852957']);
  assert.deepEqual(lines.slice(4, 11), ['S', 'Sythos SA', 'Musterstrasse', '1', '8000', 'Zurich', 'CH']);
  assert.deepEqual(lines.slice(11, 18), ['', '', '', '', '', '', '']); // reserved Ultimate Creditor block
  assert.equal(lines[18], '199.95');
  assert.equal(lines[19], 'CHF');
  assert.deepEqual(lines.slice(20, 27), ['', '', '', '', '', '', '']); // no debtor
  assert.equal(lines[27], 'NON');
  assert.equal(lines[28], '');
  assert.equal(lines[29], 'Test invoice');
  assert.equal(lines[30], 'EPD');
  assert.equal(lines.length, 31); // trailing status-A elements (billing, AP1/AP2) all omitted

  const matrix = encodeSwissQR({
    iban: 'CH9300762011623852957',
    creditor: { name: 'Sythos SA', postalCode: '8000', city: 'Zurich', country: 'CH' },
    currency: 'CHF',
    referenceType: 'NON',
  });
  assert.match(decodeQR(matrix).text, /^SPC\r\n0200\r\n1\r\nCH9300762011623852957/);
});

test('Swiss QR-bill: QRR requires a QR-IBAN and appends a valid check digit', () => {
  assert.throws(() => buildSwissQR({
    iban: 'CH9300762011623852957', // not a QR-IBAN
    creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' },
    referenceType: 'QRR',
    reference: '21000000000313947143000901',
  }), EncodeError);

  const text = buildSwissQR({
    iban: 'CH4431999123000889012', // QR-IBAN
    creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' },
    referenceType: 'QRR',
    reference: '21000000000313947143000901',
  });
  const lines = text.split('\r\n');
  assert.equal(lines[27], 'QRR');
  assert.equal(lines[28], '210000000003139471430009017');
});

test('Swiss QR-bill: NON and SCOR reject a QR-IBAN', () => {
  const base = { iban: 'CH4431999123000889012', creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' } };
  assert.throws(() => buildSwissQR({ ...base, referenceType: 'NON' }), EncodeError);
  assert.throws(() => buildSwissQR({ ...base, referenceType: 'SCOR', reference: 'RF18539007547034' }), EncodeError);
});

const INVALID_SCOR_REFERENCES = [
  'RF19539007547034', // wrong MOD-97 check digits
  'HELLO',
  'XX18539007547034',
  'RF18',
  'rf18539007547034',
  'RF18 5390 0754 7034',
  `RF92${'1'.repeat(22)}`, // too long
];

test('Swiss QR-bill: a valid SCOR reference builds and parses with the same value', () => {
  const fields = {
    iban: 'CH9300762011623852957',
    creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' },
    currency: 'CHF',
    referenceType: 'SCOR',
    reference: 'RF18539007547034',
  };
  assert.deepEqual(parseSwissQR(buildSwissQR(fields)), fields);
});

test('Swiss QR-bill: builder and parser reject the same invalid SCOR references', () => {
  const base = { iban: 'CH9300762011623852957', creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' }, referenceType: 'SCOR' };
  const lines = buildSwissQR({ ...base, reference: 'RF18539007547034' }).split('\r\n');
  for (const reference of INVALID_SCOR_REFERENCES) {
    assert.throws(() => buildSwissQR({ ...base, reference }), EncodeError, reference);
    lines[28] = reference;
    assert.throws(() => parseSwissQR(lines.join('\r\n')), FormatError, reference);
  }
});

test('Swiss QR-bill: parseSwissQR reverses buildSwissQR, decodeSwissQR round-trips', () => {
  const fields = {
    iban: 'CH9300762011623852957',
    creditor: { name: 'Sythos SA', street: 'Musterstrasse', buildingNumber: '1', postalCode: '8000', city: 'Zurich', country: 'CH' },
    amount: 199.95,
    currency: 'CHF',
    referenceType: 'NON',
    unstructuredMessage: 'Test invoice',
  };
  const text = buildSwissQR(fields);
  assert.deepEqual(parseSwissQR(text), fields);

  const matrix = encodeSwissQR(fields);
  assert.deepEqual(decodeSwissQR(matrix), fields);
});

test('Swiss QR-bill: parseSwissQR strips the QRR check digit and restores debtor, billing and AP lines', () => {
  const fields = {
    iban: 'CH4431999123000889012',
    creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' },
    debtor: { name: 'Debtor Name', street: 'Debtor Street', buildingNumber: '2', postalCode: '2000', city: 'Geneva', country: 'CH' },
    currency: 'CHF',
    referenceType: 'QRR',
    reference: '21000000000313947143000901',
    billingInformation: 'Billing info',
    alternativeProcedures: ['AP1 line', 'AP2 line'],
  };
  const text = buildSwissQR(fields);
  assert.deepEqual(parseSwissQR(text), fields);
});

test('SEPA QR: builds the EPC069-12 field order and omits trailing empty fields', () => {
  const text = buildSEPAQR({ name: 'Sythos SARL', iban: 'DE89370400440532013000', unstructuredReference: 'Invoice 42' });
  const lines = text.split('\n');
  assert.deepEqual(lines, ['BCD', '002', '1', 'SCT', '', 'Sythos SARL', 'DE89370400440532013000', '', '', '', 'Invoice 42']);
});

test('SEPA QR: version 001 requires a BIC', () => {
  assert.throws(() => buildSEPAQR({ version: '001', name: 'X', iban: 'DE89370400440532013000' }), EncodeError);
  const text = buildSEPAQR({ version: '001', bic: 'DEUTDEFF', name: 'X', iban: 'DE89370400440532013000' });
  assert.equal(text.split('\n')[4], 'DEUTDEFF');
});

test('SEPA QR: every accepted version builds and parses', () => {
  for (const version of ['001', '002']) {
    const fields = { version, bic: 'DEUTDEFF', name: 'X', iban: 'DE89370400440532013000' };
    assert.deepEqual(parseSEPAQR(buildSEPAQR(fields)), fields);
  }
});

test('SEPA QR: builder rejects unsupported versions', () => {
  for (const version of ['003', '000', '1', '', ' 002', '002\nX', 1, 2, null]) {
    assert.throws(
      () => buildSEPAQR({ version, bic: 'DEUTDEFF', name: 'X', iban: 'DE89370400440532013000' }),
      EncodeError,
      JSON.stringify(version),
    );
  }
});

test('SEPA QR: structured and unstructured references are mutually exclusive', () => {
  assert.throws(() => buildSEPAQR({
    name: 'X', iban: 'DE89370400440532013000',
    structuredReference: 'RF18539007547034', unstructuredReference: 'also this',
  }), EncodeError);
});

test('SEPA QR: round-trips through QR at error-correction level M', () => {
  const matrix = encodeSEPAQR({ name: 'Sythos SARL', iban: 'DE89370400440532013000' });
  assert.equal(decodeQR(matrix).text, 'BCD\n002\n1\nSCT\n\nSythos SARL\nDE89370400440532013000');
});

test('SEPA QR: parseSEPAQR reverses buildSEPAQR, decodeSEPAQR round-trips', () => {
  const fields = { name: 'Sythos SARL', iban: 'DE89370400440532013000', unstructuredReference: 'Invoice 42' };
  const text = buildSEPAQR(fields);
  assert.deepEqual(parseSEPAQR(text), { version: '002', ...fields });

  const matrix = encodeSEPAQR(fields);
  assert.deepEqual(decodeSEPAQR(matrix), { version: '002', ...fields });
});

test('SEPA QR: non-ASCII name uses UTF-8 bytes and round-trips', () => {
  const fields = { name: 'André Müller', iban: 'DE89370400440532013000' };
  const matrix = encodeSEPAQR(fields);
  const decoded = decodeQR(matrix);
  const utf8 = [...new TextEncoder().encode('André Müller')].join(',');
  assert.ok([...decoded.bytes].join(',').includes(utf8));
  assert.equal(decodeSEPAQR(matrix).name, 'André Müller');
  // A conflicting charset option cannot override the declared UTF-8.
  const forced = encodeSEPAQR(fields, { charset: 'iso-8859-1' });
  assert.equal(decodeSEPAQR(forced).name, 'André Müller');
});

test('Swiss QR-bill: non-ASCII name uses UTF-8 bytes and round-trips', () => {
  const fields = {
    iban: 'CH9300762011623852957',
    creditor: { name: 'André Müller', postalCode: '8000', city: 'Zürich', country: 'CH' },
    currency: 'CHF',
    referenceType: 'NON',
  };
  const matrix = encodeSwissQR(fields);
  const decoded = decodeQR(matrix);
  const utf8 = [...new TextEncoder().encode('André Müller')].join(',');
  assert.ok([...decoded.bytes].join(',').includes(utf8));
  assert.equal(decodeSwissQR(matrix).creditor.name, 'André Müller');
  const forced = encodeSwissQR(fields, { charset: 'iso-8859-1' });
  assert.equal(decodeSwissQR(forced).creditor.name, 'André Müller');
});

test('SEPA QR: parseSEPAQR restores bic, amount, purpose and structuredReference', () => {
  const fields = {
    version: '001', bic: 'DEUTDEFF', name: 'Sythos SARL', iban: 'DE89370400440532013000',
    amount: 12.3, purpose: 'GDDS', structuredReference: 'RF18539007547034', beneficiaryInfo: 'Thanks',
  };
  const text = buildSEPAQR(fields);
  assert.deepEqual(parseSEPAQR(text), fields);
});

const SEPA_BASE = { name: 'Sythos SARL', iban: 'DE89370400440532013000' };
const SWISS_BASE = {
  iban: 'CH9300762011623852957',
  creditor: { name: 'X', postalCode: '1', city: 'Y', country: 'CH' },
  referenceType: 'NON',
};

test('SEPA QR: amounts use two decimals and reject NaN and Infinity', () => {
  assert.equal(buildSEPAQR({ ...SEPA_BASE, amount: 5 }).split('\n')[7], 'EUR5.00');
  for (const amount of [NaN, Infinity, -Infinity, 0, 1e12]) {
    assert.throws(() => buildSEPAQR({ ...SEPA_BASE, amount }), EncodeError);
  }
});

test('SEPA QR: builder rejects line breaks and control characters in every field', () => {
  for (const key of ['bic', 'name', 'iban', 'purpose', 'structuredReference', 'unstructuredReference', 'beneficiaryInfo']) {
    assert.throws(() => buildSEPAQR({ ...SEPA_BASE, [key]: 'a\nb' }), EncodeError, key);
    assert.throws(() => buildSEPAQR({ ...SEPA_BASE, [key]: 'a\u0000b' }), EncodeError, key);
  }
});

test('SEPA QR: parser rejects malformed payloads', () => {
  const ok = ['BCD', '002', '1', 'SCT', '', 'Name', 'DE89370400440532013000'];
  assert.doesNotThrow(() => parseSEPAQR(ok.join('\n')));
  const bad = [
    ok.slice(0, 6),
    [...ok.slice(0, 1), '003', ...ok.slice(2)],
    [...ok.slice(0, 2), 'x', ...ok.slice(3)],
    [...ok.slice(0, 5), '', ok[6]],
    [...ok.slice(0, 6), ''],
    ['BCD', '001', '1', 'SCT', '', 'Name', 'DE89370400440532013000'],
    [...ok, '12.00'],
    [...ok, 'USD12.00'],
    [...ok, 'EURabc'],
    [...ok, 'EURNaN'],
    [...ok, 'EUR0.00'],
    [...ok, 'EUR1.234'],
    [...ok, '', '', 'RF18539007547034', 'both'],
    [...ok, '', '', '', '', '', 'extra'],
  ];
  for (const lines of bad) assert.throws(() => parseSEPAQR(lines.join('\n')), FormatError, lines.join('|'));
});

// Field name, payload line and maximum length of every limited line field.
const SEPA_LIMITS = [
  ['bic', 4, 11],
  ['name', 5, 70],
  ['iban', 6, 34],
  ['purpose', 8, 4],
  ['structuredReference', 9, 35],
  ['unstructuredReference', 10, 140],
  ['beneficiaryInfo', 11, 70],
];

function sepaPayload(line, value) {
  const lines = ['BCD', '002', '1', 'SCT', '', 'Name', 'DE89370400440532013000', '', '', '', '', ''];
  lines[line] = value;
  return lines.join('\n');
}

test('SEPA QR: builder and parser accept every field at its length limit', () => {
  for (const [key, line, max] of SEPA_LIMITS) {
    const value = 'A'.repeat(max);
    assert.equal(parseSEPAQR(sepaPayload(line, value))[key], value, key);
    assert.equal(parseSEPAQR(buildSEPAQR({ ...SEPA_BASE, [key]: value }))[key], value, key);
  }
});

test('SEPA QR: builder and parser reject every field one character over its limit', () => {
  for (const [key, line, max] of SEPA_LIMITS) {
    const value = 'A'.repeat(max + 1);
    assert.throws(() => parseSEPAQR(sepaPayload(line, value)), FormatError, key);
    assert.throws(() => buildSEPAQR({ ...SEPA_BASE, [key]: value }), EncodeError, key);
  }
});

test('SEPA QR: parser rejects control characters in every limited field', () => {
  for (const [key, line] of SEPA_LIMITS) {
    for (const value of ['a\rb', 'a\u0000b', 'a\tb', 'a\u007Fb']) {
      assert.throws(() => parseSEPAQR(sepaPayload(line, value)), FormatError, key);
    }
  }
});

test('SEPA QR: builder rejects a version that the parser rejects', () => {
  assert.throws(() => buildSEPAQR({ ...SEPA_BASE, version: '003' }), EncodeError);
});

test('Swiss QR-bill: amounts reject NaN and Infinity and use two decimals', () => {
  for (const amount of [NaN, Infinity, -Infinity, 0, 1e12]) {
    assert.throws(() => buildSwissQR({ ...SWISS_BASE, amount }), EncodeError);
  }
  assert.equal(buildSwissQR({ ...SWISS_BASE, amount: 5 }).split('\r\n')[18], '5.00');
});

test('Swiss QR-bill: builder rejects line breaks, bad currency and bad IBAN checksum', () => {
  const c = SWISS_BASE.creditor;
  for (const key of ['name', 'street', 'buildingNumber', 'postalCode', 'city', 'country']) {
    assert.throws(() => buildSwissQR({ ...SWISS_BASE, creditor: { ...c, [key]: 'a\nb' } }), EncodeError, key);
    assert.throws(() => buildSwissQR({ ...SWISS_BASE, debtor: { ...c, [key]: 'a\rb' } }), EncodeError, key);
  }
  for (const key of ['unstructuredMessage', 'billingInformation']) {
    assert.throws(() => buildSwissQR({ ...SWISS_BASE, [key]: 'a\nb' }), EncodeError, key);
  }
  assert.throws(() => buildSwissQR({ ...SWISS_BASE, alternativeProcedures: ['a\nb'] }), EncodeError);
  assert.throws(() => buildSwissQR({ ...SWISS_BASE, referenceType: 'SCOR', reference: 'RF18\n539007547034' }), EncodeError);
  assert.throws(() => buildSwissQR({ ...SWISS_BASE, currency: 'USD' }), EncodeError);
  assert.throws(() => buildSwissQR({ ...SWISS_BASE, iban: 'CH9300762011623852958' }), EncodeError);
});

test('Swiss QR-bill: parser rejects bad checksums and malformed fields', () => {
  const qrr = {
    iban: 'CH4431999123000889012', creditor: SWISS_BASE.creditor,
    referenceType: 'QRR', reference: '21000000000313947143000901', amount: 10,
  };
  const good = buildSwissQR(qrr).split('\r\n');
  assert.doesNotThrow(() => parseSwissQR(good.join('\r\n')));
  const mutate = (index, value) => good.map((line, i) => (i === index ? value : line)).join('\r\n');
  assert.throws(() => parseSwissQR(mutate(28, '210000000003139471430009018')), FormatError); // wrong QRR digit
  assert.throws(() => parseSwissQR(mutate(28, '2100000000031394714300090')), FormatError); // wrong length
  assert.throws(() => parseSwissQR(mutate(3, 'CH4431999123000889013')), FormatError); // IBAN checksum
  assert.throws(() => parseSwissQR(mutate(18, 'NaN')), FormatError);
  assert.throws(() => parseSwissQR(mutate(18, '10')), FormatError);
  assert.throws(() => parseSwissQR(mutate(19, 'USD')), FormatError);
  assert.throws(() => parseSwissQR(mutate(27, 'XXX')), FormatError);
  const scor = buildSwissQR({ ...SWISS_BASE, referenceType: 'SCOR', reference: 'RF18539007547034' }).split('\r\n');
  assert.doesNotThrow(() => parseSwissQR(scor.join('\r\n')));
  scor[28] = 'RF19539007547034';
  assert.throws(() => parseSwissQR(scor.join('\r\n')), FormatError);
  const non = buildSwissQR(SWISS_BASE).split('\r\n');
  non[28] = 'stray';
  assert.throws(() => parseSwissQR(non.join('\r\n')), FormatError);
});

const SWISS_QR_IBAN = 'CH4431999123000889012';
const SWISS_STANDARD_IBAN = SWISS_BASE.iban;
const SWISS_REFERENCES = {
  QRR: { input: '21000000000313947143000901', line: '210000000003139471430009017' },
  SCOR: { input: 'RF18539007547034', line: 'RF18539007547034' },
  NON: { input: undefined, line: '' },
};

for (const [iban, referenceType, allowed] of [
  [SWISS_QR_IBAN, 'QRR', true],
  [SWISS_QR_IBAN, 'SCOR', false],
  [SWISS_QR_IBAN, 'NON', false],
  [SWISS_STANDARD_IBAN, 'QRR', false],
  [SWISS_STANDARD_IBAN, 'SCOR', true],
  [SWISS_STANDARD_IBAN, 'NON', true],
]) {
  const kind = iban === SWISS_QR_IBAN ? 'QR-IBAN' : 'standard IBAN';
  test(`Swiss QR-bill: builder and parser ${allowed ? 'accept' : 'reject'} ${referenceType} with a ${kind}`, () => {
    const { input, line } = SWISS_REFERENCES[referenceType];
    const fields = { ...SWISS_BASE, iban, currency: 'CHF', referenceType, ...(input ? { reference: input } : {}) };
    // The payload for the parser does not come from the builder, which refuses the invalid pairs.
    const lines = buildSwissQR(SWISS_BASE).split('\r\n');
    lines[3] = iban;
    lines[27] = referenceType;
    lines[28] = line;
    const text = lines.join('\r\n');
    if (allowed) {
      assert.equal(buildSwissQR(fields), text);
      assert.deepEqual(parseSwissQR(text), fields);
    } else {
      assert.throws(() => buildSwissQR(fields), EncodeError);
      assert.throws(() => parseSwissQR(text), FormatError);
    }
  });
}

test('AAMVA: builds the fixed header, subfile designator and mandatory elements, round-trips through PDF417', () => {
  const fields = {
    iin: '999999', vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
    expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO',
    issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
    street1: 'VIA ROMA 1', city: 'ROMA', state: 'RM', postalCode: '00100',
    customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
  };
  const text = buildAAMVA(fields);
  assert.equal(text.slice(0, 4), '@\n\x1e\r'); // Compliance Indicator, Data Element Separator, Record Separator, Segment Terminator
  assert.equal(text.slice(4, 21), 'ANSI 999999100001'); // File Type, IIN, AAMVA version, jurisdiction version, number of entries
  assert.equal(text.slice(21, 23), 'DL'); // subfile designator: subfile type
  assert.equal(text.slice(23, 27), '0031'); // subfile designator: offset (header 21 bytes + one 10-byte designator entry)
  assert.match(text, /DAQX1234567\n/);
  assert.match(text, /DCSROSSI\n/);
  assert.match(text, /DACMARIO\n/);
  assert.match(text, /DCGUSA\n/);
  assert.ok(text.endsWith('\r'));

  const matrix = encodeAAMVA(fields);
  const decoded = decodePDF417(matrix).text;
  assert.equal(decoded, text);
});

test('AAMVA: parseAAMVA reverses buildAAMVA, decodeAAMVA round-trips through PDF417', () => {
  const fields = {
    iin: '999999', vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
    expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO',
    issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
    street1: 'VIA ROMA 1', city: 'ROMA', state: 'RM', postalCode: '00100',
    customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
  };
  const text = buildAAMVA(fields);
  const expected = {
    ...fields,
    aamvaVersion: '10', jurisdictionVersion: '00', documentType: 'DL',
    familyNameTruncation: 'N', firstNameTruncation: 'N', middleNameTruncation: 'N',
  };
  assert.deepEqual(parseAAMVA(text), expected);

  const matrix = encodeAAMVA(fields);
  assert.deepEqual(decodeAAMVA(matrix), expected);
});

test('AAMVA: parseAAMVA restores optional fields and drops the "NONE" middleName default', () => {
  const fields = {
    iin: '999999', vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
    expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO', middleName: 'LUIGI',
    issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
    street1: 'VIA ROMA 1', street2: 'APT 2', city: 'ROMA', state: 'RM', postalCode: '00100',
    customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
    familyNameTruncation: 'N', firstNameTruncation: 'N', middleNameTruncation: 'N', suffix: 'JR',
  };
  const text = buildAAMVA(fields);
  assert.deepEqual(parseAAMVA(text), { ...fields, aamvaVersion: '10', jurisdictionVersion: '00', documentType: 'DL' });
});

test('AAMVA: rejects a malformed IIN and missing mandatory fields', () => {
  const base = {
    vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
    expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO',
    issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
    street1: 'VIA ROMA 1', city: 'ROMA', state: 'RM', postalCode: '00100',
    customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
  };
  assert.throws(() => buildAAMVA({ ...base, iin: '12345' }), EncodeError);
  assert.throws(() => buildAAMVA({ ...base, iin: '999999', lastName: undefined }), EncodeError);
});

test('AAMVA: rejects non-ASCII characters before encoding and keeps the subfile length equal to the byte count', () => {
  const base = {
    iin: '999999', vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
    expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO',
    issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
    street1: 'VIA ROMA 1', city: 'ROMA', state: 'RM', postalCode: '00100',
    customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
  };
  assert.throws(() => buildAAMVA({ ...base, lastName: 'ROSSÉ' }), EncodeError);
  assert.throws(() => encodeAAMVA({ ...base, city: 'ROMA\u20ac' }), EncodeError);
  assert.throws(() => buildAAMVA({ ...base, aamvaVersion: '1\u00e9' }), EncodeError);
  const text = buildAAMVA(base);
  const length = Number(text.slice(27, 31));
  assert.equal(length, new TextEncoder().encode(text.slice(31)).length);
  assert.equal(length, text.length - 31);
});

const AAMVA_BASE = {
  iin: '999999', vehicleClass: 'D', restrictions: 'NONE', endorsements: 'NONE',
  expirationDate: '01012030', lastName: 'ROSSI', firstName: 'MARIO',
  issueDate: '01012024', dateOfBirth: '01011990', sex: '1', eyeColor: 'BRO', height: '178 cm',
  street1: 'VIA ROMA 1', city: 'ROMA', state: 'RM', postalCode: '00100',
  customerId: 'X1234567', documentDiscriminator: 'DOC0001', country: 'USA',
};

/** Replaces the characters of `text` that start at `start`. */
function patch(text, start, value) {
  return text.slice(0, start) + value + text.slice(start + value.length);
}

/** Builds a payload with a correct designator table for the given [type, body] subfiles. */
function aamvaPayload(subfiles) {
  let offset = 21 + subfiles.length * 10;
  let table = '';
  for (const [type, body] of subfiles) {
    table += type + String(offset).padStart(4, '0') + String(body.length).padStart(4, '0');
    offset += body.length;
  }
  const count = String(subfiles.length).padStart(2, '0');
  return `@\n\x1e\rANSI 9999991000${count}${table}${subfiles.map(([, body]) => body).join('')}`;
}

test('AAMVA: builds and parses versions 02 to 10 and rejects other header values', () => {
  for (const aamvaVersion of ['02', '03', '04', '05', '06', '07', '08', '09', '10']) {
    assert.equal(parseAAMVA(buildAAMVA({ ...AAMVA_BASE, aamvaVersion })).aamvaVersion, aamvaVersion);
  }
  assert.equal(parseAAMVA(buildAAMVA({ ...AAMVA_BASE, documentType: 'ID' })).documentType, 'ID');
  for (const override of [
    { aamvaVersion: '01' }, { aamvaVersion: '11' }, { aamvaVersion: '100' }, { aamvaVersion: '2' },
    { jurisdictionVersion: '' }, { jurisdictionVersion: '000' }, { jurisdictionVersion: 'AB' },
    { documentType: 'XX' }, { documentType: 'DLX' },
    { street1: 'A'.repeat(10000) }, { city: 'ROMA\r' }, { city: 'ROMA\nDAJXX' },
  ]) {
    assert.throws(() => buildAAMVA({ ...AAMVA_BASE, ...override }), EncodeError);
  }
});

test('AAMVA: parseAAMVA rejects malformed header and designator fields', () => {
  const text = buildAAMVA(AAMVA_BASE);
  const length = text.length - 31;
  const bad = {
    iin: patch(text, 9, '99999A'),
    oldVersion: patch(text, 15, '01'),
    futureVersion: patch(text, 15, '11'),
    textVersion: patch(text, 15, 'AB'),
    jurisdictionVersion: patch(text, 17, 'AB'),
    noEntries: patch(text, 19, '00'),
    textEntries: patch(text, 19, 'A1'),
    tooManyEntries: patch(text, 19, '02'),
    type: patch(patch(text, 21, 'XX'), 31, 'XX'),
    hexOffset: patch(text, 23, '0x1F'),
    wrongOffset: patch(text, 23, '0032'),
    textLength: patch(text, 27, ' 1e2'),
    oversized: patch(text, 27, '9999'),
    longByOne: patch(text, 27, String(length + 1).padStart(4, '0')),
    shortByOne: patch(text, 27, String(length - 1).padStart(4, '0')),
    truncated: text.slice(0, -1),
    truncatedDesignator: text.slice(0, 27),
    trailingData: `${text}JUNK\r`,
  };
  for (const [name, payload] of Object.entries(bad)) {
    assert.throws(() => parseAAMVA(payload), FormatError, name);
  }
});

test('AAMVA: parseAAMVA validates every subfile of a multi-subfile payload', () => {
  const single = buildAAMVA(AAMVA_BASE);
  const dl = single.slice(31);
  const zv = 'ZVZVA01\r';

  const text = aamvaPayload([['DL', dl], ['ZV', zv]]);
  assert.deepEqual(parseAAMVA(text), parseAAMVA(single));
  assert.deepEqual(parseAAMVA(aamvaPayload([['ZV', zv], ['DL', dl]])), parseAAMVA(single));

  // The second designator starts at character 31: type, offset at 33, length at 37.
  const bad = {
    truncatedLast: text.slice(0, -2),
    oversizedLast: patch(text, 37, '9999'),
    secondOffset: patch(text, 33, '0000'),
    secondType: patch(text, 31, 'XX'),
    typeMismatch: aamvaPayload([['DL', dl], ['ZV', 'ZZZVA01\r']]),
    mergedSubfiles: aamvaPayload([['DL', dl + zv]]),
    twoDocuments: aamvaPayload([['DL', dl], ['DL', dl]]),
    noDocument: aamvaPayload([['ZV', zv]]),
  };
  for (const [name, payload] of Object.entries(bad)) {
    assert.throws(() => parseAAMVA(payload), FormatError, name);
  }
});

test('AAMVA: rejects separators, control characters, duplicate elements and empty mandatory elements', () => {
  for (const separator of ['\n', '\r', '\x1e', '\x00', '\x7f']) {
    const value = `ROMA${separator}DAQOTHER`;
    assert.throws(() => buildAAMVA({ ...AAMVA_BASE, city: value }), EncodeError);
    assert.throws(() => buildAAMVA({ ...AAMVA_BASE, suffix: value }), EncodeError);
    assert.throws(() => buildAAMVA({ ...AAMVA_BASE, aamvaVersion: `1${separator}` }), EncodeError);
  }

  // Rebuilds the subfile length after a change to the subfile body.
  const text = buildAAMVA(AAMVA_BASE);
  const parseBody = (from, to) => {
    const body = text.slice(31).replace(from, to);
    return parseAAMVA(text.slice(0, 27) + String(body.length).padStart(4, '0') + body);
  };
  for (const separator of ['\r', '\x1e']) {
    assert.throws(() => parseBody('DAIROMA', `DAIRO${separator}MA`), FormatError);
  }
  assert.throws(() => parseBody('DAIROMA\n', 'DAIROMA\nDAQOTHER\n'), { name: 'FormatError', message: /duplicate element DAQ/ });
  assert.throws(() => parseBody('DAIROMA\n', 'DAIROMA\nDAIROMA\n'), { name: 'FormatError', message: /duplicate element DAI/ });
  assert.throws(() => parseBody('DCSROSSI', 'DCS'), { name: 'FormatError', message: /empty mandatory element DCS/ });
});
