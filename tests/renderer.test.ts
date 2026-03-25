import { describe, it, expect } from 'vitest';
import { renderMarkdown } from '../src/renderer.js';
import { PRData, ReviewResults, LensResult } from '../src/types.js';

function makePRData(overrides?: Partial<PRData>): PRData {
  return {
    title: 'Fix timeout bug',
    description: 'Fixes the timeout issue in the handler',
    author: 'testuser',
    baseBranch: 'main',
    headBranch: 'fix-timeout',
    diff: '',
    files: [],
    ...overrides,
  };
}

function makeResults(overrides?: Partial<ReviewResults>): ReviewResults {
  return {
    fileResults: new Map(),
    warnings: [],
    ...overrides,
  };
}

describe('renderMarkdown', () => {
  it('renders header with PR info', () => {
    const output = renderMarkdown(makePRData(), makeResults());

    expect(output).toContain('diffscope review: Fix timeout bug');
    expect(output).toContain('Author: testuser');
    expect(output).toContain('fix-timeout -> main');
  });

  it('renders per-file findings', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/handler.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [
            { comment: 'This could throw if user is null', lineRef: 'L42', severity: 'critical' },
            { comment: 'Missing error handling', lineRef: 'L50-L55', severity: 'major' },
          ],
        },
      },
    ]);

    const output = renderMarkdown(makePRData(), makeResults({ fileResults }));

    expect(output).toContain('src/handler.ts');
    expect(output).toContain('[CRITICAL] (L42)');
    expect(output).toContain('This could throw if user is null');
    expect(output).toContain('[MAJOR] (L50-L55)');
  });

  it('renders synthesis', () => {
    const output = renderMarkdown(makePRData(), makeResults({
      synthesisResult: {
        status: 'success',
        findings: [
          { comment: 'Inconsistent error handling across files', severity: 'critical' },
        ],
      },
    }));

    expect(output).toContain('[CRITICAL]');
    expect(output).toContain('Inconsistent error handling across files');
  });

  it('renders warnings', () => {
    const output = renderMarkdown(makePRData(), makeResults({
      warnings: ['Review incomplete for src/broken.ts'],
    }));

    expect(output).toContain('Warnings');
    expect(output).toContain('Review incomplete for src/broken.ts');
  });

  it('shows "no findings" message when empty', () => {
    const output = renderMarkdown(makePRData(), makeResults());
    expect(output).toContain('No findings');
  });

  it('skips files with no findings', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/clean.ts', [
      { lens: 'fragility', result: { status: 'success', findings: [] } },
    ]);
    fileResults.set('src/buggy.ts', [
      {
        lens: 'fragility',
        result: {
          status: 'success',
          findings: [{ comment: 'Bug here' }],
        },
      },
    ]);

    const output = renderMarkdown(makePRData(), makeResults({ fileResults }));

    expect(output).not.toContain('src/clean.ts');
    expect(output).toContain('src/buggy.ts');
  });

  it('renders footer with file count', () => {
    const output = renderMarkdown(makePRData(), makeResults());
    expect(output).toContain('diffscope');
    expect(output).toContain('0 files');
  });

  it('skips findings with lineRef "null"', () => {
    const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
    fileResults.set('src/test.ts', [
      {
        lens: 'necessity',
        result: {
          status: 'success',
          findings: [{ comment: 'General concern', lineRef: 'null' }],
        },
      },
    ]);

    const output = renderMarkdown(makePRData(), makeResults({ fileResults }));
    expect(output).not.toContain('(null)');
    expect(output).toContain('General concern');
  });
});
