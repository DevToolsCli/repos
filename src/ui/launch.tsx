import React, { useEffect, useState } from 'react';
import { Box, render, useApp, useStdout } from 'ink';
import { PullConflictContext } from '../core/branch.ts';
import { CopyOperationMode, ExecuteCopyResult, ResolvedCopyTarget } from '../core/copy.ts';
import path from 'node:path';
import { writeDxContext } from '../core/dxContext.ts';
import { gitOut, isSamePath, openInteractiveShell, writeCdTarget } from '../core/exec.ts';
import { LinearBacklogIssue } from '../core/linear.ts';
import { triggerNxAutoInstall } from '../core/nx.ts';
import { openRepoTerminal } from '../core/repos.ts';
import { focusSubfolderFor, getCurrentBranch, getRepoPath, getVisibleRepos, loadState } from '../core/state.ts';
import { checkPrerequisites, PrerequisitesReport, runGhInteractiveLogin, saveSetupRecord } from '../core/setup.ts';
import { WorkspaceContext } from '../core/types.ts';
import { CompactConfirm } from './components.tsx';
import { BranchManager, BranchManagerExit } from './views/BranchManager.tsx';
import { CommitFlowView, ConflictResolverView } from './views/CommitFlow.tsx';
import { ConfigPanel } from './views/ConfigPanel.tsx';
import { CopyExplorerView } from './views/CopyExplorerView.tsx';
import { DoctorExit, DoctorView } from './views/DoctorView.tsx';
import { FocusExplorer, FocusExplorerResult } from './views/FocusExplorer.tsx';
import { InitWizard } from './views/InitWizard.tsx';
import { LinearPanelExit, LinearPanelMode, LinearPanelView } from './views/LinearPanelView.tsx';
import { PrHubView, PrInboxView, PrMetaPrompt, PrReturnedView, PrReviewView } from './views/PrViews.tsx';
import { DashboardExitAction, RepoDashboard } from './views/RepoDashboard.tsx';
import { SetupView, SetupWizardExit } from './views/SetupView.tsx';
import { StaleBranchesView, StaleFilterMode } from './views/StaleBranchesView.tsx';
import { ToBranchView, ToFlowExit } from './views/ToBranchView.tsx';

const ENTER_ALT_SCREEN = '\x1b[?1049h\x1b[2J\x1b[H\x1b[?25l';
const EXIT_ALT_SCREEN = '\x1b[?25h\x1b[?1049l';

let altScreenDepth = 0;

function restoreTerminalOnExit(): void {
  if (altScreenDepth > 0 && process.stdout.isTTY) {
    altScreenDepth = 0;
    process.stdout.write(EXIT_ALT_SCREEN);
  }
}

process.on('exit', restoreTerminalOnExit);

const FullScreenFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { stdout } = useStdout();
  const [size, setSize] = useState(() => ({
    cols: stdout?.columns || 80,
    rows: stdout?.rows || 24,
  }));

  useEffect(() => {
    if (!stdout) return;
    const onResize = () => {
      setSize({
        cols: stdout.columns || 80,
        rows: stdout.rows || 24,
      });
    };
    stdout.on('resize', onResize);
    return () => {
      stdout.off('resize', onResize);
    };
  }, [stdout]);

  return (
    <Box flexDirection="column" width={size.cols} height={size.rows} overflow="hidden">
      {children}
    </Box>
  );
};

function runInk<T>(factory: (resolve: (val: T) => void) => React.ReactElement): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    let resolvedValue: T;
    const done = (val: T) => {
      if (!settled) {
        settled = true;
        resolvedValue = val;
      }
    };

    const useAlt = Boolean(process.stdout.isTTY);
    if (useAlt) {
      if (altScreenDepth === 0) process.stdout.write(ENTER_ALT_SCREEN);
      altScreenDepth++;
    }

    const instance = render(<FullScreenFrame>{factory(done)}</FullScreenFrame>, {
      exitOnCtrlC: false,
    });

    const cleanup = () => {
      if (useAlt && altScreenDepth > 0) {
        altScreenDepth--;
        if (altScreenDepth === 0) process.stdout.write(EXIT_ALT_SCREEN);
      }
    };

    instance.waitUntilExit().then(
      () => {
        cleanup();
        resolve(resolvedValue);
      },
      () => {
        cleanup();
        resolve(resolvedValue);
      }
    );
  });
}

const ConfirmWrapper: React.FC<{
  title: string;
  lines: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  defaultSelected?: 'confirm' | 'cancel';
  onDone: (ok: boolean) => void;
}> = ({ title, lines, confirmLabel, cancelLabel, danger, defaultSelected, onDone }) => {
  const { exit } = useApp();
  return (
    <CompactConfirm
      title={title}
      lines={lines}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      danger={danger}
      defaultSelected={defaultSelected}
      onResult={(ok) => {
        onDone(ok);
        exit();
      }}
    />
  );
};

