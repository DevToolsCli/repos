import path from 'node:path';
import { findFallbackBranch, listChanges } from './branch.ts';
import { git, gitAsync, gitOut, runCommandAsync } from './exec.ts';
import { loadPrCache, savePrCacheEntry } from './prs.ts';
import { getRepoPath, listLocalRepos, loadState, saveState, updateWorkspace } from './state.ts';
import { WorkspaceContext } from './types.ts';

export type StaleBranchKind = 'pr-merged' | 'pr-closed' | 'no-pr';

export interface PrStatusRecord {
  number: number;
  title?: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  url?: string;
}

export interface StaleBranchCandidate {
  repoName: string;
  repoDir: string;
  branch: string;
  current: boolean;
  when: string;
  kind: StaleBranchKind;
  upstreamGone: boolean;
  prNumber?: number;
  prTitle?: string;
  prState?: 'MERGED' | 'CLOSED';
  prUrl?: string;
  uncommitted: number;
}

export interface StaleBranchScanOptions {
  /** Run `git fetch --prune origin` before inspecting refs (default: true when network is enabled). */
  fetchPrune?: boolean;
  /** Include local branches that have no remote and no associated PR (default: true). */
  includeNoPr?: boolean;
  /** Skip network operations (`git fetch --prune` and `gh pr list`), using local refs and PR cache only. */
  noNetwork?: boolean;
  /** Optional injected PR status map by branch name (for deterministic tests). */
  prLookupOverride?: Record<string, PrStatusRecord>;
}

export interface DeleteStaleBranchResult {
  repoName: string;
  branch: string;
  ok: boolean;
  switchedTo?: string;
  error?: string;
}

interface RawLocalBranch {
  name: string;
  when: string;
  current: boolean;
  upstreamGone: boolean;
}

function listLocalBranchesWithoutRemote(ctx: WorkspaceContext, repoDir: string): RawLocalBranch[] {
  const r = git(repoDir, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)%09%(committerdate:relative)%09%(HEAD)%09%(upstream:track)',
    'refs/heads',
    'refs/remotes/origin',
  ]);
  if (!r.ok) return [];

  const protectedSet = new Set([
    'main',
    'master',
    ...(ctx.config.protectedBranches || []),
  ]);

  const remoteNames = new Set<string>();
  const locals: RawLocalBranch[] = [];

  for (const rawLine of r.stdout.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const [ref, when = '', head = '', track = ''] = rawLine.split('\t');
    if (ref.startsWith('refs/remotes/origin/')) {
      const name = ref.slice('refs/remotes/origin/'.length);
      if (name && name !== 'HEAD') remoteNames.add(name);
    } else if (ref.startsWith('refs/heads/')) {
      const name = ref.slice('refs/heads/'.length);
      if (!name) continue;
      locals.push({
        name,
        when,
        current: head.trim() === '*',
        upstreamGone: track.includes('gone'),
      });
    }
  }

  return locals.filter((b) => !protectedSet.has(b.name) && !remoteNames.has(b.name));
}

function buildPrMapFromLocalCache(repoDir: string): Record<string, PrStatusRecord> {
  const cache = loadPrCache(repoDir);
  const map: Record<string, PrStatusRecord> = {};
  for (const [branch, entry] of Object.entries(cache)) {
    if (!entry || typeof entry.id !== 'number') continue;
    const st = (entry.state || '').toUpperCase();
    if (st === 'OPEN' || st === 'MERGED' || st === 'CLOSED') {
      map[branch] = {
        number: entry.id,
        title: entry.title,
        state: st,
        url: entry.url,
      };
    }
  }
  return map;
}

async function fetchAllPrsByBranchAsync(repoDir: string): Promise<Record<string, PrStatusRecord> | null> {
  const res = await runCommandAsync(
    'gh',
    ['pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,headRefName,state,title,url'],
    { cwd: repoDir, nonInteractive: true }
  );
  if (!res.ok) return null;

  const map: Record<string, PrStatusRecord> = {};
  try {
    const items = JSON.parse(res.stdout || '[]') as Array<{
      number?: number;
      headRefName?: string;
      state?: string;
      title?: string;
      url?: string;
    }>;
    if (!Array.isArray(items)) return map;
    // gh returns newest PRs first; keep first (most recent) record per headRefName,
    // except an OPEN PR always takes precedence so we never delete an active PR branch.
    for (const item of items) {
      if (!item?.headRefName || typeof item.number !== 'number') continue;
      const st = (item.state || '').toUpperCase();
      if (st !== 'OPEN' && st !== 'MERGED' && st !== 'CLOSED') continue;
      const existing = map[item.headRefName];
      if (!existing || (st === 'OPEN' && existing.state !== 'OPEN')) {
        map[item.headRefName] = {
          number: item.number,
          title: item.title,
          state: st,
          url: item.url,
        };
      }
    }
  } catch {
    return null;
  }
  return map;
}

