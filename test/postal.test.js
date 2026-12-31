import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { decode, encode, encodeIMB, EncodeError, listFormats, toImageData } from '../src/index.js';

const cases = [
  ['postnet', '12345'],
  ['planet', '12345678901'],
  ['rm4scc', 'HELLO1'],
  ['kix', '123ABC'],
  ['japanpost', '12ABC-9'],
  ['auspost', '5956439111ABC'],
  ['imb', '01234567094987654321'],
  ['imb', '0123456709498765432101234'],
  ['imb', '0123456709498765432112345678901'],
];

function rendered(text, format, options = {}) {
  return toImageData(encode(text, { format, ...options }), {
    scale: 2,
    margin: 8,
    barHeight: 48,
  });
}

test('postal family round-trips through the public image API', () => {
  for (const [format, text] of cases) {
    const results = decode(rendered(text, format), { formats: [format], binarizer: 'global' });
    assert.equal(results.length, 1, `${format} should decode exactly once`);
    assert.equal(results[0].format, format);
    assert.equal(results[0].text, text);
    assert.equal(results[0].checkDigit, format === 'kix' ? false : true);
  }
});

test('KIX remains a no-check-digit postal format and aliases resolve canonically', () => {
  const image = rendered('12ABZ9', 'kix');
  const results = decode(image, { formats: ['kix'] });
  assert.deepEqual(results, [{ format: 'kix', text: '12ABZ9', checkDigit: false }]);
  assert.equal(decode(rendered('12345', 'postnet'), { formats: ['usps-postnet'] })[0].format, 'postnet');
  assert.equal(decode(rendered('12345678901', 'planet'), { formats: ['usps-planet'] })[0].format, 'planet');
  assert.equal(decode(rendered('HELLO1', 'rm4scc'), { formats: ['royal-mail'] })[0].format, 'rm4scc');
  assert.equal(decode(rendered('5956439111ABC', 'auspost'), { formats: ['australia-post'] })[0].format, 'auspost');
  assert.equal(decode(rendered('12ABC-9', 'japanpost'), { formats: ['japan-post'] })[0].format, 'japanpost');
  assert.equal(decode(rendered('01234567094987654321', 'imb'), { formats: ['onecode'] })[0].format, 'imb');
});

test('Australia Post supports numeric customer data and strict payload guards', () => {
  const text = '595643911112345';
  const image = rendered(text, 'auspost', { customerEncoding: 'numeric' });
  const result = decode(image, { formats: ['auspost'], customerEncoding: 'numeric' });
  assert.deepEqual(result, [{ format: 'auspost', text, checkDigit: true }]);
  assert.throws(() => encode('5956439111ABC', { format: 'auspost', customerEncoding: 'numeric' }), /numeric customer data/);
  assert.throws(() => encode('1234', { format: 'postnet' }), /5, 9, 11/);
  assert.throws(() => encode('0123456789012345678', { format: 'imb' }), /20, 25, 29 or 31/);
  assert.throws(() => encode('hello!', { format: 'rm4scc' }), /capital letters and digits/);
});

/** Return the dimensions and every module of a matrix as one string. */
function modules(matrix) {
  let bits = '';
  for (let y = 0; y < matrix.height; y++) {
    for (let x = 0; x < matrix.width; x++) bits += matrix.get(x, y) ? '1' : '0';
  }
  return `${matrix.width}x${matrix.height}:${bits}`;
}

// Omit the option to use the default character path.
const characterOptions = [{}, { customerEncoding: 'character' }, { custinfoenc: 'character' }];

test('Australia Post rejects character customer data that ends with a lowercase z', () => {
  const rejected = {
    5956439111: ['z', 'zz', 'Az', 'zAz', 'ABCDz', 'zzzzz'],
    6256439111: ['z', 'zz', 'Az', 'zAz', 'ABCDEFGHIz', 'zzzzzzzzzz'],
  };
  for (const [header, suffixes] of Object.entries(rejected)) {
    for (const suffix of suffixes) {
      for (const options of characterOptions) {
        assert.throws(
          () => encode(header + suffix, { format: 'auspost', ...options }),
          { name: 'EncodeError', message: /customer data must not end with a lowercase z/ },
          `${header}${suffix}`,
        );
      }
    }
  }
});

