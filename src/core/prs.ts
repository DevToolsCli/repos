import fs from 'node:fs';
import path from 'node:path';
import { loadAutoConfig, runNpmScripts } from './auto.ts';
import { gitPathFor } from './config.ts';
import { gh, git, gitOut, openInBrowser, runCommandAsync } from './exec.ts';
import { loadState, saveState, updateWorkspace } from './state.ts';
import { EXIT_ERROR, ReposError, PrCacheEntry, WorkspaceContext } from './types.ts';

export function prCacheFilePath(repoDir: string): string | null {
  return gitPathFor(repoDir, 'rama-prs.json');
}

export function loadPrCache(repoDir: string): Record<string, PrCacheEntry> {
  const file = prCacheFilePath(repoDir);
  if (!file || !fs.existsSync(file)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, PrCacheEntry>)
      : {};
  } catch {
    return {};
  }
}

export function savePrCacheEntry(repoDir: string, branch: string, info: PrCacheEntry | null): void {
  const file = prCacheFilePath(repoDir);
  if (!file) return;
  const prs = loadPrCache(repoDir);
  if (info) prs[branch] = info;
  else delete prs[branch];
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (Object.keys(prs).length) fs.writeFileSync(file, JSON.stringify(prs, null, 2) + '\n', 'utf8');
    else if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    /* ignore write error inside .git */
  }
}

export function resolveBodyText(body?: string, bodyFile?: string): string | undefined {
  if (bodyFile) {
    const resolved = path.resolve(bodyFile);
    if (!fs.existsSync(resolved)) {
      throw new ReposError(`No existe el archivo de descripcion: ${bodyFile}`, EXIT_ERROR, 'BODY_FILE_NOT_FOUND');
    }
    return fs.readFileSync(resolved, 'utf8');
  }
  return body;
}

interface GhPrViewPayload {
  number: number;
  url: string;
  title: string;
  isDraft: boolean;
  state: string;
  baseRefName?: string;
}

export function isPrNotFoundError(stderrOrStdout: string): boolean {
  const low = String(stderrOrStdout || '').toLowerCase();
  return (
    low.includes('no pull requests found') ||
    low.includes('could not resolve to a pullrequest') ||
    low.includes('could not resolve to a pull request') ||
    low.includes('http 404') ||
    low.includes('not found')
  );
}

function toPrCacheEntry(data: GhPrViewPayload, saved?: PrCacheEntry): PrCacheEntry {
  const state = String(data.state || '').toUpperCase() || undefined;
  return {
    ...(saved || {}),
    id: data.number,
    url: data.url,
    title: data.title,
    base: data.baseRefName || saved?.base || undefined,
    draft: state === 'OPEN' ? Boolean(data.isDraft) : false,
    state,
  };
}

function queryPrView(
  repoDir: string,
  target: string,
  nonInteractive: boolean
): { ok: true; data: GhPrViewPayload } | { ok: false; notFound: boolean; error: string } {
  const r = gh(
    repoDir,
    ['pr', 'view', target, '--json', 'number,url,title,body,isDraft,state,baseRefName'],
    { nonInteractive }
  );
  if (r.ok && r.stdout) {
    try {
      const data = JSON.parse(r.stdout) as GhPrViewPayload;
      if (data && typeof data.number === 'number') {
        return { ok: true, data };
      }
    } catch {
      /* parse fallback */
    }
  }
  const errText = `${r.stderr}\n${r.stdout}`.trim();
  return { ok: false, notFound: isPrNotFoundError(errText), error: errText };
}

function queryOpenPrForBranch(
  repoDir: string,
  branch: string,
  nonInteractive: boolean
): GhPrViewPayload | null {
  const r = gh(
    repoDir,
    [
      'pr',
      'list',
      '--head',
      branch,
      '--state',
      'open',
      '--limit',
      '1',
      '--json',
      'number,url,title,body,isDraft,state,baseRefName',
    ],
    { nonInteractive }
  );
  if (!r.ok || !r.stdout) return null;
  try {
    const arr = JSON.parse(r.stdout) as GhPrViewPayload[];
    if (Array.isArray(arr) && arr.length > 0 && typeof arr[0]?.number === 'number') {
      return arr[0];
    }
  } catch {
    /* ignore */
  }
  return null;
}

function clearStalePrIdFromCache(repoDir: string, branch: string, saved?: PrCacheEntry): void {
  if (!saved) return;
  if (saved.base) {
    savePrCacheEntry(repoDir, branch, { base: saved.base });
  } else {
    savePrCacheEntry(repoDir, branch, null);
  }
}