function kindPriority(kind: StaleBranchKind): number {
  if (kind === 'pr-merged') return 0;
  if (kind === 'pr-closed') return 1;
  return 2;
}

export async function scanStaleBranchesInRepoAsync(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  opts: StaleBranchScanOptions = {}
): Promise<StaleBranchCandidate[]> {
  const noNetwork = Boolean(opts.noNetwork);
  const fetchPrune = opts.fetchPrune !== false && !noNetwork;
  const includeNoPr = opts.includeNoPr !== false;

  if (fetchPrune) {
    const hasOrigin = git(repoDir, ['remote', 'get-url', 'origin']).ok;
    if (hasOrigin) {
      await gitAsync(repoDir, ['fetch', '--prune', 'origin'], { nonInteractive: true });
    }
  }

  const localOrphans = listLocalBranchesWithoutRemote(ctx, repoDir);
  if (localOrphans.length === 0) return [];

  let prMap: Record<string, PrStatusRecord> = buildPrMapFromLocalCache(repoDir);
  if (opts.prLookupOverride) {
    prMap = { ...prMap, ...opts.prLookupOverride };
  } else if (!noNetwork) {
    const remotePrs = await fetchAllPrsByBranchAsync(repoDir);
    if (remotePrs) {
      prMap = { ...prMap, ...remotePrs };
    }
  }

  const dirtyCount = listChanges(repoDir).length;
  const candidates: StaleBranchCandidate[] = [];

  for (const b of localOrphans) {
    const pr = prMap[b.name];
    if (pr && pr.state === 'OPEN') {
      // Branch still has an open PR -> never treat as stale
      continue;
    }

    if (pr && (pr.state === 'MERGED' || pr.state === 'CLOSED')) {
      candidates.push({
        repoName,
        repoDir,
        branch: b.name,
        current: b.current,
        when: b.when,
        kind: pr.state === 'MERGED' ? 'pr-merged' : 'pr-closed',
        upstreamGone: b.upstreamGone,
        prNumber: pr.number,
        prTitle: pr.title,
        prState: pr.state,
        prUrl: pr.url,
        uncommitted: b.current ? dirtyCount : 0,
      });
    } else if (includeNoPr) {
      candidates.push({
        repoName,
        repoDir,
        branch: b.name,
        current: b.current,
        when: b.when,
        kind: 'no-pr',
        upstreamGone: b.upstreamGone,
        uncommitted: b.current ? dirtyCount : 0,
      });
    }
  }

  candidates.sort((a, b) => {
    const kp = kindPriority(a.kind) - kindPriority(b.kind);
    if (kp !== 0) return kp;
    return a.branch.localeCompare(b.branch);
  });

  return candidates;
}

export async function scanStaleBranchesAcrossWorkspaceAsync(
  ctx: WorkspaceContext,
  opts: StaleBranchScanOptions & { allRepos?: boolean } = {}
): Promise<StaleBranchCandidate[]> {
  const targets: Array<{ name: string; dir: string }> = [];

  if (!opts.allRepos && ctx.repoDir && ctx.repoName) {
    targets.push({ name: ctx.repoName, dir: ctx.repoDir });
  } else {
    const localSet = new Set(listLocalRepos(ctx));
    const state = loadState(ctx);
    const workList = state?.work?.length ? state.work : [...localSet];
    for (const name of workList) {
      if (!localSet.has(name)) continue;
      targets.push({ name, dir: getRepoPath(ctx, name) });
    }
    if (targets.length === 0 && ctx.repoDir && ctx.repoName) {
      targets.push({ name: ctx.repoName, dir: ctx.repoDir });
    }
  }

  const perRepo = await Promise.all(
    targets.map((t) => scanStaleBranchesInRepoAsync(ctx, t.dir, t.name, opts))
  );
  const all = perRepo.flat();
  all.sort((a, b) => {
    const kp = kindPriority(a.kind) - kindPriority(b.kind);
    if (kp !== 0) return kp;
    const rp = a.repoName.localeCompare(b.repoName);
    if (rp !== 0) return rp;
    return a.branch.localeCompare(b.branch);
  });
  return all;
}

