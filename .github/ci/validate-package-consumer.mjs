/*!
 * Sythos Barcode Suite — packed package consumer validator
 *
 * MIT License
 *
 * Copyright (c) 2026 Sythos
 *
 * SPDX-License-Identifier: MIT
 *
 * Original work. No code from any other barcode implementation.
 */

// This script packs the package, installs the tarball in a temporary project
// and checks the exports from a JavaScript consumer and a TypeScript consumer.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const packageJson = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));
const packageName = packageJson.name;
const TSC = join(repositoryRoot, 'node_modules', 'typescript', 'bin', 'tsc');

const ALLOWED_DIRECTORIES = ['src/', 'bundle/', 'examples/', 'licenses/'];
const ALLOWED_FILES = new Set([
  'package.json',
  'LICENSE',
  'NOTICE.md',
  'README.md',
  'AI_USAGE.md',
  'llms.txt',
]);

function fail(message) {
  console.error(`Package consumer validation failed: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) {
    process.stderr.write(`${result.stdout || ''}${result.stderr || ''}`);
    fail(`command failed: ${command} ${args.join(' ')}`);
  }
  return result.stdout;
}

if (!existsSync(TSC)) fail('the development dependency "typescript" is not installed');

const workDirectory = mkdtempSync(join(tmpdir(), 'sythos-consumer-'));
try {
  // 1. Pack the package and check the file list.
  const packDirectory = join(workDirectory, 'pack');
  mkdirSync(packDirectory);
  const packOutput = run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packDirectory], {
    cwd: repositoryRoot,
  });
  const packInfo = JSON.parse(packOutput)[0];
  for (const file of packInfo.files) {
    const path = file.path;
    const allowed = ALLOWED_FILES.has(path) || ALLOWED_DIRECTORIES.some((directory) => path.startsWith(directory));
    if (!allowed) fail(`the package contains a file that is not a release file: ${path}`);
  }

  // 2. Install the tarball in a temporary consumer project.
  const consumerRoot = join(workDirectory, 'consumer');
  const installRoot = join(consumerRoot, 'node_modules', ...packageName.split('/'));
  mkdirSync(installRoot, { recursive: true });
  writeFileSync(join(consumerRoot, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
  run('tar', ['-xzf', join(packDirectory, packInfo.filename), '-C', installRoot, '--strip-components=1']);

  const subpaths = Object.keys(packageJson.exports).filter((key) => key !== './package.json');
  const specifiers = subpaths.map((key) => (key === '.' ? packageName : `${packageName}/${key.slice(2)}`));

  // 3. JavaScript consumer: import the root and every subpath.
  const jsConsumer = `
import { createRequire } from 'node:module';
const specifiers = ${JSON.stringify(specifiers.filter((specifier) => specifier !== `${packageName}/package.json`))};
for (const specifier of specifiers) {
  const loaded = await import(specifier);
  if (Object.keys(loaded).length === 0) throw new Error('no exports from ' + specifier);
}
const root = await import(${JSON.stringify(packageName)});
for (const name of ['encode', 'decode', 'listFormats', 'toImageData']) {
  if (typeof root[name] !== 'function') throw new Error('missing export: ' + name);
}
const matrix = root.encode('consumer smoke', { format: 'qr' });
const image = root.toImageData(matrix, { scale: 3, quiet: 2 });
const results = root.decode(image, { formats: ['qr'], binarizer: 'global' });
if (!results.some((result) => result.text === 'consumer smoke')) throw new Error('round trip failed');
const bundle = await import(${JSON.stringify(`${packageName}/bundle`)});
const { default: bundleDefault, encode, decode, toImageData, encodePostBarC10 } = bundle;
for (const name of Object.keys(root)) {
  if (!(name in bundle)) throw new Error('missing bundle export: ' + name);
  if (bundleDefault[name] !== bundle[name]) throw new Error('default export differs: ' + name);
}
const postBar = encodePostBarC10({ postalCode: 'K1S5B6', machineId: '3101' });
const structured = decode(toImageData(postBar, { scale: 4, quiet: 4 }), { formats: ['postbarc10'] });
if (structured[0]?.postalCode !== 'K1S5B6' || 'text' in structured[0]) throw new Error('structured decode failed');
if (typeof encode !== 'function') throw new Error('bundle API missing');
const iife = await import(${JSON.stringify(`${packageName}/bundle/iife`)});
if (iife.default !== globalThis.SythosBarcode) throw new Error('the IIFE default export is not the global');
for (const name of Object.keys(root)) {
  if (typeof iife[name] !== typeof root[name]) throw new Error('missing IIFE export: ' + name);
  if (iife[name] !== globalThis.SythosBarcode[name]) throw new Error('IIFE export differs from the global: ' + name);
}
const manifest = createRequire(import.meta.url)(${JSON.stringify(`${packageName}/package.json`)});
if (manifest.name !== ${JSON.stringify(packageName)}) throw new Error('package.json export is wrong');
`;
  writeFileSync(join(consumerRoot, 'consumer.mjs'), jsConsumer);
  run(process.execPath, ['consumer.mjs'], { cwd: consumerRoot });

  // Import and call the PostBar and DX Film Edge functions by name.
  // The same source runs as JavaScript and compiles as TypeScript.
  const namedConsumers = [packageName, `${packageName}/oned`].map((specifier, index) => {
    const source = `
import {
  encodePostBarC10, encodePostBarD22, encodePostBarG12, decodePostBar,
  encodeDXFilmEdge, decodeDXFilmEdge, decodeDXFilmEdgeMatrix,
} from ${JSON.stringify(specifier)};

const postBarSymbols = [
  encodePostBarC10({ postalCode: 'K1S5B6', machineId: '2010' }),
  encodePostBarD22({ postalCode: 'K1S5B6', addressLocator: 'A1B2', customerInfo: 'HELLO WORLD' }),
  encodePostBarG12({ countryCode: '180', postalCode: '91266   ' }),
];
for (const symbol of postBarSymbols) {
  if (decodePostBar(symbol).length !== 1) throw new Error('PostBar round trip failed');
}
const film = encodeDXFilmEdge({ productCode: 79, generation: 7 });
if (decodeDXFilmEdge(film.scale(3))[0]?.productCode !== 79) throw new Error('DX Film Edge round trip failed');
if (decodeDXFilmEdgeMatrix(film)?.generation !== 7) throw new Error('DX Film Edge matrix round trip failed');
`;
    writeFileSync(join(consumerRoot, `named${index}.mjs`), source);
    writeFileSync(join(consumerRoot, `named${index}.ts`), source);
    run(process.execPath, [`named${index}.mjs`], { cwd: consumerRoot });
    return `named${index}.ts`;
  });

  // Collect the runtime export names of each entry point.
  const surfaceScript = `
const surface = {};
for (const specifier of ${JSON.stringify(jsSpecifiers)}) {
  if (specifier.endsWith('/package.json')) continue;
  surface[specifier] = Object.keys(await import(specifier));
}
process.stdout.write(JSON.stringify(surface));
`;
  writeFileSync(join(consumerRoot, 'surface.mjs'), surfaceScript);
  const surface = JSON.parse(run(process.execPath, ['surface.mjs'], { cwd: consumerRoot }));

  // 4. TypeScript consumer: import the root and every subpath.
  const tsImports = specifiers
    .map((specifier, index) => `import * as module${index} from ${JSON.stringify(specifier)};\nvoid module${index};`)
    .join('\n');
  // The declared value names must be equal to the runtime export names.
  // The named import fails for a runtime name without a declaration.
  // The empty record fails for a declaration without a runtime export.
  const tsSurface = specifiers
    .map((specifier, index) => {
      const names = surface[specifier];
      if (!names) return '';
      const imports = names.map((name) => `${name} as runtime${index}_${name}`).join(', ');
      const union = names.map((name) => JSON.stringify(name)).join(' | ');
      return `import { ${imports} } from ${JSON.stringify(specifier)};
const declared${index}: Record<Exclude<keyof typeof module${index}, ${union}>, never> = {};
void declared${index};`;
    })
    .join('\n');
  const tsConsumer = `${tsImports}
${tsSurface}
import { decode, encode, listFormats } from ${JSON.stringify(packageName)};
import type { DecodeResult } from ${JSON.stringify(packageName)};

declare const image: { data: Uint8ClampedArray; width: number; height: number };

const results: DecodeResult[] = decode(image);
const formats: unknown[] = listFormats();
void results;
void formats;
void encode;
`;
  writeFileSync(join(consumerRoot, 'consumer.ts'), tsConsumer);

  // The declarations must list the same value exports as the runtime module.
  // A missing name or an additional name in the object literal is a type error.
  const exportChecks = [packageName, `${packageName}/bundle`, `${packageName}/bundle/iife`].map((specifier, index) => {
    const listNames = `console.log(JSON.stringify(Object.keys(await import(${JSON.stringify(specifier)}))));`;
    const names = JSON.parse(run(process.execPath, ['--input-type=module', '-e', listNames], { cwd: consumerRoot }));
    const file = `exports${index}.ts`;
    writeFileSync(join(consumerRoot, file), `import * as api from ${JSON.stringify(specifier)};
export const names: Record<keyof typeof api, true> = {
${names.map((name) => `  ${JSON.stringify(name)}: true,`).join('\n')}
};
`);
    return file;
  });

  // Default import, named imports and structured results from the bundle path.
  writeFileSync(join(consumerRoot, 'bundle-consumer.ts'), `
import bundle, { decode, decodeStrict, encodePostBarC10, encodeMaxiCode } from ${JSON.stringify(`${packageName}/bundle`)};
import type { DecodeResult, PostBarDecodeResult } from ${JSON.stringify(`${packageName}/bundle`)};

declare const image: { data: Uint8ClampedArray; width: number; height: number };

const results: DecodeResult[] = bundle.decode(image);
const first: DecodeResult = decodeStrict(image);
const postalCode: string | undefined = first.postalCode;
const productCode: number | undefined = decode(image)[0]?.productCode;
// @ts-expect-error text is optional
const text: string = first.text;
declare const postBar: PostBarDecodeResult;
void [results, postalCode, productCode, text, postBar, encodePostBarC10, encodeMaxiCode, bundle.encode];
`);

  // A page that loads the script with a <script> tag uses the global only.
  writeFileSync(join(consumerRoot, 'global-consumer.ts'), `/// <reference types="${packageName}/bundle/iife" />
const matrix = SythosBarcode.encode('global consumer', { format: 'qr' });
void [matrix, globalThis.SythosBarcode.VERSION];
// @ts-expect-error the global has no such member
void SythosBarcode.missingMember;
`);

  run(process.execPath, [
    TSC,
    '--ignoreConfig',
    '--noEmit',
    '--strict',
    '--skipLibCheck', 'false',
    '--module', 'nodenext',
    '--moduleResolution', 'nodenext',
    '--target', 'es2022',
    'consumer.ts',
    ...namedConsumers,
    'bundle-consumer.ts',
    'global-consumer.ts',
    ...exportChecks,
  ], { cwd: consumerRoot });

  // 5. Production browser bundles keep the global setup of the IIFE path.
  const browserEntries = {
    'side-effect': `import ${JSON.stringify(`${packageName}/bundle/iife`)};\n`,
    named: `import { VERSION } from ${JSON.stringify(`${packageName}/bundle/iife`)};\nglobalThis.importedVersion = VERSION;\n`,
  };
  for (const [name, source] of Object.entries(browserEntries)) {
    writeFileSync(join(consumerRoot, `${name}.js`), source);
    const built = await build({
      absWorkingDir: consumerRoot,
      entryPoints: [`${name}.js`],
      bundle: true,
      minify: true,
      treeShaking: true,
      platform: 'browser',
      format: 'iife',
      write: false,
      logLevel: 'silent',
    });
    const page = {};
    runInNewContext(built.outputFiles[0].text, page);
    if (page.SythosBarcode?.VERSION !== packageJson.version) fail(`the ${name} browser bundle lost the global`);
    if (name === 'named' && page.importedVersion !== packageJson.version) fail('the named browser import is missing');
  }

  console.log(`Packed package consumer checks passed: ${packInfo.files.length} files, ${specifiers.length} entry points.`);
} finally {
  rmSync(workDirectory, { recursive: true, force: true });
}
