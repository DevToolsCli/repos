import fs from 'node:fs';
import path from 'node:path';
import { isRepoAllowed, loadBranchDefaultFocus, normalizeRelPath, parseJsonc } from './config.ts';
import { git } from './exec.ts';
import { triggerNxAutoInstall } from './nx.ts';
import { EXIT_ERROR, ReposError, LocalState, WorkspaceContext } from './types.ts';

const cmp = (a: string, b: string) => a.localeCompare(b);
const uniq = (a: string[]) => [...new Set(a)];

const EXCLUDE_START = '# >>> repos-cli (gestionado, no editar) >>>';
const EXCLUDE_END = '# <<< repos-cli <<<';
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const UNFOCUS_OVERRIDE = '.';

export function cleanFocusMap(raw: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [repo, branches] of Object.entries(raw as Record<string, unknown>)) {
    if (!branches || typeof branches !== 'object' || Array.isArray(branches)) continue;
    const clean: Record<string, string> = {};
    for (const [b, sub] of Object.entries(branches as Record<string, unknown>)) {
      if (typeof sub === 'string' && sub.trim()) {
        if (sub.trim() === UNFOCUS_OVERRIDE) {
          clean[b] = UNFOCUS_OVERRIDE;
        } else {
          const norm = normalizeRelPath(sub);
          if (norm) clean[b] = norm;
        }
      }
    }
    if (Object.keys(clean).length) out[repo] = clean;
  }
  return out;
}

