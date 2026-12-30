import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { findOtherConfigurations, findRecord } from './check-code-scanning-record.mjs';
import { validateWorkflowText } from './validate-attestations.mjs';

const read = (name) => readFileSync(new URL(`../workflows/${name}`, import.meta.url), 'utf8')
  .replace(/\r\n?/gu, '\n');

const gate = read('osv-scanner.yml');
const codeScanning = read('osv-code-scanning.yml');
const [scanJob, uploadJob] = codeScanning.split('\n  upload:\n');

const downloadStep = (text) => text.match(/- name: Download and verify OSV-Scanner\n[\s\S]*?--version\n/u)?.[0];

test('both OSV workflows download and verify the same scanner', () => {
  assert.ok(downloadStep(gate)?.includes('sha256sum --check --strict'));
  assert.equal(downloadStep(codeScanning), downloadStep(gate));
});

test('the OSV scan keeps its triggers and read-only access', () => {
  for (const trigger of ['push:', 'pull_request:', 'schedule:', 'workflow_dispatch:']) {
    assert.ok(gate.includes(`\n  ${trigger}`), trigger);
  }
  assert.doesNotMatch(gate, /:\s*write\b/u);
  assert.deepEqual(validateWorkflowText('osv-scanner.yml', gate).errors, []);
});

test('only the upload job can write security events', () => {
  assert.doesNotMatch(codeScanning, /\n {2}pull_request(?:_target)?:/u);
  assert.doesNotMatch(scanJob, /:\s*write\b/u);
  assert.deepEqual(uploadJob.match(/\S+:\s*write\b/gu), ['security-events: write']);
});

const configurationKeys = [
  '.github/workflows/osv-scanner.yml:osv-scan',
  '.github/workflows/osv-code-scanning.yml:upload',
];

test('the report goes to each existing code scanning configuration', () => {
  assert.match(scanJob, /--format=sarif/u);
  assert.match(uploadJob, /\n {4}if: \$\{\{ !cancelled\(\) \}\}\n/u);
  const matrix = uploadJob.match(/\n {8}analysis-key:\n((?: {10}- .+\n)+)/u)?.[1];
  assert.deepEqual(matrix?.trim().split(/\n/u).map((line) => line.trim().slice(2)), configurationKeys);
  assert.match(uploadJob, /\n {6}fail-fast: false\n/u);
  assert.match(uploadJob, /category: \.github\/workflows\/osv-scanner\.yml:osv-scan\n {10}matrix: 'null'\n/u);
  assert.match(uploadJob, /CODEQL_ACTION_ANALYSIS_KEY: \$\{\{ matrix\.analysis-key \}\}\n/u);
  assert.ok(uploadJob.includes(
    `KNOWN_ANALYSIS_KEYS: >-\n${configurationKeys.map((key) => `            ${key}\n`).join('')}`,
  ));
});

const expected = {
  commit: 'a'.repeat(40),
  ref: 'refs/heads/main',
  category: '.github/workflows/osv-scanner.yml:osv-scan',
  analysisKey: '.github/workflows/osv-scanner.yml:osv-scan',
};
const analysis = {
  commit_sha: expected.commit,
  ref: expected.ref,
  category: expected.category,
  analysis_key: expected.analysisKey,
};

test('the record check accepts only the current commit, ref and configuration', () => {
  assert.equal(findRecord([analysis], expected), analysis);
  assert.ok(findRecord([{ ...analysis, category: `${expected.category}/` }], expected));
  for (const change of [
    { commit_sha: 'b'.repeat(40) },
    { ref: 'refs/heads/other' },
    { category: '.github/workflows/osv-code-scanning.yml:upload' },
    { analysis_key: '.github/workflows/osv-code-scanning.yml:upload' },
  ]) {
    assert.equal(findRecord([{ ...analysis, ...change }], expected), undefined);
  }
  assert.equal(findRecord([], expected), undefined);
});

test('the record check fails when code scanning has no record', () => {
  const run = (analyses) => spawnSync(
    process.execPath,
    [fileURLToPath(new URL('check-code-scanning-record.mjs', import.meta.url))],
    {
      input: JSON.stringify(analyses),
      env: {
        GITHUB_SHA: expected.commit,
        GITHUB_REF: expected.ref,
        CATEGORY: expected.category,
        ANALYSIS_KEY: expected.analysisKey,
      },
    },
  ).status;
  assert.equal(run([analysis]), 0);
  assert.equal(run([]), 1);
});

const current = { ...analysis, tool: { name: 'scanner' } };
const oldKey = { ...current, analysis_key: '.github/workflows/osv-code-scanning.yml:upload' };
const oldKeyText = `analysis key ${oldKey.analysis_key}, category ${expected.category}`;

test('the report names each other configuration of the same tool once', () => {
  assert.deepEqual(findOtherConfigurations([current, oldKey, oldKey], expected), [oldKeyText]);
  assert.deepEqual(findOtherConfigurations([
    current,
    { ...current, commit_sha: 'b'.repeat(40), category: `${expected.category}/` },
    { ...oldKey, ref: 'refs/heads/other' },
    { ...oldKey, tool: { name: 'other-tool' } },
  ], expected), []);
  assert.deepEqual(
    findOtherConfigurations([current, oldKey], { ...expected, knownKeys: configurationKeys }),
    [],
  );
});

test('the report warns about another configuration and does not fail', () => {
  const run = (pages, env = {}) => spawnSync(
    process.execPath,
    [fileURLToPath(new URL('check-code-scanning-record.mjs', import.meta.url)), '--others'],
    {
      input: JSON.stringify(pages),
      encoding: 'utf8',
      env: {
        GITHUB_REF: expected.ref,
        CATEGORY: expected.category,
        ANALYSIS_KEY: expected.analysisKey,
        ...env,
      },
    },
  );
  const found = run([[current], [oldKey]]);
  assert.equal(found.status, 0);
  assert.ok(found.stdout.includes(`::warning title=Other code scanning configuration::${oldKeyText}`));
  assert.doesNotMatch(run([[current]]).stdout, /::warning/u);
  const known = { KNOWN_ANALYSIS_KEYS: configurationKeys.join(' ') };
  assert.doesNotMatch(run([[current], [oldKey]], known).stdout, /::warning/u);
  assert.match(
    uploadJob,
    /gh api --paginate --slurp \\\n.*analyses\?ref=\$\{GITHUB_REF\}&per_page=100" \\\n.*> "\$\{analyses\}"\n.*--others < "\$\{analyses\}"\n/u,
  );
  assert.match(uploadJob, /- name: Report other code scanning configurations\n {8}continue-on-error: true\n/u);
});

test('the upload job checks the record of its own upload', () => {
  assert.match(uploadJob, /\n {8}id: upload\n/u);
  assert.match(uploadJob, /SARIF_ID: \$\{\{ steps\.upload\.outputs\.sarif-id \}\}\n/u);
  assert.match(uploadJob, /CATEGORY: \.github\/workflows\/osv-scanner\.yml:osv-scan\n/u);
  assert.match(uploadJob, /ANALYSIS_KEY: \$\{\{ matrix\.analysis-key \}\}\n {8}run:/u);
  assert.match(uploadJob, /\| node \.github\/ci\/check-code-scanning-record\.mjs\n/u);
});
