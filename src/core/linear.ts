import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILENAME, parseJsonc, reposDataDir } from './config.ts';
import { IS_WIN } from './exec.ts';
import { loadState, saveState } from './state.ts';
import { LinearProjectConfig, WorkspaceContext } from './types.ts';

export const LINEAR_API_URL = 'https://api.linear.app/graphql';
export const LINEAR_SETTINGS_API_URL = 'https://linear.app/settings/account/security';

export interface LinearViewer {
  id: string;
  name: string;
  displayName?: string;
  email: string;
}

export interface LinearAuthRecord {
  apiKey: string;
  viewer?: LinearViewer;
  updatedAt: string;
}

export interface LinearProjectOption {
  id: string;
  name: string;
  state: string;
}

export interface LinearTeamOption {
  id: string;
  key: string;
  name: string;
  projects: LinearProjectOption[];
}

export interface LinearBacklogIssue {
  id: string;
  identifier: string; // e.g. "TUS-42"
  title: string;
  branchName: string;
  priority: number;
  priorityLabel: string;
  url: string;
  stateName: string;
  assignee?: string;
  labels: string[];
}

export interface LinearBacklogResult {
  /** True only when BOTH authenticated AND linked to a Linear team/project. */
  enabled: boolean;
  authenticated: boolean;
  configured: boolean;
  viewer?: LinearViewer | null;
  project?: LinearProjectConfig | null;
  issues: LinearBacklogIssue[];
  fromCache?: boolean;
  error?: string;
}

export function linearAuthFilePath(): string {
  return path.join(reposDataDir(), 'linear-auth.json');
}

export function linearCacheFilePath(): string {
  return path.join(reposDataDir(), 'linear-backlog-cache.json');
}

export function readLinearAuth(): LinearAuthRecord | null {
  try {
    const file = linearAuthFilePath();
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LinearAuthRecord>;
    if (!parsed || typeof parsed.apiKey !== 'string' || !parsed.apiKey.trim()) return null;
    return {
      apiKey: parsed.apiKey.trim(),
      viewer: parsed.viewer,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function getLinearApiKey(): { apiKey: string; source: 'env' | 'file' } | null {
  const fromEnv = (process.env.LINEAR_API_KEY || '').trim();
  if (fromEnv) return { apiKey: fromEnv, source: 'env' };
  const rec = readLinearAuth();
  if (rec?.apiKey) return { apiKey: rec.apiKey, source: 'file' };
  return null;
}

export function saveLinearAuth(apiKey: string, viewer?: LinearViewer): LinearAuthRecord {
  const cleanKey = apiKey.trim();
  const rec: LinearAuthRecord = {
    apiKey: cleanKey,
    viewer,
    updatedAt: new Date().toISOString(),
  };
  const file = linearAuthFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rec, null, 2) + '\n', {
    encoding: 'utf8',
    mode: IS_WIN ? undefined : 0o600,
  });
  return rec;
}

export function clearLinearAuth(): boolean {
  const file = linearAuthFilePath();
  const cache = linearCacheFilePath();
  let removed = false;
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
    removed = true;
  }
  if (fs.existsSync(cache)) {
    try {
      fs.unlinkSync(cache);
    } catch {
      /* ignore */
    }
  }
  return removed;
}

export function maskLinearApiKey(apiKey: string): string {
  const k = apiKey.trim();
  if (k.length <= 12) return '****';
  return `${k.slice(0, 10)}…${k.slice(-4)}`;
}

