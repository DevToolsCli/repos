import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  checkoutBranchInRepo,
  cherryPickCommitInRepo,
  DiscoveredRepo,
  discoverWorkspaceRepos,
  executePrActionViaRepos,
  loadPrBoardData,
  loadPrDetailData,
  loadRepoCircuitData,
  PendingInlineComment,
  postInlinePrComment,
  postPrComment,
  PrBoardCard,
  submitPendingPrReview,
} from './gitBridge.ts';
import { buildCircuitSidebarHtml } from './webviews/circuitSidebarHtml.ts';
import { buildPrBoardAndExplorerHtml } from './webviews/prBoardHtml.ts';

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
  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, opts.title);
}

export function activate(context: vscode.ExtensionContext): void {
  let repos: DiscoveredRepo[] = [];
  let activeRepoDir: string | null = null;
  let circuitView: vscode.WebviewView | null = null;
  let prPanel: vscode.WebviewPanel | null = null;
  let knownAssignedPrKeys = new Set<string>();
  let seededNotifications = false;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  const prStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  prStatusBar.command = 'repos.openPrBoard';
  prStatusBar.text = '$(git-pull-request) repos PRs';
  prStatusBar.tooltip = 'Abrir Tablero de PRs y Explorador Inteligente de repos';
  prStatusBar.show();

  const focusStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  focusStatusBar.command = 'repos.focusQuickPick';
  focusStatusBar.tooltip = 'Gestionar focus de carpeta de la rama actual (repos focus / into / unfocus)';

  const refreshReposDiscovery = (): DiscoveredRepo[] => {
    const { dirs, wsFile } = getWorkspacePaths();
    repos = discoverWorkspaceRepos(dirs, wsFile);
    if (!activeRepoDir || !repos.some((r) => path.resolve(r.dir) === path.resolve(activeRepoDir!))) {
      activeRepoDir = repos[0]?.dir || null;
    }
    return repos;
  };

  const updateFocusStatusBar = (activeEditor?: vscode.TextEditor) => {
    const repo = repos.find((r) => activeRepoDir && path.resolve(r.dir) === path.resolve(activeRepoDir)) || repos[0];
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
    if (!circuitView) return;
    const limit = vscode.workspace.getConfiguration('repos').get<number>('commitLimit', 50);
    const payload = await loadRepoCircuitData(repos, activeRepoDir, limit);
    if (payload.activeRepo) activeRepoDir = payload.activeRepo.dir;
    updateFocusStatusBar();
    prStatusBar.text =
      payload.assignedPrCount > 0
        ? `$(git-pull-request) repos PRs (${payload.assignedPrCount})`
        : '$(git-pull-request) repos PRs';
    circuitView.webview.postMessage({ type: 'circuitData', payload });
  };

  const scheduleCircuitRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      pushCircuitData();
    }, 450);
  };

  const pushBoardData = async () => {
    if (!prPanel) return;
    refreshReposDiscovery();
    const payload = await loadPrBoardData(repos);
    prPanel.webview.postMessage({ type: 'boardData', payload });
  };

  const openPrBoardPanel = async (openDirectPr?: { repoDir: string; prNumber: number }) => {
    if (!prPanel) {
      prPanel = vscode.window.createWebviewPanel(
        'repos.prBoard',
        'Repos · Tablero de PRs',
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
      );
      prPanel.webview.html = buildPrBoardAndExplorerHtml(makeNonce());
      prPanel.onDidDispose(() => {
        prPanel = null;
      });
      prPanel.webview.onDidReceiveMessage(async (msg) => {
        if (!prPanel) return;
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
          prPanel.webview.postMessage({ type: 'prDetailData', payload: detail });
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
            title: `${path.basename(msg.filePath)} (PR Diff)`,
          });
          return;
        }
        if (msg.type === 'postPrComment') {
          const res = await postPrComment(msg.repoDir, Number(msg.prNumber), String(msg.body || ''));
          prPanel.webview.postMessage({ type: 'commentPosted', ok: res.ok, message: res.message });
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
          prPanel.webview.postMessage({ type: 'commentPosted', ok: res.ok, message: res.message });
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
          prPanel.webview.postMessage({
            type: 'commentPosted',
            ok: res.ok,
            clearedPending: res.ok,
            message: res.message,
          });
          return;
        }
        if (msg.type === 'prAction' && msg.card) {
          const card = msg.card as PrBoardCard;
          const action = msg.action as 'merge' | 'return' | 'reject';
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
              value: String(msg.draft || ''),
            });
            if (!reason) return;
            text = reason;
          }
          const res = await executePrActionViaRepos(getCliPath(), card.repoDir, action, card.number, text);
          prPanel.webview.postMessage({ type: 'toast', message: `${res.ok ? '✓' : '✖'} ${res.message}` });
          if (res.ok) {
            await pushBoardData();
            await pushCircuitData();
          }
        }
      });
    } else {
      prPanel.reveal(vscode.ViewColumn.One);
    }

    if (openDirectPr) {
      refreshReposDiscovery();
      const board = await loadPrBoardData(repos);
      prPanel.webview.postMessage({ type: 'boardData', payload: board });
      const target = board.cards.find(
        (c) => path.resolve(c.repoDir) === path.resolve(openDirectPr.repoDir) && c.number === openDirectPr.prNumber
      );
      if (target) {
        const detail = await loadPrDetailData(target, null);
        prPanel.webview.postMessage({ type: 'prDetailData', payload: detail });
      }
    } else {
      await pushBoardData();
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

  // Live Git FileSystemWatchers for automatic circuit refresh
  const gitHeadWatcher = vscode.workspace.createFileSystemWatcher('**/.git/HEAD');
  const gitRefsWatcher = vscode.workspace.createFileSystemWatcher('**/.git/refs/**');
  gitHeadWatcher.onDidChange(scheduleCircuitRefresh);
  gitHeadWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidChange(scheduleCircuitRefresh);
  gitRefsWatcher.onDidCreate(scheduleCircuitRefresh);
  gitRefsWatcher.onDidDelete(scheduleCircuitRefresh);

  context.subscriptions.push(
    prStatusBar,
    focusStatusBar,
    gitHeadWatcher,
    gitRefsWatcher,
    { dispose: () => { clearInterval(pollInterval); if (refreshTimer) clearTimeout(refreshTimer); } },
    vscode.workspace.registerTextDocumentContentProvider('repos-git', new ReposGitContentProvider()),
    vscode.window.registerWebviewViewProvider('repos.circuitView', circuitProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('repos.openPrBoard', () => openPrBoardPanel()),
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

  // Initial lightweight status-bar setup
  refreshReposDiscovery();
  updateFocusStatusBar();
}

export function deactivate(): void {
  /* nothing to clean up */
}
