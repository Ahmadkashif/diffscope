import { execFile } from 'node:child_process';
import { PRData, PRFileInfo } from './types.js';

export function run(cmd: string, args: string[], options?: { cwd?: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 50 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${cmd} failed: ${error.message}${stderr ? `\n${stderr}` : ''}`));
        return;
      }
      resolve(stdout);
    });
  });
}

export async function checkGhAvailable(): Promise<void> {
  try {
    await run('gh', ['--version']);
  } catch {
    throw new Error('gh CLI not found. Install: https://cli.github.com');
  }
  try {
    await run('gh', ['auth', 'status']);
  } catch {
    throw new Error('gh not authenticated. Run: gh auth login');
  }
}

export async function switchGhAccount(account: string): Promise<void> {
  try {
    await run('gh', ['auth', 'switch', '-u', account]);
  } catch (error) {
    throw new Error(
      `Failed to switch gh account to "${account}". ` +
      `Make sure you've logged in with: gh auth login\n` +
      `${error instanceof Error ? error.message : error}`
    );
  }
}

const STATUS_MAP: Record<string, PRFileInfo['status']> = {
  ADDED: 'added',
  MODIFIED: 'modified',
  DELETED: 'deleted',
  RENAMED: 'renamed',
  COPIED: 'added',
  CHANGED: 'modified',
  added: 'added',
  modified: 'modified',
  deleted: 'deleted',
  renamed: 'renamed',
};

export async function fetchPRData(owner: string, repo: string, prNumber: number): Promise<PRData> {
  const [metaRaw, diff] = await Promise.all([
    run('gh', [
      'pr', 'view', String(prNumber),
      '--repo', `${owner}/${repo}`,
      '--json', 'title,body,author,baseRefName,headRefName,files',
    ]),
    run('gh', [
      'pr', 'diff', String(prNumber),
      '--repo', `${owner}/${repo}`,
    ]),
  ]);

  const meta = JSON.parse(metaRaw);

  const files: PRFileInfo[] = (meta.files ?? []).map((f: Record<string, unknown>) => ({
    path: String(f.path),
    status: STATUS_MAP[String(f.status ?? 'MODIFIED')] ?? 'modified',
    additions: Number(f.additions ?? 0),
    deletions: Number(f.deletions ?? 0),
    previousPath: f.previousPath ? String(f.previousPath) : undefined,
  }));

  return {
    title: String(meta.title ?? ''),
    description: String(meta.body ?? ''),
    author: typeof meta.author === 'object' && meta.author !== null ? String((meta.author as Record<string, unknown>).login ?? '') : String(meta.author ?? ''),
    baseBranch: String(meta.baseRefName ?? ''),
    headBranch: String(meta.headRefName ?? ''),
    diff,
    files,
  };
}

export async function ensureRepoClone(owner: string, repo: string, headBranch: string, hostAlias?: string): Promise<string> {
  const targetDir = './target';

  // Check if target exists and has the right remote
  try {
    const remoteUrl = await run('git', ['-C', targetDir, 'remote', 'get-url', 'origin']);
    const normalizedRemote = remoteUrl.trim().toLowerCase();
    const isMatch = normalizedRemote.includes(`${owner}/${repo}`.toLowerCase());

    if (isMatch) {
      // Same repo — fetch and checkout
      await run('git', ['-C', targetDir, 'fetch', 'origin']);
      try {
        await run('git', ['-C', targetDir, 'checkout', headBranch]);
      } catch {
        await run('git', ['-C', targetDir, 'checkout', '-b', headBranch, `origin/${headBranch}`]);
      }
      await run('git', ['-C', targetDir, 'reset', '--hard', `origin/${headBranch}`]);
      return targetDir;
    }
  } catch {
    // target doesn't exist or isn't a git repo — will clone below
  }

  // Clone fresh
  const { rm } = await import('node:fs/promises');
  try {
    await rm(targetDir, { recursive: true, force: true });
  } catch { /* may not exist */ }

  if (hostAlias) {
    // Use git clone with SSH host alias for multi-account setups
    await run('git', ['clone', `git@${hostAlias}:${owner}/${repo}.git`, targetDir]);
  } else {
    await run('gh', ['repo', 'clone', `${owner}/${repo}`, targetDir]);
  }
  await run('git', ['-C', targetDir, 'checkout', headBranch]);

  return targetDir;
}