async function linearGraphqlRequest<T>(
  apiKey: string,
  query: string,
  variables?: Record<string, unknown>,
  timeoutMs = 10000
): Promise<{ ok: boolean; data?: T; error?: string; status?: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(LINEAR_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Linear Personal API keys are sent directly without "Bearer "
        Authorization: apiKey.trim(),
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg =
        parsed?.errors?.[0]?.message ||
        (res.status === 401
          ? 'API Key de Linear inválida o revocada (401).'
          : res.status === 429
            ? 'Límite de peticiones de Linear alcanzado (429).'
            : `Linear HTTP ${res.status}`);
      return { ok: false, error: msg, status: res.status };
    }
    if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
      return {
        ok: false,
        error: String(parsed.errors[0]?.message || 'Error en consulta GraphQL de Linear.'),
        status: res.status,
      };
    }
    return { ok: true, data: parsed?.data as T, status: res.status };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      error: isAbort ? 'Tiempo de espera agotado conectando con Linear.' : String(err?.message || 'Error de red con Linear.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function validateLinearApiKey(apiKey: string): Promise<{
  ok: boolean;
  viewer?: LinearViewer;
  error?: string;
}> {
  const clean = apiKey.trim();
  if (!clean) return { ok: false, error: 'La API Key está vacía.' };
  const res = await linearGraphqlRequest<{ viewer: LinearViewer }>(
    clean,
    `query { viewer { id name displayName email } }`
  );
  if (!res.ok || !res.data?.viewer?.id) {
    return { ok: false, error: res.error || 'No se pudo validar la API Key con Linear.' };
  }
  return { ok: true, viewer: res.data.viewer };
}

