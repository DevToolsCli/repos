import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ExtensionLinearProjectConfig {
  teamId: string;
  teamKey: string;
  teamName: string;
  projectId?: string | null;
  projectName?: string | null;
}

export interface ExtensionLinearIssue {
  id: string;
  identifier: string;
  title: string;
  branchName: string;
  priority: number;
  priorityLabel: string;
  url: string;
  stateName: string;
  assignee?: string;
}

export interface ExtensionLinearBacklogPayload {
  enabled: boolean;
  projectLabel: string;
  teamKey: string;
  issues: ExtensionLinearIssue[];
  error?: string;
}

const LINEAR_API_URL = 'https://api.linear.app/graphql';
export const LINEAR_SETTINGS_API_URL = 'https://linear.app/settings/account/security';

export interface ExtensionLinearViewer {
  id: string;
  name: string;
  displayName?: string;
  email: string;
}

export interface ExtensionLinearTeamOption {
  id: string;
  key: string;
  name: string;
  projects: Array<{ id: string; name: string; state: string }>;
}

function reposDataDir(): string {
  if (process.env.REPOS_DATA_DIR) return path.resolve(process.env.REPOS_DATA_DIR);
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos');
}

function readLinearApiKey(): string | null {
  const fromEnv = (process.env.LINEAR_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const file = path.join(reposDataDir(), 'linear-auth.json');
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { apiKey?: unknown };
    return typeof parsed?.apiKey === 'string' && parsed.apiKey.trim() ? parsed.apiKey.trim() : null;
  } catch {
    return null;
  }
}

export function hasLinearApiKey(): boolean {
  return Boolean(readLinearApiKey());
}

export function readLinearViewerInfo(): { viewer: ExtensionLinearViewer | null; maskedKey: string | null } {
  const key = readLinearApiKey();
  if (!key) return { viewer: null, maskedKey: null };
  const maskedKey = key.length <= 12 ? '****' : `${key.slice(0, 10)}…${key.slice(-4)}`;
  try {
    const file = path.join(reposDataDir(), 'linear-auth.json');
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { viewer?: ExtensionLinearViewer };
      return { viewer: parsed?.viewer || null, maskedKey };
    }
  } catch {
    /* ignore */
  }
  return { viewer: null, maskedKey };
}

export function clearLinearAuthForExt(): boolean {
  linearMemCache = null;
  let removed = false;
  for (const name of ['linear-auth.json', 'linear-backlog-cache.json']) {
    const file = path.join(reposDataDir(), name);
    if (fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
        removed = true;
      } catch {
        /* ignore */
      }
    }
  }
  return removed;
}

