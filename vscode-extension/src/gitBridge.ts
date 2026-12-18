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

function execSyncSafe(cmd: string, args: string[], cwd: string): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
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
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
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
    registerIfGit(wsPath);
    // If folder is a unified workspace root (has repos.config.json), also include sub-repos
    if (fs.existsSync(path.join(wsPath, 'repos.config.json'))) {
      scanChildrenForSubRepos(wsPath);
    }
    // Check parent for repos.config.json (when user opened focused sub-repo folders)
    const parent = path.dirname(wsPath);
    if (parent && parent !== wsPath && fs.existsSync(path.join(parent, 'repos.config.json'))) {
      scanChildrenForSubRepos(parent);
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

  const [logRes, prsRes, meRes] = await Promise.all([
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
    execAsyncSafe(
      'gh',
      [
        'pr',
        'list',
        '--state',
        'all',
        '--limit',
        '60',
        '--json',
        'number,headRefName,state,isDraft,title,assignees,reviewRequests',
      ],
      activeRepo.dir
    ),
    execAsyncSafe('gh', ['api', 'user', '--jq', '.login'], activeRepo.dir),
  ]);

  const headSha = execSyncSafe('git', ['rev-parse', 'HEAD'], activeRepo.dir).stdout.trim();
  const meLower = meRes.ok ? meRes.stdout.trim().toLowerCase() : '';

  const prByBranch = new Map<string, CircuitPrBadge>();
  let openPrCount = 0;
  let assignedPrCount = 0;

  if (prsRes.ok && prsRes.stdout.trim()) {
    try {
      const items = JSON.parse(prsRes.stdout) as Array<{
        number: number;
        headRefName: string;
        state: 'OPEN' | 'MERGED' | 'CLOSED';
        isDraft: boolean;
        title: string;
        assignees?: Array<{ login?: string }>;
        reviewRequests?: Array<{ login?: string }>;
      }>;
      for (const p of items) {
        if (p.state === 'OPEN') {
          openPrCount++;
          const isAssigned =
            Boolean(meLower) &&
            !p.isDraft &&
            ((p.assignees || []).some((a) => a.login?.toLowerCase() === meLower) ||
              (p.reviewRequests || []).some((r) => r.login?.toLowerCase() === meLower));
          if (isAssigned) assignedPrCount++;
        }
        const existing = prByBranch.get(p.headRefName);
        if (!existing || (p.state === 'OPEN' && existing.state !== 'OPEN')) {
          prByBranch.set(p.headRefName, {
            number: p.number,
            state: p.state,
            isDraft: Boolean(p.isDraft),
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

export async function loadPrBoardData(repos: DiscoveredRepo[]): Promise<{
  me: string;
  cards: PrBoardCard[];
  repos: DiscoveredRepo[];
}> {
  if (repos.length === 0) return { me: '', cards: [], repos: [] };

  const meRes = await execAsyncSafe('gh', ['api', 'user', '--jq', '.login'], repos[0].dir);
  const me = meRes.ok ? meRes.stdout.trim() : '';
  const meLower = me.toLowerCase();

  const perRepo = await Promise.all(
    repos.map(async (repo): Promise<PrBoardCard[]> => {
      const res = await execAsyncSafe(
        'gh',
        [
          'pr',
          'list',
          '--state',
          'open',
          '--limit',
          '50',
          '--json',
          'number,title,body,headRefName,baseRefName,author,isDraft,state,reviewDecision,statusCheckRollup,mergeable,assignees,reviewRequests,additions,deletions,changedFiles,commits,comments,updatedAt,url',
        ],
        repo.dir
      );
      if (!res.ok || !res.stdout.trim()) return [];
      try {
        const items = JSON.parse(res.stdout) as any[];
        return items.map((p): PrBoardCard => {
          const assignees = (p.assignees || []).map((a: any) => a?.login).filter(Boolean) as string[];
          const reviewers = (p.reviewRequests || [])
            .map((r: any) => r?.login || r?.name)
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
            ciStatus: summarizeCiChecks(p.statusCheckRollup),
            mergeable: (p.mergeable === 'CONFLICTING' || p.mergeable === 'MERGEABLE' ? p.mergeable : 'UNKNOWN') as 'CONFLICTING' | 'MERGEABLE' | 'UNKNOWN',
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
        });
      } catch {
        return [];
      }
    })
  );

  const cards = perRepo.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { me, cards, repos };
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

  const [viewRes, fullPrDiffRes] = await Promise.all([
    execAsyncSafe(
      'gh',
      [
        'pr',
        'view',
        String(card.number),
        '--json',
        'commits,files,comments,reviews,body,title,state,isDraft,headRefName,baseRefName',
      ],
      repoDir
    ),
    selectedCommitSha
      ? execAsyncSafe('git', ['show', '--format=', '--unified=4', selectedCommitSha], repoDir)
      : execAsyncSafe('gh', ['pr', 'diff', String(card.number)], repoDir),
  ]);

  const commits: PrCommitSummary[] = [];
  const comments: PrCommentItem[] = [];
  let prFileMeta: Array<{ path: string; additions?: number; deletions?: number }> = [];

  if (viewRes.ok && viewRes.stdout.trim()) {
    try {
      const data = JSON.parse(viewRes.stdout);
      if (typeof data.body === 'string') card.body = data.body;
      if (Array.isArray(data.files)) prFileMeta = data.files;

      if (Array.isArray(data.comments)) {
        for (const c of data.comments) {
          if (!c?.body) continue;
          comments.push({
            author: c.author?.login || 'usuario',
            body: c.body,
            createdAt: c.createdAt || '',
            kind: 'comment',
          });
        }
      }
      if (Array.isArray(data.reviews)) {
        for (const r of data.reviews) {
          if (!r?.body && !r?.state) continue;
          comments.push({
            author: r.author?.login || 'revisor',
            body: r.body || `(Estado: ${r.state})`,
            createdAt: r.submittedAt || '',
            kind: 'review',
            state: r.state,
          });
        }
      }

      if (Array.isArray(data.commits)) {
        for (const c of data.commits) {
          const sha = String(c.oid || '');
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
          commits.push({
            sha,
            shortSha: sha.slice(0, 7),
            messageHeadline: String(c.messageHeadline || '(sin mensaje)'),
            author: String(c.authors?.[0]?.login || c.authors?.[0]?.name || card.author),
            committedDate: String(c.committedDate || ''),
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
  const oldRef = selectedCommitSha ? `${selectedCommitSha}^` : `origin/${card.baseRefName}`;
  const newRef = selectedCommitSha || `origin/${card.headRefName}`;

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
  const res = await execAsyncSafe('gh', ['pr', 'comment', String(prNumber), '--body', body], repoDir);
  return {
    ok: res.ok,
    message: res.ok ? `Comentario publicado en PR #${prNumber}.` : (res.stderr || res.stdout || 'Error al comentar').trim(),
  };
}

/**
 * Posts a line-anchored GitHub Pull Request review comment via `gh api`.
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
    const res = await execAsyncSafe(
      'gh',
      [
        'api',
        `repos/{owner}/{repo}/pulls/${prNumber}/comments`,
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

  const res = await new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
    const child = execFile(
      'gh',
      ['api', `repos/{owner}/{repo}/pulls/${prNumber}/reviews`, '-X', 'POST', '--input', '-'],
      {
        cwd: repoDir,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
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
