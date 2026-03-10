import { PRData, ReviewResults } from './types.js';

export function renderMarkdown(prData: PRData, results: ReviewResults): string {
  const lines: string[] = [];

  lines.push(`# diffscope — ${prData.title}`);
  lines.push('');
  lines.push(`**Author:** ${prData.author} | **Base:** ${prData.baseBranch} ← ${prData.headBranch}`);
  lines.push(`**Files reviewed:** ${results.fileResults.size}`);
  lines.push('');
  lines.push('---');

  // Per-file findings
  let hasFileFindings = false;

  for (const [filePath, lensResults] of results.fileResults) {
    const findings = lensResults
      .filter(r => r.result.status === 'success')
      .flatMap(r => r.result.findings)
      .filter(f => f.comment);

    if (findings.length === 0) continue;
    hasFileFindings = true;

    lines.push('');
    lines.push(`## \`${filePath}\``);
    lines.push('');

    for (const finding of findings) {
      const lineRef = finding.lineRef && finding.lineRef !== 'null'
        ? `**${finding.lineRef}:** `
        : '';
      lines.push(`- ${lineRef}${finding.comment}`);
      lines.push('');
    }
  }

  // Cross-cutting concerns
  const crossFindings = results.synthesisResult?.status === 'success'
    ? results.synthesisResult.findings.filter(f => f.comment)
    : [];

  if (crossFindings.length > 0) {
    lines.push('---');
    lines.push('');
    lines.push('## Cross-cutting concerns');
    lines.push('');

    for (const finding of crossFindings) {
      lines.push(`- ${finding.comment}`);
      lines.push('');
    }
  }

  // Warnings
  if (results.warnings.length > 0) {
    lines.push('---');
    lines.push('');
    lines.push('## Warnings');
    lines.push('');
    for (const warning of results.warnings) {
      lines.push(`- ${warning}`);
    }
    lines.push('');
  }

  if (!hasFileFindings && crossFindings.length === 0) {
    lines.push('');
    lines.push('No findings — this PR looks clean.');
    lines.push('');
  }

  // Footer
  lines.push('---');
  lines.push('');
  lines.push(`*diffscope v1 | ${results.fileResults.size} files | ${new Date().toISOString().slice(0, 16).replace('T', ' ')}*`);

  return lines.join('\n');
}
