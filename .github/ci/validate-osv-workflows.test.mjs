import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
});