export async function runConfirmModal(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  defaultSelected?: 'confirm' | 'cancel';
}): Promise<boolean> {
  const res = await runInk<boolean>((done) => (
    <ConfirmWrapper
      title={opts.title}
      lines={[`  ${opts.message}`]}
      confirmLabel={opts.confirmLabel}
      cancelLabel={opts.cancelLabel}
      danger={opts.danger}
      defaultSelected={opts.defaultSelected}
      onDone={done}
    />
  ));
  return Boolean(res);
}

export async function runAutoUpdatePrompt(): Promise<boolean> {
  const res = await runInk<boolean>((done) => (
    <ConfirmWrapper
      title="repos · Auto-actualización (primera vez)"
      lines={[
        '  ¿Deseas activar las actualizaciones automáticas en segundo plano?',
        '  Comprueba nuevas versiones cada 6h sin bloquear tu terminal (CLI + extensión VS Code).',
        '  Puedes activarlo o desactivarlo luego en [Acciones] → Actualizar/Instalar o con "repos upgrade".',
      ]}
      confirmLabel="Sí, activar"
      cancelLabel="No, mantener manual"
      danger={false}
      defaultSelected="confirm"
      onDone={done}
    />
  ));
  return Boolean(res);
}

export async function runMassSyncWarning(ctx: WorkspaceContext): Promise<boolean> {
  return runConfirmModal({
    title: `⚠ SYNC MASIVO · ${ctx.config.org || ctx.rootName} · TODAS las ramas`,
    message: 'Actualiza todas las ramas locales con remoto (fast-forward seguro). Sin TTY usa --accept.',
    confirmLabel: 'Confirmar y sincronizar',
  });
}

export async function runRepoDashboard(ctx: WorkspaceContext): Promise<void> {
  const action = await runInk<DashboardExitAction>((done) => (
    <RepoDashboard ctx={ctx} initialMode="menu" onExit={done} />
  ));
  if (!action || action.type === 'exit') {
    if (ctx.mode === 'root') {
      const visible = getVisibleRepos(ctx);
      const hasVisibleSubRepo = [...visible].some((r) => r !== ctx.rootName);
      if (!hasVisibleSubRepo) {
        const rootBranch = getCurrentBranch(ctx.rootDir);
        const rootFocus = rootBranch ? focusSubfolderFor(ctx, ctx.rootName, rootBranch, loadState(ctx)) : null;
        const targetDir = rootFocus ? path.join(ctx.rootDir, rootFocus) : ctx.rootDir;
        if (!isSamePath(process.cwd(), targetDir)) {
          writeDxContext({
            repoDir: ctx.rootDir,
            repoName: ctx.rootName,
            targetDir,
            branch: rootBranch,
            source: 'dashboard-root',
          });
          if (!writeCdTarget(targetDir)) {
            openInteractiveShell(targetDir);
          }
        }
      }
    }
    return;
  }
  if (action.type === 'terminal') {
    const baseDir = getRepoPath(ctx, action.repo);
    triggerNxAutoInstall(baseDir);
    const branch = getCurrentBranch(baseDir);
    const focus = branch ? focusSubfolderFor(ctx, action.repo, branch, loadState(ctx)) : null;
    const targetDir = focus ? path.join(baseDir, focus) : baseDir;
    writeDxContext({
      repoDir: baseDir,
      repoName: action.repo,
      targetDir,
      branch,
      source: 'tui-t',
    });
    if (!writeCdTarget(targetDir)) {
      openRepoTerminal(ctx, action.repo);
    }
    return;
  }
  if (action.type === 'pr-inbox') {
    await runPrInbox(ctx, getRepoPath(ctx, action.repo), action.repo);
    return;
  }
  if (action.type === 'subview') {
    if (action.view === 'init') {
      await runInitWizard(ctx);
      return;
    }
    if (action.view === 'config') {
      await runConfigPanel(ctx);
      return;
    }
    if (action.view === 'linear') {
      await runLinearPanel(ctx, 'auto');
      return;
    }
    if (action.view === 'prune-branches') {
      await runStaleBranchesCleanup(ctx, { allRepos: !ctx.repoDir });
      return;
    }
    if (action.view === 'copy') {
      await runCopyExplorer(ctx, { cwd: process.cwd() });
      return;
    }
    if (!ctx.repoDir || !ctx.repoName) return;
    if (action.view === 'branch') await runBranchManager(ctx, ctx.repoDir, ctx.repoName);
    else if (action.view === 'focus') {
      const b = gitOut(ctx.repoDir, ['branch', '--show-current']);
      if (b) await runFocusExplorer(ctx, ctx.repoDir, ctx.repoName, b);
    } else if (action.view === 'pr') await runPrHub(ctx, ctx.repoDir, ctx.repoName);
    else if (action.view === 'pr-br') {
      await runStaleBranchesCleanup(ctx, { repoDir: ctx.repoDir, repoName: ctx.repoName });
    } else if (action.view === 'doctor') await runDoctorView(ctx, ctx.repoDir);
  }
}

