import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DX_CONTEXT_FILENAME = 'dx-context.json';

export interface DxContextRecord {
  repoDir: string;
  repoName: string;
  targetDir: string;
  branch: string;
  source: string;
  updatedAt: number;
}

function resolveDataDir(): string {
  if (process.env.REPOS_DATA_DIR) return path.resolve(process.env.REPOS_DATA_DIR);
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos');
}

export function dxContextFilePath(): string {
  return path.join(resolveDataDir(), DX_CONTEXT_FILENAME);
}

function runGitShort(cwd: string, args: string[]): string | null {
  try {
    const res = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 3000,
    });
    if (res.status !== 0 || !res.stdout) return null;
    return res.stdout.trim() || null;
  } catch {
    return null;
  }
}

export function resolveGitContextForDir(
  dir: string
): { repoDir: string; repoName: string; branch: string } | null {
  if (!dir) return null;
  const absDir = path.resolve(dir);
  if (!fs.existsSync(absDir)) return null;
  const top = runGitShort(absDir, ['rev-parse', '--show-toplevel']);
  if (!top) return null;
  const repoDir = path.resolve(top);
  const branch = runGitShort(repoDir, ['branch', '--show-current']) || 'HEAD';
  return {
    repoDir,
    repoName: path.basename(repoDir),
    branch,
  };
}

/**
 * Persists the terminal's currently selected repo/branch/folder so the VS Code DX
 * extension can immediately sync both the Circuit Graph and PR Kanban panels.
 * Never throws: failures are silently ignored to keep CLI workflows uninterrupted.
 */
export function writeDxContext(entry: {
  targetDir: string;
  repoDir?: string;
  repoName?: string;
  branch?: string;
  source?: string;
}): DxContextRecord | null {
  if (process.env.REPOS_DISABLE_DX_SYNC === '1') return null;
  try {
    const absTarget = path.resolve(entry.targetDir);
    let repoDir = entry.repoDir ? path.resolve(entry.repoDir) : '';
    let repoName = entry.repoName?.trim() || '';
    let branch = entry.branch?.trim() || '';

    if (!repoDir || !branch) {
      const resolved = resolveGitContextForDir(repoDir || absTarget);
      if (resolved) {
        if (!repoDir) repoDir = resolved.repoDir;
        if (!repoName) repoName = resolved.repoName;
        if (!branch) branch = resolved.branch;
      }
    }

    if (!repoDir) return null;
    if (!repoName) repoName = path.basename(repoDir);
    if (!branch) branch = 'HEAD';

    const record: DxContextRecord = {
      repoDir,
      repoName,
      targetDir: absTarget,
      branch,
      source: entry.source || 'cli',
      updatedAt: Date.now(),
    };

    const filePath = dxContextFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        /* ignore */
      }
    }
    return record;
  } catch {
    return null;
  }
}

export function readDxContext(): DxContextRecord | null {
  try {
    const filePath = dxContextFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<DxContextRecord>;
    if (!raw || typeof raw.repoDir !== 'string' || !raw.repoDir.trim()) return null;
    return {
      repoDir: path.resolve(raw.repoDir),
      repoName: typeof raw.repoName === 'string' && raw.repoName.trim() ? raw.repoName : path.basename(raw.repoDir),
      targetDir: typeof raw.targetDir === 'string' && raw.targetDir.trim() ? path.resolve(raw.targetDir) : path.resolve(raw.repoDir),
      branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch : 'HEAD',
      source: typeof raw.source === 'string' ? raw.source : 'cli',
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    };
  } catch {
    return null;
  }
}
