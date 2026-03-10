# diffscope — Technical Specification v2

> A CLI tool that performs deep, human-style code review on GitHub Pull Requests using Claude.

---

## 1. Overview

**diffscope** reviews a GitHub Pull Request through 3 focused lenses, producing review comments written like a senior engineer — asking questions, spotting bugs, and challenging structure. It clones the target repo locally so Claude can read full file context, not just diffs.

It is not a diff summarizer. It assumes you've looked at (or will look at) the PR yourself. Its job is to be a second pair of eyes — catch what you might miss.

### Invocation

```bash
diffscope <github-pr-url>
diffscope https://github.com/acme/api/pull/42
```

### System Requirements

- Node.js >= 18
- `gh` CLI installed and authenticated (`gh auth status` succeeds)
- `claude` CLI installed and authenticated (Claude Code)
- TypeScript (compiled to JS for execution)

---

## 2. Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│  CLI Entry   │────▶│  GitHub      │────▶│  Diff        │────▶│  Lens        │────▶│  Markdown    │
│  (args)      │     │  Provider    │     │  Parser      │     │  Runner      │     │  Renderer    │
└─────────────┘     └─────────────┘     └─────────────┘     └──────────────┘     └──────────────┘
                     │                   │                   │                    │
                     │ gh pr view        │ Unified diff      │ Per-file pass      │ Human-style
                     │ gh pr diff        │ → structured      │ (3 lenses × N      │ review comments
                     │ gh repo clone     │   file objects     │  files, sequential)│ to stdout
                     │                   │                   │                    │
                     │                   │                   │ Cross-file         │
                     │                   │                   │ synthesis pass     │
                     │                   │                   │ (1 combined call)  │
                     └───────────────────┴───────────────────┴────────────────────┘
```

### Data Flow

1. **CLI Entry** — Parse the PR URL, extract owner/repo/number.
2. **GitHubProvider** — Fetch PR metadata + unified diff via `gh` CLI. Clone or update the repo in `./target/`, checkout the PR's head branch.
3. **DiffParser** — Parse unified diff into structured per-file objects with language detection.
4. **LensRunner** — For each changed file, run 3 lenses sequentially. Each lens receives the diff AND the full file content from `./target/`. After all files, run one cross-file synthesis call.
5. **MarkdownRenderer** — Render review comments to stdout as markdown.

---

## 3. Modules

### 3.1 CLI Entry (`src/cli.ts`)

Responsible for argument parsing and orchestration.

**Input:** `diffscope <url>`

**URL parsing:** Extract `owner`, `repo`, and `pr_number` from a GitHub PR URL.
Supported formats:
- `https://github.com/{owner}/{repo}/pull/{number}`
- `https://github.com/{owner}/{repo}/pull/{number}/files`
- `https://github.com/{owner}/{repo}/pull/{number}/commits/...`

All resolve to the same PR.

**Exit codes:**
| Code | Meaning |
|------|---------|
| 0 | Review completed successfully |
| 1 | Invalid arguments or URL format |
| 2 | `gh` CLI not found or not authenticated |
| 3 | PR not found or inaccessible |
| 4 | Claude CLI not found or not authenticated |
| 5 | Review failed (all lenses errored) |

Partial failures (some lenses succeed, some fail) still exit 0 with a warning note in the output.

### 3.2 GitHubProvider (`src/github-provider.ts`)

Fetches PR data and manages the local repo clone.

```typescript
interface PRData {
  title: string;
  description: string;        // PR body / description
  author: string;
  baseBranch: string;
  headBranch: string;
  diff: string;               // Raw unified diff
  files: PRFileInfo[];         // File-level metadata
}

interface PRFileInfo {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  previousPath?: string;      // For renames
}
```

**Implementation details:**

```bash
# Fetch metadata as JSON
gh pr view {number} --repo {owner}/{repo} --json title,body,author,baseRefName,headRefName,files

# Fetch unified diff
gh pr diff {number} --repo {owner}/{repo}
```

**Local repo management (`./target/` directory):**

```bash
# First run or different repo: clone fresh
rm -rf ./target
gh repo clone {owner}/{repo} ./target

# Same repo, new PR: fetch and checkout
cd ./target
git fetch origin
git checkout {headBranch}
```

To detect whether `./target/` already holds the right repo, check the remote URL:
```bash
git -C ./target remote get-url origin
```
If it matches `{owner}/{repo}`, reuse it. Otherwise, wipe and re-clone.

**Error handling:**
- If `gh` is not in PATH → exit code 2 with message: "gh CLI not found. Install: https://cli.github.com"
- If `gh auth status` fails → exit code 2 with message: "gh not authenticated. Run: gh auth login"
- If PR not found → exit code 3

