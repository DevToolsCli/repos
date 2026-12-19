import { execFile, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeDxContext } from './dxContext.ts';

export const IS_WIN = process.platform === 'win32';

export interface ExecResult {
  status: number;
  ok: boolean;
  stdout: string;
  stderr: string;
  error?: Error;
}

export interface ExecOptions {
  cwd?: string;
  stdio?: 'pipe' | 'inherit';
  env?: NodeJS.ProcessEnv;
  nonInteractive?: boolean;
  shell?: boolean;
}

export function buildEnv(opts?: ExecOptions): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = { ...process.env, ...(opts?.env || {}) };
  if (opts?.nonInteractive) {
    base.GIT_TERMINAL_PROMPT = '0';
    base.GCM_INTERACTIVE = 'never';
    if (!base.GIT_EDITOR) base.GIT_EDITOR = 'true';
  }
  return base;
}

export function runCommand(cmd: string, args: string[], opts: ExecOptions = {}): ExecResult {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: 'utf8',
    stdio: opts.stdio === 'inherit' ? 'inherit' : 'pipe',
    env: buildEnv(opts),
    shell: opts.shell ?? false,
  });
  const status = res.status === null ? 1 : res.status;
  return {
    status,
    ok: status === 0 && !res.error,
    stdout: typeof res.stdout === 'string' ? res.stdout : '',
    stderr: typeof res.stderr === 'string' ? res.stderr : '',
    error: res.error,
  };
}

export function git(cwd: string, args: string[], opts: Omit<ExecOptions, 'cwd'> = {}): ExecResult {
  return runCommand('git', args, { ...opts, cwd });
}

export function gitOut(cwd: string, args: string[], opts: Omit<ExecOptions, 'cwd'> = {}): string {
  return git(cwd, args, opts).stdout.trim();
}

export function gh(cwd: string, args: string[], opts: Omit<ExecOptions, 'cwd'> = {}): ExecResult {
  return runCommand('gh', args, { ...opts, cwd });
}

export function runCommandAsync(
  cmd: string,
  args: string[],
  opts: ExecOptions = {}
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: buildEnv(opts),
      shell: opts.shell ?? false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (error) => {
      resolve({ status: 1, ok: false, stdout, stderr, error });
    });
    child.on('close', (code) => {
      const status = code === null ? 1 : code;
      resolve({ status, ok: status === 0, stdout, stderr });
    });
  });
}

export function gitAsync(
  cwd: string,
  args: string[],
  opts: { nonInteractive?: boolean } = {}
): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        env: buildEnv({ nonInteractive: opts.nonInteractive ?? true }),
      },
      (err, stdout, stderr) => {
        const status = err && typeof (err as NodeJS.ErrnoException & { code?: number }).code === 'number'
          ? Number((err as NodeJS.ErrnoException & { code?: number }).code)
          : err
            ? 1
            : 0;
        resolve({
          status,
          ok: !err,
          stdout: stdout || '',
          stderr: stderr || '',
          error: err ?? undefined,
        });
      }
    );
  });
}

export function openInBrowser(cwd: string, url?: string, prNumber?: number): boolean {
  if (prNumber) {
    const r = gh(cwd, ['pr', 'view', String(prNumber), '--web']);
    if (r.ok) return true;
  }
  if (!url) return false;
  if (IS_WIN) return runCommand('cmd', ['/c', 'start', '', url], { cwd }).ok;
  if (process.platform === 'darwin') return runCommand('open', [url], { cwd }).ok;
  return runCommand('xdg-open', [url], { cwd }).ok;
}

export function openInEditor(editor: string, cwd: string, targets: string[], detached = false): ExecResult {
  const quoted = IS_WIN ? targets.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : targets;
  if (detached) {
    const child = spawn(editor, quoted, { cwd, detached: true, stdio: 'ignore', shell: IS_WIN });
    child.on('error', () => {});
    child.unref();
    return { status: 0, ok: true, stdout: '', stderr: '' };
  }
  return runCommand(editor, quoted, { cwd, shell: IS_WIN });
}

export function isSamePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return IS_WIN ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function writeCdTarget(dir: string): boolean {
  writeDxContext({ targetDir: dir, source: 'cd' });
  const cdFile = process.env.REPOS_CD_FILE;
  if (!cdFile) return false;
  try {
    fs.writeFileSync(cdFile, dir + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function openInteractiveShell(dir: string): ExecResult {
  if (!fs.existsSync(dir)) {
    return { status: 1, ok: false, stdout: '', stderr: `Directory does not exist: ${dir}` };
  }
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of [
    'MSYSTEM',
    'SHLVL',
    'GIT_PREFIX',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_EXEC_PATH',
    'GIT_CONFIG_PARAMETERS',
  ]) {
    delete env[k];
  }
  let shellCmd: string;
  let shellArgs: string[] = [];
  if (IS_WIN) {
    shellCmd = 'powershell.exe';
    shellArgs = ['-NoLogo'];
  } else {
    let userShell = '';
    try {
      userShell = os.userInfo().shell || '';
    } catch {
      userShell = '';
    }
    shellCmd = userShell || process.env.SHELL || '/bin/sh';
  }
  const res = runCommand(shellCmd, shellArgs, { cwd: dir, stdio: 'inherit', env });
  if (IS_WIN && res.error) {
    return runCommand(process.env.COMSPEC || 'cmd.exe', [], { cwd: dir, stdio: 'inherit', env });
  }
  return res;
}
