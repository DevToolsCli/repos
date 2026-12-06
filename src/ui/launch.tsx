import React from 'react';
import { render, useApp } from 'ink';
import { PullConflictContext } from '../core/branch.ts';
import { openRepoTerminal } from '../core/repos.ts';
import { WorkspaceContext } from '../core/types.ts';
import { CompactConfirm } from './components.tsx';
import { BranchManager } from './views/BranchManager.tsx';
import { CommitFlowView, ConflictResolverView } from './views/CommitFlow.tsx';
import { DoctorView } from './views/DoctorView.tsx';
import { FocusExplorer } from './views/FocusExplorer.tsx';
import { InitWizard } from './views/InitWizard.tsx';
import { PrInboxView, PrMetaPrompt, PrReturnedView, PrReviewView } from './views/PrViews.tsx';
import { DashboardExitAction, RepoDashboard } from './views/RepoDashboard.tsx';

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
    const instance = render(factory(done));
    instance.waitUntilExit().then(() => {
      resolve(resolvedValue);
    });
  });
}

const ConfirmWrapper: React.FC<{
  title: string;
  lines: string[];
  confirmLabel?: string;
  onDone: (ok: boolean) => void;
}> = ({ title, lines, confirmLabel, onDone }) => {
  const { exit } = useApp();
  return (
    <CompactConfirm
      title={title}
      lines={lines}
      confirmLabel={confirmLabel}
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
}): Promise<boolean> {
  const res = await runInk<boolean>((done) => (
    <ConfirmWrapper title={opts.title} lines={[`  ${opts.message}`]} confirmLabel={opts.confirmLabel} onDone={done} />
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
  if (action && action.type === 'terminal') {
    openRepoTerminal(ctx, action.repo);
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
  branch: string
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <FocusExplorer ctx={ctx} repoDir={repoDir} repoName={repoName} branch={branch} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runBranchManager(
  ctx: WorkspaceContext,
  repoDir: string,
  repoName: string,
  initialAction: 'switch' | 'delete' = 'switch'
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <BranchManager ctx={ctx} repoDir={repoDir} repoName={repoName} initialAction={initialAction} onDone={done} />
  ));
  if (msg) console.log(msg);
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
}): Promise<{ title: string; body: string } | null> {
  const res = await runInk<{ title: string; body: string } | null>((done) => (
    <PrMetaPrompt
      header={opts.header}
      defaultTitle={opts.defaultTitle}
      defaultBody={opts.defaultBody}
      onResult={done}
    />
  ));
  return res ?? null;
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

export async function runDoctorView(
  ctx: WorkspaceContext,
  repoDir: string,
  skipNetwork = false
): Promise<void> {
  const msg = await runInk<string | undefined>((done) => (
    <DoctorView ctx={ctx} repoDir={repoDir} skipNetwork={skipNetwork} onDone={done} />
  ));
  if (msg) console.log(msg);
}

export async function runInitWizard(ctx: WorkspaceContext): Promise<void> {
  const msg = await runInk<string | undefined>((done) => <InitWizard ctx={ctx} onDone={done} />);
  if (msg) console.log(msg);
}

export async function runRootRepoPrompt(ctx: WorkspaceContext): Promise<void> {
  const msg = await runInk<string | undefined>((done) => <InitWizard ctx={ctx} onDone={done} />);
  if (msg) console.log(msg);
}
