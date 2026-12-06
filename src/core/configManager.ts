import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AUTO_REPO_MANAGERS, buildAutoRepoTemplate } from './auto.ts';
import {
  branchFocusFilePath,
  CONFIG_FILENAME,
  DEFAULT_COMMIT_TYPES,
  loadBranchDefaultFocus,
  loadRepoPinsConfig,
  normalizeConfig,
  normalizeRelPath,
  REPO_PINS_FILENAME,
  saveBranchDefaultFocus,
  saveRepoPinsConfig,
} from './config.ts';
import { git, gitOut } from './exec.ts';
import { detectRepoStack } from './nx.ts';
import { getRepoPath, listLocalRepos, updateWorkspace } from './state.ts';
import {
  CommitType,
  EXIT_ERROR,
  EXIT_USAGE,
  FocusGuardMode,
  RepoStack,
  ReposConfig,
  ReposError,
  WorkspaceContext,
} from './types.ts';

export interface ConfigTargetRepo {
  name: string;
  dir: string;
  isRoot: boolean;
  currentBranch: string;
}

export function listConfigurableRepos(ctx: WorkspaceContext): ConfigTargetRepo[] {
  const result: ConfigTargetRepo[] = [];
  const seenDirs = new Set<string>();

  // 1. Root / unification repo FIRST
  if (ctx.mode === 'root' && ctx.rootIsGitRepo) {
    const dir = path.resolve(ctx.rootDir);
    seenDirs.add(dir);
    result.push({
      name: ctx.rootName,
      dir,
      isRoot: true,
      currentBranch: gitOut(dir, ['branch', '--show-current']) || '(detached)',
    });
  } else if (ctx.orgMeta?.rootRepoPath && fs.existsSync(path.join(ctx.orgMeta.rootRepoPath, '.git'))) {
    const dir = path.resolve(ctx.orgMeta.rootRepoPath);
    seenDirs.add(dir);
    result.push({
      name: ctx.orgMeta.rootRepo || path.basename(dir),
      dir,
      isRoot: true,
      currentBranch: gitOut(dir, ['branch', '--show-current']) || '(detached)',
    });
  }

  // 2. Child / sibling local repos below
  for (const name of listLocalRepos(ctx)) {
    const dir = path.resolve(getRepoPath(ctx, name));
    if (seenDirs.has(dir)) continue;
    seenDirs.add(dir);
    result.push({
      name,
      dir,
      isRoot: false,
      currentBranch: gitOut(dir, ['branch', '--show-current']) || '(detached)',
    });
  }

  // Fallback if cwd is inside a git repo not yet in list
  if (ctx.repoDir) {
    const dir = path.resolve(ctx.repoDir);
    if (!seenDirs.has(dir)) {
      result.push({
        name: ctx.repoName || path.basename(dir),
        dir,
        isRoot: false,
        currentBranch: gitOut(dir, ['branch', '--show-current']) || '(detached)',
      });
    }
  }

  return result;
}

export interface RootBranchConfigSnapshot {
  kind: 'root';
  repoName: string;
  branch: string;
  configExists: boolean;
  config: ReposConfig;
}

export interface SubRepoBranchConfigSnapshot {
  kind: 'repo';
  repoName: string;
  branch: string;
  packageScripts: string[];
  detectedManager: string | null;
  stack: RepoStack;
  detectedStack: 'nx' | null;
  autoRepoExists: boolean;
  autoRepoManager: string | null;
  autoExists: boolean;
  commandsUp: string[];
  commandsDown: string[];
  commandsCommit: string[];
  autoMessage: string;
  focusPins: string[];
  toPins: string[];
  branchDefaultFocus: string | null;
}

export type BranchConfigSnapshot = RootBranchConfigSnapshot | SubRepoBranchConfigSnapshot;

export function detectPackageManager(dir: string): string | null {
  if (fs.existsSync(path.join(dir, 'bun.lock')) || fs.existsSync(path.join(dir, 'bun.lockb'))) return 'bun';
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'package-lock.json')) || fs.existsSync(path.join(dir, 'package.json'))) return 'npm';
  if (fs.existsSync(path.join(dir, 'uv.lock'))) return 'uv';
  if (fs.existsSync(path.join(dir, 'poetry.lock'))) return 'poetry';
  if (fs.existsSync(path.join(dir, 'requirements.txt'))) return 'pip';
  if (fs.existsSync(path.join(dir, 'pom.xml'))) return 'maven';
  if (fs.existsSync(path.join(dir, 'build.gradle')) || fs.existsSync(path.join(dir, 'build.gradle.kts'))) return 'gradle';
  if (fs.existsSync(path.join(dir, 'go.mod'))) return 'go';
  if (fs.existsSync(path.join(dir, 'Cargo.toml'))) return 'cargo';
  try {
    if (fs.readdirSync(dir).some((f) => f.endsWith('.csproj') || f.endsWith('.sln'))) return 'dotnet';
  } catch {
    /* ignore */
  }
  return null;
}

