import { execFile, spawn } from 'node:child_process';
import { LensResult } from './types.js';

const CLAUDE_TIMEOUT = 120_000;

export async function checkClaudeAvailable(): Promise<void> {
  // Check claude is installed
  await new Promise<void>((resolve, reject) => {
    execFile('claude', ['--version'], { timeout: 5000 }, (error) => {
      if (error) {
        reject(new Error('Claude CLI not found. Install Claude Code to use diffscope.'));
      } else {
        resolve();
      }
    });
  });

  // Check claude is authenticated by sending a minimal prompt
  const result = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', ['-p', '--output-format', 'json'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
    child.on('error', (err) => reject(err));
    child.on('close', () => resolve(stdout));
    child.stdin.write('ping');
    child.stdin.end();
  });

  try {
    const output = JSON.parse(result);
    if (output.is_error) {
      const msg = String(output.result ?? 'Unknown auth error');
      throw new Error(`Claude CLI auth failed: ${msg}`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Claude CLI auth')) {
      throw error;
    }
    // JSON parse failed — likely fine, non-JSON output means it ran
  }
}

export function callClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', ['-p', '--output-format', 'json'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
    child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

    child.on('error', (error) => {
      reject(new Error(`Claude CLI error: ${error.message}`));
    });

    child.on('close', (code) => {
      // Try to parse Claude's JSON response regardless of exit code
      try {
        const output = JSON.parse(stdout);
        if (output.is_error) {
          reject(new Error(String(output.result ?? `Claude CLI error (code ${code})`)));
          return;
        }
        if (code !== 0) {
          reject(new Error(String(output.result ?? `Claude CLI exited with code ${code}`)));
          return;
        }
        const result = output.result ?? output.text ?? stdout;
        resolve(typeof result === 'string' ? result : JSON.stringify(result));
      } catch {
        if (code !== 0) {
          reject(new Error(`Claude CLI exited with code ${code}${stderr ? `\n${stderr}` : ''}${stdout ? `\n${stdout}` : ''}`));
          return;
        }
        resolve(stdout);
      }
    });

    // Pipe prompt via stdin — avoids OS argument length limits
    child.stdin.write(prompt);
    child.stdin.end();

    // Handle timeout manually
    setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Claude CLI timed out after ${CLAUDE_TIMEOUT / 1000}s`));
    }, CLAUDE_TIMEOUT);
  });
}

export function extractJsonBlock(text: string): string | null {
  // Find the first { and match to its closing }
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (escape) {
      escape = false;
      continue;
    }

    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }

    if (ch === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  return null;
}

export function parseClaudeResponse(raw: string): LensResult {
  // Step 1: Direct JSON parse
  try {
    const parsed = JSON.parse(raw);
    return validateFindings(parsed);
  } catch { /* continue */ }

  // Step 2: Strip markdown code fences
  const fenceStripped = raw.replace(/^```(?:json)?\s*\n?/m, '').replace(/\n?```\s*$/m, '');
  try {
    const parsed = JSON.parse(fenceStripped);
    return validateFindings(parsed);
  } catch { /* continue */ }

  // Step 3: Extract first JSON block via brace matching
  const jsonBlock = extractJsonBlock(raw);
  if (jsonBlock) {
    try {
      const parsed = JSON.parse(jsonBlock);
      return validateFindings(parsed);
    } catch { /* continue */ }
  }

  // Step 4: All parsing failed
  return {
    status: 'error',
    findings: [],
    error: 'Unparseable response',
  };
}

function validateFindings(parsed: unknown): LensResult {
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Not an object');
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.findings)) {
    throw new Error('No findings array');
  }
  return {
    status: 'success',
    findings: obj.findings.map((f: Record<string, unknown>) => ({
      comment: String(f.comment ?? ''),
      lineRef: f.lineRef ? String(f.lineRef) : undefined,
      file: f.file ? String(f.file) : undefined,
      severity: ['critical', 'major', 'minor'].includes(String(f.severity))
        ? String(f.severity) as 'critical' | 'major' | 'minor'
        : undefined,
    })),
  };
}
