import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listBranches, listChanges } from './branch.ts';
import { git, gitOut } from './exec.ts';
import { getRepoPath, listLocalRepos, loadState } from './state.ts';
import { BranchInfo, EXIT_ERROR, EXIT_USAGE, ReposError, WorkspaceContext } from './types.ts';

export type CopyOperationMode = 'copy' | 'move';

export interface OriginEntry {
  name: string;
  absPath: string;
  relFromBase: string;
  isDir: boolean;
}

export interface DestRepoOption {
  name: string;
  dir: string;
  currentBranch: string;
  isCurrent: boolean;
}

export interface DestFolderEntry {
  name: string;
  relPath: string;
}

export interface ResolvedCopyTarget {
  originDir: string;
  preselectedPaths: string[];
  destRepo?: DestRepoOption;
  destBranch?: string;
  destSubfolder?: string;
}

export interface ExecuteCopyOptions {
  /** Absolute paths of selected source files and/or directories. */
  sourcePaths: string[];
  /** Base directory for preserving relative names (defaults to parent of each source item). */
  sourceBaseDir?: string;
  /** Source git repository directory if origin is inside a repo (used for move cleanup). */
  sourceRepoDir?: string | null;
  sourceRepoName?: string | null;
  /** Destination repository info. */
  destRepoDir: string;
  destRepoName: string;
  /** Base branch in destination repo (e.g. 'main' or selected branch). */
  destBaseBranch: string;
  /** When true, creates `newBranchName` from `destBaseBranch`; otherwise commits directly onto `destBaseBranch`. */
  createNewBranch: boolean;
  newBranchName?: string;
  /** Destination subfolder relative to destination repo root ('' = repo root). */
  destSubfolder: string;
  /** 'copy' keeps source files; 'move' removes source files after destination commit+push succeeds. */
  mode: CopyOperationMode;
  /** Commit message (auto-generated if omitted). */
  commitMessage?: string;
  /** Push changes to origin (default: true). */
  push?: boolean;
  nonInteractive?: boolean;
}

export interface ExecuteCopyResult {
  mode: CopyOperationMode;
  destRepoName: string;
  destRepoDir: string;
  targetBranch: string;
  createdNewBranch: boolean;
  destSubfolder: string;
  copiedFiles: string[];
  commitSha: string;
  commitMessage: string;
  pushed: boolean;
  pushWarning?: string;
  localSynced: boolean;
  removedSources: string[];
  sourceCommitted?: boolean;
  sourcePushed?: boolean;
}

const SKIP_ORIGIN_NAMES = new Set(['.git', 'node_modules']);

