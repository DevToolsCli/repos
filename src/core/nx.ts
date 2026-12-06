import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AUTO_REPO_MANAGERS, AutoRepoManager, loadAutoRepoManager } from './auto.ts';
import { gitPathFor, loadRepoPinsConfig } from './config.ts';
import { IS_WIN, runCommand } from './exec.ts';
import { RepoStack } from './types.ts';

const JS_MANAGER_KEYS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const STATE_FILENAME = 'repos-nx-install.json';
const LOCK_FILENAME = 'repos-nx-install.lock';
const LOG_FILENAME = 'repos-nx-install.log';
const LOCK_MAX_AGE_MS = 15 * 60 * 1000;

const ROOT_DEP_FILES = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'nx.json',
  '.npmrc',
];

const SKIP_SCAN_DIRS = new Set([
  'node_modules',
  '.git',
  '.nx',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  'tmp',
  '.angular',
  '.svelte-kit',
]);

interface NxInstallState {
  hash: string;
  manager: string;
  updatedAt: string;
}

interface NxInstallLock {
  pid: number;
  startedAt: number;
}

function readJsonSafe(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function detectRepoStack(repoDir: string): 'nx' | null {
  if (!repoDir || !fs.existsSync(repoDir)) return null;
  if (fs.existsSync(path.join(repoDir, 'nx.json'))) return 'nx';

  const pkg = readJsonSafe(path.join(repoDir, 'package.json'));
  if (!pkg) return null;

  const checkDeps = (obj: unknown): boolean => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    for (const dep of Object.keys(obj as Record<string, unknown>)) {
      if (dep === 'nx' || dep.startsWith('@nx/') || dep.startsWith('@nrwl/')) return true;
    }
    return false;
  };
  return checkDeps(pkg.devDependencies) || checkDeps(pkg.dependencies) ? 'nx' : null;
}

export function resolveRepoStack(repoDir: string): {
  configured: RepoStack;
  detected: 'nx' | null;
  effective: 'nx' | null;
} {
  const configured: RepoStack = loadRepoPinsConfig(repoDir).stack || 'auto';
  const detected = detectRepoStack(repoDir);
  if (configured === 'none') return { configured, detected, effective: null };
  if (configured === 'nx') return { configured, detected, effective: 'nx' };
  return { configured, detected, effective: detected };
}

export function isNxRepo(repoDir: string): boolean {
  return resolveRepoStack(repoDir).effective === 'nx';
}

function findJsManagerByKey(key: string): AutoRepoManager | null {
  const norm = key.trim().toLowerCase();
  if (!JS_MANAGER_KEYS.has(norm)) return null;
  return AUTO_REPO_MANAGERS.find((m) => m.key === norm) || null;
}

export function resolveNxPackageManager(repoDir: string): AutoRepoManager {
  // 1. Explicit auto-repo.json setting takes top priority
  try {
    const configured = loadAutoRepoManager(repoDir);
    if (configured && JS_MANAGER_KEYS.has(configured.key)) {
      return configured;
    }
  } catch {
    /* invalid auto-repo.json falls back to detection */
  }

  // 2. package.json "packageManager" field (Corepack standard)
  const pkg = readJsonSafe(path.join(repoDir, 'package.json'));
  if (pkg && typeof pkg.packageManager === 'string') {
    const pmName = pkg.packageManager.split('@')[0]?.trim().toLowerCase() || '';
    const found = findJsManagerByKey(pmName);
    if (found) return found;
  }

  // 3. Lockfiles in repo root
  if (fs.existsSync(path.join(repoDir, 'pnpm-lock.yaml')) || fs.existsSync(path.join(repoDir, 'pnpm-workspace.yaml'))) {
    return findJsManagerByKey('pnpm')!;
  }
  if (fs.existsSync(path.join(repoDir, 'yarn.lock'))) {
    return findJsManagerByKey('yarn')!;
  }
  if (fs.existsSync(path.join(repoDir, 'bun.lock')) || fs.existsSync(path.join(repoDir, 'bun.lockb'))) {
    return findJsManagerByKey('bun')!;
  }
  return findJsManagerByKey('npm')!;
}

