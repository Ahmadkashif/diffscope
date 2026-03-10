# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**diffscope** is a CLI tool that performs deep, human-style code review on GitHub Pull Requests using Claude. It clones the target repo locally (into `./target/`) so Claude can read full file context beyond just diffs. It runs 3 review lenses sequentially per file, then a cross-file synthesis pass, and outputs review comments written like a senior engineer — questions, concerns, and suggestions.

## Build & Run Commands

```bash
npm install
npx tsc
node dist/cli.js <github-pr-url>

# Tests
npx vitest            # or npx jest (check package.json)
npx vitest run <file> # single test file
```

## Architecture

Linear sequential pipeline: **CLI Entry → GitHubProvider → DiffParser → LensRunner → MarkdownRenderer**

- `src/types.ts` — All shared interfaces (source of truth)
- `src/cli.ts` — Entry point, arg parsing, orchestration, exit codes 0-5
- `src/github-provider.ts` — Wraps `gh` CLI for PR metadata + diff; manages `./target/` repo clone (clone/fetch/checkout)
- `src/diff-parser.ts` — Parses unified diff into `ParsedFile` objects; extension-based language detection; skips `.lock`, `.min.js`, generated/binary files
- `src/lens-runner.ts` — Runs 3 lenses sequentially per file (no concurrency), then 1 cross-file synthesis call
- `src/claude.ts` — Wraps `claude -p "<prompt>" --output-format json`; 4-step response parsing fallback (raw JSON → strip code fences → brace extraction → error)
- `src/renderer.ts` — Outputs human-style review comments grouped by file, no severity badges or tables
- `src/lenses/` — 3 lenses: necessity ("why is this here?"), fragility ("how will this break?"), modularity ("is this DRY and well-structured?")

## Key Design Decisions

- **Full repo context:** `./target/` holds a clone of the reviewed repo on the PR branch. Lenses receive both the diff AND full file content.
- **Claude CLI, not SDK:** Uses `claude` and `gh` CLIs. Both must be installed and authenticated. No API keys needed.
- **Sequential execution:** No concurrency pool. Simplicity over speed.
- **Human-style output:** Review comments read like PR comments from a senior engineer. No severity labels, no tables, no "here's what changed" summaries.
- **Use `child_process.execFile`** not `exec` — prevents shell injection from untrusted PR content.
- **Delimiter tags** (`<diff>`, `<file>`) wrap untrusted content in prompts.
- **Progress → stderr**, review output → stdout (pipeable).

## Implementation Order (from spec)

1. `types.ts` — all interfaces first
2. `diff-parser.ts` — trickiest pure-logic module, test with sample diffs
3. `claude.ts` — defensive 4-step parsing, test with malformed fixtures
4. One lens (fragility) end-to-end before adding the other 2
5. Full pipeline, then renderer

## Reference

Full specification is in `spec.md`.
