import { describe, it, expect } from 'vitest';
import { parseLineRef, buildReviewPayload, sanitizePayload } from '../src/github-reviewer.js';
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
  it('maps critical findings with lineRef to inline comments', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/handler.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'Null check missing', lineRef: 'L42', severity: 'critical' },
            { comment: 'Race condition here', lineRef: 'L10-L15', severity: 'critical' },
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

  it('excludes major findings from payload', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/utils.ts', [
      {
        lens: 'necessity',
        result: {
          status: 'success',
          findings: [
            { comment: 'Why is this file changed?', severity: 'major' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(0);
    expect(payload.body).not.toContain('Why is this file changed?');
  });

  it('excludes minor findings from payload', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/utils.ts', [
      {
        lens: 'modularity',
        result: {
          status: 'success',
          findings: [
            { comment: 'Consider extracting this', severity: 'minor' },
            { comment: 'Nit: naming', lineRef: 'L5', severity: 'minor' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(0);
  });

  it('excludes findings without severity from payload', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/utils.ts', [
      {
        lens: 'necessity',
        result: {
          status: 'success',
          findings: [
            { comment: 'No severity field', lineRef: 'L10' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(0);
  });

  it('only critical findings appear in comments', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/api.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'Critical bug', lineRef: 'L5', severity: 'critical' },
            { comment: 'Major concern', lineRef: 'L10', severity: 'major' },
            { comment: 'Minor nit', lineRef: 'L15', severity: 'minor' },
            { comment: 'No severity', lineRef: 'L20' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0].body).toBe('Critical bug');
  });

  it('body is synthesis one-liner', () => {
    const payload = buildReviewPayload(makePRData(), makeResults({
      synthesisResult: {
        status: 'success',
        findings: [
          { comment: 'Inconsistent error handling across files', severity: 'critical' },
        ],
      },
    }));

    expect(payload.body).toBe('*diffscope — Inconsistent error handling across files*');
    // No newlines in body
    expect(payload.body).not.toContain('\n');
  });

  it('body fallback when no synthesis', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/a.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Bug', lineRef: 'L1', severity: 'critical' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.body).toBe('*diffscope — 1 files reviewed*');
    expect(payload.body).not.toContain('\n');
  });

  it('handles empty results', () => {
    const payload = buildReviewPayload(makePRData(), makeResults());

    expect(payload.comments).toHaveLength(0);
    expect(payload.body).toBe('*diffscope — 0 files reviewed*');
  });

  it('drops non-inline critical findings from GitHub review', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/api.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'Critical inline', lineRef: 'L5', severity: 'critical' },
            { comment: 'Critical no line', severity: 'critical' },
          ],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0].body).toBe('Critical inline');
    // Non-inline critical finding not in body either
    expect(payload.body).not.toContain('Critical no line');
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
          findings: [{ comment: 'Valid finding', lineRef: 'L1', severity: 'critical' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0].body).toBe('Valid finding');
  });

  it('buildReviewPayload output never contains an event key', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/a.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Issue', lineRef: 'L10', severity: 'critical' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));
    expect('event' in payload).toBe(false);
  });

  it('handles multiple files', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/a.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Issue in A', lineRef: 'L10', severity: 'critical' }],
        },
      },
    ]);
    fileResults.set('src/b.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Issue in B', lineRef: 'L20', severity: 'critical' }],
        },
      },
    ]);

    const payload = buildReviewPayload(makePRData(), makeResults({ fileResults }));

    expect(payload.comments).toHaveLength(2);
    expect(payload.comments[0].path).toBe('src/a.ts');
    expect(payload.comments[1].path).toBe('src/b.ts');
  });
});

describe('review safety', () => {
  it('sanitizePayload throws if event is present', () => {
    const tainted = { body: 'test', comments: [], event: 'APPROVE' } as any;
    expect(() => sanitizePayload(tainted)).toThrow('forbidden "event" field');
  });

  it('sanitizePayload passes clean payloads through unchanged', () => {
    const clean = { body: 'test', comments: [{ path: 'a.ts', line: 1, body: 'x' }] };
    const result = sanitizePayload(clean);
    expect(result).toEqual(clean);
    expect('event' in result).toBe(false);
  });
});
