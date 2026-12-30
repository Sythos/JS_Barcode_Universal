// Fail when code scanning does not record the uploaded report for this commit.
// Standard input holds the list of analyses of one SARIF upload, from the GitHub API.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function findRecord(analyses, { commit, ref, category, analysisKey }) {
  return analyses.find((analysis) => analysis.commit_sha === commit
    && analysis.ref === ref
    && analysis.analysis_key === analysisKey
    && analysis.category?.replace(/\/$/u, '') === category);
}

function runCli() {
  const expected = {
    commit: process.env.GITHUB_SHA,
    ref: process.env.GITHUB_REF,
    category: process.env.CATEGORY,
    analysisKey: process.env.ANALYSIS_KEY,
  };
  const analyses = JSON.parse(readFileSync(0, 'utf8'));
  const record = findRecord(analyses, expected);
  if (!record) {
    console.error(`Code scanning has no record of ${expected.category} for commit ${expected.commit}.`);
    console.error(`Expected analysis key: ${expected.analysisKey}. Records: ${JSON.stringify(analyses)}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Code scanning records ${expected.category} for commit ${record.commit_sha}.`);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === currentFile) runCli();
