/*!
 * Sythos Barcode Suite — CI toolchain baseline check
 *
 * MIT License
 * Copyright (c) 2026 Sythos
 * SPDX-License-Identifier: MIT
 */

const SECTION_HEADING = '## CI toolchain baseline';

function readTable(page) {
  const start = page.indexOf(SECTION_HEADING);
  if (start === -1) return new Map();
  const section = page.slice(start + SECTION_HEADING.length).split(/^## /mu, 1)[0];
  const rows = section
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) => line.split('|').map((cell) => cell.trim()));
  return new Map(rows.map((cells) => [cells[1], cells[2]]));
}

function workflowValues(workflows, key) {
  const pattern = new RegExp(`^\\s*${key}:\\s*['"]?([^'"\\s#]+)`, 'gmu');
  return Object.entries(workflows).flatMap(([name, text]) =>
    [...text.matchAll(pattern)].map((match) => [`.github/workflows/${name}`, match[1]]));
}

function pinnedVersion(requirements, name) {
  return requirements.match(new RegExp(`^${name}==([^\\s\\\\;#]+)`, 'mu'))?.[1];
}

/**
 * Compare the toolchain table of the release verification page with its sources.
 *
 * @param {object} sources
 * @param {string} sources.page Markdown of docs/release-verification.md.
 * @param {object} sources.packageJson Parsed package.json.
 * @param {object} sources.packageLock Parsed package-lock.json.
 * @param {Record<string, string>} sources.workflows Workflow text by file name.
 * @param {string} sources.requirements Text of docs/requirements.txt.
 * @param {string} sources.requirementsLock Text of docs/requirements.lock.
 * @returns {string[]} One message for each difference.
 */
export function findToolchainDrift({
  page,
  packageJson,
  packageLock,
  workflows,
  requirements,
  requirementsLock,
}) {
  const major = (version) => version?.match(/\d+/u)?.[0];
  const pins = (name) => [
    ['docs/requirements.txt', pinnedVersion(requirements, name)],
    ['docs/requirements.lock', pinnedVersion(requirementsLock, name)],
  ];
  const expected = {
    'Node.js': [
      ['package.json engines.node', major(packageJson.engines?.node)],
      ...workflowValues(workflows, 'node-version').map(([source, value]) => [source, major(value)]),
    ],
    Python: workflowValues(workflows, 'python-version'),
    MkDocs: pins('mkdocs'),
    'Material for MkDocs': pins('mkdocs-material'),
    TypeScript: [
      ['package.json', packageJson.devDependencies?.typescript],
      ['package-lock.json', packageLock.packages?.['node_modules/typescript']?.version],
    ],
  };

  const table = readTable(page);
  const failures = [];
  for (const component of table.keys()) {
    if (!Object.hasOwn(expected, component)) {
      failures.push(`toolchain table row ${component} has no source check`);
    }
  }
  for (const [component, sources] of Object.entries(expected)) {
    const baseline = table.get(component);
    if (baseline === undefined) {
      failures.push(`toolchain table is missing ${component}`);
      continue;
    }
    if (sources.length === 0) failures.push(`${component} has no version source`);
    for (const [source, version] of sources) {
      if (version !== baseline) {
        failures.push(
          `toolchain table shows ${component} ${baseline}, but ${source} shows ${version ?? 'no version'}`,
        );
      }
    }
  }
  return failures;
}