export function resolveBranchPr(repoDir: string, branch: string, nonInteractive = true): PrCacheEntry | null {
  const prs = loadPrCache(repoDir);
  const saved = prs[branch];

  // 1. Query by branch name first so a newly created PR replaces an older closed/deleted cached ID
  const byBranch = queryPrView(repoDir, branch, nonInteractive);
  if (byBranch.ok) {
    const branchState = String(byBranch.data.state || '').toUpperCase();
    if (branchState === 'OPEN') {
      const info = toPrCacheEntry(byBranch.data, saved);
      savePrCacheEntry(repoDir, branch, info);
      return info;
    }
    // Branch resolved to a CLOSED/MERGED PR — double-check if another OPEN PR exists for this head
    const openPr = queryOpenPrForBranch(repoDir, branch, nonInteractive);
    if (openPr) {
      const info = toPrCacheEntry(openPr, saved);
      savePrCacheEntry(repoDir, branch, info);
      return info;
    }
    const info = toPrCacheEntry(byBranch.data, saved);
    savePrCacheEntry(repoDir, branch, info);
    return info;
  }

  // 2. Check open PRs by head branch in case `gh pr view <branch>` couldn't resolve it directly
  const openPr = queryOpenPrForBranch(repoDir, branch, nonInteractive);
  if (openPr) {
    const info = toPrCacheEntry(openPr, saved);
    savePrCacheEntry(repoDir, branch, info);
    return info;
  }

  // 3. Fall back to cached PR ID if present, clearing stale/deleted entries when GitHub confirms 404
  if (saved?.id) {
    const byId = queryPrView(repoDir, String(saved.id), nonInteractive);
    if (byId.ok) {
      const info = toPrCacheEntry(byId.data, saved);
      savePrCacheEntry(repoDir, branch, info);
      return info;
    }
    if (byId.notFound) {
      clearStalePrIdFromCache(repoDir, branch, saved);
      return null;
    }
    return saved;
  }

  if (byBranch.notFound) {
    clearStalePrIdFromCache(repoDir, branch, saved);
    return null;
  }

  return saved || null;
}

export interface CreatePrOptions {
  branch: string;
  base: string;
  title?: string;
  body?: string;
  bodyFile?: string;
  draft?: boolean;
  reviewers?: string[];
  assignees?: string[];
  nonInteractive?: boolean;
}

export function createPr(repoDir: string, opts: CreatePrOptions): PrCacheEntry {
  if (opts.branch && opts.base && opts.branch === opts.base) {
    throw new ReposError(
      `No puedes crear un PR desde "${opts.branch}" hacia la misma rama "${opts.base}". Crea primero una rama de trabajo con "repos new branch <nombre>".`,
      EXIT_ERROR,
      'SAME_BRANCH_PR'
    );
  }
  const title = (opts.title || opts.branch).trim();
  const body = resolveBodyText(opts.body, opts.bodyFile) ?? '';
  const args = ['pr', 'create', '--title', title, '--body', body, '--base', opts.base, '--head', opts.branch];
  if (opts.draft) args.push('--draft');
  for (const r of opts.reviewers || []) args.push('--reviewer', r);
  for (const a of opts.assignees || []) args.push('--assignee', a);

  const res = gh(repoDir, args, { nonInteractive: opts.nonInteractive });
  if (!res.ok) {
    throw new ReposError(
      `No se pudo crear el PR con gh: ${(res.stderr || res.stdout).trim()}`,
      EXIT_ERROR,
      'PR_CREATE_FAILED'
    );
  }

  const outText = res.stdout.trim();
  const urlMatch = outText.match(/https?:\/\/\S+\/pull\/(\d+)/);
  if (urlMatch) {
    const info: PrCacheEntry = {
      id: Number(urlMatch[1]),
      url: urlMatch[0],
      title,
      base: opts.base,
      draft: Boolean(opts.draft),
      state: 'OPEN',
    };
    savePrCacheEntry(repoDir, opts.branch, info);
    return info;
  }
  const resolved = resolveBranchPr(repoDir, opts.branch, opts.nonInteractive);
  return (
    resolved || {
      url: outText,
      title,
      base: opts.base,
      draft: Boolean(opts.draft),
      state: 'OPEN',
    }
  );
}

export interface EditPrOptions {
  target?: string;
  branch?: string;
  title?: string;
  body?: string;
  bodyFile?: string;
  base?: string;
  ready?: boolean;
  draft?: boolean;
  addReviewers?: string[];
  addAssignees?: string[];
  nonInteractive?: boolean;
}

