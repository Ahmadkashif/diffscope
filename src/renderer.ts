import { PRData, ReviewResults } from './types.js';

const DIVIDER = '────────────────────────────────────────────────────────';
const THIN_DIVIDER = '  ──────────────────────────────────────────────────';

export function renderMarkdown(prData: PRData, results: ReviewResults): string {
  const lines: string[] = [];

  // Header
  lines.push('');
  lines.push(DIVIDER);
  lines.push(`  diffscope review: ${prData.title}`);
  lines.push(DIVIDER);
  lines.push('');
  lines.push(`  Author: ${prData.author}`);
  lines.push(`  Branch: ${prData.headBranch} -> ${prData.baseBranch}`);
  lines.push(`  Files reviewed: ${results.fileResults.size}`);
  lines.push('');

  // Synthesis (lead with the one-liner if present)
  const crossFindings = results.synthesisResult?.status === 'success'
    ? results.synthesisResult.findings.filter(f => f.comment)
    : [];

  if (crossFindings.length > 0) {
    const synthesis = crossFindings[0];
    const tag = synthesis.severity ? `[${synthesis.severity.toUpperCase()}]` : '';
    lines.push(`  ${tag ? tag + ' ' : ''}${synthesis.comment}`);
    lines.push('');
  }

  // Per-file findings
  let hasFileFindings = false;

  for (const [filePath, lensResults] of results.fileResults) {
    const findings = lensResults
      .filter(r => r.result.status === 'success')
      .flatMap(r => r.result.findings)
      .filter(f => f.comment);

    if (findings.length === 0) continue;
    hasFileFindings = true;

    lines.push(THIN_DIVIDER);
    lines.push(`  ${filePath}`);
    lines.push(THIN_DIVIDER);
    lines.push('');

    for (const finding of findings) {
      const severity = finding.severity
        ? `[${finding.severity.toUpperCase()}]`
        : '[INFO]';
      const lineRef = finding.lineRef && finding.lineRef !== 'null'
        ? ` (${finding.lineRef})`
        : '';

      lines.push(`  ${severity}${lineRef}`);
      // Wrap finding text with indentation
      const wrapped = wrapText(finding.comment, 70);
      for (const line of wrapped) {
        lines.push(`    ${line}`);
      }
      lines.push('');
    }
  }

  // Warnings
  if (results.warnings.length > 0) {
    lines.push(THIN_DIVIDER);
    lines.push('  Warnings');
    lines.push(THIN_DIVIDER);
    lines.push('');
    for (const warning of results.warnings) {
      lines.push(`  - ${warning}`);
    }
    lines.push('');
  }

  if (!hasFileFindings && crossFindings.length === 0) {
    lines.push('  No findings — this PR looks clean.');
    lines.push('');
  }

  // Footer
  lines.push(DIVIDER);
  lines.push(`  diffscope | ${results.fileResults.size} files | ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
  lines.push(DIVIDER);
  lines.push('');

  return lines.join('\n');
}

function wrapText(text: string, maxWidth: number): string[] {
  if (text.length <= maxWidth) return [text];

  const words = text.split(/\s+/);
  const result: string[] = [];
  let current = '';

  for (const word of words) {
    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= maxWidth) {
      current += ' ' + word;
    } else {
      result.push(current);
      current = word;
    }
  }
  if (current) result.push(current);

  return result;
}
