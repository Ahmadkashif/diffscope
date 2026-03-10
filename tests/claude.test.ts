import { describe, it, expect } from 'vitest';
import { parseClaudeResponse, extractJsonBlock } from '../src/claude.js';

describe('parseClaudeResponse', () => {
  it('step 1: parses valid JSON directly', () => {
    const raw = '{"findings": [{"comment": "This looks wrong", "lineRef": "L42"}]}';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].comment).toBe('This looks wrong');
    expect(result.findings[0].lineRef).toBe('L42');
  });

  it('step 1: parses empty findings', () => {
    const raw = '{"findings": []}';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(0);
  });

  it('step 2: strips markdown code fences', () => {
    const raw = '```json\n{"findings": [{"comment": "test", "lineRef": null}]}\n```';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(1);
  });

  it('step 2: strips code fences without language tag', () => {
    const raw = '```\n{"findings": [{"comment": "test"}]}\n```';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(1);
  });

  it('step 3: extracts JSON block from surrounding text', () => {
    const raw = 'Here is my analysis:\n\n{"findings": [{"comment": "bug here", "lineRef": "L10"}]}\n\nHope this helps!';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].comment).toBe('bug here');
  });

  it('step 3: handles nested braces in comment strings', () => {
    const raw = '{"findings": [{"comment": "The object { key: value } is malformed", "lineRef": "L5"}]}';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings[0].comment).toBe('The object { key: value } is malformed');
  });

  it('step 4: returns error for completely unparseable input', () => {
    const raw = 'This is not JSON at all, just random text.';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('error');
    expect(result.findings).toHaveLength(0);
    expect(result.error).toBe('Unparseable response');
  });

  it('step 4: returns error for invalid JSON structure (no findings array)', () => {
    const raw = '{"comments": ["something"]}';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('error');
    expect(result.error).toBe('Unparseable response');
  });

  it('handles multiple findings', () => {
    const raw = JSON.stringify({
      findings: [
        { comment: 'First issue', lineRef: 'L10' },
        { comment: 'Second issue', lineRef: 'L20-L25' },
        { comment: 'General concern', lineRef: null },
      ],
    });
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings).toHaveLength(3);
    expect(result.findings[2].lineRef).toBeUndefined();
  });

  it('handles null lineRef gracefully', () => {
    const raw = '{"findings": [{"comment": "test", "lineRef": null}]}';
    const result = parseClaudeResponse(raw);

    expect(result.status).toBe('success');
    expect(result.findings[0].lineRef).toBeUndefined();
  });
});

describe('extractJsonBlock', () => {
  it('extracts JSON from surrounding text', () => {
    const text = 'prefix {"key": "value"} suffix';
    expect(extractJsonBlock(text)).toBe('{"key": "value"}');
  });

  it('handles nested braces', () => {
    const text = '{"outer": {"inner": "value"}}';
    expect(extractJsonBlock(text)).toBe('{"outer": {"inner": "value"}}');
  });

  it('handles braces inside strings', () => {
    const text = '{"comment": "use { and } carefully"}';
    expect(extractJsonBlock(text)).toBe('{"comment": "use { and } carefully"}');
  });

  it('handles escaped quotes in strings', () => {
    const text = '{"comment": "he said \\"hello\\""}';
    expect(extractJsonBlock(text)).toBe('{"comment": "he said \\"hello\\""}');
  });

  it('returns null for no braces', () => {
    expect(extractJsonBlock('no json here')).toBeNull();
  });

  it('returns null for unbalanced braces', () => {
    expect(extractJsonBlock('{"open": "but never closed')).toBeNull();
  });
});
