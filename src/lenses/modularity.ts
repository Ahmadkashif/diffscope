import { Lens, LensContext, LensResult } from '../types.js';
import { buildPromptEnvelope } from './base.js';
import { parseClaudeResponse } from '../claude.js';

export const modularityLens: Lens = {
  name: 'Modularity',
  slug: 'modularity',
  description: 'Is this DRY and well-structured? Look for copy-pasted logic, functions doing too many things, tight coupling, missing extraction opportunities, hardcoded values, and readability concerns.',

  buildPrompt(context: LensContext): string {
    return buildPromptEnvelope(
      this.name,
      this.description,
      `Identify duplicated patterns (non-trivial, 3+ lines), functions that should be split, coupling that makes future changes harder, and readability issues that would slow down the next person. Use the full file context to spot duplication that isn't visible in just the diff.

Suggest alternatives concretely. Don't just say "this should be extracted" — show what the extraction would look like or name what the function should be called.`,
      context
    );
  },

  parseResponse(raw: string): LensResult {
    return parseClaudeResponse(raw);
  },
};
