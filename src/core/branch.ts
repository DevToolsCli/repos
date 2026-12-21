import fs from 'node:fs';
import path from 'node:path';
import { loadAutoConfig, runAutoRepoInstall, runNpmScripts } from './auto.ts';
import {
  BASE_BRANCHES,
  branchFocusFilePath,
  gitPathFor,
  loadBranchDefaultFocus,
  loadRepoPinsConfig,
  normalizeRelPath,
  saveBranchDefaultFocus,
  saveRepoPinsConfig,
} from './config.ts';
import { writeDxContext } from './dxContext.ts';
import { git, gitOut } from './exec.ts';
import {
  isNxRepo,
  isNxRootUpToDate,
  recordNxRootInstalled,
  runNxRootInstallSync,
  triggerNxAutoInstall,
} from './nx.ts';
import {
  createPr,
  loadPrCache,
  markPrReadyIfDraft,
  resolveBranchPr,
  savePrCacheEntry,
} from './prs.ts';
import { focusSubfolderFor, loadState, saveState, UNFOCUS_OVERRIDE, updateWorkspace } from './state.ts';
import {
  BranchInfo,
  EXIT_CONFLICT,
  EXIT_ERROR,
  EXIT_USAGE,
  FileChange,
  ReposError,
  PrCacheEntry,
  WorkspaceContext,
} from './types.ts';

export const IGNORE_FOCUS_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'target',
  'vendor',
  '.git',
]);

const SENSITIVE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
];

export function isSensitiveFile(file: string): boolean {
  const base = file.split('/').pop() || '';
  if (/^\.env\.(example|sample|template|dist)$/i.test(base)) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(base));
}

export function listChanges(repoDir: string): FileChange[] {
  const raw = git(repoDir, ['status', '--porcelain', '-z', '--untracked-files=all']).stdout || '';
  const parts = raw.split('\0').filter(Boolean);
  const files: FileChange[] = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    const x = e[0];
    const y = e[1];
    if (x === 'R' || x === 'C') i++;
    files.push({
      status: `${x}${y}`.replace(/ /g, '') || '?',
      file: e.slice(3),
      deleted: x === 'D' || y === 'D',
    });
  }
  return files;
}

// ---------- ongoing operations & conflicts ----------
export interface OngoingOperation {
  kind: 'rebase' | 'merge' | 'cherry-pick' | 'revert';
  label: string;
  abortCmd: string[];
  continueCmd: string[];
}

export function detectOngoingOperation(repoDir: string): OngoingOperation | null {
  const check = (rel: string) => {
    const p = gitPathFor(repoDir, rel);
    return Boolean(p && fs.existsSync(p));
  };
  if (check('rebase-merge') || check('rebase-apply')) {
    return { kind: 'rebase', label: 'Rebase en curso', abortCmd: ['rebase', '--abort'], continueCmd: ['rebase', '--continue'] };
  }
  if (check('MERGE_HEAD')) {
    return { kind: 'merge', label: 'Merge (fusion) en curso', abortCmd: ['merge', '--abort'], continueCmd: ['commit', '--no-edit'] };
  }
  if (check('CHERRY_PICK_HEAD')) {
    return {
      kind: 'cherry-pick',
      label: 'Cherry-pick en curso',
      abortCmd: ['cherry-pick', '--abort'],
      continueCmd: ['cherry-pick', '--continue'],
    };
  }
  if (check('REVERT_HEAD')) {
    return { kind: 'revert', label: 'Revert en curso', abortCmd: ['revert', '--abort'], continueCmd: ['revert', '--continue'] };
  }
  return null;
}

export function getUnmergedFiles(repoDir: string): string[] {
  const r = git(repoDir, ['diff', '--name-only', '--diff-filter=U']);
  if (!r.ok || !r.stdout) return [];
  return r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function fileHasConflictMarkers(repoDir: string, relFile: string): boolean {
  try {
    const full = path.join(repoDir, relFile);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
    const text = fs.readFileSync(full, 'utf8');
    return /^<{7}\s/m.test(text) && /^={7}$/m.test(text) && /^>{7}\s/m.test(text);
  } catch {
    return false;
  }
}

// ---------- ignoreFiles ----------
export function getRepoIgnoreRules(ctx: WorkspaceContext, repoName: string): string[] {
  const map = ctx.config.ignoreFiles || {};
  const rules: string[] = [];
  if (Array.isArray(map['*'])) rules.push(...map['*']);
  const lower = repoName.toLowerCase();
  for (const [k, list] of Object.entries(map)) {
    if (k === '*' || !Array.isArray(list)) continue;
    if (k.toLowerCase() === lower) rules.push(...list);
  }
  return [...new Set(rules)];
}

export function isOriginBranch(ctx: WorkspaceContext, repoDir: string, branch: string): boolean {
  if (!branch) return false;
  if (ctx.config.protectedBranches.includes(branch) || BASE_BRANCHES.includes(branch)) return true;
  const prs = loadPrCache(repoDir);
  if (prs[branch]?.base) return prs[branch].base === branch;
  return false;
}

export function isFileIgnoredForBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  relFile: string,
  branch: string
): boolean {
  if (!relFile || isOriginBranch(ctx, repoDir, branch)) return false;
  const rules = getRepoIgnoreRules(ctx, repoName);
  if (!rules.length) return false;
  const normLower = normalizeRelPath(relFile).toLowerCase();
  return rules.some((rule) => {
    const rLower = rule.toLowerCase();
    return normLower === rLower || normLower.startsWith(`${rLower}/`);
  });
}

export function partitionChangesForBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  changes: FileChange[],
  branch: string
): { allowed: FileChange[]; ignored: FileChange[] } {
  if (isOriginBranch(ctx, repoDir, branch)) return { allowed: changes, ignored: [] };
  const allowed: FileChange[] = [];
  const ignored: FileChange[] = [];
  for (const ch of changes) {
    if (isFileIgnoredForBranch(ctx, repoDir, repoName, ch.file, branch)) ignored.push(ch);
    else allowed.push(ch);
  }
  return { allowed, ignored };
}

export function unstageIgnoredFiles(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  branch: string
): string[] {
  if (isOriginBranch(ctx, repoDir, branch)) return [];
  const rules = getRepoIgnoreRules(ctx, repoName);
  if (!rules.length) return [];
  const stagedRaw = (git(repoDir, ['diff', '--cached', '--name-only', '-z']).stdout || '')
    .split('\0')
    .filter(Boolean);
  const toUnstage = stagedRaw.filter((f) => isFileIgnoredForBranch(ctx, repoDir, repoName, f, branch));
  if (toUnstage.length) {
    git(repoDir, ['reset', 'HEAD', '--', ...toUnstage]);
  }
  return toUnstage;
}

