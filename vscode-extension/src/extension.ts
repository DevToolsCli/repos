import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  checkoutBranchInRepo,
  cherryPickCommitInRepo,
  createBranchWithPrViaRepos,
  CreateBranchWithPrInput,
  DiscoveredRepo,
  discoverWorkspaceRepos,
  dxContextFilePath,
  executePrActionViaRepos,
  inspectRepoBranchesForCreate,
  loadPrBoardData,
  loadPrDetailData,
  loadRepoCircuitData,
  PendingInlineComment,
  postInlinePrComment,
  postPrComment,
  PrBoardCard,
  PrBoardPayload,
  PrDetailPayload,
  readDxContext,
  resolveGitRepoDirForPath,
  submitPendingPrReview,
} from './gitBridge.ts';
import { SmartFileAnalysis } from './diffAnalyzer.ts';
import {
  clearLinearAuthForExt,
  ExtensionLinearBacklogPayload,
  ExtensionLinearIssue,
  ExtensionLinearProjectConfig,
  hasLinearApiKey,
  LINEAR_SETTINGS_API_URL,
  listLinearTeamsAndProjectsForExt,
  loadLinearBacklogForWorkspace,
  readLinearProjectConfigFromPaths,
  readLinearViewerInfo,
  saveLinearProjectToRootConfigForExt,
  validateAndSaveLinearApiKey,
} from './linearBridge.ts';
import { buildCircuitSidebarHtml } from './webviews/circuitSidebarHtml.ts';
import { buildPrBoardAndExplorerHtml } from './webviews/prBoardHtml.ts';
import { buildPrSidebarHtml } from './webviews/prSidebarHtml.ts';

function makeNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}

function getWorkspacePaths(): { dirs: string[]; wsFile?: string } {
  const dirs = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
  const wsFile = vscode.workspace.workspaceFile?.scheme === 'file' ? vscode.workspace.workspaceFile.fsPath : undefined;
  return { dirs, wsFile };
}

function getCliPath(): string {
  return vscode.workspace.getConfiguration('repos').get<string>('cliPath', 'repos') || 'repos';
}

function runInReposTerminal(command: string, cwd: string): void {
  const term = vscode.window.createTerminal({ name: `repos · ${path.basename(cwd)}`, cwd });
  term.show(false);
  term.sendText(command, true);
}

class ReposGitContentProvider implements vscode.TextDocumentContentProvider {
  provideTextDocumentContent(uri: vscode.Uri): string {
    const params = new URLSearchParams(uri.query);
    const repoDir = params.get('repo') || '';
    const ref = params.get('ref') || '';
    const filePath = params.get('file') || '';
    if (!repoDir || !ref || !filePath || ref === '__empty__') return '';
    try {
      return execFileSync('git', ['show', `${ref}:${filePath}`], {
        cwd: repoDir,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      });
    } catch {
      return '';
    }
  }
}

async function openNativeGitDiff(opts: {
  repoDir: string;
  leftRef: string;
  rightRef: string;
  filePath: string;
  previousPath?: string;
  status?: string;
  title: string;
}): Promise<void> {
  const leftFile = opts.previousPath || opts.filePath;
  const leftQ = new URLSearchParams({
    repo: opts.repoDir,
    ref: opts.status === 'added' ? '__empty__' : opts.leftRef,
    file: leftFile,
  }).toString();
  const rightQ = new URLSearchParams({
    repo: opts.repoDir,
    ref: opts.status === 'deleted' ? '__empty__' : opts.rightRef,
    file: opts.filePath,
  }).toString();

  const baseName = path.basename(opts.filePath);
  const leftUri = vscode.Uri.parse(`repos-git:/${encodeURIComponent(baseName)}?${leftQ}`);
  const rightUri = vscode.Uri.parse(`repos-git:/${encodeURIComponent(baseName)}?${rightQ}`);
  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, opts.title, { preview: true });
}

