import { describe, it, expect } from 'vitest';
import { parseDiff } from '../src/diff-parser.js';
import { PRFileInfo } from '../src/types.js';

const SINGLE_FILE_DIFF = `diff --git a/src/handler.ts b/src/handler.ts
index abc1234..def5678 100644
--- a/src/handler.ts
+++ b/src/handler.ts
@@ -10,6 +10,8 @@ export function handle() {
   const x = 1;
   const y = 2;
   const z = 3;
+  const a = 4;
+  const b = 5;
   return x + y + z;
 }
`;

const MULTI_HUNK_DIFF = `diff --git a/src/utils.ts b/src/utils.ts
index 1111111..2222222 100644
--- a/src/utils.ts
+++ b/src/utils.ts
@@ -1,4 +1,4 @@
-import { old } from 'old';
+import { new_ } from 'new';

 export function foo() {
   return 1;
@@ -20,3 +20,5 @@ export function bar() {
   return 2;
 }

+export function baz() {
+  return 3;
+}
`;

const NEW_FILE_DIFF = `diff --git a/src/new-file.py b/src/new-file.py
new file mode 100644
index 0000000..abcdef1
--- /dev/null
+++ b/src/new-file.py
@@ -0,0 +1,3 @@
+def hello():
+    print("hello")
+    return True
`;

const DELETED_FILE_DIFF = `diff --git a/src/old-file.js b/src/old-file.js
deleted file mode 100644
index abcdef1..0000000
--- a/src/old-file.js
+++ /dev/null
@@ -1,3 +0,0 @@
-function old() {
-  return false;
-}
`;

const RENAMED_FILE_DIFF = `diff --git a/src/old-name.ts b/src/new-name.ts
similarity index 90%
rename from src/old-name.ts
rename to src/new-name.ts
index abc1234..def5678 100644
--- a/src/old-name.ts
+++ b/src/new-name.ts
@@ -1,3 +1,3 @@
-export const name = 'old';
+export const name = 'new';

 export function greet() {}
`;

const BINARY_DIFF = `diff --git a/image.png b/image.png
new file mode 100644
index 0000000..abcdef1
Binary files /dev/null and b/image.png differ
`;

const NO_NEWLINE_DIFF = `diff --git a/src/config.ts b/src/config.ts
index abc1234..def5678 100644
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,2 +1,2 @@
-export const version = '1.0';
\\ No newline at end of file
+export const version = '2.0';
\\ No newline at end of file
`;

