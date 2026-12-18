import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  checkoutBranchInRepo,
  cherryPickCommitInRepo,
  DiscoveredRepo,
  discoverWorkspaceRepos,
  dxContextFilePath,
  executePrActionViaRepos,
  loadPrBoardData,
  loadPrDetailData,
  loadRepoCircuitData,
  PendingInlineComment,
  postInlinePrComment,
  postPrComment,
  PrBoardCard,
  PrDetailPayload,
  readDxContext,
  resolveGitRepoDirForPath,
  submitPendingPrReview,
} from './gitBridge.ts';
import { SmartFileAnalysis } from './diffAnalyzer.ts';
import { buildCircuitSidebarHtml } from './webviews/circuitSidebarHtml.ts';
import { buildPrBoardAndExplorerHtml } from './webviews/prBoardHtml.ts';
import { buildPrReviewSidebarHtml } from './webviews/prReviewSidebarHtml.ts';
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
  let prReviewSidebarView: vscode.WebviewView | null = null;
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
      activeRepoDir = repos[0]?.dir || null;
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

  const pushBoardData = async (opts: { syncRepoFilter?: boolean } = {}) => {
    refreshReposDiscovery();
    const raw = await loadPrBoardData(repos);
    latestBoardCards = raw.cards || [];
    const ctxMeta = buildActiveContextPayload(Boolean(opts.syncRepoFilter));
    const payload = { ...raw, ...ctxMeta };
    if (prPanel) prPanel.webview.postMessage({ type: 'boardData', payload });
    if (prSidebarView) prSidebarView.webview.postMessage({ type: 'boardData', payload });
    if (prReviewSidebarView) prReviewSidebarView.webview.postMessage({ type: 'boardData', payload });
    return payload;
  };

  const scheduleBoardRefresh = (syncRepoFilter = false) => {
    if (boardRefreshTimer) clearTimeout(boardRefreshTimer);
    boardRefreshTimer = setTimeout(() => {
      boardRefreshTimer = null;
      if (prPanel || prSidebarView || prReviewSidebarView) {
        pushBoardData({ syncRepoFilter });
      }
    }, 350);
  };

  const scheduleCircuitRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      pushCircuitData();
      if (prPanel || prSidebarView || prReviewSidebarView) {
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
    if (prPanel) {
      prPanel.title = `Repos DX · PR #${detail.card.number}`;
      prPanel.webview.postMessage({
        type: 'prDetailData',
        payload: detail,
        activeFileIdx: currentReviewFileIdx,
        compareMode: currentReviewCompareMode,
        hideInnerSidebar: opts.hideInnerSidebar,
      });
    }
    if (prReviewSidebarView) {
      prReviewSidebarView.webview.postMessage({
        type: 'prDetailData',
        payload: detail,
        activeFileIdx: currentReviewFileIdx,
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
    const res = await executePrActionViaRepos(getCliPath(), card.repoDir, action, card.number, text);
    if (prPanel) {
      prPanel.webview.postMessage({ type: 'toast', message: `${res.ok ? '✓' : '✖'} ${res.message}` });
    } else if (res.ok) {
      vscode.window.showInformationMessage(res.message);
    } else {
      vscode.window.showErrorMessage(res.message);
    }
    if (res.ok) {
      await pushBoardData();
      await pushCircuitData();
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
        await pushBoardData();
        return;
      }
      if (msg.type === 'createNewPr' && msg.repoDir) {
        runInReposTerminal(`${getCliPath()} new pr`, String(msg.repoDir));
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
          return;
        }
        if (typeof msg.activeFileIdx === 'number') currentReviewFileIdx = msg.activeFileIdx;
        if (prReviewSidebarView) {
          prReviewSidebarView.webview.postMessage({
            type: 'syncReviewUi',
            activeFileIdx: currentReviewFileIdx,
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
        panel.title = 'Repos DX · Pull Requests';
        panel.webview.postMessage({ type: 'switchToBoard' });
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

  // Panel 2 Sidebar companion inside its own Activity Bar section (`repos-pr-board`)
  // Opening or switching to this Activity Bar section automatically displays the Kanban Board in the central VS Code editor area.
  const prSidebarProvider: vscode.WebviewViewProvider = {
    resolveWebviewView(view) {
      prSidebarView = view;
      view.webview.options = { enableScripts: true };
      view.webview.html = buildPrSidebarHtml(makeNonce());
      view.onDidDispose(() => {
        if (prSidebarView === view) prSidebarView = null;
      });
      view.onDidChangeVisibility(() => {
        if (view.visible) {
          openPrBoardPanel(undefined, { showBoard: true });
        }
      });
      view.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'ready') {
          await openPrBoardPanel(undefined, { showBoard: true });
        } else if (msg.type === 'refresh') {
          await pushBoardData();
        } else if (msg.type === 'openBoard') {
          await openPrBoardPanel(undefined, { showBoard: true });
        } else if (msg.type === 'createNewPr') {
          refreshReposDiscovery();
          const target = (msg.repoDir ? String(msg.repoDir) : '') || activeRepoDir || repos[0]?.dir || process.cwd();
          runInReposTerminal(`${getCliPath()} new pr`, target);
        } else if (msg.type === 'openPrDetail' && msg.repoDir && msg.prNumber) {
          await openPrBoardPanel({ repoDir: String(msg.repoDir), prNumber: Number(msg.prNumber) });
        }
      });
    },
  };

  // Panel 3 Sidebar companion inside its own Activity Bar section (`repos-pr-review`)
  // Provides native VS Code PR selector, commit navigator, and changed files list synced with the single central DX comparator.
  const prReviewSidebarProvider: vscode.WebviewViewProvider = {
    resolveWebviewView(view) {
      prReviewSidebarView = view;
      view.webview.options = { enableScripts: true };
      view.webview.html = buildPrReviewSidebarHtml(makeNonce());
      view.onDidDispose(() => {
        if (prReviewSidebarView === view) prReviewSidebarView = null;
      });
      view.onDidChangeVisibility(() => {
        if (view.visible) {
          openPrReviewPanel({ hideInnerSidebar: true });
        }
      });
      view.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'ready') {
          await openPrReviewPanel({ hideInnerSidebar: true });
        } else if (msg.type === 'refresh') {
          await openPrReviewPanel({ hideInnerSidebar: true });
        } else if (msg.type === 'openBoard') {
          await openPrBoardPanel(undefined, { showBoard: true });
        } else if (msg.type === 'selectPr' && msg.repoDir && msg.prNumber) {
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

  // Live Git FileSystemWatchers for automatic circuit & PR branch sync
  const gitHeadWatcher = vscode.workspace.createFileSystemWatcher('**/.git/HEAD');
  const gitRefsWatcher = vscode.workspace.createFileSystemWatcher('**/.git/refs/**');
  gitHeadWatcher.onDidChange(scheduleCircuitRefresh);
  gitHeadWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidChange(scheduleCircuitRefresh);
  gitRefsWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidDelete(scheduleCircuitRefresh);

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
    vscode.window.registerWebviewViewProvider('repos.prReviewSidebarView', prReviewSidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('repos.openPrBoard', () => openPrBoardPanel(undefined, { showBoard: true })),
    vscode.commands.registerCommand('repos.openPrReview', () => openPrReviewPanel()),
    vscode.commands.registerCommand('repos.refreshCircuit', () => pushCircuitData()),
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

  // Initial lightweight status-bar & console context setup
  refreshReposDiscovery();
  checkDxContextFile({ initial: true });
  updateFocusStatusBar();
}

export function deactivate(): void {
  /* nothing to clean up */
}
