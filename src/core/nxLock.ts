import fs from 'node:fs';
import path from 'node:path';
import { gitPathFor } from './config.ts';

export const NX_LOCK_FILENAME = 'repos-nx-install.lock';
const LOCK_MAX_AGE_MS = 15 * 60 * 1000;
const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));

interface NxInstallLock {
  pid: number;
  startedAt: number;
}

function sleepSync(ms: number): void {
  try {
    Atomics.wait(SLEEP_ARR, 0, 0, Math.max(1, ms));
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      /* fallback */
    }
  }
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

export function nxLockFilePath(repoDir: string): string | null {
  return gitPathFor(repoDir, NX_LOCK_FILENAME);
}

export function isNxInstallRunning(repoDir: string): boolean {
  const lockFile = nxLockFilePath(repoDir);
  if (!lockFile || !fs.existsSync(lockFile)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as Partial<NxInstallLock>;
    const pid = Number(raw.pid);
    const startedAt = Number(raw.startedAt || 0);
    const expired = Date.now() - startedAt > LOCK_MAX_AGE_MS;
    if (!expired && isPidAlive(pid)) {
      return true;
    }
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

export function acquireNxLock(repoDir: string): string | null {
  const lockFile = nxLockFilePath(repoDir);
  if (!lockFile) return null;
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

export function releaseNxLock(lockFile: string | null): void {
  if (!lockFile) return;
  try {
    fs.unlinkSync(lockFile);
  } catch {
    /* ignore */
  }
}

/**
 * Waits until any active background Nx dependency installation in `repoDir` finishes.
 * Returns immediately (0 ms) when no lock is active.
 */
export function waitForNxInstallLock(repoDir: string, timeoutMs = 180_000): boolean {
  if (!isNxInstallRunning(repoDir)) return true;
  const deadline = Date.now() + Math.max(500, timeoutMs);
  while (Date.now() < deadline) {
    if (!isNxInstallRunning(repoDir)) return true;
    sleepSync(200);
  }
  return !isNxInstallRunning(repoDir);
}

/**
 * Serializes foreground package-manager installs and npm hooks against background Nx installs
 * so two processes never mutate/read `node_modules/` simultaneously.
 */
export function withNxInstallLock<T>(
  repoDir: string,
  fn: () => T,
  opts: { timeoutMs?: number } = {}
): T {
  const lockPath = nxLockFilePath(repoDir);
  if (!lockPath) return fn();

  waitForNxInstallLock(repoDir, opts.timeoutMs ?? 180_000);
  const acquired = acquireNxLock(repoDir);
  try {
    return fn();
  } finally {
    releaseNxLock(acquired);
  }
}
