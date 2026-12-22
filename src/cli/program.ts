import { Command } from 'commander';
import path from 'node:path';
import {
  createAutoRepoTemplate,
  createAutoTemplate,
  initRootWorkspace,
} from '../core/auto.ts';
import {
  applyConflictResolution,
  checkMissingFocusGuard,
  createBranch,
  deleteBranch,
  detectOngoingOperation,
  executeCommitAndPush,
  findOutOfFocusFiles,
  getFocusDetailsForBranch,
  getFocusForBranch,
  getFocusPins,
  getUnmergedFiles,
  isSensitiveFile,
  listBranches,
  listChanges,
  parseCommitMessage,
  partitionChangesForBranch,
  pullBranch,
  pullOriginBeforeCommit,
  runAutoReviewCommitStep,
  setBranchDefaultFocus,
  setFocusForBranch,
  setFocusPin,
  switchBranch,
  syncLocalFocusIntoDefault,
  unstageIgnoredFiles,
} from '../core/branch.ts';
import { CONFIG_FILENAME, resolveWorkspaceContext } from '../core/config.ts';
import {
  CopyOperationMode,
  executeCopyOrMove,
  parseCopyCliArgs,
  resolveCopyTargets,
} from '../core/copy.ts';
import {
  BranchConfigSnapshot,
  ConfigTargetRepo,
  listConfigurableRepos,
  loadBranchConfigSnapshot,
  RootConfigPatch,
  saveAndPushBranchConfig,
  SubRepoConfigPatch,
} from '../core/configManager.ts';
import { generateDocsGuide } from '../core/docs.ts';
import { buildFixActionsForReport, diagnoseRepository } from '../core/doctor.ts';
import { writeDxContext } from '../core/dxContext.ts';
import { git, gitOut, isSamePath, openInteractiveShell, writeCdTarget } from '../core/exec.ts';
import {
  clearLinearAuth,
  fetchLinearBacklogIssues,
  getLinearApiKey,
  listLinearTeamsAndProjects,
  maskLinearApiKey,
  readLinearAuth,
  saveLinearAuth,
  saveLinearProjectToWorkspace,
  validateLinearApiKey,
} from '../core/linear.ts';
import { runNxRootInstallSync, triggerNxAutoInstall } from '../core/nx.ts';
import { createCliProgress, withCliProgress } from '../core/progress.ts';
import {
  clearAutoUpdatePreference,
  getAutoUpdatePreference,
  hasAutoUpdatePreference,
  isAutoUpdateDisabledByEnv,
  isAutoUpdateEnabled,
  readSelfUpdateState,
  runSelfUpdate,
  setAutoUpdateEnabled,
  triggerSilentSelfUpdate,
} from '../core/selfUpdate.ts';
import {
  createPr,
  editPr,
  integratePr,
  listAssignedPrs,
  listReturnedPrs,
  openInBrowser,
  rejectPr,
  requestPrReview,
  resumeReturnedPr,
  returnPr,
  viewPr,
} from '../core/prs.ts';
import {
  applyRepoSelection,
  applyRepoSelectionAsync,
  executeCleanRepos,
  findCleanCandidates,
  getRepoDashboardRows,
  installRecommendedExtensions,
  linkUnificationRepo,
  markOrgStandalone,
  openRepoTerminal,
  openWorkspaceInEditor,
  resetOrgRootMeta,
  syncAllBranchesAcrossRepos,
  syncWorkRepos,
  updateCloudRegistry,
  updateCloudRegistryAsync,
} from '../core/repos.ts';
import {
  checkPrerequisites,
  configureGitIdentityFromGh,
  isSetupCompleted,
  resetSetupRecord,
  saveSetupRecord,
  setGitGlobalIdentity,
} from '../core/setup.ts';
import {
  getToPins,
  listToTargetBranches,
  setToPin,
  syncBranchToTarget,
  ToSyncMode,
} from '../core/to.ts';
import {
  deleteStaleBranches,
  formatStaleBranchBadge,
  scanStaleBranchesAcrossWorkspaceAsync,
  scanStaleBranchesInRepoAsync,
} from '../core/staleBranches.ts';
import {
  applyIgnore,
  ensureInitializedState,
  getCurrentBranch,
  listLocalRepos,
  getVisibleRepos,
  loadState,
  setRepoVisible,
  updateWorkspace,
} from '../core/state.ts';
import {
  EXIT_CONFLICT,
  EXIT_ERROR,
  EXIT_USAGE,
  REPO_STACK_OPTIONS,
  REPOS_VERSION,
  RepoStack,
  ReposError,
  isTtyAvailable,
  RuntimeOptions,
  WorkspaceContext,
} from '../core/types.ts';
import {
  getVsCodeExtensionStatus,
  installVsCodeExtension,
  listEditorProfiles,
  selectAndInstallVsCodeExtension,
  uninstallVsCodeExtension,
} from '../core/vscode.ts';
import { emitOutput, fmt, requireOrg, requireRepo } from './output.ts';

function collect(val: string, prev: string[]): string[] {
  return [...prev, val];
}

function getRuntime(program: Command): RuntimeOptions {
  const g = program.opts<{
    nonInteractive?: boolean;
    json?: boolean;
    quiet?: boolean;
    yes?: boolean;
    org?: string;
  }>();
  return {
    nonInteractive: Boolean(g.nonInteractive),
    json: Boolean(g.json),
    quiet: Boolean(g.quiet),
    yes: Boolean(g.yes),
    orgOverride: g.org,
  };
}

function getCtx(rt: RuntimeOptions, opts: { skipNxAuto?: boolean } = {}): WorkspaceContext {
  const ctx = resolveWorkspaceContext({
    orgOverride: rt.orgOverride,
    nonInteractive: !isTtyAvailable(rt),
  });
  if (ctx.repoDir && !opts.skipNxAuto) triggerNxAutoInstall(ctx.repoDir);
  return ctx;
}

async function loadUi() {
  return import('../ui/launch.tsx');
}