test('Australia Post keeps the complete character customer field', () => {
  const accepted = {
    5956439111: ['', 'zA', 'Z', 'y', 'z ', 'z#', 'zzzzA', 'ABCDE'],
    6256439111: ['', 'zA', 'Z', 'y', 'z ', 'z#', 'zzzzzzzzzA', 'ABCDEFGHIJ'],
  };
  const symbols = new Map();
  for (const [header, suffixes] of Object.entries(accepted)) {
    for (const suffix of suffixes) {
      const text = header + suffix;
      for (const options of characterOptions) {
        const matrix = encode(text, { format: 'auspost', ...options });
        const key = modules(matrix);
        assert.equal(symbols.get(key) ?? text, text, `${text} must have its own symbol`);
        symbols.set(key, text);
        const image = toImageData(matrix, { scale: 2, margin: 8 });
        for (const readOptions of characterOptions) {
          assert.deepEqual(decode(image, { formats: ['auspost'], ...readOptions }), [{ format: 'auspost', text, checkDigit: true }]);
        }
      }
    }
    const capacity = suffixes.at(-1).length;
    assert.throws(() => encode(header + 'A'.repeat(capacity + 1), { format: 'auspost' }), /does not fit the FCC symbol/);
  }
  assert.equal(symbols.size, Object.values(accepted).flat().length);
});

test('Australia Post rejects damaged check states', () => {
  for (const text of ['5956439111zA', '6256439111zA']) {
    const states = (encode(text, { format: 'auspost' }).width + 1) / 2;
    let damaged = 0;
    // The 12 check states are immediately before the two stop bars.
    for (let state = states - 14; state < states - 2; state++) {
      const matrix = encode(text, { format: 'auspost' });
      const before = modules(matrix);
      for (let y = 0; y < matrix.height; y++) matrix.set(state * 2, y);
      if (modules(matrix) === before) continue;
      damaged++;
      assert.deepEqual(decode(toImageData(matrix, { scale: 2, margin: 8 }), { formats: ['auspost'] }), [], `${text} state ${state}`);
    }
    assert.ok(damaged > 0);
  }
});

/** Compile the TypeScript source in memory and import it. */
async function importTypeScript() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/ts/index.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    write: false,
    logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

test('IMb accepts only 0 to 4 as the second digit, in JavaScript and TypeScript', async () => {
  const typescript = await importTypeScript();
  const routes = ['', '01234', '012345678', '01234567891'];
  for (const [name, api] of [['JavaScript', { decode, encode, encodeIMB, EncodeError, toImageData }], ['TypeScript', typescript]]) {
    const writers = [
      api.encodeIMB,
      ...['imb', 'onecode', 'usps-onecode'].map((format) => (text) => api.encode(text, { format })),
    ];
    for (const route of routes) {
      for (let second = 0; second <= 9; second++) {
        for (const first of ['0', '9']) {
          const text = `${first}${second}000000000000000000${route}`;
          for (const write of writers) {
            if (second > 4) {
              assert.throws(() => write(text), (error) => error instanceof api.EncodeError
                && /digit 2 must be from 0 to 4/.test(error.message), `${name} ${text}`);
            } else {
              const image = api.toImageData(write(text), { scale: 2, margin: 8, barHeight: 48 });
              assert.deepEqual(api.decode(image, { formats: ['imb'] }), [{ format: 'imb', text, checkDigit: true }], `${name} ${text}`);
            }
          }
        }
      }
    }
    assert.throws(() => api.encode('15000000000000000000', { format: 'imb' }), api.EncodeError);
  }
});

test('IMb reads the routing code when the short value has the same check sequence', () => {
  for (const text of [
    '0123456709498765432197498',
    '01234567094987654321014830355',
    '0123456709498765432186447138155',
  ]) {
    assert.deepEqual(read(rendered(text, 'imb'), 'imb'), [text]);
  }
});

// The bar states of the check values 0 to 18: 0 tracker, 1 lower, 2 upper, 3 full.
const JAPAN_CHECK_GROUPS = [
  '300', '330', '312', '132', '321', '303', '123', '231', '213', '033',
  '030', '120', '102', '210', '012', '201', '021', '003', '333',
];

/** Read the bar states from the top and bottom rows of a bare symbol. */
function barStates(matrix) {
  let states = '';
  for (let x = 0; x < matrix.width; x += 2) {
    states += (matrix.get(x, 0) ? 2 : 0) + (matrix.get(x, matrix.height - 1) ? 1 : 0);
  }
  return states;
}

