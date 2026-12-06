import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findFallbackBranch,
  listBranches,
  listChanges,
  partitionChangesForBranch,
} from './branch.ts';
import { loadRepoPinsConfig, saveRepoPinsConfig } from './config.ts';
import { git, gitOut } from './exec.ts';
import { EXIT_CONFLICT, EXIT_ERROR, EXIT_USAGE, ReposError, WorkspaceContext } from './types.ts';

export type ToSyncMode = 'merge' | 'base' | 'replace';

export function getToPins(repoDir: string): string[] {
  return loadRepoPinsConfig(repoDir).toPins;
}

export function toggleToPin(repoDir: string, branch: string): { pinned: boolean; pins: string[] } {
  const clean = branch.trim();
  if (!clean) throw new ReposError('Nombre de rama vacio.', EXIT_USAGE);
  const cfg = loadRepoPinsConfig(repoDir);
  const idx = cfg.toPins.indexOf(clean);
  let pinned: boolean;
  if (idx >= 0) {
    cfg.toPins.splice(idx, 1);
    pinned = false;
  } else {
    cfg.toPins.push(clean);
    pinned = true;
  }
  saveRepoPinsConfig(repoDir, cfg);
  return { pinned, pins: cfg.toPins };
}

export function setToPin(repoDir: string, branch: string, on: boolean): string[] {
  const clean = branch.trim();
  if (!clean) throw new ReposError('Nombre de rama vacio.', EXIT_USAGE);
  const cfg = loadRepoPinsConfig(repoDir);
  const exists = cfg.toPins.includes(clean);
  if (on && !exists) cfg.toPins.push(clean);
  if (!on && exists) cfg.toPins = cfg.toPins.filter((b) => b !== clean);
  saveRepoPinsConfig(repoDir, cfg);
  return cfg.toPins;
}

export interface ToBranchCandidate {
  name: string;
  pinned: boolean;
  hasLocal: boolean;
  hasRemote: boolean;
  when: string;
}

export function listToTargetBranches(ctx: WorkspaceContext, repoDir: string): ToBranchCandidate[] {
  const protectedSet = new Set(ctx.config.protectedBranches);
  const current = gitOut(repoDir, ['branch', '--show-current']);
  const pins = getToPins(repoDir);
  const pinSet = new Set(pins);
  const branches = listBranches(repoDir);
  const byName = new Map(branches.map((b) => [b.name, b]));

  const pinnedRows: ToBranchCandidate[] = [];
  for (const p of pins) {
    if (protectedSet.has(p) || p === current) continue;
    const info = byName.get(p);
    pinnedRows.push({
      name: p,
      pinned: true,
      hasLocal: Boolean(info?.hasLocal),
      hasRemote: Boolean(info?.hasRemote),
      when: info?.when || 'nueva',
    });
  }

  const otherRows: ToBranchCandidate[] = [];
  for (const b of branches) {
    if (protectedSet.has(b.name) || b.name === current || pinSet.has(b.name)) continue;
    otherRows.push({
      name: b.name,
      pinned: false,
      hasLocal: b.hasLocal,
      hasRemote: b.hasRemote,
      when: b.when,
    });
  }

  return [...pinnedRows, ...otherRows];
}

export function getDirtyFilesForTo(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  branch: string
): string[] {
  const { allowed } = partitionChangesForBranch(ctx, repoDir, repoName, listChanges(repoDir), branch);
  return allowed.map((f) => f.file);
}

export interface PushToOptions {
  targetBranch: string;
  mode: ToSyncMode;
  fromBranch?: string;
  allowDirty?: boolean;
  onConflict?: 'abort' | 'theirs' | 'ours';
  nonInteractive?: boolean;
}

export interface PushToResult {
  targetBranch: string;
  sourceBranch: string;
  mode: ToSyncMode;
  createdRemote: boolean;
  commitSha: string;
  localUpdated: boolean;
}