export function activate(context: vscode.ExtensionContext): void {
  let repos: DiscoveredRepo[] = [];
  let activeRepoDir: string | null = null;
  let circuitView: vscode.WebviewView | null = null;
  let prSidebarView: vscode.WebviewView | null = null;
  let prPanel: vscode.WebviewPanel | null = null;
  let prPanelOpening: Promise<vscode.WebviewPanel> | null = null;
  let latestBoardCards: PrBoardCard[] = [];
  let currentReviewDetail: PrDetailPayload | null = null;
  let currentReviewFileIdx = 0;
  let currentReviewCompareMode: 'guide' | 'split' = 'guide';
  const reviewFileAnalysisCache = new Map<string, SmartFileAnalysis>();
  let knownAssignedPrKeys = new Set<string>();
  let seededNotifications = false;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let boardRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  let scmSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let scmSyncInFlight: Promise<number> | null = null;
  let gitStateSub: vscode.Disposable | null = null;
  const extraRepoDirs = new Set<string>();
  let lastDxUpdatedAt = 0;
  let lastObservedKey = '';

  const prStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  prStatusBar.command = 'repos.openPrBoard';
  prStatusBar.text = '$(git-pull-request) repos PRs';
  // Also allow opening PR DX panel cleanly from the editor/title icon even if sidebar wasn't opened yet
  prStatusBar.tooltip = 'Abrir Panel DX de PRs (también disponible en el icono de la barra de archivos)';
  prStatusBar.show();

  const focusStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  focusStatusBar.command = 'repos.focusQuickPick';
  focusStatusBar.tooltip = 'Gestionar focus de carpeta de la rama actual (repos focus / into / unfocus)';

  const getActiveRepoMeta = (): DiscoveredRepo | null => {
    return (
      repos.find((r) => activeRepoDir && path.resolve(r.dir) === path.resolve(activeRepoDir)) ||
      repos[0] ||
      null
    );
  };

  const refreshReposDiscovery = (): DiscoveredRepo[] => {
    const { dirs, wsFile } = getWorkspacePaths();
    repos = discoverWorkspaceRepos(dirs, wsFile, [...extraRepoDirs]);
    if (!activeRepoDir || !repos.some((r) => path.resolve(r.dir) === path.resolve(activeRepoDir!))) {
      let preferred: string | null = null;
      for (const dir of dirs) {
        const top = resolveGitRepoDirForPath(dir);
        if (top && repos.some((r) => path.resolve(r.dir) === path.resolve(top))) {
          preferred = top;
          break;
        }
      }
      activeRepoDir = preferred || repos[0]?.dir || null;
    }
    return repos;
  };

  const buildActiveContextPayload = (syncRepoFilter = false) => {
    const active = getActiveRepoMeta();
    return {
      activeRepoDir: active?.dir || null,
      activeRepoName: active?.name || null,
      activeBranch: active?.currentBranch || '',
      syncRepoFilter,
    };
  };

  const emitContextSyncToPrViews = (syncRepoFilter: boolean) => {
    const payload = buildActiveContextPayload(syncRepoFilter);
    if (prPanel) prPanel.webview.postMessage({ type: 'contextSync', payload });
    if (prSidebarView) prSidebarView.webview.postMessage({ type: 'contextSync', payload });
  };

  const updateFocusStatusBar = (activeEditor?: vscode.TextEditor) => {
    const repo = getActiveRepoMeta();
    if (!repo || !repo.focus) {
      focusStatusBar.hide();
      return;
    }
    let outsideFocus = false;
    const editor = activeEditor ?? vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
      const rel = path.relative(repo.dir, path.resolve(editor.document.uri.fsPath)).replace(/\\/g, '/');
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        const normFocus = repo.focus.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (normFocus && rel !== normFocus && !rel.startsWith(`${normFocus}/`)) {
          outsideFocus = true;
        }
      }
    }
    if (outsideFocus && repo.focusGuard !== 'off') {
      focusStatusBar.text = `$(warning) Fuera de focus: ${repo.focus}`;
      focusStatusBar.tooltip = `focusGuard=${repo.focusGuard}: el archivo abierto está fuera de "${repo.focus}" (${repo.name}). Clic para ajustar focus.`;
    } else {
      focusStatusBar.text = `$(target) focus: ${repo.focus}`;
      focusStatusBar.tooltip = `Carpeta enfocada en ${repo.name} (${repo.currentBranch}). Clic para cambiar o quitar focus.`;
    }
    focusStatusBar.show();
  };

  const pushCircuitData = async () => {
    refreshReposDiscovery();
    updateFocusStatusBar();
    const active = getActiveRepoMeta();
    if (active) lastObservedKey = `${path.resolve(active.dir)}::${active.currentBranch}`;
    if (!circuitView) return;
    const limit = vscode.workspace.getConfiguration('repos').get<number>('commitLimit', 50);
    const payload = await loadRepoCircuitData(repos, activeRepoDir, limit);
    if (payload.activeRepo) {
      activeRepoDir = payload.activeRepo.dir;
      lastObservedKey = `${path.resolve(payload.activeRepo.dir)}::${payload.activeRepo.currentBranch}`;
    }
    updateFocusStatusBar();
    prStatusBar.text =
      payload.assignedPrCount > 0
        ? `$(git-pull-request) repos PRs (${payload.assignedPrCount})`
        : '$(git-pull-request) repos PRs';
    circuitView.webview.postMessage({ type: 'circuitData', payload });
  };

  const nativeDiffGuideDecoration = vscode.window.createTextEditorDecorationType({
    after: {
      color: new vscode.ThemeColor('editorCodeLens.foreground'),
      margin: '0 0 0 18px',
      fontStyle: 'italic',
    },
  });

  const analysisKeyFor = (repoDir: string, filePath: string): string =>
    `${path.resolve(repoDir)}::${filePath.replace(/\\/g, '/')}`;

  const cacheDetailAnalyses = (detail: PrDetailPayload) => {
    for (const f of detail.files || []) {
      reviewFileAnalysisCache.set(analysisKeyFor(detail.card.repoDir, f.filePath), f);
    }
  };

  const applyNativeDiffGuideDecorations = (editor?: vscode.TextEditor) => {
    const targets = editor ? [editor] : (vscode.window.visibleTextEditors || []);
    for (const ed of targets) {
      if (ed.document.uri.scheme !== 'repos-git') continue;
      const params = new URLSearchParams(ed.document.uri.query);
      const repoDir = params.get('repo') || '';
      const ref = params.get('ref') || '';
      const filePath = params.get('file') || '';
      if (!repoDir || !filePath || ref === '__empty__' || ref.endsWith('^') || ref.startsWith('origin/main') || ref.startsWith('origin/master')) {
        ed.setDecorations(nativeDiffGuideDecoration, []);
        continue;
      }
      const analysis = reviewFileAnalysisCache.get(analysisKeyFor(repoDir, filePath));
      if (!analysis) {
        ed.setDecorations(nativeDiffGuideDecoration, []);
        continue;
      }
      const decs: vscode.DecorationOptions[] = [];
      const maxLineIdx = Math.max(0, ed.document.lineCount - 1);
      if (analysis.hunks && analysis.hunks.length > 0 && (analysis.kind === 'surgical-under-50' || analysis.kind === 'moderate')) {
        for (const h of analysis.hunks.slice(0, 20)) {
          const lnIdx = Math.min(maxLineIdx, Math.max(0, (h.anchorNewLine || 1) - 1));
          const lineLen = ed.document.lineAt(lnIdx).text.length;
          decs.push({
            range: new vscode.Range(lnIdx, lineLen, lnIdx, lineLen),
            renderOptions: {
              after: {
                contentText: `  ← Guía DX: ${h.summary}`,
              },
            },
          });
        }
      } else {
        const lineLen = ed.document.lineAt(0).text.length;
        const infraSuffix = analysis.infra.isInfrastructure ? ` · ⚙ Infra (${analysis.infra.category})` : '';
        decs.push({
          range: new vscode.Range(0, lineLen, 0, lineLen),
          renderOptions: {
            after: {
              contentText: `  ← Guía DX: ${analysis.kindLabel}${infraSuffix}`,
            },
          },
        });
      }
      ed.setDecorations(nativeDiffGuideDecoration, decs);
    }
  };

  let boardFetchInFlight: Promise<PrBoardPayload> | null = null;
  let lastBoardFetch: { data: PrBoardPayload; at: number; key: string } | null = null;
  let latestLinearBacklog: ExtensionLinearBacklogPayload = {
    enabled: false,
    projectLabel: '',
    teamKey: '',
    issues: [],
  };

  const fetchLinearQuiet = async (force = false): Promise<ExtensionLinearBacklogPayload> => {
    try {
      const { dirs, wsFile } = getWorkspacePaths();
      const searchDirs = [...dirs, ...repos.map((r) => r.dir)];
      latestLinearBacklog = await loadLinearBacklogForWorkspace(searchDirs, wsFile, { force });
    } catch {
      latestLinearBacklog = { enabled: false, projectLabel: '', teamKey: '', issues: [] };
    }
    return latestLinearBacklog;
  };

  const pushBoardData = async (opts: { syncRepoFilter?: boolean; force?: boolean } = {}) => {
    refreshReposDiscovery();
    const repoKey = repos.map((r) => r.dir).join('|');
    let raw: PrBoardPayload;
    const linearPromise = fetchLinearQuiet(Boolean(opts.force));

    if (!opts.force && lastBoardFetch && lastBoardFetch.key === repoKey && Date.now() - lastBoardFetch.at < 6000) {
      raw = { ...lastBoardFetch.data, repos };
    } else if (!opts.force && boardFetchInFlight) {
      raw = await boardFetchInFlight;
    } else {
      const p = loadPrBoardData(repos, { force: Boolean(opts.force) }).then((res) => {
        lastBoardFetch = { data: res, at: Date.now(), key: repoKey };
        return res;
      });
      boardFetchInFlight = p;
      try {
        raw = await p;
      } finally {
        if (boardFetchInFlight === p) boardFetchInFlight = null;
      }
    }

    const linearBacklog = await linearPromise;
    latestBoardCards = raw.cards || [];
    if (raw.rateLimit?.blocked) {
      prStatusBar.text = '$(clock) repos PRs (límite API)';
    } else {
      const assignedCount = latestBoardCards.filter((c) => c.assignedToMe).length;
      prStatusBar.text =
        assignedCount > 0 ? `$(git-pull-request) repos PRs (${assignedCount})` : '$(git-pull-request) repos PRs';
    }
    const ctxMeta = buildActiveContextPayload(Boolean(opts.syncRepoFilter));
    const payload = { ...raw, ...ctxMeta, linearBacklog };
    if (prPanel) prPanel.webview.postMessage({ type: 'boardData', payload });
    if (prSidebarView) prSidebarView.webview.postMessage({ type: 'boardData', payload });
    return payload;
  };

  const scheduleBoardRefresh = (syncRepoFilter = false) => {
    if (boardRefreshTimer) clearTimeout(boardRefreshTimer);
    boardRefreshTimer = setTimeout(() => {
      boardRefreshTimer = null;
      if (prPanel || prSidebarView) {
        pushBoardData({ syncRepoFilter });
      }
    }, 350);
  };

  interface BuiltinGitRepository {
    readonly rootUri: vscode.Uri;
    status?: () => Promise<void>;
  }
  interface BuiltinGitApi {
    readonly state?: 'uninitialized' | 'initialized';
    readonly repositories?: BuiltinGitRepository[];
    onDidChangeState?: (listener: (state: string) => void) => vscode.Disposable;
    openRepository?: (root: vscode.Uri) => Promise<BuiltinGitRepository | null>;
    getRepository?: (uri: vscode.Uri) => BuiltinGitRepository | null;
  }
  interface BuiltinGitExtension {
    readonly enabled?: boolean;
    getAPI?: (version: 1) => BuiltinGitApi;
  }

  const sameRepoPath = (a: string, b: string): boolean => {
    const na = path.resolve(a);
    const nb = path.resolve(b);
    return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
  };

  /**
   * Synchronizes VS Code's built-in Source Control (`vscode.git`) with the actual Git top-level
   * repositories of the currently open workspace folders (including focused subfolders like
   * `frontend-web/packages/page-login`), preventing the "Open Repository" bug after `.code-workspace` rewrites.
   */
  const syncBuiltinGitScm = async (opts: { notify?: boolean } = {}): Promise<number> => {
    if (scmSyncInFlight) return scmSyncInFlight;
    const run = (async (): Promise<number> => {
      try {
        const { dirs } = getWorkspacePaths();
        const targetRoots: string[] = [];
        const addRoot = (candidate: string | null) => {
          if (!candidate || !fs.existsSync(candidate)) return;
          const resolved = path.resolve(candidate);
          if (!targetRoots.some((t) => sameRepoPath(t, resolved))) {
            targetRoots.push(resolved);
          }
        };

        for (const dir of dirs) {
          addRoot(resolveGitRepoDirForPath(dir));
        }
        if (targetRoots.length === 0 && activeRepoDir) {
          addRoot(resolveGitRepoDirForPath(activeRepoDir));
        }
        if (targetRoots.length === 0) return 0;

        const gitExt = vscode.extensions?.getExtension<BuiltinGitExtension>('vscode.git');
        let gitApi: BuiltinGitApi | null = null;
        if (gitExt) {
          const exportsVal = gitExt.isActive ? gitExt.exports : await gitExt.activate();
          if (exportsVal && exportsVal.enabled !== false && typeof exportsVal.getAPI === 'function') {
            gitApi = exportsVal.getAPI(1);
          }
        }

        if (gitApi && gitApi.state === 'uninitialized' && typeof gitApi.onDidChangeState === 'function' && !gitStateSub) {
          gitStateSub = gitApi.onDidChangeState((st) => {
            if (st === 'initialized') {
              scheduleScmSync(150);
            }
          });
        }

        let openedCount = 0;
        const currentRepos = gitApi?.repositories || [];

        for (const rootDir of targetRoots) {
          const existing = currentRepos.find((r) => r?.rootUri?.fsPath && sameRepoPath(r.rootUri.fsPath, rootDir));
          if (existing) {
            try {
              if (typeof existing.status === 'function') await existing.status();
            } catch {
              /* ignore individual status refresh errors */
            }
            continue;
          }

          let opened: BuiltinGitRepository | null = null;
          if (gitApi && typeof gitApi.openRepository === 'function') {
            try {
              opened = await gitApi.openRepository(vscode.Uri.file(rootDir));
            } catch {
              opened = null;
            }
          }
          if (!opened) {
            try {
              await vscode.commands.executeCommand('git.openRepository', rootDir);
              openedCount++;
            } catch {
              /* ignore if command unavailable */
            }
          } else {
            openedCount++;
            try {
              if (typeof opened.status === 'function') await opened.status();
            } catch {
              /* ignore */
            }
          }
        }

        if (opts.notify) {
          const names = targetRoots.map((d) => path.basename(d)).join(', ');
          vscode.window.showInformationMessage(
            openedCount > 0
              ? `Source Control sincronizado (${openedCount} repo(s) cargados: ${names}).`
              : `Source Control actualizado (${names}).`
          );
        }
        return openedCount;
      } catch {
        return 0;
      }
    })();

    scmSyncInFlight = run;
    try {
      return await run;
    } finally {
      if (scmSyncInFlight === run) scmSyncInFlight = null;
    }
  };

  const scheduleScmSync = (delayMs = 350) => {
    if (scmSyncTimer) clearTimeout(scmSyncTimer);
    scmSyncTimer = setTimeout(() => {
      scmSyncTimer = null;
      syncBuiltinGitScm();
    }, delayMs);
  };

  const scheduleCircuitRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      pushCircuitData();
      scheduleScmSync(150);
      if (prPanel || prSidebarView) {
        emitContextSyncToPrViews(false);
        scheduleBoardRefresh(false);
      }
    }, 400);
  };

  const applyExternalRepoContext = (
    dirPath: string,
    opts: { syncRepoFilter?: boolean; forceRefresh?: boolean } = {}
  ) => {
    const resolvedRepo = resolveGitRepoDirForPath(dirPath);
    if (!resolvedRepo) return;
    extraRepoDirs.add(resolvedRepo);
    refreshReposDiscovery();
    const match = repos.find((r) => path.resolve(r.dir) === path.resolve(resolvedRepo));
    if (!match) return;
    const nextKey = `${path.resolve(match.dir)}::${match.currentBranch}`;
    const repoChanged = !activeRepoDir || path.resolve(activeRepoDir) !== path.resolve(match.dir);
    if (!opts.forceRefresh && !repoChanged && nextKey === lastObservedKey) return;

    activeRepoDir = match.dir;
    lastObservedKey = nextKey;
    updateFocusStatusBar();
    emitContextSyncToPrViews(Boolean(opts.syncRepoFilter || repoChanged));
    pushCircuitData();
    scheduleScmSync(250);
    scheduleBoardRefresh(Boolean(opts.syncRepoFilter || repoChanged));
  };

  const checkDxContextFile = (opts: { initial?: boolean } = {}) => {
    const rec = readDxContext();
    if (!rec) return;
    if (opts.initial) {
      // On startup, honor a recent (< 24h) console selection if the repo exists on disk
      const isRecent = rec.updatedAt > 0 && Date.now() - rec.updatedAt < 24 * 60 * 60 * 1000;
      lastDxUpdatedAt = rec.updatedAt;
      if (isRecent && fs.existsSync(rec.repoDir)) {
        applyExternalRepoContext(rec.repoDir, { syncRepoFilter: true, forceRefresh: true });
      }
      return;
    }
    if (rec.updatedAt <= lastDxUpdatedAt) return;
    lastDxUpdatedAt = rec.updatedAt;
    if (fs.existsSync(rec.repoDir)) {
      applyExternalRepoContext(rec.repoDir, { syncRepoFilter: true, forceRefresh: true });
    }
  };

  const pickBestPrCardForReview = (cards: PrBoardCard[]): PrBoardCard | null => {
    if (!cards.length) return null;
    const active = getActiveRepoMeta();
    if (active) {
      const exactBranch = cards.find(
        (c) => path.resolve(c.repoDir) === path.resolve(active.dir) && c.headRefName === active.currentBranch
      );
      if (exactBranch) return exactBranch;
      const sameRepoAssigned = cards.find(
        (c) => path.resolve(c.repoDir) === path.resolve(active.dir) && c.assignedToMe
      );
      if (sameRepoAssigned) return sameRepoAssigned;
      const sameRepo = cards.find((c) => path.resolve(c.repoDir) === path.resolve(active.dir));
      if (sameRepo) return sameRepo;
    }
    return cards.find((c) => c.assignedToMe) || cards[0] || null;
  };

  const broadcastReviewDetail = (
    detail: PrDetailPayload,
    opts: { activeFileIdx?: number; compareMode?: 'guide' | 'split'; hideInnerSidebar?: boolean } = {}
  ) => {
    currentReviewDetail = detail;
    currentReviewFileIdx = typeof opts.activeFileIdx === 'number' ? opts.activeFileIdx : 0;
    if (opts.compareMode) currentReviewCompareMode = opts.compareMode;
    cacheDetailAnalyses(detail);
    const effectiveHideInner =
      typeof opts.hideInnerSidebar === 'boolean' ? opts.hideInnerSidebar : Boolean(prSidebarView?.visible);
    if (prPanel) {
      prPanel.title = `Repos DX · PR #${detail.card.number}`;
      prPanel.webview.postMessage({
        type: 'prDetailData',
        payload: detail,
        activeFileIdx: currentReviewFileIdx,
        compareMode: currentReviewCompareMode,
        hideInnerSidebar: effectiveHideInner,
      });
    }
    if (prSidebarView) {
      prSidebarView.webview.postMessage({
        type: 'prDetailData',
        payload: detail,
        activeFileIdx: currentReviewFileIdx,
        compareMode: currentReviewCompareMode,
      });
    }
    applyNativeDiffGuideDecorations();
  };

  const executePrActionPrompt = async (card: PrBoardCard, action: 'merge' | 'return' | 'reject', draft = '') => {
    let text = '';
    if (action === 'merge') {
      const title = await vscode.window.showInputBox({
        prompt: `Título del squash commit para integrar PR #${card.number}`,
        value: `${card.title} (#${card.number})`,
      });
      if (!title) return;
      text = title;
    } else {
      const reason = await vscode.window.showInputBox({
        prompt:
          action === 'return'
            ? `Motivo para devolver PR #${card.number}`
            : `Motivo para rechazar PR #${card.number}`,
        placeHolder: 'Ej. Falta cobertura de pruebas en el validador',
        value: draft,
      });
      if (!reason) return;
      text = reason;
    }

    const emitActionState = (payload: Record<string, unknown>) => {
      if (prPanel) prPanel.webview.postMessage({ type: 'prActionState', ...payload });
      if (prSidebarView) prSidebarView.webview.postMessage({ type: 'prActionState', ...payload });
    };

    emitActionState({
      status: 'running',
      action,
      prNumber: card.number,
      repoName: card.repoName,
      title: card.title,
    });

    try {
      const res = await executePrActionViaRepos(getCliPath(), card.repoDir, action, card.number, text);
      if (res.ok) {
        if (action === 'merge' || action === 'reject') {
          currentReviewDetail = null;
          if (prPanel) {
            prPanel.title = 'Repos DX · Pull Requests';
            prPanel.webview.postMessage({ type: 'switchToBoard' });
          }
          if (prSidebarView) {
            prSidebarView.webview.postMessage({ type: 'clearReviewDetail' });
          }
        }
        await pushBoardData({ force: true });
        await pushCircuitData();
      }

      emitActionState({
        status: res.ok ? 'done' : 'error',
        ok: res.ok,
        action,
        prNumber: card.number,
        repoName: card.repoName,
        message: res.message,
      });

      if (!prPanel) {
        if (res.ok) vscode.window.showInformationMessage(res.message);
        else vscode.window.showErrorMessage(res.message);
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Error inesperado ejecutando la acción en el PR.');
      emitActionState({
        status: 'error',
        ok: false,
        action,
        prNumber: card.number,
        repoName: card.repoName,
        message: msg,
      });
    }
  };

  const closeOrphanPrBoardTabs = async () => {
    try {
      const groups = vscode.window.tabGroups?.all || [];
      const orphans: vscode.Tab[] = [];
      for (const group of groups) {
        for (const tab of group.tabs) {
          const vt = (tab.input as { viewType?: string } | undefined)?.viewType;
          if (typeof vt === 'string' && (vt === 'repos.prBoard' || vt.endsWith('repos.prBoard'))) {
            orphans.push(tab);
          }
        }
      }
      if (orphans.length > 0 && vscode.window.tabGroups) {
        await vscode.window.tabGroups.close(orphans, true);
      }
    } catch {
      /* ignore if tabGroups API unavailable */
    }
  };

  const buildLinearConnectPayload = async () => {
    refreshReposDiscovery();
    const { dirs, wsFile } = getWorkspacePaths();
    const searchDirs = [...dirs, ...repos.map((r) => r.dir)];
    const authenticated = hasLinearApiKey();
    const { viewer, maskedKey } = readLinearViewerInfo();
    const linkedProject = readLinearProjectConfigFromPaths(searchDirs, wsFile);
    let teams: Awaited<ReturnType<typeof listLinearTeamsAndProjectsForExt>>['teams'] = [];
    let teamsError = '';
    if (authenticated) {
      const list = await listLinearTeamsAndProjectsForExt();
      if (list.ok) teams = list.teams;
      else teamsError = list.error || '';
    }
    return {
      authenticated,
      viewer,
      maskedKey,
      linkedProject,
      teams,
      teamsError,
      settingsUrl: LINEAR_SETTINGS_API_URL,
    };
  };

  const openLinearConnectPanel = async () => {
    const panel = await ensureSinglePrBoardPanel();
    await pushBoardData();
    const payload = await buildLinearConnectPayload();
    if (prPanel === panel) {
      panel.webview.postMessage({ type: 'openLinearConnectModal', payload });
    }
  };

  const maybePromptConnectLinearOnStartup = async () => {
    try {
      refreshReposDiscovery();
      if (repos.length === 0) return;
      if (hasLinearApiKey()) return;
      if (context.globalState?.get<boolean>('repos.linearPromptDismissed', false)) return;

      const { dirs, wsFile } = getWorkspacePaths();
      const linked = readLinearProjectConfigFromPaths([...dirs, ...repos.map((r) => r.dir)], wsFile);
      const label = linked
        ? `${linked.teamKey}${linked.projectName ? ` · ${linked.projectName}` : ''}`
        : '';
      const message = label
        ? `Este workspace tiene Linear vinculado (${label}). ¿Deseas conectar tu cuenta de Linear para ver el Backlog y autocompletar códigos?`
        : '¿Deseas conectar Linear en Repos DX para ver el Backlog y autocompletar códigos de tareas al crear ramas y PRs?';

      const pick = await vscode.window.showInformationMessage(
        message,
        'Conectar Linear',
        'Más tarde',
        'No volver a preguntar'
      );
      if (pick === 'Conectar Linear') {
        await openLinearConnectPanel();
      } else if (pick === 'No volver a preguntar') {
        await context.globalState?.update('repos.linearPromptDismissed', true);
      }
    } catch {
      /* optional prompt: never interrupt activation */
    }
  };

  const attachPrPanel = (panel: vscode.WebviewPanel): vscode.WebviewPanel => {
    prPanel = panel;
    panel.title = 'Repos DX · Pull Requests';
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'kanban-icon.svg');
    panel.webview.options = { enableScripts: true };
    panel.webview.html = buildPrBoardAndExplorerHtml(makeNonce());
    panel.onDidDispose(() => {
      if (prPanel === panel) prPanel = null;
    });
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (prPanel !== panel) return;
      if (msg.type === 'ready' || msg.type === 'refreshBoard') {
        const isManual = msg.type === 'refreshBoard';
        await pushBoardData({ force: isManual });
        if (isManual) pushCircuitData();
        return;
      }
      if (msg.type === 'createNewPr') {
        refreshReposDiscovery();
        const targetRepo = (msg.repoDir ? String(msg.repoDir) : '') || activeRepoDir || repos[0]?.dir || '';
        if (targetRepo) {
          const meta = inspectRepoBranchesForCreate(targetRepo);
          const linear = await fetchLinearQuiet(false);
          panel.webview.postMessage({
            type: 'openCreatePrModal',
            meta,
            repos,
            linearIssues: linear.enabled ? linear.issues : [],
            linearProjectLabel: linear.enabled ? linear.projectLabel : '',
          });
        }
        return;
      }
      if (msg.type === 'inspectRepoForCreatePr' && msg.repoDir) {
        const meta = inspectRepoBranchesForCreate(String(msg.repoDir));
        if (prPanel === panel) {
          panel.webview.postMessage({ type: 'createPrRepoMeta', meta });
        }
        return;
      }
      if (msg.type === 'submitCreateBranchPr' && msg.payload) {
        const input = msg.payload as CreateBranchWithPrInput;
        const result = await createBranchWithPrViaRepos(getCliPath(), input);
        if (result.ok) {
          activeRepoDir = path.resolve(input.repoDir);
          currentReviewDetail = null;
          panel.title = 'Repos DX · Pull Requests';
          if (prSidebarView) {
            prSidebarView.webview.postMessage({ type: 'clearReviewDetail' });
          }
          await pushBoardData({ syncRepoFilter: true, force: true });
          await pushCircuitData();
        }
        if (prPanel === panel) {
          panel.webview.postMessage({ type: 'createBranchPrResult', result });
        }
        return;
      }
      if (msg.type === 'openLinearSettingsUrl') {
        await vscode.env.openExternal(vscode.Uri.parse(LINEAR_SETTINGS_API_URL));
        return;
      }
      if (msg.type === 'openLinearConnect') {
        const payload = await buildLinearConnectPayload();
        if (prPanel === panel) {
          panel.webview.postMessage({ type: 'openLinearConnectModal', payload });
        }
        return;
      }
      if (msg.type === 'linearSubmitKey') {
        const res = await validateAndSaveLinearApiKey(String(msg.apiKey || ''));
        if (!res.ok) {
          if (prPanel === panel) {
            panel.webview.postMessage({ type: 'linearKeyResult', ok: false, error: res.error || 'API Key inválida.' });
          }
          return;
        }
        const payload = await buildLinearConnectPayload();
        await pushBoardData({ force: true });
        if (prPanel === panel) {
          panel.webview.postMessage({
            type: 'linearKeyResult',
            ok: true,
            payload,
            message: `Sesión de Linear iniciada como ${res.viewer?.name || 'usuario'}.`,
          });
        }
        return;
      }
      if (msg.type === 'linearLinkProject') {
        const { dirs, wsFile } = getWorkspacePaths();
        const searchDirs = [...dirs, ...repos.map((r) => r.dir)];
        const cfg = (msg.project || null) as ExtensionLinearProjectConfig | null;
        const saved = saveLinearProjectToRootConfigForExt(searchDirs, wsFile, cfg);
        if (!saved.ok) {
          if (prPanel === panel) {
            panel.webview.postMessage({ type: 'linearLinkResult', ok: false, error: saved.error || 'No se pudo guardar.' });
          }
          return;
        }
        await pushBoardData({ force: true });
        if (prPanel === panel) {
          panel.webview.postMessage({
            type: 'linearLinkResult',
            ok: true,
            message: cfg
              ? `Linear vinculado (${cfg.teamKey}${cfg.projectName ? ` · ${cfg.projectName}` : ''}) y Backlog activado.`
              : 'Linear desvinculado del workspace.',
          });
        }
        return;
      }
      if (msg.type === 'linearLogout') {
        clearLinearAuthForExt();
        const payload = await buildLinearConnectPayload();
        await pushBoardData({ force: true });
        if (prPanel === panel) {
          panel.webview.postMessage({ type: 'openLinearConnectModal', payload });
          panel.webview.postMessage({ type: 'toast', message: '✓ Sesión local de Linear cerrada.' });
        }
        return;
      }
      if (msg.type === 'loadPrDetail' && msg.card) {
        const detail = await loadPrDetailData(msg.card as PrBoardCard, msg.commitSha || null);
        if (prPanel === panel) {
          broadcastReviewDetail(detail);
        }
        return;
      }
      if (msg.type === 'reviewUiSync') {
        if (msg.mode === 'board') {
          panel.title = 'Repos DX · Pull Requests';
          currentReviewDetail = null;
          if (prSidebarView) {
            prSidebarView.webview.postMessage({ type: 'clearReviewDetail' });
          }
          return;
        }
        if (typeof msg.activeFileIdx === 'number') currentReviewFileIdx = msg.activeFileIdx;
        if (msg.compareMode === 'guide' || msg.compareMode === 'split') {
          currentReviewCompareMode = msg.compareMode;
        }
        if (prSidebarView) {
          prSidebarView.webview.postMessage({
            type: 'syncReviewUi',
            activeFileIdx: currentReviewFileIdx,
            compareMode: currentReviewCompareMode,
            viewed: Array.isArray(msg.viewed) ? msg.viewed : undefined,
          });
        }
        return;
      }
      if (msg.type === 'openPrNativeDiff') {
        await openNativeGitDiff({
          repoDir: msg.repoDir,
          leftRef: msg.baseRef,
          rightRef: msg.headRef,
          filePath: msg.filePath,
          previousPath: msg.previousPath,
          status: msg.status,
          title: `${path.basename(msg.filePath)} (PR Diff · Guía DX)`,
        });
        setTimeout(() => applyNativeDiffGuideDecorations(), 250);
        return;
      }
      if (msg.type === 'postPrComment') {
        const res = await postPrComment(msg.repoDir, Number(msg.prNumber), String(msg.body || ''));
        if (prPanel === panel) panel.webview.postMessage({ type: 'commentPosted', ok: res.ok, message: res.message });
        return;
      }
      if (msg.type === 'postInlineComment') {
        const res = await postInlinePrComment(
          String(msg.repoDir),
          Number(msg.prNumber),
          String(msg.commitSha || ''),
          String(msg.filePath || ''),
          Number(msg.line || 1),
          String(msg.body || '')
        );
        if (prPanel === panel) panel.webview.postMessage({ type: 'commentPosted', ok: res.ok, message: res.message });
        return;
      }
      if (msg.type === 'submitPendingReview') {
        const res = await submitPendingPrReview(
          String(msg.repoDir),
          Number(msg.prNumber),
          msg.event as 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES',
          String(msg.summary || ''),
          (msg.comments || []) as PendingInlineComment[]
        );
        if (prPanel === panel) {
          panel.webview.postMessage({
            type: 'commentPosted',
            ok: res.ok,
            clearedPending: res.ok,
            message: res.message,
          });
        }
        return;
      }
      if (msg.type === 'prAction' && msg.card) {
        await executePrActionPrompt(
          msg.card as PrBoardCard,
          msg.action as 'merge' | 'return' | 'reject',
          String(msg.draft || '')
        );
      }
    });
    return panel;
  };

  const ensureSinglePrBoardPanel = async (): Promise<vscode.WebviewPanel> => {
    if (prPanel) {
      prPanel.reveal(prPanel.viewColumn ?? vscode.ViewColumn.One, false);
      return prPanel;
    }
    if (prPanelOpening) {
      const existing = await prPanelOpening;
      existing.reveal(existing.viewColumn ?? vscode.ViewColumn.One, false);
      return existing;
    }
    prPanelOpening = (async () => {
      try {
        await closeOrphanPrBoardTabs();
        const restored = prPanel as vscode.WebviewPanel | null;
        if (restored) {
          restored.reveal(restored.viewColumn ?? vscode.ViewColumn.One, false);
          return restored;
        }
        const panel = vscode.window.createWebviewPanel(
          'repos.prBoard',
          'Repos DX · Pull Requests',
          vscode.ViewColumn.One,
          { enableScripts: true, retainContextWhenHidden: true }
        );
        return attachPrPanel(panel);
      } finally {
        prPanelOpening = null;
      }
    })();
    return prPanelOpening;
  };

  const openPrBoardPanel = async (
    openDirectPr?: { repoDir: string; prNumber: number },
    opts: { showBoard?: boolean; compareMode?: 'guide' | 'split'; hideInnerSidebar?: boolean } = {}
  ) => {
    const panel = await ensureSinglePrBoardPanel();

    if (openDirectPr) {
      refreshReposDiscovery();
      const board = await pushBoardData();
      const target = board.cards.find(
        (c) => path.resolve(c.repoDir) === path.resolve(openDirectPr.repoDir) && c.number === openDirectPr.prNumber
      );
      if (target && prPanel === panel) {
        const detail = await loadPrDetailData(target, null);
        if (prPanel === panel) {
          broadcastReviewDetail(detail, {
            compareMode: opts.compareMode,
            hideInnerSidebar: opts.hideInnerSidebar,
          });
        }
      }
    } else {
      if (opts.showBoard !== false) {
        currentReviewDetail = null;
        panel.title = 'Repos DX · Pull Requests';
        panel.webview.postMessage({ type: 'switchToBoard' });
        if (prSidebarView) {
          prSidebarView.webview.postMessage({ type: 'clearReviewDetail' });
        }
      }
      await pushBoardData();
    }
  };

  const openPrReviewPanel = async (
    opts: { repoDir?: string; prNumber?: number; compareMode?: 'guide' | 'split'; hideInnerSidebar?: boolean } = {}
  ) => {
    const panel = await ensureSinglePrBoardPanel();
    const board = await pushBoardData();
    let target: PrBoardCard | null = null;
    if (opts.repoDir && opts.prNumber) {
      target =
        board.cards.find(
          (c) => path.resolve(c.repoDir) === path.resolve(opts.repoDir!) && c.number === opts.prNumber
        ) || null;
    } else if (currentReviewDetail) {
      target =
        board.cards.find(
          (c) =>
            path.resolve(c.repoDir) === path.resolve(currentReviewDetail!.card.repoDir) &&
            c.number === currentReviewDetail!.card.number
        ) || null;
    }
    if (!target) target = pickBestPrCardForReview(board.cards);
    if (!target) {
      panel.title = 'Repos DX · Pull Requests';
      panel.webview.postMessage({ type: 'switchToBoard' });
      return;
    }
    const detail = await loadPrDetailData(target, null);
    if (prPanel === panel) {
      broadcastReviewDetail(detail, {
        compareMode: opts.compareMode || currentReviewCompareMode,
        hideInnerSidebar: opts.hideInnerSidebar,
      });
    }
  };

  // Discreet periodic notification when a new PR is assigned to @me
  const pollAssignedPrNotifications = async () => {
    try {
      refreshReposDiscovery();
      if (repos.length === 0) return;
      const board = await loadPrBoardData(repos);
      const assigned = board.cards.filter((c) => c.assignedToMe);
      prStatusBar.text =
        assigned.length > 0
          ? `$(git-pull-request) repos PRs (${assigned.length})`
          : '$(git-pull-request) repos PRs';
      const nextKeys = new Set(assigned.map((c) => `${c.repoDir}#${c.number}`));
      if (seededNotifications) {
        for (const c of assigned) {
          const key = `${c.repoDir}#${c.number}`;
          if (!knownAssignedPrKeys.has(key)) {
            const pick = await vscode.window.showInformationMessage(
              `Nuevo PR asignado en ${c.repoName}: #${c.number} ${c.title}`,
              'Abrir en Explorador'
            );
            if (pick === 'Abrir en Explorador') {
              await openPrBoardPanel({ repoDir: c.repoDir, prNumber: c.number });
            }
          }
        }
      }
      knownAssignedPrKeys = nextKeys;
      seededNotifications = true;
    } catch {
      /* discreet poll: never interrupt user */
    }
  };

  const pollInterval = setInterval(pollAssignedPrNotifications, 3 * 60 * 1000);
  setTimeout(pollAssignedPrNotifications, 8000);

  // Panel 1: Explorer Sidebar Circuit View
  const circuitProvider: vscode.WebviewViewProvider = {
    resolveWebviewView(view) {
      circuitView = view;
      view.webview.options = { enableScripts: true };
      view.webview.html = buildCircuitSidebarHtml(makeNonce());
      view.onDidDispose(() => {
        if (circuitView === view) circuitView = null;
      });
      view.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'ready' || msg.type === 'refresh') {
          await pushCircuitData();
        } else if (msg.type === 'selectRepo' && msg.repoDir) {
          activeRepoDir = String(msg.repoDir);
          await pushCircuitData();
          emitContextSyncToPrViews(true);
          scheduleBoardRefresh(true);
        } else if (msg.type === 'openPrBoard') {
          await openPrBoardPanel();
        } else if (msg.type === 'openPrDetail' && msg.repoDir && msg.prNumber) {
          await openPrBoardPanel({ repoDir: String(msg.repoDir), prNumber: Number(msg.prNumber) });
        } else if (msg.type === 'copyText' && msg.text) {
          await vscode.env.clipboard.writeText(String(msg.text));
          vscode.window.showInformationMessage(`SHA copiado: ${String(msg.text).slice(0, 10)}`);
        } else if (msg.type === 'checkoutBranch' && msg.repoDir && msg.branch) {
          const res = await checkoutBranchInRepo(String(msg.repoDir), String(msg.branch));
          if (res.ok) vscode.window.showInformationMessage(res.message);
          else vscode.window.showErrorMessage(res.message);
          await pushCircuitData();
        } else if (msg.type === 'cherryPick' && msg.repoDir && msg.sha) {
          const res = await cherryPickCommitInRepo(String(msg.repoDir), String(msg.sha));
          if (res.ok) vscode.window.showInformationMessage(res.message);
          else vscode.window.showErrorMessage(res.message);
          await pushCircuitData();
        } else if (msg.type === 'runCli' && msg.command && msg.repoDir) {
          const cli = getCliPath();
          const fullCmd = String(msg.command).replace(/^repos\b/, cli);
          runInReposTerminal(fullCmd, String(msg.repoDir));
        } else if (msg.type === 'openCommitFileDiff' && msg.repoDir && msg.sha && msg.filePath) {
          await openNativeGitDiff({
            repoDir: String(msg.repoDir),
            leftRef: `${msg.sha}^`,
            rightRef: String(msg.sha),
            filePath: String(msg.filePath),
            status: String(msg.status || 'modified'),
            title: `${path.basename(String(msg.filePath))} (${String(msg.sha).slice(0, 7)})`,
          });
        }
      });
    },
  };

  // Unified Pull Requests Sidebar (`repos-pr-board` -> `repos.prSidebarView`)
  // Opens the central Kanban board automatically when activated, and switches seamlessly
  // into the Commits & Changed Files comparator navigator as soon as a PR is opened.
  const prSidebarProvider: vscode.WebviewViewProvider = {
    resolveWebviewView(view) {
      prSidebarView = view;
      view.webview.options = { enableScripts: true };
      view.webview.html = buildPrSidebarHtml(makeNonce());
      view.onDidDispose(() => {
        if (prSidebarView === view) prSidebarView = null;
      });
      view.onDidChangeVisibility(() => {
        if (!view.visible) return;
        if (currentReviewDetail) {
          ensureSinglePrBoardPanel().then(() => {
            if (currentReviewDetail) broadcastReviewDetail(currentReviewDetail, { activeFileIdx: currentReviewFileIdx, hideInnerSidebar: true });
          });
        } else {
          openPrBoardPanel(undefined, { showBoard: true });
        }
      });
      view.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'ready') {
          if (currentReviewDetail) {
            await pushBoardData();
            broadcastReviewDetail(currentReviewDetail, { activeFileIdx: currentReviewFileIdx, hideInnerSidebar: true });
          } else {
            await openPrBoardPanel(undefined, { showBoard: true });
          }
        } else if (msg.type === 'refresh') {
          await pushBoardData({ force: true });
          if (currentReviewDetail) {
            const detail = await loadPrDetailData(currentReviewDetail.card, currentReviewDetail.selectedCommitSha);
            broadcastReviewDetail(detail, { activeFileIdx: currentReviewFileIdx, hideInnerSidebar: true });
          }
        } else if (msg.type === 'openBoard') {
          await openPrBoardPanel(undefined, { showBoard: true });
        } else if (msg.type === 'createNewPr' || msg.type === 'createPrFromLinear') {
          refreshReposDiscovery();
          const target = (msg.repoDir ? String(msg.repoDir) : '') || activeRepoDir || repos[0]?.dir || '';
          if (!target) {
            vscode.window.showWarningMessage('No se detectó ningún repositorio Git en el workspace.');
            return;
          }
          const panel = await ensureSinglePrBoardPanel();
          await pushBoardData();
          const meta = inspectRepoBranchesForCreate(target);
          const linear = await fetchLinearQuiet(false);
          const initialIssue =
            msg.type === 'createPrFromLinear' && msg.issue ? (msg.issue as ExtensionLinearIssue) : undefined;
          panel.webview.postMessage({
            type: 'openCreatePrModal',
            meta,
            repos,
            linearIssues: linear.enabled ? linear.issues : [],
            linearProjectLabel: linear.enabled ? linear.projectLabel : '',
            initialIssue,
          });
        } else if (msg.type === 'openLinearConnect') {
          await openLinearConnectPanel();
        } else if ((msg.type === 'selectPr' || msg.type === 'openPrDetail') && msg.repoDir && msg.prNumber) {
          await openPrReviewPanel({
            repoDir: String(msg.repoDir),
            prNumber: Number(msg.prNumber),
            hideInnerSidebar: true,
          });
        } else if (msg.type === 'selectCommit' && currentReviewDetail) {
          await ensureSinglePrBoardPanel();
          const detail = await loadPrDetailData(currentReviewDetail.card, msg.commitSha ? String(msg.commitSha) : null);
          broadcastReviewDetail(detail, { activeFileIdx: 0, hideInnerSidebar: true });
        } else if (msg.type === 'selectFile' && currentReviewDetail) {
          currentReviewFileIdx = Number(msg.fileIdx) || 0;
          const panel = await ensureSinglePrBoardPanel();
          panel.title = `Repos DX · PR #${currentReviewDetail.card.number}`;
          panel.webview.postMessage({
            type: 'setReviewSelection',
            activeFileIdx: currentReviewFileIdx,
            hideInnerSidebar: true,
          });
        } else if (msg.type === 'focusCentralReview') {
          const viewMode = msg.viewMode === 'split' ? 'split' : 'guide';
          currentReviewCompareMode = viewMode;
          if (typeof msg.fileIdx === 'number') currentReviewFileIdx = msg.fileIdx;
          if (currentReviewDetail) {
            const panel = await ensureSinglePrBoardPanel();
            panel.title = `Repos DX · PR #${currentReviewDetail.card.number}`;
            panel.webview.postMessage({
              type: 'setReviewSelection',
              activeFileIdx: currentReviewFileIdx,
              compareMode: viewMode,
              hideInnerSidebar: true,
            });
          } else {
            await openPrReviewPanel({ compareMode: viewMode, hideInnerSidebar: true });
          }
        } else if (msg.type === 'openNativeDiffAt' && currentReviewDetail) {
          const idx = Number(msg.fileIdx) || 0;
          const file = currentReviewDetail.files[idx];
          if (file) {
            const card = currentReviewDetail.card;
            const sha = currentReviewDetail.selectedCommitSha;
            await openNativeGitDiff({
              repoDir: card.repoDir,
              leftRef: sha ? `${sha}^` : `origin/${card.baseRefName}`,
              rightRef: sha || `origin/${card.headRefName}`,
              filePath: file.filePath,
              previousPath: file.previousPath,
              status: file.status,
              title: `${path.basename(file.filePath)} (PR #${card.number} · Guía DX)`,
            });
            setTimeout(() => applyNativeDiffGuideDecorations(), 250);
          }
        } else if (msg.type === 'syncViewed' && prPanel) {
          prPanel.webview.postMessage({
            type: 'setReviewSelection',
            viewed: Array.isArray(msg.viewed) ? msg.viewed : [],
          });
        } else if (msg.type === 'prAction' && currentReviewDetail) {
          await executePrActionPrompt(
            currentReviewDetail.card,
            msg.action as 'merge' | 'return' | 'reject'
          );
        }
      });
    },
  };

  // Live Git FileSystemWatchers for automatic circuit, PR branch & Source Control sync
  const gitHeadWatcher = vscode.workspace.createFileSystemWatcher('**/.git/HEAD');
  const gitRefsWatcher = vscode.workspace.createFileSystemWatcher('**/.git/refs/**');
  gitHeadWatcher.onDidChange(scheduleCircuitRefresh);
  gitHeadWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidChange(scheduleCircuitRefresh);
  gitRefsWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidDelete(scheduleCircuitRefresh);

  // Watch the `.code-workspace` file itself so `repos focus` / `show` / `hide` re-syncs Source Control immediately
  let wsFileWatchListener: (() => void) | null = null;
  const currentWsFile = getWorkspacePaths().wsFile;
  if (currentWsFile && fs.existsSync(currentWsFile)) {
    wsFileWatchListener = () => {
      scheduleScmSync(300);
      // Secondary retry after VS Code finishes processing folder reload
      setTimeout(() => syncBuiltinGitScm(), 1400);
    };
    try {
      fs.watchFile(currentWsFile, { interval: 800, persistent: false }, wsFileWatchListener);
    } catch {
      wsFileWatchListener = null;
    }
  }

  // Live CLI <-> DX context file watcher (reacts immediately to `repos` TUI key `t`, `switch`, `focus`, `terminal`)
  const dxCtxPath = dxContextFilePath();
  let dxFsWatcher: fs.FSWatcher | null = null;
  try {
    fs.mkdirSync(path.dirname(dxCtxPath), { recursive: true });
    dxFsWatcher = fs.watch(path.dirname(dxCtxPath), (_eventType, filename) => {
      if (!filename || String(filename).includes('dx-context.json')) {
        checkDxContextFile();
      }
    });
  } catch {
    dxFsWatcher = null;
  }
  const dxWatchFileListener = () => checkDxContextFile();
  try {
    fs.watchFile(dxCtxPath, { interval: 700, persistent: false }, dxWatchFileListener);
  } catch {
    /* ignore */
  }

  // Optional VS Code Integrated Terminal Shell Integration sync (VS Code 1.93+)
  const terminalDisposables: vscode.Disposable[] = [];
  const syncFromTerminal = (terminal?: vscode.Terminal) => {
    const cwdFsPath = terminal?.shellIntegration?.cwd?.fsPath;
    if (cwdFsPath) {
      applyExternalRepoContext(cwdFsPath, { syncRepoFilter: true });
    }
  };
  if (typeof vscode.window.onDidChangeActiveTerminal === 'function') {
    terminalDisposables.push(vscode.window.onDidChangeActiveTerminal((term) => syncFromTerminal(term)));
  }
  if (typeof vscode.window.onDidChangeTerminalShellIntegration === 'function') {
    terminalDisposables.push(
      vscode.window.onDidChangeTerminalShellIntegration((ev) => syncFromTerminal(ev.terminal))
    );
  }
  if (typeof vscode.window.onDidStartTerminalShellExecution === 'function') {
    terminalDisposables.push(
      vscode.window.onDidStartTerminalShellExecution((ev) => syncFromTerminal(ev.terminal))
    );
  }
  if (typeof vscode.window.onDidEndTerminalShellExecution === 'function') {
    terminalDisposables.push(
      vscode.window.onDidEndTerminalShellExecution((ev) => {
        const cwdFsPath = ev.terminal?.shellIntegration?.cwd?.fsPath;
        if (cwdFsPath) {
          // Force refresh after shell command finishes (e.g. `git checkout`, `repos switch`, `cd`)
          applyExternalRepoContext(cwdFsPath, { syncRepoFilter: false, forceRefresh: true });
        }
      })
    );
  }

  context.subscriptions.push(
    prStatusBar,
    focusStatusBar,
    nativeDiffGuideDecoration,
    gitHeadWatcher,
    gitRefsWatcher,
    ...terminalDisposables,
    vscode.window.onDidChangeVisibleTextEditors(() => applyNativeDiffGuideDecorations()),
    vscode.languages.registerHoverProvider(
      { scheme: 'repos-git' },
      {
        provideHover(document, position) {
          const params = new URLSearchParams(document.uri.query);
          const repoDir = params.get('repo') || '';
          const filePath = params.get('file') || '';
          if (!repoDir || !filePath) return undefined;
          const analysis = reviewFileAnalysisCache.get(analysisKeyFor(repoDir, filePath));
          if (!analysis) return undefined;
          const line1 = position.line + 1;
          const md = new vscode.MarkdownString();
          md.appendMarkdown(`**Repos DX · Guía Inteligente** — \`${analysis.kindLabel}\`\n\n`);
          if (analysis.infra.isInfrastructure) {
            md.appendMarkdown(`⚙ **Infraestructura (${analysis.infra.category}):** ${analysis.infra.reason || 'Cambio de configuración/infraestructura'}\n\n`);
          }
          if (analysis.brokenRefs && analysis.brokenRefs.length > 0) {
            md.appendMarkdown(`⚠ **Referencias posiblemente rotas (${analysis.brokenRefs.length}):** ${analysis.brokenRefs.slice(0, 3).map((b) => `\`${b.file}:${b.line}\``).join(', ')}\n\n`);
          }
          const nearHunk = (analysis.hunks || []).find(
            (h) => line1 >= Math.max(1, h.newStart - 2) && line1 <= h.newStart + Math.max(1, h.newCount) + 2
          );
          if (nearHunk) {
            md.appendMarkdown(`**Cambio en L${nearHunk.anchorNewLine}:** ${nearHunk.summary}\n\n`);
            if (nearHunk.removedLines.length > 0) {
              md.appendMarkdown('*Antes:*\n');
              md.appendCodeblock(nearHunk.removedLines.slice(0, 8).join('\n'), 'diff');
            }
            if (nearHunk.addedLines.length > 0) {
              md.appendMarkdown('*Después:*\n');
              md.appendCodeblock(nearHunk.addedLines.slice(0, 8).join('\n'), 'diff');
            }
            if (nearHunk.suggestedComments && nearHunk.suggestedComments.length > 0) {
              md.appendMarkdown(`*Sugerencia:* ${nearHunk.suggestedComments[0].text}\n`);
            }
          }
          return new vscode.Hover(md);
        },
      }
    ),
    {
      dispose: () => {
        clearInterval(pollInterval);
        if (refreshTimer) clearTimeout(refreshTimer);
        if (boardRefreshTimer) clearTimeout(boardRefreshTimer);
        if (scmSyncTimer) clearTimeout(scmSyncTimer);
        if (gitStateSub) {
          try { gitStateSub.dispose(); } catch { /* ignore */ }
        }
        if (wsFileWatchListener && currentWsFile) {
          try { fs.unwatchFile(currentWsFile, wsFileWatchListener); } catch { /* ignore */ }
        }
        if (dxFsWatcher) {
          try { dxFsWatcher.close(); } catch { /* ignore */ }
        }
        try { fs.unwatchFile(dxCtxPath, dxWatchFileListener); } catch { /* ignore */ }
      },
    },
    vscode.workspace.registerTextDocumentContentProvider('repos-git', new ReposGitContentProvider()),
    vscode.window.registerWebviewPanelSerializer('repos.prBoard', {
      async deserializeWebviewPanel(panel) {
        if (prPanel && prPanel !== panel) {
          panel.dispose();
          prPanel.reveal(prPanel.viewColumn ?? vscode.ViewColumn.One, false);
          return;
        }
        attachPrPanel(panel);
        await pushBoardData();
      },
    }),
    vscode.window.registerWebviewViewProvider('repos.circuitView', circuitProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.registerWebviewViewProvider('repos.prSidebarView', prSidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('repos.openPrBoard', () => openPrBoardPanel(undefined, { showBoard: true })),
    vscode.commands.registerCommand('repos.openPrReview', () => openPrReviewPanel()),
    vscode.commands.registerCommand('repos.refreshCircuit', () => pushCircuitData()),
    vscode.commands.registerCommand('repos.syncSourceControl', () => syncBuiltinGitScm({ notify: true })),
    vscode.commands.registerCommand('repos.connectLinear', () => openLinearConnectPanel()),
    vscode.commands.registerCommand('repos.openCopyExplorer', () => {
      refreshReposDiscovery();
      const target = activeRepoDir || repos[0]?.dir || process.cwd();
      runInReposTerminal(`${getCliPath()} copy`, target);
    }),
    vscode.commands.registerCommand('repos.copyFromExplorer', (uri?: vscode.Uri, uris?: vscode.Uri[]) => {
      refreshReposDiscovery();
      const picked = (uris && uris.length ? uris : uri ? [uri] : []).filter((u) => u && u.scheme === 'file');
      if (picked.length === 0) {
        const target = activeRepoDir || repos[0]?.dir || process.cwd();
        runInReposTerminal(`${getCliPath()} copy`, target);
        return;
      }
      const firstPath = path.resolve(picked[0].fsPath);
      const ownerRepo = repos.find((r) => {
        const rel = path.relative(r.dir, firstPath);
        return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
      });
      const cwd = ownerRepo ? ownerRepo.dir : path.dirname(firstPath);
      const relList = picked.map((u) => path.relative(cwd, path.resolve(u.fsPath)).replace(/\\/g, '/') || '.');
      const arg = relList.join(',');
      runInReposTerminal(`${getCliPath()} copy "${arg}"`, cwd);
    }),
    vscode.commands.registerCommand('repos.focusQuickPick', async () => {
      refreshReposDiscovery();
      const target = activeRepoDir || repos[0]?.dir || process.cwd();
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'repos focus', description: 'Explorar y cambiar carpeta enfocada de esta rama' },
          { label: 'repos into', description: 'Sincronizar foco local con el foco inicial de la rama' },
          { label: 'repos unfocus', description: 'Quitar focus local y volver a la raíz del repo' },
        ],
        { placeHolder: 'Gestionar enfoque de carpeta (focus)' }
      );
      if (picked) {
        runInReposTerminal(picked.label.replace(/^repos\b/, getCliPath()), target);
      }
    }),
    vscode.commands.registerCommand('repos.pruneStaleBranches', () => {
      refreshReposDiscovery();
      const target = activeRepoDir || repos[0]?.dir || process.cwd();
      runInReposTerminal(`${getCliPath()} pr br`, target);
    }),
    vscode.commands.registerCommand('repos.runCliCommand', async () => {
      refreshReposDiscovery();
      const target = activeRepoDir || repos[0]?.dir || process.cwd();
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'repos', description: 'Abrir panel principal TUI' },
          { label: 'repos new branch', description: 'Crear nueva rama + PR draft' },
          { label: 'repos commit', description: 'Asistente de commit y push' },
          { label: 'repos focus', description: 'Enfocar subcarpeta por rama' },
          { label: 'repos to', description: 'Enviar cambios a rama de pruebas' },
          { label: 'repos copy', description: 'Copiar/mover archivos entre repos o ramas' },
          { label: 'repos pr br', description: 'Limpiar ramas locales sin remoto' },
          { label: 'repos doctor', description: 'Diagnóstico asistido del repositorio' },
          { label: 'repos config', description: 'Panel de configuración por repo y rama' },
          { label: 'repos upgrade', description: 'Actualizar CLI y extensión de VS Code' },
        ],
        { placeHolder: 'Selecciona un comando de repos para ejecutar en terminal' }
      );
      if (picked) {
        const full = picked.label.replace(/^repos\b/, getCliPath());
        runInReposTerminal(full, target);
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      pushCircuitData();
      scheduleScmSync(250);
      setTimeout(() => syncBuiltinGitScm(), 1500);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      const autoFollow = vscode.workspace.getConfiguration('repos').get<boolean>('autoFollowActiveEditor', true);
      if (autoFollow && editor && editor.document.uri.scheme === 'file') {
        const fsPath = path.resolve(editor.document.uri.fsPath);
        const match = repos.find((r) => {
          const rel = path.relative(r.dir, fsPath);
          return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
        });
        if (match && match.dir !== activeRepoDir) {
          activeRepoDir = match.dir;
          pushCircuitData();
          return;
        }
      }
      updateFocusStatusBar(editor);
    })
  );

  // Initial lightweight status-bar, console context & Source Control auto-sync
  refreshReposDiscovery();
  checkDxContextFile({ initial: true });
  updateFocusStatusBar();
  scheduleScmSync(400);
  setTimeout(() => syncBuiltinGitScm(), 2200);
  setTimeout(() => { void maybePromptConnectLinearOnStartup(); }, 3500);
}

export function deactivate(): void {
  /* nothing to clean up */
}