/** Draw a string of bar states with the geometry of the postal writer. */
function drawStates(states) {
  const scale = 2;
  const margin = 16;
  const width = (states.length * 2 - 1) * scale + margin * 2;
  const height = 8 * scale + margin * 2;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  [...states].forEach((state, index) => {
    if (state === ' ') return;
    const top = state === '2' || state === '3' ? 0 : 3;
    const bottom = state === '1' || state === '3' ? 8 : 5;
    for (let y = margin + top * scale; y < margin + bottom * scale; y++) {
      for (let x = margin + index * 2 * scale; x < margin + (index * 2 + 1) * scale; x++) {
        data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
    }
  });
  return { data, width, height };
}

test('Japan Post writes and reads each check value, in JavaScript and TypeScript', async () => {
  const typescript = await importTypeScript();
  const iife = await import('../bundle/sythos-barcode.iife-wrapper.js');
  const esm = await import('../bundle/sythos-barcode.esm.js');
  const apis = { JavaScript: { decode, encode, toImageData }, TypeScript: typescript, IIFE: iife, ESM: esm };
  // The digits add to 0 through 18, so the seven-digit payloads give all remainders.
  const payloads = ['1000007', '1000006'];
  for (let sum = 0; sum <= 18; sum++) payloads.push(`${Math.min(sum, 9)}${Math.max(sum - 9, 0)}00000`);
  // These payloads have no padding groups. The first one has the check value 0.
  payloads.push('99100000000000000000', '99200000000000000000');

  for (const [name, api] of Object.entries(apis)) {
    const seen = new Set();
    for (const text of payloads) {
      const sum = [...text].reduce((total, digit) => total + Number(digit), 0) + (20 - text.length) * 14;
      const check = JAPAN_CHECK_GROUPS.findIndex((_, value) => (sum + value) % 19 === 0);
      seen.add(check);
      const matrix = api.encode(text, { format: 'japanpost' });
      const states = barStates(matrix);
      const message = `${name} ${text}`;
      assert.equal(matrix.width, 133, message);
      assert.equal(states.length, 67, message);
      assert.equal(states.slice(0, 2), '31', message);
      assert.equal(states.slice(62, 65), JAPAN_CHECK_GROUPS[check], message);
      assert.equal(states.slice(65), '13', message);
      const image = api.toImageData(matrix, { scale: 4, margin: 12 });
      for (const format of ['japanpost', 'japan-post']) {
        assert.deepEqual(
          api.decode(image, { formats: [format], binarizer: 'global' }),
          [{ format: 'japanpost', text, checkDigit: true }],
          message,
        );
      }
    }
    assert.equal(seen.size, 19, name);
  }
});

test('Japan Post rejects a wrong check group and damaged bars, in JavaScript and TypeScript', async () => {
  const typescript = await importTypeScript();
  for (const [name, api] of [['JavaScript', { decode, encode }], ['TypeScript', typescript]]) {
    const readStates = (states) => api.decode(drawStates(states), { formats: ['japanpost'], binarizer: 'global' })
      .map((result) => result.text);
    // The check values are 0 and 1.
    for (const text of ['1000007', '1000006']) {
      const states = barStates(api.encode(text, { format: 'japanpost' }));
      const body = states.slice(0, 62);
      const check = states.slice(62, 65);
      assert.deepEqual(readStates(states), [text], `${name} ${text}`);
      for (const group of JAPAN_CHECK_GROUPS) {
        if (group !== check) assert.deepEqual(readStates(`${body}${group}13`), [], `${name} ${text} check ${group}`);
      }
      // The start pattern is not a check group.
      assert.deepEqual(readStates(`${body}3113`), [], `${name} ${text} short check group`);
      for (let index = 0; index < states.length; index++) {
        // Remove the bar and keep its space, then remove the space too.
        for (const space of [' ', '']) {
          const missing = states.slice(0, index) + space + states.slice(index + 1);
          assert.deepEqual(readStates(missing), [], `${name} ${text} missing bar ${index}`);
        }
      }
      for (const index of [0, 1, 65, 66]) {
        for (const state of '0123') {
          if (state === states[index]) continue;
          const damaged = states.slice(0, index) + state + states.slice(index + 1);
          assert.deepEqual(readStates(damaged), [], `${name} ${text} guard ${index} ${state}`);
        }
      }
    }
  }
});

test('postal camera reads require quiet zones and reject damaged symbols', () => {
  const text = '12345';
  const clean = rendered(text, 'postnet');
  assert.equal(decode(clean, { formats: ['postnet'], profile: 'camera' })[0].text, text);
  const noQuiet = toImageData(encode(text, { format: 'postnet' }), { scale: 2, margin: 0 });
  assert.deepEqual(decode(noQuiet, { formats: ['postnet'], profile: 'camera' }), []);

  const damaged = { ...clean, data: new Uint8ClampedArray(clean.data) };
  // Remove one complete bar, not just an arbitrary pixel that might land in
  // the white gap or leave the structural projection unchanged.
  const damagedX = 8 * 2 + 2 * 2;
  for (const x of [damagedX, damagedX + 1]) {
    for (let y = 0; y < damaged.height; y++) {
      const pixel = (y * damaged.width + x) * 4;
      damaged.data[pixel] = 255;
      damaged.data[pixel + 1] = 255;
      damaged.data[pixel + 2] = 255;
    }
  }
  assert.deepEqual(decode(damaged, { formats: ['postnet'], binarizer: 'global' }), []);
});

test('all seven postal formats are advertised as readable and writable', () => {
  const entries = listFormats().filter(({ id }) => ['postnet', 'planet', 'rm4scc', 'kix', 'auspost', 'japanpost', 'imb'].includes(id));
  assert.equal(entries.length, 7);
  assert.ok(entries.every((entry) => entry.canWrite && entry.canRead && entry.kind === '1D'));
});

// One case for each of the seven formats. The bar width is 2 pixels, the light
// margin is 16 pixels and the quiet zone is 4 pixels.
const formats = cases.slice(0, 7);
const PAD = 48;
const TOP = 16;

/** Copy the symbol to a larger canvas and paint [x, y, width, height] rectangles. */
function scene(source, paint = () => [], value = 0) {
  const width = source.width + PAD * 2;
  const height = source.height + TOP * 2;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < source.height; y++) {
    data.set(source.data.subarray(y * source.width * 4, (y + 1) * source.width * 4), ((y + TOP) * width + PAD) * 4);
  }
  const symbol = { left: PAD + 16, right: PAD + source.width - 16, top: TOP + 16, bottom: TOP + source.height - 16 };
  for (const [x0, y0, w, h] of paint({ ...symbol, width, height })) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return { data, width, height };
}

