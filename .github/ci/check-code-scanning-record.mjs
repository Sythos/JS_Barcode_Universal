// Fail when code scanning does not record the uploaded report for this commit.
// Standard input holds the list of analyses of one SARIF upload, from the GitHub API.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function findRecord(analyses, { commit, ref, category }) {
  return analyses.find((analysis) => analysis.commit_sha === commit
    && analysis.ref === ref
    && analysis.category?.replace(/\/$/u, '') === category);
}

function runCli() {
  const expected = {
    commit: process.env.GITHUB_SHA,
    ref: process.env.GITHUB_REF,
    category: process.env.CATEGORY,
  };
  const record = findRecord(JSON.parse(readFileSync(0, 'utf8')), expected);
  if (!record) {
    console.error(`Code scanning has no record of ${expected.category} for commit ${expected.commit}.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Code scanning records ${expected.category} for commit ${record.commit_sha}.`);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === currentFile) runCli();
