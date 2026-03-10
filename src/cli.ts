#!/usr/bin/env node

import { checkGhAvailable, switchGhAccount, fetchPRData, ensureRepoClone } from './github-provider.js';
import { checkClaudeAvailable } from './claude.js';
import { parseDiff } from './diff-parser.js';
import { runReview } from './lens-runner.js';
import { allLenses } from './lenses/index.js';
import { renderMarkdown } from './renderer.js';
import { loadEnv, getHostAlias, getGhAccount } from './env.js';
import { buildReviewPayload, submitPendingReview } from './github-reviewer.js';

function parseUrl(url: string): { owner: string; repo: string; prNumber: number } | null {
  const match = url.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (!match) return null;
  return { owner: match[1], repo: match[2], prNumber: parseInt(match[3], 10) };
}

async function main(): Promise<void> {
  loadEnv();
  const url = process.argv[2];

  if (!url) {
    process.stderr.write('Usage: diffscope <github-pr-url>\n');
    process.stderr.write('Example: diffscope https://github.com/acme/api/pull/42\n');
    process.exit(1);
  }

  const parsed = parseUrl(url);
  if (!parsed) {
    process.stderr.write(`Invalid PR URL: ${url}\n`);
    process.stderr.write('Expected: https://github.com/{owner}/{repo}/pull/{number}\n');
    process.exit(1);
  }

  const { owner, repo, prNumber } = parsed;
  process.stderr.write(`\ndiffscope — reviewing ${owner}/${repo}#${prNumber}\n\n`);

  // Preflight checks
  try {
    await checkGhAvailable();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(2);
  }

  // Auto-switch gh account if configured
  const ghAccount = getGhAccount();
  if (ghAccount) {
    process.stderr.write(`Switching gh account to: ${ghAccount}\n`);
    try {
      await switchGhAccount(ghAccount);
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
      process.exit(2);
    }
  }

  try {
    await checkClaudeAvailable();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(4);
  }

  // Fetch PR data
  process.stderr.write('Fetching PR data...\n');
  let prData;
  try {
    prData = await fetchPRData(owner, repo, prNumber);
  } catch (error) {
    process.stderr.write(`Failed to fetch PR: ${error instanceof Error ? error.message : error}\n`);
    process.exit(3);
  }

  if (prData.files.length === 0) {
    process.stdout.write('No changes to review.\n');
    process.exit(0);
  }

  if (!prData.diff.trim()) {
    process.stdout.write('No diff content.\n');
    process.exit(0);
  }

  // Parse diff
  const parsedFiles = parseDiff(prData.diff, prData.files);
  const reviewableCount = parsedFiles.filter(f => !f.skipped).length;
  process.stderr.write(`Parsed ${parsedFiles.length} files (${reviewableCount} reviewable)\n`);

  // Clone/update repo
  const hostAlias = getHostAlias();
  if (hostAlias) {
    process.stderr.write(`Using SSH host alias: ${hostAlias}\n`);
  }
  process.stderr.write('Setting up repo clone...\n');
  let targetDir;
  try {
    targetDir = await ensureRepoClone(owner, repo, prData.headBranch, hostAlias);
  } catch (error) {
    process.stderr.write(`Failed to clone repo: ${error instanceof Error ? error.message : error}\n`);
    process.exit(3);
  }

  // Run review
  process.stderr.write(`\nRunning review (${reviewableCount} files × ${allLenses.length} lenses)...\n`);
  const results = await runReview(prData, parsedFiles, allLenses, targetDir);

  // Check for total failure
  const totalResults = Array.from(results.fileResults.values()).flat();
  const allFailed = totalResults.length > 0 && totalResults.every(r => r.result.status === 'error');
  if (allFailed) {
    process.stderr.write('All review lenses failed.\n');
    process.exit(5);
  }

  // Render output
  const output = renderMarkdown(prData, results);
  process.stdout.write(output + '\n');

  // Submit pending review to GitHub
  process.stderr.write('\nSubmitting pending review to GitHub...\n');
  try {
    const payload = buildReviewPayload(prData, results);
    await submitPendingReview(owner, repo, prNumber, payload);
  } catch (error) {
    process.stderr.write(`Warning: Failed to submit pending review: ${error instanceof Error ? error.message : error}\n`);
  }
}

main().catch(error => {
  process.stderr.write(`Unexpected error: ${error instanceof Error ? error.message : error}\n`);
  process.exit(5);
});