### 3.3 DiffParser (`src/diff-parser.ts`)

Parses unified diff text into structured per-file objects.

```typescript
interface ParsedFile {
  path: string;
  language: string;           // Detected from extension
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  rawPatch: string;           // The raw diff text for this file
}

interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;             // The @@ line, often includes function context
  lines: DiffLine[];
}

interface DiffLine {
  type: 'add' | 'delete' | 'context';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}
```

**Language detection** is extension-based:

```typescript
const LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',   '.tsx': 'typescript',
  '.js': 'javascript',   '.jsx': 'javascript',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.rb': 'ruby',
  '.php': 'php',
  '.cs': 'csharp',
  '.cpp': 'cpp',          '.cc': 'cpp',           '.h': 'cpp',
  '.swift': 'swift',
  '.kt': 'kotlin',
  '.scala': 'scala',
  '.json': 'json',        '.yaml': 'yaml',        '.yml': 'yaml',
  '.toml': 'toml',        '.md': 'markdown',
};
// Default: 'unknown'
```

**Files to skip** (no review needed): `.lock` files, `.min.js`, generated files, binary files. The parser should detect these and mark them as `skipped` so lenses don't waste calls on them.

### 3.4 LensRunner (`src/lens-runner.ts`)

Orchestrates the execution of all lenses sequentially.

**Phase 1: Per-file analysis**

For each non-skipped file, run all 3 lenses sequentially. Each lens call receives:
- The PR metadata (title, description)
- The file's diff (rawPatch)
- The full file content read from `./target/{file.path}` (for non-deleted files)

Total calls = `3 × N` where N = number of changed files.

**Phase 2: Cross-file synthesis**

After all per-file calls complete, run one combined synthesis call with:
- The full list of changed files and their statuses
- All per-file findings from all 3 lenses
- The PR metadata (title, description)

This catches cross-cutting concerns: orphaned imports, duplicated logic across files, missing integration points, inconsistent approaches.

**Error handling per lens call:**

If a single lens × file call fails (Claude CLI error, timeout, unparseable output):
1. Log a warning to stderr.
2. Record a `LensResult` with `status: 'error'` and the error message.
3. Continue — do not abort other calls.

If ALL lens calls for a file fail, note it in the output as "Review incomplete for {file}."

### 3.5 Lenses (`src/lenses/`)

Each lens is an independent module implementing:

```typescript
interface Lens {
  name: string;
  slug: string;
  description: string;
  buildPrompt(context: LensContext): string;
  parseResponse(raw: string): LensResult;
}

interface LensContext {
  pr: {
    title: string;
    description: string;
    author: string;
    baseBranch: string;
  };

  // For per-file pass
  file?: ParsedFile;
  fileContent?: string;       // Full file content from ./target/

  // For cross-file synthesis pass
  allFiles?: ParsedFile[];
  priorFindings?: LensFinding[];
}

interface LensResult {
  status: 'success' | 'error';
  findings: LensFinding[];
  error?: string;
}

interface LensFinding {
  comment: string;            // Human-style review comment (question, suggestion, or concern)
  file?: string;
  lineRef?: string;           // e.g. "L42-L50"
}
```

#### 3.5.1 Necessity Lens (`necessity.ts`)

**Question:** "Why is this change here?"

**Focus:** Does the diff align with what the PR description claims? Is there dead code being added? Are there changes that seem unrelated to the stated purpose? Is any of this unnecessary?

**Prompt strategy:** Provide the PR title + description, the file diff, and the full file content. Ask Claude to review like a human — ask questions about anything that doesn't clearly connect to the PR's stated purpose, challenge unnecessary additions, and note anything that should be in a separate PR.

**Tone:** Write as if leaving a PR comment. Ask "why" questions. Be direct but not hostile.

#### 3.5.2 Fragility Lens (`fragility.ts`)

**Question:** "How will this break?"

**Focus:** Error handling gaps, missing null checks, race conditions, unvalidated inputs, assumptions about data shape, edge cases, boundary conditions, off-by-one errors, concurrency issues. Focus on realistic production failure scenarios.

**Prompt strategy:** Provide the diff and full file content. Include language-specific hints:
- TypeScript: "Check for strict null violations, unhandled Promise rejections, type assertions hiding runtime errors, any casts."
- Python: "Check for bare except clauses, missing None checks, mutable default arguments, unvalidated dictionary access."
- Go: "Check for unchecked error returns, nil pointer dereferences, goroutine leaks, missing deferred closes."
- (Generic fallback for unknown languages)