export async function listLinearTeamsAndProjects(apiKey: string): Promise<{
  ok: boolean;
  teams: LinearTeamOption[];
  error?: string;
}> {
  const query = `query {
    teams(first: 50) {
      nodes {
        id
        key
        name
        projects(first: 50) {
          nodes {
            id
            name
            state
          }
        }
      }
    }
  }`;
  const res = await linearGraphqlRequest<{
    teams: {
      nodes: Array<{
        id: string;
        key: string;
        name: string;
        projects?: { nodes: Array<{ id: string; name: string; state: string }> };
      }>;
    };
  }>(apiKey, query);

  if (!res.ok || !res.data?.teams?.nodes) {
    return { ok: false, teams: [], error: res.error || 'No se pudieron obtener los equipos y proyectos de Linear.' };
  }

  const teams: LinearTeamOption[] = res.data.teams.nodes
    .map((t) => ({
      id: t.id,
      key: t.key,
      name: t.name,
      projects: (t.projects?.nodes || [])
        .filter((p) => p && p.state !== 'canceled' && p.state !== 'completed')
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ok: true, teams };
}

export function saveLinearProjectToWorkspace(
  ctx: WorkspaceContext,
  linearCfg: LinearProjectConfig | null
): { file: string; mode: 'root-config' | 'org-meta' } {
  const rootCfgPath = path.join(ctx.rootDir, CONFIG_FILENAME);
  if (ctx.mode === 'root' && fs.existsSync(rootCfgPath)) {
    const raw = parseJsonc<Record<string, unknown>>(fs.readFileSync(rootCfgPath, 'utf8'));
    if (linearCfg) {
      raw.linear = {
        teamId: linearCfg.teamId,
        teamKey: linearCfg.teamKey,
        teamName: linearCfg.teamName,
        ...(linearCfg.projectId
          ? { projectId: linearCfg.projectId, projectName: linearCfg.projectName || '' }
          : { projectId: null, projectName: null }),
      };
    } else {
      delete raw.linear;
    }
    fs.writeFileSync(rootCfgPath, JSON.stringify(raw, null, 2) + '\n', 'utf8');
    ctx.config.linear = linearCfg;
    return { file: rootCfgPath, mode: 'root-config' };
  }

  const orgKey = ctx.config.org || ctx.rootName || 'default';
  const state = loadState(ctx) || { work: [], known: [], focus: {} };
  const existing = state.orgMeta || {
    org: orgKey,
    rootRepoChecked: true,
    rootRepo: null,
  };
  const nextCached = { ...(existing.cachedConfig || {}) };
  if (linearCfg) nextCached.linear = linearCfg;
  else delete nextCached.linear;
  state.orgMeta = { ...existing, cachedConfig: nextCached };
  saveState(ctx, state);
  ctx.config.linear = linearCfg;
  return { file: ctx.stateFile, mode: 'org-meta' };
}

interface BacklogCacheStore {
  [cacheKey: string]: {
    fetchedAt: number;
    issues: LinearBacklogIssue[];
  };
}

function readBacklogCache(cacheKey: string, ttlMs: number): LinearBacklogIssue[] | null {
  try {
    const file = linearCacheFilePath();
    if (!fs.existsSync(file)) return null;
    const store = JSON.parse(fs.readFileSync(file, 'utf8')) as BacklogCacheStore;
    const entry = store?.[cacheKey];
    if (!entry || !Array.isArray(entry.issues)) return null;
    if (Date.now() - entry.fetchedAt > ttlMs) return null;
    return entry.issues;
  } catch {
    return null;
  }
}

function writeBacklogCache(cacheKey: string, issues: LinearBacklogIssue[]): void {
  try {
    const file = linearCacheFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let store: BacklogCacheStore = {};
    if (fs.existsSync(file)) {
      try {
        store = JSON.parse(fs.readFileSync(file, 'utf8')) as BacklogCacheStore;
      } catch {
        store = {};
      }
    }
    store[cacheKey] = { fetchedAt: Date.now(), issues };
    fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\n', 'utf8');
  } catch {
    /* ignore cache write errors */
  }
}

/**
 * Fetches ONLY Backlog issues for the Linear team/project linked to this workspace.
 * Strictly optional & resilient: performs ZERO network calls when unauthenticated or unconfigured.
 */
export async function fetchLinearBacklogIssues(
  ctx: WorkspaceContext,
  opts: { force?: boolean; limit?: number; ttlMs?: number } = {}
): Promise<LinearBacklogResult> {
  const authInfo = getLinearApiKey();
  const authRec = readLinearAuth();
  const project = ctx.config.linear || null;
  const authenticated = Boolean(authInfo?.apiKey);
  const configured = Boolean(project && (project.projectId || project.teamId));

  if (!authenticated || !configured) {
    return {
      enabled: false,
      authenticated,
      configured,
      viewer: authRec?.viewer || null,
      project,
      issues: [],
    };
  }

  const limit = Math.max(10, Math.min(100, opts.limit ?? 50));
  const ttlMs = opts.ttlMs ?? 2 * 60 * 1000;
  const cacheKey = `${project!.teamId || ''}::${project!.projectId || 'team-all'}`;

  if (!opts.force) {
    const cached = readBacklogCache(cacheKey, ttlMs);
    if (cached) {
      return {
        enabled: true,
        authenticated: true,
        configured: true,
        viewer: authRec?.viewer || null,
        project,
        issues: cached,
        fromCache: true,
      };
    }
  }

  const filter: Record<string, unknown> = {
    state: { type: { eq: 'backlog' } },
  };
  if (project!.projectId) {
    filter.project = { id: { eq: project!.projectId } };
  } else if (project!.teamId) {
    filter.team = { id: { eq: project!.teamId } };
  }

  const query = `query($filter: IssueFilter, $first: Int) {
    issues(filter: $filter, first: $first, orderBy: updatedAt) {
      nodes {
        id
        identifier
        title
        branchName
        priority
        priorityLabel
        url
        state { name type }
        assignee { name displayName }
        labels(first: 5) { nodes { name } }
      }
    }
  }`;

  const res = await linearGraphqlRequest<{
    issues: {
      nodes: Array<{
        id: string;
        identifier: string;
        title: string;
        branchName?: string;
        priority?: number;
        priorityLabel?: string;
        url?: string;
        state?: { name?: string; type?: string };
        assignee?: { name?: string; displayName?: string } | null;
        labels?: { nodes?: Array<{ name?: string }> };
      }>;
    };
  }>(authInfo!.apiKey, query, { filter, first: limit });

  if (!res.ok || !res.data?.issues?.nodes) {
    const stale = readBacklogCache(cacheKey, 24 * 60 * 60 * 1000);
    return {
      enabled: true,
      authenticated: true,
      configured: true,
      viewer: authRec?.viewer || null,
      project,
      issues: stale || [],
      fromCache: Boolean(stale),
      error: res.error || 'No se pudo consultar el Backlog en Linear.',
    };
  }

  const issues: LinearBacklogIssue[] = res.data.issues.nodes
    .filter((n) => n && n.identifier)
    .map((n) => ({
      id: n.id,
      identifier: n.identifier,
      title: String(n.title || ''),
      branchName: String(n.branchName || ''),
      priority: Number(n.priority ?? 0),
      priorityLabel: String(n.priorityLabel || 'Sin prioridad'),
      url: String(n.url || ''),
      stateName: String(n.state?.name || 'Backlog'),
      assignee: n.assignee?.displayName || n.assignee?.name || undefined,
      labels: (n.labels?.nodes || []).map((l) => l?.name).filter(Boolean) as string[],
    }));

  writeBacklogCache(cacheKey, issues);
  return {
    enabled: true,
    authenticated: true,
    configured: true,
    viewer: authRec?.viewer || null,
    project,
    issues,
  };
}

/**
 * Ranks and filters Linear Backlog issues for live task-code autocomplete (`TUS-42`, `42`, title keywords).
 */
export function filterBacklogAutocomplete(
  issues: LinearBacklogIssue[],
  rawQuery: string,
  limit = 6
): LinearBacklogIssue[] {
  if (!issues.length) return [];
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return issues.slice(0, limit);

  // Extract trailing token as well so typing "feat/login TUS-4" or "fix/tus" matches smoothly
  const lastToken = q.split(/[\s/]+/).pop() || q;

  const scored: Array<{ issue: LinearBacklogIssue; score: number }> = [];
  for (const issue of issues) {
    const idLower = issue.identifier.toLowerCase();
    const numPart = idLower.split('-').pop() || '';
    const titleLower = issue.title.toLowerCase();
    const branchLower = issue.branchName.toLowerCase();

    let score = 0;
    if (idLower === q || idLower === lastToken) score = 100;
    else if (idLower.startsWith(lastToken) || idLower.startsWith(q)) score = 90;
    else if (numPart && (numPart === lastToken || numPart.startsWith(lastToken))) score = 80;
    else if (idLower.includes(lastToken)) score = 70;
    else if (titleLower.includes(q)) score = 60;
    else if (titleLower.includes(lastToken) || branchLower.includes(lastToken)) score = 45;

    if (score > 0) scored.push({ issue, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.issue.identifier.localeCompare(b.issue.identifier))
    .slice(0, limit)
    .map((s) => s.issue);
}

export function slugifyForBranch(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
}

/**
 * Builds a clean Git branch name for a Linear issue while preserving any prefix the user already typed (e.g. `feat/`).
 */
export function suggestBranchNameForIssue(issue: LinearBacklogIssue, currentInput = ''): string {
  const prefixMatch = String(currentInput || '').trim().match(/^([a-z0-9_-]+\/)/i);
  const prefix = prefixMatch ? prefixMatch[1] : 'feat/';
  if (issue.branchName && issue.branchName.trim()) {
    const raw = issue.branchName.trim();
    // If Linear branchName already has a slash prefix (like user/tus-42-slug), keep slug part under user's chosen prefix
    if (prefixMatch) {
      const tail = raw.includes('/') ? raw.split('/').slice(1).join('-') : raw;
      return `${prefix}${tail}`;
    }
    return raw;
  }
  const slug = slugifyForBranch(issue.title);
  const idLower = issue.identifier.toLowerCase();
  return `${prefix}${idLower}${slug ? `-${slug}` : ''}`;
}

/**
 * Smartly injects a Linear task code (e.g. `TUS-42`) into a PR title or commit description without duplicating it.
 */
export function applyIssueCodeToText(currentText: string, issue: LinearBacklogIssue): string {
  const trimmed = String(currentText || '').trim();
  const id = issue.identifier;
  if (!trimmed) return `${issue.title} ${id}`.trim();
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`\\b${escaped}\\b`, 'i').test(trimmed)) return trimmed;
  // If the user started typing the partial identifier at the end (e.g. "fix login TUS-4"), replace that partial token
  const teamPrefix = id.split('-')[0];
  if (teamPrefix) {
    const partialRe = new RegExp(`(?:^|\\s)${teamPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:-\\d*)?$`, 'i');
    if (partialRe.test(trimmed)) {
      return trimmed.replace(partialRe, (m) => (m.startsWith(' ') ? ` ${id}` : id));
    }
  }
  return `${trimmed} ${id}`;
}