export function editPr(repoDir: string, opts: EditPrOptions): PrCacheEntry {
  const branch = opts.branch || gitOut(repoDir, ['branch', '--show-current']);
  let target = opts.target;
  if (!target) {
    const existing = resolveBranchPr(repoDir, branch, opts.nonInteractive);
    if (!existing?.id) {
      throw new ReposError(`No se encontro un PR asociado a la rama "${branch}".`, EXIT_ERROR, 'PR_NOT_FOUND');
    }
    target = String(existing.id);
  }

  const body = resolveBodyText(opts.body, opts.bodyFile);
  const editArgs = ['pr', 'edit', target];
  let hasEdits = false;
  if (opts.title !== undefined) {
    editArgs.push('--title', opts.title);
    hasEdits = true;
  }
  if (body !== undefined) {
    editArgs.push('--body', body);
    hasEdits = true;
  }
  if (opts.base !== undefined) {
    editArgs.push('--base', opts.base);
    hasEdits = true;
  }
  for (const r of opts.addReviewers || []) {
    editArgs.push('--add-reviewer', r);
    hasEdits = true;
  }
  for (const a of opts.addAssignees || []) {
    editArgs.push('--add-assignee', a);
    hasEdits = true;
  }

  if (hasEdits) {
    const r = gh(repoDir, editArgs, { nonInteractive: opts.nonInteractive });
    if (!r.ok) {
      throw new ReposError(`No se pudo editar el PR #${target}: ${(r.stderr || r.stdout).trim()}`, EXIT_ERROR);
    }
  }

  if (opts.ready) {
    gh(repoDir, ['pr', 'ready', target], { nonInteractive: opts.nonInteractive });
  } else if (opts.draft) {
    gh(repoDir, ['pr', 'ready', '--undo', target], { nonInteractive: opts.nonInteractive });
  }

  const updated = resolveBranchPr(repoDir, branch, opts.nonInteractive);
  return updated || { id: Number(target) || undefined };
}

export interface FullPrView {
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  author?: { login: string };
  assignees?: Array<{ login: string }>;
  reviewRequests?: Array<{ login?: string }>;
  reviewDecision?: string;
  mergedAt?: string | null;
  comments?: Array<{ author?: { login: string }; body?: string; createdAt?: string }>;
  reviews?: Array<{ author?: { login: string }; body?: string; state?: string; submittedAt?: string }>;
}

export function viewPr(repoDir: string, target?: string, nonInteractive = true): FullPrView {
  const ref = target || gitOut(repoDir, ['branch', '--show-current']);
  if (!ref) throw new ReposError('No se pudo determinar el PR o rama actual.', EXIT_ERROR, 'NO_BRANCH');
  const r = gh(
    repoDir,
    [
      'pr',
      'view',
      ref,
      '--json',
      'number,title,body,url,state,isDraft,headRefName,baseRefName,author,assignees,reviewRequests,reviewDecision,mergedAt,comments,reviews',
    ],
    { nonInteractive }
  );
  if (!r.ok) {
    throw new ReposError(
      `No se encontro un PR para "${ref}": ${(r.stderr || r.stdout).trim()}`,
      EXIT_ERROR,
      'PR_NOT_FOUND'
    );
  }
  return JSON.parse(r.stdout) as FullPrView;
}

export function markPrReadyIfDraft(
  ctx: WorkspaceContext,
  repoDir: string,
  branch: string,
  nonInteractive = true
): { changed: boolean; pr: PrCacheEntry | null; warning?: string } {
  if (ctx.config.protectedBranches.includes(branch)) return { changed: false, pr: null };
  const prs = loadPrCache(repoDir);
  let pr: PrCacheEntry | null = prs[branch] || null;
  if (pr && pr.draft === false && (!pr.state || pr.state === 'OPEN')) return { changed: false, pr };
  if (!pr || !pr.id || (pr.state && pr.state !== 'OPEN')) {
    pr = resolveBranchPr(repoDir, branch, nonInteractive);
  }
  if (!pr || !pr.id || !pr.draft || (pr.state && pr.state !== 'OPEN')) return { changed: false, pr };

  const target = String(pr.id);
  const r = gh(repoDir, ['pr', 'ready', target], { nonInteractive });
  if (r.ok) {
    const next = { ...pr, draft: false, state: 'OPEN' };
    savePrCacheEntry(repoDir, branch, next);
    return { changed: true, pr: next };
  }
  const v = resolveBranchPr(repoDir, branch, nonInteractive);
  if (!v || !v.id || !v.draft || (v.state && v.state !== 'OPEN')) {
    return { changed: false, pr: v };
  }
  return {
    changed: false,
    pr: v,
    warning: (r.stderr || r.stdout || 'No se pudo pasar el PR a listo automaticamente.').trim(),
  };
}

export interface CollaboratorInfo {
  login: string;
  role: string;
  isMe: boolean;
}

