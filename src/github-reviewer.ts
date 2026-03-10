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
  const bodyParts: string[] = [];

  // Per-file findings
  for (const [filePath, lensResults] of results.fileResults) {
    const findings = lensResults
      .filter(r => r.result.status === 'success')
      .flatMap(r => r.result.findings)
      .filter(f => f.comment);

    const nonInlineFindings: LensFinding[] = [];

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
      } else {
        nonInlineFindings.push(finding);
      }
    }

    // Non-inline findings go in the body
    if (nonInlineFindings.length > 0) {
      bodyParts.push(`**\`${filePath}\`**`);
      for (const f of nonInlineFindings) {
        bodyParts.push(`- ${f.comment}`);
      }
      bodyParts.push('');
    }
  }

  // Cross-file synthesis findings
  const crossFindings = results.synthesisResult?.status === 'success'
    ? results.synthesisResult.findings.filter(f => f.comment)
    : [];

  if (crossFindings.length > 0) {
    bodyParts.push('**Cross-cutting concerns**');
    for (const f of crossFindings) {
      bodyParts.push(`- ${f.comment}`);
    }
    bodyParts.push('');
  }

  // Warnings
  if (results.warnings.length > 0) {
    for (const w of results.warnings) {
      bodyParts.push(`> ${w}`);
    }
    bodyParts.push('');
  }

  // Build summary body
  const filesReviewed = results.fileResults.size;
  const totalInline = comments.length;
  const header = `*diffscope review — ${filesReviewed} files reviewed, ${totalInline} inline comments*`;

  const body = bodyParts.length > 0
    ? `${header}\n\n${bodyParts.join('\n')}`
    : header;

  return { body, comments };
}

export async function submitPendingReview(
  owner: string,
  repo: string,
  prNumber: number,
  payload: GitHubReviewPayload
): Promise<void> {
  // Write payload to temp file
  const tmpFile = join(tmpdir(), `diffscope-review-${randomBytes(4).toString('hex')}.json`);

  try {
    await writeFile(tmpFile, JSON.stringify(payload), 'utf-8');

    const response = await run('gh', [
      'api', '--method', 'POST',
      `repos/${owner}/${repo}/pulls/${prNumber}/reviews`,
      '--input', tmpFile,
    ]);

    // Parse response to get review URL
    try {
      const result = JSON.parse(response);
      if (result.html_url) {
        process.stderr.write(`Pending review created: ${result.html_url}\n`);
      } else {
        process.stderr.write(`Pending review created on ${owner}/${repo}#${prNumber}\n`);
      }
    } catch {
      process.stderr.write(`Pending review created on ${owner}/${repo}#${prNumber}\n`);
    }
  } finally {
    try { await unlink(tmpFile); } catch { /* best effort cleanup */ }
  }
}