function collectNestedPackageJsons(rootDir: string, currentDir: string, depth: number, out: string[]): void {
  if (depth > 4) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (ent.name.startsWith('.') || SKIP_SCAN_DIRS.has(ent.name)) continue;
    const full = path.join(currentDir, ent.name);
    if (ent.isDirectory()) {
      // Do not descend into nested git repos
      if (fs.existsSync(path.join(full, '.git'))) continue;
      collectNestedPackageJsons(rootDir, full, depth + 1, out);
    } else if (ent.isFile() && ent.name === 'package.json' && depth > 0) {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
}

export function computeNxDepsFingerprint(repoDir: string, managerKey: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(`manager:${managerKey}\n`);

  for (const rel of ROOT_DEP_FILES) {
    const full = path.join(repoDir, rel);
    if (!fs.existsSync(full)) continue;
    try {
      const buf = fs.readFileSync(full);
      hash.update(`root:${rel}:${buf.length}\n`);
      hash.update(buf);
      hash.update('\n');
    } catch {
      /* ignore unreadable */
    }
  }

  const nestedPkgs: string[] = [];
  collectNestedPackageJsons(repoDir, repoDir, 0, nestedPkgs);
  nestedPkgs.sort();

  for (const rel of nestedPkgs) {
    const full = path.join(repoDir, rel);
    try {
      const buf = fs.readFileSync(full);
      hash.update(`pkg:${rel}:${buf.length}\n`);
      hash.update(buf);
      hash.update('\n');
    } catch {
      /* ignore */
    }
  }

  return hash.digest('hex');
}

function stateFilePath(repoDir: string): string | null {
  return gitPathFor(repoDir, STATE_FILENAME);
}

function lockFilePath(repoDir: string): string | null {
  return gitPathFor(repoDir, LOCK_FILENAME);
}

function logFilePath(repoDir: string): string | null {
  return gitPathFor(repoDir, LOG_FILENAME);
}

function readNxState(repoDir: string): NxInstallState | null {
  const file = stateFilePath(repoDir);
  if (!file || !fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<NxInstallState>;
    if (typeof parsed.hash === 'string' && typeof parsed.manager === 'string') {
      return {
        hash: parsed.hash,
        manager: parsed.manager,
        updatedAt: parsed.updatedAt || '',
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeNxState(repoDir: string, state: NxInstallState): void {
  const file = stateFilePath(repoDir);
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n', 'utf8');
  } catch {
    /* ignore */
  }
}

export function recordNxRootInstalled(repoDir: string, managerKey?: string): void {
  if (!isNxRepo(repoDir)) return;
  if (!fs.existsSync(path.join(repoDir, 'node_modules'))) return;
  const mgrKey = managerKey || resolveNxPackageManager(repoDir).key;
  const hash = computeNxDepsFingerprint(repoDir, mgrKey);
  writeNxState(repoDir, {
    hash,
    manager: mgrKey,
    updatedAt: new Date().toISOString(),
  });
}

export function isNxRootUpToDate(repoDir: string): boolean {
  if (!isNxRepo(repoDir)) return true;
  if (!fs.existsSync(path.join(repoDir, 'node_modules'))) return false;
  const saved = readNxState(repoDir);
  if (!saved) return false;
  const mgr = resolveNxPackageManager(repoDir);
  if (saved.manager !== mgr.key) return false;
  const currentHash = computeNxDepsFingerprint(repoDir, mgr.key);
  return saved.hash === currentHash;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export function isNxInstallRunning(repoDir: string): boolean {
  const lockFile = lockFilePath(repoDir);
  if (!lockFile || !fs.existsSync(lockFile)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as Partial<NxInstallLock>;
    const pid = Number(raw.pid);
    const startedAt = Number(raw.startedAt || 0);
    const expired = Date.now() - startedAt > LOCK_MAX_AGE_MS;
    if (!expired && isPidAlive(pid)) {
      return true;
    }
    // Stale lock -> clean it up
    fs.unlinkSync(lockFile);
  } catch {
    try {
      fs.unlinkSync(lockFile);
    } catch {
      /* ignore */
    }
  }
  return false;
}

function acquireNxLock(repoDir: string): string | null {
  const lockFile = lockFilePath(repoDir);
  if (!lockFile) return null;
  // Clean stale lock if needed before trying atomic create
  if (isNxInstallRunning(repoDir)) return null;
  try {
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    const payload: NxInstallLock = { pid: process.pid, startedAt: Date.now() };
    fs.writeFileSync(lockFile, JSON.stringify(payload), { flag: 'wx', encoding: 'utf8' });
    return lockFile;
  } catch {
    return null;
  }
}

function releaseNxLock(lockFile: string | null): void {
  if (!lockFile) return;
  try {
    fs.unlinkSync(lockFile);
  } catch {
    /* ignore */
  }
}

export interface NxSyncResult {
  ran: boolean;
  ok: boolean;
  manager?: string;
  hash?: string;
  reason?: string;
}

export function runNxRootInstallSync(repoDir: string): NxSyncResult {
  const absDir = path.resolve(repoDir);
  if (!isNxRepo(absDir)) {
    return { ran: false, ok: true, reason: 'not-nx' };
  }
  if (isNxRootUpToDate(absDir)) {
    return { ran: false, ok: true, reason: 'up-to-date' };
  }
  const lockFile = acquireNxLock(absDir);
  if (!lockFile) {
    return { ran: false, ok: true, reason: 'already-running' };
  }

  try {
    // Double-check after acquiring lock
    if (isNxRootUpToDate(absDir)) {
      return { ran: false, ok: true, reason: 'up-to-date' };
    }
    const mgr = resolveNxPackageManager(absDir);
    const hashBefore = computeNxDepsFingerprint(absDir, mgr.key);

    const res = runCommand(mgr.cmd, mgr.args, {
      cwd: absDir,
      stdio: 'pipe',
      shell: IS_WIN,
      nonInteractive: true,
    });

    const logFile = logFilePath(absDir);
    if (logFile) {
      try {
        const logText = [
          `[${new Date().toISOString()}] ${mgr.label} (status=${res.status})`,
          res.stdout.trim(),
          res.stderr.trim(),
        ]
          .filter(Boolean)
          .join('\n');
        fs.writeFileSync(logFile, logText + '\n', 'utf8');
      } catch {
        /* ignore */
      }
    }

    if (!res.ok) {
      return { ran: true, ok: false, manager: mgr.key, reason: `exit-${res.status}` };
    }

    // Recompute hash in case install updated lockfile (e.g. npm install / pnpm install)
    const hashAfter = computeNxDepsFingerprint(absDir, mgr.key);
    writeNxState(absDir, {
      hash: hashAfter || hashBefore,
      manager: mgr.key,
      updatedAt: new Date().toISOString(),
    });
    return { ran: true, ok: true, manager: mgr.key, hash: hashAfter };
  } finally {
    releaseNxLock(lockFile);
  }
}

function buildSelfWorkerCommand(repoDir: string): { cmd: string; args: string[] } {
  const scriptArg = process.argv[1];
  const isScriptRun =
    Boolean(scriptArg) &&
    !scriptArg.startsWith('/$bunfs/') &&
    /\.(tsx?|jsx?|mjs|cjs)$/i.test(scriptArg) &&
    fs.existsSync(scriptArg);

  if (isScriptRun) {
    return {
      cmd: process.execPath,
      args: [scriptArg, '__nx-sync', repoDir],
    };
  }
  return {
    cmd: process.execPath,
    args: ['__nx-sync', repoDir],
  };
}

/**
 * Silently checks whether an Nx repo's root dependencies are out of date and,
 * if so, spawns a detached background worker to run npm/pnpm/yarn/bun install
 * in the repo root without showing anything to the developer.
 */
export function triggerNxAutoInstall(repoDir: string): boolean {
  try {
    if (process.env.REPOS_DISABLE_NX_AUTO === '1') return false;
    if (!repoDir) return false;
    const absDir = path.resolve(repoDir);
    if (!fs.existsSync(absDir)) return false;
    if (!isNxRepo(absDir)) return false;
    if (isNxRootUpToDate(absDir)) return false;
    if (isNxInstallRunning(absDir)) return false;

    if (process.env.REPOS_NX_SYNC_FOREGROUND === '1') {
      const res = runNxRootInstallSync(absDir);
      return res.ran;
    }

    const { cmd, args } = buildSelfWorkerCommand(absDir);
    const child = spawn(cmd, args, {
      cwd: absDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        REPOS_SKIP_SETUP: '1',
        REPOS_NON_INTERACTIVE: '1',
        REPOS_DISABLE_NX_AUTO: '1',
      },
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
