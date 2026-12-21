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
  // The IIFE bundle is a browser script, so it is only checked for existence.
  const jsSpecifiers = specifiers.filter((specifier) => !specifier.endsWith('/bundle/iife'));
  const jsConsumer = `
import { createRequire } from 'node:module';
const specifiers = ${JSON.stringify(jsSpecifiers)};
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
if (typeof bundle.encode !== 'function' || typeof bundle.decode !== 'function') throw new Error('bundle API missing');
const manifest = createRequire(import.meta.url)(${JSON.stringify(`${packageName}/package.json`)});
if (manifest.name !== ${JSON.stringify(packageName)}) throw new Error('package.json export is wrong');
`;
  writeFileSync(join(consumerRoot, 'consumer.mjs'), jsConsumer);
  run(process.execPath, ['consumer.mjs'], { cwd: consumerRoot });

  // 4. TypeScript consumer: import the root and every subpath.
  const tsImports = specifiers
    .map((specifier, index) => `import * as module${index} from ${JSON.stringify(specifier)};\nvoid module${index};`)
    .join('\n');
  const tsConsumer = `${tsImports}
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
  run(process.execPath, [
    TSC,
    '--ignoreConfig',
    '--noEmit',
    '--strict',
    '--skipLibCheck', 'false',
    '--module', 'nodenext',
    '--moduleResolution', 'nodenext',
    '--target', 'es2022',
    '--types', '',
    'consumer.ts',
  ], { cwd: consumerRoot });

  console.log(`Packed package consumer checks passed: ${packInfo.files.length} files, ${specifiers.length} entry points.`);
} finally {
  rmSync(workDirectory, { recursive: true, force: true });
}
