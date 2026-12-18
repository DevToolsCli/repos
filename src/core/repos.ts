import fs from 'node:fs';
import path from 'node:path';
import { loadAutoRepoManager, runAutoRepoInstall } from './auto.ts';
import { CONFIG_FILENAME, fetchRemoteReposConfig, isRepoAllowed, normalizeConfig, parseJsonc } from './config.ts';
import { writeDxContext } from './dxContext.ts';
import {
  hasRootVsCodeConfigFiles,
  isVsCodeLikeEditor,
  OrgProfileSyncResult,
  resolveEditorProfileName,
  supportsEditorProfileFlag,
  syncOrgEditorProfile,
  syncRootVsCodeConfigToProfile,
} from './editorProfile.ts';
import { gh, gitAsync, IS_WIN, openInEditor, openInteractiveShell, runCommand, runCommandAsync } from './exec.ts';
import { recordNxRootInstalled, triggerNxAutoInstall } from './nx.ts';
import {
  applyIgnore,
  ensureInitializedState,
  focusSubfolderFor,
  getCurrentBranch,
  getRepoPath,
  getVisibleRepos,
  listLocalRepos,
  loadState,
  saveState,
  setRepoVisible,
  updateWorkspace,
} from './state.ts';
import { EXIT_ERROR, ReposError, LocalState, WorkspaceContext } from './types.ts';

const cmp = (a: string, b: string) => a.localeCompare(b);
const uniq = (a: string[]) => [...new Set(a)];

export function listRemoteRepos(ctx: WorkspaceContext, nonInteractive = true): string[] {
  if (!ctx.config.org) {
    throw new ReposError(
      'No se pudo determinar la organizacion de GitHub. Usa --org <org> o ejecuta "repos init".',
      EXIT_ERROR,
      'MISSING_ORG'
    );
  }
  const r = gh(
    ctx.rootDir,
    ['repo', 'list', ctx.config.org, '--limit', '1000', '--no-archived', '--json', 'name'],
    { nonInteractive }
  );
  if (!r.ok) {
    throw new ReposError(
      `No se pudo consultar GitHub (¿gh instalado y autenticado?): ${(r.stderr || r.stdout).trim()}`,
      EXIT_ERROR,
      'GH_REPO_LIST_FAILED'
    );
  }
  const parsed = JSON.parse(r.stdout || '[]') as Array<{ name: string }>;
  return uniq(parsed.map((x) => x.name).filter((n) => isRepoAllowed(ctx, n))).sort(cmp);
}

export interface UpdateRegistryResult {
  ok: boolean;
  state: LocalState;
  total: number;
  added: string[];
  removed: string[];
  message: string;
}

export function updateCloudRegistry(
  ctx: WorkspaceContext,
  opts: { nonInteractive?: boolean } = {}
): UpdateRegistryResult {
  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  const local = new Set(listLocalRepos(ctx));
  let remote: string[];
  try {
    remote = listRemoteRepos(ctx, opts.nonInteractive ?? true);
  } catch (e) {
    return {
      ok: false,
      state,
      total: state.known.length,
      added: [],
      removed: [],
      message: (e as Error).message,
    };
  }

  const prevKnown = new Set(state.known);
  const remoteSet = new Set(remote);
  const added = remote.filter((n) => !prevKnown.has(n));
  const removed = state.known.filter((n) => !remoteSet.has(n));

  state.known = remote;
  state.work = state.work.filter((n) => remoteSet.has(n) || local.has(n));
  saveState(ctx, state);
  applyIgnore(ctx, state);

  const lines = [`Registro actualizado: ${remote.length} repo(s) activos en ${ctx.config.org}.`];
  if (added.length) lines.push(`+ Nuevos: ${added.join(', ')}`);
  if (removed.length) lines.push(`- Eliminados: ${removed.join(', ')}`);
  if (!added.length && !removed.length) lines.push('Sin cambios respecto al registro anterior.');

  return { ok: true, state, total: remote.length, added, removed, message: lines.join('\n') };
}

export function cloneRepo(
  ctx: WorkspaceContext,
  name: string,
  opts: { nonInteractive?: boolean; quiet?: boolean } = {}
): boolean {
  if (!ctx.config.org) {
    throw new ReposError('Falta la organizacion de GitHub para clonar repositorios.', EXIT_ERROR, 'MISSING_ORG');
  }
  const r = gh(ctx.rootDir, ['repo', 'clone', `${ctx.config.org}/${name}`], {
    stdio: opts.quiet ? 'pipe' : 'inherit',
    nonInteractive: opts.nonInteractive,
  });
  return r.ok && fs.existsSync(path.join(ctx.rootDir, name, '.git'));
}