export function deleteStaleBranches(
  ctx: WorkspaceContext,
  candidates: StaleBranchCandidate[]
): DeleteStaleBranchResult[] {
  const protectedSet = new Set(['main', 'master', ...(ctx.config.protectedBranches || [])]);
  const results: DeleteStaleBranchResult[] = [];
  let workspaceDirty = false;

  for (const c of candidates) {
    if (protectedSet.has(c.branch)) {
      results.push({
        repoName: c.repoName,
        branch: c.branch,
        ok: false,
        error: `"${c.branch}" es una rama protegida.`,
      });
      continue;
    }

    const exists = git(c.repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${c.branch}`]).ok;
    if (!exists) {
      results.push({
        repoName: c.repoName,
        branch: c.branch,
        ok: true,
      });
      continue;
    }

    const current = gitOut(c.repoDir, ['branch', '--show-current']);
    let switchedTo: string | undefined;

    if (current === c.branch) {
      const dirty = listChanges(c.repoDir).length;
      if (dirty > 0) {
        results.push({
          repoName: c.repoName,
          branch: c.branch,
          ok: false,
          error: `Rama actual con ${dirty} cambio(s) sin guardar; haz commit o stash primero.`,
        });
        continue;
      }

      const fb = findFallbackBranch(ctx, c.repoDir, c.branch);
      if (!fb) {
        results.push({
          repoName: c.repoName,
          branch: c.branch,
          ok: false,
          error: 'No hay rama base disponible para cambiar antes de borrar.',
        });
        continue;
      }

      const ck = git(c.repoDir, fb.track ? ['checkout', '--track', `origin/${fb.name}`] : ['checkout', fb.name], {
        nonInteractive: true,
      });
      if (!ck.ok) {
        results.push({
          repoName: c.repoName,
          branch: c.branch,
          ok: false,
          error: `No se pudo cambiar a "${fb.name}": ${(ck.stderr || ck.stdout).trim()}`,
        });
        continue;
      }
      switchedTo = fb.name;
    }

    const del = git(c.repoDir, ['branch', '-D', c.branch], { nonInteractive: true });
    if (!del.ok) {
      results.push({
        repoName: c.repoName,
        branch: c.branch,
        ok: false,
        switchedTo,
        error: (del.stderr || del.stdout || 'Error al borrar rama local').trim(),
      });
      continue;
    }

    // Clean focus & PR cache metadata for the deleted branch
    const repoKey = path.basename(c.repoDir);
    const state = loadState(ctx);
    if (state?.focus?.[repoKey]?.[c.branch]) {
      delete state.focus[repoKey][c.branch];
      if (!Object.keys(state.focus[repoKey]).length) delete state.focus[repoKey];
      saveState(ctx, state);
      workspaceDirty = true;
    }
    savePrCacheEntry(c.repoDir, c.branch, null);

    results.push({
      repoName: c.repoName,
      branch: c.branch,
      ok: true,
      switchedTo,
    });
  }

  if (workspaceDirty) {
    try {
      updateWorkspace(ctx);
    } catch {
      /* ignore */
    }
  }

  return results;
}

export function formatStaleBranchBadge(c: StaleBranchCandidate): string {
  const parts: string[] = [];
  if (c.kind === 'pr-merged') {
    parts.push(c.prNumber ? `PR #${c.prNumber} merged` : 'PR merged');
  } else if (c.kind === 'pr-closed') {
    parts.push(c.prNumber ? `PR #${c.prNumber} cerrado` : 'PR cerrado');
  } else {
    parts.push('sin PR');
  }
  parts.push(c.upstreamGone ? 'origen borrado' : 'sin remoto');
  if (c.current) parts.push('actual');
  if (c.uncommitted > 0) parts.push(`⚠ ${c.uncommitted} sin guardar`);
  if (c.when) parts.push(c.when);
  return parts.join(' · ');
}
