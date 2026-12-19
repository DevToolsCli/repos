import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gh, git, IS_WIN } from './exec.ts';
import {
  CommitType,
  EXIT_ERROR,
  LinearProjectConfig,
  OrgRootMeta,
  REPO_STACK_OPTIONS,
  RepoPinsConfig,
  RepoStack,
  ReposConfig,
  ReposError,
  WorkspaceContext,
} from './types.ts';

export const CONFIG_FILENAME = 'repos.config.json';
export const REPO_PINS_FILENAME = '.repos.json';
export const BASE_BRANCHES = ['main', 'master', 'dev'];

export const DEFAULT_COMMIT_TYPES: CommitType[] = [
  { type: 'feat', description: 'Nueva funcionalidad' },
  { type: 'fix', description: 'Correccion de un error' },
  { type: 'docs', description: 'Cambios solo en documentacion' },
  { type: 'style', description: 'Formato o estilo, sin cambiar la logica' },
  { type: 'refactor', description: 'Reestructura el codigo sin cambiar su comportamiento' },
  { type: 'perf', description: 'Mejora de rendimiento' },
  { type: 'test', description: 'Agrega o corrige pruebas' },
  { type: 'build', description: 'Sistema de build o dependencias' },
  { type: 'ci', description: 'Configuracion de integracion continua' },
  { type: 'chore', description: 'Mantenimiento que no toca codigo ni pruebas' },
  { type: 'revert', description: 'Revierte un commit anterior' },
];

export function reposDataDir(): string {
  if (process.env.REPOS_DATA_DIR) return path.resolve(process.env.REPOS_DATA_DIR);
  if (IS_WIN) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos');
}