export function listCollaborators(
  ctx: WorkspaceContext,
  repoDir: string,
  nonInteractive = true
): CollaboratorInfo[] {
  const meRes = gh(repoDir, ['api', 'user', '--jq', '.login'], { nonInteractive });
  const me = meRes.ok ? meRes.stdout.trim() : '';

  const users = new Map<string, { login: string; role: string }>();
  const addFromJson = (raw: string) => {
    try {
      const arr = JSON.parse(raw) as Array<{
        login?: string;
        role_name?: string;
        permissions?: { admin?: boolean };
      }>;
      if (!Array.isArray(arr)) return;
      for (const u of arr) {
        if (u?.login) {
          users.set(u.login, {
            login: u.login,
            role: u.role_name || (u.permissions?.admin ? 'admin' : ''),
          });
        }
      }
    } catch {
      /* ignore */
    }
  };

  const repoRes = gh(repoDir, ['api', 'repos/{owner}/{repo}/collaborators?per_page=100'], { nonInteractive });
  if (repoRes.ok && repoRes.stdout) addFromJson(repoRes.stdout);

  if (ctx.config.org) {
    const orgRes = gh(repoDir, ['api', `orgs/${ctx.config.org}/members?per_page=100`], { nonInteractive });
    if (orgRes.ok && orgRes.stdout) addFromJson(orgRes.stdout);
  }

  return [...users.values()]
    .map((u) => ({ ...u, isMe: Boolean(me && u.login.toLowerCase() === me.toLowerCase()) }))
    .sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? 1 : -1;
      return a.login.localeCompare(b.login);
    });
}

export function isBotComment(authorLogin?: string, body?: string): boolean {
  const login = String(authorLogin || '').toLowerCase();
  const text = String(body || '');
  if (!login && !text) return true;
  if (login === 'linear-code' || login.endsWith('[bot]')) return true;
  if (text.includes('<!-- linear-linkback -->')) return true;
  return false;
}

export interface PrFeedbackAnalysis {
  workflowState: 'RETURNED' | 'REJECTED' | 'RESUMED' | null;
  isReturned: boolean;
  isClosedUnmerged: boolean;
  lastReviewerComment: { author: string; text: string; kind: 'RETURNED' | 'REJECTED' | 'COMMENT' } | null;
}

export function analyzePrFeedback(pr: FullPrView): PrFeedbackAnalysis {
  const events: Array<{ type: 'comment' | 'review'; state?: string; author: string; body: string; time: number }> = [];
  for (const cm of pr.comments || []) {
    const login = cm.author?.login || '';
    const body = String(cm.body || '').trim();
    if (!body || isBotComment(login, body)) continue;
    events.push({ type: 'comment', author: login, body, time: Date.parse(cm.createdAt || '') || 0 });
  }
  for (const rv of pr.reviews || []) {
    const login = rv.author?.login || '';
    const body = String(rv.body || '').trim();
    const state = String(rv.state || '');
    if (isBotComment(login, body)) continue;
    if (!body && state !== 'CHANGES_REQUESTED') continue;
    events.push({
      type: 'review',
      state,
      author: login,
      body: body || (state === 'CHANGES_REQUESTED' ? 'Se solicitaron cambios en la revision.' : ''),
      time: Date.parse(rv.submittedAt || '') || 0,
    });
  }

  events.sort((a, b) => a.time - b.time);

  let workflowState: PrFeedbackAnalysis['workflowState'] = null;
  let lastReviewerComment: PrFeedbackAnalysis['lastReviewerComment'] = null;

  for (const ev of events) {
    if (ev.body.startsWith('🛠️ **PR retomado')) {
      workflowState = 'RESUMED';
      continue;
    }
    if (ev.body.startsWith('🔄 **PR devuelto') || (ev.type === 'review' && ev.state === 'CHANGES_REQUESTED')) {
      workflowState = 'RETURNED';
      lastReviewerComment = {
        author: ev.author,
        text: ev.body.replace(/^🔄\s*\*\*PR devuelto[^*]*\*\*[:\s]*/i, '').trim() || ev.body,
        kind: 'RETURNED',
      };
      continue;
    }
    if (ev.body.startsWith('❌ **PR rechazado')) {
      workflowState = 'REJECTED';
      lastReviewerComment = {
        author: ev.author,
        text: ev.body.replace(/^❌\s*\*\*PR rechazado[^*]*\*\*[:\s]*/i, '').trim() || ev.body,
        kind: 'REJECTED',
      };
      continue;
    }
    lastReviewerComment = { author: ev.author, text: ev.body, kind: 'COMMENT' };
  }

  const isReturned =
    pr.state === 'OPEN' &&
    (workflowState === 'RETURNED' || (workflowState !== 'RESUMED' && pr.reviewDecision === 'CHANGES_REQUESTED'));
  const isClosedUnmerged = pr.state === 'CLOSED' && !pr.mergedAt;

  return { workflowState, isReturned, isClosedUnmerged, lastReviewerComment };
}

export function getGhLogin(repoDir: string, nonInteractive = true): string {
  const meRes = gh(repoDir, ['api', 'user', '--jq', '.login'], { nonInteractive });
  if (!meRes.ok || !meRes.stdout.trim()) {
    throw new ReposError(
      'No se pudo obtener tu usuario de GitHub CLI (verifica "gh auth status").',
      EXIT_ERROR,
      'GH_AUTH_REQUIRED'
    );
  }
  return meRes.stdout.trim();
}