**Tone:** Be specific. For each concern, describe a concrete scenario that would trigger it. Don't say "this could be null" — say "if the user hasn't verified their email, `user.email` is null here and `toLowerCase()` on L47 will throw."

#### 3.5.3 Modularity Lens (`modularity.ts`)

**Question:** "Is this DRY and well-structured?"

**Focus:** Copy-pasted logic, functions doing too many things, tight coupling, missing extraction opportunities, hardcoded values that should be constants, readability concerns, misleading names, patterns that will cause pain as the codebase grows.

**Prompt strategy:** Provide the diff and full file content. Ask Claude to identify duplicated patterns (non-trivial, 3+ lines), functions that should be split, coupling that makes future changes harder, and any readability issues that would slow down the next person. Use the full file context to spot duplication that isn't visible in just the diff.

**Tone:** Suggest alternatives concretely. Don't just say "this should be extracted" — show what the extraction would look like or name what the function should be called.

### 3.6 Claude Integration (`src/claude.ts`)

Encapsulates all interaction with the Claude CLI.

```typescript
async function callClaude(prompt: string): Promise<string> {
  // Executes: claude -p "<prompt>" --output-format json
  // Parses the JSON output, extracts `result` field
  // Handles: CLI not found, timeout, non-zero exit code
}
```

**Prompt wrapping:** Every lens prompt is wrapped in a standard envelope:

```
You are a senior engineer reviewing a pull request. Write your review comments the way a thoughtful human reviewer would — ask questions, raise concerns, suggest alternatives. Be direct and specific. Don't summarize what the code does; the author knows what they wrote. Focus on what they might have missed.

REVIEW FOCUS: {lens.name}
{lens.description}

PR CONTEXT:
- Title: {pr.title}
- Description: {pr.description}
- Base branch: {pr.baseBranch}

FILE: {file.path} ({file.language})
STATUS: {file.status}

DIFF:
<diff>
{file.rawPatch}
</diff>

FULL FILE:
<file>
{fileContent}
</file>

{lens-specific instructions}

Respond ONLY with valid JSON in this exact format, no other text:
{
  "findings": [
    {
      "comment": "Your review comment — written as you'd write it on a real PR",
      "lineRef": "L42-L50 or null if not line-specific"
    }
  ]
}

If you have no findings, respond with: {"findings": []}
Do NOT pad with low-value comments. Only speak up when you'd actually leave a comment on a real PR.
```

**Cross-file synthesis prompt:**

```
You are a senior engineer doing a final review pass across all changed files in a pull request. You've already reviewed each file individually. Now look for things that only become visible when considering the changes together.

PR CONTEXT:
- Title: {pr.title}
- Description: {pr.description}

CHANGED FILES:
{list of files with status and line counts}

YOUR PER-FILE REVIEW COMMENTS:
{all prior findings}

Look for: duplicated logic across files, missing connections, orphaned changes, inconsistent approaches, integration gaps. Only raise concerns you'd actually comment on in a real review.

Respond ONLY with valid JSON:
{
  "findings": [
    {
      "comment": "Cross-file review comment",
      "lineRef": null
    }
  ]
}
```

**Response parsing:**

1. Parse the `result` field from Claude CLI JSON output.
2. Attempt `JSON.parse()` on the result.
3. If that fails, try stripping markdown code fences (` ```json ... ``` `) and retry.
4. If that fails, try extracting the first `{...}` block via simple brace matching and retry.
5. If all parsing fails, return `{ status: 'error', findings: [], error: 'Unparseable response' }`.

### 3.7 MarkdownRenderer (`src/renderer.ts`)

Produces the final stdout output. The output reads like a code review, not a report.

**Output format:**

```markdown
# diffscope — {pr.title}

**Author:** {author} | **Base:** {baseBranch} <- {headBranch}
**Files reviewed:** {count}

---

## `src/handler.ts`

- **L42-L50:** `processOrder()` trusts that `item.quantity` is positive, but the caller doesn't enforce that. What happens if someone passes 0 or -1 here? The downstream `calculateTotal` would silently produce nonsense.

- **L78:** This validation logic is nearly identical to what's in `validator.ts:L23-L30`. Worth extracting to a shared helper?

- **L95-L110:** Why is this retry logic here? The PR description mentions fixing the timeout bug, but this seems like a separate concern. Consider splitting into its own PR.

## `src/utils.ts`

- **L12:** `formatDate()` — does this need to exist? There's already a `dayjs` wrapper at `lib/dates.ts:L5` that does the same thing.

---

## Cross-cutting concerns

- The error handling approach is inconsistent: `handler.ts` swallows errors silently while `processor.ts` throws. Which pattern should this codebase follow?

- Both new files import `lodash.get` for nested access, but the rest of the codebase uses optional chaining. Consider staying consistent.

---

*diffscope v1 | {file_count} files | {timestamp}*
```

