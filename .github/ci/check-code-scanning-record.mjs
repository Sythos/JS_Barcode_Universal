// Fail when code scanning does not record the uploaded report for this commit.
// Standard input holds the list of analyses of one SARIF upload, from the GitHub API.
// With --others, standard input holds all pages of the analyses of the ref. The
// script then warns about each other configuration of the same tool.
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const trimCategory = (category) => category?.replace(/\/$/u, '');

const isCurrentConfiguration = (analysis, { category, analysisKey }) =>
  analysis.analysis_key === analysisKey && trimCategory(analysis.category) === category;

export function findRecord(analyses, expected) {
  return analyses.find((analysis) => analysis.commit_sha === expected.commit
    && analysis.ref === expected.ref
    && isCurrentConfiguration(analysis, expected));
}

// No workflow uploads to these configurations, so GitHub can report them as out of date.
// The known analysis keys are the keys that get an upload of the same category.
export function findOtherConfigurations(analyses, expected) {
  const onRef = analyses.filter((analysis) => analysis.ref === expected.ref);
  const tools = new Set(onRef
    .filter((analysis) => isCurrentConfiguration(analysis, expected))
    .map((analysis) => analysis.tool?.name));
  const keys = [expected.analysisKey, ...expected.knownKeys ?? []];
  const isKnown = (analysis) => keys
    .some((analysisKey) => isCurrentConfiguration(analysis, { ...expected, analysisKey }));
  const others = onRef
    .filter((analysis) => tools.has(analysis.tool?.name) && !isKnown(analysis))
    .map((analysis) => `analysis key ${analysis.analysis_key}, category ${trimCategory(analysis.category)}`);
  return [...new Set(others)];
}

function reportOthers(others, ref) {
  if (others.length === 0) {
    console.log(`Code scanning has no other configuration of this tool on ${ref}.`);
    return;
  }
  for (const other of others) {
    console.log(`::warning title=Other code scanning configuration::${other} gets no new results.`);
  }
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    '## Other code scanning configurations',
    '',
    `These configurations of the same tool get no new results on ${ref}:`,
    '',
    ...others.map((other) => `- ${other}`),
    '',
    '1. Open the tool status page of code scanning.',
    '2. Warning: the removal of a configuration can also remove its alert history.',
    '3. Remove each configuration that has a stale-results warning.',
    '4. If you cannot remove it, record the reason in the issue.',
    '',
  ].join('\n'));
}

function runCli() {
  const expected = {
    commit: process.env.GITHUB_SHA,
    ref: process.env.GITHUB_REF,
    category: process.env.CATEGORY,
    analysisKey: process.env.ANALYSIS_KEY,
    knownKeys: process.env.KNOWN_ANALYSIS_KEYS?.split(/\s+/u).filter(Boolean),
  };
  const analyses = JSON.parse(readFileSync(0, 'utf8'));
  if (process.argv.includes('--others')) {
    reportOthers(findOtherConfigurations(analyses.flat(), expected), expected.ref);
    return;
  }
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