export function parseJsonc<T = unknown>(text: string): T {
  const clean = text.replace(/^\uFEFF/, '');
  let out = '';
  let inStr = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < clean.length) out += clean[++i];
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && clean[i + 1] === '/') {
      while (i < clean.length && clean[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && clean[i + 1] === '*') {
      i += 2;
      while (i < clean.length && !(clean[i] === '*' && clean[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')) as T;
}

export function normalizeRelPath(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
}

export function findConfigRoot(startDir = process.cwd()): string | null {
  if (process.env.REPOS_ROOT) {
    const resolved = path.resolve(process.env.REPOS_ROOT);
    if (fs.existsSync(path.join(resolved, CONFIG_FILENAME))) return resolved;
  }
  let dir = path.resolve(startDir);
  for (;;) {
    if (fs.existsSync(path.join(dir, CONFIG_FILENAME))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function findGitTopLevel(cwd = process.cwd()): string | null {
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.ok && r.stdout.trim() ? path.resolve(r.stdout.trim()) : null;
}

export function parseOrgFromRemoteUrl(url: string): string | null {
  const trimmed = String(url || '').trim();
  if (!trimmed) return null;
  // git@github.com:org/repo.git  or  ssh://git@github.com/org/repo.git
  const sshMatch = trimmed.match(/[:/]([^/:]+)\/[^/]+?(?:\.git)?$/);
  if (sshMatch && sshMatch[1] && !sshMatch[1].includes('.')) {
    return sshMatch[1];
  }
  try {
    const parsed = new URL(trimmed);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) return parts[0];
  } catch {
    /* ignore */
  }
  return null;
}

export function detectOrgFromRepo(repoDir: string, nonInteractive = true): string | null {
  const remoteRes = git(repoDir, ['remote', 'get-url', 'origin'], { nonInteractive });
  if (remoteRes.ok && remoteRes.stdout.trim()) {
    const fromUrl = parseOrgFromRemoteUrl(remoteRes.stdout.trim());
    if (fromUrl) return fromUrl;
  }
  const ghRes = gh(repoDir, ['repo', 'view', '--json', 'owner', '--jq', '.owner.login'], {
    nonInteractive,
  });
  if (ghRes.ok && ghRes.stdout.trim()) {
    return ghRes.stdout.trim();
  }
  return null;
}

export function normalizeConfig(
  raw: Record<string, unknown>,
  fallbackRootName: string,
  orgOverride?: string
): ReposConfig {
  const rawCommit =
    raw.commit && typeof raw.commit === 'object' && !Array.isArray(raw.commit)
      ? (raw.commit as Record<string, unknown>)
      : {};
  const rawIgnoreSource =
    raw.ignoreFiles && typeof raw.ignoreFiles === 'object' && !Array.isArray(raw.ignoreFiles)
      ? (raw.ignoreFiles as Record<string, unknown>)
      : raw.protectedFiles &&
          typeof raw.protectedFiles === 'object' &&
          !Array.isArray(raw.protectedFiles)
        ? (raw.protectedFiles as Record<string, unknown>)
        : {};

  const ignoreFiles: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(rawIgnoreSource)) {
    const key = String(k || '').trim();
    if (!key) continue;
    const arr = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
    ignoreFiles[key] = arr.map((item) => normalizeRelPath(String(item || ''))).filter(Boolean);
  }

  const org = String(orgOverride || raw.org || '').trim();
  const workspaceFile =
    typeof raw.workspaceFile === 'string' && raw.workspaceFile.trim()
      ? raw.workspaceFile.trim()
      : `${fallbackRootName}.code-workspace`;

  const types =
    Array.isArray(rawCommit.types) && rawCommit.types.length > 0
      ? (rawCommit.types as CommitType[])
      : DEFAULT_COMMIT_TYPES;

  const rawFocusGuard = String(raw.focusGuard || 'off').trim().toLowerCase();
  const focusGuard = rawFocusGuard === 'warn' || rawFocusGuard === 'block' ? rawFocusGuard : 'off';

  let editorProfile: string | boolean = true;
  if (raw.editorProfile === false) {
    editorProfile = false;
  } else if (typeof raw.editorProfile === 'string' && raw.editorProfile.trim()) {
    editorProfile = raw.editorProfile.trim();
  }
  const profileIncludeLocalExtensions = raw.profileIncludeLocalExtensions !== false;
  const profileSyncSettings = raw.profileSyncSettings !== false;

  let linear: LinearProjectConfig | null = null;
  if (raw.linear && typeof raw.linear === 'object' && !Array.isArray(raw.linear)) {
    const rl = raw.linear as Record<string, unknown>;
    const teamId = typeof rl.teamId === 'string' ? rl.teamId.trim() : '';
    const teamKey = typeof rl.teamKey === 'string' ? rl.teamKey.trim() : '';
    const teamName = typeof rl.teamName === 'string' ? rl.teamName.trim() : teamKey;
    const projectId = typeof rl.projectId === 'string' && rl.projectId.trim() ? rl.projectId.trim() : null;
    const projectName = typeof rl.projectName === 'string' && rl.projectName.trim() ? rl.projectName.trim() : null;
    if (teamId || projectId) {
      linear = { teamId, teamKey, teamName, projectId, projectName };
    }
  }

  return {
    org,
    workspaceFile,
    exclude: Array.isArray(raw.exclude) ? raw.exclude.map(String) : [],
    include: Array.isArray(raw.include) ? raw.include.map(String) : null,
    editor: typeof raw.editor === 'string' && raw.editor.trim() ? raw.editor.trim() : 'code',
    editorProfile,
    profileIncludeLocalExtensions,
    profileSyncSettings,
    protectedBranches: Array.isArray(raw.protectedBranches)
      ? raw.protectedBranches.map(String)
      : ['main', 'master'],
    ignoreFiles,
    focusGuard,
    ...(linear ? { linear } : {}),
    commit: {
      separator: typeof rawCommit.separator === 'string' ? rawCommit.separator : '/',
      types,
    },
  };
}

export function gitPathFor(repoDir: string, rel: string): string | null {
  const r = git(repoDir, ['rev-parse', '--git-path', rel]);
  return r.ok && r.stdout.trim() ? path.resolve(repoDir, r.stdout.trim()) : null;
}

export function sanitizeFileKey(name: string): string {
  return String(name || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_');
}

export function standaloneStateFile(org: string, rootDir: string): string {
  const key = org ? sanitizeFileKey(org) : `dir_${sanitizeFileKey(path.basename(rootDir))}`;
  return path.join(reposDataDir(), 'orgs', `${key}.json`);
}

export function loadOrgMetaFromStateFile(stateFile: string): OrgRootMeta | undefined {
  if (!fs.existsSync(stateFile)) return undefined;
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { orgMeta?: OrgRootMeta };
    if (raw.orgMeta && typeof raw.orgMeta === 'object') return raw.orgMeta;
  } catch {
    /* ignore */
  }
  return undefined;
}

export function fetchRemoteReposConfig(
  cwd: string,
  org: string,
  rootRepo: string,
  nonInteractive = true
): Record<string, unknown> | null {
  const res = gh(
    cwd,
    ['api', `repos/${org}/${rootRepo}/contents/${CONFIG_FILENAME}`, '--jq', '.content'],
    { nonInteractive }
  );
  if (!res.ok || !res.stdout.trim()) return null;
  try {
    const decoded = Buffer.from(res.stdout.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function resolveWorkspaceContext(options: {
  cwd?: string;
  orgOverride?: string;
  nonInteractive?: boolean;
} = {}): WorkspaceContext {
  const cwd = path.resolve(options.cwd || process.cwd());
  const repoDir = findGitTopLevel(cwd);
  const repoName = repoDir ? path.basename(repoDir) : null;
  const configRoot = findConfigRoot(cwd);

  if (configRoot) {
    let raw: Record<string, unknown> = {};
    try {
      const txt = fs.readFileSync(path.join(configRoot, CONFIG_FILENAME), 'utf8').replace(/^\uFEFF/, '');
      raw = JSON.parse(txt) as Record<string, unknown>;
    } catch (e) {
      throw new ReposError(
        `No se pudo leer ${CONFIG_FILENAME} en ${configRoot}: ${(e as Error).message}`,
        EXIT_ERROR,
        'INVALID_CONFIG'
      );
    }

    const rootName = path.basename(configRoot);
    const config = normalizeConfig(raw, rootName, options.orgOverride);
    const rootIsGitRepo = git(configRoot, ['rev-parse', '--is-inside-work-tree']).ok;
    const stateFile =
      (rootIsGitRepo ? gitPathFor(configRoot, 'repos-cli.json') : null) ||
      standaloneStateFile(config.org || rootName, configRoot);
    const excludeFile = rootIsGitRepo ? gitPathFor(configRoot, 'info/exclude') : null;
    const inSubRepo = Boolean(repoDir && path.resolve(repoDir) !== path.resolve(configRoot));

    return {
      mode: 'root',
      rootDir: configRoot,
      rootName,
      rootIsGitRepo,
      repoDir,
      repoName,
      inSubRepo,
      config,
      workspaceFile: path.join(configRoot, config.workspaceFile),
      stateFile,
      excludeFile,
      needsRootRepoPrompt: false,
    };
  }

  // Mode B — Standalone (no repos.config.json found in ancestor dirs)
  let detectedOrg = options.orgOverride || '';
  if (!detectedOrg && repoDir) {
    detectedOrg = detectOrgFromRepo(repoDir, options.nonInteractive ?? true) || '';
  }

  // If inside a git repo, its parent folder holds sibling repos; otherwise cwd is the org workspace folder.
  const rootDir = repoDir ? path.dirname(repoDir) : cwd;
  const rootName = detectedOrg || path.basename(rootDir);
  const stateFile = standaloneStateFile(detectedOrg, rootDir);
  const orgMeta = detectedOrg ? loadOrgMetaFromStateFile(stateFile) : undefined;

  // Inherit unification repo config if previously linked (local rootRepoPath or cached remote config)
  let inheritedRaw: Record<string, unknown> = { org: detectedOrg };
  if (orgMeta?.rootRepoPath) {
    const linkedCfgFile = path.join(orgMeta.rootRepoPath, CONFIG_FILENAME);
    if (fs.existsSync(linkedCfgFile)) {
      try {
        inheritedRaw = JSON.parse(fs.readFileSync(linkedCfgFile, 'utf8').replace(/^\uFEFF/, '')) as Record<
          string,
          unknown
        >;
      } catch {
        /* fallback to cachedConfig */
      }
    }
  } else if (orgMeta?.cachedConfig) {
    inheritedRaw = { ...orgMeta.cachedConfig, org: detectedOrg };
  }

  const config = normalizeConfig(inheritedRaw, rootName, options.orgOverride || detectedOrg);
  const needsRootRepoPrompt = Boolean(detectedOrg && !orgMeta?.rootRepoChecked);

  return {
    mode: 'standalone',
    rootDir,
    rootName,
    rootIsGitRepo: false,
    repoDir,
    repoName,
    inSubRepo: Boolean(repoDir),
    config,
    workspaceFile: path.join(rootDir, config.workspaceFile),
    stateFile,
    excludeFile: null,
    orgMeta,
    needsRootRepoPrompt,
  };
}

export function isRepoAllowed(ctx: WorkspaceContext, name: string): boolean {
  if (ctx.mode === 'root' && name === ctx.rootName) return false;
  if (ctx.orgMeta?.rootRepo && name.toLowerCase() === ctx.orgMeta.rootRepo.toLowerCase()) return false;
  if (ctx.config.exclude.includes(name)) return false;
  return !Array.isArray(ctx.config.include) || ctx.config.include.includes(name);
}

// ---------- Dedicated versionable repo config (.repos.json) ----------
export function repoPinsConfigPath(repoDir: string): string {
  return path.join(repoDir, REPO_PINS_FILENAME);
}

export function normalizeRepoStack(raw: unknown): RepoStack {
  const s = String(raw || '').trim().toLowerCase();
  const match = REPO_STACK_OPTIONS.find((o) => o.key === s);
  return match ? match.key : 'auto';
}

export function loadRepoPinsConfig(repoDir: string): RepoPinsConfig {
  const file = repoPinsConfigPath(repoDir);
  if (!fs.existsSync(file)) return { stack: 'auto', focusPins: [], toPins: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
    const stack = normalizeRepoStack(raw.stack);
    const focusPins = Array.isArray(raw.focusPins)
      ? [...new Set(raw.focusPins.map((p) => normalizeRelPath(String(p || ''))).filter(Boolean))]
      : [];
    const toPins = Array.isArray(raw.toPins)
      ? [...new Set(raw.toPins.map((b) => String(b || '').trim()).filter(Boolean))]
      : [];
    return { stack, focusPins, toPins };
  } catch {
    return { stack: 'auto', focusPins: [], toPins: [] };
  }
}

export function saveRepoPinsConfig(repoDir: string, cfg: RepoPinsConfig): void {
  const file = repoPinsConfigPath(repoDir);
  const stack = normalizeRepoStack(cfg.stack);
  const focusPins = [...new Set((cfg.focusPins || []).map(normalizeRelPath).filter(Boolean))];
  const toPins = [...new Set((cfg.toPins || []).map((b) => String(b || '').trim()).filter(Boolean))];
  if (focusPins.length === 0 && toPins.length === 0 && stack === 'auto') {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return;
  }
  const payload: Record<string, unknown> = {};
  if (stack !== 'auto') payload.stack = stack;
  if (focusPins.length) payload.focusPins = focusPins;
  if (toPins.length) payload.toPins = toPins;
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

// ---------- Per-branch versioned initial focus (.repos/focus/<branch>.json) ----------
export function branchFocusSlug(branch: string): string {
  return String(branch || '')
    .trim()
    .replace(/\//g, '__')
    .replace(/[^a-zA-Z0-9._-]+/g, '_');
}

export function branchFocusFilePath(repoDir: string, branch: string): string {
  return path.join(repoDir, '.repos', 'focus', `${branchFocusSlug(branch)}.json`);
}

export function loadBranchDefaultFocus(repoDir: string, branch: string): string | null {
  if (!branch) return null;
  const file = branchFocusFilePath(repoDir, branch);
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { focus?: unknown };
    if (typeof raw?.focus !== 'string') return null;
    const clean = normalizeRelPath(raw.focus);
    if (!clean || clean === '.' || clean.split('/').some((p) => !p || p === '.' || p === '..')) return null;
    const full = path.join(repoDir, clean);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) return null;
    if (fs.existsSync(path.join(full, '.git'))) return null;
    return clean;
  } catch {
    return null;
  }
}

export function saveBranchDefaultFocus(repoDir: string, branch: string, subfolder: string): string {
  const file = branchFocusFilePath(repoDir, branch);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = {
    branch,
    focus: normalizeRelPath(subfolder),
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return file;
}
