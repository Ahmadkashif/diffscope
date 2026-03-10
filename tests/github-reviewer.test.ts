import { describe, it, expect } from 'vitest';
import { parseLineRef, buildReviewPayload } from '../src/github-reviewer.js';
import { PRData, ReviewResults, LensResult } from '../src/types.js';

describe('parseLineRef', () => {
  it('parses single line "L42"', () => {
    expect(parseLineRef('L42')).toEqual({ endLine: 42 });
  });

  it('parses lowercase "l42"', () => {
    expect(parseLineRef('l42')).toEqual({ endLine: 42 });
  });

  it('parses range "L42-L50"', () => {
    expect(parseLineRef('L42-L50')).toEqual({ startLine: 42, endLine: 50 });
  });

  it('parses range "L10-20" (no second L)', () => {
    expect(parseLineRef('L10-20')).toEqual({ startLine: 10, endLine: 20 });
  });

  it('collapses same-line range "L5-L5"', () => {
    expect(parseLineRef('L5-L5')).toEqual({ endLine: 5 });
  });

  it('returns null for "null" string', () => {
    expect(parseLineRef('null')).toBeNull();
  });

  it('returns null for undefined', () => {
    expect(parseLineRef(undefined)).toBeNull();
  });

  it('returns null for null', () => {
    expect(parseLineRef(null)).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseLineRef('')).toBeNull();
  });

  it('returns null for garbage', () => {
    expect(parseLineRef('around line 42')).toBeNull();
    expect(parseLineRef('foo')).toBeNull();
  });
});

function makePRData(): PRData {
  return {
    title: 'Fix bug',
    description: 'Fixes the bug',
    author: 'testuser',
    baseBranch: 'main',
    headBranch: 'fix-bug',
    diff: '',
    files: [],
  };
}

function makeResults(overrides?: Partial<ReviewResults>): ReviewResults {
  return {
    fileResults: new Map(),
    warnings: [],
    ...overrides,
  };
}

describe('buildReviewPayload', () => {
  it('maps findings with lineRef to inline comments', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/handler.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'Null check missing', lineRef: 'L42' },
            { comment: 'Race condition here', lineRef: 'L10-L15' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(2);
    expect(payload.comments[0]).toEqual({
      path: 'src/handler.ts',
      line: 42,
      body: 'Null check missing',
    });
    expect(payload.comments[1]).toEqual({
      path: 'src/handler.ts',
      line: 15,
      start_line: 10,
      body: 'Race condition here',
    });
  });

  it('puts findings without lineRef in body', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/utils.ts', [
      {
        lens: 'necessity',
        result: {
          status: 'success',
          findings: [
            { comment: 'Why is this file changed?' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(0);
    expect(payload.body).toContain('`src/utils.ts`');
    expect(payload.body).toContain('Why is this file changed?');
  });

  it('puts cross-file findings in body', () => {
    const payload = buildReviewPayload(makePRData(), makeResults({
      synthesisResult: {
        status: 'success',
        findings: [
          { comment: 'Inconsistent error handling' },
        ],
      },
    }));

    expect(payload.comments).toHaveLength(0);
    expect(payload.body).toContain('Cross-cutting concerns');
    expect(payload.body).toContain('Inconsistent error handling');
  });

  it('handles empty results', () => {
    const payload = buildReviewPayload(makePRData(), makeResults());

    expect(payload.comments).toHaveLength(0);
    expect(payload.body).toContain('0 files reviewed');
    expect(payload.body).toContain('0 inline comments');
  });

  it('handles mixed inline and non-inline findings', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/api.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'Inline comment', lineRef: 'L5' },
            { comment: 'General comment' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0].body).toBe('Inline comment');
    expect(payload.body).toContain('General comment');
  });

  it('skips error lens results', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/broken.ts', [
      {
        lens: 'fragility',
        result: { status: 'error', findings: [], error: 'timeout' },
      },
      {
        lens: 'necessity',
        result: {
          status: 'success',
          findings: [{ comment: 'Valid finding', lineRef: 'L1' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0].body).toBe('Valid finding');
  });

  it('includes warnings in body', () => {
    const payload = buildReviewPayload(makePRData(), makeResults({
      warnings: ['Review incomplete for src/broken.ts'],
    }));

    expect(payload.body).toContain('Review incomplete for src/broken.ts');
  });

  it('handles multiple files', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/a.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Issue in A', lineRef: 'L10' }],
        },
      },
    ]);
    fileResults.set('src/b.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Issue in B', lineRef: 'L20' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(2);
    expect(payload.comments[0].path).toBe('src/a.ts');
    expect(payload.comments[1].path).toBe('src/b.ts');
  });
});