function read(image, format, profile) {
  return decode(image, { formats: [format], binarizer: 'global', profile }).map((result) => result.text);
}

test('every postal format ignores dark clutter outside its quiet zones', () => {
  const left = ({ left: x, top }) => [[0, top + 10, 20, 30], [30, top, 2, 2], [x - 6, top + 10, 1, 1]];
  const right = ({ right: x, top, width }) => [[width - 20, top + 10, 20, 30], [width - 32, top, 2, 2], [x + 5, top + 10, 1, 1]];
  const clutter = {
    left,
    right,
    both: (s) => [...left(s), ...right(s)],
    edges: ({ width, height }) => [[0, 0, 2, height], [width - 2, 0, 2, height]],
    aboveAndBelow: ({ left: x, height }) => [[x, 0, 40, 10], [x + 10, height - 10, 40, 10]],
  };
  for (const [format, text] of formats) {
    for (const [name, paint] of Object.entries(clutter)) {
      const image = scene(rendered(text, format), paint);
      for (const profile of [undefined, 'camera']) {
        assert.deepEqual(read(image, format, profile), [text], `${format} ${name} ${profile}`);
      }
    }
  }
});

test('every postal camera read rejects dark pixels inside a quiet zone', () => {
  // A one-pixel gap is less than the two-module quiet zone.
  const invalid = [
    ({ left, top }) => [[left - 12, top, 11, 48]],
    ({ right, top }) => [[right + 1, top, 11, 48]],
    ({ left, top }) => [[left - 3, top + 10, 1, 1]],
    ({ right, top }) => [[right + 2, top + 10, 1, 1]],
  ];
  for (const [format, text] of formats) {
    for (const paint of invalid) {
      assert.deepEqual(read(scene(rendered(text, format), paint), format, 'camera'), [], `${format} ${paint}`);
    }
  }
});

