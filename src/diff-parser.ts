import { ParsedFile, DiffHunk, DiffLine, PRFileInfo } from './types.js';

const LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.rb': 'ruby',
  '.php': 'php',
  '.cs': 'csharp',
  '.cpp': 'cpp', '.cc': 'cpp', '.h': 'cpp',
  '.swift': 'swift',
  '.kt': 'kotlin',
  '.scala': 'scala',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml',
  '.toml': 'toml', '.md': 'markdown',
};

const SKIP_PATTERNS = [
  /\.lock$/,
  /\.min\.js$/,
  /\.min\.css$/,
  /\.generated\./,
  /\.pb\.go$/,
  /package-lock\.json$/,
  /yarn\.lock$/,
  /pnpm-lock\.yaml$/,
];

function detectLanguage(path: string): string {
  const ext = path.match(/\.[^.]+$/)?.[0] ?? '';
  return LANGUAGE_MAP[ext] ?? 'unknown';
}

function shouldSkip(path: string): string | undefined {
  for (const pattern of SKIP_PATTERNS) {
    if (pattern.test(path)) {
      return `Skipped: matches ${pattern.source}`;
    }
  }
  return undefined;
}

function parseFilePath(header: string): { oldPath: string; newPath: string } {
  // diff --git a/path/to/file b/path/to/file
  const match = header.match(/^diff --git a\/(.+?) b\/(.+)$/);
  if (match) {
    return { oldPath: match[1], newPath: match[2] };
  }
  return { oldPath: '', newPath: '' };
}

function parseHunkHeader(line: string): { oldStart: number; oldCount: number; newStart: number; newCount: number } {
  // @@ -oldStart,oldCount +newStart,newCount @@
  const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
  if (!match) {
    return { oldStart: 0, oldCount: 0, newStart: 0, newCount: 0 };
  }
  return {
    oldStart: parseInt(match[1], 10),
    oldCount: match[2] !== undefined ? parseInt(match[2], 10) : 1,
    newStart: parseInt(match[3], 10),
    newCount: match[4] !== undefined ? parseInt(match[4], 10) : 1,
  };
}

export function parseDiff(rawDiff: string, fileInfos: PRFileInfo[]): ParsedFile[] {
  if (!rawDiff.trim()) return [];

  const fileInfoMap = new Map(fileInfos.map(f => [f.path, f]));

  // Split on "diff --git" boundaries
  const fileSections = rawDiff.split(/^(?=diff --git )/m).filter(s => s.trim());

  const parsedFiles: ParsedFile[] = [];

  for (const section of fileSections) {
    const lines = section.split('\n');
    const headerLine = lines[0];
    const { newPath } = parseFilePath(headerLine);

    if (!newPath) continue;

    const skipReason = shouldSkip(newPath);
    const fileInfo = fileInfoMap.get(newPath);

    // Check for binary files
    const isBinary = lines.some(l => l.startsWith('Binary files'));
    if (isBinary) {
      parsedFiles.push({
        path: newPath,
        language: detectLanguage(newPath),
        status: fileInfo?.status ?? 'modified',
        hunks: [],
        additions: 0,
        deletions: 0,
        rawPatch: section,
        skipped: true,
        skipReason: 'Binary file',
      });
      continue;
    }

    // Parse hunks
    const hunks: DiffHunk[] = [];
    let currentHunk: DiffHunk | null = null;
    let oldLine = 0;
    let newLine = 0;
    let additions = 0;
    let deletions = 0;

    for (const line of lines) {
      if (line.startsWith('@@')) {
        const { oldStart, oldCount, newStart, newCount } = parseHunkHeader(line);
        currentHunk = {
          oldStart, oldCount, newStart, newCount,
          header: line,
          lines: [],
        };
        hunks.push(currentHunk);
        oldLine = oldStart;
        newLine = newStart;
      } else if (currentHunk) {
        if (line === '\\ No newline at end of file') {
          continue;
        }
        if (line.startsWith('+')) {
          const diffLine: DiffLine = {
            type: 'add',
            content: line.slice(1),
            newLineNumber: newLine,
          };
          currentHunk.lines.push(diffLine);
          newLine++;
          additions++;
        } else if (line.startsWith('-')) {
          const diffLine: DiffLine = {
            type: 'delete',
            content: line.slice(1),
            oldLineNumber: oldLine,
          };
          currentHunk.lines.push(diffLine);
          oldLine++;
          deletions++;
        } else if (line.startsWith(' ')) {
          const diffLine: DiffLine = {
            type: 'context',
            content: line.slice(1),
            oldLineNumber: oldLine,
            newLineNumber: newLine,
          };
          currentHunk.lines.push(diffLine);
          oldLine++;
          newLine++;
        }
      }
    }

    parsedFiles.push({
      path: newPath,
      language: detectLanguage(newPath),
      status: fileInfo?.status ?? 'modified',
      hunks,
      additions,
      deletions,
      rawPatch: section,
      skipped: skipReason !== undefined,
      skipReason,
    });
  }

  return parsedFiles;
}