export function listOriginEntries(dir: string, baseDir = dir): OriginEntry[] {
  const absDir = path.resolve(dir);
  if (!fs.existsSync(absDir)) return [];
  let raw: fs.Dirent[];
  try {
    raw = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs: OriginEntry[] = [];
  const files: OriginEntry[] = [];
  for (const ent of raw) {
    if (SKIP_ORIGIN_NAMES.has(ent.name)) continue;
    const absPath = path.join(absDir, ent.name);
    const relFromBase = path.relative(baseDir, absPath).replace(/\\/g, '/');
    if (ent.isDirectory()) {
      dirs.push({ name: ent.name, absPath, relFromBase, isDir: true });
    } else if (ent.isFile() || ent.isSymbolicLink()) {
      files.push({ name: ent.name, absPath, relFromBase, isDir: false });
    }
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

export function listDestinationRepos(ctx: WorkspaceContext): DestRepoOption[] {
  const seen = new Map<string, DestRepoOption>();
  const state = loadState(ctx);
  const workSet = new Set(state?.work || []);
  const localNames = listLocalRepos(ctx);

  for (const name of localNames) {
    const dir = getRepoPath(ctx, name);
    if (!fs.existsSync(path.join(dir, '.git'))) continue;
    seen.set(name, {
      name,
      dir,
      currentBranch: gitOut(dir, ['branch', '--show-current']) || 'main',
      isCurrent: Boolean(ctx.repoDir && path.resolve(ctx.repoDir) === path.resolve(dir)),
    });
  }

  if (ctx.repoDir && ctx.repoName && !seen.has(ctx.repoName)) {
    seen.set(ctx.repoName, {
      name: ctx.repoName,
      dir: ctx.repoDir,
      currentBranch: gitOut(ctx.repoDir, ['branch', '--show-current']) || 'main',
      isCurrent: true,
    });
  }

  return [...seen.values()].sort((a, b) => {
    const aWork = workSet.has(a.name) ? 0 : 1;
    const bWork = workSet.has(b.name) ? 0 : 1;
    if (aWork !== bWork) return aWork - bWork;
    return a.name.localeCompare(b.name);
  });
}

export function listDestinationBranches(repoDir: string): BranchInfo[] {
  return listBranches(repoDir);
}

/**
 * Lists folders inside a given repo & branch at `relDir` ('' = root).
 * Reads directly from filesystem if `branch` is checked out; otherwise reads the git tree
 * without switching branches or touching the working directory.
 */
export function listBranchFolders(repoDir: string, branch: string, relDir = ''): DestFolderEntry[] {
  const cleanRel = relDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const current = gitOut(repoDir, ['branch', '--show-current']);

  if (current === branch) {
    const abs = cleanRel ? path.join(repoDir, cleanRel) : repoDir;
    if (!fs.existsSync(abs)) return [];
    try {
      return fs
        .readdirSync(abs, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !SKIP_ORIGIN_NAMES.has(e.name))
        .map((e) => ({
          name: e.name,
          relPath: cleanRel ? `${cleanRel}/${e.name}` : e.name,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  }

  const ref = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).ok
    ? `refs/remotes/origin/${branch}`
    : git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).ok
      ? `refs/heads/${branch}`
      : '';
  if (!ref) return [];

  const treeSpec = cleanRel ? `${ref}:${cleanRel}` : ref;
  const r = git(repoDir, ['ls-tree', '-d', '--name-only', treeSpec]);
  if (!r.ok) return [];

  return r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((name) => Boolean(name) && !SKIP_ORIGIN_NAMES.has(name))
    .map((name) => ({
      name,
      relPath: cleanRel ? `${cleanRel}/${name}` : name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function parseCopyCliArgs(rawArgs: string[]): { originArg?: string; destArg?: string } {
  const args = rawArgs.filter(Boolean);
  if (args.length === 0) return {};
  const toIdx = args.findIndex((a) => a.toLowerCase() === 'to');
  if (toIdx >= 0) {
    const originArg = args.slice(0, toIdx).join(' ').trim() || undefined;
    const destArg = args.slice(toIdx + 1).join(' ').trim() || undefined;
    return { originArg, destArg };
  }
  if (args.length === 1) return { originArg: args[0] };
  return { originArg: args[0], destArg: args[1] };
}

/**
 * Resolves `<origen>` and `<destino>` into initial explorer/execution state.
 * Supports destinations like:
 * - `repoName`
 * - `repoName:branch`
 * - `repoName:branch/sub/folder`
 * - `branchName` (of current repo)
 * - local filesystem path inside another repo
 */
export function resolveCopyTargets(
  ctx: WorkspaceContext,
  cwd: string,
  originArg?: string,
  destArg?: string
): ResolvedCopyTarget {
  let originDir = path.resolve(cwd);
  const preselectedPaths: string[] = [];

  if (originArg) {
    const parts = originArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const p of parts) {
      const candidate = path.resolve(cwd, p);
      if (fs.existsSync(candidate)) {
        const stat = fs.statSync(candidate);
        preselectedPaths.push(candidate);
        if (parts.length === 1) {
          originDir = stat.isDirectory() ? candidate : path.dirname(candidate);
        }
      } else {
        throw new ReposError(`Ruta de origen no encontrada: ${p}`, EXIT_USAGE, 'ORIGIN_NOT_FOUND');
      }
    }
  }

  const repos = listDestinationRepos(ctx);
  let destRepo: DestRepoOption | undefined;
  let destBranch: string | undefined;
  let destSubfolder: string | undefined;

  if (destArg) {
    const trimmed = destArg.trim();

    // Pattern 1: repo:branch or repo:branch/sub/folder
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0) {
      const repoPart = trimmed.slice(0, colonIdx).trim();
      const rest = trimmed.slice(colonIdx + 1).trim();
      const foundRepo = repos.find((r) => r.name.toLowerCase() === repoPart.toLowerCase());
      if (foundRepo) {
        destRepo = foundRepo;
        const branches = listDestinationBranches(foundRepo.dir);
        // Match longest existing branch prefix first (supports branches with '/' like feat/foo)
        const matchedBranch = branches
          .map((b) => b.name)
          .sort((a, b) => b.length - a.length)
          .find((bName) => rest === bName || rest.startsWith(`${bName}/`));
        if (matchedBranch) {
          destBranch = matchedBranch;
          const sub = rest.slice(matchedBranch.length).replace(/^\/+/, '');
          destSubfolder = sub;
        } else if (rest) {
          const slashIdx = rest.indexOf('/');
          if (slashIdx > 0) {
            destBranch = rest.slice(0, slashIdx);
            destSubfolder = rest.slice(slashIdx + 1).replace(/^\/+|\/+$/g, '');
          } else {
            destBranch = rest;
            destSubfolder = '';
          }
        }
      }
    }

    // Pattern 2: exact repo name (or repo/sub/folder)
    if (!destRepo) {
      const matchedRepo = repos
        .slice()
        .sort((a, b) => b.name.length - a.name.length)
        .find((r) => trimmed === r.name || trimmed.startsWith(`${r.name}/`));
      if (matchedRepo) {
        destRepo = matchedRepo;
        const sub = trimmed.slice(matchedRepo.name.length).replace(/^\/+/, '').replace(/\/+$/, '');
        if (sub) {
          destBranch = matchedRepo.currentBranch;
          destSubfolder = sub;
        }
      }
    }

    // Pattern 3: branch name in current repo
    if (!destRepo && ctx.repoDir && ctx.repoName) {
      const curRepo = repos.find((r) => r.name === ctx.repoName);
      if (curRepo) {
        const branches = listDestinationBranches(curRepo.dir);
        const matchedBranch = branches
          .map((b) => b.name)
          .sort((a, b) => b.length - a.length)
          .find((bName) => trimmed === bName || trimmed.startsWith(`${bName}/`));
        if (matchedBranch) {
          destRepo = curRepo;
          destBranch = matchedBranch;
          destSubfolder = trimmed.slice(matchedBranch.length).replace(/^\/+/, '').replace(/\/+$/, '');
        }
      }
    }

    // Pattern 4: filesystem path inside one of the known repos
    if (!destRepo) {
      const absDest = path.resolve(cwd, trimmed);
      const matchedByPath = repos.find((r) => {
        const rel = path.relative(r.dir, absDest);
        return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
      });
      if (matchedByPath) {
        destRepo = matchedByPath;
        destBranch = matchedByPath.currentBranch;
        destSubfolder = path.relative(matchedByPath.dir, absDest).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      }
    }
  }

  return {
    originDir,
    preselectedPaths,
    destRepo,
    destBranch,
    destSubfolder,
  };
}

export function buildDefaultCopyBranchName(sourcePaths: string[], mode: CopyOperationMode): string {
  const first = sourcePaths[0] ? path.basename(sourcePaths[0]) : 'files';
  const slug = first
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'files';
  const verb = mode === 'move' ? 'move' : 'copy';
  return `feat/${verb}-${slug}`;
}

export function buildDefaultCopyCommitMessage(
  ctx: WorkspaceContext,
  opts: {
    mode: CopyOperationMode;
    sourcePaths: string[];
    sourceRepoName?: string | null;
    destSubfolder?: string;
  }
): string {
  const sep = ctx.config.commit?.separator || '/';
  const names = opts.sourcePaths.map((p) => path.basename(p));
  const summary =
    names.length <= 2
      ? names.join(', ')
      : `${names.slice(0, 2).join(', ')} (+${names.length - 2})`;
  const verb = opts.mode === 'move' ? 'move' : 'copy';
  const fromPart = opts.sourceRepoName ? ` from ${opts.sourceRepoName}` : '';
  const toPart = opts.destSubfolder ? ` to ${opts.destSubfolder}` : '';
  return `chore${sep}${verb} ${summary}${fromPart}${toPart}`;
}

function copyEntryRecursive(srcAbs: string, destAbs: string, destRoot: string, copiedFiles: string[]): void {
  const stat = fs.statSync(srcAbs);
  if (stat.isDirectory()) {
    fs.mkdirSync(destAbs, { recursive: true });
    for (const ent of fs.readdirSync(srcAbs, { withFileTypes: true })) {
      if (ent.name === '.git') continue;
      copyEntryRecursive(path.join(srcAbs, ent.name), path.join(destAbs, ent.name), destRoot, copiedFiles);
    }
    return;
  }
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.copyFileSync(srcAbs, destAbs);
  try {
    fs.chmodSync(destAbs, stat.mode);
  } catch {
    /* ignore chmod issues on cross-fs */
  }
  copiedFiles.push(path.relative(destRoot, destAbs).replace(/\\/g, '/'));
}

function removeRedundantNestedPaths(paths: string[]): string[] {
  const resolved = [...new Set(paths.map((p) => path.resolve(p)))].sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  for (const p of resolved) {
    const insideKept = kept.some((parent) => {
      const rel = path.relative(parent, p);
      return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (!insideKept) kept.push(p);
  }
  return kept;
}

/**
 * Copies or moves selected files/folders into a target repo+branch+subfolder using
 * an isolated temporary git worktree, auto-commits, pushes to origin, and syncs local refs.
 */
export function executeCopyOrMove(ctx: WorkspaceContext, opts: ExecuteCopyOptions): ExecuteCopyResult {
  const nonInteractive = opts.nonInteractive ?? true;
  const shouldPush = opts.push !== false;
  const sources = removeRedundantNestedPaths(opts.sourcePaths);

  if (sources.length === 0) {
    throw new ReposError('Selecciona al menos un archivo o carpeta para copiar/mover.', EXIT_USAGE, 'NO_SOURCES');
  }
  for (const s of sources) {
    if (!fs.existsSync(s)) {
      throw new ReposError(`El origen ya no existe: ${s}`, EXIT_ERROR, 'SOURCE_MISSING');
    }
  }

  const destRepoDir = path.resolve(opts.destRepoDir);
  if (!fs.existsSync(path.join(destRepoDir, '.git'))) {
    throw new ReposError(`El destino no es un repositorio Git valido: ${destRepoDir}`, EXIT_ERROR, 'INVALID_DEST_REPO');
  }

  const baseBranch = opts.destBaseBranch.trim();
  if (!baseBranch) {
    throw new ReposError('Falta la rama base destino.', EXIT_USAGE, 'MISSING_DEST_BRANCH');
  }

  const targetBranch = opts.createNewBranch
    ? (opts.newBranchName || '').trim()
    : baseBranch;

  if (!targetBranch) {
    throw new ReposError('Falta el nombre de la nueva rama destino.', EXIT_USAGE, 'MISSING_NEW_BRANCH');
  }
  if (!git(destRepoDir, ['check-ref-format', '--branch', targetBranch]).ok) {
    throw new ReposError(`"${targetBranch}" no es un nombre de rama valido.`, EXIT_USAGE, 'INVALID_BRANCH_NAME');
  }

  const cleanSub = (opts.destSubfolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (cleanSub.split('/').includes('..')) {
    throw new ReposError('La carpeta destino no puede salir del repositorio.', EXIT_USAGE, 'INVALID_DEST_SUBFOLDER');
  }

  const hasOrigin = git(destRepoDir, ['remote', 'get-url', 'origin']).ok;
  if (hasOrigin) {
    git(destRepoDir, ['fetch', 'origin', baseBranch], { nonInteractive: true });
    if (opts.createNewBranch && targetBranch !== baseBranch) {
      git(destRepoDir, ['fetch', 'origin', targetBranch], { nonInteractive: true });
    }
  }

  // Prevent overwriting an already existing branch when user explicitly chose "create new branch"
  if (opts.createNewBranch) {
    const existsLocal = git(destRepoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${targetBranch}`]).ok;
    const existsRemote = git(destRepoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${targetBranch}`]).ok;
    if (existsLocal || existsRemote) {
      throw new ReposError(
        `La rama "${targetBranch}" ya existe en ${opts.destRepoName}. Elige otro nombre o aplica directamente en ella.`,
        EXIT_ERROR,
        'BRANCH_ALREADY_EXISTS'
      );
    }
  }

  // Resolve starting ref for temp worktree (prefer up-to-date origin/<baseBranch> if fast-forwardable or local missing)
  const hasLocalBase = git(destRepoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${baseBranch}`]).ok;
  const hasRemoteBase = git(destRepoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${baseBranch}`]).ok;
  if (!hasLocalBase && !hasRemoteBase) {
    throw new ReposError(
      `La rama "${baseBranch}" no existe en local ni en origin de ${opts.destRepoName}.`,
      EXIT_ERROR,
      'BRANCH_NOT_FOUND'
    );
  }

  let startRef = hasRemoteBase ? `refs/remotes/origin/${baseBranch}` : `refs/heads/${baseBranch}`;
  if (hasLocalBase && hasRemoteBase) {
    // If local branch is ahead of origin, keep local commits; otherwise start from origin
    const localAhead = Number(gitOut(destRepoDir, ['rev-list', '--count', `refs/remotes/origin/${baseBranch}..refs/heads/${baseBranch}`])) || 0;
    const remoteAhead = Number(gitOut(destRepoDir, ['rev-list', '--count', `refs/heads/${baseBranch}..refs/remotes/origin/${baseBranch}`])) || 0;
    if (localAhead > 0 && remoteAhead === 0) {
      startRef = `refs/heads/${baseBranch}`;
    }
  }

  // Prevent no-op move onto exact same repo, branch, and path
  const currentDestBranch = gitOut(destRepoDir, ['branch', '--show-current']);
  if (
    opts.mode === 'move' &&
    opts.sourceRepoDir &&
    path.resolve(opts.sourceRepoDir) === destRepoDir &&
    !opts.createNewBranch &&
    currentDestBranch === targetBranch
  ) {
    const destTargetDir = cleanSub ? path.join(destRepoDir, cleanSub) : destRepoDir;
    for (const s of sources) {
      const targetPath = path.join(destTargetDir, path.basename(s));
      if (path.resolve(s) === path.resolve(targetPath)) {
        throw new ReposError(
          `"${path.basename(s)}" ya esta en esa misma ubicacion y rama.`,
          EXIT_USAGE,
          'SAME_LOCATION'
        );
      }
    }
  }

  const commitMessage =
    (opts.commitMessage || '').trim() ||
    buildDefaultCopyCommitMessage(ctx, {
      mode: opts.mode,
      sourcePaths: sources,
      sourceRepoName: opts.sourceRepoName,
      destSubfolder: cleanSub,
    });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-copy-'));
  const addWt = git(destRepoDir, ['worktree', 'add', '--detach', tmpDir, startRef], { nonInteractive: true });
  if (!addWt.ok) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw new ReposError(
      `No se pudo crear worktree temporal en ${opts.destRepoName}: ${(addWt.stderr || addWt.stdout).trim()}`,
      EXIT_ERROR,
      'WORKTREE_FAILED'
    );
  }

  const copiedFiles: string[] = [];
  let commitSha = '';
  let pushed = false;
  let pushWarning: string | undefined;
  let localSynced = false;

  try {
    const targetBaseDir = cleanSub ? path.join(tmpDir, cleanSub) : tmpDir;
    fs.mkdirSync(targetBaseDir, { recursive: true });

    for (const srcAbs of sources) {
      const destAbs = path.join(targetBaseDir, path.basename(srcAbs));
      copyEntryRecursive(srcAbs, destAbs, tmpDir, copiedFiles);
    }

    const add = git(tmpDir, ['add', '-A'], { nonInteractive });
    if (!add.ok) {
      throw new ReposError(`Error en git add: ${(add.stderr || add.stdout).trim()}`, EXIT_ERROR);
    }

    const status = git(tmpDir, ['status', '--porcelain'], { nonInteractive: true });
    if (!status.stdout.trim()) {
      throw new ReposError(
        'Los archivos seleccionados ya son identicos en el destino (sin cambios para commitear).',
        EXIT_ERROR,
        'NOTHING_TO_COMMIT'
      );
    }

    const commit = git(tmpDir, ['commit', '-m', commitMessage], { nonInteractive });
    if (!commit.ok) {
      throw new ReposError(`Error al crear commit en destino: ${(commit.stderr || commit.stdout).trim()}`, EXIT_ERROR);
    }
    commitSha = gitOut(tmpDir, ['rev-parse', 'HEAD']);

    if (shouldPush && hasOrigin) {
      const ps = git(tmpDir, ['push', 'origin', `HEAD:refs/heads/${targetBranch}`], { nonInteractive });
      if (ps.ok) {
        pushed = true;
      } else {
        pushWarning = (ps.stderr || ps.stdout || 'Fallo el push al remoto').trim();
      }
    }
  } finally {
    git(destRepoDir, ['worktree', 'remove', '--force', tmpDir], { nonInteractive: true });
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Sync destination local refs & working tree cleanly
  if (commitSha) {
    if (opts.createNewBranch) {
      const br = git(destRepoDir, ['branch', targetBranch, commitSha], { nonInteractive: true });
      localSynced = br.ok;
    } else if (currentDestBranch === targetBranch) {
      if (listChanges(destRepoDir).length === 0) {
        const ff = git(destRepoDir, ['merge', '--ff-only', commitSha], { nonInteractive: true });
        localSynced = ff.ok;
      }
    } else if (git(destRepoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${targetBranch}`]).ok) {
      localSynced = git(destRepoDir, ['update-ref', `refs/heads/${targetBranch}`, commitSha]).ok;
    }

    if (pushed && hasOrigin) {
      git(destRepoDir, ['fetch', 'origin', targetBranch], { nonInteractive: true });
      if (opts.createNewBranch) {
        git(destRepoDir, ['branch', `--set-upstream-to=origin/${targetBranch}`, targetBranch], {
          nonInteractive: true,
        });
      }
    }
  }

  // If mode === 'move' and push succeeded (or no remote configured), remove original source files safely
  const removedSources: string[] = [];
  let sourceCommitted = false;
  let sourcePushed = false;

  if (opts.mode === 'move' && (!shouldPush || !hasOrigin || pushed)) {
    for (const srcAbs of sources) {
      if (fs.existsSync(srcAbs)) {
        fs.rmSync(srcAbs, { recursive: true, force: true });
        removedSources.push(srcAbs);
      }
    }

    // If source is inside a git repo, commit ONLY the removed paths cleanly (never touching unrelated WIP)
    const srcRepo = opts.sourceRepoDir ? path.resolve(opts.sourceRepoDir) : null;
    if (srcRepo && removedSources.length > 0 && fs.existsSync(path.join(srcRepo, '.git'))) {
      const relPaths = removedSources
        .map((s) => path.relative(srcRepo, s).replace(/\\/g, '/'))
        .filter((rel) => rel && !rel.startsWith('..') && !path.isAbsolute(rel));

      if (relPaths.length > 0) {
        const st = git(srcRepo, ['status', '--porcelain', '--', ...relPaths], { nonInteractive: true });
        if (st.ok && st.stdout.trim()) {
          git(srcRepo, ['add', '-A', '--', ...relPaths], { nonInteractive: true });
          const sep = ctx.config.commit?.separator || '/';
          const names = relPaths.map((p) => path.basename(p)).slice(0, 2).join(', ');
          const moveMsg = `chore${sep}remove moved ${names}${relPaths.length > 2 ? ` (+${relPaths.length - 2})` : ''} (moved to ${opts.destRepoName}:${targetBranch})`;
          const cm = git(srcRepo, ['commit', '--only', '-m', moveMsg, '--', ...relPaths], { nonInteractive });
          if (cm.ok) {
            sourceCommitted = true;
            const srcHasOrigin = git(srcRepo, ['remote', 'get-url', 'origin']).ok;
            const srcCur = gitOut(srcRepo, ['branch', '--show-current']);
            if (shouldPush && srcHasOrigin && srcCur) {
              const sp = git(srcRepo, ['push', 'origin', srcCur], { nonInteractive });
              sourcePushed = sp.ok;
            }
          }
        }
      }
    }
  }

  return {
    mode: opts.mode,
    destRepoName: opts.destRepoName,
    destRepoDir,
    targetBranch,
    createdNewBranch: opts.createNewBranch,
    destSubfolder: cleanSub,
    copiedFiles,
    commitSha,
    commitMessage,
    pushed,
    pushWarning,
    localSynced,
    removedSources,
    sourceCommitted,
    sourcePushed,
  };
}