function readJsonFileSafe(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readSnapshotFromWorkDir(
  workDir: string,
  repoName: string,
  branch: string,
  isRoot: boolean,
  fallbackOrg: string
): BranchConfigSnapshot {
  if (isRoot) {
    const cfgPath = path.join(workDir, CONFIG_FILENAME);
    const raw = readJsonFileSafe(cfgPath);
    const config = normalizeConfig(raw || { org: fallbackOrg }, repoName, raw ? undefined : fallbackOrg);
    return {
      kind: 'root',
      repoName,
      branch,
      configExists: Boolean(raw),
      config,
    };
  }

  // Sub-repo snapshot
  const pkg = readJsonFileSafe(path.join(workDir, 'package.json'));
  const packageScripts =
    pkg?.scripts && typeof pkg.scripts === 'object' && !Array.isArray(pkg.scripts)
      ? Object.keys(pkg.scripts as Record<string, unknown>)
      : [];

  const autoRepoRaw = readJsonFileSafe(path.join(workDir, 'auto-repo.json'));
  let autoRepoManager: string | null = null;
  if (autoRepoRaw) {
    for (const [k, v] of Object.entries(autoRepoRaw)) {
      if (v === true) {
        const found = AUTO_REPO_MANAGERS.find((m) => m.key === k.trim().toLowerCase());
        if (found) {
          autoRepoManager = found.key;
          break;
        }
      }
    }
  }

  const autoRaw = readJsonFileSafe(path.join(workDir, 'auto.json'));
  const normList = (val: unknown): string[] => {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : typeof val === 'string' ? [val] : [];
    return arr.map((s) => String(s || '').trim().replace(/^npm\s+run\s+/i, '').trim()).filter(Boolean);
  };
  const pins = loadRepoPinsConfig(workDir);
  const branchDefaultFocus = loadBranchDefaultFocus(workDir, branch);

  return {
    kind: 'repo',
    repoName,
    branch,
    packageScripts,
    detectedManager: detectPackageManager(workDir),
    stack: pins.stack || 'auto',
    detectedStack: detectRepoStack(workDir),
    autoRepoExists: Boolean(autoRepoRaw),
    autoRepoManager,
    autoExists: Boolean(autoRaw),
    commandsUp: autoRaw ? normList(autoRaw.commands_up ?? autoRaw.command_up ?? autoRaw.commands) : [],
    commandsDown: autoRaw ? normList(autoRaw.commands_down ?? autoRaw.command_down) : [],
    commandsCommit: autoRaw ? normList(autoRaw.commands_commit ?? autoRaw.command_commit) : [],
    autoMessage: autoRaw ? String(autoRaw.message || autoRaw.commitMessage || '').trim() : '',
    focusPins: pins.focusPins,
    toPins: pins.toPins,
    branchDefaultFocus,
  };
}

function withBranchWorkDir<T>(
  repoDir: string,
  branch: string,
  fn: (workDir: string, isTempWorktree: boolean) => T
): T {
  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (current === branch) {
    return fn(repoDir, false);
  }

  const hasLocal = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).ok;
  const hasRemote = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).ok;
  if (!hasLocal && !hasRemote) {
    throw new ReposError(`La rama "${branch}" no existe en local ni en origin.`, EXIT_ERROR, 'BRANCH_NOT_FOUND');
  }

  const ref = hasLocal ? `refs/heads/${branch}` : `refs/remotes/origin/${branch}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-cfg-'));
  const add = git(repoDir, ['worktree', 'add', '--detach', tmpDir, ref], { nonInteractive: true });
  if (!add.ok) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw new ReposError(
      `No se pudo abrir worktree temporal para "${branch}": ${(add.stderr || add.stdout).trim()}`,
      EXIT_ERROR,
      'WORKTREE_FAILED'
    );
  }
  try {
    return fn(tmpDir, true);
  } finally {
    git(repoDir, ['worktree', 'remove', '--force', tmpDir], { nonInteractive: true });
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function loadBranchConfigSnapshot(
  ctx: WorkspaceContext,
  target: ConfigTargetRepo,
  branch: string
): BranchConfigSnapshot {
  return withBranchWorkDir(target.dir, branch, (workDir) =>
    readSnapshotFromWorkDir(workDir, target.name, branch, target.isRoot, ctx.config.org)
  );
}

export interface SaveConfigResult {
  repoName: string;
  branch: string;
  filesTouched: string[];
  committed: boolean;
  pushed: boolean;
  commitSha?: string;
  pushWarning?: string;
}

export interface RootConfigPatch {
  editor?: string;
  workspaceFile?: string;
  protectedBranches?: string[];
  exclude?: string[];
  include?: string[] | null;
  ignoreFiles?: Record<string, string[]>;
  focusGuard?: FocusGuardMode;
  commitSeparator?: string;
  commitTypes?: CommitType[];
}

export interface SubRepoConfigPatch {
  stack?: RepoStack;
  autoRepoManager?: string | null;
  commandsUp?: string[];
  commandsDown?: string[];
  commandsCommit?: string[];
  autoMessage?: string;
  focusPins?: string[];
  toPins?: string[];
  branchDefaultFocus?: string | null;
}

export function saveAndPushBranchConfig(
  ctx: WorkspaceContext,
  target: ConfigTargetRepo,
  branch: string,
  patch: RootConfigPatch | SubRepoConfigPatch,
  opts: { push?: boolean; nonInteractive?: boolean } = {}
): SaveConfigResult {
  const shouldPush = opts.push !== false;
  const nonInteractive = opts.nonInteractive ?? true;

  return withBranchWorkDir(target.dir, branch, (workDir, isTempWorktree) => {
    const touched: string[] = [];

    if (target.isRoot) {
      const p = patch as RootConfigPatch;
      const cfgPath = path.join(workDir, CONFIG_FILENAME);
      const existingRaw = readJsonFileSafe(cfgPath) || { org: ctx.config.org };
      const cur = normalizeConfig(existingRaw, target.name, existingRaw.org ? undefined : ctx.config.org);

      const nextDoc: Record<string, unknown> = {
        ...existingRaw,
        org: cur.org || ctx.config.org,
        workspaceFile: p.workspaceFile !== undefined ? p.workspaceFile : cur.workspaceFile,
        exclude: p.exclude !== undefined ? p.exclude : cur.exclude,
        include: p.include !== undefined ? p.include : cur.include,
        editor: p.editor !== undefined ? p.editor : cur.editor,
        protectedBranches: p.protectedBranches !== undefined ? p.protectedBranches : cur.protectedBranches,
        ignoreFiles: p.ignoreFiles !== undefined ? p.ignoreFiles : cur.ignoreFiles,
        focusGuard: p.focusGuard !== undefined ? p.focusGuard : cur.focusGuard,
        commit: {
          separator: p.commitSeparator !== undefined ? p.commitSeparator : cur.commit.separator,
          types: p.commitTypes !== undefined ? p.commitTypes : cur.commit.types.length ? cur.commit.types : DEFAULT_COMMIT_TYPES,
        },
      };
      fs.writeFileSync(cfgPath, JSON.stringify(nextDoc, null, 2) + '\n', 'utf8');
      touched.push(CONFIG_FILENAME);
    } else {
      const p = patch as SubRepoConfigPatch;

      // 1. auto-repo.json
      if (p.autoRepoManager !== undefined) {
        const tpl = buildAutoRepoTemplate();
        if (p.autoRepoManager) {
          const key = p.autoRepoManager.trim().toLowerCase();
          if (!Object.prototype.hasOwnProperty.call(tpl, key)) {
            throw new ReposError(`Gestor desconocido en auto-repo.json: "${p.autoRepoManager}".`, EXIT_USAGE);
          }
          tpl[key] = true;
        }
        fs.writeFileSync(path.join(workDir, 'auto-repo.json'), JSON.stringify(tpl, null, 2) + '\n', 'utf8');
        touched.push('auto-repo.json');
      }

      // 2. auto.json
      if (
        p.commandsUp !== undefined ||
        p.commandsDown !== undefined ||
        p.commandsCommit !== undefined ||
        p.autoMessage !== undefined
      ) {
        const curSnap = readSnapshotFromWorkDir(workDir, target.name, branch, false, ctx.config.org) as SubRepoBranchConfigSnapshot;
        const autoDoc: Record<string, unknown> = {
          commands_up: p.commandsUp !== undefined ? p.commandsUp : curSnap.commandsUp,
          commands_down: p.commandsDown !== undefined ? p.commandsDown : curSnap.commandsDown,
          commands_commit: p.commandsCommit !== undefined ? p.commandsCommit : curSnap.commandsCommit,
        };
        const msg = p.autoMessage !== undefined ? p.autoMessage.trim() : curSnap.autoMessage;
        if (msg) autoDoc.message = msg;
        fs.writeFileSync(path.join(workDir, 'auto.json'), JSON.stringify(autoDoc, null, 2) + '\n', 'utf8');
        touched.push('auto.json');
      }

      // 3. .repos.json (stack / focusPins / toPins)
      if (p.stack !== undefined || p.focusPins !== undefined || p.toPins !== undefined) {
        const pinsFile = path.join(workDir, REPO_PINS_FILENAME);
        const existedBefore = fs.existsSync(pinsFile);
        const curPins = loadRepoPinsConfig(workDir);
        saveRepoPinsConfig(workDir, {
          stack: p.stack !== undefined ? p.stack : curPins.stack,
          focusPins: p.focusPins !== undefined ? p.focusPins : curPins.focusPins,
          toPins: p.toPins !== undefined ? p.toPins : curPins.toPins,
        });
        if (existedBefore || fs.existsSync(pinsFile)) {
          touched.push(REPO_PINS_FILENAME);
        }
      }

      // 4. .repos/focus/<branch>.json (branch initial focus)
      if (p.branchDefaultFocus !== undefined) {
        const focusFile = branchFocusFilePath(workDir, branch);
        const relFocus = normalizeRelPath(path.relative(workDir, focusFile));
        if (p.branchDefaultFocus) {
          const clean = normalizeRelPath(p.branchDefaultFocus);
          const full = path.join(workDir, clean);
          if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
            throw new ReposError(`No existe la carpeta "${clean}" en ${target.name} (${branch}).`, EXIT_ERROR);
          }
          saveBranchDefaultFocus(workDir, branch, clean);
          touched.push(relFocus);
        } else if (fs.existsSync(focusFile)) {
          fs.unlinkSync(focusFile);
          touched.push(relFocus);
        }
      }
    }

    if (!touched.length) {
      return { repoName: target.name, branch, filesTouched: [], committed: false, pushed: false };
    }

    // Stage touched files (including deletions via git add -A -- <files>)
    const addRes = git(workDir, ['add', '-A', '--', ...touched], { nonInteractive });
    if (!addRes.ok) {
      throw new ReposError(
        `No se pudieron preparar los archivos de configuracion: ${(addRes.stderr || addRes.stdout).trim()}`,
        EXIT_ERROR
      );
    }

    const hasDiff = !git(workDir, ['diff', '--cached', '--quiet', '--', ...touched]).ok;
    let committed = false;
    let commitSha: string | undefined;

    if (hasDiff) {
      const msg = `chore${ctx.config.commit.separator}config: actualiza ${touched.join(', ')} (${branch})`;
      const cmRes = git(workDir, ['commit', '--only', '-m', msg, '--', ...touched], { nonInteractive });
      if (!cmRes.ok) {
        throw new ReposError(
          `Fallo el commit de configuracion en ${target.name} (${branch}): ${(cmRes.stderr || cmRes.stdout).trim()}`,
          EXIT_ERROR,
          'CONFIG_COMMIT_FAILED'
        );
      }
      committed = true;
      commitSha = gitOut(workDir, ['rev-parse', 'HEAD']);
    }

    let pushed = false;
    let pushWarning: string | undefined;
    if (shouldPush && committed && git(workDir, ['remote', 'get-url', 'origin']).ok) {
      const pushArgs = isTempWorktree
        ? ['push', 'origin', `HEAD:refs/heads/${branch}`]
        : git(workDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok
          ? ['push']
          : ['push', '-u', 'origin', branch];
      const ps = git(workDir, pushArgs, { nonInteractive });
      if (ps.ok) {
        pushed = true;
      } else {
        pushWarning = (ps.stderr || ps.stdout || 'Fallo el push al remoto').trim();
      }
    }

    // If edited via temp worktree, update local branch ref too so local repo stays synced
    if (isTempWorktree && committed && commitSha) {
      if (git(target.dir, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).ok) {
        git(target.dir, ['update-ref', `refs/heads/${branch}`, commitSha]);
      }
      if (pushed) {
        git(target.dir, ['fetch', 'origin', branch], { nonInteractive: true });
      }
    }

    try {
      updateWorkspace(ctx);
    } catch {
      /* ignore */
    }

    return {
      repoName: target.name,
      branch,
      filesTouched: touched,
      committed,
      pushed,
      commitSha: commitSha?.slice(0, 8),
      pushWarning,
    };
  });
}