export interface SelectReposResult {
  work: string[];
  cloned: string[];
  failedClone: string[];
  removed: string[];
  installLogs: string[];
  trackedSubrepos: string[];
}

export function applyRepoSelection(
  ctx: WorkspaceContext,
  chosenNames: string[],
  opts: {
    nonInteractive?: boolean;
    quiet?: boolean;
    onProgress?: (msg: string) => void;
  } = {}
): SelectReposResult {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  const prevWork = new Set(state.work);
  const chosen = uniq(chosenNames.filter((n) => isRepoAllowed(ctx, n))).sort(cmp);
  const removed = state.work.filter((n) => !chosen.includes(n));

  const cloned: string[] = [];
  const failedClone: string[] = [];
  const installLogs: string[] = [];
  const newWork: string[] = [];

  for (const n of chosen) {
    if (!local.has(n)) {
      opts.onProgress?.(`Clonando ${n}...`);
      if (!cloneRepo(ctx, n, opts)) {
        failedClone.push(n);
        continue;
      }
      cloned.push(n);
      try {
        const repoPath = path.join(ctx.rootDir, n);
        const inst = runAutoRepoInstall(repoPath, {
          nonInteractive: opts.nonInteractive,
          quiet: opts.quiet,
          onStart: (m) => opts.onProgress?.(`[${n}] Ejecutando ${m.label}...`),
        });
        if (inst.ran && inst.manager) {
          installLogs.push(inst.ok ? `${n}: ${inst.manager.label} ok` : `${n}: fallo ${inst.manager.label}`);
          if (inst.ok) recordNxRootInstalled(repoPath, inst.manager.key);
        } else {
          triggerNxAutoInstall(repoPath);
        }
      } catch (e) {
        installLogs.push(`${n}: ${(e as Error).message}`);
      }
    }
    newWork.push(n);
  }

  state.work = newWork;
  saveState(ctx, state);

  try {
    for (const n of removed) setRepoVisible(ctx, n, false);
    for (const n of newWork.filter((x) => !prevWork.has(x))) setRepoVisible(ctx, n, true);
    updateWorkspace(ctx);
  } catch {
    /* ignore workspace formatting errors */
  }

  const trackedSubrepos = applyIgnore(ctx, state);
  return { work: newWork, cloned, failedClone, removed, installLogs, trackedSubrepos };
}

export async function updateCloudRegistryAsync(
  ctx: WorkspaceContext
): Promise<UpdateRegistryResult> {
  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  const local = new Set(listLocalRepos(ctx));
  if (!ctx.config.org) {
    return {
      ok: false,
      state,
      total: state.known.length,
      added: [],
      removed: [],
      message: 'No hay organizacion configurada.',
    };
  }
  const r = await runCommandAsync(
    'gh',
    ['repo', 'list', ctx.config.org, '--limit', '1000', '--no-archived', '--json', 'name'],
    { cwd: ctx.rootDir, nonInteractive: true }
  );
  if (!r.ok) {
    return {
      ok: false,
      state,
      total: state.known.length,
      added: [],
      removed: [],
      message: `No se pudo consultar GitHub: ${(r.stderr || r.stdout).trim()}`,
    };
  }
  let remote: string[] = [];
  try {
    const parsed = JSON.parse(r.stdout || '[]') as Array<{ name: string }>;
    remote = uniq(parsed.map((x) => x.name).filter((n) => isRepoAllowed(ctx, n))).sort(cmp);
  } catch {
    return {
      ok: false,
      state,
      total: state.known.length,
      added: [],
      removed: [],
      message: 'Respuesta invalida de gh repo list.',
    };
  }

  const prevKnown = new Set(state.known);
  const remoteSet = new Set(remote);
  const added = remote.filter((n) => !prevKnown.has(n));
  const removed = state.known.filter((n) => !remoteSet.has(n));

  state.known = remote;
  state.work = state.work.filter((n) => remoteSet.has(n) || local.has(n));
  saveState(ctx, state);
  applyIgnore(ctx, state);

  const lines = [`Registro actualizado: ${remote.length} repo(s) activos en ${ctx.config.org}.`];
  if (added.length) lines.push(`+ Nuevos: ${added.join(', ')}`);
  if (removed.length) lines.push(`- Eliminados: ${removed.join(', ')}`);
  if (!added.length && !removed.length) lines.push('Sin cambios respecto al registro anterior.');
  return { ok: true, state, total: remote.length, added, removed, message: lines.join('\n') };
}