export function listAssignedPrs(repoDir: string, nonInteractive = true): { me: string; prs: FullPrView[] } {
  const me = getGhLogin(repoDir, nonInteractive);
  const meLower = me.toLowerCase();
  const listRes = gh(
    repoDir,
    [
      'pr',
      'list',
      '--state',
      'open',
      '--limit',
      '100',
      '--json',
      'number,title,body,headRefName,baseRefName,url,isDraft,state,author,assignees,reviewRequests,reviewDecision,comments,reviews',
    ],
    { nonInteractive }
  );
  if (!listRes.ok) {
    throw new ReposError(
      `No se pudieron listar las Pull Requests con gh: ${(listRes.stderr || listRes.stdout).trim()}`,
      EXIT_ERROR,
      'GH_PR_LIST_FAILED'
    );
  }
  const all = (JSON.parse(listRes.stdout || '[]') || []) as FullPrView[];
  const prs = all.filter((p) => {
    const inAssignees = (p.assignees || []).some((a) => a?.login?.toLowerCase() === meLower);
    const inReviewers = (p.reviewRequests || []).some((r) => r?.login?.toLowerCase() === meLower);
    if (!inAssignees && !inReviewers) return false;
    const fb = analyzePrFeedback(p);
    if (fb.isReturned && !inReviewers) return false;
    return true;
  });
  return { me, prs };
}

export interface ReturnedPrItem extends FullPrView {
  feedback: PrFeedbackAnalysis;
}

export function listReturnedPrs(repoDir: string, nonInteractive = true): { me: string; prs: ReturnedPrItem[] } {
  const me = getGhLogin(repoDir, nonInteractive);
  const meLower = me.toLowerCase();
  const currentBranch = gitOut(repoDir, ['branch', '--show-current']);
  const localPrs = loadPrCache(repoDir);

  const listRes = gh(
    repoDir,
    [
      'pr',
      'list',
      '--state',
      'all',
      '--limit',
      '100',
      '--json',
      'number,title,body,headRefName,baseRefName,url,isDraft,state,mergedAt,author,assignees,reviewRequests,reviewDecision,comments,reviews',
    ],
    { nonInteractive }
  );
  if (!listRes.ok) {
    throw new ReposError(
      `No se pudieron listar las Pull Requests con gh: ${(listRes.stderr || listRes.stdout).trim()}`,
      EXIT_ERROR,
      'GH_PR_LIST_FAILED'
    );
  }
  const all = (JSON.parse(listRes.stdout || '[]') || []) as FullPrView[];
  const prs: ReturnedPrItem[] = [];
  for (const p of all) {
    if (p.state === 'MERGED' || p.mergedAt) continue;
    const isMine =
      p.author?.login?.toLowerCase() === meLower ||
      (p.assignees || []).some((a) => a?.login?.toLowerCase() === meLower) ||
      (currentBranch && p.headRefName === currentBranch);
    if (!isMine) continue;
    const fb = analyzePrFeedback(p);
    const locallyReturned = Boolean(localPrs[p.headRefName]?.returned);
    if (fb.isReturned || fb.isClosedUnmerged || locallyReturned) {
      prs.push({ ...p, feedback: fb });
    }
  }
  return { me, prs };
}

