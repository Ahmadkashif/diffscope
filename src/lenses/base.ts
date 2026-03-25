import { LensContext, LensFinding } from '../types.js';

export function buildPromptEnvelope(
  lensName: string,
  lensDescription: string,
  lensInstructions: string,
  context: LensContext
): string {
  const file = context.file!;
  const fileContent = context.fileContent ?? '(file content not available — file may be deleted)';

  return `You are a senior engineer reviewing a pull request. Write your review comments the way a thoughtful human reviewer would — ask questions, raise concerns, suggest alternatives. Be direct and specific. Don't summarize what the code does; the author knows what they wrote. Focus on what they might have missed.

REVIEW FOCUS: ${lensName}
${lensDescription}

PR CONTEXT:
- Title: ${context.pr.title}
- Description: ${context.pr.description}
- Base branch: ${context.pr.baseBranch}

FILE: ${file.path} (${file.language})
STATUS: ${file.status}

DIFF:
<diff>
${file.rawPatch}
</diff>

FULL FILE:
<file>
${fileContent}
</file>

${lensInstructions}

Respond ONLY with valid JSON in this exact format, no other text:
{
  "findings": [
    {
      "comment": "Your review comment — written as you'd write it on a real PR",
      "lineRef": "L42-L50 or null if not line-specific",
      "severity": "critical | major | minor"
    }
  ]
}

Only mark a finding "critical" if it would block the PR — bugs, data loss, security issues, or broken functionality. Most findings should be "major" or "minor".

If you have no findings, respond with: {"findings": []}
Do NOT pad with low-value comments. Only speak up when you'd actually leave a comment on a real PR.`;
}

export function buildSynthesisPrompt(context: LensContext): string {
  const files = context.allFiles ?? [];
  const findings = context.priorFindings ?? [];

  const fileList = files.map(f =>
    `- ${f.path} (${f.status}) — +${f.additions}/-${f.deletions}`
  ).join('\n');

  const findingsList = findings.map(f => {
    const loc = [f.file, f.lineRef].filter(Boolean).join(':');
    return `- ${loc ? `[${loc}] ` : ''}${f.comment}`;
  }).join('\n');

  return `You are a senior engineer doing a final review pass across all changed files in a pull request. You've already reviewed each file individually. Now look for things that only become visible when considering the changes together.

PR CONTEXT:
- Title: ${context.pr.title}
- Description: ${context.pr.description}

CHANGED FILES:
${fileList}

YOUR PER-FILE REVIEW COMMENTS:
${findingsList || '(no findings from per-file review)'}

Look for: duplicated logic across files, missing connections, orphaned changes, inconsistent approaches, integration gaps.

Respond with exactly ONE finding. Summarize the single most important cross-cutting observation in one sentence. If nothing stands out, say the changes look coherent.

Respond ONLY with valid JSON:
{
  "findings": [
    {
      "comment": "One-sentence summary of the most important cross-cutting concern, or state the PR looks sound.",
      "lineRef": null,
      "severity": "critical"
    }
  ]
}`;
}
