import { writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { run } from './github-provider.js';
import { PRData, ReviewResults, LensFinding } from './types.js';

interface ReviewComment {
  path: string;
  line: number;
  start_line?: number;
  body: string;
}

interface GitHubReviewPayload {
  body: string;
  comments: ReviewComment[];
  event?: never;
}

export function sanitizePayload(payload: GitHubReviewPayload): GitHubReviewPayload {
  const { event, ...clean } = payload as GitHubReviewPayload & { event?: unknown };
  if (event !== undefined) {
    throw new Error('Review payload contained forbidden "event" field — aborting submission');
  }
  return clean as GitHubReviewPayload;
}

export function parseLineRef(lineRef: string | undefined | null): { startLine?: number; endLine: number } | null {
  if (!lineRef || lineRef === 'null') return null;

  // Match "L42-L50" or "L42-50"
  const rangeMatch = lineRef.match(/^L(\d+)\s*-\s*L?(\d+)$/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (isNaN(start) || isNaN(end)) return null;
    return start === end ? { endLine: end } : { startLine: start, endLine: end };
  }

  // Match "L42"
  const singleMatch = lineRef.match(/^L(\d+)$/i);
  if (singleMatch) {
    const line = parseInt(singleMatch[1], 10);
    if (isNaN(line)) return null;
    return { endLine: line };
  }

  return null;
}

export function buildReviewPayload(prData: PRData, results: ReviewResults): GitHubReviewPayload {
  const comments: ReviewComment[] = [];

  // Per-file findings — critical only, inline only
  for (const [filePath, lensResults] of results.fileResults) {
    const findings = lensResults
      .filter(r => r.result.status === 'success')
      .flatMap(r => r.result.findings)
      .filter(f => f.comment && f.severity === 'critical');

    for (const finding of findings) {
      const parsed = parseLineRef(finding.lineRef);
      if (parsed) {
        const comment: ReviewComment = {
          path: filePath,
          line: parsed.endLine,
          body: finding.comment,
        };
        if (parsed.startLine) {
          comment.start_line = parsed.startLine;
        }
        comments.push(comment);
      }
      // Non-inline critical findings are dropped from GitHub review
      // (body must stay one-line; they remain visible in renderer output)
    }
  }

  // Body = synthesis one-liner
  const synthesisComment = results.synthesisResult?.status === 'success'
    ? results.synthesisResult.findings.find(f => f.comment)?.comment
    : undefined;

  const body = synthesisComment
    ? `*diffscope — ${synthesisComment}*`
    : `*diffscope — ${results.fileResults.size} files reviewed*`;

  return { body, comments };
}

export async function submitPendingReview(
  owner: string,
  repo: string,
  prNumber: number,
  payload: GitHubReviewPayload
): Promise<void> {
  const safePayload = sanitizePayload(payload);
  const tmpFile = join(tmpdir(), `diffscope-review-${randomBytes(4).toString('hex')}.json`);

  try {
    await writeFile(tmpFile, JSON.stringify(safePayload), 'utf-8');

    const response = await run('gh', [
      'api', '--method', 'POST',
      `repos/${owner}/${repo}/pulls/${prNumber}/reviews`,
      '--input', tmpFile,
    ]);

    const result = JSON.parse(response);

    if (result.state !== 'PENDING') {
      // Auto-dismiss the accidentally submitted review
      const reviewId = result.id;
      if (reviewId) {
        process.stderr.write(`Review ${reviewId} was not PENDING (state: ${result.state}) — dismissing...\n`);
        try {
          await run('gh', [
            'api', '--method', 'PUT',
            `repos/${owner}/${repo}/pulls/${prNumber}/reviews/${reviewId}/dismissals`,
            '-f', 'message=Auto-dismissed by diffscope: review was not in PENDING state',
          ]);
          process.stderr.write(`Review ${reviewId} dismissed.\n`);
        } catch (dismissError) {
          process.stderr.write(`Failed to dismiss review ${reviewId}: ${dismissError instanceof Error ? dismissError.message : dismissError}\n`);
        }
      }
      throw new Error(
        `Review safety check failed: expected state "PENDING" but got "${result.state}". ` +
        `Review ID: ${reviewId ?? 'unknown'}.`
      );
    }

    if (result.html_url) {
      process.stderr.write(`Pending review created: ${result.html_url}\n`);
    } else {
      process.stderr.write(`Pending review created on ${owner}/${repo}#${prNumber}\n`);
    }
  } finally {
    try { await unlink(tmpFile); } catch { /* best effort cleanup */ }
  }
}