function updateLocalBranchRefIfExists(repoDir: string, targetBranch: string, sha: string, currentBranch: string): boolean {
  if (!sha || targetBranch === currentBranch) return false;
  if (!git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${targetBranch}`]).ok) return false;
  return git(repoDir, ['update-ref', `refs/heads/${targetBranch}`, sha]).ok;
}

export function syncBranchToTarget(
  ctx: WorkspaceContext,
  repoDir: string,
  opts: PushToOptions
): PushToResult {
  const nonInteractive = opts.nonInteractive ?? true;
  const repoName = path.basename(repoDir);
  const target = opts.targetBranch.trim();

  if (!target) {
    throw new ReposError('Falta el nombre de la rama destino.', EXIT_USAGE, 'MISSING_TARGET_BRANCH');
  }
  if (!git(repoDir, ['check-ref-format', '--branch', target]).ok) {
    throw new ReposError(`"${target}" no es un nombre de rama valido.`, EXIT_USAGE, 'INVALID_BRANCH_NAME');
  }
  if (ctx.config.protectedBranches.includes(target)) {
    throw new ReposError(
      `Seguridad: "${target}" es una rama protegida y no puede ser destino de "repos to". Usa un Pull Request para integrar en "${target}".`,
      EXIT_USAGE,
      'PROTECTED_BRANCH'
    );
  }
  if (!git(repoDir, ['remote', 'get-url', 'origin']).ok) {
    throw new ReposError('Este repo no tiene remoto "origin".', EXIT_ERROR, 'NO_ORIGIN');
  }

  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (!current && opts.mode !== 'base') {
    throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de usar "repos to".', EXIT_ERROR);
  }

  if (opts.mode !== 'base') {
    if (current === target) {
      throw new ReposError(
        `Ya estas parado en "${target}". Cambia a tu rama de trabajo (ej. feat/...) antes de enviar cambios hacia "${target}".`,
        EXIT_USAGE,
        'SAME_BRANCH'
      );
    }
    const dirtyFiles = getDirtyFilesForTo(ctx, repoDir, repoName, current);
    if (dirtyFiles.length > 0 && !opts.allowDirty) {
      throw new ReposError(
        `Tienes ${dirtyFiles.length} archivo(s) sin commitear en "${current}" (${dirtyFiles.slice(0, 4).join(', ')}). Haz "repos commit" primero o pasa --allow-dirty.`,
        EXIT_ERROR,
        'DIRTY_WORKTREE',
        { files: dirtyFiles, branch: current }
      );
    }
  }

  // Fetch latest remote refs
  const fetchRes = git(repoDir, ['fetch', 'origin', '--prune'], { nonInteractive });
  if (!fetchRes.ok) {
    throw new ReposError(
      `No se pudo actualizar origin (git fetch): ${(fetchRes.stderr || fetchRes.stdout).trim()}`,
      EXIT_ERROR,
      'FETCH_FAILED'
    );
  }

  const hasRemoteTarget = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${target}`]).ok;

  // ---------- MODE: BASE (reset target to origin/main or --from <base>) ----------
  if (opts.mode === 'base') {
    const fb = findFallbackBranch(ctx, repoDir, target);
    const baseName = opts.fromBranch?.trim() || fb?.name || 'main';
    const hasRemoteBase = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${baseName}`]).ok;
    const hasLocalBase = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${baseName}`]).ok;
    if (!hasRemoteBase && !hasLocalBase) {
      throw new ReposError(`La rama base "${baseName}" no existe en local ni en origin.`, EXIT_ERROR, 'BASE_NOT_FOUND');
    }
    const sourceRef = hasRemoteBase ? `origin/${baseName}` : baseName;
    const sourceSha = gitOut(repoDir, ['rev-parse', sourceRef]);
    const pushArgs = hasRemoteTarget
      ? ['push', '--force-with-lease', 'origin', `${sourceSha}:refs/heads/${target}`]
      : ['push', 'origin', `${sourceSha}:refs/heads/${target}`];

    const ps = git(repoDir, pushArgs, { nonInteractive });
    if (!ps.ok) {
      throw new ReposError(
        `No se pudo sincronizar origin/${target} desde ${sourceRef}: ${(ps.stderr || ps.stdout).trim()}`,
        EXIT_ERROR,
        'PUSH_FAILED'
      );
    }
    git(repoDir, ['fetch', 'origin', target], { nonInteractive: true });
    const localUpdated = updateLocalBranchRefIfExists(repoDir, target, sourceSha, current);
    return {
      targetBranch: target,
      sourceBranch: sourceRef,
      mode: 'base',
      createdRemote: !hasRemoteTarget,
      commitSha: sourceSha.slice(0, 8),
      localUpdated,
    };
  }

  // ---------- MODE: REPLACE (set target = current HEAD) ----------
  if (opts.mode === 'replace') {
    const headSha = gitOut(repoDir, ['rev-parse', 'HEAD']);
    const pushArgs = hasRemoteTarget
      ? ['push', '--force-with-lease', 'origin', `${headSha}:refs/heads/${target}`]
      : ['push', 'origin', `${headSha}:refs/heads/${target}`];

    const ps = git(repoDir, pushArgs, { nonInteractive });
    if (!ps.ok) {
      throw new ReposError(
        `No se pudo reemplazar origin/${target} con "${current}": ${(ps.stderr || ps.stdout).trim()}`,
        EXIT_ERROR,
        'PUSH_FAILED'
      );
    }
    git(repoDir, ['fetch', 'origin', target], { nonInteractive: true });
    const localUpdated = updateLocalBranchRefIfExists(repoDir, target, headSha, current);
    return {
      targetBranch: target,
      sourceBranch: current,
      mode: 'replace',
      createdRemote: !hasRemoteTarget,
      commitSha: headSha.slice(0, 8),
      localUpdated,
    };
  }

  // ---------- MODE: MERGE (DEFAULT: preserve origin/<target> and merge current branch on top via temp worktree) ----------
  const headSha = gitOut(repoDir, ['rev-parse', 'HEAD']);
  if (!hasRemoteTarget) {
    // Target branch doesn't exist remotely yet: create it directly from HEAD
    const ps = git(repoDir, ['push', 'origin', `${headSha}:refs/heads/${target}`], { nonInteractive });
    if (!ps.ok) {
      throw new ReposError(
        `No se pudo crear origin/${target}: ${(ps.stderr || ps.stdout).trim()}`,
        EXIT_ERROR,
        'PUSH_FAILED'
      );
    }
    git(repoDir, ['fetch', 'origin', target], { nonInteractive: true });
    const localUpdated = updateLocalBranchRefIfExists(repoDir, target, headSha, current);
    return {
      targetBranch: target,
      sourceBranch: current,
      mode: 'merge',
      createdRemote: true,
      commitSha: headSha.slice(0, 8),
      localUpdated,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-to-'));
  const wtAdd = git(repoDir, ['worktree', 'add', '--detach', tmpDir, `origin/${target}`], { nonInteractive: true });
  if (!wtAdd.ok) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw new ReposError(
      `No se pudo preparar el worktree temporal para "${target}": ${(wtAdd.stderr || wtAdd.stdout).trim()}`,
      EXIT_ERROR,
      'WORKTREE_FAILED'
    );
  }

  try {
    const mergeArgs = ['merge', '--no-edit', '-m', `chore/to: ${current} -> ${target}`];
    if (opts.onConflict === 'theirs') mergeArgs.push('-X', 'theirs');
    else if (opts.onConflict === 'ours') mergeArgs.push('-X', 'ours');
    mergeArgs.push(headSha);

    const mergeRes = git(tmpDir, mergeArgs, { nonInteractive: true });
    if (!mergeRes.ok) {
      const conflicts = (git(tmpDir, ['diff', '--name-only', '--diff-filter=U']).stdout || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      git(tmpDir, ['merge', '--abort']);
      throw new ReposError(
        `Conflictos al sumar "${current}" sobre "origin/${target}"${conflicts.length ? ` en: ${conflicts.join(', ')}` : ''}. Usa --on-conflict theirs o --mode replace.`,
        EXIT_CONFLICT,
        'TO_MERGE_CONFLICT',
        { targetBranch: target, sourceBranch: current, conflicts }
      );
    }

    const mergedSha = gitOut(tmpDir, ['rev-parse', 'HEAD']);
    const ps = git(tmpDir, ['push', 'origin', `${mergedSha}:refs/heads/${target}`], { nonInteractive });
    if (!ps.ok) {
      throw new ReposError(
        `Merge completado pero fallo el push a origin/${target}: ${(ps.stderr || ps.stdout).trim()}`,
        EXIT_ERROR,
        'PUSH_FAILED'
      );
    }
    git(repoDir, ['fetch', 'origin', target], { nonInteractive: true });
    const localUpdated = updateLocalBranchRefIfExists(repoDir, target, mergedSha, current);
    return {
      targetBranch: target,
      sourceBranch: current,
      mode: 'merge',
      createdRemote: false,
      commitSha: mergedSha.slice(0, 8),
      localUpdated,
    };
  } finally {
    git(repoDir, ['worktree', 'remove', '--force', tmpDir], { nonInteractive: true });
    if (fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}