describe('parseDiff', () => {
  it('parses a single file diff', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/handler.ts', status: 'modified', additions: 2, deletions: 0 },
    ];
    const result = parseDiff(SINGLE_FILE_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('src/handler.ts');
    expect(result[0].language).toBe('typescript');
    expect(result[0].status).toBe('modified');
    expect(result[0].additions).toBe(2);
    expect(result[0].deletions).toBe(0);
    expect(result[0].hunks).toHaveLength(1);
    expect(result[0].hunks[0].oldStart).toBe(10);
    expect(result[0].hunks[0].newStart).toBe(10);
    expect(result[0].hunks[0].lines).toHaveLength(7);
  });

  it('parses multi-hunk diffs', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/utils.ts', status: 'modified', additions: 4, deletions: 1 },
    ];
    const result = parseDiff(MULTI_HUNK_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].hunks).toHaveLength(2);
    expect(result[0].hunks[0].oldStart).toBe(1);
    expect(result[0].hunks[1].oldStart).toBe(20);
  });

  it('parses new file', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/new-file.py', status: 'added', additions: 3, deletions: 0 },
    ];
    const result = parseDiff(NEW_FILE_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].status).toBe('added');
    expect(result[0].language).toBe('python');
    expect(result[0].additions).toBe(3);
    expect(result[0].hunks[0].oldStart).toBe(0);
    expect(result[0].hunks[0].newStart).toBe(1);
  });

  it('parses deleted file', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/old-file.js', status: 'deleted', additions: 0, deletions: 3 },
    ];
    const result = parseDiff(DELETED_FILE_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].status).toBe('deleted');
    expect(result[0].language).toBe('javascript');
    expect(result[0].deletions).toBe(3);
  });

  it('parses renamed file', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/new-name.ts', status: 'renamed', additions: 1, deletions: 1, previousPath: 'src/old-name.ts' },
    ];
    const result = parseDiff(RENAMED_FILE_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('src/new-name.ts');
    expect(result[0].status).toBe('renamed');
  });

  it('detects and skips lock files', () => {
    const lockDiff = `diff --git a/package-lock.json b/package-lock.json
index abc1234..def5678 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1,3 +1,3 @@
-"version": "1.0.0"
+"version": "1.1.0"
`;
    const fileInfos: PRFileInfo[] = [
      { path: 'package-lock.json', status: 'modified', additions: 1, deletions: 1 },
    ];
    const result = parseDiff(lockDiff, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].skipped).toBe(true);
    expect(result[0].skipReason).toContain('lock');
  });

  it('detects and skips minified files', () => {
    const minDiff = `diff --git a/dist/bundle.min.js b/dist/bundle.min.js
index abc1234..def5678 100644
--- a/dist/bundle.min.js
+++ b/dist/bundle.min.js
@@ -1 +1 @@
-var a=1;
+var a=2;
`;
    const fileInfos: PRFileInfo[] = [
      { path: 'dist/bundle.min.js', status: 'modified', additions: 1, deletions: 1 },
    ];
    const result = parseDiff(minDiff, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].skipped).toBe(true);
  });

  it('marks binary files as skipped', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'image.png', status: 'added', additions: 0, deletions: 0 },
    ];
    const result = parseDiff(BINARY_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].skipped).toBe(true);
    expect(result[0].skipReason).toBe('Binary file');
  });

  it('handles "No newline at end of file"', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/config.ts', status: 'modified', additions: 1, deletions: 1 },
    ];
    const result = parseDiff(NO_NEWLINE_DIFF, fileInfos);

    expect(result).toHaveLength(1);
    expect(result[0].additions).toBe(1);
    expect(result[0].deletions).toBe(1);
    // The "\ No newline" lines should not appear as diff lines
    const allLines = result[0].hunks.flatMap(h => h.lines);
    expect(allLines.every(l => !l.content.includes('No newline'))).toBe(true);
  });

  it('detects languages from extensions', () => {
    const goDiff = `diff --git a/main.go b/main.go
index abc1234..def5678 100644
--- a/main.go
+++ b/main.go
@@ -1 +1 @@
-package old
+package main
`;
    const fileInfos: PRFileInfo[] = [
      { path: 'main.go', status: 'modified', additions: 1, deletions: 1 },
    ];
    const result = parseDiff(goDiff, fileInfos);
    expect(result[0].language).toBe('go');
  });

  it('handles hunk count defaulting to 1 when omitted', () => {
    const diff = `diff --git a/file.txt b/file.txt
index abc1234..def5678 100644
--- a/file.txt
+++ b/file.txt
@@ -1 +1 @@
-old
+new
`;
    const fileInfos: PRFileInfo[] = [
      { path: 'file.txt', status: 'modified', additions: 1, deletions: 1 },
    ];
    const result = parseDiff(diff, fileInfos);

    expect(result[0].hunks[0].oldCount).toBe(1);
    expect(result[0].hunks[0].newCount).toBe(1);
  });

  it('returns empty array for empty diff', () => {
    expect(parseDiff('', [])).toEqual([]);
    expect(parseDiff('  \n  ', [])).toEqual([]);
  });

  it('handles multiple files in one diff', () => {
    const combined = SINGLE_FILE_DIFF + NEW_FILE_DIFF;
    const fileInfos: PRFileInfo[] = [
      { path: 'src/handler.ts', status: 'modified', additions: 2, deletions: 0 },
      { path: 'src/new-file.py', status: 'added', additions: 3, deletions: 0 },
    ];
    const result = parseDiff(combined, fileInfos);
    expect(result).toHaveLength(2);
    expect(result[0].path).toBe('src/handler.ts');
    expect(result[1].path).toBe('src/new-file.py');
  });

  it('tracks line numbers correctly', () => {
    const fileInfos: PRFileInfo[] = [
      { path: 'src/handler.ts', status: 'modified', additions: 2, deletions: 0 },
    ];
    const result = parseDiff(SINGLE_FILE_DIFF, fileInfos);
    const lines = result[0].hunks[0].lines;

    // First 3 are context lines starting at old:10, new:10
    expect(lines[0].type).toBe('context');
    expect(lines[0].oldLineNumber).toBe(10);
    expect(lines[0].newLineNumber).toBe(10);

    // Lines 3,4 are additions at new:13,14
    expect(lines[3].type).toBe('add');
    expect(lines[3].newLineNumber).toBe(13);
    expect(lines[4].type).toBe('add');
    expect(lines[4].newLineNumber).toBe(14);
  });
});
