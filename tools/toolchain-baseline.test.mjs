import assert from 'node:assert/strict';
import test from 'node:test';

import { findPublishedDrift, findToolchainDrift } from './toolchain-baseline.mjs';

function sources(overrides = {}) {
  return {
    page: [
      '## CI toolchain baseline',
      '',
      '| Component | Baseline | Why it is pinned |',
      '| --- | --- | --- |',
      '| Node.js | 24 | Runtime. |',
      '| Python | 3.14 | Documentation. |',
      '| MkDocs | 1.6.1 | Documentation. |',
      '| Material for MkDocs | 9.7.7 | Theme. |',
      '| TypeScript | 7.1.2 | Development. |',
      '',
      '## Next section',
    ].join('\n'),
    packageJson: { engines: { node: '>=24' }, devDependencies: { typescript: '7.1.2' } },
    packageLock: { packages: { 'node_modules/typescript': { version: '7.1.2' } } },
    workflows: {
      'quality.yml': '          node-version: 24\n',
      'wiki.yml': "          node-version: '24.x'\n",
      'docs.yml': "          python-version: '3.14'\n",
    },
    requirements: 'mkdocs==1.6.1\nmkdocs-material==9.7.7\n',
    requirementsLock: 'mkdocs==1.6.1 \\\nmkdocs-material==9.7.7 \\\n',
    ...overrides,
  };
}

test('accepts a table that matches every source', () => {
  assert.deepEqual(findToolchainDrift(sources()), []);
});

test('reports each source that differs from the table', () => {
  const failures = findToolchainDrift(sources({
    packageJson: { engines: { node: '>=26' }, devDependencies: { typescript: '7.2.0' } },
    workflows: {
      'quality.yml': '          node-version: 26\n',
      'docs.yml': "          python-version: '3.15'\n",
    },
    requirementsLock: 'mkdocs==1.6.2 \\\nmkdocs-material==9.7.8 \\\n',
  }));

  assert.equal(failures.length, 6);
  for (const source of ['engines.node', 'quality.yml', 'docs.yml', 'requirements.lock', 'package.json']) {
    assert.ok(failures.some((failure) => failure.includes(source)), source);
  }
});

test('reports missing rows, unknown rows and missing sources', () => {
  const { page } = sources();
  const failures = findToolchainDrift(sources({
    page: page.replace('| Python |', '| Ruby |'),
    requirements: '',
  }));

  assert.ok(failures.includes('toolchain table row Ruby has no source check'));
  assert.ok(failures.includes('toolchain table is missing Python'));
  assert.ok(failures.some((failure) => failure.includes('requirements.txt shows no version')));
});

function publishedHtml(typescript) {
  const rows = [
    ['Node.js', '24'],
    ['Python', '3.14'],
    ['MkDocs', '1.6.1'],
    ['Material for MkDocs', '9.7.7'],
    ['TypeScript', typescript],
  ].map(([component, baseline]) => `<tr>\n<td>${component}</td>\n<td>${baseline}</td>\n<td>Why.</td>\n</tr>`);
  return [
    '<h2 id="ci-toolchain-baseline">CI toolchain baseline<a class="headerlink">&para;</a></h2>',
    '<table>\n<thead>\n<tr>\n<th>Component</th>\n<th>Baseline</th>\n</tr>\n</thead>',
    `<tbody>\n${rows.join('\n')}\n</tbody>\n</table>`,
    '<h2 id="next-section">Next section</h2>',
  ].join('\n');
}

test('accepts a published page that matches the source table', () => {
  const { page } = sources();
  assert.deepEqual(findPublishedDrift({ page, html: publishedHtml('7.1.2') }), []);
});

test('reports a stale or incomplete published page', () => {
  const { page } = sources();

  assert.deepEqual(findPublishedDrift({ page, html: publishedHtml('7.0.2') }), [
    'published page shows TypeScript 7.0.2, but the source shows 7.1.2',
  ]);
  assert.equal(findPublishedDrift({ page, html: '<h1>Not found</h1>' }).length, 5);
  assert.deepEqual(findPublishedDrift({ page: '', html: publishedHtml('7.1.2') }), [
    'the source page has no toolchain table',
  ]);
});