export function buildProgram(): Command {
  const program = new Command();

  program
    .name('repos')
    .description('CLI multi-repositorio y flujo de ramas/PRs con TUI compacta y soporte completo sin TTY')
    .version(REPOS_VERSION, '-v, --version', 'Mostrar version de repos')
    .option('--non-interactive', 'Forzar modo sin TTY (no abre interfaz interactiva)')
    .option('--json', 'Emitir salida estructurada en JSON')
    .option('-y, --yes', 'Confirmar automaticamente sin preguntar')
    .option('-q, --quiet', 'Minimizar salida en consola')
    .option('--org <org>', 'Especificar o sobreescribir la organizacion de GitHub')
    .option('--skip-setup', 'Omitir la verificacion inicial de requisitos (git, gh, identidad)')
    .option('--install-vscode', 'Instalar o actualizar la extension VS Code (.vsix)')
    .option('--select-profile', 'Detectar perfiles de VS Code y elegir en cual instalar la extension')
    .option('--uninstall-vscode', 'Desinstalar la extension VS Code')
    .option('--vscode-status', 'Mostrar el estado de la extension VS Code en JSON')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--profile <nombre>', 'Perfil de VS Code objetivo (ej. mi-perfil)')
    .option('--no-auto-vscode', 'Desactivar auto-instalacion de la extension VS Code')
    .showHelpAfterError('(usa "repos help" para ver los comandos disponibles)');

  // ---------- First-run environment prerequisites check & discreet background auto-update ----------
  program.hook('preAction', async (_thisCmd, actionCmd) => {
    const name = actionCmd.name();
    const parentName = actionCmd.parent?.name();
    const gFlags = program.opts<{
      skipSetup?: boolean;
      installVscode?: boolean;
      selectProfile?: boolean;
      uninstallVscode?: boolean;
      vscodeStatus?: boolean;
    }>();
    if (
      name === '__nx-sync' ||
      name === '__self-update' ||
      name === 'shell-init' ||
      name === 'vscode' ||
      parentName === 'vscode' ||
      gFlags.installVscode ||
      gFlags.selectProfile ||
      gFlags.uninstallVscode ||
      gFlags.vscodeStatus
    ) {
      return;
    }
    if (name !== 'help' && name !== 'upgrade') {
      writeDxContext({ targetDir: process.cwd(), source: 'cli' });
    }
    if (name === 'help' || name === 'setup' || name === 'upgrade') {
      if (name === 'setup') triggerSilentSelfUpdate();
      return;
    }

    const g = gFlags;
    const skipSetup = Boolean(
      g.skipSetup || process.env.REPOS_SKIP_SETUP === '1' || process.env.REPOS_SKIP_SETUP === 'true'
    );
    const rt = getRuntime(program);
    const tty = isTtyAvailable(rt) && !rt.json;

    if (!skipSetup && !isSetupCompleted()) {
      const report = checkPrerequisites();
      if (report.ok) {
        saveSetupRecord(report);
      } else if (tty) {
        const ui = await loadUi();
        const res = await ui.runSetupWizard();
        if (!res.ok) {
          const missing = res.report.checks.filter((c) => !c.ok).map((c) => c.label).join(', ');
          throw new ReposError(
            `Requisitos iniciales incompletos: ${missing}. Ejecuta "repos setup" para configurarlos.`,
            EXIT_ERROR,
            'PREREQ_FAILED',
            res.report
          );
        }
      } else {
        const failed = report.checks.filter((c) => !c.ok);
        const details = failed.map((c) => `- ${c.label}: ${c.detail}${c.hint ? ` (${c.hint})` : ''}`).join('\n');
        throw new ReposError(
          `Faltan requisitos iniciales para ejecutar repos:\n${details}`,
          EXIT_ERROR,
          'PREREQ_FAILED',
          report
        );
      }
    }

    if (!skipSetup && tty && !isAutoUpdateDisabledByEnv() && !hasAutoUpdatePreference()) {
      const ui = await loadUi();
      const enabled = await ui.runAutoUpdatePrompt();
      setAutoUpdateEnabled(enabled);
    }

    triggerSilentSelfUpdate();
  });

  // ---------- default action (repos without subcommand) ----------
  program.action(async () => {
    const rt = getRuntime(program);
    const gOpts = program.opts<{
      installVscode?: boolean;
      selectProfile?: boolean;
      uninstallVscode?: boolean;
      vscodeStatus?: boolean;
      editor?: string;
      profile?: string;
    }>();
    const targetProfile = gOpts.profile ?? process.env.REPOS_PROFILE;

    if (gOpts.vscodeStatus) {
      const st = getVsCodeExtensionStatus({ editor: gOpts.editor, profile: targetProfile });
      console.log(JSON.stringify(st, null, 2));
      return;
    }
    if (gOpts.selectProfile) {
      const sel = await selectAndInstallVsCodeExtension({ editor: gOpts.editor });
      if (rt.json) {
        emitOutput(rt, sel, '');
        return;
      }
      if (sel.cancelled) {
        console.log(sel.message);
        return;
      }
      if (!sel.ok) {
        throw new ReposError(sel.message, EXIT_ERROR, 'VSIX_SELECT_FAILED', sel);
      }
      console.log(fmt.green(`✓ ${sel.message}`));
      return;
    }
    if (gOpts.installVscode) {
      const res = await installVsCodeExtension({ editor: gOpts.editor, profile: targetProfile });
      if (res.action === 'failed') {
        throw new ReposError(res.message || 'Error instalando extensión VS Code.', EXIT_ERROR, 'VSIX_INSTALL_FAILED', res);
      }
      emitOutput(rt, res, fmt.green(`✓ ${res.message}`));
      return;
    }
    if (gOpts.uninstallVscode) {
      const res = uninstallVsCodeExtension({ editor: gOpts.editor, profile: targetProfile });
      if (!res.ok) {
        throw new ReposError(res.message, EXIT_ERROR, 'VSIX_UNINSTALL_FAILED', res);
      }
      emitOutput(rt, res, fmt.green(`✓ ${res.message}`));
      return;
    }

    let ctx = getCtx(rt);
    const tty = isTtyAvailable(rt);

    if (!tty || rt.json) {
      const { state } = ensureInitializedState(ctx);
      const branch = ctx.repoDir ? getCurrentBranch(ctx.repoDir) : '';
      const focus = ctx.repoName && branch ? getFocusForBranch(ctx, ctx.repoName, branch) : null;
      const summary = {
        mode: ctx.mode,
        org: ctx.config.org || null,
        rootDir: ctx.rootDir,
        rootRepo: ctx.mode === 'root' ? ctx.rootName : (ctx.orgMeta?.rootRepo ?? null),
        needsRootRepoPrompt: ctx.needsRootRepoPrompt,
        repoDir: ctx.repoDir,
        repoName: ctx.repoName,
        branch: branch || null,
        focus,
        workRepos: state.work,
      };
      emitOutput(
        rt,
        summary,
        [
          `${fmt.bold('repos')} · org: ${ctx.config.org || '(sin detectar)'} [${ctx.mode}]${ctx.orgMeta?.rootRepo ? ` · unificacion: ${ctx.orgMeta.rootRepo}` : ''}`,
          `Raiz: ${ctx.rootDir}`,
          ctx.repoName ? `Repo actual: ${ctx.repoName} (${branch || 'detached'})${focus ? ` · focus: ${focus}` : ''}` : 'Repo actual: (ninguno)',
          `Repos de trabajo: ${state.work.length ? state.work.join(', ') : '(ninguno)'}`,
          ctx.needsRootRepoPrompt
            ? fmt.yellow(`Tip: define si "${ctx.config.org}" tiene repo de unificacion con "repos init --root-repo <repo>" o "repos init --no-root-repo".`)
            : '',
          fmt.dim('Usa "repos help" para ver todos los comandos.'),
        ]
          .filter(Boolean)
          .join('\n')
      );
      return;
    }

    const ui = await loadUi();
    if (ctx.mode === 'standalone' && ctx.needsRootRepoPrompt) {
      await ui.runRootRepoPrompt(ctx);
      ctx = getCtx(rt);
    }
    await ui.runRepoDashboard(ctx);
  });

  // ---------- repos list ----------
  program
    .command('list')
    .alias('ls')
    .description('Listar repositorios de trabajo o abrir el panel interactivo')
    .action(async () => {
      const rt = getRuntime(program);
      let ctx = getCtx(rt);
      if (!isTtyAvailable(rt) || rt.json) {
        const rows = getRepoDashboardRows(ctx);
        emitOutput(
          rt,
          {
            mode: ctx.mode,
            org: ctx.config.org,
            rootDir: ctx.rootDir,
            rootRepo: ctx.mode === 'root' ? ctx.rootName : (ctx.orgMeta?.rootRepo ?? null),
            needsRootRepoPrompt: ctx.needsRootRepoPrompt,
            repos: rows,
          },
          rows.length
            ? rows
                .map(
                  (r) =>
                    `${r.visible ? '[x]' : '[ ]'} ${r.name.padEnd(22)} ${r.downloaded ? r.branch : '(no descargado)'}${r.branchCount ? ` ${r.branchCount}r` : ''}${r.pendingPush ? ` ↑${r.pendingPush}` : ''}${r.pendingPull ? ` ↓${r.pendingPull}` : ''}${r.focus ? ` focus:${r.focus}` : ''}`
                )
                .join('\n')
            : 'No hay repos de trabajo configurados.'
        );
        return;
      }
      const ui = await loadUi();
      if (ctx.mode === 'standalone' && ctx.needsRootRepoPrompt) {
        await ui.runRootRepoPrompt(ctx);
        ctx = getCtx(rt);
      }
      await ui.runRepoDashboard(ctx);
    });

  // ---------- repos help [cmd] ----------
  program
    .command('help [command]')
    .description('Mostrar ayuda general o de un comando especifico')
    .action((cmdName?: string) => {
      if (!cmdName) {
        program.outputHelp();
        return;
      }
      const sub = program.commands.find((c) => c.name() === cmdName || c.aliases().includes(cmdName));
      if (!sub) {
        throw new ReposError(`Comando desconocido: "${cmdName}".`, EXIT_USAGE, 'UNKNOWN_COMMAND');
      }
      sub.outputHelp();
    });

  // ---------- repos commit ----------
  program
    .command('commit [message...]')
    .description('Auto-pull base, validaciones, commit, push y pasar PR borrador a listo')
    .option('-m, --message <msg>', 'Mensaje de commit')
    .option('-t, --type <type>', 'Tipo de commit (feat, fix, docs, ...)')
    .option('-y, --yes', 'No pedir confirmacion en ramas protegidas')
    .option('--allow-sensitive', 'Permitir archivos que parecen secretos')
    .option('--allow-outside-focus', 'Permitir archivos fuera de la carpeta en focus cuando focusGuard esta activo')
    .option('--no-pull', 'Omitir auto-pull previo de la rama origen')
    .option('--no-hooks', 'Omitir commands_down y commands_commit de auto.json')
    .option('--on-conflict <strategy>', 'Estrategia ante conflictos sin TTY: abort | ours | theirs')
    .action(async (msgParts: string[], cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de commitear.');

      unstageIgnoredFiles(ctx, repoDir, repoName, branch);
      const { allowed: initialChanges, ignored: initialIgnored } = partitionChangesForBranch(
        ctx,
        repoDir,
        repoName,
        listChanges(repoDir),
        branch
      );

      if (!initialChanges.length && !detectOngoingOperation(repoDir) && !getUnmergedFiles(repoDir).length) {
        emitOutput(
          rt,
          { committed: false, ignored: initialIgnored.map((i) => i.file) },
          initialIgnored.length
            ? `No hay cambios para commitear (${initialIgnored.length} archivo(s) omitidos por ignoreFiles).`
            : 'No hay cambios para commitear.'
        );
        return;
      }

      const sensitive = initialChanges.filter((f) => !f.deleted && isSensitiveFile(f.file));
      if (sensitive.length && !cmdOpts.allowSensitive) {
        throw new ReposError(
          `Archivos sensibles detectados (${sensitive.map((s) => s.file).join(', ')}). Agregalos a .gitignore o usa --allow-sensitive.`,
          EXIT_ERROR,
          'SENSITIVE_FILES',
          { files: sensitive.map((s) => s.file) }
        );
      }

      const focusGuard = ctx.config.focusGuard || 'off';
      const missingFocus = checkMissingFocusGuard(ctx, repoDir, repoName, branch, 'hacer commit', {
        allowOutsideFocus: Boolean(cmdOpts.allowOutsideFocus),
      });
      if (missingFocus.blocked) {
        throw new ReposError(missingFocus.errorMessage!, EXIT_ERROR, 'NO_FOCUS_SET', {
          repo: repoName,
          branch,
          pins: missingFocus.pins,
        });
      }
      if (missingFocus.warning && !rt.json && !rt.quiet && !tty) {
        console.error(fmt.yellow(`⚠ ${missingFocus.warning}`));
      }

      const outOfFocus =
        focusGuard !== 'off' && !cmdOpts.allowOutsideFocus
          ? findOutOfFocusFiles(ctx, repoName, branch, initialChanges)
          : { focus: null, outside: [] };
      if (outOfFocus.focus && outOfFocus.outside.length > 0) {
        if (focusGuard === 'block') {
          throw new ReposError(
            `focusGuard=block: hay ${outOfFocus.outside.length} archivo(s) fuera del focus "${outOfFocus.focus}" (${outOfFocus.outside
              .slice(0, 5)
              .map((f) => f.file)
              .join(', ')}${outOfFocus.outside.length > 5 ? ', ...' : ''}). Usa --allow-outside-focus para continuar.`,
            EXIT_ERROR,
            'OUTSIDE_FOCUS',
            { focus: outOfFocus.focus, files: outOfFocus.outside.map((f) => f.file) }
          );
        }
        if (focusGuard === 'warn' && !rt.json && !rt.quiet && !tty) {
          console.error(
            fmt.yellow(
              `⚠ focusGuard=warn: ${outOfFocus.outside.length} archivo(s) fuera del focus "${outOfFocus.focus}": ${outOfFocus.outside
                .slice(0, 5)
                .map((f) => f.file)
                .join(', ')}`
            )
          );
        }
      }

      const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
      if (!hasUpstream && !git(repoDir, ['remote', 'get-url', 'origin']).ok) {
        throw new ReposError('La rama no tiene upstream y el repo no tiene remoto "origin".', EXIT_ERROR, 'NO_ORIGIN');
      }

      let rawMessage = (cmdOpts.message || msgParts.join(' ') || '').trim();
      if (cmdOpts.type && rawMessage && !rawMessage.toLowerCase().startsWith(`${String(cmdOpts.type).toLowerCase()}`)) {
        rawMessage = `${String(cmdOpts.type).trim()}${ctx.config.commit.separator}${rawMessage}`;
      } else if (cmdOpts.type && !rawMessage) {
        rawMessage = String(cmdOpts.type).trim();
      }

      // Interactive TUI mode when TTY is available and message is missing or protected confirmation needed
      if (tty && (!rawMessage || (ctx.config.protectedBranches.includes(branch) && !yes) || parseCommitMessage(ctx, rawMessage).kind !== 'ok')) {
        const ui = await loadUi();
        await ui.runCommitFlow(ctx, {
          repoDir,
          repoName,
          branch,
          initialMessage: rawMessage,
          yes,
          noPull: cmdOpts.pull === false,
          noHooks: cmdOpts.hooks === false,
        });
        return;
      }

      if (ctx.config.protectedBranches.includes(branch) && !yes) {
        throw new ReposError(
          `"${branch}" es una rama protegida. Pasa -y/--yes para hacer commit directo sin TTY.`,
          EXIT_USAGE,
          'PROTECTED_BRANCH_CONFIRM'
        );
      }

      if (!rawMessage) {
        throw new ReposError(
          'Falta el mensaje de commit (-m "<tipo>/<descripcion>").',
          EXIT_USAGE,
          'MISSING_COMMIT_MESSAGE'
        );
      }

      const parsed = parseCommitMessage(ctx, rawMessage);
      if (parsed.kind === 'missing_description') {
        throw new ReposError(
          `Falta la descripcion despues de "${parsed.prefix}". Ejemplo: repos commit -m "${parsed.prefix}tu cambio"`,
          EXIT_USAGE,
          'INVALID_COMMIT_MESSAGE'
        );
      }
      if (parsed.kind === 'missing_type') {
        const types = ctx.config.commit.types.map((t) => t.type).join(', ');
        throw new ReposError(
          `El mensaje "${rawMessage}" debe empezar con un tipo valido (${types}). Usa --type <tipo> o "${ctx.config.commit.types[0]?.type || 'feat'}${ctx.config.commit.separator}${rawMessage}".`,
          EXIT_USAGE,
          'INVALID_COMMIT_MESSAGE'
        );
      }

      // Auto-pull before commit
      if (cmdOpts.pull !== false) {
        const pullRes = pullOriginBeforeCommit(ctx, repoDir, branch, {
          noHooks: cmdOpts.hooks === false,
          nonInteractive: !tty,
          quiet: rt.quiet || rt.json,
        });
        if (!pullRes.ok && pullRes.conflict) {
          const strat = cmdOpts.onConflict as 'abort' | 'ours' | 'theirs' | undefined;
          if (tty && !strat) {
            const ui = await loadUi();
            const resolved = await ui.runConflictResolver(ctx, repoDir, pullRes.conflict);
            if (!resolved) {
              emitOutput(rt, { committed: false, aborted: true }, fmt.yellow('Commit cancelado tras abortar pull.'));
              return;
            }
          } else if (strat === 'ours' || strat === 'theirs' || strat === 'abort') {
            const res = applyConflictResolution(repoDir, pullRes.conflict, strat);
            if (!res.resolved) {
              throw new ReposError(res.message, EXIT_CONFLICT, 'PULL_CONFLICT', pullRes.conflict);
            }
          } else {
            throw new ReposError(
              `Conflictos al traer origin/${pullRes.conflict.targetBranch} en: ${pullRes.conflict.unmerged.join(', ')}. Usa --on-conflict <abort|ours|theirs> o resuelve con "repos doctor".`,
              EXIT_CONFLICT,
              'PULL_CONFLICT',
              pullRes.conflict
            );
          }
        }
      }

      const result = await withCliProgress(rt, `Commiteando y subiendo a ${branch}`, () =>
        executeCommitAndPush(ctx, repoDir, branch, parsed.message, {
          noHooks: cmdOpts.hooks === false,
          nonInteractive: !tty,
          quiet: rt.quiet || rt.json,
        })
      );

      const lines = [
        fmt.green(`✓ ${result.committedCount} archivo(s) subidos a ${result.branch} ("${result.message}").`),
      ];
      if (result.ignoredFiles.length) {
        lines.push(fmt.yellow(`ℹ Omitidos por ignoreFiles: ${result.ignoredFiles.join(', ')}`));
      }
      if (focusGuard === 'warn' && missingFocus.warning) {
        lines.push(fmt.yellow(`⚠ ${missingFocus.warning}`));
      }
      if (focusGuard === 'warn' && outOfFocus.focus && outOfFocus.outside.length > 0) {
        lines.push(
          fmt.yellow(
            `⚠ ${outOfFocus.outside.length} archivo(s) fuera del focus "${outOfFocus.focus}": ${outOfFocus.outside
              .slice(0, 4)
              .map((f) => f.file)
              .join(', ')}`
          )
        );
      }
      if (result.prMarkedReady) lines.push(fmt.green('✓ PR pasado de borrador a listo (ready).'));
      if (result.prWarning) lines.push(fmt.yellow(`Aviso PR: ${result.prWarning}`));
      emitOutput(rt, result, lines.join('\n'));
    });

  // ---------- repos pull ----------
  program
    .command('pull')
    .description('Traer cambios remotos de la rama actual, ejecutar auto-repo.json y commands_down')
    .option('--no-install', 'Omitir instalacion de paquetes de auto-repo.json')
    .option('--no-hooks', 'Omitir commands_down de auto.json')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const result = await withCliProgress(rt, 'Actualizando rama desde origin', () =>
        pullBranch(repoDir, {
          noInstall: cmdOpts.install === false,
          noHooks: cmdOpts.hooks === false,
          nonInteractive: !isTtyAvailable(rt),
          quiet: rt.quiet || rt.json,
        })
      );
      const lines = [fmt.green(`✓ Rama "${result.branch}" actualizada desde origin.`)];
      if (result.installedManager) lines.push(fmt.dim(`  auto-repo: ${result.installedManager}`));
      if (result.hooksRun.length) lines.push(fmt.dim(`  commands_down: ${result.hooksRun.join(', ')}`));
      emitOutput(rt, result, lines.join('\n'));
    });

  // ---------- repos to [target] ----------
  program
    .command('to [target]')
    .description('Enviar/sincronizar cambios hacia una rama de pruebas o destino (por defecto: sumar/merge sin tocar tu rama)')
    .option('-m, --mode <mode>', 'Modo de sincronizacion: merge (default) | base | replace')
    .option('--from <branch>', 'Rama base para --mode base (por defecto main/master)')
    .option('--on-conflict <strategy>', 'Estrategia en conflictos de merge: abort | theirs | ours')
    .option('--allow-dirty', 'Permitir enviar commits existentes aunque haya cambios locales sin commitear')
    .option('--pin <branch>', 'Anclar una rama destino en .repos.json')
    .option('--unpin <branch>', 'Desanclar una rama destino de .repos.json')
    .option('--list', 'Listar ramas destino disponibles y ancladas')
    .action(async (target: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const currentBranch = gitOut(repoDir, ['branch', '--show-current']);

      if (cmdOpts.pin) {
        const pins = setToPin(repoDir, String(cmdOpts.pin), true);
        emitOutput(rt, { repo: repoName, toPins: pins }, fmt.green(`★ Rama destino anclada en .repos.json: ${cmdOpts.pin}`));
        return;
      }
      if (cmdOpts.unpin) {
        const pins = setToPin(repoDir, String(cmdOpts.unpin), false);
        emitOutput(rt, { repo: repoName, toPins: pins }, fmt.yellow(`Rama destino desanclada de .repos.json: ${cmdOpts.unpin}`));
        return;
      }
      if (cmdOpts.list) {
        const candidates = listToTargetBranches(ctx, repoDir);
        const pins = getToPins(repoDir);
        emitOutput(
          rt,
          { repo: repoName, currentBranch, toPins: pins, candidates },
          candidates.length
            ? candidates
                .map((c) => `${c.pinned ? '★ ' : '  '}${c.name.padEnd(24)} ${c.hasRemote ? 'origin' : 'local'}`)
                .join('\n')
            : 'No hay ramas destino disponibles.'
        );
        return;
      }

      const rawMode = cmdOpts.mode ? String(cmdOpts.mode).trim().toLowerCase() : undefined;
      if (rawMode && rawMode !== 'merge' && rawMode !== 'base' && rawMode !== 'replace') {
        throw new ReposError(`Modo desconocido "${rawMode}". Usa: merge, base o replace.`, EXIT_USAGE, 'INVALID_MODE');
      }

      if (tty && (!target || !rawMode)) {
        if (!currentBranch && rawMode !== 'base') {
          throw new ReposError('HEAD desacoplado. Cambia a una rama antes de usar "repos to".', EXIT_ERROR);
        }
        const ui = await loadUi();
        await ui.runToBranchFlow(ctx, {
          repoDir,
          repoName,
          currentBranch: currentBranch || 'HEAD',
          initialTarget: target,
          initialMode: rawMode as ToSyncMode | undefined,
        });
        return;
      }

      if (!target) {
        throw new ReposError(
          'Sin TTY debes indicar la rama destino: repos to <rama> [--mode merge|base|replace]',
          EXIT_USAGE,
          'MISSING_TARGET_BRANCH'
        );
      }

      const mode: ToSyncMode = (rawMode as ToSyncMode) || 'merge';
      const onConflict = cmdOpts.onConflict as 'abort' | 'theirs' | 'ours' | undefined;
      if (onConflict && onConflict !== 'abort' && onConflict !== 'theirs' && onConflict !== 'ours') {
        throw new ReposError(`Estrategia --on-conflict invalida: "${onConflict}". Usa abort, theirs u ours.`, EXIT_USAGE);
      }

      const result = await withCliProgress(rt, `Sincronizando cambios hacia origin/${target} (${mode})`, () =>
        syncBranchToTarget(ctx, repoDir, {
          targetBranch: target,
          mode,
          fromBranch: cmdOpts.from,
          allowDirty: Boolean(cmdOpts.allowDirty),
          onConflict,
          nonInteractive: !tty,
        })
      );

      const msg =
        result.mode === 'merge'
          ? fmt.green(`✓ Cambios de "${result.sourceBranch}" sumados sobre origin/${result.targetBranch} (${result.commitSha}).`)
          : result.mode === 'base'
            ? fmt.green(`✓ origin/${result.targetBranch} sincronizada limpio desde ${result.sourceBranch} (${result.commitSha}).`)
            : fmt.green(`✓ origin/${result.targetBranch} reemplazada con "${result.sourceBranch}" (${result.commitSha}).`);

      emitOutput(rt, result, msg);
    });

  // ---------- repos focus ----------
  program
    .command('focus [folder]')
    .description('Asociar una subcarpeta del repo a la rama actual y situar la terminal en ella (anclados en .repos.json, "-" para foco inicial)')
    .option('-c, --clear', 'Quitar el foco de la rama actual')
    .option('--status', 'Mostrar el foco local, foco inicial de rama y anclados')
    .option('--default', 'Guardar esta carpeta como foco inicial versionado de la rama (.repos/focus/<rama>.json), hacer commit y push')
    .option('--pin <folder>', 'Anclar una carpeta en .repos.json')
    .option('--unpin <folder>', 'Desanclar una carpeta de .repos.json')
    .option('--no-cd', 'No cambiar el directorio de la terminal tras aplicar focus')
    .action(async (folder: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de usar focus.');

      if (cmdOpts.pin) {
        const pins = setFocusPin(repoDir, String(cmdOpts.pin), true);
        emitOutput(rt, { repo: repoName, branch, pins }, fmt.green(`★ Carpeta anclada en .repos.json: ${cmdOpts.pin}`));
        return;
      }
      if (cmdOpts.unpin) {
        const pins = setFocusPin(repoDir, String(cmdOpts.unpin), false);
        emitOutput(rt, { repo: repoName, branch, pins }, fmt.yellow(`Carpeta desanclada de .repos.json: ${cmdOpts.unpin}`));
        return;
      }
      if (cmdOpts.status) {
        const det = getFocusDetailsForBranch(ctx, repoDir, repoName, branch);
        const pins = getFocusPins(repoDir);
        emitOutput(
          rt,
          { repo: repoName, branch, focus: det.effective, localFocus: det.local, defaultFocus: det.defaultFocus, pins },
          [
            `${fmt.bold(repoName)} (${branch}): ${det.effective ? fmt.cyan(`${repoName}/${det.effective}`) : 'repo completo (sin foco)'}`,
            det.defaultFocus ? `Foco inicial de rama: ${det.defaultFocus}` : 'Foco inicial de rama: (ninguno)',
            pins.length ? `Anclados (.repos.json): ${pins.join(', ')}` : 'Anclados (.repos.json): (ninguno)',
          ].join('\n')
        );
        return;
      }
      if (cmdOpts.clear) {
        const res = setFocusForBranch(ctx, repoDir, branch, null);
        emitOutput(rt, res, fmt.green(`Foco eliminado en ${repoName} (${branch}): se muestra el repo completo.`));
        if (cmdOpts.cd !== false) {
          if (!writeCdTarget(res.targetDir) && tty) openInteractiveShell(res.targetDir);
        }
        return;
      }
      if (cmdOpts.default) {
        if (!folder) {
          throw new ReposError('Indica la carpeta para --default: repos focus <carpeta> --default', EXIT_USAGE);
        }
        const res = setBranchDefaultFocus(ctx, repoDir, branch, folder, { nonInteractive: !tty });
        emitOutput(
          rt,
          res,
          [
            fmt.green(`✓ Foco inicial de "${branch}" guardado en ${res.relFile}: ${res.focus}`),
            res.pushed ? fmt.green('✓ Commit y push completados.') : res.pushWarning ? fmt.yellow(`Aviso push: ${res.pushWarning}`) : '',
          ]
            .filter(Boolean)
            .join('\n')
        );
        return;
      }
      if (folder) {
        const res = setFocusForBranch(ctx, repoDir, branch, folder);
        emitOutput(rt, res, fmt.green(`Foco de ${repoName} (${branch}): ${repoName}/${res.focus}`));
        if (cmdOpts.cd !== false) {
          if (!writeCdTarget(res.targetDir) && tty) openInteractiveShell(res.targetDir);
        }
        return;
      }

      if (!tty) {
        throw new ReposError(
          'Falta la carpeta (sin TTY usa "repos focus <carpeta>", "--default", "--clear", "--status", "--pin" o "--unpin").',
          EXIT_USAGE,
          'TTY_REQUIRED'
        );
      }

      const ui = await loadUi();
      await ui.runFocusExplorer(ctx, repoDir, repoName, branch, { noCd: cmdOpts.cd === false });
    });

  // ---------- repos into ----------
  program
    .command('into')
    .description('Sincronizar el foco local con el foco inicial establecido en la rama (.repos/focus/<rama>.json) y situar la terminal alli')
    .option('--no-cd', 'No cambiar el directorio de la terminal tras sincronizar')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new ReposError('El HEAD esta desacoplado (detached). Cambia a una rama antes de usar into.');

      const res = syncLocalFocusIntoDefault(ctx, repoDir, branch);
      emitOutput(
        rt,
        res,
        fmt.green(`✓ Foco local sincronizado con el inicial de "${branch}": ${repoName}/${res.focus}`)
      );
      if (cmdOpts.cd !== false) {
        if (!writeCdTarget(res.targetDir) && tty) openInteractiveShell(res.targetDir);
      }
    });

  // ---------- repos unfocus ----------
  program
    .command('unfocus')
    .description('Quitar el foco de la rama actual y volver a la raiz del repo')
    .option('--no-cd', 'No cambiar el directorio de la terminal tras quitar el foco')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new ReposError('El HEAD esta desacoplado (detached).');
      const prev = getFocusForBranch(ctx, repoName, branch);
      const res = setFocusForBranch(ctx, repoDir, branch, null);
      emitOutput(
        rt,
        { ...res, hadFocus: Boolean(prev) },
        prev
          ? fmt.green(`Foco eliminado en ${repoName} (${branch}): se muestra el repo completo.`)
          : `${repoName} (${branch}) no tenia foco asignado.`
      );
      if (cmdOpts.cd !== false) {
        if (!writeCdTarget(res.targetDir) && tty) openInteractiveShell(res.targetDir);
      }
    });

  // ---------- repos shell-init ----------
  program
    .command('shell-init [shell]')
    .description('Imprimir la integracion de shell (bash | zsh | powershell) para que "repos focus" cambie el directorio en tu misma terminal')
    .action((shellArg?: string) => {
      const sh = (shellArg || (process.platform === 'win32' ? 'powershell' : 'bash')).toLowerCase();
      if (sh === 'powershell' || sh === 'pwsh') {
        console.log(`function repos {
  $cdFile = [System.IO.Path]::GetTempFileName()
  $env:REPOS_CD_FILE = $cdFile
  try {
    & (Get-Command repos.exe -CommandType Application -ErrorAction Stop).Source @args
    $rc = $LASTEXITCODE
  } finally {
    Remove-Item Env:REPOS_CD_FILE -ErrorAction SilentlyContinue
  }
  if (Test-Path $cdFile) {
    $target = (Get-Content $cdFile -Raw -ErrorAction SilentlyContinue)
    Remove-Item $cdFile -Force -ErrorAction SilentlyContinue
    if ($target) {
      $trimmed = $target.Trim()
      if ($trimmed -and (Test-Path $trimmed)) { Set-Location $trimmed }
    }
  }
  $global:LASTEXITCODE = $rc
}`);
        return;
      }
      console.log(`repos() {
  local _cd_file
  _cd_file="$(mktemp)"
  REPOS_CD_FILE="$_cd_file" command repos "$@"
  local _rc=$?
  if [[ -s "$_cd_file" ]]; then
    local _target
    _target="$(cat "$_cd_file")"
    [[ -d "$_target" ]] && cd "$_target"
  fi
  rm -f "$_cd_file"
  return $_rc
}`);
    });

  // ---------- repos doctor ----------
  program
    .command('doctor')
    .description('Diagnosticar problemas de Git/GitHub/conflictos y aplicar soluciones asistidas')
    .option('--fix <target>', 'Aplicar solucion sin TTY (id de accion, codigo de issue, o "all")')
    .option('--no-network', 'Omitir comprobaciones remotas (solo diagnostico local)')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (tty && !cmdOpts.fix) {
        const ui = await loadUi();
        await ui.runDoctorView(ctx, repoDir, Boolean(cmdOpts.network === false));
        return;
      }

      const report = await withCliProgress(rt, `Diagnosticando ${repoName}`, () =>
        diagnoseRepository(ctx, repoDir, { skipNetwork: cmdOpts.network === false })
      );
      const actions = buildFixActionsForReport(ctx, report);

      if (cmdOpts.fix) {
        const target = String(cmdOpts.fix).trim();
        const chosen =
          target === 'all'
            ? actions.filter((a) => a.headlessSafe)
            : actions.filter((a) => a.id === target || a.issueCode === target);
        if (!chosen.length) {
          throw new ReposError(
            `No se encontraron soluciones aplicables para "${target}". Disponibles: ${actions.map((a) => `${a.id} (${a.issueCode})`).join(', ') || 'ninguna'}`,
            EXIT_USAGE
          );
        }
        const results = chosen.map((a) => ({ id: a.id, issueCode: a.issueCode, ...a.run() }));
        emitOutput(
          rt,
          { applied: results },
          results.map((r) => `${r.ok ? fmt.green('✓') : fmt.red('✖')} [${r.id}] ${r.message}`).join('\n')
        );
        return;
      }

      const payload = {
        ...report,
        fixes: actions.map((a) => ({ id: a.id, issueCode: a.issueCode, label: a.label, headlessSafe: a.headlessSafe })),
      };
      const lines = [
        `${fmt.bold(`Doctor · ${report.repoName}`)} (${report.branch || 'detached'})`,
        report.issues.length === 0
          ? fmt.green('✓ Sin problemas detectados.')
          : report.issues
              .map((iss, idx) => `${idx + 1}. [${iss.severity.toUpperCase()}] ${iss.code}: ${iss.title} — ${iss.explanation}`)
              .join('\n'),
      ];
      if (actions.length) {
        lines.push(fmt.dim(`Soluciones (--fix): ${actions.map((a) => a.id).join(', ')}`));
      }
      emitOutput(rt, payload, lines.join('\n'));
    });

  // ---------- Reusable branch & PR command builders ----------
  const registerBranchNew = (parent: Command, cmdName: string, aliasName?: string) => {
    const cmd = parent.command(`${cmdName} [name]`);
    if (aliasName) cmd.alias(aliasName);
    cmd
      .description('Crear rama, commit inicial vacio, push -u y PR en borrador (con titulo y descripcion)')
      .option('-m, --message <msg>', 'Mensaje del commit inicial vacio')
      .option('--base <branch>', 'Rama base del PR')
      .option('--title <title>', 'Titulo del PR en borrador')
      .option('--body <text>', 'Descripcion (body) del PR en borrador')
      .option('--body-file <path>', 'Archivo con la descripcion del PR')
      .option('--focus <folder>', 'Carpeta/componente a enfocar en la nueva rama')
      .option('--no-auto-focus', 'No inferir automaticamente el focus desde la subcarpeta actual')
      .option('--allow-outside-focus', 'Permitir crear rama sin focus de componente cuando focusGuard esta activo')
      .option('--no-pr', 'No crear PR en borrador')
      .action(async (name: string | undefined, cmdOpts) => {
        const rt = getRuntime(program);
        const ctx = getCtx(rt, { skipNxAuto: true });
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;

        if (!name) {
          if (!tty) {
            throw new ReposError('Falta el nombre de la rama: repos new branch <name>', EXIT_USAGE);
          }
          const ui = await loadUi();
          await ui.runBranchManager(ctx, repoDir, repoName, 'create');
          return;
        }

        let prTitle: string | undefined = cmdOpts.title;
        let prBody: string | undefined = cmdOpts.body;
        const prBodyFile: string | undefined = cmdOpts.bodyFile;

        if (tty && cmdOpts.pr !== false && prTitle === undefined && prBody === undefined && !prBodyFile) {
          const ui = await loadUi();
          const input = await ui.promptPrMeta({
            header: `repos new branch · ${repoName} · ${name}`,
            defaultTitle: name,
            ctx,
          });
          if (!input) return;
          prTitle = input.title;
          prBody = input.body;
        }

        const res = await withCliProgress(rt, `Creando rama "${name}" y PR borrador`, () =>
          createBranch(ctx, repoDir, {
            branch: name,
            message: cmdOpts.message,
            base: cmdOpts.base,
            prTitle,
            prBody,
            prBodyFile,
            focus: cmdOpts.focus,
            cwd: process.cwd(),
            noAutoFocus: cmdOpts.autoFocus === false,
            allowOutsideFocus: Boolean(cmdOpts.allowOutsideFocus),
            noPr: cmdOpts.pr === false,
            nonInteractive: !tty,
          })
        );

        if (cmdOpts.focus && res.focus) {
          writeCdTarget(path.join(repoDir, res.focus));
        }

        const lines = [fmt.green(`✓ Rama "${res.branch}" creada desde "${res.base}" y publicada en origin.`)];
        if (res.focus) lines.push(fmt.cyan(`✓ Focus aplicado: ${repoName}/${res.focus}`));
        if (res.focusWarning) lines.push(fmt.yellow(`⚠ ${res.focusWarning}`));
        if (res.dirtyWarning) lines.push(fmt.yellow('Aviso: habia cambios locales sin stage; se mantienen en el arbol.'));
        if (res.pr?.id) lines.push(fmt.green(`✓ PR #${res.pr.id} borrador: ${res.pr.url || ''}`));
        if (res.prWarning) lines.push(fmt.yellow(`Aviso PR: ${res.prWarning}`));
        emitOutput(rt, res, lines.join('\n'));
      });
    return cmd;
  };

  const registerBranchDelete = (parent: Command, cmdName: string, aliasName?: string) => {
    const cmd = parent.command(`${cmdName} [name]`);
    if (aliasName) cmd.alias(aliasName);
    cmd
      .description('Eliminar una rama en local y en origin')
      .option('-y, --yes', 'Confirmar eliminacion sin preguntar')
      .action(async (name: string | undefined, cmdOpts) => {
        const rt = getRuntime(program);
        const yes = rt.yes || Boolean(cmdOpts.yes);
        const ctx = getCtx(rt, { skipNxAuto: true });
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;

        if (!name) {
          if (!tty) throw new ReposError('Falta el nombre de la rama: repos delete branch <name> -y', EXIT_USAGE);
          const ui = await loadUi();
          await ui.runBranchManager(ctx, repoDir, repoName, 'delete');
          return;
        }

        if (!yes) {
          if (!tty) throw new ReposError(`Usa -y/--yes para eliminar "${name}" sin TTY.`, EXIT_USAGE);
          const ui = await loadUi();
          const confirmed = await ui.runConfirmModal({
            title: `Eliminar rama "${name}"`,
            message: `Se eliminara "${name}" en local y origin (si existe).`,
            confirmLabel: 'Eliminar rama',
          });
          if (!confirmed) return;
        }

        const res = await withCliProgress(rt, `Eliminando rama "${name}"`, () =>
          deleteBranch(ctx, repoDir, name, { nonInteractive: !tty })
        );
        emitOutput(
          rt,
          res,
          fmt.green(
            `✓ Rama "${res.branch}" eliminada (${[res.deletedLocal ? 'local' : '', res.deletedRemote ? 'origin' : ''].filter(Boolean).join(' + ')}).`
          )
        );
      });
    return cmd;
  };

  const registerPrCreate = (parent: Command, cmdName: string) => {
    return parent
      .command(cmdName)
      .description('Crear Pull Request para la rama actual')
      .option('--title <title>', 'Titulo del PR')
      .option('--body <text>', 'Descripcion (body) del PR')
      .option('--body-file <path>', 'Archivo con la descripcion del PR')
      .option('--base <branch>', 'Rama destino (base)')
      .option('--draft', 'Crear como borrador')
      .option('--ready', 'Crear listo para revision')
      .option('--reviewer <user>', 'Reviewer (repetible)', collect, [])
      .option('--assignee <user>', 'Assignee (repetible)', collect, [])
      .option('--allow-outside-focus', 'Permitir crear PR sin focus de componente cuando focusGuard esta activo')
      .action(async (cmdOpts) => {
        const rt = getRuntime(program);
        const ctx = getCtx(rt, { skipNxAuto: true });
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;
        const branch = gitOut(repoDir, ['branch', '--show-current']);
        if (!branch) throw new ReposError('HEAD desacoplado.');
        const base = cmdOpts.base || ctx.config.protectedBranches[0] || 'main';
        if (branch === base) {
          throw new ReposError(
            `No puedes crear un PR desde "${branch}" hacia la misma rama "${base}". Crea primero una rama de trabajo con "repos new branch <nombre>".`,
            EXIT_ERROR,
            'SAME_BRANCH_PR'
          );
        }

        const focusCheck = checkMissingFocusGuard(ctx, repoDir, repoName, branch, `crear PR en "${branch}"`, {
          allowOutsideFocus: Boolean(cmdOpts.allowOutsideFocus),
        });
        if (focusCheck.blocked) {
          throw new ReposError(focusCheck.errorMessage!, EXIT_ERROR, 'NO_FOCUS_SET', {
            repo: repoName,
            branch,
            pins: focusCheck.pins,
          });
        }

        let title: string | undefined = cmdOpts.title;
        let body: string | undefined = cmdOpts.body;
        if (tty && title === undefined && body === undefined && !cmdOpts.bodyFile) {
          const ui = await loadUi();
          const input = await ui.promptPrMeta({
            header: `repos pr create · ${repoName} (${branch} → ${base})`,
            defaultTitle: branch,
            ctx,
          });
          if (!input) return;
          title = input.title;
          body = input.body;
        }

        const pr = createPr(repoDir, {
          branch,
          base,
          title,
          body,
          bodyFile: cmdOpts.bodyFile,
          draft: Boolean(cmdOpts.draft && !cmdOpts.ready),
          reviewers: cmdOpts.reviewer,
          assignees: cmdOpts.assignee,
          nonInteractive: !tty,
        });
        const lines = [fmt.green(`✓ PR #${pr.id || ''} creado: ${pr.url || ''}`)];
        if (focusCheck.warning) lines.push(fmt.yellow(`⚠ ${focusCheck.warning}`));
        emitOutput(rt, { ...pr, ...(focusCheck.warning ? { focusWarning: focusCheck.warning } : {}) }, lines.join('\n'));
      });
  };

  const registerPrReview = (parent: Command, desc: string) => {
    return parent
      .command('review')
      .description(desc)
      .option('--reviewer <user>', 'Usuario reviewer en GitHub')
      .option('--assignee <user>', 'Usuario assignee (por defecto igual al reviewer)')
      .option('--title <title>', 'Actualizar titulo del PR antes de pedir review')
      .option('--body <text>', 'Actualizar descripcion del PR antes de pedir review')
      .option('--body-file <path>', 'Archivo con la descripcion del PR')
      .option('--no-hooks', 'Omitir commands_up de auto.json')
      .action(async (cmdOpts) => {
        const rt = getRuntime(program);
        const ctx = getCtx(rt, { skipNxAuto: true });
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;

        if (!cmdOpts.reviewer) {
          if (!tty) throw new ReposError('Sin TTY debes indicar --reviewer <usuario>.', EXIT_USAGE);
          const ui = await loadUi();
          await ui.runPrReviewFlow(ctx, repoDir, repoName, {
            title: cmdOpts.title,
            body: cmdOpts.body,
            bodyFile: cmdOpts.bodyFile,
            noHooks: cmdOpts.hooks === false,
          });
          return;
        }

        const res = requestPrReview(ctx, repoDir, {
          reviewer: cmdOpts.reviewer,
          assignee: cmdOpts.assignee,
          title: cmdOpts.title,
          body: cmdOpts.body,
          bodyFile: cmdOpts.bodyFile,
          noHooks: cmdOpts.hooks === false,
          nonInteractive: !tty,
          quiet: rt.quiet || rt.json,
          runAutoStep: (b) => {
            runAutoReviewCommitStep(ctx, repoDir, b, { nonInteractive: !tty, quiet: rt.quiet || rt.json });
          },
        });
        const lines = [fmt.green(`✓ PR #${res.pr.id} asignado a @${res.reviewer} (assignee: @${res.assignee}).`)];
        if (res.reviewerWarning) lines.push(fmt.yellow(`Aviso reviewer: ${res.reviewerWarning}`));
        emitOutput(rt, res, lines.join('\n'));
      });
  };

  const registerPrInbox = (parent: Command, desc: string) => {
    return parent
      .command('inbox')
      .alias('check')
      .description(desc)
      .option('--list', 'Solo listar PRs asignados')
      .option('--merge <pr>', 'Integrar PR (squash) por numero')
      .option('--title <title>', 'Titulo del commit squash al usar --merge')
      .option('--body <text>', 'Cuerpo del commit squash al usar --merge')
      .option('--body-file <path>', 'Archivo con cuerpo del commit squash')
      .option('--return <pr>', 'Devolver PR por numero')
      .option('--reject <pr>', 'Rechazar/cerrar PR por numero')
      .option('--reason <text>', 'Motivo al devolver o rechazar')
      .option('--open <pr>', 'Abrir PR en navegador')
      .action(async (cmdOpts) => {
        const rt = getRuntime(program);
        const ctx = getCtx(rt);
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;

        const hasAction = Boolean(cmdOpts.list || cmdOpts.merge || cmdOpts.return || cmdOpts.reject || cmdOpts.open);
        if (tty && !hasAction) {
          const ui = await loadUi();
          await ui.runPrInbox(ctx, repoDir, repoName);
          return;
        }

        const { me, prs } = listAssignedPrs(repoDir, !tty);
        const findPr = (numStr: string) => {
          const n = Number(numStr);
          const found = prs.find((p) => p.number === n);
          return found || viewPr(repoDir, numStr, !tty);
        };

        if (cmdOpts.open) {
          const pr = findPr(cmdOpts.open);
          const opened = openInBrowser(repoDir, pr.url, pr.number);
          emitOutput(rt, { number: pr.number, url: pr.url, opened }, opened ? `Abierto #${pr.number}` : pr.url);
          return;
        }
        if (cmdOpts.merge) {
          const pr = findPr(cmdOpts.merge);
          const res = await withCliProgress(rt, `Integrando PR #${pr.number} (squash)`, () =>
            integratePr(ctx, repoDir, pr, {
              title: cmdOpts.title,
              body: cmdOpts.body,
              bodyFile: cmdOpts.bodyFile,
              nonInteractive: !tty,
              quiet: rt.quiet || rt.json,
            })
          );
          emitOutput(rt, res, fmt.green(`✓ PR #${res.number} integrado en "${res.base}" y rama "${res.head}" eliminada.`));
          return;
        }
        if (cmdOpts.return) {
          if (!cmdOpts.reason) throw new ReposError('Al usar --return debes indicar --reason "<motivo>".', EXIT_USAGE);
          const pr = findPr(cmdOpts.return);
          const res = await withCliProgress(rt, `Devolviendo PR #${pr.number}`, () =>
            returnPr(repoDir, pr, me, cmdOpts.reason, !tty)
          );
          emitOutput(rt, res, fmt.green(`✓ PR #${res.number} devuelto${res.author ? ` a @${res.author}` : ''}.`));
          return;
        }
        if (cmdOpts.reject) {
          const pr = findPr(cmdOpts.reject);
          const res = await withCliProgress(rt, `Rechazando PR #${pr.number}`, () =>
            rejectPr(repoDir, pr, cmdOpts.reason, !tty)
          );
          emitOutput(rt, res, fmt.green(`✓ PR #${res.number} rechazado y cerrado.`));
          return;
        }

        emitOutput(
          rt,
          { me, prs },
          prs.length
            ? prs.map((p) => `#${p.number} ${p.title} (${p.headRefName} → ${p.baseRefName})`).join('\n')
            : `No tienes PRs abiertas asignadas en ${repoName} (@${me}).`
        );
      });
  };

  const registerPrReturned = (parent: Command, desc: string) => {
    return parent
      .command('returned')
      .alias('recheck')
      .description(desc)
      .option('--list', 'Solo listar PRs devueltos/cerrados')
      .option('--resume <pr>', 'Retomar un PR por numero')
      .option('--comment <text>', 'Comentario opcional al retomar')
      .action(async (cmdOpts) => {
        const rt = getRuntime(program);
        const ctx = getCtx(rt);
        const { repoDir, repoName } = requireRepo(ctx);
        const tty = isTtyAvailable(rt) && !rt.json;

        if (tty && !cmdOpts.list && !cmdOpts.resume) {
          const ui = await loadUi();
          await ui.runPrReturned(ctx, repoDir, repoName);
          return;
        }

        const { me, prs } = await withCliProgress(rt, `Consultando PRs devueltos en ${repoName}`, () =>
          listReturnedPrs(repoDir, !tty)
        );
        if (cmdOpts.resume) {
          const n = Number(cmdOpts.resume);
          const pr = prs.find((p) => p.number === n) || viewPr(repoDir, String(cmdOpts.resume), !tty);
          const res = await withCliProgress(rt, `Retomando PR #${pr.number}`, () =>
            resumeReturnedPr(ctx, repoDir, pr, me, { comment: cmdOpts.comment, nonInteractive: !tty })
          );
          emitOutput(rt, res, fmt.green(`✓ PR #${res.number} (${res.head}) retomado y activo.`));
          return;
        }

        emitOutput(
          rt,
          { me, prs },
          prs.length
            ? prs
                .map((p) => {
                  const cm = p.feedback.lastReviewerComment;
                  return `#${p.number} [${p.state}] ${p.title}${cm ? ` — @${cm.author}: "${cm.text}"` : ''}`;
                })
                .join('\n')
            : `No tienes PRs devueltos ni cerrados en ${repoName} (@${me}).`
        );
      });
  };

  // ---------- repos branch ----------
  const branchCmd = program
    .command('branch')
    .alias('br')
    .description('Gestion de ramas (cambiar, listar, crear con PR draft, eliminar)')
    .action(async () => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      if (!isTtyAvailable(rt) || rt.json) {
        const branches = listBranches(repoDir);
        emitOutput(
          rt,
          { repo: repoName, branches },
          branches
            .map(
              (b) =>
                `${b.current ? '* ' : '  '}${b.name}${b.unpushed ? ` ↑${b.unpushed}` : ''}${b.behind ? ` ↓${b.behind}` : ''}${b.remoteOnly ? ' (solo origin)' : ''}`
            )
            .join('\n')
        );
        return;
      }
      const ui = await loadUi();
      await ui.runBranchManager(ctx, repoDir, repoName);
    });

  branchCmd
    .command('list')
    .description('Listar ramas locales y remotas con su estado')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const branches = listBranches(repoDir);
      emitOutput(
        rt,
        { repo: repoName, branches },
        branches
          .map(
            (b) =>
              `${b.current ? '* ' : '  '}${b.name.padEnd(28)} ${b.unpushed ? `↑${b.unpushed} ` : ''}${b.behind ? `↓${b.behind} ` : ''}${b.remoteOnly ? 'solo origin ' : ''}${fmt.dim(b.when)}`
          )
          .join('\n')
      );
    });

  branchCmd
    .command('switch [name]')
    .description('Cambiar de rama')
    .option('--fetch', 'Hacer git fetch --prune antes de cambiar')
    .action(async (name: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      if (!name) {
        if (!isTtyAvailable(rt) || rt.json) {
          throw new ReposError('Falta el nombre de la rama: repos branch switch <name>', EXIT_USAGE);
        }
        const ui = await loadUi();
        await ui.runBranchManager(ctx, repoDir, repoName);
        return;
      }
      const res = switchBranch(ctx, repoDir, name, {
        fetch: Boolean(cmdOpts.fetch),
        nonInteractive: !isTtyAvailable(rt),
      });
      writeCdTarget(res.targetDir);
      emitOutput(
        rt,
        res,
        res.alreadyCurrent
          ? `Ya estas en ${res.branch}.`
          : fmt.green(`✓ Ahora en ${res.branch}${res.focus ? ` (focus: ${res.focus})` : ''}.`)
      );
    });

  registerBranchNew(branchCmd, 'new');
  registerBranchDelete(branchCmd, 'delete', 'del');

  // ---------- Intuitive verb-first shortcuts: repos new / repos delete ----------
  const newCmd = program
    .command('new')
    .description('Crear recursos rapidamente (repos new branch [name] | repos new pr)');
  registerBranchNew(newCmd, 'branch', 'br');
  registerPrCreate(newCmd, 'pr');

  const deleteCmd = program
    .command('delete')
    .alias('del')
    .description('Eliminar recursos rapidamente (repos delete branch [name])');
  registerBranchDelete(deleteCmd, 'branch', 'br');

  // ---------- repos pr ----------
  const prCmd = program
    .command('pr')
    .description('Gestion completa de Pull Requests (crear, editar, review, inbox, returned)')
    .action(async () => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      if (!isTtyAvailable(rt) || rt.json) {
        const pr = viewPr(repoDir, undefined, true);
        emitOutput(rt, pr, `#${pr.number} ${pr.title} [${pr.state}] (${pr.headRefName} → ${pr.baseRefName}) ${pr.url}`);
        return;
      }
      const ui = await loadUi();
      await ui.runPrHub(ctx, repoDir, repoName);
    });

  registerPrCreate(prCmd, 'create');

  prCmd
    .command('edit [pr]')
    .description('Editar titulo, descripcion, estado o asignaciones de un PR')
    .option('--title <title>', 'Nuevo titulo del PR')
    .option('--body <text>', 'Nueva descripcion del PR')
    .option('--body-file <path>', 'Archivo con la nueva descripcion del PR')
    .option('--base <branch>', 'Cambiar rama base')
    .option('--ready', 'Pasar de borrador a listo')
    .option('--draft', 'Pasar a borrador')
    .option('--reviewer <user>', 'Agregar reviewer (repetible)', collect, [])
    .option('--assignee <user>', 'Agregar assignee (repetible)', collect, [])
    .action(async (prArg: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      let title: string | undefined = cmdOpts.title;
      let body: string | undefined = cmdOpts.body;
      const hasAnyFlag =
        title !== undefined ||
        body !== undefined ||
        Boolean(cmdOpts.bodyFile) ||
        Boolean(cmdOpts.base) ||
        Boolean(cmdOpts.ready) ||
        Boolean(cmdOpts.draft) ||
        (cmdOpts.reviewer as string[]).length > 0 ||
        (cmdOpts.assignee as string[]).length > 0;

      if (!hasAnyFlag) {
        if (!tty) {
          throw new ReposError('Indica al menos una opcion (--title, --body, --body-file, --ready, --draft, --reviewer, --assignee).', EXIT_USAGE);
        }
        const current = viewPr(repoDir, prArg, false);
        const ui = await loadUi();
        const input = await ui.promptPrMeta({
          header: `repos pr edit · ${repoName} · #${current.number}`,
          defaultTitle: current.title,
          defaultBody: current.body || '',
          ctx,
        });
        if (!input) return;
        title = input.title;
        body = input.body;
      }

      const updated = editPr(repoDir, {
        target: prArg,
        title,
        body,
        bodyFile: cmdOpts.bodyFile,
        base: cmdOpts.base,
        ready: Boolean(cmdOpts.ready),
        draft: Boolean(cmdOpts.draft),
        addReviewers: cmdOpts.reviewer,
        addAssignees: cmdOpts.assignee,
        nonInteractive: !tty,
      });
      emitOutput(rt, updated, fmt.green(`✓ PR #${updated.id || prArg || ''} actualizado.`));
    });

  prCmd
    .command('view [pr]')
    .description('Ver estado, titulo, descripcion y comentarios de un PR')
    .action((prArg?: string) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const pr = viewPr(repoDir, prArg, !isTtyAvailable(rt));
      const lines = [
        `${fmt.bold(`#${pr.number} ${pr.title}`)} [${pr.state}${pr.isDraft ? '/DRAFT' : ''}]`,
        `${pr.headRefName} → ${pr.baseRefName} · ${pr.url}`,
        pr.body ? `\n${pr.body}` : fmt.dim('(sin descripcion)'),
      ];
      emitOutput(rt, pr, lines.join('\n'));
    });

  registerPrReview(prCmd, 'Ejecutar commands_up, actualizar descripcion opcional y asignar reviewer/assignee');
  registerPrInbox(prCmd, 'Bandeja de PRs asignados: abrir, integrar (squash), devolver o rechazar');
  registerPrReturned(prCmd, 'Listar y retomar tus PRs devueltos o cerrados');

  prCmd
    .command('br')
    .aliases(['branches', 'prune'])
    .description('Limpiar ramas locales sin remoto ligadas a PRs cerrados/merged o sin PR')
    .option('--all-repos', 'Escanear todos los repos descargados del workspace')
    .option('--pr-only', 'Mostrar/limpiar solo ramas ligadas a PR cerrado o merged')
    .option('--without-pr', 'Mostrar/limpiar solo ramas locales sin PR y sin remoto')
    .option('--include-no-pr', 'Al borrar con -y sin TTY, incluir tambien ramas sin PR y sin remoto')
    .option('--list', 'Solo listar las ramas candidatas sin borrar')
    .option('--no-fetch', 'No ejecutar git fetch --prune antes de escanear')
    .option('--no-network', 'Usar solo refs locales y cache local de PRs (sin red)')
    .option('-y, --yes', 'Borrar sin pedir confirmacion (por defecto solo PR cerrados/merged salvo --include-no-pr)')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      const allRepos = Boolean(cmdOpts.allRepos) || !ctx.repoDir;
      const prOnly = Boolean(cmdOpts.prOnly);
      const withoutPr = Boolean(cmdOpts.withoutPr);
      const includeNoPr = !prOnly;
      const noFetch = cmdOpts.fetch === false;
      const noNetwork = cmdOpts.network === false;

      if (tty && !yes && !cmdOpts.list) {
        const ui = await loadUi();
        await ui.runStaleBranchesCleanup(ctx, {
          repoDir: allRepos ? undefined : ctx.repoDir || undefined,
          repoName: allRepos ? undefined : ctx.repoName || undefined,
          allRepos,
          initialFilter: prOnly ? 'pr' : withoutPr ? 'no-pr' : 'all',
          includeNoPr,
          noFetch,
          noNetwork,
        });
        return;
      }

      const rawCandidates =
        !allRepos && ctx.repoDir && ctx.repoName
          ? await scanStaleBranchesInRepoAsync(ctx, ctx.repoDir, ctx.repoName, {
              fetchPrune: !noFetch,
              includeNoPr,
              noNetwork,
            })
          : await scanStaleBranchesAcrossWorkspaceAsync(ctx, {
              allRepos: true,
              fetchPrune: !noFetch,
              includeNoPr,
              noNetwork,
            });

      const candidates = withoutPr
        ? rawCandidates.filter((c) => c.kind === 'no-pr')
        : prOnly
          ? rawCandidates.filter((c) => c.kind !== 'no-pr')
          : rawCandidates;

      if (!yes || cmdOpts.list) {
        const lines = candidates.length
          ? candidates.map((c) => {
              const label = allRepos ? `${c.repoName}/${c.branch}` : c.branch;
              return `  ${fmt.cyan(label.padEnd(28))} ${formatStaleBranchBadge(c)}`;
            })
          : ['No hay ramas locales sin remoto para limpiar.'];
        emitOutput(rt, { candidates, deleted: [] }, lines.join('\n'));
        return;
      }

      const targets =
        withoutPr || cmdOpts.includeNoPr
          ? candidates
          : candidates.filter((c) => c.kind !== 'no-pr');

      if (!targets.length) {
        emitOutput(
          rt,
          { candidates, deleted: [] },
          candidates.length
            ? `Se encontraron ${candidates.length} rama(s) sin PR/sin remoto. Pasa --include-no-pr o --without-pr junto con -y para borrarlas.`
            : 'No hay ramas locales sin remoto para limpiar.'
        );
        return;
      }

      const deleted = deleteStaleBranches(ctx, targets);
      const lines = deleted.map((r) => {
        const label = allRepos ? `${r.repoName}/${r.branch}` : r.branch;
        return r.ok
          ? `${fmt.green('✓')} ${label}${r.switchedTo ? ` (cambio a ${r.switchedTo})` : ''}`
          : `${fmt.red('✖')} ${label}: ${r.error}`;
      });
      emitOutput(rt, { candidates, deleted }, lines.join('\n'));
    });

  // ---------- Direct top-level PR shortcuts: repos review / repos inbox / repos returned ----------
  registerPrReview(program, 'Atajo de "repos pr review": ejecutar commands_up y asignar reviewer/assignee');
  registerPrInbox(program, 'Atajo de "repos pr inbox": bandeja de PRs asignados (merge, devolver o rechazar)');
  registerPrReturned(program, 'Atajo de "repos pr returned": listar y retomar PRs devueltos o cerrados');

  // ---------- multi-repo commands (top-level under "repos") ----------

  program
    .command('select')
    .description('Seleccionar/clonar repositorios de trabajo de la organizacion')
    .option('--add <repo>', 'Agregar y clonar repo (repetible)', collect, [])
    .option('--remove <repo>', 'Quitar repo de trabajo (repetible)', collect, [])
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      requireOrg(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const toAdd = cmdOpts.add as string[];
      const toRemove = cmdOpts.remove as string[];

      if (!toAdd.length && !toRemove.length) {
        if (!tty) throw new ReposError('Sin TTY usa --add <repo> y/o --remove <repo>.', EXIT_USAGE);
        const ui = await loadUi();
        await ui.runRepoSelector(ctx);
        return;
      }

      const { state } = ensureInitializedState(ctx);
      const next = new Set(state.work);
      for (const r of toAdd) next.add(r);
      for (const r of toRemove) next.delete(r);
      const res = tty
        ? await withCliProgress(
            rt,
            'Aplicando selección de repos',
            (bar) =>
              applyRepoSelectionAsync(ctx, [...next], (line) => {
                bar.setDetail(line.replace(/^[→✓✖•⚠]\s*/, ''));
                if (line.startsWith('✓') || line.startsWith('✖')) bar.increment();
              }),
            toAdd.length > 0 ? toAdd.length : undefined
          )
        : applyRepoSelection(ctx, [...next], {
            nonInteractive: !tty,
            quiet: rt.quiet || rt.json,
          });
      emitOutput(
        rt,
        res,
        [
          `Repos de trabajo: ${res.work.length}.`,
          res.cloned.length ? `Clonados: ${res.cloned.join(', ')}` : '',
          res.failedClone.length ? fmt.red(`Fallaron: ${res.failedClone.join(', ')}`) : '',
          res.removed.length ? `Quitados: ${res.removed.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  program
    .command('show <repos...>')
    .description('Mostrar uno o mas repos en el archivo .code-workspace')
    .action((repos: string[]) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      ensureInitializedState(ctx);
      for (const r of repos) setRepoVisible(ctx, r, true);
      emitOutput(rt, { shown: repos }, fmt.green(`Visibles en workspace: ${repos.join(', ')}`));
    });

  program
    .command('hide <repos...>')
    .description('Ocultar uno o mas repos del archivo .code-workspace')
    .action((repos: string[]) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      ensureInitializedState(ctx);
      for (const r of repos) setRepoVisible(ctx, r, false);
      if (ctx.mode === 'root') {
        const visible = getVisibleRepos(ctx);
        const hasVisibleSubRepo = [...visible].some((r) => r !== ctx.rootName);
        if (!hasVisibleSubRepo && !isSamePath(process.cwd(), ctx.rootDir)) {
          writeCdTarget(ctx.rootDir);
        }
      }
      emitOutput(rt, { hidden: repos }, fmt.green(`Ocultos en workspace: ${repos.join(', ')}`));
    });

  program
    .command('update')
    .description('Actualizar catalogo de repositorios de la organizacion desde GitHub')
    .action(async () => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      requireOrg(ctx);
      ensureInitializedState(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const res = tty
        ? await withCliProgress(rt, `Actualizando catálogo de ${ctx.config.org}`, () =>
            updateCloudRegistryAsync(ctx)
          )
        : updateCloudRegistry(ctx, { nonInteractive: !isTtyAvailable(rt) });
      if (!res.ok) throw new ReposError(res.message, EXIT_ERROR, 'CLOUD_UPDATE_FAILED');
      emitOutput(rt, res, res.message);
    });

  program
    .command('sync')
    .description('Sincronizar repos de trabajo (o todas sus ramas con --all --accept)')
    .option('--fetch-only', 'Solo hacer fetch sin pull')
    .option('--all', 'Actualizacion masiva de TODAS las ramas locales con remoto en todos los repos')
    .option('--accept', 'Aceptar explicitamente la advertencia de actualizacion masiva (--all)')
    .option('--acept', 'Alias de --accept')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      const accepted = Boolean(cmdOpts.accept || cmdOpts.acept);

      if (cmdOpts.all) {
        if (!accepted) {
          if (!tty) {
            throw new ReposError(
              'ADVERTENCIA: "repos sync --all" actualiza TODAS las ramas locales con remoto en todos los repos de trabajo. Confirma pasando la flag --accept.',
              EXIT_USAGE,
              'ACCEPT_REQUIRED'
            );
          }
          const ui = await loadUi();
          const ok = await ui.runMassSyncWarning(ctx);
          if (!ok) return;
        }

        const localTotal = getRepoDashboardRows(ctx).filter((r) => r.downloaded).length;
        const bar = createCliProgress(rt, 'Sync masivo · todas las ramas', localTotal > 0 ? localTotal : undefined);
        let results: Awaited<ReturnType<typeof syncAllBranchesAcrossRepos>>;
        try {
          results = await syncAllBranchesAcrossRepos(ctx, {
            onRepoDone: (r) => bar.increment(r.repo),
          });
        } finally {
          bar.stop();
        }
        const lines: string[] = [];
        for (const r of results) {
          if (!r.fetchOk) {
            lines.push(`${fmt.red('✖')} ${r.repo}: ${r.error}`);
            continue;
          }
          lines.push(`${fmt.bold(r.repo)}:`);
          for (const b of r.branches) {
            const icon =
              b.kind === 'updated'
                ? fmt.green('↑')
                : b.kind === 'up-to-date'
                  ? fmt.dim('✓')
                  : b.kind === 'skipped'
                    ? fmt.yellow('•')
                    : fmt.red('✖');
            lines.push(`  ${icon} ${b.branch.padEnd(24)} ${b.message}`);
          }
        }
        emitOutput(rt, { massSync: true, results }, lines.join('\n') || 'No hay repos de trabajo descargados.');
        return;
      }

      const localTotal = getRepoDashboardRows(ctx).filter((r) => r.downloaded).length;
      const syncBar = createCliProgress(
        rt,
        cmdOpts.fetchOnly ? 'Fetching repos de trabajo' : 'Sincronizando repos de trabajo',
        localTotal > 0 ? localTotal : undefined
      );
      let results: Awaited<ReturnType<typeof syncWorkRepos>>;
      try {
        results = await syncWorkRepos(ctx, {
          fetchOnly: Boolean(cmdOpts.fetchOnly),
          onResult: (r) => syncBar.increment(r.name),
        });
      } finally {
        syncBar.stop();
      }
      const lines = results.map((r) => {
        const paint = r.kind === 'ok' ? fmt.green : r.kind === 'info' ? fmt.cyan : r.kind === 'skip' ? fmt.yellow : fmt.red;
        return `  ${r.name.padEnd(24)} ${paint(r.message)}`;
      });
      emitOutput(rt, { fetchOnly: Boolean(cmdOpts.fetchOnly), results }, lines.join('\n') || 'No hay repos descargados.');
    });

  program
    .command('clean')
    .description('Eliminar carpetas locales de repos eliminados o quitados de trabajo')
    .option('-y, --yes', 'Eliminar sin pedir confirmacion')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;

      const cloud = ctx.config.org
        ? tty
          ? await withCliProgress(rt, `Verificando catálogo de ${ctx.config.org}`, () =>
              updateCloudRegistryAsync(ctx)
            )
          : updateCloudRegistry(ctx, { nonInteractive: !tty })
        : { ok: true, state: loadState(ctx) || { work: [], known: [], focus: {} }, message: '' };
      const candidates = findCleanCandidates(ctx, cloud.state);
      if (!candidates.length) {
        emitOutput(rt, { deleted: [], failed: [] }, 'No hay carpetas locales para limpiar.');
        return;
      }

      if (!yes) {
        if (!tty) {
          throw new ReposError(
            `Se encontraron ${candidates.length} carpeta(s) (${candidates.map((c) => c.name).join(', ')}). Pasa -y/--yes para eliminarlas sin TTY.`,
            EXIT_USAGE,
            'CONFIRM_REQUIRED',
            { candidates }
          );
        }
        const ui = await loadUi();
        const confirmed = await ui.runConfirmModal({
          title: `Eliminar ${candidates.length} carpeta(s) locales`,
          message: candidates.map((c) => `${c.name} (${c.reason === 'deleted_remote' ? 'eliminado en GitHub' : 'quitado de trabajo'})`).join(', '),
          confirmLabel: 'Eliminar permanentemente',
        });
        if (!confirmed) return;
      }

      const res = executeCleanRepos(ctx, candidates.map((c) => c.name));
      emitOutput(
        rt,
        res,
        [
          res.deleted.length ? fmt.green(`Eliminadas (${res.deleted.length}): ${res.deleted.join(', ')}`) : '',
          res.failed.length ? fmt.red(`Fallaron: ${res.failed.join(', ')}`) : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  program
    .command('ext')
    .alias('profile')
    .description('Crear/sincronizar el perfil de la organizacion con .vscode/extensions.json y extensiones locales no publicadas')
    .option('--profile <name>', 'Sobrescribir el nombre del perfil del editor (por defecto: org)')
    .option('--no-profile', 'Instalar en el perfil por defecto del editor sin aislar por organizacion')
    .option('--no-local', 'No incluir automaticamente otras extensiones locales (.vsix) no publicadas')
    .option('--no-settings', 'No trasladar settings/keybindings/tasks/snippets de .vscode al perfil')
    .option('--open', 'Abrir tambien el workspace con ese perfil para dejarlo aplicado por defecto')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const res = await withCliProgress(rt, 'Sincronizando perfil y extensiones del editor', () =>
        installRecommendedExtensions(ctx, {
          profileOverride: typeof cmdOpts.profile === 'string' ? cmdOpts.profile : undefined,
          noProfile: cmdOpts.profile === false,
          includeLocal: cmdOpts.local !== false,
          syncSettings: cmdOpts.settings !== false,
        })
      );
      if (cmdOpts.open && res.editorAvailable) {
        openWorkspaceInEditor(ctx, {
          profileOverride: typeof cmdOpts.profile === 'string' ? cmdOpts.profile : undefined,
          noProfile: cmdOpts.profile === false,
          syncSettings: cmdOpts.settings !== false,
          skipSyncProfile: true,
        });
      }
      const profileTag = res.profileName ? ` [perfil: ${res.profileName}]` : '';
      const localTag = res.installedLocal.length
        ? ` (${res.installedLocal.length} locales/no publicadas: ${res.installedLocal.join(', ')})`
        : '';
      const cfgTag = res.syncedConfigFiles.length
        ? ` · Config .vscode aplicada: ${res.syncedConfigFiles.join(', ')}`
        : '';
      const msg = !res.found && !res.profileName
        ? 'No existe .vscode/extensions.json.'
        : !res.editorAvailable
          ? `No se pudo ejecutar "${ctx.config.editor}".`
          : `Extensiones${profileTag}: ${res.installed.length} instaladas${localTag}, ${res.alreadyInstalled} ya presentes, ${res.failed.length} fallidas${cfgTag}.`;
      emitOutput(rt, res, msg);
    });

  program
    .command('refresh')
    .description('Reaplicar enfoque por rama al archivo .code-workspace')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const changed = updateWorkspace(ctx);
      emitOutput(rt, { changed, workspaceFile: ctx.workspaceFile }, changed ? 'Workspace actualizado.' : 'Workspace sin cambios.');
    });

  program
    .command('ignore')
    .description('Regenerar el bloque gestionado en .git/info/exclude (Modo A)')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { state } = ensureInitializedState(ctx);
      const tracked = applyIgnore(ctx, state);
      emitOutput(
        rt,
        { mode: ctx.mode, localCount: listLocalRepos(ctx).length, trackedSubrepos: tracked },
        ctx.excludeFile
          ? `Exclude actualizado (${listLocalRepos(ctx).length} locales, ${state.known.length} conocidos).`
          : 'Modo standalone (sin repo padre git): no se requiere .git/info/exclude.'
      );
    });

  program
    .command('open [repo]')
    .description('Abrir el workspace aplicando el perfil de la organizacion por defecto (o abrir terminal en un repo)')
    .option('--new-window', 'Abrir el workspace en una ventana nueva en lugar de reutilizar la actual')
    .option('--profile <name>', 'Sobrescribir el nombre del perfil del editor (por defecto: org)')
    .option('--no-profile', 'Abrir sin aplicar el perfil de organizacion')
    .option('--no-settings', 'No trasladar la configuracion .vscode del repo raiz al perfil')
    .action(async (repo: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      if (repo) {
        const res = openRepoTerminal(ctx, repo);
        emitOutput(rt, res, `Terminal cerrada (${res.label}).`);
        return;
      }
      const msg = await withCliProgress(rt, 'Preparando perfil y abriendo workspace', () =>
        openWorkspaceInEditor(ctx, {
          newWindow: Boolean(cmdOpts.newWindow),
          profileOverride: typeof cmdOpts.profile === 'string' ? cmdOpts.profile : undefined,
          noProfile: cmdOpts.profile === false,
          syncSettings: cmdOpts.settings !== false,
        })
      );
      emitOutput(
        rt,
        {
          workspaceFile: ctx.workspaceFile,
          editor: ctx.config.editor,
          newWindow: Boolean(cmdOpts.newWindow),
          profile: cmdOpts.profile === false ? null : cmdOpts.profile || ctx.config.org || ctx.rootName,
        },
        msg
      );
    });

  // ---------- repos init ----------
  const initCmd = program
    .command('init')
    .description('Inicializar configuracion de organizacion, enlazar repo de unificacion, crear repo root o plantillas auto')
    .option('--root-repo <name>', 'Indicar el repo de unificacion existente en la organizacion')
    .option('--root-path <path>', 'Ruta local al repo de unificacion ya clonado (con --root-repo)')
    .option('--clone-root [dir]', 'Clonar el repo de unificacion indicado con --root-repo')
    .option('--no-root-repo', 'Marcar que la organizacion no tiene repo de unificacion (standalone)')
    .option('--reset-root', 'Olvidar la asociacion de repo de unificacion para volver a preguntar')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (cmdOpts.resetRoot) {
        resetOrgRootMeta(ctx);
        emitOutput(rt, { reset: true, org: ctx.config.org }, fmt.green('Asociacion de repo de unificacion reiniciada.'));
        return;
      }

      if (cmdOpts.rootRepo) {
        requireOrg(ctx);
        const clone = Boolean(cmdOpts.cloneRoot);
        const cloneDir = typeof cmdOpts.cloneRoot === 'string' ? cmdOpts.cloneRoot : undefined;
        const res = linkUnificationRepo(ctx, {
          rootRepo: String(cmdOpts.rootRepo),
          rootPath: cmdOpts.rootPath,
          clone,
          cloneDir,
          nonInteractive: !tty,
          quiet: rt.quiet || rt.json,
        });
        emitOutput(
          rt,
          res,
          fmt.green(
            `✓ Repo de unificacion "${res.rootRepo}" enlazado para ${res.org} (config: ${res.configLoadedFrom})${res.cloned ? ` · clonado en ${res.rootRepoPath}` : ''}.`
          )
        );
        return;
      }

      // Commander sets cmdOpts.rootRepo = false when --no-root-repo is passed
      if (cmdOpts.rootRepo === false) {
        requireOrg(ctx);
        const res = markOrgStandalone(ctx);
        ensureInitializedState(ctx);
        emitOutput(
          rt,
          res,
          fmt.green(`✓ Organizacion "${res.org}" marcada en modo standalone (sin repo de unificacion).`)
        );
        return;
      }

      if (ctx.config.org && ctx.mode === 'root') {
        emitOutput(
          rt,
          { mode: ctx.mode, org: ctx.config.org, rootDir: ctx.rootDir },
          `Workspace ya configurado en ${ctx.rootDir} (org: ${ctx.config.org}).`
        );
        return;
      }

      if (tty) {
        const ui = await loadUi();
        await ui.runInitWizard(ctx);
        return;
      }

      if (!ctx.config.org) {
        throw new ReposError(
          'Sin TTY indica --org <org> junto con --root-repo <repo>, --no-root-repo, o usa "repos init root --org <org>".',
          EXIT_USAGE,
          'MISSING_ORG'
        );
      }
      const { state } = ensureInitializedState(ctx);
      emitOutput(
        rt,
        {
          mode: ctx.mode,
          org: ctx.config.org,
          rootDir: ctx.rootDir,
          rootRepo: ctx.orgMeta?.rootRepo ?? null,
          needsRootRepoPrompt: ctx.needsRootRepoPrompt,
          stateFile: ctx.stateFile,
          work: state.work,
        },
        fmt.green(`✓ Organizacion "${ctx.config.org}" lista en modo ${ctx.mode} (${ctx.rootDir}).`)
      );
    });

  initCmd
    .command('root')
    .description('Crear un repo padre unificado con repos.config.json y proteccion para no subir sub-repos')
    .option('--org <org>', 'Organizacion de GitHub')
    .option('--name <name>', 'Nombre de la carpeta/workspace (por defecto carpeta actual)')
    .option('--dir <path>', 'Directorio destino (por defecto cwd)')
    .option('--remote', 'Crear tambien el repositorio en GitHub con gh repo create')
    .option('--public', 'Hacer publico el repo remoto (por defecto privado)')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const org = String(cmdOpts.org || rt.orgOverride || ctx.config.org || '').trim();
      if (!org) {
        throw new ReposError('Indica la organizacion con --org <org>.', EXIT_USAGE, 'MISSING_ORG');
      }
      const baseDir = cmdOpts.dir
        ? path.resolve(cmdOpts.dir)
        : cmdOpts.name
          ? path.resolve(process.cwd(), cmdOpts.name)
          : process.cwd();
      const res = initRootWorkspace({
        targetDir: baseDir,
        org,
        workspaceName: cmdOpts.name,
        createRemote: Boolean(cmdOpts.remote),
        visibility: cmdOpts.public ? 'public' : 'private',
        nonInteractive: !isTtyAvailable(rt),
      });
      emitOutput(
        rt,
        res,
        [
          fmt.green(`✓ Repo padre unificado creado en ${res.dir}`),
          `  ${CONFIG_FILENAME} generado (org: ${org})`,
          `  Proteccion de sub-repos activa (.git/info/exclude + .gitignore)`,
          res.remoteCreated ? `  Remoto creado: ${res.remoteUrl}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  initCmd
    .command('auto')
    .description('Generar plantillas auto.json y auto-repo.json en la raiz del repo actual')
    .option('-y, --yes', 'Sobrescribir si ya existen')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const a = createAutoTemplate(repoDir, yes);
      const r = createAutoRepoTemplate(repoDir, yes);
      if ((a.existed && !a.created) || (r.existed && !r.created)) {
        throw new ReposError('auto.json o auto-repo.json ya existen. Usa -y para sobrescribir.', EXIT_ERROR, 'FILE_EXISTS');
      }
      emitOutput(
        rt,
        { auto: a, autoRepo: r },
        [
          fmt.green(`✓ Plantilla creada: ${a.file}`),
          fmt.green(`✓ Plantilla creada: ${r.file}`),
          a.availableScripts.length ? fmt.dim(`  Scripts en package.json: ${a.availableScripts.join(', ')}`) : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  initCmd
    .command('auto-repo')
    .description('Generar unicamente auto-repo.json en la raiz del repo actual')
    .option('-y, --yes', 'Sobrescribir si ya existe')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt, { skipNxAuto: true });
      const { repoDir, repoName } = requireRepo(ctx);
      const r = createAutoRepoTemplate(repoDir, yes);
      if (r.existed && !r.created) {
        throw new ReposError('auto-repo.json ya existe. Usa -y para sobrescribir.', EXIT_ERROR, 'FILE_EXISTS');
      }
      emitOutput(rt, r, fmt.green(`✓ Plantilla creada: ${r.file}`));
    });

  // ---------- repos setup ----------
  program
    .command('setup')
    .description('Verificar y configurar requisitos previos (git, gh, sesion de GitHub y user.name/email)')
    .option('--check', 'Solo comprobar requisitos sin abrir asistente ni guardar cambios')
    .option('--from-gh', 'Configurar git config --global user.name y user.email desde gh')
    .option('--name <name>', 'Configurar git config --global user.name')
    .option('--email <email>', 'Configurar git config --global user.email')
    .option('--reset', 'Reiniciar la marca de verificacion inicial para volver a comprobar al arrancar')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (cmdOpts.reset) {
        const removed = resetSetupRecord();
        const clearedAutoUpdate = clearAutoUpdatePreference();
        emitOutput(
          rt,
          { reset: true, existed: removed, autoUpdateReset: clearedAutoUpdate },
          removed || clearedAutoUpdate
            ? fmt.green('Verificacion inicial reiniciada: se comprobara nuevamente en el proximo arranque.')
            : 'No habia verificacion inicial guardada.'
        );
        return;
      }

      if (cmdOpts.fromGh) {
        const id = configureGitIdentityFromGh();
        const report = checkPrerequisites();
        if (report.ok) saveSetupRecord(report);
        emitOutput(
          rt,
          { identity: id, report },
          fmt.green(`✓ Identidad Git configurada desde GitHub: ${id.name} <${id.email}>`)
        );
        return;
      }

      if (cmdOpts.name || cmdOpts.email) {
        const current = checkPrerequisites();
        const id = setGitGlobalIdentity(
          String(cmdOpts.name || current.gitName || ''),
          String(cmdOpts.email || current.gitEmail || '')
        );
        const report = checkPrerequisites();
        if (report.ok) saveSetupRecord(report);
        emitOutput(
          rt,
          { identity: id, report },
          fmt.green(`✓ Identidad global de Git guardada: ${id.name} <${id.email}>`)
        );
        return;
      }

      if (cmdOpts.check || !tty) {
        const report = checkPrerequisites();
        if (report.ok && !cmdOpts.check) saveSetupRecord(report);
        const lines = [
          fmt.bold('Verificacion del entorno (repos setup):'),
          ...report.checks.map(
            (c) =>
              `  ${c.ok ? fmt.green('✓') : fmt.red('✖')} ${c.label.padEnd(36)} ${c.detail}${c.hint ? `\n      ${fmt.yellow(c.hint)}` : ''}`
          ),
        ];
        if (!report.ok && !cmdOpts.check) {
          throw new ReposError(lines.join('\n'), EXIT_ERROR, 'PREREQ_FAILED', report);
        }
        emitOutput(rt, report, lines.join('\n'));
        if (cmdOpts.check && !report.ok) process.exitCode = EXIT_ERROR;
        return;
      }

      const ui = await loadUi();
      const res = await ui.runSetupWizard();
      if (res.ok) {
        if (!isAutoUpdateDisabledByEnv() && !hasAutoUpdatePreference()) {
          const enabled = await ui.runAutoUpdatePrompt();
          setAutoUpdateEnabled(enabled);
        }
        console.log(fmt.green('✓ Entorno verificado y listo para usar repos.'));
      } else {
        throw new ReposError(
          'Quedaron requisitos pendientes por configurar. Vuelve a ejecutar "repos setup".',
          EXIT_ERROR,
          'PREREQ_FAILED',
          res.report
        );
      }
    });

  // ---------- repos config ----------
  const parseCsvList = (raw: string): string[] => {
    const t = raw.trim();
    if (!t || t.toLowerCase() === 'none' || t.toLowerCase() === 'clear') return [];
    return t
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const resolveConfigTarget = (ctx: WorkspaceContext, repoOpt?: string): ConfigTargetRepo => {
    const targets = listConfigurableRepos(ctx);
    if (!targets.length) {
      throw new ReposError('No se encontraron repositorios configurables en este workspace.', EXIT_ERROR, 'NO_REPOS');
    }
    if (repoOpt) {
      const q = repoOpt.trim();
      if (q.toLowerCase() === 'root') {
        const root = targets.find((t) => t.isRoot);
        if (!root) {
          throw new ReposError(
            'No hay repositorio padre (root) configurado en este workspace.',
            EXIT_ERROR,
            'NO_ROOT_REPO'
          );
        }
        return root;
      }
      const match = targets.find((t) => t.name === q);
      if (!match) {
        throw new ReposError(
          `Repo "${q}" no encontrado. Disponibles: ${targets.map((t) => (t.isRoot ? `${t.name} (root)` : t.name)).join(', ')}`,
          EXIT_USAGE,
          'REPO_NOT_FOUND'
        );
      }
      return match;
    }
    if (ctx.repoDir) {
      const resolved = path.resolve(ctx.repoDir);
      const cur = targets.find((t) => path.resolve(t.dir) === resolved);
      if (cur) return cur;
    }
    return targets[0];
  };

  const resolveTargetBranch = (target: ConfigTargetRepo, branchOpt?: string): string => {
    const b = (branchOpt || '').trim() || (target.currentBranch !== '(detached)' ? target.currentBranch : '');
    if (!b) {
      throw new ReposError(
        `HEAD desacoplado en "${target.name}". Indica la rama con --branch <rama>.`,
        EXIT_USAGE,
        'MISSING_BRANCH'
      );
    }
    return b;
  };

  const formatSnapshotText = (snap: BranchConfigSnapshot): string => {
    if (snap.kind === 'root') {
      const c = snap.config;
      const ignoreKeys = Object.keys(c.ignoreFiles || {});
      return [
        fmt.bold(`[root] ${snap.repoName} · rama ${snap.branch}${snap.configExists ? '' : ' (repos.config.json aun no existe)'}`),
        `  org:               ${c.org || '(sin definir)'}`,
        `  editor:            ${c.editor}`,
        `  focusGuard:        ${c.focusGuard}`,
        `  workspaceFile:     ${c.workspaceFile}`,
        `  commit.separator:  ${c.commit.separator}`,
        `  protectedBranches: ${c.protectedBranches.join(', ') || '(ninguna)'}`,
        `  exclude:           ${c.exclude.join(', ') || '(ninguno)'}`,
        `  include:           ${c.include ? c.include.join(', ') : '(todos)'}`,
        `  ignoreFiles:       ${
          ignoreKeys.length
            ? ignoreKeys.map((k) => `${k}: [${c.ignoreFiles[k].join(', ')}]`).join(' · ')
            : '(ninguno)'
        }`,
      ].join('\n');
    }
    return [
      fmt.bold(`${snap.repoName} · rama ${snap.branch}`),
      `  stack / framework: ${snap.stack}${snap.detectedStack ? ` (detectado: ${snap.detectedStack})` : ''}`,
      `  auto-repo.json:    ${snap.autoRepoManager || '(ninguno)'}${snap.detectedManager ? ` (detectado: ${snap.detectedManager})` : ''}`,
      `  commands_down:     ${snap.commandsDown.join(', ') || '(ninguno)'}`,
      `  commands_commit:   ${snap.commandsCommit.join(', ') || '(ninguno)'}`,
      `  commands_up:       ${snap.commandsUp.join(', ') || '(ninguno)'}`,
      `  auto.message:      ${snap.autoMessage || '(por defecto)'}`,
      `  focusPins:         ${snap.focusPins.join(', ') || '(ninguno)'}`,
      `  toPins:            ${snap.toPins.join(', ') || '(ninguno)'}`,
      `  foco inicial rama: ${snap.branchDefaultFocus || '(ninguno)'}`,
    ].join('\n');
  };

  const configCmd = program
    .command('config')
    .description('Panel interactivo (root + sub-repos por rama) para editar, commitear y subir configuraciones')
    .option('--repo <name>', 'Preseleccionar repo ("root" o nombre del sub-repo)')
    .option('--branch <branch>', 'Preseleccionar rama')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      if (!tty) {
        const targets = listConfigurableRepos(ctx);
        const payload = {
          mode: ctx.mode,
          org: ctx.config.org || null,
          repos: targets,
          effectiveConfig: ctx.config,
        };
        const lines = [
          fmt.bold('Repositorios configurables (root primero):'),
          ...targets.map(
            (t) => `  ${t.isRoot ? fmt.cyan('[root] ') : '       '}${t.name.padEnd(24)} (${t.currentBranch})`
          ),
          fmt.dim('Usa "repos config show --repo <root|repo> --branch <rama>" o "repos config set <clave> <valor>".'),
        ];
        emitOutput(rt, payload, lines.join('\n'));
        return;
      }
      const ui = await loadUi();
      await ui.runConfigPanel(ctx, {
        initialRepo: cmdOpts.repo ? String(cmdOpts.repo) : undefined,
        initialBranch: cmdOpts.branch ? String(cmdOpts.branch) : undefined,
      });
    });

  configCmd
    .command('show')
    .description('Mostrar la configuracion de un repo (root o sub-repo) en una rama especifica')
    .option('--repo <name>', 'Repo objetivo ("root" o nombre del sub-repo)')
    .option('--branch <branch>', 'Rama a inspeccionar (por defecto rama actual)')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const parentOpts = configCmd.opts();
      const target = resolveConfigTarget(ctx, cmdOpts.repo ?? parentOpts.repo);
      const branch = resolveTargetBranch(target, cmdOpts.branch ?? parentOpts.branch);
      const snap = loadBranchConfigSnapshot(ctx, target, branch);
      emitOutput(rt, snap, formatSnapshotText(snap));
    });

  configCmd
    .command('set <key> <value>')
    .description('Editar/crear configuracion en una rama especifica, hacer commit y subir a origin')
    .option('--repo <name>', 'Repo objetivo ("root" o nombre del sub-repo)')
    .option('--branch <branch>', 'Rama donde guardar la configuracion (por defecto rama actual)')
    .option('--no-push', 'Guardar y commitear solo en local sin hacer push al remoto')
    .action((key: string, value: string, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const parentOpts = configCmd.opts();
      const target = resolveConfigTarget(ctx, cmdOpts.repo ?? parentOpts.repo);
      const branch = resolveTargetBranch(target, cmdOpts.branch ?? parentOpts.branch);
      const k = key.trim();
      const v = value.trim();

      let patch: RootConfigPatch | SubRepoConfigPatch;

      if (target.isRoot) {
        const p: RootConfigPatch = {};
        if (k === 'editor') p.editor = v;
        else if (k === 'workspaceFile') p.workspaceFile = v;
        else if (k === 'protectedBranches') p.protectedBranches = parseCsvList(v);
        else if (k === 'exclude') p.exclude = parseCsvList(v);
        else if (k === 'include') p.include = v.toLowerCase() === 'null' || v.toLowerCase() === 'none' ? null : parseCsvList(v);
        else if (k === 'focusGuard') {
          const mode = v.toLowerCase();
          if (mode !== 'off' && mode !== 'warn' && mode !== 'block') {
            throw new ReposError('focusGuard debe ser: off, warn o block.', EXIT_USAGE, 'INVALID_VALUE');
          }
          p.focusGuard = mode;
        } else if (k === 'commit.separator') {
          p.commitSeparator = v || '/';
        } else if (k.startsWith('ignoreFiles.')) {
          const repoKey = k.slice('ignoreFiles.'.length).trim();
          if (!repoKey) throw new ReposError('Usa ignoreFiles.<repo> o ignoreFiles.*', EXIT_USAGE);
          const cur = loadBranchConfigSnapshot(ctx, target, branch);
          const nextMap = cur.kind === 'root' ? { ...cur.config.ignoreFiles } : {};
          const list = parseCsvList(v);
          if (list.length) nextMap[repoKey] = list;
          else delete nextMap[repoKey];
          p.ignoreFiles = nextMap;
        } else {
          throw new ReposError(
            `Clave no soportada para [root]: "${k}". Claves validas: editor, workspaceFile, protectedBranches, exclude, include, focusGuard, commit.separator, ignoreFiles.<repo>.`,
            EXIT_USAGE,
            'INVALID_CONFIG_KEY'
          );
        }
        patch = p;
      } else {
        const p: SubRepoConfigPatch = {};
        if (k === 'stack' || k === 'framework') {
          const norm = v.toLowerCase();
          const valid = REPO_STACK_OPTIONS.find((o) => o.key === norm);
          if (!valid) {
            throw new ReposError(
              `Stack desconocido: "${v}". Opciones validas: ${REPO_STACK_OPTIONS.map((o) => o.key).join(', ')}.`,
              EXIT_USAGE,
              'INVALID_VALUE'
            );
          }
          p.stack = valid.key as RepoStack;
        } else if (k === 'auto-repo' || k === 'autoRepo') {
          p.autoRepoManager = !v || v.toLowerCase() === 'none' || v.toLowerCase() === 'off' ? null : v.toLowerCase();
        } else if (k === 'auto.commands_up' || k === 'commands_up') {
          p.commandsUp = parseCsvList(v);
        } else if (k === 'auto.commands_down' || k === 'commands_down') {
          p.commandsDown = parseCsvList(v);
        } else if (k === 'auto.commands_commit' || k === 'commands_commit') {
          p.commandsCommit = parseCsvList(v);
        } else if (k === 'auto.message') {
          p.autoMessage = v.toLowerCase() === 'none' || v.toLowerCase() === 'clear' ? '' : v;
        } else if (k === 'focusPins') {
          p.focusPins = parseCsvList(v);
        } else if (k === 'toPins') {
          p.toPins = parseCsvList(v);
        } else if (k === 'focus' || k === 'branchDefaultFocus') {
          p.branchDefaultFocus = !v || v.toLowerCase() === 'none' || v.toLowerCase() === 'clear' ? null : v;
        } else {
          throw new ReposError(
            `Clave no soportada para sub-repo: "${k}". Claves validas: stack, auto-repo, auto.commands_up, auto.commands_down, auto.commands_commit, auto.message, focusPins, toPins, focus.`,
            EXIT_USAGE,
            'INVALID_CONFIG_KEY'
          );
        }
        patch = p;
      }

      const res = saveAndPushBranchConfig(ctx, target, branch, patch, {
        push: cmdOpts.push !== false,
        nonInteractive: !isTtyAvailable(rt),
      });

      const lines = [
        res.committed
          ? res.pushed
            ? fmt.green(`✓ ${res.repoName} (${res.branch}): guardado, commiteado y subido (${res.commitSha})`)
            : fmt.green(`✓ ${res.repoName} (${res.branch}): guardado y commiteado en local (${res.commitSha})`)
          : fmt.yellow(`Sin cambios nuevos en ${res.repoName} (${res.branch}).`),
        res.filesTouched.length ? fmt.dim(`  Archivos: ${res.filesTouched.join(', ')}`) : '',
        res.pushWarning ? fmt.yellow(`  Aviso push: ${res.pushWarning}`) : '',
      ].filter(Boolean);

      emitOutput(rt, res, lines.join('\n'));
    });

  // ---------- repos docs ----------
  program
    .command('docs')
    .description('Generar o actualizar CLI_CONFIG_GUIDE.md en la raiz del workspace')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const res = generateDocsGuide(ctx);
      emitOutput(rt, { file: res.file }, fmt.green(`✓ Documentacion generada en: ${res.file}`));
    });

  // ---------- repos copy [<origen> to <destino>] ----------
  program
    .command('copy [args...]')
    .alias('cp')
    .description('Copiar o mover archivos/carpetas a otra rama o repositorio con explorador de 2 paneles')
    .option('--move', 'Mover (elimina el origen tras confirmar y sincronizar en destino)')
    .option('--branch <branch>', 'Rama base destino en el repositorio destino')
    .option('--new-branch <name>', 'Crear una rama adicional en el repositorio destino')
    .option('--direct', 'Aplicar directamente en la rama destino sin crear rama adicional')
    .option('-m, --message <msg>', 'Mensaje de commit personalizado')
    .option('--no-push', 'Crear el commit local sin hacer push al remoto')
    .option('-y, --yes', 'Ejecutar directamente sin abrir el explorador interactivo')
    .action(async (rawArgs: string[], cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      const cwd = process.cwd();

      const { originArg, destArg } = parseCopyCliArgs(rawArgs || []);
      const resolved = resolveCopyTargets(ctx, cwd, originArg, destArg);
      if (cmdOpts.branch) {
        resolved.destBranch = String(cmdOpts.branch).trim();
      }
      const mode: CopyOperationMode = cmdOpts.move ? 'move' : 'copy';

      if (tty && !yes) {
        const ui = await loadUi();
        await ui.runCopyExplorer(ctx, {
          cwd,
          initial: resolved,
          initialMode: mode,
          initialNewBranch: cmdOpts.newBranch ? String(cmdOpts.newBranch).trim() : undefined,
          initialCommitMessage: cmdOpts.message ? String(cmdOpts.message) : undefined,
          noPush: cmdOpts.push === false,
        });
        return;
      }

      if (!resolved.preselectedPaths.length) {
        throw new ReposError(
          'Sin TTY indica el origen y destino: repos copy <origen> to <repo[:rama[/carpeta]]> [--new-branch <rama> | --direct] -y',
          EXIT_USAGE,
          'MISSING_ORIGIN'
        );
      }
      if (!resolved.destRepo) {
        throw new ReposError(
          'No se pudo resolver el repositorio destino. Usa formato "<repo>", "<repo>:<rama>" o "<repo>:<rama>/<carpeta>".',
          EXIT_USAGE,
          'MISSING_DESTINATION'
        );
      }
      const baseBranch = resolved.destBranch || resolved.destRepo.currentBranch || 'main';
      const createNewBranch = Boolean(cmdOpts.newBranch) && !cmdOpts.direct;

      const res = executeCopyOrMove(ctx, {
        sourcePaths: resolved.preselectedPaths,
        sourceBaseDir: resolved.originDir,
        sourceRepoDir: ctx.repoDir,
        sourceRepoName: ctx.repoName,
        destRepoDir: resolved.destRepo.dir,
        destRepoName: resolved.destRepo.name,
        destBaseBranch: baseBranch,
        createNewBranch,
        newBranchName: createNewBranch ? String(cmdOpts.newBranch).trim() : undefined,
        destSubfolder: resolved.destSubfolder || '',
        mode,
        commitMessage: cmdOpts.message ? String(cmdOpts.message) : undefined,
        push: cmdOpts.push !== false,
        nonInteractive: true,
      });

      const verb = res.mode === 'move' ? 'movido(s)' : 'copiado(s)';
      const lines = [
        fmt.green(
          `✓ ${res.copiedFiles.length} archivo(s) ${verb} → ${res.destRepoName}:${res.targetBranch}${res.destSubfolder ? `/${res.destSubfolder}` : ''}`
        ),
        `  Commit: ${res.commitSha.slice(0, 8)} · ${res.commitMessage}`,
        res.pushed
          ? fmt.green(`  Remoto: sincronizado con origin/${res.targetBranch}`)
          : res.pushWarning
            ? fmt.yellow(`  Remoto: ${res.pushWarning}`)
            : fmt.dim('  Remoto: sin push'),
      ];
      emitOutput(rt, res, lines.join('\n'));
    });

  // ---------- repos linear (optional Linear Backlog + task-code autocomplete) ----------
  const linearCmd = program
    .command('linear')
    .description('Integracion opcional con Linear: login (API Key), vincular proyecto y ver Backlog')
    .action(async () => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      if (tty) {
        const ui = await loadUi();
        await ui.runLinearPanel(ctx, 'auto');
        return;
      }
      const res = await fetchLinearBacklogIssues(ctx);
      emitOutput(
        rt,
        res,
        res.enabled
          ? res.issues.length
            ? res.issues.map((i) => `${i.identifier.padEnd(9)} ${i.title}`).join('\n')
            : 'No hay tareas en Backlog.'
          : 'Linear no configurado o sin sesion (opcional). Usa "repos linear login" y "repos linear link".'
      );
    });

  linearCmd
    .command('login')
    .description('Iniciar sesion en Linear con Personal API Key (lin_api_...)')
    .option('--key <apiKey>', 'Personal API Key de Linear (para uso sin TTY)')
    .action(async (cmdOpts: { key?: string }) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;
      const key = (cmdOpts.key || '').trim();
      if (!key) {
        if (!tty) {
          throw new ReposError('Sin TTY pasa --key <lin_api_...> o define LINEAR_API_KEY.', EXIT_USAGE, 'MISSING_LINEAR_KEY');
        }
        const ui = await loadUi();
        await ui.runLinearPanel(ctx, 'login');
        return;
      }
      const check = await withCliProgress(rt, 'Validando API Key con Linear', () => validateLinearApiKey(key));
      if (!check.ok || !check.viewer) {
        throw new ReposError(check.error || 'API Key de Linear invalida.', EXIT_ERROR, 'LINEAR_AUTH_FAILED');
      }
      saveLinearAuth(key, check.viewer);
      emitOutput(
        rt,
        { authenticated: true, viewer: check.viewer, maskedKey: maskLinearApiKey(key) },
        fmt.green(`✓ Sesion de Linear iniciada como ${check.viewer.name} (${check.viewer.email}).`)
      );
    });

  linearCmd
    .command('logout')
    .alias('logouth')
    .description('Cerrar sesion local de Linear (borra la Personal API Key guardada)')
    .action(() => {
      const rt = getRuntime(program);
      const removed = clearLinearAuth();
      emitOutput(
        rt,
        { loggedOut: true, removed },
        removed ? fmt.green('✓ Sesion local de Linear cerrada.') : 'No habia sesion local de Linear guardada.'
      );
    });

  linearCmd
    .command('status')
    .description('Ver estado de sesion de Linear y proyecto vinculado al workspace')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const keyInfo = getLinearApiKey();
      const rec = readLinearAuth();
      const linked = ctx.config.linear || null;
      const data = {
        authenticated: Boolean(keyInfo),
        source: keyInfo?.source || null,
        maskedKey: keyInfo ? maskLinearApiKey(keyInfo.apiKey) : null,
        viewer: rec?.viewer || null,
        linkedProject: linked,
      };
      const lines = [
        `Linear sesion: ${keyInfo ? fmt.green(`activa (${rec?.viewer?.name || maskLinearApiKey(keyInfo.apiKey)})`) : fmt.dim('no iniciada (opcional)')}`,
        `Proyecto vinculado: ${linked ? fmt.cyan(`${linked.teamKey}${linked.projectName ? ` · ${linked.projectName}` : ' · Todo el equipo'}`) : fmt.dim('(ninguno)')}`,
      ];
      emitOutput(rt, data, lines.join('\n'));
    });

  linearCmd
    .command('link')
    .description('Vincular un equipo/proyecto de Linear al repo raiz (repos.config.json)')
    .option('--team <keyOrId>', 'Clave o ID del equipo de Linear (ej. TUS)')
    .option('--project <nameOrId>', 'Nombre o ID del proyecto de Linear')
    .option('--unlink', 'Desvincular Linear de este workspace')
    .action(async (cmdOpts: { team?: string; project?: string; unlink?: boolean }) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (cmdOpts.unlink) {
        const saved = saveLinearProjectToWorkspace(ctx, null);
        emitOutput(rt, { unlinked: true, file: saved.file }, fmt.green('✓ Linear desvinculado de este workspace.'));
        return;
      }

      if (!cmdOpts.team && !cmdOpts.project) {
        if (!tty) {
          throw new ReposError('Sin TTY pasa --team <key> [--project <nombre>] o --unlink.', EXIT_USAGE);
        }
        const ui = await loadUi();
        await ui.runLinearPanel(ctx, 'link');
        return;
      }

      const keyInfo = getLinearApiKey();
      if (!keyInfo) {
        throw new ReposError('Primero inicia sesion con "repos linear login".', EXIT_ERROR, 'LINEAR_NOT_LOGGED_IN');
      }
      const list = await withCliProgress(rt, 'Consultando equipos y proyectos de Linear', () =>
        listLinearTeamsAndProjects(keyInfo.apiKey)
      );
      if (!list.ok) throw new ReposError(list.error || 'Error consultando Linear.', EXIT_ERROR);

      const teamQ = String(cmdOpts.team || '').trim().toLowerCase();
      const team =
        list.teams.find(
          (t) => t.id.toLowerCase() === teamQ || t.key.toLowerCase() === teamQ || t.name.toLowerCase() === teamQ
        ) || (cmdOpts.project ? list.teams.find((t) => t.projects.some((p) => p.id === cmdOpts.project || p.name.toLowerCase() === cmdOpts.project!.toLowerCase())) : undefined);
      if (!team) {
        throw new ReposError(`No se encontro el equipo "${cmdOpts.team}" en Linear.`, EXIT_ERROR, 'LINEAR_TEAM_NOT_FOUND');
      }
      let proj: { id: string; name: string } | null = null;
      if (cmdOpts.project) {
        const pq = cmdOpts.project.trim().toLowerCase();
        proj = team.projects.find((p) => p.id.toLowerCase() === pq || p.name.toLowerCase() === pq) || null;
        if (!proj) {
          throw new ReposError(`No se encontro el proyecto "${cmdOpts.project}" en el equipo ${team.key}.`, EXIT_ERROR, 'LINEAR_PROJECT_NOT_FOUND');
        }
      }
      const cfg = {
        teamId: team.id,
        teamKey: team.key,
        teamName: team.name,
        projectId: proj?.id || null,
        projectName: proj?.name || null,
      };
      const saved = saveLinearProjectToWorkspace(ctx, cfg);
      emitOutput(
        rt,
        { linked: cfg, file: saved.file },
        fmt.green(`✓ Vinculado a Linear: ${team.key}${proj ? ` · ${proj.name}` : ' (todo el equipo)'} (${saved.file})`)
      );
    });

  linearCmd
    .command('backlog')
    .description('Listar tareas en Backlog del proyecto de Linear vinculado')
    .option('--refresh', 'Ignorar cache y consultar en vivo')
    .action(async (cmdOpts: { refresh?: boolean }) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const res = await withCliProgress(rt, 'Consultando Backlog en Linear', () =>
        fetchLinearBacklogIssues(ctx, { force: Boolean(cmdOpts.refresh) })
      );
      if (!res.enabled) {
        emitOutput(
          rt,
          res,
          'Linear no esta activo en este workspace (opcional). Usa "repos linear login" y "repos linear link".'
        );
        return;
      }
      if (res.error && res.issues.length === 0) {
        throw new ReposError(res.error, EXIT_ERROR, 'LINEAR_BACKLOG_ERROR');
      }
      emitOutput(
        rt,
        res,
        res.issues.length
          ? res.issues.map((i) => `${fmt.cyan(i.identifier.padEnd(9))} ${i.title}${i.priority > 0 ? fmt.dim(` [${i.priorityLabel}]`) : ''}`).join('\n')
          : 'No hay tareas en Backlog.'
      );
    });

  // ---------- repos upgrade (self-update) ----------
  program
    .command('upgrade')
    .alias('self-update')
    .description('Comprobar y actualizar el binario/paquete de repos a la ultima version')
    .option('--check', 'Solo comprobar si hay una version mas reciente sin instalar')
    .option('-f, --force', 'Reinstalar incluso si ya estas en la ultima version')
    .option('--auto-update <mode>', 'Activar, desactivar o consultar auto-update en segundo plano: on | off | status')
    .action(async (opts: { check?: boolean; force?: boolean; autoUpdate?: string }) => {
      const rt = getRuntime(program);
      if (opts.autoUpdate !== undefined) {
        const mode = String(opts.autoUpdate).trim().toLowerCase();
        const disabledByEnv = isAutoUpdateDisabledByEnv();
        if (mode === 'status') {
          const pref = getAutoUpdatePreference();
          const effectiveEnabled = isAutoUpdateEnabled();
          const label = disabledByEnv
            ? fmt.yellow(
                `ℹ Auto-actualizacion: ${pref === true ? 'activada' : pref === false ? 'desactivada' : 'sin configurar'}, pero bloqueada en esta sesion por REPOS_NO_AUTO_UPDATE/CI.`
              )
            : pref === true
              ? fmt.green('✓ Auto-actualizacion: activada (comprueba en segundo plano cada 6h).')
              : pref === false
                ? fmt.yellow('ℹ Auto-actualizacion: desactivada (actualizaciones solo manuales con "repos upgrade").')
                : fmt.yellow('ℹ Auto-actualizacion: pendiente de configurar (se preguntara al abrir repos).');
          emitOutput(
            rt,
            {
              autoUpdateEnabled: pref === true,
              configured: pref !== null,
              disabledByEnv,
              effectiveEnabled,
            },
            label
          );
          return;
        }
        if (mode === 'on' || mode === 'enable' || mode === 'true' || mode === '1') {
          setAutoUpdateEnabled(true);
          emitOutput(
            rt,
            {
              autoUpdateEnabled: true,
              configured: true,
              disabledByEnv,
              effectiveEnabled: !disabledByEnv,
            },
            disabledByEnv
              ? fmt.yellow('✓ Auto-actualizacion activada en configuracion (bloqueada en esta sesion por REPOS_NO_AUTO_UPDATE/CI).')
              : fmt.green('✓ Auto-actualizacion activada (comprueba en segundo plano cada 6h).')
          );
          return;
        }
        if (mode === 'off' || mode === 'disable' || mode === 'false' || mode === '0') {
          setAutoUpdateEnabled(false);
          emitOutput(
            rt,
            {
              autoUpdateEnabled: false,
              configured: true,
              disabledByEnv,
              effectiveEnabled: false,
            },
            fmt.green('✓ Auto-actualizacion desactivada (puedes actualizar manualmente con "repos upgrade").')
          );
          return;
        }
        throw new ReposError(
          `Valor invalido para --auto-update: "${opts.autoUpdate}". Usa: on | off | status.`,
          EXIT_USAGE,
          'INVALID_AUTO_UPDATE_MODE'
        );
      }
      const res = await withCliProgress(
        rt,
        opts.check ? 'Comprobando última versión de repos' : 'Actualizando repos y extensión VS Code',
        () =>
          runSelfUpdate({
            checkOnly: Boolean(opts.check),
            force: Boolean(opts.force),
            silent: false,
          })
      );
      const state = readSelfUpdateState();
      if (res.error) {
        throw new ReposError(res.error, EXIT_ERROR, 'SELF_UPDATE_FAILED', res);
      }
      if (res.skippedReason === 'dev-checkout') {
        emitOutput(
          rt,
          { ...res, lastCheckedAt: state?.lastCheckedAt || null },
          fmt.yellow(
            `ℹ repos v${res.currentVersion} corre desde codigo fuente local (${res.targetPath}); auto-actualizacion omitida.`
          )
        );
        return;
      }
      if (res.skippedReason) {
        emitOutput(
          rt,
          { ...res, lastCheckedAt: state?.lastCheckedAt || null },
          fmt.yellow(`ℹ Actualizacion omitida (${res.skippedReason}).`)
        );
        return;
      }
      if (opts.check) {
        const line = res.upToDate
          ? fmt.green(`✓ repos v${res.currentVersion} esta actualizado (ultima: v${res.latestVersion}).`)
          : fmt.cyan(
              `↑ Nueva version disponible: v${res.currentVersion} → v${res.latestVersion} (ejecuta "repos upgrade").`
            );
        emitOutput(rt, { ...res, lastCheckedAt: state?.lastCheckedAt || null }, line);
        return;
      }
      if (res.upToDate) {
        emitOutput(
          rt,
          res,
          fmt.green(`✓ repos v${res.currentVersion} ya esta en la ultima version.`)
        );
        return;
      }
      emitOutput(
        rt,
        res,
        fmt.green(`✓ repos actualizado (v${res.currentVersion} → v${res.latestVersion}) [${res.mode}].`)
      );
    });

  // ---------- vscode extension management ----------
  const vscodeCmd = program
    .command('vscode')
    .description('Instalar, actualizar o gestionar la extension VS Code (con soporte de perfiles)')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--profile <nombre>', 'Perfil de VS Code objetivo (ej. mi-perfil)')
    .action((opts) => {
      const rt = getRuntime(program);
      const profile = opts.profile ?? program.opts<{ profile?: string }>().profile ?? process.env.REPOS_PROFILE;
      const st = getVsCodeExtensionStatus({ editor: opts.editor, profile });
      emitOutput(
        rt,
        st,
        [
          `Editor: ${st.editor} (${st.editorAvailable ? 'disponible' : 'no encontrado'})`,
          st.profile ? `Perfil: ${st.profile}` : '',
          `Extension: ${st.extensionId} · empaquetada v${st.bundledVersion} · ${st.installed ? `instalada v${st.installedVersion}` : 'no instalada'}`,
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  vscodeCmd
    .command('status')
    .description('Comprobar si la extension VS Code esta instalada')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--profile <nombre>', 'Perfil de VS Code objetivo')
    .action((opts) => {
      const rt = getRuntime(program);
      const profile = opts.profile ?? program.opts<{ profile?: string }>().profile ?? process.env.REPOS_PROFILE;
      const st = getVsCodeExtensionStatus({ editor: opts.editor, profile });
      emitOutput(
        rt,
        st,
        [
          `Editor: ${st.editor} (${st.editorAvailable ? 'disponible' : 'no encontrado'})`,
          st.profile ? `Perfil: ${st.profile}` : '',
          `Extension: ${st.extensionId}`,
          `Version empaquetada: v${st.bundledVersion}`,
          `Estado: ${st.installed ? (st.updateAvailable ? `instalada v${st.installedVersion} (actualizacion disponible)` : `instalada v${st.installedVersion} (al dia)`) : 'no instalada'}`,
        ]
          .filter(Boolean)
          .join('\n')
      );
    });

  vscodeCmd
    .command('install')
    .description('Instalar o actualizar la extension VS Code (.vsix)')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--profile <nombre>', 'Perfil de VS Code objetivo')
    .option('--all-profiles', 'Instalar en Default y en todos los perfiles detectados')
    .option('--select-profile', 'Abrir el selector interactivo de perfiles')
    .option('--remote', 'Descargar la ultima version del .vsix desde GitHub Pages')
    .option('--vsix <ruta>', 'Ruta a un archivo .vsix local')
    .action(async (opts) => {
      const rt = getRuntime(program);
      if (opts.selectProfile) {
        const sel = await selectAndInstallVsCodeExtension({
          editor: opts.editor,
          vsixPath: opts.vsix,
          remote: Boolean(opts.remote),
        });
        if (rt.json) {
          emitOutput(rt, sel, '');
          return;
        }
        if (sel.cancelled) {
          console.log(sel.message);
          return;
        }
        if (!sel.ok) throw new ReposError(sel.message, EXIT_ERROR, 'VSIX_SELECT_FAILED', sel);
        console.log(fmt.green(`✓ ${sel.message}`));
        return;
      }
      if (opts.allProfiles) {
        const profiles = listEditorProfiles({ editor: opts.editor });
        const targets: Array<string | undefined> = [undefined, ...profiles.map((p) => p.name)];
        const results = [];
        for (const p of targets) {
          const r = await installVsCodeExtension({
            editor: opts.editor,
            profile: p,
            vsixPath: opts.vsix,
            remote: Boolean(opts.remote),
          });
          results.push(r);
        }
        const failed = results.filter((r) => r.action === 'failed');
        if (failed.length > 0) {
          throw new ReposError(
            failed.map((f) => f.message || 'Error instalando extensión.').join(' | '),
            EXIT_ERROR,
            'VSIX_INSTALL_FAILED',
            { results }
          );
        }
        emitOutput(
          rt,
          { results },
          results.map((r) => fmt.green(`✓ ${r.message}`)).join('\n')
        );
        return;
      }

      const profile = opts.profile ?? program.opts<{ profile?: string }>().profile ?? process.env.REPOS_PROFILE;
      const res = await installVsCodeExtension({
        editor: opts.editor,
        profile,
        vsixPath: opts.vsix,
        remote: Boolean(opts.remote),
      });
      if (res.action === 'failed') {
        throw new ReposError(res.message || 'Error instalando extensión VS Code.', EXIT_ERROR, 'VSIX_INSTALL_FAILED', res);
      }
      emitOutput(rt, res, fmt.green(`✓ ${res.message}`));
    });

  vscodeCmd
    .command('select-profile')
    .description('Detectar perfiles de VS Code y elegir interactivamente en cual instalar')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--remote', 'Descargar la ultima version del .vsix desde GitHub Pages')
    .option('--vsix <ruta>', 'Ruta a un archivo .vsix local')
    .action(async (opts) => {
      const rt = getRuntime(program);
      const sel = await selectAndInstallVsCodeExtension({
        editor: opts.editor,
        vsixPath: opts.vsix,
        remote: Boolean(opts.remote),
      });
      if (rt.json) {
        emitOutput(rt, sel, '');
        return;
      }
      if (sel.cancelled) {
        console.log(sel.message);
        return;
      }
      if (!sel.ok) throw new ReposError(sel.message, EXIT_ERROR, 'VSIX_SELECT_FAILED', sel);
      console.log(fmt.green(`✓ ${sel.message}`));
    });

  vscodeCmd
    .command('uninstall')
    .description('Desinstalar la extension VS Code')
    .option('--editor <cmd>', 'Editor objetivo (code, code-insiders, cursor, windsurf, agy, codium)')
    .option('--profile <nombre>', 'Perfil de VS Code objetivo')
    .option('--all-profiles', 'Desinstalar de Default y de todos los perfiles detectados')
    .action((opts) => {
      const rt = getRuntime(program);
      if (opts.allProfiles) {
        const profiles = listEditorProfiles({ editor: opts.editor });
        const targets: Array<string | undefined> = [undefined, ...profiles.map((p) => p.name)];
        const results = targets.map((p) =>
          uninstallVsCodeExtension({ editor: opts.editor, profile: p })
        );
        emitOutput(
          rt,
          { results },
          results.map((r) => (r.ok ? fmt.green(`✓ ${r.message}`) : fmt.yellow(`⚠ ${r.message}`))).join('\n')
        );
        return;
      }

      const profile = opts.profile ?? program.opts<{ profile?: string }>().profile ?? process.env.REPOS_PROFILE;
      const res = uninstallVsCodeExtension({ editor: opts.editor, profile });
      if (!res.ok) {
        throw new ReposError(res.message, EXIT_ERROR, 'VSIX_UNINSTALL_FAILED', res);
      }
      emitOutput(rt, res, fmt.green(`✓ ${res.message}`));
    });

  // ---------- internal silent Nx root auto-install worker (hidden) ----------
  program
    .command('__nx-sync <repoDir>', { hidden: true })
    .action((repoDir: string) => {
      runNxRootInstallSync(repoDir);
    });

  // ---------- internal discreet self-update worker (hidden) ----------
  program
    .command('__self-update', { hidden: true })
    .action(async () => {
      try {
        await runSelfUpdate({ silent: true });
      } catch {
        /* discreet worker: never print errors */
      }
    });

  return program;
}