**Key rules:**
- Group findings by file
- Each finding is a bullet with an optional line reference
- Cross-file synthesis findings go in their own section at the end
- No severity badges, no tables, no counts — just the review
- Warnings about lens failures or skipped files go at the bottom if any

---

## 4. Project Structure

```
diffscope/
├── package.json
├── tsconfig.json
├── spec.md
├── target/                    # Cloned repo (gitignored)
├── src/
│   ├── cli.ts                 # Entry point, arg parsing, orchestration
│   ├── types.ts               # All shared interfaces and types
│   ├── github-provider.ts     # gh CLI wrapper + repo clone management
│   ├── diff-parser.ts         # Unified diff parser + language detection
│   ├── lens-runner.ts         # Sequential lens execution engine
│   ├── claude.ts              # Claude CLI wrapper + response parsing
│   ├── renderer.ts            # Markdown output renderer
│   └── lenses/
│       ├── index.ts           # Exports all lenses as array
│       ├── base.ts            # Shared lens utilities (prompt building, etc.)
│       ├── necessity.ts
│       ├── fragility.ts
│       └── modularity.ts
├── tests/
│   ├── diff-parser.test.ts
│   ├── claude.test.ts         # Tests response parsing with fixture data
│   └── renderer.test.ts
```

---

## 5. Configuration & Environment

**No config files.** All configuration is via the CLI.

**Environment variables:**
- `gh` must be authenticated (reads from `gh`'s own config)
- `claude` must be authenticated (reads from Claude Code's own config)
- No `ANTHROPIC_API_KEY` needed (Claude Code manages auth)

**Hardcoded defaults (v1):**
- Claude CLI timeout: 60 seconds per call
- All 3 lenses always run
- `./target/` directory for cloned repos
- Sequential execution (no concurrency)

---

## 6. Error Handling Matrix

| Scenario | Behavior |
|----------|----------|
| Invalid PR URL format | Exit 1, show usage help |
| `gh` not installed | Exit 2, show install link |
| `gh` not authenticated | Exit 2, show `gh auth login` |
| PR not found / 404 | Exit 3, show message |
| `claude` not installed | Exit 4, show install instructions |
| Clone/checkout fails | Exit 3, show git error |
| Single lens x file fails | Log to stderr, continue, note in output |
| All lenses fail for one file | Continue, note "review incomplete" in output |
| All lenses fail for all files | Exit 5 |
| Claude returns unparseable JSON | Treat as lens failure (see above) |
| PR has 0 changed files | Exit 0, print "No changes to review" |
| PR diff is empty (e.g. merge commit) | Exit 0, print "No diff content" |

---

## 7. Performance Characteristics

All lens calls are sequential. This is intentional — simplicity over speed.

**Small PR (3 files):**
- Per-file: 3 lenses x 3 files = 9 calls ≈ 45-60 seconds
- Synthesis: 1 call ≈ 5-10 seconds
- Total: ~1 minute

**Medium PR (10 files):**
- Per-file: 3 lenses x 10 files = 30 calls ≈ 2.5-3 minutes
- Synthesis: 1 call ≈ 5-10 seconds
- Total: ~3 minutes

**Large PR (25+ files):**
- Per-file: 75+ calls ≈ 6-8 minutes
- Synthesis: 1 call ≈ 10 seconds
- Total: ~7-8 minutes

Progress feedback: Print a progress line to stderr after each lens call completes (e.g., `[3/9] fragility: src/handler.ts`).

---

## 8. Implementation Notes

1. **Start with types.ts** — all interfaces defined first. The types in this spec are the source of truth.
2. **Build and test diff-parser.ts in isolation** — use a hardcoded sample diff string. This is the trickiest pure-logic module.
3. **Build claude.ts with defensive parsing** — the 4-step parse fallback is critical. Test with intentionally malformed fixture responses.
4. **Build one lens first (fragility)** — get the full pipeline working end-to-end with one lens before adding the other 2.
5. **Progress output goes to stderr** — so stdout stays clean markdown that can be piped.
6. **Use `child_process.execFile`** not `exec` — safer, no shell injection risk from PR content.
7. **Escape PR content in prompts** — PR descriptions and diff content are untrusted input. Wrap all injected content in clear delimiter tags (e.g. `<diff>...</diff>`).
8. **`./target/` must be in `.gitignore`** — it's a working directory, not part of diffscope's source.

---

*Spec version: 2.0 | Author: Ahmad x Claude | Date: 2026-03-09*