export async function applyRepoSelectionAsync(
  ctx: WorkspaceContext,
  chosenNames: string[],
  onProgress?: (line: string) => void
): Promise<SelectReposResult> {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  const prevWork = new Set(state.work);
  const chosen = uniq(chosenNames.filter((n) => isRepoAllowed(ctx, n))).sort(cmp);
  const removed = state.work.filter((n) => !chosen.includes(n));

  const cloned: string[] = [];
  const failedClone: string[] = [];
  const installLogs: string[] = [];
  const newWork: string[] = [];

  for (const n of chosen) {
    if (!local.has(n)) {
      onProgress?.(`↓ Clonando ${ctx.config.org}/${n}...`);
      const res = await runCommandAsync('gh', ['repo', 'clone', `${ctx.config.org}/${n}`], {
        cwd: ctx.rootDir,
        nonInteractive: true,
      });
      if (!res.ok || !fs.existsSync(path.join(ctx.rootDir, n, '.git'))) {
        failedClone.push(n);
        onProgress?.(`✖ Fallo el clonado de ${n}`);
        continue;
      }
      cloned.push(n);
      onProgress?.(`✓ Clonado ${n}`);
      try {
        const repoPath = path.join(ctx.rootDir, n);
        const mgr = loadAutoRepoManager(repoPath);
        if (mgr) {
          onProgress?.(`⚙ [${n}] Ejecutando ${mgr.label}...`);
          const inst = await runCommandAsync(mgr.cmd, mgr.args, {
            cwd: repoPath,
            shell: IS_WIN,
            nonInteractive: true,
          });
          if (inst.ok) {
            installLogs.push(`${n}: ${mgr.label} ok`);
            onProgress?.(`✓ [${n}] ${mgr.label} completado`);
            recordNxRootInstalled(repoPath, mgr.key);
          } else {
            installLogs.push(`${n}: fallo ${mgr.label}`);
            onProgress?.(`✖ [${n}] fallo ${mgr.label}`);
          }
        } else {
          triggerNxAutoInstall(repoPath);
        }
      } catch (e) {
        installLogs.push(`${n}: ${(e as Error).message}`);
      }
    }
    newWork.push(n);
  }

  state.work = newWork;
  saveState(ctx, state);

  try {
    for (const n of removed) setRepoVisible(ctx, n, false);
    for (const n of newWork.filter((x) => !prevWork.has(x))) setRepoVisible(ctx, n, true);
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }

  const trackedSubrepos = applyIgnore(ctx, state);
  return { work: newWork, cloned, failedClone, removed, installLogs, trackedSubrepos };
}

function removeDirectoryForce(dir: string): boolean {
  if (!fs.existsSync(dir)) return true;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return !fs.existsSync(dir);
  } catch {
    if (IS_WIN) {
      runCommand('cmd.exe', ['/c', 'rmdir', '/s', '/q', dir]);
      return !fs.existsSync(dir);
    }
    return false;
  }
}

export interface CleanCandidate {
  name: string;
  reason: 'deleted_remote' | 'removed_from_work';
}

export function findCleanCandidates(ctx: WorkspaceContext, state: LocalState): CleanCandidate[] {
  const local = listLocalRepos(ctx).filter((n) => ctx.mode !== 'root' || n !== ctx.rootName);
  const remoteSet = new Set(state.known);
  const workSet = new Set(state.work);
  return local
    .filter((n) => (state.known.length > 0 && !remoteSet.has(n)) || !workSet.has(n))
    .map((n) => ({
      name: n,
      reason: state.known.length > 0 && !remoteSet.has(n) ? 'deleted_remote' : 'removed_from_work',
    }));
}