export async function validateAndSaveLinearApiKey(apiKey: string): Promise<{
  ok: boolean;
  viewer?: ExtensionLinearViewer;
  error?: string;
}> {
  const clean = String(apiKey || '').trim();
  if (!clean) return { ok: false, error: 'Pega tu Personal API Key (lin_api_...).' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(LINEAR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: clean },
      body: JSON.stringify({ query: 'query { viewer { id name displayName email } }' }),
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;
    const viewer = parsed?.data?.viewer as ExtensionLinearViewer | undefined;
    if (!res.ok || !viewer?.id) {
      const msg =
        parsed?.errors?.[0]?.message ||
        (res.status === 401 ? 'API Key de Linear inválida o revocada (401).' : `Linear HTTP ${res.status}`);
      return { ok: false, error: String(msg) };
    }
    const file = path.join(reposDataDir(), 'linear-auth.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ apiKey: clean, viewer, updatedAt: new Date().toISOString() }, null, 2) + '\n',
      { encoding: 'utf8', mode: process.platform === 'win32' ? undefined : 0o600 }
    );
    linearMemCache = null;
    return { ok: true, viewer };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Tiempo de espera agotado conectando con Linear.' : String(err?.message || 'Error de red.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function listLinearTeamsAndProjectsForExt(): Promise<{
  ok: boolean;
  teams: ExtensionLinearTeamOption[];
  error?: string;
}> {
  const apiKey = readLinearApiKey();
  if (!apiKey) return { ok: false, teams: [], error: 'No hay sesión de Linear iniciada.' };
  const query = `query {
    teams(first: 50) {
      nodes {
        id
        key
        name
        projects(first: 50) {
          nodes { id name state }
        }
      }
    }
  }`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(LINEAR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: apiKey },
      body: JSON.stringify({ query }),
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;
    const nodes = parsed?.data?.teams?.nodes;
    if (!res.ok || !Array.isArray(nodes)) {
      return { ok: false, teams: [], error: String(parsed?.errors?.[0]?.message || `Linear HTTP ${res.status}`) };
    }
    const teams: ExtensionLinearTeamOption[] = nodes
      .map((t: any) => ({
        id: String(t.id),
        key: String(t.key),
        name: String(t.name),
        projects: (t.projects?.nodes || [])
          .filter((p: any) => p && p.state !== 'canceled' && p.state !== 'completed')
          .map((p: any) => ({ id: String(p.id), name: String(p.name), state: String(p.state || '') }))
          .sort((a: any, b: any) => a.name.localeCompare(b.name)),
      }))
      .sort((a: ExtensionLinearTeamOption, b: ExtensionLinearTeamOption) => a.name.localeCompare(b.name));
    return { ok: true, teams };
  } catch (err: any) {
    return {
      ok: false,
      teams: [],
      error: err?.name === 'AbortError' ? 'Timeout consultando equipos de Linear.' : String(err?.message || 'Error de red.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function findRootReposConfigFile(searchDirs: string[], workspaceFilePath?: string): string | null {
  const candidates: string[] = [];
  if (workspaceFilePath) candidates.push(path.dirname(path.resolve(workspaceFilePath)));
  for (const raw of searchDirs) {
    if (!raw) continue;
    let dir = path.resolve(raw);
    for (let i = 0; i < 5; i++) {
      candidates.push(dir);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  const seen = new Set<string>();
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const cfgFile = path.join(dir, 'repos.config.json');
    if (fs.existsSync(cfgFile)) return cfgFile;
  }
  return null;
}

export function saveLinearProjectToRootConfigForExt(
  searchDirs: string[],
  workspaceFilePath: string | undefined,
  cfg: ExtensionLinearProjectConfig | null
): { ok: boolean; file?: string; error?: string } {
  const cfgFile = findRootReposConfigFile(searchDirs, workspaceFilePath);
  if (!cfgFile) {
    return {
      ok: false,
      error: 'No se encontró repos.config.json en el workspace raíz. Ejecuta "repos linear link" en la terminal para guardarlo en modo standalone.',
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) as Record<string, unknown>;
    if (cfg) {
      raw.linear = {
        teamId: cfg.teamId,
        teamKey: cfg.teamKey,
        teamName: cfg.teamName,
        projectId: cfg.projectId || null,
        projectName: cfg.projectName || null,
      };
    } else {
      delete raw.linear;
    }
    fs.writeFileSync(cfgFile, JSON.stringify(raw, null, 2) + '\n', 'utf8');
    linearMemCache = null;
    return { ok: true, file: cfgFile };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'No se pudo guardar repos.config.json.') };
  }
}

export function readLinearProjectConfigFromPaths(
  searchDirs: string[],
  workspaceFilePath?: string
): ExtensionLinearProjectConfig | null {
  const candidates: string[] = [];
  if (workspaceFilePath) candidates.push(path.dirname(path.resolve(workspaceFilePath)));
  for (const raw of searchDirs) {
    if (!raw) continue;
    let dir = path.resolve(raw);
    for (let i = 0; i < 5; i++) {
      candidates.push(dir);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  const seen = new Set<string>();
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const cfgFile = path.join(dir, 'repos.config.json');
    if (!fs.existsSync(cfgFile)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) as {
        linear?: Partial<ExtensionLinearProjectConfig>;
      };
      const rl = parsed?.linear;
      if (rl && typeof rl === 'object' && (rl.projectId || rl.teamId)) {
        return {
          teamId: String(rl.teamId || '').trim(),
          teamKey: String(rl.teamKey || '').trim(),
          teamName: String(rl.teamName || rl.teamKey || '').trim(),
          projectId: rl.projectId ? String(rl.projectId).trim() : null,
          projectName: rl.projectName ? String(rl.projectName).trim() : null,
        };
      }
    } catch {
      /* ignore malformed config */
    }
  }
  return null;
}

let linearMemCache: { key: string; at: number; payload: ExtensionLinearBacklogPayload } | null = null;

/**
 * Loads ONLY Backlog issues from Linear for the linked project in `repos.config.json`.
 * 100% optional & resilient: performs ZERO network calls when unauthenticated or unconfigured.
 */
export async function loadLinearBacklogForWorkspace(
  searchDirs: string[],
  workspaceFilePath?: string,
  opts: { force?: boolean } = {}
): Promise<ExtensionLinearBacklogPayload> {
  const apiKey = readLinearApiKey();
  const project = readLinearProjectConfigFromPaths(searchDirs, workspaceFilePath);

  if (!apiKey || !project) {
    return { enabled: false, projectLabel: '', teamKey: '', issues: [] };
  }

  const projectLabel = project.projectName
    ? `${project.teamKey} · ${project.projectName}`
    : project.teamName || project.teamKey || 'Linear';
  const cacheKey = `${project.teamId}::${project.projectId || 'team-all'}`;

  if (!opts.force && linearMemCache && linearMemCache.key === cacheKey && Date.now() - linearMemCache.at < 90_000) {
    return linearMemCache.payload;
  }

  const filter: Record<string, unknown> = {
    state: { type: { eq: 'backlog' } },
  };
  if (project.projectId) {
    filter.project = { id: { eq: project.projectId } };
  } else if (project.teamId) {
    filter.team = { id: { eq: project.teamId } };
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
        state { name }
        assignee { name displayName }
      }
    }
  }`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(LINEAR_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: apiKey,
      },
      body: JSON.stringify({ query, variables: { filter, first: 50 } }),
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;
    const nodes = parsed?.data?.issues?.nodes;
    if (!res.ok || !Array.isArray(nodes)) {
      const errMsg = parsed?.errors?.[0]?.message || `Linear HTTP ${res.status}`;
      return {
        enabled: true,
        projectLabel,
        teamKey: project.teamKey,
        issues: linearMemCache?.key === cacheKey ? linearMemCache.payload.issues : [],
        error: String(errMsg),
      };
    }

    const issues: ExtensionLinearIssue[] = nodes
      .filter((n: any) => n && n.identifier)
      .map((n: any) => ({
        id: String(n.id),
        identifier: String(n.identifier),
        title: String(n.title || ''),
        branchName: String(n.branchName || ''),
        priority: Number(n.priority ?? 0),
        priorityLabel: String(n.priorityLabel || ''),
        url: String(n.url || ''),
        stateName: String(n.state?.name || 'Backlog'),
        assignee: n.assignee?.displayName || n.assignee?.name || undefined,
      }));

    const payload: ExtensionLinearBacklogPayload = {
      enabled: true,
      projectLabel,
      teamKey: project.teamKey,
      issues,
    };
    linearMemCache = { key: cacheKey, at: Date.now(), payload };
    return payload;
  } catch (err: any) {
    return {
      enabled: true,
      projectLabel,
      teamKey: project.teamKey,
      issues: linearMemCache?.key === cacheKey ? linearMemCache.payload.issues : [],
      error: err?.name === 'AbortError' ? 'Timeout consultando Linear.' : String(err?.message || 'Error consultando Linear.'),
    };
  } finally {
    clearTimeout(timer);
  }
}
