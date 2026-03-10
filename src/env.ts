import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnv(): void {
  const envPath = resolve(process.cwd(), '.env');
  let content: string;
  try {
    content = readFileSync(envPath, 'utf-8');
  } catch {
    return; // No .env file — that's fine
  }

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();

    // Don't override existing env vars
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function getHostAlias(): string | undefined {
  const alias = process.env.GH_HOST_ALIAS;
  return alias && alias.trim() ? alias.trim() : undefined;
}

export function getGhAccount(): string | undefined {
  const account = process.env.GH_ACCOUNT;
  return account && account.trim() ? account.trim() : undefined;
}
