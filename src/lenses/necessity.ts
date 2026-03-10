import { Lens, LensContext, LensResult } from '../types.js';
import { buildPromptEnvelope } from './base.js';
import { parseClaudeResponse } from '../claude.js';

export const necessityLens: Lens = {
  name: 'Necessity',
  slug: 'necessity',
  description: 'Why is this change here? Does the diff align with what the PR description claims? Is there dead code being added? Are there changes unrelated to the stated purpose?',

  buildPrompt(context: LensContext): string {
    return buildPromptEnvelope(
      this.name,
      this.description,
      `Review this change and ask questions about anything that doesn't clearly connect to the PR's stated purpose. Challenge unnecessary additions. Note anything that should be in a separate PR.

Write as if leaving a PR comment. Ask "why" questions. Be direct but not hostile.`,
      context
    );
  },

  parseResponse(raw: string): LensResult {
    return parseClaudeResponse(raw);
  },
};
