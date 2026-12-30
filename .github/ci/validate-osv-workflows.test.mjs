import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { findRecord } from './check-code-scanning-record.mjs';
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

test('the report goes to the existing code scanning configuration', () => {
  assert.match(scanJob, /--format=sarif/u);
  assert.match(uploadJob, /\n {4}if: \$\{\{ !cancelled\(\) \}\}\n/u);
  assert.match(uploadJob, /category: \.github\/workflows\/osv-scanner\.yml:osv-scan\n/u);
  assert.match(uploadJob, /CODEQL_ACTION_ANALYSIS_KEY: \.github\/workflows\/osv-scanner\.yml:osv-scan\n/u);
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

test('the upload job checks the record of its own upload', () => {
  assert.match(uploadJob, /\n {8}id: upload\n/u);
  assert.match(uploadJob, /SARIF_ID: \$\{\{ steps\.upload\.outputs\.sarif-id \}\}\n/u);
  assert.match(uploadJob, /CATEGORY: \.github\/workflows\/osv-scanner\.yml:osv-scan\n/u);
  assert.match(uploadJob, /ANALYSIS_KEY: \.github\/workflows\/osv-scanner\.yml:osv-scan\n {8}run:/u);
  assert.match(uploadJob, /\| node \.github\/ci\/check-code-scanning-record\.mjs\n/u);
});