test('every postal format rejects a clipped symbol', () => {
  for (const [format, text] of formats) {
    const source = scene(rendered(text, format));
    // Remove the first two bars, then the quiet zone too.
    const clippedBars = scene(rendered(text, format), ({ left, top }) => [[left, top, 8, 48]], 255);
    // KIX has no guard bars or check digit, so a shorter KIX symbol stays valid.
    if (format !== 'kix') assert.deepEqual(read(clippedBars, format), [], format);
    const start = PAD + 16;
    const width = source.width - start;
    const data = new Uint8ClampedArray(width * source.height * 4);
    for (let y = 0; y < source.height; y++) {
      const row = y * source.width * 4;
      data.set(source.data.subarray(row + start * 4, row + source.width * 4), y * width * 4);
    }
    assert.deepEqual(read({ data, width, height: source.height }, format, 'camera'), [], format);
  }
});

test('a damaged KIX symbol does not decode as a shorter fragment', () => {
  // Remove one to three bars after the second character.
  for (const count of [1, 2, 3]) {
    const image = scene(rendered('123ABC', 'kix'), ({ left, top }) => [[left + 32, top, count * 4, 48]], 255);
    assert.deepEqual(read(image, 'kix'), [], `${count} bars`);
  }
});

test('postal reader returns each separate symbol in one image', () => {
  const first = rendered('12345', 'postnet');
  const second = rendered('54321', 'postnet');
  const width = first.width + second.width;
  const data = new Uint8ClampedArray(width * first.height * 4);
  for (let y = 0; y < first.height; y++) {
    data.set(first.data.subarray(y * first.width * 4, (y + 1) * first.width * 4), y * width * 4);
    data.set(second.data.subarray(y * second.width * 4, (y + 1) * second.width * 4), (y * width + first.width) * 4);
  }
  assert.deepEqual(read({ data, width, height: first.height }, 'postnet'), ['12345', '54321']);
});

test('every postal format reads bars that a horizontal scratch breaks', () => {
  // The bars are 16 pixels high. Each scratch is taller than a bar is wide.
  // The scratches keep both ends of each bar.
  for (const [format, text] of formats) {
    for (const height of [3, 4]) {
      for (const top of [1, 16 - height - 1]) {
        const image = scene(rendered(text, format), ({ top: y, width }) => [[0, y + top, width, height]], 255);
        for (const profile of [undefined, 'camera']) {
          assert.deepEqual(read(image, format, profile), [text], `${format} ${top} ${height} ${profile}`);
        }
      }
    }
  }
});

test('postal reader keeps symbols separate when one is above the other', () => {
  const first = encode('12345', { format: 'postnet' });
  const second = encode('54321', { format: 'postnet' });
  const options = { scale: 2, margin: 2 };
  const images = [toImageData(first, options), toImageData(second, options)];
  const data = new Uint8ClampedArray(images[0].data.length + images[1].data.length);
  data.set(images[0].data);
  data.set(images[1].data, images[0].data.length);
  const image = { data, width: images[0].width, height: images[0].height + images[1].height };
  assert.deepEqual(read(image, 'postnet').sort(), ['12345', '54321']);
});

/**
 * Draw one pixel for each module column and five pixel rows. The tracker rows
 * of a four-state symbol then occupy one pixel.
 */
function lowResolution(text, format) {
  const matrix = encode(text, { format });
  const margin = 4;
  const rows = 5;
  const width = matrix.width + margin * 2;
  const height = rows + margin * 2;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < rows; y++) {
    const source = Math.floor(((y + 0.5) * matrix.height) / rows);
    for (let x = 0; x < matrix.width; x++) {
      if (matrix.get(x, source)) data.fill(0, ((y + margin) * width + x + margin) * 4, ((y + margin) * width + x + margin) * 4 + 3);
    }
  }
  return { data, width, height };
}

test('postal reader keeps tracker bars that are one pixel', () => {
  for (const [format, text] of formats.filter(([id]) => ['rm4scc', 'kix', 'auspost', 'imb'].includes(id))) {
    for (const profile of [undefined, 'camera']) {
      assert.deepEqual(read(lowResolution(text, format), format, profile), [text], `${format} ${profile}`);
    }
  }
});
