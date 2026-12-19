import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeFileDiff,
  classifyCommitFiles,
  CommitFileSummary,
  detectInfrastructure,
  findBrokenReferencesForFile,
  SmartFileAnalysis,
} from './diffAnalyzer.ts';
import {
  buildCircuitGraphLayout,
  CircuitCommitInput,
  CircuitGraphLayout,
  CircuitPrBadge,
} from './circuitGraph.ts';

export interface DiscoveredRepo {
  name: string;
  dir: string;
  currentBranch: string;
  ahead: number;
  behind: number;
  dirtyCount: number;
  staleBranchCount: number;
  focus: string | null;
  focusGuard: 'off' | 'warn' | 'block';
}

export type PrBoardColumnId = 'drafts' | 'in_progress' | 'in_review' | 'assigned';
export type CiCheckSummary = 'SUCCESS' | 'FAILURE' | 'PENDING' | 'NONE';

export interface PrBoardCard {
  repoName: string;
  repoDir: string;
  number: number;
  title: string;
  body: string;
  headRefName: string;
  baseRefName: string;
  author: string;
  isDraft: boolean;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  reviewDecision: string;
  ciStatus: CiCheckSummary;
  mergeable: 'CONFLICTING' | 'MERGEABLE' | 'UNKNOWN';
  assignees: string[];
  reviewers: string[];
  additions: number;
  deletions: number;
  changedFiles: number;
  commitsCount: number;
  commentsCount: number;
  updatedAt: string;
  url: string;
  column: PrBoardColumnId;
  assignedToMe: boolean;
}

export interface PendingInlineComment {
  path: string;
  line: number;
  body: string;
}

export interface PrCommitSummary {
  sha: string;
  shortSha: string;
  messageHeadline: string;
  author: string;
  committedDate: string;
  files: CommitFileSummary[];
  classification: ReturnType<typeof classifyCommitFiles>;
}

export interface PrCommentItem {
  author: string;
  body: string;
  createdAt: string;
  kind: 'comment' | 'review';
  state?: string;
}

export interface PrDetailPayload {
  card: PrBoardCard;
  headSha: string;
  commits: PrCommitSummary[];
  files: SmartFileAnalysis[];
  comments: PrCommentItem[];
  selectedCommitSha: string | null;
}

export interface RepoCircuitPayload {
  repos: DiscoveredRepo[];
  activeRepo: DiscoveredRepo | null;
  layout: CircuitGraphLayout;
  openPrCount: number;
  assignedPrCount: number;
  staleBranchCount: number;
}

const IS_WIN = process.platform === 'win32';

function buildChildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
  };
  const sep = IS_WIN ? ';' : ':';
  const curPath = env.PATH || env.Path || '';
  const parts = curPath ? curPath.split(sep).filter(Boolean) : [];
  const hasDir = (dir: string) =>
    IS_WIN
      ? parts.some((p) => p.toLowerCase() === dir.toLowerCase())
      : parts.includes(dir);
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const extraDirs = IS_WIN
    ? [
        path.join(localAppData, 'repos', 'bin'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI'),
        path.join(localAppData, 'Programs', 'GitHub CLI'),
        path.join(os.homedir(), 'scoop', 'shims'),
      ]
    : [path.join(os.homedir(), '.local', 'bin'), '/usr/local/bin'];
  let changed = false;
  for (const dir of extraDirs) {
    if (dir && !hasDir(dir) && fs.existsSync(dir)) {
      parts.push(dir);
      changed = true;
    }
  }
  if (changed) {
    const nextPath = parts.join(sep);
    env.PATH = nextPath;
    if (IS_WIN && 'Path' in env) env.Path = nextPath;
  }
  return env;
}

function execSyncSafe(cmd: string, args: string[], cwd: string): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      env: buildChildEnv(),
    });
    return { ok: true, stdout: stdout || '', stderr: '' };
  } catch (err: any) {
    return {
      ok: false,
      stdout: String(err?.stdout || ''),
      stderr: String(err?.stderr || err?.message || ''),
    };
  }
}

function execAsyncSafe(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs = 15000
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: timeoutMs,
        windowsHide: true,
        shell: IS_WIN && cmd === 'repos',
        env: buildChildEnv(),
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, stdout: stdout || '', stderr: stderr || err.message || '' });
          return;
        }
        resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
      }
    );
  });
}

function resolveGitTopLevel(dir: string): string | null {
  if (!dir || !fs.existsSync(dir)) return null;
  const r = execSyncSafe('git', ['rev-parse', '--show-toplevel'], dir);
  if (!r.ok) return null;
  const top = r.stdout.trim();
  return top ? path.resolve(top) : null;
}

export function readRepoFocusState(repoDir: string, branch: string): {
  focus: string | null;
  focusGuard: 'off' | 'warn' | 'block';
} {
  let focus: string | null = null;
  let focusGuard: 'off' | 'warn' | 'block' = 'off';
  const repoName = path.basename(repoDir);

  // 1. Check parent repos.config.json & .git/repos-cli.json (Mode A)
  let dir = path.resolve(repoDir);
  for (let i = 0; i < 4; i++) {
    const cfgFile = path.join(dir, 'repos.config.json');
    if (fs.existsSync(cfgFile)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        if (cfg?.focusGuard === 'warn' || cfg?.focusGuard === 'block') {
          focusGuard = cfg.focusGuard;
        }
      } catch {
        /* ignore */
      }
      const stateFile = path.join(dir, '.git', 'repos-cli.json');
      if (fs.existsSync(stateFile)) {
        try {
          const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
          const val = st?.focus?.[repoName]?.[branch];
          if (typeof val === 'string' && val.trim() && val !== '__NONE__') {
            focus = val.trim();
          } else if (val === '__NONE__') {
            return { focus: null, focusGuard };
          }
        } catch {
          /* ignore */
        }
      }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // 2. Fallback to shared branch default focus (.repos/focus/<branch>.json)
  if (!focus && branch) {
    const safeFile = branch.replace(/\//g, '__') + '.json';
    const defFile = path.join(repoDir, '.repos', 'focus', safeFile);
    if (fs.existsSync(defFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(defFile, 'utf8'));
        if (typeof parsed?.focus === 'string' && parsed.focus.trim()) {
          focus = parsed.focus.trim();
        }
      } catch {
        /* ignore */
      }
    }
  }

  return { focus, focusGuard };
}

function countGoneLocalBranches(repoDir: string): number {
  const r = execSyncSafe('git', ['for-each-ref', '--format=%(refname:short)%09%(upstream:track)', 'refs/heads'], repoDir);
  if (!r.ok) return 0;
  let count = 0;
  for (const ln of r.stdout.split(/\r?\n/)) {
    if (!ln.trim()) continue;
    const [name, track = ''] = ln.split('\t');
    if (name === 'main' || name === 'master') continue;
    if (track.includes('gone')) count++;
  }
  return count;
}

function inspectRepoMeta(repoDir: string): DiscoveredRepo {
  const branchRes = execSyncSafe('git', ['branch', '--show-current'], repoDir);
  const currentBranch = branchRes.ok ? branchRes.stdout.trim() || 'HEAD' : 'HEAD';

  let ahead = 0;
  let behind = 0;
  const ab = execSyncSafe('git', ['rev-list', '--left-right', '--count', 'HEAD...@{u}'], repoDir);
  if (ab.ok && ab.stdout.trim()) {
    const [a, b] = ab.stdout.trim().split(/\s+/).map(Number);
    if (Number.isFinite(a)) ahead = a;
    if (Number.isFinite(b)) behind = b;
  }

  const st = execSyncSafe('git', ['status', '--porcelain'], repoDir);
  const dirtyCount = st.ok ? st.stdout.split(/\r?\n/).filter((l) => l.trim()).length : 0;
  const staleBranchCount = countGoneLocalBranches(repoDir);
  const { focus, focusGuard } = readRepoFocusState(repoDir, currentBranch);

  return {
    name: path.basename(repoDir),
    dir: repoDir,
    currentBranch,
    ahead,
    behind,
    dirtyCount,
    staleBranchCount,
    focus,
    focusGuard,
  };
}

export interface DxContextRecord {
  repoDir: string;
  repoName: string;
  targetDir: string;
  branch: string;
  source: string;
  updatedAt: number;
}

export function dxContextFilePath(): string {
  if (process.env.REPOS_DATA_DIR) {
    return path.join(path.resolve(process.env.REPOS_DATA_DIR), 'dx-context.json');
  }
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos', 'dx-context.json');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos', 'dx-context.json');
}

