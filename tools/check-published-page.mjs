/*!
 * Sythos Barcode Suite — published documentation check
 *
 * MIT License
 * Copyright (c) 2026 Sythos
 * SPDX-License-Identifier: MIT
 */

import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { findPublishedDrift } from './toolchain-baseline.mjs';

// The Pages CDN can serve the previous page for a short time after a deployment.
const ATTEMPTS = 10;
const RETRY_DELAY_MS = 30_000;

const site = process.argv[2];
if (!site) {
  console.error('Usage: node tools/check-published-page.mjs <site directory or URL>');
  process.exit(1);
}

const page = await readFile(new URL('../docs/release-verification.md', import.meta.url), 'utf8');
const remote = /^https?:\/\//u.test(site);
const base = site.replace(/\/*$/u, '/');
const target = remote
  ? new URL('release-verification/', base).href
  : `${base}release-verification/index.html`;

async function readPublishedPage() {
  if (!remote) return readFile(target, 'utf8');
  const response = await fetch(target, { signal: AbortSignal.timeout(RETRY_DELAY_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

let failures = [];
for (let attempt = 1; attempt <= (remote ? ATTEMPTS : 1); attempt += 1) {
  if (attempt > 1) await delay(RETRY_DELAY_MS);
  try {
    failures = findPublishedDrift({ page, html: await readPublishedPage() });
  } catch (error) {
    failures = [`cannot read ${target}: ${error.message}`];
  }
  if (failures.length === 0) break;
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`Published toolchain table matches the source: ${target}`);