export function integratePr(
  ctx: WorkspaceContext,
  repoDir: string,
  pr: FullPrView,
  opts: { title?: string; body?: string; bodyFile?: string; nonInteractive?: boolean; quiet?: boolean } = {}
): { number: number; base: string; head: string; commitTitle: string } {
  const head = pr.headRefName;
  const base = pr.baseRefName;
  const num = String(pr.number);
  const commitTitle = (opts.title || pr.title).trim();
  const commitBody = resolveBodyText(opts.body, opts.bodyFile) ?? '';
  const nonInteractive = opts.nonInteractive ?? true;

  if (pr.isDraft) {
    const readyRes = gh(repoDir, ['pr', 'ready', num], { nonInteractive });
    if (!readyRes.ok) {
      throw new ReposError(
        `No se pudo pasar el PR #${num} a listo antes de integrar: ${(readyRes.stderr || readyRes.stdout).trim()}`,
        EXIT_ERROR
      );
    }
  }

  // Switch away if currently on head branch
  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (current === head) {
    const baseLocal = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${base}`]).ok;
    const baseRemote = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${base}`]).ok;
    const checkoutArgs = baseLocal
      ? ['checkout', base]
      : baseRemote
        ? ['checkout', '--track', `origin/${base}`]
        : null;
    if (checkoutArgs) {
      const ck = git(repoDir, checkoutArgs, { nonInteractive });
      if (!ck.ok) {
        throw new ReposError(
          `No se pudo cambiar de "${head}" a "${base}" antes de integrar: ${(ck.stderr || ck.stdout).trim()}`,
          EXIT_ERROR
        );
      }
    }
  }

  const mergeRes = gh(
    repoDir,
    ['pr', 'merge', num, '--squash', '--subject', commitTitle, '--body', commitBody],
    { nonInteractive }
  );
  if (!mergeRes.ok) {
    throw new ReposError(
      `No se pudo integrar el PR #${num}: ${(mergeRes.stderr || mergeRes.stdout).trim()}`,
      EXIT_ERROR,
      'PR_MERGE_FAILED'
    );
  }

  const hasOrigin = git(repoDir, ['remote', 'get-url', 'origin']).ok;
  if (hasOrigin && !ctx.config.protectedBranches.includes(head)) {
    const ls = git(repoDir, ['ls-remote', '--exit-code', '--heads', 'origin', head], { nonInteractive: true });
    if (ls.ok) {
      git(repoDir, ['push', 'origin', '--delete', head], { nonInteractive });
    }
    if (git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${head}`]).ok) {
      git(repoDir, ['branch', '-dr', `origin/${head}`]);
    }
  }
  if (!ctx.config.protectedBranches.includes(head) && git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${head}`]).ok) {
    git(repoDir, ['branch', '-D', head]);
  }

  const nowBranch = gitOut(repoDir, ['branch', '--show-current']);
  if (nowBranch === base && hasOrigin) {
    git(repoDir, ['pull', '--ff-only'], { nonInteractive });
  } else if (hasOrigin) {
    git(repoDir, ['fetch', 'origin', base], { nonInteractive });
  }

  const state = loadState(ctx);
  const repoName = path.basename(repoDir);
  if (state?.focus?.[repoName]?.[head]) {
    delete state.focus[repoName][head];
    if (!Object.keys(state.focus[repoName]).length) delete state.focus[repoName];
    saveState(ctx, state);
  }
  savePrCacheEntry(repoDir, head, null);
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }
  return { number: pr.number, base, head, commitTitle };
}

export function returnPr(
  repoDir: string,
  pr: FullPrView,
  me: string,
  reason: string,
  nonInteractive = true
): { number: number; author: string; reason: string } {
  const num = String(pr.number);
  const head = pr.headRefName;
  const author = pr.author?.login || '';
  const finalReason = reason.trim() || 'Se solicitan ajustes en el PR.';
  const taggedBody = `🔄 **PR devuelto${me ? ` por @${me}` : ''}:** ${finalReason}`;

  const revRes = gh(repoDir, ['pr', 'review', num, '--request-changes', '--body', taggedBody], { nonInteractive });
  if (!revRes.ok) {
    const commentRes = gh(repoDir, ['pr', 'comment', num, '--body', taggedBody], { nonInteractive });
    if (!commentRes.ok) {
      throw new ReposError(
        `No se pudo registrar el comentario de devolucion en PR #${num}: ${(commentRes.stderr || revRes.stderr).trim()}`,
        EXIT_ERROR
      );
    }
  }

  if (!pr.isDraft) {
    gh(repoDir, ['pr', 'ready', '--undo', num], { nonInteractive });
  }
  if (me) {
    gh(repoDir, ['pr', 'edit', num, '--remove-reviewer', me], { nonInteractive });
    gh(repoDir, ['pr', 'edit', num, '--remove-assignee', me], { nonInteractive });
  }
  if (author && (!me || author.toLowerCase() !== me.toLowerCase())) {
    gh(repoDir, ['pr', 'edit', num, '--add-assignee', author], { nonInteractive });
  }

  const saved = loadPrCache(repoDir)[head];
  if (saved) {
    savePrCacheEntry(repoDir, head, {
      ...saved,
      draft: true,
      returned: true,
      lastReviewComment: finalReason,
      reviewer: null,
      assignee: author || null,
    });
  }
  return { number: pr.number, author, reason: finalReason };
}

export function rejectPr(
  repoDir: string,
  pr: FullPrView,
  reason?: string,
  nonInteractive = true
): { number: number; head: string; reason: string } {
  const num = String(pr.number);
  const head = pr.headRefName;
  const clean = (reason || '').trim();
  const commentText = clean ? `❌ **PR rechazado:** ${clean}` : '❌ **PR rechazado.**';

  const closeRes = gh(repoDir, ['pr', 'close', num, '--comment', commentText], { nonInteractive });
  if (!closeRes.ok) {
    throw new ReposError(
      `No se pudo cerrar el PR #${num}: ${(closeRes.stderr || closeRes.stdout).trim()}`,
      EXIT_ERROR
    );
  }

  const saved = loadPrCache(repoDir)[head];
  if (saved) {
    savePrCacheEntry(repoDir, head, {
      ...saved,
      state: 'CLOSED',
      returned: true,
      lastReviewComment: clean || 'PR rechazado.',
    });
  }
  return { number: pr.number, head, reason: clean };
}