export async function runRepoSelector(ctx: WorkspaceContext): Promise<void> {
  await runInk<DashboardExitAction>((done) => (
    <RepoDashboard ctx={ctx} initialMode="select" onExit={done} />
  ));
}

export async function runFocusExplorer(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  branch: string,
  opts: { noCd?: boolean } = {}
): Promise<void> {
  const res = await runInk<FocusExplorerResult | undefined>((done) => (
    <FocusExplorer ctx={ctx} repoDir={repoDir} repoName={repoName} branch={branch} onDone={done} />
  ));
  if (res?.message) console.log(res.message);
  if (res?.targetDir && !opts.noCd) {
    if (!writeCdTarget(res.targetDir)) {
      openInteractiveShell(res.targetDir);
    }
  }
}

export async function runLinearPanel(
  ctx: WorkspaceContext,
  initialMode: LinearPanelMode = 'auto'
): Promise<void> {
  const res = await runInk<LinearPanelExit>((done) => (
    <LinearPanelView ctx={ctx} initialMode={initialMode} onExit={done} />
  ));
  if (res && res.type === 'create-branch' && ctx.repoDir && ctx.repoName) {
    await runBranchManager(ctx, ctx.repoDir, ctx.repoName, 'create', res.issue);
  }
}

export async function runBranchManager(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  initialAction: 'switch' | 'delete' | 'create' = 'switch',
  initialIssue?: LinearBacklogIssue
): Promise<void> {
  const res = await runInk<BranchManagerExit>((done) => (
    <BranchManager
      ctx={ctx}
      repoDir={repoDir}
      repoName={repoName}
      initialAction={initialAction}
      initialIssue={initialIssue}
      onDone={done}
    />
  ));
  if (!res) return;
  if (res.type === 'focus') {
    await runFocusExplorer(ctx, repoDir, repoName, res.branch);
    return;
  }
  if (res.message) console.log(res.message);
}