export function loadState(ctx: WorkspaceContext): LocalState | null {
  if (!fs.existsSync(ctx.stateFile)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(ctx.stateFile, 'utf8')) as Record<string, unknown>;
    return {
      work: uniq(Array.isArray(raw.work) ? raw.work.map(String) : []),
      known: uniq(Array.isArray(raw.known) ? raw.known.map(String) : []),
      focus: cleanFocusMap(raw.focus),
      ...(raw.orgMeta && typeof raw.orgMeta === 'object'
        ? { orgMeta: raw.orgMeta as LocalState['orgMeta'] }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveState(ctx: WorkspaceContext, state: LocalState): void {
  const focus = cleanFocusMap(state.focus);
  const prevMeta = state.orgMeta ?? loadState(ctx)?.orgMeta;
  const out: Record<string, unknown> = {
    work: uniq(state.work).sort(cmp),
    known: uniq(state.known).sort(cmp),
  };
  if (Object.keys(focus).length) out.focus = focus;
  if (prevMeta) out.orgMeta = prevMeta;
  fs.mkdirSync(path.dirname(ctx.stateFile), { recursive: true });
  fs.writeFileSync(ctx.stateFile, JSON.stringify(out, null, 2) + '\n', 'utf8');
}

export function listLocalRepos(ctx: WorkspaceContext): string[] {
  if (!fs.existsSync(ctx.rootDir)) return [];
  try {
    return fs
      .readdirSync(ctx.rootDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(ctx.rootDir, d.name, '.git')))
      .map((d) => d.name)
      .sort(cmp);
  } catch {
    return [];
  }
}

export function getRepoPath(ctx: WorkspaceContext, repo: string): string {
  if (ctx.mode === 'root' && repo === ctx.rootName) return ctx.rootDir;
  return path.join(ctx.rootDir, repo);
}

export function getCurrentBranch(dir: string): string {
  const r = git(dir, ['branch', '--show-current']);
  return r.ok ? r.stdout.trim() : '';
}

export function writeExcludeBlock(excludeFile: string, names: string[]): boolean {
  const existing = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const re = new RegExp(`${escapeRegExp(EXCLUDE_START)}[\\s\\S]*?${escapeRegExp(EXCLUDE_END)}\\r?\\n?`, 'g');
  const base = existing.replace(re, '').replace(/\s+$/, '');
  const block = [EXCLUDE_START, ...uniq(names).sort(cmp).map((n) => `/${n}/`), EXCLUDE_END].join(eol);
  const next = (base ? base + eol + eol : '') + block + eol;
  if (next === existing) return false;
  fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
  fs.writeFileSync(excludeFile, next, 'utf8');
  return true;
}

export function applyIgnore(ctx: WorkspaceContext, state: LocalState): string[] {
  if (!ctx.excludeFile) return [];
  const locals = listLocalRepos(ctx);
  writeExcludeBlock(ctx.excludeFile, [
    ...locals,
    ...state.known.filter((n) => isRepoAllowed(ctx, n)),
    ...state.work,
  ]);
  if (!locals.length) return [];
  const res = git(ctx.rootDir, ['ls-files', '--', ...locals]);
  if (!res.ok) return [];
  return uniq(
    res.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((p) => p.split('/')[0])
  );
}

interface WorkspaceFolder {
  name?: string;
  path?: string;
  [k: string]: unknown;
}

interface WorkspaceDoc {
  folders?: WorkspaceFolder[];
  settings?: Record<string, unknown>;
  [k: string]: unknown;
}

function repoOfFolder(ctx: WorkspaceContext, f: WorkspaceFolder): string | null {
  const p = String(f?.path || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  if (!p || p.startsWith('..') || /^([a-zA-Z]:)?\//.test(p)) return null;
  const name = String(f?.name || '');
  if (ctx.mode === 'root' && (p === '.' || name === ctx.rootName || name.startsWith(`${ctx.rootName}/`))) {
    return ctx.rootName;
  }
  return p.split('/')[0];
}

export function focusSubfolderFor(
  ctx: WorkspaceContext,
  repo: string,
  branch: string,
  state: LocalState | null
): string | null {
  const localEntry = state?.focus?.[repo]?.[branch];
  if (localEntry === UNFOCUS_OVERRIDE) return null;
  const sub = localEntry || loadBranchDefaultFocus(getRepoPath(ctx, repo), branch);
  if (!sub) return null;
  const clean = normalizeRelPath(sub);
  if (!clean || clean === '.' || clean.split('/').some((p) => !p || p === '.' || p === '..')) return null;
  const full = path.join(getRepoPath(ctx, repo), clean);
  try {
    if (!fs.statSync(full).isDirectory()) return null;
    if (fs.existsSync(path.join(full, '.git'))) return null;
    return clean;
  } catch {
    return null;
  }
}

export function pruneFocus(ctx: WorkspaceContext, state: LocalState): boolean {
  if (!state.focus) return false;
  let changed = false;
  for (const [repo, branches] of Object.entries(state.focus)) {
    const dir = getRepoPath(ctx, repo);
    if (!fs.existsSync(path.join(dir, '.git'))) continue;
    const res = git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
    if (!res.ok) continue;
    const existing = new Set(
      res.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    if (!existing.size) continue;
    for (const b of Object.keys(branches)) {
      if (!existing.has(b)) {
        delete branches[b];
        changed = true;
      }
    }
    if (!Object.keys(branches).length) {
      delete state.focus[repo];
      changed = true;
    }
  }
  if (changed && fs.existsSync(ctx.stateFile)) saveState(ctx, state);
  return changed;
}

function defaultFolder(ctx: WorkspaceContext, repo: string): WorkspaceFolder {
  return ctx.mode === 'root' && repo === ctx.rootName
    ? { name: ctx.rootName, path: '.' }
    : { name: repo, path: repo };
}

function folderFor(ctx: WorkspaceContext, repo: string, state: LocalState): WorkspaceFolder | null {
  const branch = getCurrentBranch(getRepoPath(ctx, repo));
  if (!branch) return null;
  const focus = focusSubfolderFor(ctx, repo, branch, state);
  if (!focus) return defaultFolder(ctx, repo);
  return ctx.mode === 'root' && repo === ctx.rootName
    ? { name: `${ctx.rootName}/${focus}`, path: focus }
    : { name: `${repo}/${focus}`, path: `${repo}/${focus}` };
}

export function updateWorkspace(
  ctx: WorkspaceContext,
  mutate: (folders: WorkspaceFolder[], state: LocalState) => void = () => {}
): boolean {
  const text = fs.existsSync(ctx.workspaceFile) ? fs.readFileSync(ctx.workspaceFile, 'utf8') : null;
  let ws: WorkspaceDoc = {};
  if (text !== null) {
    try {
      ws = parseJsonc<WorkspaceDoc>(text);
    } catch {
      throw new ReposError(
        `No se pudo leer ${ctx.config.workspaceFile}; no se modifica.`,
        EXIT_ERROR,
        'WORKSPACE_PARSE_ERROR'
      );
    }
  }

  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  pruneFocus(ctx, state);

  const locals = listLocalRepos(ctx);
  const managed = new Set(ctx.mode === 'root' ? [ctx.rootName, ...locals] : locals);
  const folders: WorkspaceFolder[] = Array.isArray(ws.folders) ? ws.folders.map((f) => ({ ...f })) : [];

  mutate(folders, state);

  if (ctx.mode === 'root') {
    const hasChildRepos = folders.some((f) => {
      const r = repoOfFolder(ctx, f);
      return Boolean(r && r !== ctx.rootName);
    });
    if (hasChildRepos) {
      for (let i = folders.length - 1; i >= 0; i--) {
        if (repoOfFolder(ctx, folders[i]) === ctx.rootName) folders.splice(i, 1);
      }
    } else if (!folders.some((f) => repoOfFolder(ctx, f) === ctx.rootName)) {
      folders.unshift(folderFor(ctx, ctx.rootName, state) || defaultFolder(ctx, ctx.rootName));
    }
  }

  for (const f of folders) {
    const repo = repoOfFolder(ctx, f);
    if (repo && managed.has(repo)) {
      const next = folderFor(ctx, repo, state);
      if (next) Object.assign(f, next);
    }
  }

  const settings: Record<string, unknown> = { ...(ws.settings || {}) };
  // Allow VS Code's built-in Source Control (`vscode.git`) to automatically discover the parent
  // `.git` repository when `repos focus` opens a nested subfolder (e.g. `frontend-web/packages/page-login`).
  if (settings['git.openRepositoryInParentFolders'] === undefined) {
    settings['git.openRepositoryInParentFolders'] = 'always';
  }
  if (ctx.mode === 'root') {
    const prevEx =
      settings['files.exclude'] && typeof settings['files.exclude'] === 'object'
        ? (settings['files.exclude'] as Record<string, unknown>)
        : {};
    settings['files.exclude'] = {
      ...prevEx,
      ...Object.fromEntries(locals.map((n) => [n, true])),
    };
  }

  const next = JSON.stringify({ ...ws, folders, settings }, null, 2) + '\n';
  if (next === text) return false;
  fs.writeFileSync(ctx.workspaceFile, next, 'utf8');
  return true;
}

export function getVisibleRepos(ctx: WorkspaceContext): Set<string> {
  if (!fs.existsSync(ctx.workspaceFile)) return new Set();
  const ws = parseJsonc<WorkspaceDoc>(fs.readFileSync(ctx.workspaceFile, 'utf8'));
  return new Set(
    (ws.folders || [])
      .map((f) => repoOfFolder(ctx, f))
      .filter((r): r is string => Boolean(r && (ctx.mode !== 'root' || r !== ctx.rootName)))
  );
}

export function setRepoVisible(ctx: WorkspaceContext, repo: string, on: boolean): boolean {
  const changed = updateWorkspace(ctx, (folders, state) => {
    const has = folders.some((f) => repoOfFolder(ctx, f) === repo);
    if (on && !has) folders.push(folderFor(ctx, repo, state) || defaultFolder(ctx, repo));
    if (!on) {
      for (let i = folders.length - 1; i >= 0; i--) {
        if (repoOfFolder(ctx, folders[i]) === repo) folders.splice(i, 1);
      }
    }
  });
  if (on) {
    triggerNxAutoInstall(getRepoPath(ctx, repo));
  }
  return changed;
}

export function ensureInitializedState(ctx: WorkspaceContext): {
  state: LocalState;
  trackedSubrepos: string[];
  warning?: string;
} {
  let state = loadState(ctx);
  if (!state) {
    state = {
      work: listLocalRepos(ctx).filter((n) => isRepoAllowed(ctx, n)),
      known: [],
      focus: {},
    };
    saveState(ctx, state);
    if (!fs.existsSync(ctx.workspaceFile) && state.work.length > 0) {
      for (const n of state.work) {
        try {
          setRepoVisible(ctx, n, true);
        } catch {
          /* ignore */
        }
      }
    }
  }
  let trackedSubrepos: string[] = [];
  try {
    if (ctx.mode === 'root' || fs.existsSync(ctx.workspaceFile)) {
      updateWorkspace(ctx);
    }
    trackedSubrepos = applyIgnore(ctx, state);
  } catch (e) {
    return { state, trackedSubrepos, warning: (e as Error).message };
  }
  return { state, trackedSubrepos };
}