export function resumeReturnedPr(
  ctx: WorkspaceContext,
  repoDir: string,
  pr: FullPrView,
  me: string,
  opts: { comment?: string; nonInteractive?: boolean } = {}
): { number: number; head: string } {
  const num = String(pr.number);
  const head = pr.headRefName;
  const base = pr.baseRefName;
  const nonInteractive = opts.nonInteractive ?? true;

  if (pr.state === 'CLOSED') {
    const reopenRes = gh(repoDir, ['pr', 'reopen', num], { nonInteractive });
    if (!reopenRes.ok) {
      throw new ReposError(
        `No se pudo reabrir el PR #${num}: ${(reopenRes.stderr || reopenRes.stdout).trim()}`,
        EXIT_ERROR
      );
    }
  }
  if (pr.isDraft) {
    gh(repoDir, ['pr', 'ready', num], { nonInteractive });
  }

  const note = opts.comment?.trim() ? ` — ${opts.comment.trim()}` : '';
  gh(repoDir, ['pr', 'comment', num, '--body', `🛠️ **PR retomado${me ? ` por @${me}` : ''}** para aplicar correcciones.${note}`], {
    nonInteractive,
  });

  const current = gitOut(repoDir, ['branch', '--show-current']);
  if (current !== head) {
    const hasLocal = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${head}`]).ok;
    if (!hasLocal && git(repoDir, ['remote', 'get-url', 'origin']).ok) {
      git(repoDir, ['fetch', 'origin', head], { nonInteractive });
    }
    const localNow = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${head}`]).ok;
    const remoteNow = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${head}`]).ok;
    if (localNow || remoteNow) {
      git(repoDir, localNow ? ['checkout', head] : ['checkout', '--track', `origin/${head}`], { nonInteractive });
    }
  }

  savePrCacheEntry(repoDir, head, {
    id: pr.number,
    url: pr.url,
    title: pr.title,
    base,
    draft: false,
    state: 'OPEN',
    returned: false,
    reviewer: null,
    assignee: me || null,
  });
  try {
    updateWorkspace(ctx);
  } catch {
    /* ignore */
  }
  return { number: pr.number, head };
}

export interface ReviewPrOptions {
  reviewer: string;
  assignee?: string;
  title?: string;
  body?: string;
  bodyFile?: string;
  noHooks?: boolean;
  nonInteractive?: boolean;
  quiet?: boolean;
  runAutoStep?: (branch: string) => void;
}

export function requestPrReview(
  ctx: WorkspaceContext,
  repoDir: string,
  opts: ReviewPrOptions
): { pr: PrCacheEntry; reviewer: string; assignee: string; reviewerWarning?: string } {
  const nonInteractive = opts.nonInteractive ?? true;
  const branch = gitOut(repoDir, ['branch', '--show-current']);
  if (!branch) {
    throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de pedir review.', EXIT_ERROR);
  }
  if (ctx.config.protectedBranches.includes(branch)) {
    throw new ReposError(
      `Estas en la rama protegida "${branch}". Cambia a la rama del PR antes de pedir review.`,
      EXIT_ERROR
    );
  }

  const pr = resolveBranchPr(repoDir, branch, nonInteractive);
  if (!pr?.id) {
    throw new ReposError(`No se encontro un PR asociado a la rama "${branch}".`, EXIT_ERROR, 'PR_NOT_FOUND');
  }
  if (pr.state && pr.state !== 'OPEN') {
    throw new ReposError(`El PR #${pr.id} de la rama "${branch}" no esta abierto (estado: ${pr.state}).`, EXIT_ERROR);
  }

  if (!opts.noHooks) {
    if (opts.runAutoStep) {
      opts.runAutoStep(branch);
    } else {
      const autoCfg = loadAutoConfig(repoDir);
      if (autoCfg?.commandsUp.length) {
        runNpmScripts(repoDir, autoCfg.commandsUp, 'commands_up', {
          nonInteractive,
          quiet: opts.quiet,
        });
      }
    }
  }

  // Optional title/body edit before requesting review
  const resolvedBody = resolveBodyText(opts.body, opts.bodyFile);
  if (opts.title !== undefined || resolvedBody !== undefined) {
    editPr(repoDir, {
      target: String(pr.id),
      branch,
      title: opts.title,
      body: resolvedBody,
      nonInteractive,
    });
  }

  if (pr.draft) {
    if (gh(repoDir, ['pr', 'ready', String(pr.id)], { nonInteractive }).ok) {
      pr.draft = false;
      savePrCacheEntry(repoDir, branch, pr);
    }
  }

  const targetReviewer = opts.reviewer.trim();
  const targetAssignee = (opts.assignee || targetReviewer).trim();

  const meRes = gh(repoDir, ['api', 'user', '--jq', '.login'], { nonInteractive });
  const meLogin = meRes.ok ? meRes.stdout.trim() : '';
  if (meLogin && meLogin.toLowerCase() !== targetAssignee.toLowerCase()) {
    gh(repoDir, ['pr', 'edit', String(pr.id), '--remove-assignee', meLogin], { nonInteractive });
  }

  const editRes = gh(
    repoDir,
    ['pr', 'edit', String(pr.id), '--add-reviewer', targetReviewer, '--add-assignee', targetAssignee],
    { nonInteractive }
  );
  if (editRes.ok) {
    const saved = { ...pr, returned: false, reviewer: targetReviewer, assignee: targetAssignee };
    savePrCacheEntry(repoDir, branch, saved);
    return { pr: saved, reviewer: targetReviewer, assignee: targetAssignee };
  }

  const assignRes = gh(repoDir, ['pr', 'edit', String(pr.id), '--add-assignee', targetAssignee], { nonInteractive });
  const revRes = gh(repoDir, ['pr', 'edit', String(pr.id), '--add-reviewer', targetReviewer], { nonInteractive });
  if (assignRes.ok && !revRes.ok) {
    const saved = { ...pr, returned: false, assignee: targetAssignee };
    savePrCacheEntry(repoDir, branch, saved);
    return {
      pr: saved,
      reviewer: targetReviewer,
      assignee: targetAssignee,
      reviewerWarning: (revRes.stderr || revRes.stdout).trim(),
    };
  }

  throw new ReposError(
    `No se pudo modificar el PR #${pr.id}: ${(editRes.stderr || editRes.stdout).trim()}`,
    EXIT_ERROR
  );
}

