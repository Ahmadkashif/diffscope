export interface PRData {
  title: string;
  description: string;
  author: string;
  baseBranch: string;
  headBranch: string;
  diff: string;
  files: PRFileInfo[];
}

export interface PRFileInfo {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  previousPath?: string;
}

export interface ParsedFile {
  path: string;
  language: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  rawPatch: string;
  skipped?: boolean;
  skipReason?: string;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'add' | 'delete' | 'context';
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface Lens {
  name: string;
  slug: string;
  description: string;
  buildPrompt(context: LensContext): string;
  parseResponse(raw: string): LensResult;
}

export interface LensContext {
  pr: {
    title: string;
    description: string;
    author: string;
    baseBranch: string;
  };
  file?: ParsedFile;
  fileContent?: string;
  allFiles?: ParsedFile[];
  priorFindings?: LensFinding[];
}

export interface LensResult {
  status: 'success' | 'error';
  findings: LensFinding[];
  error?: string;
}

export interface LensFinding {
  comment: string;
  file?: string;
  lineRef?: string;
  severity?: 'critical' | 'major' | 'minor';
}

export interface ReviewResults {
  fileResults: Map<string, { lens: string; result: LensResult }[]>;
  synthesisResult?: LensResult;
  warnings: string[];
}