export function readDxContext(): DxContextRecord | null {
  try {
    const filePath = dxContextFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<DxContextRecord>;
    if (!raw || typeof raw.repoDir !== 'string' || !raw.repoDir.trim()) return null;
    return {
      repoDir: path.resolve(raw.repoDir),
      repoName: typeof raw.repoName === 'string' && raw.repoName.trim() ? raw.repoName : path.basename(raw.repoDir),
      targetDir: typeof raw.targetDir === 'string' && raw.targetDir.trim() ? path.resolve(raw.targetDir) : path.resolve(raw.repoDir),
      branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch : 'HEAD',
      source: typeof raw.source === 'string' ? raw.source : 'cli',
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function resolveGitRepoDirForPath(dir: string): string | null {
  return resolveGitTopLevel(dir);
}

/**
 * Discovers ALL git repositories across multi-root VS Code workspaces, including
 * nested sub-repos under a `repos.config.json` root folder (solving Git Graph's multi-workspace bug).
 */
export function discoverWorkspaceRepos(
  workspacePaths: string[],
  workspaceFilePath?: string,
  extraRepoDirs: string[] = []
): DiscoveredRepo[] {
  const repoDirs = new Set<string>();

  const registerIfGit = (candidate: string) => {
    const top = resolveGitTopLevel(candidate);
    if (top) repoDirs.add(top);
  };

  for (const extra of extraRepoDirs) {
    registerIfGit(extra);
  }

  const scanChildrenForSubRepos = (parentDir: string) => {
    if (!parentDir || !fs.existsSync(parentDir)) return;
    try {
      for (const ent of fs.readdirSync(parentDir, { withFileTypes: true })) {
        if (!ent.isDirectory() || ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const sub = path.join(parentDir, ent.name);
        if (fs.existsSync(path.join(sub, '.git'))) {
          repoDirs.add(path.resolve(sub));
        }
      }
    } catch {
      /* ignore unreadable dirs */
    }
  };

  for (const wsPath of workspacePaths) {
    const top = resolveGitTopLevel(wsPath);
    if (top) repoDirs.add(top);
    // If folder is a unified workspace root (has repos.config.json), also include sub-repos
    if (fs.existsSync(path.join(wsPath, 'repos.config.json'))) {
      scanChildrenForSubRepos(wsPath);
    }
    // Check parent of wsPath and parent of resolved git top-level (for deeply focused subfolders like repo/packages/pkg)
    const candidates = [path.dirname(wsPath), top ? path.dirname(top) : ''];
    for (const parent of candidates) {
      if (parent && parent !== wsPath && fs.existsSync(path.join(parent, 'repos.config.json'))) {
        scanChildrenForSubRepos(parent);
      }
    }
  }

  if (workspaceFilePath) {
    const wsDir = path.dirname(workspaceFilePath);
    if (fs.existsSync(path.join(wsDir, 'repos.config.json'))) {
      scanChildrenForSubRepos(wsDir);
    }
  }

  return [...repoDirs]
    .map((dir) => inspectRepoMeta(dir))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function mapGitStatusLetter(raw: string): 'added' | 'modified' | 'deleted' | 'renamed' {
  const ch = (raw || '').trim().charAt(0).toUpperCase();
  if (ch === 'A') return 'added';
  if (ch === 'D') return 'deleted';
  if (ch === 'R' || ch === 'C') return 'renamed';
  return 'modified';
}

export interface GithubRepoSlug {
  host: string;
  owner: string;
  repo: string;
}

export function parseGithubRemoteSlug(remoteUrl: string): GithubRepoSlug | null {
  const raw = String(remoteUrl || '').trim();
  if (!raw) return null;
  // https://github.com/owner/repo(.git) or http(s)://ghe.example.com/owner/repo(.git)
  const httpsMatch = raw.match(/^https?:\/\/(?:[^@/\s]+@)?([^/\s:]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (httpsMatch) {
    return { host: httpsMatch[1].toLowerCase(), owner: httpsMatch[2], repo: httpsMatch[3] };
  }
  // git@github.com:owner/repo(.git)
  const scpMatch = raw.match(/^(?:[^@:\s]+@)?([^:\s/]+):([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (scpMatch) {
    return { host: scpMatch[1].toLowerCase(), owner: scpMatch[2], repo: scpMatch[3] };
  }
  // ssh://git@github.com/owner/repo(.git)
  const sshMatch = raw.match(/^ssh:\/\/(?:[^@/\s]+@)?([^/\s:]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (sshMatch) {
    return { host: sshMatch[1].toLowerCase(), owner: sshMatch[2], repo: sshMatch[3] };
  }
  return null;
}

function getRepoGithubSlug(repoDir: string): GithubRepoSlug | null {
  const r = execSyncSafe('git', ['remote', 'get-url', 'origin'], repoDir);
  if (!r.ok || !r.stdout.trim()) return null;
  return parseGithubRemoteSlug(r.stdout.trim());
}

function ghHostArgs(slug: GithubRepoSlug | null): string[] {
  if (!slug || !slug.host || slug.host === 'github.com') return [];
  return ['--hostname', slug.host];
}

let cachedGhLogin: { login: string; fetchedAt: number } | null = null;
let graphqlBackoffUntil = 0;

function isGraphqlRateLimitError(text: string): boolean {
  return /rate limit|graphql_rate_limit|secondary rate limit/i.test(text || '');
}

function markGraphqlRateLimited(): void {
  // Pause GraphQL attempts for 5 minutes and serve via REST (separate 5,000/hr quota)
  graphqlBackoffUntil = Date.now() + 5 * 60 * 1000;
}

async function getCachedGhLogin(repoDir: string, force = false): Promise<{ ok: boolean; login: string; error?: string }> {
  if (!force && cachedGhLogin && cachedGhLogin.login && Date.now() - cachedGhLogin.fetchedAt < 10 * 60 * 1000) {
    return { ok: true, login: cachedGhLogin.login };
  }
  // `gh api user` is a pure REST call (costs 1 REST point, 0 GraphQL points)
  const res = await execAsyncSafe('gh', ['api', 'user', '--jq', '.login'], repoDir);
  if (res.ok && res.stdout.trim()) {
    const login = res.stdout.trim();
    cachedGhLogin = { login, fetchedAt: Date.now() };
    return { ok: true, login };
  }
  if (cachedGhLogin?.login) {
    return { ok: true, login: cachedGhLogin.login };
  }
  return { ok: false, login: '', error: (res.stderr || res.stdout || '').trim() };
}

export async function loadRepoCircuitData(
  repos: DiscoveredRepo[],
  activeRepoDir: string | null,
  commitLimit = 50
): Promise<RepoCircuitPayload> {
  const activeRepo =
    repos.find((r) => activeRepoDir && path.resolve(r.dir) === path.resolve(activeRepoDir)) ||
    repos[0] ||
    null;

  if (!activeRepo) {
    return {
      repos,
      activeRepo: null,
      layout: { nodes: [], edges: [], laneCount: 1 },
      openPrCount: 0,
      assignedPrCount: 0,
      staleBranchCount: 0,
    };
  }

  const RECORD_SEP = '\x1e';
  const FIELD_SEP = '\x1f';
  const slug = getRepoGithubSlug(activeRepo.dir);

  const [logRes, restPrsRes, meRes] = await Promise.all([
    execAsyncSafe(
      'git',
      [
        'log',
        '--all',
        '--topo-order',
        `--max-count=${Math.max(10, Math.min(commitLimit, 120))}`,
        `--format=${RECORD_SEP}%H${FIELD_SEP}%h${FIELD_SEP}%P${FIELD_SEP}%s${FIELD_SEP}%an${FIELD_SEP}%cr${FIELD_SEP}%D`,
        '--name-status',
      ],
      activeRepo.dir
    ),
    // Pure REST endpoint (0 GraphQL points, 1 REST point) avoids burning GraphQL quota
    slug
      ? execAsyncSafe(
          'gh',
          ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls?state=all&per_page=50&sort=updated&direction=desc`],
          activeRepo.dir
        )
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    getCachedGhLogin(activeRepo.dir),
  ]);

  const headSha = execSyncSafe('git', ['rev-parse', 'HEAD'], activeRepo.dir).stdout.trim();
  const meLower = meRes.ok ? meRes.login.toLowerCase() : '';

  const prByBranch = new Map<string, CircuitPrBadge>();
  let openPrCount = 0;
  let assignedPrCount = 0;

  if (restPrsRes.ok && restPrsRes.stdout.trim()) {
    try {
      const items = JSON.parse(restPrsRes.stdout) as Array<{
        number: number;
        head?: { ref?: string };
        state?: string;
        merged_at?: string | null;
        draft?: boolean;
        title?: string;
        assignees?: Array<{ login?: string }>;
        requested_reviewers?: Array<{ login?: string }>;
      }>;
      for (const p of items) {
        const headRefName = p.head?.ref || '';
        if (!headRefName) continue;
        const normState: 'OPEN' | 'MERGED' | 'CLOSED' =
          String(p.state || '').toLowerCase() === 'open'
            ? 'OPEN'
            : p.merged_at
              ? 'MERGED'
              : 'CLOSED';
        const isDraft = Boolean(p.draft);
        if (normState === 'OPEN') {
          openPrCount++;
          const isAssigned =
            Boolean(meLower) &&
            !isDraft &&
            ((p.assignees || []).some((a) => a.login?.toLowerCase() === meLower) ||
              (p.requested_reviewers || []).some((r) => r.login?.toLowerCase() === meLower));
          if (isAssigned) assignedPrCount++;
        }
        const existing = prByBranch.get(headRefName);
        if (!existing || (normState === 'OPEN' && existing.state !== 'OPEN')) {
          prByBranch.set(headRefName, {
            number: p.number,
            state: normState,
            isDraft,
            title: p.title || '',
          });
        }
      }
    } catch {
      /* ignore invalid gh output */
    }
  }

  const commits: CircuitCommitInput[] = [];
  if (logRes.ok && logRes.stdout) {
    const chunks = logRes.stdout.split(RECORD_SEP).filter((c) => c.trim());
    for (const chunk of chunks) {
      const lines = chunk.split(/\r?\n/);
      const header = lines[0] || '';
      const [sha, shortSha, parentsRaw, subject, author, relativeDate, refsRaw] = header.split(FIELD_SEP);
      if (!sha) continue;

      const refs = (refsRaw || '')
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);

      const files: CommitFileSummary[] = [];
      for (let i = 1; i < lines.length; i++) {
        const ln = lines[i].trim();
        if (!ln) continue;
        const parts = ln.split('\t');
        if (parts.length < 2) continue;
        const status = mapGitStatusLetter(parts[0]);
        const filePath = parts.length >= 3 ? parts[2] : parts[1];
        const infra = detectInfrastructure(filePath);
        files.push({
          path: filePath,
          status,
          isInfrastructure: infra.isInfrastructure,
          infraCategory: infra.category,
        });
      }

      // Attach PR badge if any ref on this commit matches a PR head branch
      let pr: CircuitPrBadge | undefined;
      for (const r of refs) {
        const cleanRef = r.replace(/^HEAD\s*->\s*/, '').replace(/^origin\//, '').trim();
        if (prByBranch.has(cleanRef)) {
          pr = prByBranch.get(cleanRef);
          break;
        }
      }

      commits.push({
        sha: sha.trim(),
        shortSha: (shortSha || sha.slice(0, 7)).trim(),
        parents: (parentsRaw || '').trim().split(/\s+/).filter(Boolean),
        subject: subject || '(sin mensaje)',
        author: author || '',
        relativeDate: relativeDate || '',
        refs,
        isHead: sha.trim() === headSha,
        files,
        classification: classifyCommitFiles(files),
        pr,
      });
    }
  }

  return {
    repos,
    activeRepo,
    layout: buildCircuitGraphLayout(commits),
    openPrCount,
    assignedPrCount,
    staleBranchCount: activeRepo.staleBranchCount,
  };
}

function summarizeCiChecks(rollup: any): CiCheckSummary {
  if (typeof rollup === 'string') {
    const s = rollup.toUpperCase();
    if (s === 'SUCCESS') return 'SUCCESS';
    if (s === 'FAILURE' || s === 'ERROR') return 'FAILURE';
    if (s === 'PENDING' || s === 'EXPECTED') return 'PENDING';
    return 'NONE';
  }
  if (!Array.isArray(rollup) || rollup.length === 0) return 'NONE';
  let hasPending = false;
  for (const item of rollup) {
    const conclusion = String(item?.conclusion || item?.state || '').toUpperCase();
    const status = String(item?.status || '').toUpperCase();
    if (
      conclusion === 'FAILURE' ||
      conclusion === 'ERROR' ||
      conclusion === 'TIMED_OUT' ||
      conclusion === 'CANCELLED' ||
      conclusion === 'ACTION_REQUIRED'
    ) {
      return 'FAILURE';
    }
    if (
      status === 'IN_PROGRESS' ||
      status === 'QUEUED' ||
      status === 'PENDING' ||
      conclusion === 'PENDING' ||
      (!conclusion && status !== 'COMPLETED')
    ) {
      hasPending = true;
    }
  }
  return hasPending ? 'PENDING' : 'SUCCESS';
}

// 1-point GraphQL query (uses `commits { totalCount }` & `comments { totalCount }` instead of
// `gh pr list --json commits`, which requested commits(100)->authors(100) and burned ~3,150
// GraphQL points per repo!). Automatically falls back to pure REST (0 GraphQL points) whenever
// GraphQL is rate-limited.
export const PR_BOARD_GRAPHQL_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number
        title
        body
        headRefName
        baseRefName
        author { login }
        isDraft
        state
        reviewDecision
        mergeable
        additions
        deletions
        changedFiles
        updatedAt
        url
        commits { totalCount }
        comments { totalCount }
        assignees(first: 10) { nodes { login } }
        reviewRequests(first: 10) {
          nodes {
            requestedReviewer {
              ... on User { login }
              ... on Team { name }
            }
          }
        }
        lastCommit: commits(last: 1) {
          nodes {
            commit {
              statusCheckRollup { state }
            }
          }
        }
      }
    }
  }
}`;

// Lightweight fallback shapes (never requests `commits` nodes to stay far below GraphQL node/cost limits)
export const PR_BOARD_QUERY_ATTEMPTS: ReadonlyArray<{ limit: number; fields: string }> = [
  {
    limit: 30,
    fields:
      'number,title,body,headRefName,baseRefName,author,isDraft,state,reviewDecision,statusCheckRollup,mergeable,assignees,reviewRequests,additions,deletions,changedFiles,comments,updatedAt,url',
  },
  {
    limit: 50,
    fields:
      'number,title,body,headRefName,baseRefName,author,isDraft,state,reviewDecision,mergeable,assignees,reviewRequests,additions,deletions,changedFiles,updatedAt,url',
  },
];

export function mapRawPrToBoardCard(repo: Pick<DiscoveredRepo, 'name' | 'dir'>, p: any, meLower: string): PrBoardCard {
  const rawAssignees = Array.isArray(p.assignees) ? p.assignees : Array.isArray(p.assignees?.nodes) ? p.assignees.nodes : [];
  const rawReviewReqs = Array.isArray(p.reviewRequests)
    ? p.reviewRequests
    : Array.isArray(p.reviewRequests?.nodes)
      ? p.reviewRequests.nodes
      : [];
  const assignees = rawAssignees.map((a: any) => a?.login).filter(Boolean) as string[];
  const reviewers = rawReviewReqs
    .map((r: any) => r?.requestedReviewer?.login || r?.requestedReviewer?.name || r?.login || r?.name)
    .filter(Boolean) as string[];
  const isDraft = Boolean(p.isDraft);
  const assignedToMe =
    Boolean(meLower) &&
    !isDraft &&
    (assignees.some((a) => a.toLowerCase() === meLower) ||
      reviewers.some((r) => r.toLowerCase() === meLower));

  let column: PrBoardColumnId;
  if (isDraft) {
    column = 'drafts';
  } else if (assignedToMe) {
    column = 'assigned';
  } else if (
    reviewers.length > 0 ||
    p.reviewDecision === 'REVIEW_REQUIRED' ||
    p.reviewDecision === 'APPROVED'
  ) {
    column = 'in_review';
  } else {
    column = 'in_progress';
  }

  const rollupState =
    p.statusCheckRollup ??
    p.lastCommit?.nodes?.[0]?.commit?.statusCheckRollup?.state ??
    null;

  return {
    repoName: repo.name,
    repoDir: repo.dir,
    number: Number(p.number),
    title: String(p.title || ''),
    body: String(p.body || ''),
    headRefName: String(p.headRefName || ''),
    baseRefName: String(p.baseRefName || 'main'),
    author: String(p.author?.login || 'desconocido'),
    isDraft,
    state: (p.state || 'OPEN') as 'OPEN' | 'MERGED' | 'CLOSED',
    reviewDecision: String(p.reviewDecision || ''),
    ciStatus: summarizeCiChecks(rollupState),
    mergeable: (p.mergeable === 'CONFLICTING' || p.mergeable === 'MERGEABLE' ? p.mergeable : 'UNKNOWN') as
      | 'CONFLICTING'
      | 'MERGEABLE'
      | 'UNKNOWN',
    assignees,
    reviewers,
    additions: Number(p.additions || 0),
    deletions: Number(p.deletions || 0),
    changedFiles: Number(p.changedFiles || 0),
    commitsCount: Array.isArray(p.commits) ? p.commits.length : Number(p.commits?.totalCount || 0),
    commentsCount: Array.isArray(p.comments) ? p.comments.length : Number(p.comments?.totalCount || 0),
    updatedAt: String(p.updatedAt || ''),
    url: String(p.url || ''),
    column,
    assignedToMe,
  };
}

export function mapRestPrToBoardCard(repo: Pick<DiscoveredRepo, 'name' | 'dir'>, p: any, meLower: string): PrBoardCard {
  const assignees = (p.assignees || []).map((a: any) => a?.login).filter(Boolean) as string[];
  const reviewers = [
    ...(p.requested_reviewers || []).map((r: any) => r?.login),
    ...(p.requested_teams || []).map((t: any) => t?.name),
  ].filter(Boolean) as string[];
  return mapRawPrToBoardCard(
    repo,
    {
      number: p.number,
      title: p.title,
      body: p.body || '',
      headRefName: p.head?.ref || '',
      baseRefName: p.base?.ref || 'main',
      author: { login: p.user?.login || 'desconocido' },
      isDraft: Boolean(p.draft),
      state: String(p.state || 'open').toUpperCase(),
      reviewDecision: '',
      statusCheckRollup: null,
      mergeable: 'UNKNOWN',
      assignees: assignees.map((login) => ({ login })),
      reviewRequests: reviewers.map((login) => ({ login })),
      additions: Number(p.additions || 0),
      deletions: Number(p.deletions || 0),
      changedFiles: Number(p.changed_files || 0),
      commits: { totalCount: Number(p.commits || 0) },
      comments: { totalCount: Number(p.comments || 0) + Number(p.review_comments || 0) },
      updatedAt: p.updated_at || '',
      url: p.html_url || '',
    },
    meLower
  );
}

function isIgnorableNonGithubRepoError(stderr: string): boolean {
  const s = (stderr || '').toLowerCase();
  return (
    s.includes('none of the git remotes') ||
    s.includes('not a git repository') ||
    s.includes('no git remotes')
  );
}

async function fetchOpenPrsViaRest(
  repo: DiscoveredRepo,
  slug: GithubRepoSlug,
  meLower: string
): Promise<{ ok: boolean; cards: PrBoardCard[]; error?: string }> {
  const res = await execAsyncSafe(
    'gh',
    ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls?state=open&per_page=50&sort=updated&direction=desc`],
    repo.dir
  );
  if (!res.ok) {
    return { ok: false, cards: [], error: (res.stderr || res.stdout || '').trim() };
  }
  try {
    const items = JSON.parse(res.stdout || '[]') as any[];
    return { ok: true, cards: items.map((p) => mapRestPrToBoardCard(repo, p, meLower)) };
  } catch (err: any) {
    return { ok: false, cards: [], error: String(err?.message || 'JSON inválido de GitHub REST') };
  }
}

export interface GithubApiQuotaBucket {
  limit: number;
  remaining: number;
  used: number;
  resetAt: number; // epoch ms
}

export interface GithubRateLimitInfo {
  blocked: boolean;
  degradedToRest: boolean;
  resource: 'graphql' | 'rest' | 'both';
  resetAt: number; // epoch ms
  reason: string;
  core: GithubApiQuotaBucket | null;
  graphql: GithubApiQuotaBucket | null;
}

export interface PrBoardPayload {
  me: string;
  cards: PrBoardCard[];
  repos: DiscoveredRepo[];
  error?: string;
  rateLimit?: GithubRateLimitInfo;
}

function parseQuotaBucket(raw: any): GithubApiQuotaBucket | null {
  if (!raw || typeof raw !== 'object') return null;
  const limit = Number(raw.limit);
  const remaining = Number(raw.remaining);
  const used = Number(raw.used ?? (Number.isFinite(limit) && Number.isFinite(remaining) ? limit - remaining : 0));
  const resetSec = Number(raw.reset);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining)) return null;
  return {
    limit,
    remaining: Math.max(0, remaining),
    used: Math.max(0, Number.isFinite(used) ? used : 0),
    resetAt: Number.isFinite(resetSec) && resetSec > 0 ? resetSec * 1000 : Date.now() + 15 * 60 * 1000,
  };
}

/**
 * Calls GitHub's free `/rate_limit` REST endpoint (0 quota cost, works even when remaining === 0).
 */
export async function fetchGithubRateLimitStatus(
  repoDir: string,
  slug: GithubRepoSlug | null = null
): Promise<{ core: GithubApiQuotaBucket | null; graphql: GithubApiQuotaBucket | null }> {
  const res = await execAsyncSafe('gh', ['api', ...ghHostArgs(slug), 'rate_limit'], repoDir, 8000);
  if (!res.ok || !res.stdout.trim()) return { core: null, graphql: null };
  try {
    const parsed = JSON.parse(res.stdout);
    const core = parseQuotaBucket(parsed?.resources?.core);
    const graphql = parseQuotaBucket(parsed?.resources?.graphql);
    if (graphql && graphql.remaining === 0 && graphql.resetAt > Date.now()) {
      graphqlBackoffUntil = graphql.resetAt;
    } else if (graphql && graphql.remaining > 10) {
      graphqlBackoffUntil = 0;
    }
    return { core, graphql };
  } catch {
    return { core: null, graphql: null };
  }
}

export function buildRateLimitInfo(opts: {
  blocked: boolean;
  graphqlLimited: boolean;
  restLimited: boolean;
  core: GithubApiQuotaBucket | null;
  graphql: GithubApiQuotaBucket | null;
}): GithubRateLimitInfo {
  const coreEmpty = opts.restLimited || (opts.core !== null && opts.core.remaining === 0);
  const gqlEmpty = opts.graphqlLimited || (opts.graphql !== null && opts.graphql.remaining === 0);
  const resource: 'graphql' | 'rest' | 'both' =
    coreEmpty && gqlEmpty ? 'both' : coreEmpty ? 'rest' : 'graphql';

  const now = Date.now();
  const candidates: number[] = [];
  if (opts.blocked) {
    if (coreEmpty && opts.core?.resetAt) candidates.push(opts.core.resetAt);
    if (gqlEmpty && opts.graphql?.resetAt) candidates.push(opts.graphql.resetAt);
    // Earliest bucket that recovers unblocks the board
    candidates.sort((a, b) => a - b);
  } else if (opts.graphql?.resetAt) {
    candidates.push(opts.graphql.resetAt);
  }
  const resetAt = candidates.find((t) => t > now) || candidates[0] || now + 15 * 60 * 1000;

  let reason: string;
  if (opts.blocked) {
    if (resource === 'both') {
      reason =
        'Se agotaron temporalmente tanto los puntos de GitHub GraphQL como los de la API REST para tu cuenta. GitHub reinicia automáticamente la cuota cada hora.';
    } else if (resource === 'rest') {
      reason =
        'Se agotó temporalmente la cuota de la API REST de GitHub (5,000 peticiones/hora) para tu cuenta. GitHub bloqueará las consultas hasta el reinicio de la ventana.';
    } else {
      reason =
        'Se agotó temporalmente la cuota de GitHub GraphQL (5,000 puntos/hora) para tu cuenta. GitHub reinicia automáticamente los puntos al finalizar la ventana actual.';
    }
  } else {
    reason =
      'Tu cuota de GitHub GraphQL llegó a 0, por lo que Repos DX cambió automáticamente al modo REST de respaldo para que puedas seguir viendo tus PRs sin interrupciones.';
  }

  return {
    blocked: opts.blocked,
    degradedToRest: !opts.blocked && gqlEmpty,
    resource,
    resetAt,
    reason,
    core: opts.core,
    graphql: opts.graphql,
  };
}

export async function loadPrBoardData(
  repos: DiscoveredRepo[],
  opts: { force?: boolean } = {}
): Promise<PrBoardPayload> {
  if (repos.length === 0) return { me: '', cards: [], repos: [] };

  const force = Boolean(opts.force);
  if (force && Date.now() < graphqlBackoffUntil) {
    // Re-check free /rate_limit endpoint so manual refresh recovers immediately once quota resets
    const first = getRepoGithubSlug(repos[0].dir);
    await fetchGithubRateLimitStatus(repos[0].dir, first);
  }

  const meRes = await getCachedGhLogin(repos[0].dir, force);
  const me = meRes.ok ? meRes.login : '';
  const meLower = me.toLowerCase();
  const repoErrors: string[] = [];
  let graphqlHitRateLimit = Date.now() < graphqlBackoffUntil;
  let restHitRateLimit = Boolean(!meRes.ok && isGraphqlRateLimitError(meRes.error || ''));
  let firstSlug: GithubRepoSlug | null = null;

  const perRepo = await Promise.all(
    repos.map(async (repo): Promise<PrBoardCard[]> => {
      const slug = getRepoGithubSlug(repo.dir);
      if (!slug) return [];
      if (!firstSlug) firstSlug = slug;

      // 1. Primary path: 1-point GraphQL query (unless GraphQL is currently in rate-limit backoff)
      if (Date.now() >= graphqlBackoffUntil) {
        const gqlRes = await execAsyncSafe(
          'gh',
          [
            'api',
            ...ghHostArgs(slug),
            'graphql',
            '-f',
            `query=${PR_BOARD_GRAPHQL_QUERY}`,
            '-F',
            `owner=${slug.owner}`,
            '-F',
            `repo=${slug.repo}`,
          ],
          repo.dir
        );
        if (gqlRes.ok && gqlRes.stdout.trim()) {
          try {
            const parsed = JSON.parse(gqlRes.stdout);
            const nodes = parsed?.data?.repository?.pullRequests?.nodes;
            if (Array.isArray(nodes)) {
              return nodes.map((p: any) => mapRawPrToBoardCard(repo, p, meLower));
            }
          } catch {
            /* fall through to REST */
          }
        } else {
          const gqlErr = (gqlRes.stderr || gqlRes.stdout || '').trim();
          if (isGraphqlRateLimitError(gqlErr)) {
            graphqlHitRateLimit = true;
            markGraphqlRateLimited();
          } else if (/\b(ENOENT|not logged into|auth login|could not resolve host)\b/i.test(gqlErr)) {
            repoErrors.push(`${repo.name}: ${gqlErr.split(/\r?\n/)[0]}`);
            return [];
          }
        }
      }

      // 2. Pure REST fallback (0 GraphQL points, 1 REST point out of 5,000/hr)
      const restRes = await fetchOpenPrsViaRest(repo, slug, meLower);
      if (restRes.ok) {
        return restRes.cards;
      }
      if (restRes.error) {
        if (isGraphqlRateLimitError(restRes.error)) {
          restHitRateLimit = true;
        }
        if (!isIgnorableNonGithubRepoError(restRes.error)) {
          repoErrors.push(`${repo.name}: ${restRes.error.split(/\r?\n/)[0]}`);
        }
      }
      return [];
    })
  );

  const cards = perRepo.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  let rateLimit: GithubRateLimitInfo | undefined;
  if (graphqlHitRateLimit || restHitRateLimit) {
    const quota = await fetchGithubRateLimitStatus(repos[0].dir, firstSlug);
    const blocked = restHitRateLimit && cards.length === 0;
    const stillLimited =
      blocked ||
      graphqlHitRateLimit ||
      (quota.graphql !== null && quota.graphql.remaining === 0) ||
      (quota.core !== null && quota.core.remaining === 0);
    if (stillLimited) {
      rateLimit = buildRateLimitInfo({
        blocked,
        graphqlLimited: graphqlHitRateLimit,
        restLimited: restHitRateLimit,
        core: quota.core,
        graphql: quota.graphql,
      });
    }
  }

  let error: string | undefined;
  if (!rateLimit?.blocked) {
    if (!meRes.ok && cards.length === 0) {
      const raw = (meRes.error || '').split(/\r?\n/)[0];
      error = raw
        ? `GitHub CLI (gh): ${raw}`
        : 'No se pudo consultar GitHub CLI (verifica "gh auth status").';
    } else if (repoErrors.length > 0 && cards.length === 0) {
      error = repoErrors[0];
    }
  }
  return {
    me,
    cards,
    repos,
    ...(error ? { error } : {}),
    ...(rateLimit ? { rateLimit } : {}),
  };
}

function splitDiffByFile(fullDiff: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!fullDiff) return map;
  const parts = fullDiff.split(/^diff --git /m);
  for (const part of parts) {
    if (!part.trim()) continue;
    const fullSection = `diff --git ${part}`;
    const header = fullSection.split(/\r?\n/, 1)[0] || '';
    const m = header.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (m) {
      map.set(m[2].trim(), fullSection);
    }
  }
  return map;
}

function readGitFileAtRef(repoDir: string, ref: string, filePath: string): string {
  if (!ref || !filePath) return '';
  const r = execSyncSafe('git', ['show', `${ref}:${filePath}`], repoDir);
  return r.ok ? r.stdout : '';
}

function reconstructContentFromPatch(rawPatch: string, side: 'new' | 'old'): string {
  const lines: string[] = [];
  for (const ln of rawPatch.split(/\r?\n/)) {
    if (ln.startsWith('diff --git') || ln.startsWith('index ') || ln.startsWith('---') || ln.startsWith('+++') || ln.startsWith('@@') || ln.startsWith('\\ No newline')) {
      continue;
    }
    if (side === 'new') {
      if (ln.startsWith('+')) lines.push(ln.slice(1));
      else if (!ln.startsWith('-')) lines.push(ln.startsWith(' ') ? ln.slice(1) : ln);
    } else {
      if (ln.startsWith('-')) lines.push(ln.slice(1));
      else if (!ln.startsWith('+')) lines.push(ln.startsWith(' ') ? ln.slice(1) : ln);
    }
  }
  return lines.join('\n');
}

export async function loadPrDetailData(
  card: PrBoardCard,
  selectedCommitSha: string | null = null
): Promise<PrDetailPayload> {
  const repoDir = card.repoDir;

  // Ensure refs are fetched so we can inspect full files cleanly offline in git
  await execAsyncSafe(
    'git',
    ['fetch', 'origin', card.baseRefName, card.headRefName],
    repoDir,
    12000
  );

  const slug = getRepoGithubSlug(repoDir);
  const oldRef = selectedCommitSha ? `${selectedCommitSha}^` : `origin/${card.baseRefName}`;
  const newRef = selectedCommitSha || `origin/${card.headRefName}`;

  // Use local git diff (0 GitHub API points!) and pure REST endpoints (0 GraphQL points!)
  const [prRestRes, commitsRestRes, filesRestRes, commentsRestRes, reviewsRestRes, fullPrDiffRes] = await Promise.all([
    slug
      ? execAsyncSafe('gh', ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls/${card.number}`], repoDir)
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    slug
      ? execAsyncSafe('gh', ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls/${card.number}/commits?per_page=100`], repoDir)
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    slug
      ? execAsyncSafe('gh', ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls/${card.number}/files?per_page=100`], repoDir)
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    slug
      ? execAsyncSafe('gh', ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/issues/${card.number}/comments?per_page=50`], repoDir)
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    slug
      ? execAsyncSafe('gh', ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls/${card.number}/reviews?per_page=50`], repoDir)
      : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
    selectedCommitSha
      ? execAsyncSafe('git', ['show', '--format=', '--unified=4', selectedCommitSha], repoDir)
      : execAsyncSafe('git', ['diff', '--unified=4', `${oldRef}...${newRef}`], repoDir),
  ]);

  const commits: PrCommitSummary[] = [];
  const comments: PrCommentItem[] = [];
  let prFileMeta: Array<{ path: string; additions?: number; deletions?: number }> = [];

  if (prRestRes.ok && prRestRes.stdout.trim()) {
    try {
      const prData = JSON.parse(prRestRes.stdout);
      if (typeof prData.body === 'string') card.body = prData.body;
      if (typeof prData.additions === 'number') card.additions = prData.additions;
      if (typeof prData.deletions === 'number') card.deletions = prData.deletions;
      if (typeof prData.changed_files === 'number') card.changedFiles = prData.changed_files;
      if (typeof prData.commits === 'number') card.commitsCount = prData.commits;
    } catch {
      /* ignore */
    }
  }

  if (filesRestRes.ok && filesRestRes.stdout.trim()) {
    try {
      const rawFiles = JSON.parse(filesRestRes.stdout) as any[];
      if (Array.isArray(rawFiles)) {
        prFileMeta = rawFiles.map((f) => ({
          path: String(f.filename || ''),
          additions: Number(f.additions || 0),
          deletions: Number(f.deletions || 0),
        })).filter((f) => f.path);
      }
    } catch {
      /* ignore */
    }
  }

  if (commentsRestRes.ok && commentsRestRes.stdout.trim()) {
    try {
      const rawComments = JSON.parse(commentsRestRes.stdout) as any[];
      if (Array.isArray(rawComments)) {
        for (const c of rawComments) {
          if (!c?.body) continue;
          comments.push({
            author: c.user?.login || 'usuario',
            body: c.body,
            createdAt: c.created_at || '',
            kind: 'comment',
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (reviewsRestRes.ok && reviewsRestRes.stdout.trim()) {
    try {
      const rawReviews = JSON.parse(reviewsRestRes.stdout) as any[];
      if (Array.isArray(rawReviews)) {
        for (const r of rawReviews) {
          if (!r?.body && !r?.state) continue;
          comments.push({
            author: r.user?.login || 'revisor',
            body: r.body || `(Estado: ${r.state})`,
            createdAt: r.submitted_at || '',
            kind: 'review',
            state: r.state,
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (commitsRestRes.ok && commitsRestRes.stdout.trim()) {
    try {
      const rawCommits = JSON.parse(commitsRestRes.stdout) as any[];
      if (Array.isArray(rawCommits)) {
        for (const c of rawCommits) {
          const sha = String(c.sha || '');
          const stRes = sha
            ? execSyncSafe('git', ['diff-tree', '--no-commit-id', '--name-status', '-r', sha], repoDir)
            : { ok: false, stdout: '' };
          const cFiles: CommitFileSummary[] = [];
          if (stRes.ok && stRes.stdout.trim()) {
            for (const ln of stRes.stdout.split(/\r?\n/)) {
              const parts = ln.trim().split('\t');
              if (parts.length < 2) continue;
              const status = mapGitStatusLetter(parts[0]);
              const fp = parts.length >= 3 ? parts[2] : parts[1];
              const infra = detectInfrastructure(fp);
              cFiles.push({ path: fp, status, isInfrastructure: infra.isInfrastructure, infraCategory: infra.category });
            }
          }
          const headline = String(c.commit?.message || '').split(/\r?\n/)[0] || '(sin mensaje)';
          commits.push({
            sha,
            shortSha: sha.slice(0, 7),
            messageHeadline: headline,
            author: String(c.author?.login || c.commit?.author?.name || card.author),
            committedDate: String(c.commit?.committer?.date || ''),
            files: cFiles,
            classification: classifyCommitFiles(cFiles),
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  // Parse diffs and classify each file with our Smart Diff Analyzer
  const patchByFile = splitDiffByFile(fullPrDiffRes.stdout);

  const statusMap = new Map<string, { status: 'added' | 'deleted' | 'modified' | 'renamed'; prev?: string }>();
  const statusCmdArgs = selectedCommitSha
    ? ['diff-tree', '--no-commit-id', '--name-status', '-r', selectedCommitSha]
    : ['diff', '--name-status', `${oldRef}...${newRef}`];
  const stRes = execSyncSafe('git', statusCmdArgs, repoDir);
  if (stRes.ok) {
    for (const ln of stRes.stdout.split(/\r?\n/)) {
      const parts = ln.trim().split('\t');
      if (parts.length < 2) continue;
      const st = mapGitStatusLetter(parts[0]);
      if (parts.length >= 3) {
        statusMap.set(parts[2], { status: st, prev: parts[1] });
      } else {
        statusMap.set(parts[1], { status: st });
      }
    }
  }

  const allPaths = new Set<string>([
    ...statusMap.keys(),
    ...patchByFile.keys(),
    ...(selectedCommitSha ? [] : prFileMeta.map((f) => f.path)),
  ]);

  const files: SmartFileAnalysis[] = [];
  for (const fp of [...allPaths].sort((a, b) => a.localeCompare(b))) {
    const rawPatch = patchByFile.get(fp) || '';
    let stInfo = statusMap.get(fp);
    if (!stInfo) {
      if (rawPatch.includes('new file mode')) stInfo = { status: 'added' };
      else if (rawPatch.includes('deleted file mode')) stInfo = { status: 'deleted' };
      else stInfo = { status: 'modified' };
    }

    const oldContent =
      stInfo.status === 'added'
        ? ''
        : readGitFileAtRef(repoDir, oldRef, stInfo.prev || fp) || reconstructContentFromPatch(rawPatch, 'old');
    const newContent =
      stInfo.status === 'deleted'
        ? ''
        : readGitFileAtRef(repoDir, newRef, fp) || reconstructContentFromPatch(rawPatch, 'new');

    const meta = !selectedCommitSha ? prFileMeta.find((f) => f.path === fp) : undefined;
    const analysis = analyzeFileDiff({
      filePath: fp,
      status: stInfo.status,
      previousPath: stInfo.prev,
      rawPatch,
      oldContent,
      newContent,
      additions: meta?.additions,
      deletions: meta?.deletions,
    });
    if (stInfo.status === 'deleted' || stInfo.status === 'renamed') {
      const targetCheck = stInfo.status === 'renamed' ? stInfo.prev || fp : fp;
      analysis.brokenRefs = findBrokenReferencesForFile(repoDir, targetCheck);
    }
    files.push(analysis);
  }

  const headSha =
    selectedCommitSha ||
    commits[commits.length - 1]?.sha ||
    execSyncSafe('git', ['rev-parse', `origin/${card.headRefName}`], repoDir).stdout.trim() ||
    '';

  return {
    card,
    headSha,
    commits,
    files,
    comments,
    selectedCommitSha,
  };
}

export async function checkoutBranchInRepo(repoDir: string, branch: string): Promise<{ ok: boolean; message: string }> {
  const clean = branch.replace(/^origin\//, '').trim();
  const hasLocal = execSyncSafe('git', ['show-ref', '--verify', '--quiet', `refs/heads/${clean}`], repoDir).ok;
  const args = hasLocal ? ['checkout', clean] : ['checkout', '--track', `origin/${clean}`];
  const res = await execAsyncSafe('git', args, repoDir);
  return {
    ok: res.ok,
    message: res.ok ? `Cambiado a rama "${clean}".` : (res.stderr || res.stdout || 'Error en checkout').trim(),
  };
}

export async function cherryPickCommitInRepo(repoDir: string, sha: string): Promise<{ ok: boolean; message: string }> {
  const res = await execAsyncSafe('git', ['cherry-pick', sha], repoDir);
  return {
    ok: res.ok,
    message: res.ok
      ? `Cherry-pick de ${sha.slice(0, 7)} aplicado correctamente.`
      : (res.stderr || res.stdout || 'Conflictos o error en cherry-pick').trim(),
  };
}

export async function postPrComment(repoDir: string, prNumber: number, body: string): Promise<{ ok: boolean; message: string }> {
  const slug = getRepoGithubSlug(repoDir);
  if (slug) {
    const restRes = await execAsyncSafe(
      'gh',
      ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/issues/${prNumber}/comments`, '-X', 'POST', '-f', `body=${body}`],
      repoDir
    );
    if (restRes.ok) {
      return { ok: true, message: `Comentario publicado en PR #${prNumber}.` };
    }
  }
  const res = await execAsyncSafe('gh', ['pr', 'comment', String(prNumber), '--body', body], repoDir);
  return {
    ok: res.ok,
    message: res.ok ? `Comentario publicado en PR #${prNumber}.` : (res.stderr || res.stdout || 'Error al comentar').trim(),
  };
}

/**
 * Posts a line-anchored GitHub Pull Request review comment via `gh api` (pure REST, no GraphQL placeholder lookup).
 * Falls back gracefully to a general PR comment if GitHub rejects the diff line position.
 */
export async function postInlinePrComment(
  repoDir: string,
  prNumber: number,
  commitSha: string,
  filePath: string,
  line: number,
  body: string
): Promise<{ ok: boolean; inline: boolean; message: string }> {
  if (commitSha && filePath && line > 0) {
    const slug = getRepoGithubSlug(repoDir);
    const endpoint = slug ? `repos/${slug.owner}/${slug.repo}/pulls/${prNumber}/comments` : `repos/{owner}/{repo}/pulls/${prNumber}/comments`;
    const res = await execAsyncSafe(
      'gh',
      [
        'api',
        ...ghHostArgs(slug),
        endpoint,
        '-X',
        'POST',
        '-f',
        `body=${body}`,
        '-f',
        `commit_id=${commitSha}`,
        '-f',
        `path=${filePath}`,
        '-F',
        `line=${line}`,
        '-f',
        'side=RIGHT',
      ],
      repoDir
    );
    if (res.ok) {
      return {
        ok: true,
        inline: true,
        message: `Comentario publicado en ${path.basename(filePath)}:${line} (PR #${prNumber}).`,
      };
    }
  }
  const fallbackBody = `**${filePath}:${line}**\n\n${body}`;
  const fb = await postPrComment(repoDir, prNumber, fallbackBody);
  return { ok: fb.ok, inline: false, message: fb.message };
}

/**
 * Submits a batch of queued inline review comments as a single GitHub PR Review.
 */
export async function submitPendingPrReview(
  repoDir: string,
  prNumber: number,
  event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES',
  summary: string,
  comments: PendingInlineComment[]
): Promise<{ ok: boolean; message: string }> {
  const payload = JSON.stringify({
    body: summary || (event === 'APPROVE' ? 'Aprobado desde repos VS Code.' : 'Revisión enviada desde repos VS Code.'),
    event,
    comments: comments.map((c) => ({
      path: c.path,
      line: c.line,
      side: 'RIGHT',
      body: c.body,
    })),
  });

  const slug = getRepoGithubSlug(repoDir);
  const endpoint = slug ? `repos/${slug.owner}/${slug.repo}/pulls/${prNumber}/reviews` : `repos/{owner}/{repo}/pulls/${prNumber}/reviews`;

  const res = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
    const child = execFile(
      'gh',
      ['api', ...ghHostArgs(slug), endpoint, '-X', 'POST', '--input', '-'],
      {
        cwd: repoDir,
        encoding: 'utf8',
        windowsHide: true,
        env: buildChildEnv(),
      },
      (err, stdout, stderr) => {
        if (err) resolve({ ok: false, stdout: stdout || '', stderr: stderr || err.message || '' });
        else resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
      }
    );
    child.stdin?.write(payload);
    child.stdin?.end();
  });

  if (res.ok) {
    return {
      ok: true,
      message: `Revisión (${event}) enviada con ${comments.length} comentario(s) en PR #${prNumber}.`,
    };
  }
  return {
    ok: false,
    message: (res.stderr || res.stdout || 'No se pudo enviar la revisión en bloque').trim(),
  };
}

export interface RepoBranchMeta {
  repoDir: string;
  repoName: string;
  currentBranch: string;
  branches: string[];
  remoteBranches: string[];
  commitSeparator: string;
  hasStagedChanges: boolean;
  dirtyCount: number;
}

export interface CreateBranchWithPrInput {
  repoDir: string;
  branch: string;
  baseBranch?: string;
  prTitle?: string;
  prBody?: string;
  commitMessage?: string;
}

export interface CreateBranchWithPrResult {
  ok: boolean;
  message: string;
  branch?: string;
  base?: string;
  prNumber?: number;
  prUrl?: string;
  prWarning?: string;
}

function readCommitSeparatorForRepo(repoDir: string): string {
  let dir = path.resolve(repoDir);
  for (let i = 0; i < 4; i++) {
    const cfgFile = path.join(dir, 'repos.config.json');
    if (fs.existsSync(cfgFile)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        if (typeof cfg?.commit?.separator === 'string' && cfg.commit.separator.trim()) {
          return cfg.commit.separator.trim();
        }
      } catch {
        /* ignore */
      }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '/';
}

export function inspectRepoBranchesForCreate(repoDir: string): RepoBranchMeta {
  const absDir = path.resolve(repoDir);
  const curRes = execSyncSafe('git', ['branch', '--show-current'], absDir);
  const currentBranch = curRes.ok ? curRes.stdout.trim() : '';

  const localRes = execSyncSafe('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], absDir);
  const rawLocals = localRes.ok
    ? localRes.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  if (currentBranch && !rawLocals.includes(currentBranch)) rawLocals.unshift(currentBranch);

  const priority = new Map<string, number>([
    [currentBranch, 0],
    ['main', 1],
    ['master', 2],
    ['develop', 3],
    ['dev', 4],
  ]);
  const branches = [...new Set(rawLocals)].sort((a, b) => {
    const pa = priority.has(a) ? priority.get(a)! : 99;
    const pb = priority.has(b) ? priority.get(b)! : 99;
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });

  const remRes = execSyncSafe('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], absDir);
  const remoteBranches = remRes.ok
    ? remRes.stdout
        .split(/\r?\n/)
        .map((s) => s.trim().replace(/^origin\//, ''))
        .filter((s) => s && s !== 'HEAD' && s !== 'origin')
    : [];

  const stagedRes = execSyncSafe('git', ['diff', '--cached', '--quiet'], absDir);
  const hasStagedChanges = !stagedRes.ok;
  const stRes = execSyncSafe('git', ['status', '--porcelain'], absDir);
  const dirtyCount = stRes.ok ? stRes.stdout.split(/\r?\n/).filter((l) => l.trim()).length : 0;

  return {
    repoDir: absDir,
    repoName: path.basename(absDir),
    currentBranch,
    branches,
    remoteBranches,
    commitSeparator: readCommitSeparatorForRepo(absDir),
    hasStagedChanges,
    dirtyCount,
  };
}

export function buildCreateBranchArgs(input: CreateBranchWithPrInput): string[] {
  const args = ['new', 'branch', input.branch.trim(), '--non-interactive', '--json'];
  if (input.baseBranch && input.baseBranch.trim()) {
    args.push('--base', input.baseBranch.trim());
  }
  if (input.prTitle && input.prTitle.trim()) {
    args.push('--title', input.prTitle.trim());
  }
  if (input.prBody && input.prBody.trim()) {
    args.push('--body', input.prBody.trim());
  }
  if (input.commitMessage && input.commitMessage.trim()) {
    args.push('--message', input.commitMessage.trim());
  }
  return args;
}

export async function createBranchWithPrViaRepos(
  cliPath: string,
  input: CreateBranchWithPrInput
): Promise<CreateBranchWithPrResult> {
  const branch = String(input.branch || '').trim();
  if (!branch) {
    return { ok: false, message: 'Debes indicar un nombre para la nueva rama.' };
  }
  const refCheck = execSyncSafe('git', ['check-ref-format', '--branch', branch], input.repoDir);
  if (!refCheck.ok) {
    return { ok: false, message: `"${branch}" no es un nombre de rama Git válido.` };
  }

  const args = buildCreateBranchArgs({ ...input, branch });
  const res = await execAsyncSafe(cliPath || 'repos', args, input.repoDir, 45000);

  const parseJsonLoose = (raw: string): any => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      const idx = trimmed.indexOf('{');
      if (idx >= 0) {
        try {
          return JSON.parse(trimmed.slice(idx));
        } catch {
          return null;
        }
      }
      return null;
    }
  };

  const createDraftPrViaRest = async (
    base: string,
    title: string,
    body: string
  ): Promise<{ ok: boolean; prNumber?: number; prUrl?: string; error?: string }> => {
    const slug = getRepoGithubSlug(input.repoDir);
    if (!slug) return { ok: false, error: 'No se pudo determinar owner/repo desde origin.' };
    const payload = JSON.stringify({ title, head: branch, base, body, draft: true });
    const restRes = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
      const child = execFile(
        'gh',
        ['api', ...ghHostArgs(slug), `repos/${slug.owner}/${slug.repo}/pulls`, '-X', 'POST', '--input', '-'],
        {
          cwd: input.repoDir,
          encoding: 'utf8',
          windowsHide: true,
          env: buildChildEnv(),
        },
        (err, stdout, stderr) => {
          if (err) resolve({ ok: false, stdout: stdout || '', stderr: stderr || err.message || '' });
          else resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
        }
      );
      child.stdin?.write(payload);
      child.stdin?.end();
    });
    if (!restRes.ok) {
      return { ok: false, error: (restRes.stderr || restRes.stdout || 'Error en REST POST /pulls').trim() };
    }
    try {
      const created = JSON.parse(restRes.stdout);
      return {
        ok: true,
        prNumber: typeof created?.number === 'number' ? created.number : undefined,
        prUrl: typeof created?.html_url === 'string' ? created.html_url : undefined,
      };
    } catch {
      return { ok: true };
    }
  };

  if (res.ok) {
    const parsed = parseJsonLoose(res.stdout);
    const data = parsed?.data || {};
    let prNumber = typeof data?.pr?.id === 'number' ? data.pr.id : undefined;
    let prUrl = typeof data?.pr?.url === 'string' ? data.pr.url : undefined;
    let prWarning = typeof data?.prWarning === 'string' ? data.prWarning : undefined;
    const base = String(data?.base || input.baseBranch || 'main');

    // If `gh pr create` hit GraphQL rate limit, create the Draft PR via pure REST (0 GraphQL points!)
    if (!prNumber && prWarning && isGraphqlRateLimitError(prWarning)) {
      markGraphqlRateLimited();
      const restPr = await createDraftPrViaRest(base, input.prTitle?.trim() || branch, input.prBody?.trim() || '');
      if (restPr.ok) {
        prNumber = restPr.prNumber;
        prUrl = restPr.prUrl;
        prWarning = undefined;
      }
    }

    const msg = prNumber
      ? `Rama "${branch}" creada desde "${base}" y PR #${prNumber} borrador abierto.`
      : prWarning
        ? `Rama "${branch}" creada, con aviso al crear PR: ${prWarning}`
        : `Rama "${branch}" creada y PR borrador abierto.`;
    return { ok: true, message: msg, branch, base, prNumber, prUrl, prWarning };
  }

  // Fallback directly via git + gh only if the `repos` binary itself is not installed (ENOENT)
  const combinedErr = `${res.stderr || ''}\n${res.stdout || ''}`.trim();
  if (/\bENOENT\b|not recognized|command not found/i.test(combinedErr)) {
    const meta = inspectRepoBranchesForCreate(input.repoDir);
    const base = (input.baseBranch || meta.currentBranch || 'main').trim();
    if (meta.hasStagedChanges) {
      return {
        ok: false,
        message: 'Hay cambios en stage (git add). Haz commit o quítalos antes de crear la rama.',
      };
    }
    const ckArgs = base && base !== meta.currentBranch ? ['checkout', '-b', branch, base] : ['checkout', '-b', branch];
    const ck = await execAsyncSafe('git', ckArgs, input.repoDir);
    if (!ck.ok) return { ok: false, message: (ck.stderr || ck.stdout || 'Fallo git checkout -b').trim() };

    const commitMsg = input.commitMessage?.trim() || `chore${meta.commitSeparator}init ${branch}`;
    const cm = await execAsyncSafe('git', ['commit', '--allow-empty', '-m', commitMsg], input.repoDir);
    if (!cm.ok) return { ok: false, message: (cm.stderr || cm.stdout || 'Fallo commit inicial vacío').trim() };

    const ps = await execAsyncSafe('git', ['push', '-u', 'origin', branch], input.repoDir, 30000);
    if (!ps.ok) return { ok: false, message: (ps.stderr || ps.stdout || 'Fallo git push -u origin').trim() };

    const prArgs = [
      'pr',
      'create',
      '--draft',
      '--base',
      base,
      '--head',
      branch,
      '--title',
      input.prTitle?.trim() || branch,
      '--body',
      input.prBody?.trim() || '',
    ];
    const prRes = await execAsyncSafe('gh', prArgs, input.repoDir, 30000);
    if (!prRes.ok) {
      return {
        ok: true,
        branch,
        base,
        prWarning: (prRes.stderr || prRes.stdout || 'No se pudo abrir el PR borrador con gh').trim(),
        message: `Rama "${branch}" publicada, pero falló gh pr create: ${(prRes.stderr || prRes.stdout).trim()}`,
      };
    }
    const urlMatch = prRes.stdout.match(/https?:\/\/[^\s]+\/pull\/(\d+)/);
    const prNumber = urlMatch ? Number(urlMatch[1]) : undefined;
    const prUrl = urlMatch ? urlMatch[0] : undefined;
    return {
      ok: true,
      branch,
      base,
      prNumber,
      prUrl,
      message: prNumber
        ? `Rama "${branch}" creada desde "${base}" y PR #${prNumber} borrador abierto.`
        : `Rama "${branch}" creada desde "${base}" y PR borrador abierto.`,
    };
  }

  const parsedErr = parseJsonLoose(res.stderr) || parseJsonLoose(res.stdout);
  const errMsg =
    parsedErr?.error?.message ||
    combinedErr.split(/\r?\n/).find((l) => l.trim()) ||
    'Error al crear la rama y el PR.';
  return { ok: false, message: String(errMsg).trim() };
}

export async function executePrActionViaRepos(
  cliPath: string,
  repoDir: string,
  action: 'merge' | 'return' | 'reject',
  prNumber: number,
  extraText: string
): Promise<{ ok: boolean; message: string }> {
  const args =
    action === 'merge'
      ? ['pr', 'inbox', '--merge', String(prNumber), '--title', extraText, '--non-interactive', '--json']
      : action === 'return'
        ? ['pr', 'inbox', '--return', String(prNumber), '--reason', extraText, '--non-interactive', '--json']
        : ['pr', 'inbox', '--reject', String(prNumber), '--reason', extraText, '--non-interactive', '--json'];

  const res = await execAsyncSafe(cliPath || 'repos', args, repoDir, 30000);
  if (res.ok) {
    return { ok: true, message: `Acción "${action}" completada en PR #${prNumber}.` };
  }
  return { ok: false, message: (res.stderr || res.stdout || 'Error al ejecutar acción en PR').trim() };
}