export function executeCleanRepos(
  ctx: WorkspaceContext,
  targets: string[]
): { deleted: string[]; failed: string[] } {
  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  const deleted: string[] = [];
  const failed: string[] = [];

  for (const n of targets) {
    try {
      setRepoVisible(ctx, n, false);
    } catch {
      /* ignore */
    }
    if (removeDirectoryForce(path.join(ctx.rootDir, n))) {
      deleted.push(n);
      state.work = state.work.filter((w) => w !== n);
      if (state.focus[n]) delete state.focus[n];
    } else {
      failed.push(n);
    }
  }

  if (deleted.length && fs.existsSync(ctx.workspaceFile)) {
    try {
      const ws = parseJsonc<{ settings?: Record<string, Record<string, unknown>> }>(
        fs.readFileSync(ctx.workspaceFile, 'utf8')
      );
      if (ws.settings && ws.settings['files.exclude']) {
        for (const n of deleted) delete ws.settings['files.exclude'][n];
        fs.writeFileSync(ctx.workspaceFile, JSON.stringify(ws, null, 2) + '\n', 'utf8');
      }
    } catch {
      /* ignore */
    }
  }

  saveState(ctx, state);
  applyIgnore(ctx, state);
  return { deleted, failed };
}

export interface SyncRepoResult {
  name: string;
  kind: 'ok' | 'info' | 'skip' | 'error';
  message: string;
}