export async function runCommitFlow(
  ctx: WorkspaceContext,
  opts: {
    repoDir: string;
    repoName: string;
    branch: string;
    initialMessage: string;
    yes: boolean;
    noPull: boolean;
    noHooks: boolean;
  }
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <CommitFlowView ctx={ctx} {...opts} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runConflictResolver(
  ctx: WorkspaceContext,
  repoDir: string,
  conflict: PullConflictContext
): Promise<boolean> {
  const ok = await runInk<boolean>((done) => (
    <ConflictResolverView ctx={ctx} repoDir={repoDir} conflict={conflict} onResolved={done} />
  ));
  return Boolean(ok);
}

export async function promptPrMeta(opts: {
  header: string;
  defaultTitle: string;
  defaultBody?: string;
  ctx?: WorkspaceContext;
}): Promise<{ title: string; body: string } | null> {
  const res = await runInk<{ title: string; body: string } | null>((done) => (
    <PrMetaPrompt
      header={opts.header}
      defaultTitle={opts.defaultTitle}
      defaultBody={opts.defaultBody}
      ctx={opts.ctx}
      onResult={done}
    />
  ));
  return res ?? null;
}

export async function runPrHub(ctx: WorkspaceContext, repoDir: string, repoName: string): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <PrHubView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runPrReviewFlow(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  opts: { title?: string; body?: string; bodyFile?: string; noHooks?: boolean }
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <PrReviewView ctx={ctx} repoDir={repoDir} repoName={repoName} {...opts} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runPrInbox(ctx: WorkspaceContext, repoDir: string, repoName: string): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <PrInboxView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runPrReturned(ctx: WorkspaceContext, repoDir: string, repoName: string): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <PrReturnedView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runStaleBranchesCleanup(
  ctx: WorkspaceContext,
  opts: {
    repoDir?: string;
    repoName?: string;
    allRepos?: boolean;
    initialFilter?: StaleFilterMode;
    includeNoPr?: boolean;
    noNetwork?: boolean;
    noFetch?: boolean;
  } = {}
): Promise<void> {
  const res = await runInk<{ deleted: unknown[]; message?: string } | undefined>((done) => (
    <StaleBranchesView
      ctx={ctx}
      repoDir={opts.repoDir}
      repoName={opts.repoName}
      allRepos={opts.allRepos}
      initialFilter={opts.initialFilter}
      includeNoPr={opts.includeNoPr}
      noNetwork={opts.noNetwork}
      noFetch={opts.noFetch}
      onDone={done}
    />
  ));
  if (res?.message) console.log(res.message);
}

export async function runCopyExplorer(
  ctx: WorkspaceContext,
  opts: {
    cwd: string;
    initial?: ResolvedCopyTarget;
    initialMode?: CopyOperationMode;
    initialNewBranch?: string;
    initialCommitMessage?: string;
    noPush?: boolean;
  }
): Promise<void> {
  const res = await runInk<{ result?: ExecuteCopyResult; message?: string } | undefined>((done) => (
    <CopyExplorerView
      ctx={ctx}
      cwd={opts.cwd}
      initial={opts.initial}
      initialMode={opts.initialMode}
      initialNewBranch={opts.initialNewBranch}
      initialCommitMessage={opts.initialCommitMessage}
      noPush={opts.noPush}
      onDone={done}
    />
  ));
  if (res?.message) console.log(res.message);
}

export async function runDoctorView(
  ctx: WorkspaceContext,
  repoDir: string,
  skipNetwork = false
): Promise<void> {
  let initialStatus = '';
  for (;;) {
    const res = await runInk<DoctorExit>((done) => (
      <DoctorView
        ctx={ctx}
        repoDir={repoDir}
        skipNetwork={skipNetwork}
        initialStatus={initialStatus}
        onDone={done}
      />
    ));
    if (!res || res.type === 'done') {
      if (res?.message) console.log(res.message);
      return;
    }
    const r = res.action.run();
    initialStatus = `${r.ok ? '✓' : '✖'} ${r.message}`;
  }
}

export async function runInitWizard(ctx: WorkspaceContext): Promise<void> {
  const msg = await runInk<string | undefined>((done) => <InitWizard ctx={ctx} onDone={done} />);
  if (msg) console.log(msg);
}

export async function runConfigPanel(
  ctx: WorkspaceContext,
  opts: { initialRepo?: string; initialBranch?: string } = {}
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <ConfigPanel
      ctx={ctx}
      initialRepo={opts.initialRepo}
      initialBranch={opts.initialBranch}
      onDone={done}
    />
  ));
  if (msg) console.log(msg);
}

export async function runRootRepoPrompt(ctx: WorkspaceContext): Promise<void> {
  const msg = await runInk<string | undefined>((done) => <InitWizard ctx={ctx} onDone={done} />);
  if (msg) console.log(msg);
}

export async function runToBranchFlow(
  ctx: WorkspaceContext,
  opts: {
    repoDir: string;
    repoName: string;
    currentBranch: string;
    initialTarget?: string;
    initialMode?: 'merge' | 'base' | 'replace';
  }
): Promise<void> {
  let target = opts.initialTarget;
  let mode = opts.initialMode;
  let autoRun = false;

  for (;;) {
    const res = await runInk<ToFlowExit>((done) => (
      <ToBranchView
        ctx={ctx}
        repoDir={opts.repoDir}
        repoName={opts.repoName}
        currentBranch={opts.currentBranch}
        initialTarget={target}
        initialMode={mode}
        autoRunAfterCommit={autoRun}
        onDone={done}
      />
    ));
    if (!res || res.type === 'done') {
      if (res?.message) console.log(res.message);
      return;
    }
    // User chose to run commit assistant first, then automatically continue pushing to target!
    await runCommitFlow(ctx, {
      repoDir: opts.repoDir,
      repoName: opts.repoName,
      branch: opts.currentBranch,
      initialMessage: '',
      yes: false,
      noPull: false,
      noHooks: false,
    });
    target = res.targetBranch;
    mode = res.mode;
    autoRun = true;
  }
}

export async function runSetupWizard(): Promise<{ ok: boolean; report: PrerequisitesReport }> {
  let initialStatus = '';
  for (;;) {
    const res = await runInk<SetupWizardExit>((done) => (
      <SetupView initialStatus={initialStatus} onDone={done} />
    ));
    if (!res) {
      const report = checkPrerequisites();
      return { ok: report.ok, report };
    }
    if (res.type === 'gh-login') {
      const ok = runGhInteractiveLogin();
      const after = checkPrerequisites();
      if (after.ok) {
        saveSetupRecord(after);
        return { ok: true, report: after };
      }
      initialStatus = ok ? '✓ Sesión de GitHub iniciada.' : '✖ No se completó gh auth login.';
      continue;
    }
    return { ok: res.type === 'ok' && res.report.ok, report: res.report };
  }
}
