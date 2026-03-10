import { Lens, LensContext, LensResult } from '../types.js';
import { buildPromptEnvelope } from './base.js';
import { parseClaudeResponse } from '../claude.js';

const LANGUAGE_HINTS: Record<string, string> = {
  typescript: 'Check for strict null violations, unhandled Promise rejections, type assertions hiding runtime errors, any casts.',
  javascript: 'Check for undefined/null access, unhandled Promise rejections, type coercion surprises, missing error handling.',
  python: 'Check for bare except clauses, missing None checks, mutable default arguments, unvalidated dictionary access.',
  go: 'Check for unchecked error returns, nil pointer dereferences, goroutine leaks, missing deferred closes.',
  rust: 'Check for unwrap() on Option/Result in non-test code, unsafe blocks, potential panics.',
  java: 'Check for unchecked null references, resource leaks, uncaught checked exceptions, thread safety issues.',
};

export const fragilityLens: Lens = {
  name: 'Fragility',
  slug: 'fragility',
  description: 'How will this break? Focus on error handling gaps, missing null checks, race conditions, unvalidated inputs, edge cases, and boundary conditions.',

  buildPrompt(context: LensContext): string {
    const lang = context.file?.language ?? 'unknown';
    const hint = LANGUAGE_HINTS[lang] ?? 'Check for unhandled errors, null/undefined access, edge cases, and missing validation.';

    return buildPromptEnvelope(
      this.name,
      this.description,
      `Language-specific guidance: ${hint}

Be specific. For each concern, describe a concrete scenario that would trigger it. Don't say "this could be null" — say "if the user hasn't verified their email, \`user.email\` is null here and \`toLowerCase()\` on L47 will throw."`,
      context
    );
  },

  parseResponse(raw: string): LensResult {
    return parseClaudeResponse(raw);
  },
};