export { openInBrowser };

export interface PendingPrCountsResult {
  /** Map from lowercase repo name -> count of open ready PRs assigned/review-requested to @me */
  counts: Record<string, number>;
  total: number;
}

export async function fetchPendingPrCountsByRepoAsync(
  ctx: WorkspaceContext
): Promise<PendingPrCountsResult> {
  const ownerArgs = ctx.config.org ? ['--owner', ctx.config.org] : [];
  const baseArgs = ['search', 'prs', '--state', 'open', '--draft=false', ...ownerArgs, '--limit', '100', '--json', 'number,repository'];

  const [assignedRes, reviewRes] = await Promise.all([
    runCommandAsync('gh', [...baseArgs, '--assignee', '@me'], { cwd: ctx.rootDir, nonInteractive: true }),
    runCommandAsync('gh', [...baseArgs, '--review-requested', '@me'], { cwd: ctx.rootDir, nonInteractive: true }),
  ]);

  const seen = new Set<string>();
  const counts: Record<string, number> = {};

  const ingest = (stdout: string) => {
    try {
      const items = JSON.parse(stdout || '[]') as Array<{
        number?: number;
        repository?: { name?: string };
      }>;
      if (!Array.isArray(items)) return;
      for (const it of items) {
        const repoName = it?.repository?.name;
        const num = it?.number;
        if (!repoName || typeof num !== 'number') continue;
        const key = `${repoName.toLowerCase()}#${num}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const repoKey = repoName.toLowerCase();
        counts[repoKey] = (counts[repoKey] || 0) + 1;
      }
    } catch {
      /* ignore parse errors */
    }
  };

  if (assignedRes.ok) ingest(assignedRes.stdout);
  if (reviewRes.ok) ingest(reviewRes.stdout);

  return { counts, total: seen.size };
}

export interface BranchPrBadge {
  number: number;
  isDraft: boolean;
  assignedToMe: boolean;
}

export async function fetchOpenPrsByBranchAsync(repoDir: string): Promise<Record<string, BranchPrBadge>> {
  const [meRes, listRes] = await Promise.all([
    runCommandAsync('gh', ['api', 'user', '--jq', '.login'], { cwd: repoDir, nonInteractive: true }),
    runCommandAsync(
      'gh',
      ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName,isDraft,assignees,reviewRequests'],
      { cwd: repoDir, nonInteractive: true }
    ),
  ]);

  if (!listRes.ok) return {};
  const meLower = meRes.ok ? meRes.stdout.trim().toLowerCase() : '';
  const map: Record<string, BranchPrBadge> = {};

  try {
    const items = JSON.parse(listRes.stdout || '[]') as Array<{
      number?: number;
      headRefName?: string;
      isDraft?: boolean;
      assignees?: Array<{ login?: string }>;
      reviewRequests?: Array<{ login?: string }>;
    }>;
    if (!Array.isArray(items)) return {};
    for (const p of items) {
      if (!p?.headRefName || typeof p.number !== 'number') continue;
      const inAssignees = Boolean(
        meLower && (p.assignees || []).some((a) => a?.login?.toLowerCase() === meLower)
      );
      const inReviewers = Boolean(
        meLower && (p.reviewRequests || []).some((r) => r?.login?.toLowerCase() === meLower)
      );
      map[p.headRefName] = {
        number: p.number,
        isDraft: Boolean(p.isDraft),
        assignedToMe: !p.isDraft && (inAssignees || inReviewers),
      };
    }
  } catch {
    return {};
  }

  return map;
}
