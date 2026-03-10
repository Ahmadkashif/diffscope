import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Lens, LensContext, LensFinding, LensResult, ParsedFile, PRData, ReviewResults } from './types.js';
import { callClaude } from './claude.js';
import { buildSynthesisPrompt } from './lenses/base.js';
import { parseClaudeResponse } from './claude.js';

const MAX_FILE_SIZE = 100 * 1024; // 100KB

async function readFileContent(targetDir: string, filePath: string): Promise<string> {
  try {
    const fullPath = join(targetDir, filePath);
    const content = await readFile(fullPath, 'utf-8');
    if (content.length > MAX_FILE_SIZE) {
      return content.slice(0, MAX_FILE_SIZE) + `\n\n[... truncated — file exceeds 100KB ...]`;
    }
    return content;
  } catch {
    return '(file not available)';
  }
}

export async function runReview(
  prData: PRData,
  files: ParsedFile[],
  lenses: Lens[],
  targetDir: string
): Promise<ReviewResults> {
  const fileResults = new Map<string, { lens: string; result: LensResult }[]>();
  const warnings: string[] = [];
  const allFindings: LensFinding[] = [];

  const reviewableFiles = files.filter(f => !f.skipped);

  if (reviewableFiles.length === 0) {
    return { fileResults, warnings: ['No reviewable files found.'] };
  }

  const totalCalls = reviewableFiles.length * lenses.length;
  let callNumber = 0;

  const prContext = {
    title: prData.title,
    description: prData.description,
    author: prData.author,
    baseBranch: prData.baseBranch,
  };

  // Phase 1: Per-file analysis
  for (const file of reviewableFiles) {
    const fileContent = file.status === 'deleted'
      ? undefined
      : await readFileContent(targetDir, file.path);

    const results: { lens: string; result: LensResult }[] = [];

    for (const lens of lenses) {
      callNumber++;
      process.stderr.write(`  [${callNumber}/${totalCalls}] ${lens.slug}: ${file.path}\n`);

      const context: LensContext = {
        pr: prContext,
        file,
        fileContent,
      };

      try {
        const prompt = lens.buildPrompt(context);
        const raw = await callClaude(prompt);
        const result = lens.parseResponse(raw);
        results.push({ lens: lens.slug, result });

        if (result.status === 'success') {
          for (const finding of result.findings) {
            allFindings.push({ ...finding, file: file.path });
          }
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        process.stderr.write(`  ⚠ ${lens.slug} failed for ${file.path}: ${errMsg}\n`);
        results.push({
          lens: lens.slug,
          result: { status: 'error', findings: [], error: errMsg },
        });
      }
    }

    fileResults.set(file.path, results);

    // Check if all lenses failed for this file
    if (results.every(r => r.result.status === 'error')) {
      warnings.push(`Review incomplete for ${file.path}`);
    }
  }

  // Phase 2: Cross-file synthesis
  process.stderr.write(`  [synthesis] Cross-file analysis...\n`);
  let synthesisResult: LensResult | undefined;

  try {
    const synthesisContext: LensContext = {
      pr: prContext,
      allFiles: reviewableFiles,
      priorFindings: allFindings,
    };

    const prompt = buildSynthesisPrompt(synthesisContext);
    const raw = await callClaude(prompt);
    synthesisResult = parseClaudeResponse(raw);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`  ⚠ Cross-file synthesis failed: ${errMsg}\n`);
    synthesisResult = { status: 'error', findings: [], error: errMsg };
  }

  return { fileResults, synthesisResult, warnings };
}