async function syncOneRepo(ctx: WorkspaceContext, name: string, fetchOnly: boolean): Promise<SyncRepoResult> {
  const dir = getRepoPath(ctx, name);
  const f = await gitAsync(dir, ['fetch', '--prune']);
  if (!f.ok) return { name, kind: 'error', message: 'fallo el fetch' };
  const branch = (await gitAsync(dir, ['branch', '--show-current'])).stdout.trim();
  if (!branch) return { name, kind: 'skip', message: 'omitido: HEAD desacoplado' };
  const up = await gitAsync(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  if (!up.ok) return { name, kind: 'skip', message: 'omitido: sin upstream' };

  const cnt = await gitAsync(dir, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
  const [ahead, behind] = cnt.stdout.trim().split(/\s+/).map(Number);
  if (!cnt.ok || Number.isNaN(behind)) return { name, kind: 'error', message: 'no se pudo comparar con remoto' };
  if (behind === 0) return { name, kind: 'ok', message: ahead ? `al dia (${ahead} sin subir)` : 'al dia' };
  if (ahead > 0) return { name, kind: 'skip', message: `omitido: divergio (↑${ahead}, ↓${behind})` };
  if (fetchOnly) return { name, kind: 'info', message: `atras ${behind}` };
  if ((await gitAsync(dir, ['status', '--porcelain'])).stdout.trim()) {
    return { name, kind: 'skip', message: `omitido: cambios locales (↓${behind})` };
  }
  const pull = await gitAsync(dir, ['pull', '--ff-only']);
  if (pull.ok) triggerNxAutoInstall(dir);
  return pull.ok
    ? { name, kind: 'ok', message: `actualizado (+${behind})` }
    : { name, kind: 'skip', message: 'omitido: pull --ff-only fallo' };
}

export async function syncWorkRepos(
  ctx: WorkspaceContext,
  opts: { fetchOnly?: boolean; onResult?: (r: SyncRepoResult) => void } = {}
): Promise<SyncRepoResult[]> {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  const names = state.work.filter((n) => local.has(n)).sort(cmp);
  if (!names.length) return [];

  const results: SyncRepoResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const r = await syncOneRepo(ctx, names[next++], Boolean(opts.fetchOnly));
      results.push(r);
      opts.onResult?.(r);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
  return results.sort((a, b) => cmp(a.name, b.name));
}

// ---------- Mass sync of ALL local branches across all work repos ----------
export interface BranchSyncItem {
  branch: string;
  kind: 'updated' | 'up-to-date' | 'skipped' | 'error';
  message: string;
}

export interface RepoMassSyncResult {
  repo: string;
  fetchOk: boolean;
  branches: BranchSyncItem[];
  error?: string;
}

async function syncAllBranchesForRepo(ctx: WorkspaceContext, name: string): Promise<RepoMassSyncResult> {
  const dir = getRepoPath(ctx, name);
  const fetchRes = await gitAsync(dir, ['fetch', '--all', '--prune']);
  if (!fetchRes.ok) {
    return {
      repo: name,
      fetchOk: false,
      branches: [],
      error: (fetchRes.stderr || 'fallo git fetch --all --prune').trim(),
    };
  }

  const current = (await gitAsync(dir, ['branch', '--show-current'])).stdout.trim();
  const dirty = Boolean((await gitAsync(dir, ['status', '--porcelain'])).stdout.trim());

  const refsRes = await gitAsync(dir, [
    'for-each-ref',
    '--format=%(refname:short)%09%(upstream:short)',
    'refs/heads',
  ]);
  const lines = refsRes.stdout.split(/\r?\n/).filter(Boolean);
  const branches: BranchSyncItem[] = [];

  for (const line of lines) {
    const [branch, explicitUpstream = ''] = line.split('\t');
    let remoteRef = explicitUpstream.trim();
    if (!remoteRef) {
      const hasOrigin = await gitAsync(dir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`]);
      if (hasOrigin.ok) remoteRef = `origin/${branch}`;
    }
    if (!remoteRef) {
      branches.push({ branch, kind: 'skipped', message: 'sin remoto' });
      continue;
    }

    const cnt = await gitAsync(dir, ['rev-list', '--left-right', '--count', `${branch}...${remoteRef}`]);
    const [ahead, behind] = cnt.stdout.trim().split(/\s+/).map(Number);
    if (!cnt.ok || Number.isNaN(behind)) {
      branches.push({ branch, kind: 'error', message: 'error comparando con remoto' });
      continue;
    }
    if (behind === 0) {
      branches.push({
        branch,
        kind: 'up-to-date',
        message: ahead > 0 ? `al dia (↑${ahead})` : 'al dia',
      });
      continue;
    }
    if (ahead > 0) {
      branches.push({ branch, kind: 'skipped', message: `divergio (↑${ahead}, ↓${behind})` });
      continue;
    }

    // Strictly behind: safe fast-forward update
    if (branch === current) {
      if (dirty) {
        branches.push({ branch, kind: 'skipped', message: `cambios locales (↓${behind})` });
        continue;
      }
      const pullRes = await gitAsync(dir, ['pull', '--ff-only']);
      if (pullRes.ok) triggerNxAutoInstall(dir);
      branches.push(
        pullRes.ok
          ? { branch, kind: 'updated', message: `actualizada (+${behind})` }
          : { branch, kind: 'error', message: 'pull --ff-only fallo' }
      );
    } else {
      // Fast-forward non-checked-out local branch without touching working tree!
      const slashIdx = remoteRef.indexOf('/');
      const remoteName = slashIdx > 0 ? remoteRef.slice(0, slashIdx) : 'origin';
      const remoteBranch = slashIdx > 0 ? remoteRef.slice(slashIdx + 1) : branch;
      const ffRes = await gitAsync(dir, ['fetch', remoteName, `${remoteBranch}:${branch}`]);
      branches.push(
        ffRes.ok
          ? { branch, kind: 'updated', message: `actualizada (+${behind})` }
          : { branch, kind: 'skipped', message: 'no fast-forward' }
      );
    }
  }

  return { repo: name, fetchOk: true, branches };
}

export async function syncAllBranchesAcrossRepos(
  ctx: WorkspaceContext,
  opts: { onRepoDone?: (r: RepoMassSyncResult) => void } = {}
): Promise<RepoMassSyncResult[]> {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  const names = state.work.filter((n) => local.has(n)).sort(cmp);
  if (!names.length) return [];

  const results: RepoMassSyncResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const r = await syncAllBranchesForRepo(ctx, names[next++]);
      results.push(r);
      opts.onRepoDone?.(r);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
  return results.sort((a, b) => cmp(a.repo, b.repo));
}

export interface RepoDashboardRow {
  name: string;
  downloaded: boolean;
  visible: boolean;
  branch: string;
  branchCount: number;
  focus: string | null;
  ahead: number;
  unpushedCommits: number;
  unpushedBranches: number;
  pendingPull: number;
  dirty: number;
  pendingPush: number;
}

function collectBranchStats(dir: string): {
  branchCount: number;
  unpushedCommits: number;
  unpushedBranches: number;
  pendingPull: number;
} {
  const localRefsRes = runCommand(
    'git',
    ['for-each-ref', '--format=%(refname:short)%09%(upstream:short)', 'refs/heads'],
    { cwd: dir }
  );
  const localEntries = localRefsRes.ok
    ? localRefsRes.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [name, upstream = ''] = line.split('\t');
          return { name: name.trim(), upstream: upstream.trim() };
        })
        .filter((e) => Boolean(e.name))
    : [];

  const remoteRefsRes = runCommand('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], {
    cwd: dir,
  });
  const originBranches = new Set(
    remoteRefsRes.ok
      ? remoteRefsRes.stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => s.startsWith('origin/') && s !== 'origin/HEAD')
          .map((s) => s.slice('origin/'.length))
      : []
  );

  const uniqueNames = new Set<string>([...localEntries.map((e) => e.name), ...originBranches]);
  const branchCount = uniqueNames.size;

  const totalUnpushedRes = runCommand('git', ['rev-list', '--count', '--branches', '--not', '--remotes'], { cwd: dir });
  const unpushedCommits = totalUnpushedRes.ok ? parseInt(totalUnpushedRes.stdout.trim(), 10) || 0 : 0;

  let unpushedBranches = 0;
  let pendingPull = 0;

  for (const entry of localEntries) {
    if (unpushedCommits > 0) {
      const r = runCommand('git', ['rev-list', '--count', entry.name, '--not', '--remotes'], { cwd: dir });
      if (r.ok && (parseInt(r.stdout.trim(), 10) || 0) > 0) unpushedBranches++;
    }
    const remoteRef = entry.upstream || (originBranches.has(entry.name) ? `origin/${entry.name}` : '');
    if (remoteRef) {
      const behindRes = runCommand('git', ['rev-list', '--count', `${entry.name}..${remoteRef}`], { cwd: dir });
      if (behindRes.ok) pendingPull += parseInt(behindRes.stdout.trim(), 10) || 0;
    }
  }

  return { branchCount, unpushedCommits, unpushedBranches, pendingPull };
}

export async function fetchWorkReposBackgroundAsync(ctx: WorkspaceContext): Promise<void> {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  const names = state.work.filter((n) => local.has(n));
  if (!names.length) return;
  let idx = 0;
  const worker = async () => {
    while (idx < names.length) {
      const name = names[idx++];
      await gitAsync(getRepoPath(ctx, name), ['fetch', '--prune']);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, names.length) }, worker));
}

export function getRepoDashboardRows(ctx: WorkspaceContext): RepoDashboardRow[] {
  const { state } = ensureInitializedState(ctx);
  const local = new Set(listLocalRepos(ctx));
  let visible = new Set<string>();
  try {
    visible = getVisibleRepos(ctx);
  } catch {
    visible = new Set();
  }
  const work = state.work.filter((n) => isRepoAllowed(ctx, n)).sort(cmp);
  return work.map((name) => {
    const downloaded = local.has(name);
    if (!downloaded) {
      return {
        name,
        downloaded: false,
        visible: false,
        branch: '',
        branchCount: 0,
        focus: null,
        ahead: 0,
        unpushedCommits: 0,
        unpushedBranches: 0,
        pendingPull: 0,
        dirty: 0,
        pendingPush: 0,
      };
    }
    const dir = getRepoPath(ctx, name);
    const branch = getCurrentBranch(dir);
    const focus = branch ? focusSubfolderFor(ctx, name, branch, state) : null;
    const statusRes = runCommand('git', ['status', '--porcelain'], { cwd: dir });
    const dirty = statusRes.ok ? statusRes.stdout.split(/\r?\n/).filter(Boolean).length : 0;
    const cntRes = runCommand('git', ['rev-list', '--count', '@{u}..HEAD'], { cwd: dir });
    const ahead = cntRes.ok ? parseInt(cntRes.stdout.trim(), 10) || 0 : 0;
    const stats = collectBranchStats(dir);
    const unpushedCommits = Math.max(ahead, stats.unpushedCommits);
    const unpushedBranches = stats.unpushedBranches || (unpushedCommits > 0 ? 1 : 0);
    return {
      name,
      downloaded: true,
      visible: visible.has(name),
      branch,
      branchCount: stats.branchCount,
      focus,
      ahead,
      unpushedCommits,
      unpushedBranches,
      pendingPull: stats.pendingPull,
      dirty,
      pendingPush: unpushedCommits + dirty,
    };
  });
}

export type ExtensionsResult = OrgProfileSyncResult;

export function installRecommendedExtensions(
  ctx: WorkspaceContext,
  opts: {
    profileOverride?: string;
    noProfile?: boolean;
    includeLocal?: boolean;
    syncSettings?: boolean;
    onProgress?: (msg: string) => void;
  } = {}
): ExtensionsResult {
  return syncOrgEditorProfile(ctx, opts);
}

export function openWorkspaceInEditor(
  ctx: WorkspaceContext,
  opts: {
    newWindow?: boolean;
    profileOverride?: string;
    noProfile?: boolean;
    includeLocal?: boolean;
    syncSettings?: boolean;
    skipSyncProfile?: boolean;
  } = {}
): string {
  updateWorkspace(ctx);
  for (const repo of getVisibleRepos(ctx)) {
    triggerNxAutoInstall(getRepoPath(ctx, repo));
  }
  const args: string[] = [];
  let profileLabel = '';
  let syncSummary = '';
  let requestedProfile: string | null = null;
  let needsPostLaunchConfigSync = false;
  const shouldSyncSettings =
    opts.syncSettings !== undefined ? opts.syncSettings : ctx.config.profileSyncSettings !== false;

  if (isVsCodeLikeEditor(ctx.config.editor)) {
    requestedProfile = resolveEditorProfileName(ctx, opts);
    if (requestedProfile && supportsEditorProfileFlag(ctx.config.editor, ctx.rootDir)) {
      if (!opts.skipSyncProfile) {
        const syncRes = syncOrgEditorProfile(ctx, {
          profileOverride: opts.profileOverride,
          noProfile: opts.noProfile,
          includeLocal: opts.includeLocal,
          syncSettings: shouldSyncSettings,
        });
        const parts: string[] = [];
        if (syncRes.installed.length > 0) {
          const localNote = syncRes.installedLocal.length
            ? ` (${syncRes.installedLocal.length} local/no publicada)`
            : '';
          parts.push(`${syncRes.installed.length} ext. instaladas${localNote}`);
        }
        if (syncRes.syncedConfigFiles.length > 0) {
          parts.push(`config .vscode aplicada (${syncRes.syncedConfigFiles.join(', ')})`);
        } else if (shouldSyncSettings && !syncRes.profileDir && hasRootVsCodeConfigFiles(ctx.rootDir)) {
          needsPostLaunchConfigSync = true;
        }
        if (parts.length > 0) syncSummary = ` · ${parts.join(' · ')}`;
      }
      args.push('--profile', requestedProfile);
      profileLabel = ` con perfil "${requestedProfile}"`;
    }
    args.push(opts.newWindow ? '-n' : '-r');
  }
  args.push(ctx.workspaceFile);
  openInEditor(ctx.config.editor, ctx.rootDir, args, true);

  // If this is the very first launch creating the profile, wait briefly for VS Code to create its profile folder and transfer `.vscode/` config
  if (needsPostLaunchConfigSync && requestedProfile) {
    const deadline = Date.now() + 1800;
    while (Date.now() < deadline) {
      const cfg = syncRootVsCodeConfigToProfile(ctx, ctx.config.editor, requestedProfile);
      if (cfg.profileDir) {
        if (cfg.syncedConfigFiles.length > 0) {
          syncSummary += ` · config .vscode aplicada (${cfg.syncedConfigFiles.join(', ')})`;
        }
        break;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }
  }

  return `Abriendo ${ctx.config.workspaceFile}${profileLabel} en ${opts.newWindow ? 'nueva ventana' : 'la misma ventana'} con "${ctx.config.editor}"${syncSummary}...`;
}

export function openRepoTerminal(ctx: WorkspaceContext, repo: string): { dir: string; label: string } {
  const baseDir = getRepoPath(ctx, repo);
  if (!fs.existsSync(baseDir)) {
    throw new ReposError(`No existe la carpeta del repositorio: ${baseDir}`, EXIT_ERROR, 'REPO_NOT_FOUND');
  }
  triggerNxAutoInstall(baseDir);
  const state = loadState(ctx);
  const branch = getCurrentBranch(baseDir);
  const focus = branch ? focusSubfolderFor(ctx, repo, branch, state) : null;
  const dir = focus ? path.join(baseDir, focus) : baseDir;
  const label = focus ? `${repo}/${focus}` : repo;
  writeDxContext({
    repoDir: baseDir,
    repoName: repo,
    targetDir: dir,
    branch,
    source: 'terminal',
  });
  openInteractiveShell(dir);
  return { dir, label };
}

export function listAllOrgReposRaw(ctx: WorkspaceContext, nonInteractive = true): string[] {
  if (!ctx.config.org) return [];
  const r = gh(
    ctx.rootDir,
    ['repo', 'list', ctx.config.org, '--limit', '1000', '--no-archived', '--json', 'name'],
    { nonInteractive }
  );
  if (!r.ok) return [];
  try {
    const parsed = JSON.parse(r.stdout || '[]') as Array<{ name: string }>;
    return uniq(parsed.map((x) => x.name)).sort(cmp);
  } catch {
    return [];
  }
}

export interface LinkUnificationRepoResult {
  org: string;
  rootRepo: string;
  rootRepoPath?: string;
  cloned: boolean;
  configLoadedFrom: 'local' | 'remote' | 'none';
}

export function linkUnificationRepo(
  ctx: WorkspaceContext,
  opts: {
    rootRepo: string;
    rootPath?: string;
    clone?: boolean;
    cloneDir?: string;
    nonInteractive?: boolean;
    quiet?: boolean;
  }
): LinkUnificationRepoResult {
  const org = ctx.config.org;
  if (!org) {
    throw new ReposError('Se requiere la organizacion (--org <org>) para enlazar el repo de unificacion.', EXIT_ERROR, 'MISSING_ORG');
  }
  const rootRepo = opts.rootRepo.trim();
  if (!rootRepo) {
    throw new ReposError('Debes indicar el nombre del repositorio de unificacion.', EXIT_ERROR, 'MISSING_ROOT_REPO');
  }

  let rootRepoPath = opts.rootPath ? path.resolve(opts.rootPath) : undefined;
  let cloned = false;

  if (!rootRepoPath) {
    const siblingCandidate = path.join(ctx.rootDir, rootRepo);
    if (fs.existsSync(path.join(siblingCandidate, '.git'))) {
      rootRepoPath = siblingCandidate;
    }
  }

  if (opts.clone && !rootRepoPath) {
    const targetParent = opts.cloneDir ? path.resolve(opts.cloneDir) : ctx.rootDir;
    fs.mkdirSync(targetParent, { recursive: true });
    const cloneRes = gh(targetParent, ['repo', 'clone', `${org}/${rootRepo}`], {
      stdio: opts.quiet ? 'pipe' : 'inherit',
      nonInteractive: opts.nonInteractive,
    });
    const dest = path.join(targetParent, rootRepo);
    if (!cloneRes.ok || !fs.existsSync(path.join(dest, '.git'))) {
      throw new ReposError(
        `No se pudo clonar "${org}/${rootRepo}": ${(cloneRes.stderr || cloneRes.stdout).trim()}`,
        EXIT_ERROR,
        'CLONE_ROOT_FAILED'
      );
    }
    rootRepoPath = dest;
    cloned = true;
  }

  let rawCfg: Record<string, unknown> | null = null;
  let configLoadedFrom: 'local' | 'remote' | 'none' = 'none';

  if (rootRepoPath && fs.existsSync(path.join(rootRepoPath, CONFIG_FILENAME))) {
    try {
      rawCfg = JSON.parse(
        fs.readFileSync(path.join(rootRepoPath, CONFIG_FILENAME), 'utf8').replace(/^\uFEFF/, '')
      ) as Record<string, unknown>;
      configLoadedFrom = 'local';
    } catch {
      rawCfg = null;
    }
  }

  if (!rawCfg) {
    rawCfg = fetchRemoteReposConfig(ctx.rootDir, org, rootRepo, opts.nonInteractive ?? true);
    if (rawCfg) configLoadedFrom = 'remote';
  }

  const cachedConfig = rawCfg ? normalizeConfig(rawCfg, rootRepo, org) : undefined;
  const state = loadState(ctx) || { work: listLocalRepos(ctx).filter((n) => n !== rootRepo), known: [], focus: {} };
  state.work = state.work.filter((w) => w.toLowerCase() !== rootRepo.toLowerCase());
  state.orgMeta = {
    org,
    rootRepoChecked: true,
    rootRepo,
    ...(rootRepoPath ? { rootRepoPath } : {}),
    ...(cachedConfig ? { cachedConfig } : {}),
  };
  saveState(ctx, state);

  return { org, rootRepo, rootRepoPath, cloned, configLoadedFrom };
}

export function markOrgStandalone(ctx: WorkspaceContext): { org: string; rootRepo: null } {
  const org = ctx.config.org;
  if (!org) {
    throw new ReposError('Se requiere la organizacion (--org <org>).', EXIT_ERROR, 'MISSING_ORG');
  }
  const state = loadState(ctx) || { work: listLocalRepos(ctx), known: [], focus: {} };
  state.orgMeta = {
    org,
    rootRepoChecked: true,
    rootRepo: null,
  };
  saveState(ctx, state);
  return { org, rootRepo: null };
}

export function resetOrgRootMeta(ctx: WorkspaceContext): void {
  const state = loadState(ctx);
  if (!state || !state.orgMeta) return;
  delete state.orgMeta;
  const focus = state.focus;
  const out: Record<string, unknown> = { work: state.work, known: state.known };
  if (Object.keys(focus).length) out.focus = focus;
  fs.mkdirSync(path.dirname(ctx.stateFile), { recursive: true });
  fs.writeFileSync(ctx.stateFile, JSON.stringify(out, null, 2) + '\n', 'utf8');
}