// ---------- branches ----------
export function findFallbackBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  excludeBranch: string
): { name: string; track: boolean } | null {
  const candidates = [...new Set([...BASE_BRANCHES, ...ctx.config.protectedBranches])].filter(
    (b) => b && b !== excludeBranch
  );
  for (const name of candidates) {
    if (git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]).ok) {
      return { name, track: false };
    }
  }
  for (const name of candidates) {
    if (git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${name}`]).ok) {
      return { name, track: true };
    }
  }
  return null;
}

export function listBranches(repoDir: string): BranchInfo[] {
  const r = git(repoDir, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)%09%(committerdate:relative)%09%(HEAD)%09%(upstream:track)',
    'refs/heads',
    'refs/remotes/origin',
  ]);
  const dirtyCount = listChanges(repoDir).length;
  const locals: Array<{ name: string; when: string; current: boolean; ahead: number; behind: number; track: string }> = [];
  const remotes: Array<{ name: string; when: string }> = [];

  for (const line of r.stdout.split(/\r?\n/).filter(Boolean)) {
    const [ref, when, head, track = ''] = line.split('\t');
    if (ref.startsWith('refs/heads/')) {
      const current = head === '*';
      const aheadMatch = track.match(/ahead (\d+)/);
      const behindMatch = track.match(/behind (\d+)/);
      locals.push({
        name: ref.slice('refs/heads/'.length),
        when,
        current,
        ahead: aheadMatch ? Number(aheadMatch[1]) : 0,
        behind: behindMatch ? Number(behindMatch[1]) : 0,
        track,
      });
    } else if (ref.startsWith('refs/remotes/origin/')) {
      const name = ref.slice('refs/remotes/origin/'.length);
      if (name !== 'HEAD') remotes.push({ name, when });
    }
  }

  if (locals.length === 0 && remotes.length === 0) {
    const unborn = gitOut(repoDir, ['branch', '--show-current']);
    if (unborn) {
      return [
        {
          name: unborn,
          when: 'sin commits',
          current: true,
          hasLocal: true,
          hasRemote: false,
          remoteOnly: false,
          ahead: 0,
          behind: 0,
          uncommitted: dirtyCount,
          unpushed: dirtyCount,
        },
      ];
    }
  }

  const haveLocal = new Set(locals.map((b) => b.name));
  const haveRemote = new Set(remotes.map((b) => b.name));

  return [
    ...locals.map((b) => {
      const hasRemote = haveRemote.has(b.name);
      let ahead = b.ahead;
      let behind = b.behind;
      if (!b.track && hasRemote) {
        const cntA = gitOut(repoDir, ['rev-list', '--count', `origin/${b.name}..${b.name}`]);
        if (cntA && !Number.isNaN(Number(cntA))) ahead = Number(cntA);
        const cntB = gitOut(repoDir, ['rev-list', '--count', `${b.name}..origin/${b.name}`]);
        if (cntB && !Number.isNaN(Number(cntB))) behind = Number(cntB);
      } else if (!b.track && !hasRemote) {
        const cnt = gitOut(repoDir, ['rev-list', '--count', b.name, '--not', '--remotes=origin']);
        if (cnt && !Number.isNaN(Number(cnt))) ahead = Number(cnt);
      }
      const uncommitted = b.current ? dirtyCount : 0;
      return {
        name: b.name,
        when: b.when,
        current: b.current,
        hasLocal: true,
        hasRemote,
        remoteOnly: false,
        ahead,
        behind,
        uncommitted,
        unpushed: ahead + uncommitted,
      };
    }),
    ...remotes
      .filter((b) => !haveLocal.has(b.name))
      .map((b) => ({
        name: b.name,
        when: b.when,
        current: false,
        hasLocal: false,
        hasRemote: true,
        remoteOnly: true,
        ahead: 0,
        behind: 0,
        uncommitted: 0,
        unpushed: 0,
      })),
  ];
}

export function switchBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  branchName: string,
  opts: { fetch?: boolean; nonInteractive?: boolean } = {}
): { branch: string; alreadyCurrent: boolean; focus: string | null; targetDir: string } {
  const repoName = path.basename(repoDir);
  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (current === branchName) {
    triggerNxAutoInstall(repoDir);
    const focus = focusSubfolderFor(ctx, repoName, branchName, loadState(ctx));
    const targetDir = focus ? path.join(repoDir, focus) : repoDir;
    writeDxContext({ repoDir, repoName, targetDir, branch: branchName, source: 'switch' });
    return {
      branch: branchName,
      alreadyCurrent: true,
      focus,
      targetDir,
    };
  }

  if (opts.fetch) {
    git(repoDir, ['fetch', '--prune'], { nonInteractive: opts.nonInteractive });
  }

  const hasLocal = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`]).ok;
  const hasRemote = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branchName}`]).ok;
  if (!hasLocal && !hasRemote) {
    throw new ReposError(`La rama "${branchName}" no existe en local ni en origin.`, EXIT_ERROR, 'BRANCH_NOT_FOUND');
  }

  const args = hasLocal ? ['checkout', branchName] : ['checkout', '--track', `origin/${branchName}`];
  const r = git(repoDir, args, { nonInteractive: opts.nonInteractive });
  if (!r.ok) {
    throw new ReposError(
      `No se pudo cambiar a "${branchName}": ${(r.stderr || r.stdout).trim()}`,
      EXIT_ERROR,
      'CHECKOUT_FAILED'
    );
  }
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }
  triggerNxAutoInstall(repoDir);
  const focus = focusSubfolderFor(ctx, repoName, branchName, loadState(ctx));
  const targetDir = focus ? path.join(repoDir, focus) : repoDir;
  writeDxContext({ repoDir, repoName, targetDir, branch: branchName, source: 'switch' });
  return {
    branch: branchName,
    alreadyCurrent: false,
    focus,
    targetDir,
  };
}

export interface CreateBranchOptions {
  branch: string;
  message?: string;
  base?: string;
  prTitle?: string;
  prBody?: string;
  prBodyFile?: string;
  noPr?: boolean;
  focus?: string;
  cwd?: string;
  noAutoFocus?: boolean;
  allowOutsideFocus?: boolean;
  nonInteractive?: boolean;
}

export interface CreateBranchResult {
  branch: string;
  base: string;
  commitMessage: string;
  focus?: string | null;
  focusWarning?: string;
  pr?: PrCacheEntry | null;
  prWarning?: string;
  dirtyWarning: boolean;
}

export function inferSubfolderFromCwd(repoDir: string, cwd = process.cwd()): string | null {
  if (!repoDir || !cwd) return null;
  const absRepo = path.resolve(repoDir);
  const absCwd = path.resolve(cwd);
  const rel = path.relative(absRepo, absCwd);
  if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const norm = normalizeRelPath(rel);
  if (!norm) return null;
  const parts = norm.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.') || IGNORE_FOCUS_DIRS.has(p))) {
    return null;
  }
  try {
    return normalizeSubfolder(absRepo, norm);
  } catch {
    return null;
  }
}

export function requiresComponentFocus(repoDir: string): boolean {
  return isNxRepo(repoDir) || getFocusPins(repoDir).length > 0;
}

export interface MissingFocusCheckResult {
  blocked: boolean;
  warning?: string;
  errorMessage?: string;
  pins: string[];
}

export function checkMissingFocusGuard(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  branch: string,
  actionLabel: string,
  opts: { effectiveFocus?: string | null; allowOutsideFocus?: boolean } = {}
): MissingFocusCheckResult {
  const pins = getFocusPins(repoDir);
  const mode = ctx.config.focusGuard || 'off';
  if (mode === 'off' || opts.allowOutsideFocus) return { blocked: false, pins };
  if (ctx.config.protectedBranches.includes(branch) || BASE_BRANCHES.includes(branch)) {
    return { blocked: false, pins };
  }
  const focus =
    opts.effectiveFocus !== undefined ? opts.effectiveFocus : getFocusForBranch(ctx, repoName, branch);
  if (focus) return { blocked: false, pins };
  if (!requiresComponentFocus(repoDir)) return { blocked: false, pins };

  const pinsHint = pins.length ? ` Anclados: ${pins.slice(0, 4).join(', ')}.` : '';
  if (mode === 'block') {
    return {
      blocked: true,
      pins,
      errorMessage: `focusGuard=block: no hay un componente/carpeta en focus para ${actionLabel} en "${repoName}" (${branch}). Entra en la carpeta del componente, usa "repos focus <carpeta>" (o "--focus <carpeta>") o pasa "--allow-outside-focus".${pinsHint}`,
    };
  }
  return {
    blocked: false,
    pins,
    warning: `focusGuard=warn: ${actionLabel} sin componente en focus en "${repoName}" (${branch}). Usa "repos focus <carpeta>" para enfocar un componente.${pinsHint}`,
  };
}

export function createBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  opts: CreateBranchOptions
): CreateBranchResult {
  const { branch } = opts;
  const nonInteractive = opts.nonInteractive ?? true;
  const repoName = path.basename(repoDir);
  if (!branch) throw new ReposError('Falta el nombre de la rama.', EXIT_USAGE, 'MISSING_BRANCH');
  if (!git(repoDir, ['check-ref-format', '--branch', branch]).ok) {
    throw new ReposError(`"${branch}" no es un nombre de rama valido.`, EXIT_USAGE, 'INVALID_BRANCH_NAME');
  }

  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (!current) {
    throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de crear otra.', EXIT_ERROR);
  }
  const base = opts.base || current;

  const explicitFocus = opts.focus ? normalizeSubfolder(repoDir, opts.focus) : null;
  const inferredFocus = !explicitFocus && !opts.noAutoFocus ? inferSubfolderFromCwd(repoDir, opts.cwd) : null;
  const targetFocus = explicitFocus || inferredFocus;

  const focusCheck = checkMissingFocusGuard(ctx, repoDir, repoName, branch, `crear rama "${branch}"`, {
    effectiveFocus: targetFocus,
    allowOutsideFocus: opts.allowOutsideFocus,
  });
  if (focusCheck.blocked) {
    throw new ReposError(focusCheck.errorMessage!, EXIT_ERROR, 'NO_FOCUS_SET', {
      repo: repoName,
      branch,
      pins: focusCheck.pins,
    });
  }

  if (!git(repoDir, ['remote', 'get-url', 'origin']).ok) {
    throw new ReposError('Este repo no tiene remoto "origin".', EXIT_ERROR, 'NO_ORIGIN');
  }
  if (git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).ok) {
    throw new ReposError(`La rama "${branch}" ya existe en local.`, EXIT_ERROR, 'BRANCH_EXISTS');
  }
  const remoteCheck = git(repoDir, ['ls-remote', '--exit-code', '--heads', 'origin', branch], {
    nonInteractive: true,
  });
  if (remoteCheck.status === 0) {
    throw new ReposError(`La rama "${branch}" ya existe en origin.`, EXIT_ERROR, 'REMOTE_BRANCH_EXISTS');
  }
  if (!git(repoDir, ['diff', '--cached', '--quiet']).ok) {
    throw new ReposError(
      'Hay cambios en stage (git add). Haz commit o quitalos con "git restore --staged ." antes de crear la rama.',
      EXIT_ERROR,
      'STAGED_CHANGES'
    );
  }

  const dirtyWarning = Boolean(gitOut(repoDir, ['status', '--porcelain']));
  const commitMessage = opts.message?.trim() || `chore${ctx.config.commit.separator}init ${branch}`;

  const ckArgs = opts.base && opts.base !== current ? ['checkout', '-b', branch, opts.base] : ['checkout', '-b', branch];
  const ck = git(repoDir, ckArgs, { nonInteractive });
  if (!ck.ok) {
    throw new ReposError(`Fallo git checkout -b: ${(ck.stderr || ck.stdout).trim()}`, EXIT_ERROR);
  }

  const cm = git(repoDir, ['commit', '--allow-empty', '-m', commitMessage], { nonInteractive });
  if (!cm.ok) {
    throw new ReposError(
      `Fallo el commit inicial vacio en "${branch}": ${(cm.stderr || cm.stdout).trim()}`,
      EXIT_ERROR
    );
  }

  const ps = git(repoDir, ['push', '-u', 'origin', branch], { nonInteractive });
  if (!ps.ok) {
    throw new ReposError(
      `Fallo git push -u origin ${branch}: ${(ps.stderr || ps.stdout).trim()}`,
      EXIT_ERROR
    );
  }

  savePrCacheEntry(repoDir, branch, { ...(loadPrCache(repoDir)[branch] || {}), base, draft: !opts.noPr });

  let appliedFocus: string | null = null;
  if (targetFocus) {
    const focRes = setFocusForBranch(ctx, repoDir, branch, targetFocus);
    appliedFocus = focRes.focus;
  }

  let pr: PrCacheEntry | null = null;
  let prWarning: string | undefined;
  if (!opts.noPr) {
    try {
      pr = createPr(repoDir, {
        branch,
        base,
        title: opts.prTitle || branch,
        body: opts.prBody,
        bodyFile: opts.prBodyFile,
        draft: true,
        nonInteractive,
      });
    } catch (e) {
      prWarning = (e as Error).message;
    }
  }

  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }

  const targetDir = appliedFocus ? path.join(repoDir, appliedFocus) : repoDir;
  writeDxContext({ repoDir, repoName, targetDir, branch, source: 'new-branch' });

  return {
    branch,
    base,
    commitMessage,
    focus: appliedFocus,
    focusWarning: focusCheck.warning,
    pr,
    prWarning,
    dirtyWarning,
  };
}

export interface DeleteBranchResult {
  branch: string;
  switchedTo?: string;
  deletedLocal: boolean;
  deletedRemote: boolean;
}

export function deleteBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  target: string,
  opts: { nonInteractive?: boolean } = {}
): DeleteBranchResult {
  const nonInteractive = opts.nonInteractive ?? true;
  if (ctx.config.protectedBranches.includes(target)) {
    throw new ReposError(`"${target}" es una rama protegida y no se puede borrar.`, EXIT_ERROR, 'PROTECTED_BRANCH');
  }

  const hasLocal = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${target}`]).ok;
  const hasRemoteRef = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${target}`]).ok;
  const hasOrigin = git(repoDir, ['remote', 'get-url', 'origin']).ok;

  let inRemote = false;
  if (hasOrigin) {
    const ls = git(repoDir, ['ls-remote', '--exit-code', '--heads', 'origin', target], { nonInteractive: true });
    if (ls.status === 0) inRemote = true;
    else if (ls.status === 2) inRemote = false;
    else inRemote = hasRemoteRef;
  }

  if (!hasLocal && !inRemote && !hasRemoteRef) {
    throw new ReposError(`La rama "${target}" no existe en local ni en origin.`, EXIT_ERROR, 'BRANCH_NOT_FOUND');
  }

  const current = gitOut(repoDir, ['branch', '--show-current']);
  let switchedTo: string | undefined;
  if (current === target) {
    const fb = findFallbackBranch(ctx, repoDir, target);
    if (!fb) {
      throw new ReposError(
        `Estas en "${target}" y no hay una rama base disponible (${BASE_BRANCHES.join(', ')}) a la cual cambiar.`,
        EXIT_ERROR
      );
    }
    const ck = git(repoDir, fb.track ? ['checkout', '--track', `origin/${fb.name}`] : ['checkout', fb.name], {
      nonInteractive,
    });
    if (!ck.ok) {
      throw new ReposError(`No se pudo cambiar a "${fb.name}": ${(ck.stderr || ck.stdout).trim()}`, EXIT_ERROR);
    }
    switchedTo = fb.name;
  }

  if (hasLocal) {
    const r = git(repoDir, ['branch', '-D', target], { nonInteractive });
    if (!r.ok) {
      throw new ReposError(`No se pudo borrar la rama local "${target}": ${(r.stderr || r.stdout).trim()}`, EXIT_ERROR);
    }
  }
  if (inRemote) {
    const r = git(repoDir, ['push', 'origin', '--delete', target], { nonInteractive });
    if (!r.ok) {
      throw new ReposError(`No se pudo borrar "${target}" en origin: ${(r.stderr || r.stdout).trim()}`, EXIT_ERROR);
    }
  } else if (hasRemoteRef) {
    git(repoDir, ['branch', '-dr', `origin/${target}`]);
  }

  const repoName = path.basename(repoDir);
  const state = loadState(ctx);
  if (state?.focus?.[repoName]?.[target]) {
    delete state.focus[repoName][target];
    if (!Object.keys(state.focus[repoName]).length) delete state.focus[repoName];
    saveState(ctx, state);
  }
  savePrCacheEntry(repoDir, target, null);
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }
  return { branch: target, switchedTo, deletedLocal: hasLocal, deletedRemote: inRemote };
}

// ---------- pull ----------
export interface PullBranchResult {
  branch: string;
  pulled: boolean;
  installedManager?: string;
  hooksRun: string[];
}

export function pullBranch(
  repoDir: string,
  opts: { noInstall?: boolean; noHooks?: boolean; nonInteractive?: boolean; quiet?: boolean } = {}
): PullBranchResult {
  const nonInteractive = opts.nonInteractive ?? true;
  const branch = gitOut(repoDir, ['branch', '--show-current']);
  if (!branch) {
    throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de usar pull.', EXIT_ERROR);
  }
  if (!git(repoDir, ['remote', 'get-url', 'origin']).ok) {
    throw new ReposError('Este repo no tiene remoto "origin".', EXIT_ERROR, 'NO_ORIGIN');
  }

  const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
  const pullArgs = hasUpstream ? ['pull'] : ['pull', 'origin', branch];
  const res = git(repoDir, pullArgs, {
    stdio: opts.quiet ? 'pipe' : 'inherit',
    nonInteractive,
  });
  if (!res.ok) {
    const unmerged = getUnmergedFiles(repoDir);
    throw new ReposError(
      `No se pudieron traer los cambios remotos de "${branch}".${res.stderr ? `\n${res.stderr.trim()}` : ''}`,
      unmerged.length > 0 ? EXIT_CONFLICT : EXIT_ERROR,
      unmerged.length > 0 ? 'PULL_CONFLICT' : 'PULL_FAILED'
    );
  }

  const autoCfg = !opts.noHooks ? loadAutoConfig(repoDir) : null;
  const hasCommandsDown = Boolean(autoCfg?.commandsDown.length);

  let installedManager: string | undefined;
  if (!opts.noInstall) {
    const inst = runAutoRepoInstall(repoDir, { nonInteractive, quiet: opts.quiet });
    if (inst.ran && !inst.ok) {
      const detail = inst.output ? `\n${inst.output}` : '';
      throw new ReposError(
        `Fallo la instalacion automatica "${inst.manager?.label}" (codigo ${inst.status}).${detail}`,
        EXIT_ERROR,
        'AUTO_REPO_INSTALL_FAILED'
      );
    }
    if (inst.ran && inst.manager) {
      installedManager = inst.manager.label;
      recordNxRootInstalled(repoDir, inst.manager.key);
    } else if (
      hasCommandsDown &&
      process.env.REPOS_DISABLE_NX_AUTO !== '1' &&
      isNxRepo(repoDir) &&
      !isNxRootUpToDate(repoDir)
    ) {
      // Run Nx root install synchronously BEFORE commands_down so package managers
      // (like npm) never run after hooks such as `npm run openapi` and prune generated packages.
      const nxSync = runNxRootInstallSync(repoDir);
      if (nxSync.ran && nxSync.ok && nxSync.manager) {
        installedManager = `${nxSync.manager} install`;
      }
    } else {
      triggerNxAutoInstall(repoDir);
    }
  }

  const hooksRun: string[] = [];
  if (hasCommandsDown && autoCfg) {
    runNpmScripts(repoDir, autoCfg.commandsDown, 'commands_down', { nonInteractive, quiet: opts.quiet });
    hooksRun.push(...autoCfg.commandsDown);
  }

  return { branch, pulled: true, installedManager, hooksRun };
}

// ---------- focus & unfocus & versioned .repos.json pins ----------
export function normalizeSubfolder(repoDir: string, raw: string): string {
  const repoName = path.basename(repoDir);
  const clean = normalizeRelPath(raw);
  if (!clean || clean === '.') {
    throw new ReposError('Especifica una subcarpeta del repo (o usa "repos unfocus" / "--clear").', EXIT_USAGE);
  }
  const parts = clean.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..') || /^([a-zA-Z]:)?\//.test(clean)) {
    throw new ReposError(`Ruta invalida: "${raw}". La carpeta debe estar dentro de ${repoName}.`, EXIT_USAGE);
  }
  if (parts[0] === '.git') throw new ReposError('No se puede enfocar la carpeta .git.', EXIT_USAGE);

  const full = path.join(repoDir, clean);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(full);
  } catch {
    throw new ReposError(`No existe la carpeta "${clean}" en ${repoName}.`, EXIT_ERROR, 'FOLDER_NOT_FOUND');
  }
  if (!stat.isDirectory()) throw new ReposError(`"${clean}" no es una carpeta.`, EXIT_USAGE);
  if (fs.existsSync(path.join(full, '.git'))) {
    throw new ReposError(`"${clean}" es otro repositorio git, no una subcarpeta de ${repoName}.`, EXIT_USAGE);
  }
  return clean;
}

export interface DirectoryEntry {
  name: string;
  relPath: string;
  childDirCount: number;
}

export function listChildDirectories(repoDir: string, relDir = ''): DirectoryEntry[] {
  const normBase = normalizeRelPath(relDir);
  const absDir = normBase ? path.join(repoDir, normBase) : repoDir;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs: DirectoryEntry[] = [];
  for (const d of entries) {
    if (!d.isDirectory() || d.name.startsWith('.') || IGNORE_FOCUS_DIRS.has(d.name)) continue;
    const childRel = normBase ? `${normBase}/${d.name}` : d.name;
    const childFull = path.join(repoDir, childRel);
    if (fs.existsSync(path.join(childFull, '.git'))) continue;
    let childDirCount = 0;
    try {
      const subEntries = fs.readdirSync(childFull, { withFileTypes: true });
      for (const s of subEntries) {
        if (!s.isDirectory() || s.name.startsWith('.') || IGNORE_FOCUS_DIRS.has(s.name)) continue;
        if (fs.existsSync(path.join(childFull, s.name, '.git'))) continue;
        childDirCount++;
      }
    } catch {
      /* ignore */
    }
    dirs.push({ name: d.name, relPath: childRel, childDirCount });
  }
  return dirs.sort((a, b) => a.name.localeCompare(b.name));
}

export function getFocusForBranch(ctx: WorkspaceContext, repoName: string, branch: string): string | null {
  return focusSubfolderFor(ctx, repoName, branch, loadState(ctx));
}

export function findOutOfFocusFiles(
  ctx: WorkspaceContext,
  repoName: string,
  branch: string,
  changes: FileChange[]
): { focus: string | null; outside: FileChange[] } {
  const focus = getFocusForBranch(ctx, repoName, branch);
  if (!focus) return { focus: null, outside: [] };
  const normFocus = normalizeRelPath(focus).replace(/\/+$/, '');
  const outside = changes.filter((c) => {
    const nf = normalizeRelPath(c.file);
    return nf !== normFocus && !nf.startsWith(`${normFocus}/`);
  });
  return { focus: normFocus, outside };
}

export function getFocusDetailsForBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  branch: string
): { local: string | null; defaultFocus: string | null; effective: string | null; overriddenOff: boolean } {
  const state = loadState(ctx);
  const rawLocal = state?.focus?.[repoName]?.[branch];
  const overriddenOff = rawLocal === UNFOCUS_OVERRIDE;
  const local = rawLocal && rawLocal !== UNFOCUS_OVERRIDE ? rawLocal : null;
  const defaultFocus = loadBranchDefaultFocus(repoDir, branch);
  const effective = focusSubfolderFor(ctx, repoName, branch, state);
  return { local, defaultFocus, effective, overriddenOff };
}

export function setFocusForBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  subfolder: string | null
): { branch: string; repoName: string; focus: string | null; targetDir: string } {
  const repoName = path.basename(repoDir);
  const clean = subfolder ? normalizeSubfolder(repoDir, subfolder) : null;
  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  if (!state.focus) state.focus = {};
  if (clean) {
    if (!state.focus[repoName]) state.focus[repoName] = {};
    state.focus[repoName][branch] = clean;
  } else {
    const hasBranchDefault = Boolean(loadBranchDefaultFocus(repoDir, branch));
    if (hasBranchDefault) {
      if (!state.focus[repoName]) state.focus[repoName] = {};
      state.focus[repoName][branch] = UNFOCUS_OVERRIDE;
    } else if (state.focus[repoName]) {
      delete state.focus[repoName][branch];
      if (!Object.keys(state.focus[repoName]).length) delete state.focus[repoName];
    }
  }
  saveState(ctx, state);
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }
  triggerNxAutoInstall(repoDir);
  const targetDir = clean ? path.join(repoDir, clean) : repoDir;
  return { branch, repoName, focus: clean, targetDir };
}

export interface SetBranchDefaultFocusResult {
  branch: string;
  repoName: string;
  focus: string;
  file: string;
  relFile: string;
  committed: boolean;
  pushed: boolean;
  pushWarning?: string;
  targetDir: string;
}

export function setBranchDefaultFocus(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  subfolder: string,
  opts: { nonInteractive?: boolean } = {}
): SetBranchDefaultFocusResult {
  const nonInteractive = opts.nonInteractive ?? true;
  const repoName = path.basename(repoDir);
  const clean = normalizeSubfolder(repoDir, subfolder);
  const file = saveBranchDefaultFocus(repoDir, branch, clean);
  const relFile = normalizeRelPath(path.relative(repoDir, file));

  // Stage and commit ONLY the branch focus file without touching any other developer changes
  const addRes = git(repoDir, ['add', '--', relFile], { nonInteractive });
  if (!addRes.ok) {
    throw new ReposError(`No se pudo agregar ${relFile} al indice: ${(addRes.stderr || addRes.stdout).trim()}`, EXIT_ERROR);
  }

  const diffRes = git(repoDir, ['diff', '--cached', '--quiet', '--', relFile]);
  let committed = false;
  if (!diffRes.ok) {
    const msg = `chore${ctx.config.commit.separator}focus: init ${clean} (${branch})`;
    const cmRes = git(repoDir, ['commit', '--only', '-m', msg, '--', relFile], { nonInteractive });
    if (!cmRes.ok) {
      throw new ReposError(
        `No se pudo commitear el foco inicial (${relFile}): ${(cmRes.stderr || cmRes.stdout).trim()}`,
        EXIT_ERROR,
        'DEFAULT_FOCUS_COMMIT_FAILED'
      );
    }
    committed = true;
  }

  let pushed = false;
  let pushWarning: string | undefined;
  if (git(repoDir, ['remote', 'get-url', 'origin']).ok) {
    const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
    const pushArgs = hasUpstream ? ['push'] : ['push', '-u', 'origin', branch];
    const psRes = git(repoDir, pushArgs, { nonInteractive });
    if (psRes.ok) pushed = true;
    else pushWarning = (psRes.stderr || psRes.stdout || 'Fallo el push al remoto').trim();
  }

  // If user had no local focus set yet, ensure workspace reflects the new default immediately
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }

  return {
    branch,
    repoName,
    focus: clean,
    file,
    relFile,
    committed,
    pushed,
    pushWarning,
    targetDir: path.join(repoDir, clean),
  };
}

export function syncLocalFocusIntoDefault(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string
): { branch: string; repoName: string; focus: string; file: string; targetDir: string } {
  const repoName = path.basename(repoDir);
  const defaultFocus = loadBranchDefaultFocus(repoDir, branch);
  if (!defaultFocus) {
    throw new ReposError(
      `La rama "${branch}" no tiene foco inicial definido en ${normalizeRelPath(path.relative(repoDir, branchFocusFilePath(repoDir, branch)))}. Establecelo con "-" en "repos focus" o "repos focus <carpeta> --default".`,
      EXIT_ERROR,
      'NO_DEFAULT_FOCUS'
    );
  }
  const res = setFocusForBranch(ctx, repoDir, branch, defaultFocus);
  return {
    branch,
    repoName,
    focus: defaultFocus,
    file: branchFocusFilePath(repoDir, branch),
    targetDir: res.targetDir,
  };
}

export function getFocusPins(repoDir: string): string[] {
  const { focusPins } = loadRepoPinsConfig(repoDir);
  return focusPins.filter((rel) => {
    const full = path.join(repoDir, rel);
    try {
      return fs.statSync(full).isDirectory() && !fs.existsSync(path.join(full, '.git'));
    } catch {
      return false;
    }
  });
}

export function toggleFocusPin(repoDir: string, relPath: string): { pinned: boolean; pins: string[] } {
  const clean = normalizeSubfolder(repoDir, relPath);
  const cfg = loadRepoPinsConfig(repoDir);
  const idx = cfg.focusPins.indexOf(clean);
  let pinned: boolean;
  if (idx >= 0) {
    cfg.focusPins.splice(idx, 1);
    pinned = false;
  } else {
    cfg.focusPins.push(clean);
    pinned = true;
  }
  saveRepoPinsConfig(repoDir, cfg);
  return { pinned, pins: cfg.focusPins };
}

export function setFocusPin(repoDir: string, relPath: string, on: boolean): string[] {
  const clean = normalizeSubfolder(repoDir, relPath);
  const cfg = loadRepoPinsConfig(repoDir);
  const exists = cfg.focusPins.includes(clean);
  if (on && !exists) cfg.focusPins.push(clean);
  if (!on && exists) cfg.focusPins = cfg.focusPins.filter((p) => p !== clean);
  saveRepoPinsConfig(repoDir, cfg);
  return cfg.focusPins;
}

// ---------- commit & auto-pull & conflict resolution ----------
export type MessageParseResult =
  | { kind: 'ok'; message: string; normalized: boolean }
  | { kind: 'missing_description'; type: string; prefix: string }
  | { kind: 'missing_type'; rawText: string };

export function parseCommitMessage(ctx: WorkspaceContext, rawMessage: string): MessageParseResult {
  const trimmed = rawMessage.trim();
  const validTypes = ctx.config.commit.types.map((t) => t.type.toLowerCase());
  const sep = ctx.config.commit.separator;
  const escapedSep = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = trimmed.match(new RegExp(`^([a-zA-Z]+)(?:\\s*(?:${escapedSep}|:)\\s*(.*))?$`));

  if (match) {
    const candidateType = match[1].toLowerCase();
    const restDesc = typeof match[2] === 'string' ? match[2].trim() : '';
    if (validTypes.includes(candidateType)) {
      if (!restDesc) {
        return { kind: 'missing_description', type: candidateType, prefix: `${candidateType}${sep}` };
      }
      const normalized = `${candidateType}${sep}${restDesc}`;
      return { kind: 'ok', message: normalized, normalized: normalized !== trimmed };
    }
  }
  return { kind: 'missing_type', rawText: trimmed };
}

export function resolveOriginBaseBranch(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  nonInteractive = true
): string {
  const prs = loadPrCache(repoDir);
  if (prs[branch]?.base) return prs[branch].base!;
  if (ctx.config.protectedBranches.includes(branch) || BASE_BRANCHES.includes(branch)) return branch;
  const pr = resolveBranchPr(repoDir, branch, nonInteractive);
  if (pr?.base) return pr.base;
  const fb = findFallbackBranch(ctx, repoDir, branch);
  if (fb?.name) return fb.name;
  return branch;
}

export interface PullConflictContext {
  targetBranch: string;
  stashPopConflict: boolean;
  preMergeHead: string | null;
  stashRef: string | null;
  unmerged: string[];
  withMarkers: string[];
}

export interface PullBeforeCommitResult {
  ok: boolean;
  baseBranch: string;
  conflict?: PullConflictContext;
  hooksDownRun: string[];
}

function dropStashIfMatches(repoDir: string, stashRef: string | null): void {
  if (!stashRef) return;
  const top = gitOut(repoDir, ['rev-parse', '-q', '--verify', 'refs/stash']);
  if (top && top === stashRef) {
    git(repoDir, ['stash', 'drop', 'stash@{0}']);
  }
}

export function applyConflictResolution(
  repoDir: string,
  conflict: PullConflictContext,
  strategy: 'continue' | 'ours' | 'theirs' | 'abort'
): { resolved: boolean; message: string; remainingMarkers?: string[] } {
  const unmerged = getUnmergedFiles(repoDir);
  if (strategy === 'abort') {
    const ongoing = detectOngoingOperation(repoDir);
    if (ongoing) git(repoDir, ongoing.abortCmd);
    else if (conflict.preMergeHead) git(repoDir, ['reset', '--hard', conflict.preMergeHead]);
    if (conflict.stashRef) {
      const top = gitOut(repoDir, ['rev-parse', '-q', '--verify', 'refs/stash']);
      if (top && top === conflict.stashRef) git(repoDir, ['stash', 'pop']);
    }
    return { resolved: false, message: 'Pull cancelado y arbol de trabajo restaurado.' };
  }

  if (strategy === 'continue') {
    const allChanged = listChanges(repoDir).map((c) => c.file);
    const checkFiles = [...new Set([...unmerged, ...allChanged])];
    const stillMarked = checkFiles.filter((f) => fileHasConflictMarkers(repoDir, f));
    if (stillMarked.length) {
      return {
        resolved: false,
        message: `Aun quedan marcadores de conflicto en: ${stillMarked.join(', ')}`,
        remainingMarkers: stillMarked,
      };
    }
    git(repoDir, ['add', '-A']);
    dropStashIfMatches(repoDir, conflict.stashRef);
    return { resolved: true, message: `Conflictos con origin/${conflict.targetBranch} resueltos.` };
  }

  const sideFlag =
    strategy === 'ours'
      ? conflict.stashPopConflict
        ? '--theirs'
        : '--ours'
      : conflict.stashPopConflict
        ? '--ours'
        : '--theirs';

  for (const f of unmerged) {
    git(repoDir, ['checkout', sideFlag, '--', f]);
    git(repoDir, ['add', '--', f]);
  }
  dropStashIfMatches(repoDir, conflict.stashRef);
  return {
    resolved: true,
    message:
      strategy === 'ours'
        ? 'Se conservaron tus cambios locales en los archivos en conflicto.'
        : `Se aplicaron los cambios entrantes de origin/${conflict.targetBranch}.`,
  };
}

function pullSingleTargetForCommit(
  repoDir: string,
  targetBranch: string,
  nonInteractive: boolean
): { ok: true } | { ok: false; conflict: PullConflictContext } {
  const ls = git(repoDir, ['ls-remote', '--exit-code', '--heads', 'origin', targetBranch], {
    nonInteractive: true,
  });
  if (!ls.ok) return { ok: true };

  const preMergeHead = gitOut(repoDir, ['rev-parse', 'HEAD']) || null;
  const pullRes = git(repoDir, ['pull', '--no-rebase', 'origin', targetBranch], { nonInteractive });
  if (pullRes.ok) return { ok: true };

  const unmerged = getUnmergedFiles(repoDir);
  if (unmerged.length > 0 || detectOngoingOperation(repoDir)) {
    return {
      ok: false,
      conflict: {
        targetBranch,
        stashPopConflict: false,
        preMergeHead,
        stashRef: null,
        unmerged,
        withMarkers: unmerged.filter((f) => fileHasConflictMarkers(repoDir, f)),
      },
    };
  }

  const combined = `${pullRes.stdout}\n${pullRes.stderr}`.trim();
  const low = combined.toLowerCase();
  const dirtyBlocked =
    low.includes('would be overwritten by merge') ||
    low.includes('please commit your changes or stash them before you merge') ||
    low.includes('cannot pull with rebase: you have unstaged changes');

  if (dirtyBlocked) {
    const beforeStash = gitOut(repoDir, ['rev-parse', '-q', '--verify', 'refs/stash']);
    const stashPush = git(repoDir, ['stash', 'push', '-u', '-m', `repos-commit-autostash-${targetBranch}`], {
      nonInteractive,
    });
    if (!stashPush.ok) {
      throw new ReposError(`No se pudieron traer los cambios de origin/${targetBranch}: ${combined}`, EXIT_ERROR);
    }
    const afterStash = gitOut(repoDir, ['rev-parse', '-q', '--verify', 'refs/stash']);
    const stashRef = afterStash && afterStash !== beforeStash ? afterStash : null;

    const retry = git(repoDir, ['pull', '--no-rebase', 'origin', targetBranch], { nonInteractive });
    if (!retry.ok) {
      const retryUnmerged = getUnmergedFiles(repoDir);
      if (retryUnmerged.length > 0 || detectOngoingOperation(repoDir)) {
        return {
          ok: false,
          conflict: {
            targetBranch,
            stashPopConflict: false,
            preMergeHead,
            stashRef,
            unmerged: retryUnmerged,
            withMarkers: retryUnmerged.filter((f) => fileHasConflictMarkers(repoDir, f)),
          },
        };
      }
      if (stashRef) git(repoDir, ['stash', 'pop']);
      throw new ReposError(`No se pudieron traer los cambios de origin/${targetBranch}: ${retry.stderr}`, EXIT_ERROR);
    }

    if (stashRef) {
      const pop = git(repoDir, ['stash', 'pop']);
      const popUnmerged = getUnmergedFiles(repoDir);
      if (!pop.ok || popUnmerged.length > 0) {
        return {
          ok: false,
          conflict: {
            targetBranch,
            stashPopConflict: true,
            preMergeHead,
            stashRef,
            unmerged: popUnmerged,
            withMarkers: popUnmerged.filter((f) => fileHasConflictMarkers(repoDir, f)),
          },
        };
      }
    }
    return { ok: true };
  }

  throw new ReposError(`No se pudieron traer los cambios de origin/${targetBranch}:\n${combined}`, EXIT_ERROR);
}

export function pullOriginBeforeCommit(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  opts: { noHooks?: boolean; nonInteractive?: boolean; quiet?: boolean } = {}
): PullBeforeCommitResult {
  const nonInteractive = opts.nonInteractive ?? true;
  const baseBranch = resolveOriginBaseBranch(ctx, repoDir, branch, nonInteractive);
  if (!git(repoDir, ['remote', 'get-url', 'origin']).ok) {
    return { ok: true, baseBranch, hooksDownRun: [] };
  }

  const existingUnmerged = getUnmergedFiles(repoDir);
  if (existingUnmerged.length > 0 || detectOngoingOperation(repoDir)) {
    return {
      ok: false,
      baseBranch,
      conflict: {
        targetBranch: baseBranch,
        stashPopConflict: false,
        preMergeHead: null,
        stashRef: null,
        unmerged: existingUnmerged,
        withMarkers: existingUnmerged.filter((f) => fileHasConflictMarkers(repoDir, f)),
      },
      hooksDownRun: [],
    };
  }

  const baseRes = pullSingleTargetForCommit(repoDir, baseBranch, nonInteractive);
  if (!baseRes.ok) {
    return { ok: false, baseBranch, conflict: baseRes.conflict, hooksDownRun: [] };
  }

  if (branch !== baseBranch) {
    const hasRemoteSelf = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).ok;
    if (hasRemoteSelf) {
      git(repoDir, ['fetch', 'origin', branch], { nonInteractive: true });
      const behindSelf = parseInt(gitOut(repoDir, ['rev-list', '--count', `HEAD..origin/${branch}`]), 10) || 0;
      if (behindSelf > 0) {
        const selfRes = pullSingleTargetForCommit(repoDir, branch, nonInteractive);
        if (!selfRes.ok) {
          return { ok: false, baseBranch, conflict: selfRes.conflict, hooksDownRun: [] };
        }
      }
    }
  }

  const hooksDownRun: string[] = [];
  if (!opts.noHooks) {
    const autoCfg = loadAutoConfig(repoDir);
    if (autoCfg?.commandsDown.length) {
      if (
        process.env.REPOS_DISABLE_NX_AUTO !== '1' &&
        isNxRepo(repoDir) &&
        !isNxRootUpToDate(repoDir)
      ) {
        runNxRootInstallSync(repoDir);
      }
      runNpmScripts(repoDir, autoCfg.commandsDown, 'commands_down', { nonInteractive, quiet: opts.quiet });
      hooksDownRun.push(...autoCfg.commandsDown);
    }
  }
  return { ok: true, baseBranch, hooksDownRun };
}

export interface ExecuteCommitResult {
  branch: string;
  message: string;
  committedCount: number;
  ignoredFiles: string[];
  hooksCommitRun: string[];
  prMarkedReady: boolean;
  prWarning?: string;
}

export function executeCommitAndPush(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  message: string,
  opts: { noHooks?: boolean; nonInteractive?: boolean; quiet?: boolean } = {}
): ExecuteCommitResult {
  const repoName = path.basename(repoDir);
  const nonInteractive = opts.nonInteractive ?? true;
  const hooksCommitRun: string[] = [];

  if (!opts.noHooks) {
    const autoCfg = loadAutoConfig(repoDir);
    if (autoCfg?.commandsCommit.length) {
      runNpmScripts(repoDir, autoCfg.commandsCommit, 'commands_commit', { nonInteractive, quiet: opts.quiet });
      hooksCommitRun.push(...autoCfg.commandsCommit);
    }
  }

  const { allowed: finalChanges, ignored } = partitionChangesForBranch(
    ctx,
    repoDir,
    repoName,
    listChanges(repoDir),
    branch
  );

  const addRes = git(repoDir, ['add', '-A'], { nonInteractive });
  if (!addRes.ok) throw new ReposError(`Fallo git add: ${(addRes.stderr || addRes.stdout).trim()}`, EXIT_ERROR);

  unstageIgnoredFiles(ctx, repoDir, repoName, branch);

  const hasStagedDiff = !git(repoDir, ['diff', '--cached', '--quiet']).ok;
  const ongoing = detectOngoingOperation(repoDir);
  const commitArgs =
    !hasStagedDiff && !ongoing ? ['commit', '--allow-empty', '-m', message] : ['commit', '-m', message];

  const cmRes = git(repoDir, commitArgs, { nonInteractive });
  if (!cmRes.ok) {
    throw new ReposError(
      `Fallo el commit: ${(cmRes.stderr || cmRes.stdout).trim()}`,
      EXIT_ERROR,
      'COMMIT_FAILED'
    );
  }

  const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
  const pushArgs = hasUpstream ? ['push'] : ['push', '-u', 'origin', branch];
  const psRes = git(repoDir, pushArgs, { nonInteractive });
  if (!psRes.ok) {
    throw new ReposError(
      `Fallo el push (el commit existe en local): ${(psRes.stderr || psRes.stdout).trim()}`,
      EXIT_ERROR,
      'PUSH_FAILED'
    );
  }

  const ready = markPrReadyIfDraft(ctx, repoDir, branch, nonInteractive);
  triggerNxAutoInstall(repoDir);
  return {
    branch,
    message,
    committedCount: finalChanges.length,
    ignoredFiles: ignored.map((i) => i.file),
    hooksCommitRun,
    prMarkedReady: ready.changed,
    prWarning: ready.warning,
  };
}

export function runAutoReviewCommitStep(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  opts: { nonInteractive?: boolean; quiet?: boolean } = {}
): { ran: boolean; committedCount: number } {
  if (ctx.config.protectedBranches.includes(branch)) {
    throw new ReposError(
      `Seguridad: no se permite ejecutar el commit automatico de review sobre la rama protegida "${branch}".`,
      EXIT_ERROR
    );
  }
  const autoCfg = loadAutoConfig(repoDir);
  if (!autoCfg?.commandsUp.length) return { ran: false, committedCount: 0 };

  const repoName = path.basename(repoDir);
  const nonInteractive = opts.nonInteractive ?? true;
  runNpmScripts(repoDir, autoCfg.commandsUp, 'commands_up', { nonInteractive, quiet: opts.quiet });

  unstageIgnoredFiles(ctx, repoDir, repoName, branch);
  const { allowed: changes } = partitionChangesForBranch(ctx, repoDir, repoName, listChanges(repoDir), branch);
  const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
  const pushArgs = hasUpstream ? ['push', 'origin', branch] : ['push', '-u', 'origin', branch];

  if (!changes.length) {
    if (git(repoDir, ['remote', 'get-url', 'origin']).ok) {
      const ps = git(repoDir, pushArgs, { nonInteractive });
      if (!ps.ok) throw new ReposError(`Fallo el push de "${branch}" a origin: ${ps.stderr}`, EXIT_ERROR);
    }
    return { ran: true, committedCount: 0 };
  }

  const sensitive = changes.filter((f) => !f.deleted && isSensitiveFile(f.file));
  if (sensitive.length) {
    throw new ReposError(
      `Commit automatico detenido: archivos sensibles detectados (${sensitive.map((s) => s.file).join(', ')}).`,
      EXIT_ERROR,
      'SENSITIVE_FILES'
    );
  }

  const commitMsg = autoCfg.message || `chore${ctx.config.commit.separator}auto: npm run ${autoCfg.commandsUp.join(', ')}`;
  git(repoDir, ['add', '-A'], { nonInteractive });
  unstageIgnoredFiles(ctx, repoDir, repoName, branch);
  const cm = git(repoDir, ['commit', '-m', commitMsg], { nonInteractive });
  if (!cm.ok) throw new ReposError(`Fallo el commit automatico: ${(cm.stderr || cm.stdout).trim()}`, EXIT_ERROR);
  const ps = git(repoDir, pushArgs, { nonInteractive });
  if (!ps.ok) throw new ReposError(`Fallo el push automatico a origin/${branch}: ${(ps.stderr || ps.stdout).trim()}`, EXIT_ERROR);
  return { ran: true, committedCount: changes.length };
}
