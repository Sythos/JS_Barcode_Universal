/*!
 * Sythos Barcode Suite — tests of the create example
 * Copyright (c) 2026 Sythos
 * SPDX-FileCopyrightText: 2026 Sythos (https://www.sythos.net)
 * SPDX-License-Identifier: MIT
 */

/**
 * Runs the script of examples/create.html with the IIFE bundle and a minimal
 * DOM. Only the canvas renderers are replaced, so the page calls the real
 * encoders with the same input and options as in a browser.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const HTML = read('../examples/create.html');
const BUNDLE = read('../bundle/sythos-barcode.js');
const SCRIPT = HTML.match(/<script>\n([\s\S]*?)<\/script>/)[1];

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.style = {};
    this.value = '';
    this.checked = false;
    this.textContent = '';
    this.innerHTML = '';
  }
  get firstChild() { return this.children[0] ?? null; }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  emit(type) { for (const listener of this.listeners[type] ?? []) listener(); }
  getContext() { return { clearRect() {} }; }
  find(id) {
    if (this.id === id) return this;
    for (const child of this.children) {
      const found = child.find(id);
      if (found) return found;
    }
    return null;
  }
}

function loadPage() {
  const body = new Element('body');
  for (const [, tag, id] of HTML.matchAll(/<(\w+)\b[^>]*?\bid="([\w-]+)"/g)) {
    const node = body.appendChild(new Element(tag));
    node.id = id;
  }
  const el = (id) => body.find(id);
  // The initial values that the markup gives to the controls.
  el('text').value = 'https://www.sythos.net/';
  el('ecc').value = 'M';
  el('scale').value = '6';
  el('margin').value = '4';
  el('frameCanvasShape').value = 'square';
  el('frameCanvasSize').value = '5';

  const sandbox = {
    document: { getElementById: el, createElement: (tag) => new Element(tag) },
    addEventListener() {},
    TextEncoder,
    TextDecoder,
  };
  sandbox.window = sandbox;
  const context = createContext(sandbox);
  runInContext(BUNDLE, context);

  const page = { el, calls: [] };
  const B = sandbox.SythosBarcode;
  const draw = (matrix) => { page.matrix = matrix; };
  sandbox.SythosBarcode = {
    ...B,
    encode(input, options) { page.calls.push({ input, options }); return B.encode(input, options); },
    renderToCanvasAuto(matrix) { draw(matrix); return { backend: '2d' }; },
    toCanvas(matrix) { draw(matrix); return false; },
  };
  sandbox.Image = class {};
  runInContext(SCRIPT, context);

  page.formats = B.listFormats().filter((f) => f.canWrite).map((f) => f.id);
  page.error = () => el('err').children.map((c) => c.textContent).join(' ');
  page.select = (format) => {
    page.matrix = null;
    el('format').value = format;
    el('format').emit('change');
  };
  page.type = (id, value) => {
    el(id).value = value;
    el(id).emit('input');
    if (id.startsWith('ct-')) el('ctFields').emit('input');
  };
  return page;
}

test('every selectable format creates its example', () => {
  const page = loadPage();
  for (const format of page.formats) {
    page.select(format);
    assert.equal(page.error(), '', format);
    assert.ok(page.matrix, format);
  }
});

test('hidden QR options do not change other formats', () => {
  const page = loadPage();
  page.type('ecc', 'H');
  page.type('version', '40');
  // The QR formats show these controls, so only the other formats apply.
  for (const format of page.formats.filter((id) => id !== 'qr' && id !== 'frameqr')) {
    page.select(format);
    assert.equal(page.error(), '', format);
  }
});

test('every GS1 Composite linear format accepts its input', () => {
  const page = loadPage();
  page.select('gs1composite');
  for (const host of ['databar14', 'databar-truncated', 'databar-stacked',
    'databar-stacked-omnidirectional', 'databar-limited', 'databar-expanded']) {
    page.type('ct-gs1composite-host', host);
    page.type('ct-gs1composite-value',
      host === 'databar-expanded' ? '(01)00012345678905' : '00012345678905');
    assert.equal(page.error(), '', host);
  }
});

test('structured formats send the typed fields to the encoder', () => {
  const page = loadPage();
  page.select('dxfilmedge');
  page.type('ct-dxfilmedge-productCode', '5');
  page.type('ct-dxfilmedge-frameNumber', '');
  assert.equal(page.error(), '');
  const { input } = page.calls.at(-1);
  assert.equal(input.productCode, 5);
  assert.equal('frameNumber' in input, false);
});

test('invalid input shows an error', () => {
  const page = loadPage();
  const cases = [
    ['ean13', 'text', 'abc', /EAN-13/],
    ['postbarc10', 'ct-postbarc10-postalCode', '1', /postalCode/],
    ['postbard22', 'ct-postbard22-customerInfo', '', /customerInfo/],
    ['postbarg12', 'ct-postbarg12-countryCode', 'AB', /countryCode/],
    ['dxfilmedge', 'ct-dxfilmedge-generation', '', /generation/],
    ['gs1composite', 'ct-gs1composite-data', '', /./],
  ];
  for (const [format, id, value, message] of cases) {
    page.select(format);
    page.type(id, value);
    assert.match(page.error(), message, format);
  }
});

test('QR content types encode the typed fields', () => {
  const page = loadPage();
  page.type('ct-text-text', 'typed text');
  assert.equal(page.calls.at(-1).input, 'typed text');
  page.type('ctype', 'phone');
  page.el('ctype').emit('change');
  assert.equal(page.calls.at(-1).input, 'tel:+390212345678');
  assert.equal(page.error(), '');
});
