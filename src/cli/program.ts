import { Command } from 'commander';
import path from 'node:path';
import {
  createAutoRepoTemplate,
  createAutoTemplate,
  initRootWorkspace,
} from '../core/auto.ts';
import {
  applyConflictResolution,
  createBranch,
  deleteBranch,
  detectOngoingOperation,
  executeCommitAndPush,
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
  setFocusForBranch,
  setFocusPin,
  switchBranch,
  unstageIgnoredFiles,
} from '../core/branch.ts';
import { CONFIG_FILENAME, resolveWorkspaceContext } from '../core/config.ts';
import { generateDocsGuide } from '../core/docs.ts';
import { buildFixActionsForReport, diagnoseRepository } from '../core/doctor.ts';
import { git, gitOut } from '../core/exec.ts';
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
} from '../core/repos.ts';
import {
  applyIgnore,
  ensureInitializedState,
  getCurrentBranch,
  listLocalRepos,
  loadState,
  setRepoVisible,
  updateWorkspace,
} from '../core/state.ts';
import {
  EXIT_CONFLICT,
  EXIT_ERROR,
  EXIT_USAGE,
  GYT_VERSION,
  GytError,
  isTtyAvailable,
  RuntimeOptions,
  WorkspaceContext,
} from '../core/types.ts';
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

function getCtx(rt: RuntimeOptions): WorkspaceContext {
  return resolveWorkspaceContext({
    orgOverride: rt.orgOverride,
    nonInteractive: !isTtyAvailable(rt),
  });
}

async function loadUi() {
  return import('../ui/launch.tsx');
}

export function buildProgram(): Command {
  const program = new Command();

  program
    .name('gyt')
    .description('CLI multi-repositorio y flujo de ramas/PRs con TUI compacta y soporte completo sin TTY')
    .version(GYT_VERSION, '-v, --version', 'Mostrar version de gyt')
    .option('--non-interactive', 'Forzar modo sin TTY (no abre interfaz interactiva)')
    .option('--json', 'Emitir salida estructurada en JSON')
    .option('-y, --yes', 'Confirmar automaticamente sin preguntar')
    .option('-q, --quiet', 'Minimizar salida en consola')
    .option('--org <org>', 'Especificar o sobreescribir la organizacion de GitHub')
    .showHelpAfterError('(usa "gyt help" para ver los comandos disponibles)');

  // ---------- default action (gyt without subcommand) ----------
  program.action(async () => {
    const rt = getRuntime(program);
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
          `${fmt.bold('gyt')} · org: ${ctx.config.org || '(sin detectar)'} [${ctx.mode}]${ctx.orgMeta?.rootRepo ? ` · unificacion: ${ctx.orgMeta.rootRepo}` : ''}`,
          `Raiz: ${ctx.rootDir}`,
          ctx.repoName ? `Repo actual: ${ctx.repoName} (${branch || 'detached'})${focus ? ` · focus: ${focus}` : ''}` : 'Repo actual: (ninguno)',
          `Repos de trabajo: ${state.work.length ? state.work.join(', ') : '(ninguno)'}`,
          ctx.needsRootRepoPrompt
            ? fmt.yellow(`Tip: define si "${ctx.config.org}" tiene repo de unificacion con "gyt init --root-repo <repo>" o "gyt init --no-root-repo".`)
            : '',
          fmt.dim('Usa "gyt help" para ver todos los comandos.'),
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

  // ---------- gyt help [cmd] ----------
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
        throw new GytError(`Comando desconocido: "${cmdName}".`, EXIT_USAGE, 'UNKNOWN_COMMAND');
      }
      sub.outputHelp();
    });

  // ---------- gyt commit ----------
  program
    .command('commit [message...]')
    .description('Auto-pull base, validaciones, commit, push y pasar PR borrador a listo')
    .option('-m, --message <msg>', 'Mensaje de commit')
    .option('-t, --type <type>', 'Tipo de commit (feat, fix, docs, ...)')
    .option('-y, --yes', 'No pedir confirmacion en ramas protegidas')
    .option('--allow-sensitive', 'Permitir archivos que parecen secretos')
    .option('--no-pull', 'Omitir auto-pull previo de la rama origen')
    .option('--no-hooks', 'Omitir commands_down y commands_commit de auto.json')
    .option('--on-conflict <strategy>', 'Estrategia ante conflictos sin TTY: abort | ours | theirs')
    .action(async (msgParts: string[], cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new GytError('El HEAD esta desacoplado (detached). Cambia a una rama antes de commitear.');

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
        throw new GytError(
          `Archivos sensibles detectados (${sensitive.map((s) => s.file).join(', ')}). Agregalos a .gitignore o usa --allow-sensitive.`,
          EXIT_ERROR,
          'SENSITIVE_FILES',
          { files: sensitive.map((s) => s.file) }
        );
      }

      const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
      if (!hasUpstream && !git(repoDir, ['remote', 'get-url', 'origin']).ok) {
        throw new GytError('La rama no tiene upstream y el repo no tiene remoto "origin".', EXIT_ERROR, 'NO_ORIGIN');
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
        throw new GytError(
          `"${branch}" es una rama protegida. Pasa -y/--yes para hacer commit directo sin TTY.`,
          EXIT_USAGE,
          'PROTECTED_BRANCH_CONFIRM'
        );
      }

      if (!rawMessage) {
        throw new GytError(
          'Falta el mensaje de commit (-m "<tipo>/<descripcion>").',
          EXIT_USAGE,
          'MISSING_COMMIT_MESSAGE'
        );
      }

      const parsed = parseCommitMessage(ctx, rawMessage);
      if (parsed.kind === 'missing_description') {
        throw new GytError(
          `Falta la descripcion despues de "${parsed.prefix}". Ejemplo: gyt commit -m "${parsed.prefix}tu cambio"`,
          EXIT_USAGE,
          'INVALID_COMMIT_MESSAGE'
        );
      }
      if (parsed.kind === 'missing_type') {
        const types = ctx.config.commit.types.map((t) => t.type).join(', ');
        throw new GytError(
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
              throw new GytError(res.message, EXIT_CONFLICT, 'PULL_CONFLICT', pullRes.conflict);
            }
          } else {
            throw new GytError(
              `Conflictos al traer origin/${pullRes.conflict.targetBranch} en: ${pullRes.conflict.unmerged.join(', ')}. Usa --on-conflict <abort|ours|theirs> o resuelve con "gyt doctor".`,
              EXIT_CONFLICT,
              'PULL_CONFLICT',
              pullRes.conflict
            );
          }
        }
      }

      const result = executeCommitAndPush(ctx, repoDir, branch, parsed.message, {
        noHooks: cmdOpts.hooks === false,
        nonInteractive: !tty,
        quiet: rt.quiet || rt.json,
      });

      const lines = [
        fmt.green(`✓ ${result.committedCount} archivo(s) subidos a ${result.branch} ("${result.message}").`),
      ];
      if (result.ignoredFiles.length) {
        lines.push(fmt.yellow(`ℹ Omitidos por ignoreFiles: ${result.ignoredFiles.join(', ')}`));
      }
      if (result.prMarkedReady) lines.push(fmt.green('✓ PR pasado de borrador a listo (ready).'));
      if (result.prWarning) lines.push(fmt.yellow(`Aviso PR: ${result.prWarning}`));
      emitOutput(rt, result, lines.join('\n'));
    });

  // ---------- gyt pull ----------
  program
    .command('pull')
    .description('Traer cambios remotos de la rama actual, ejecutar auto-repo.json y commands_down')
    .option('--no-install', 'Omitir instalacion de paquetes de auto-repo.json')
    .option('--no-hooks', 'Omitir commands_down de auto.json')
    .action((cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir } = requireRepo(ctx);
      const result = pullBranch(repoDir, {
        noInstall: cmdOpts.install === false,
        noHooks: cmdOpts.hooks === false,
        nonInteractive: !isTtyAvailable(rt),
        quiet: rt.quiet || rt.json,
      });
      const lines = [fmt.green(`✓ Rama "${result.branch}" actualizada desde origin.`)];
      if (result.installedManager) lines.push(fmt.dim(`  auto-repo: ${result.installedManager}`));
      if (result.hooksRun.length) lines.push(fmt.dim(`  commands_down: ${result.hooksRun.join(', ')}`));
      emitOutput(rt, result, lines.join('\n'));
    });

  // ---------- gyt focus ----------
  program
    .command('focus [folder]')
    .description('Asociar una subcarpeta del repo a la rama actual (explorador interactivo con anclados en .gyt.json)')
    .option('-c, --clear', 'Quitar el foco de la rama actual')
    .option('--status', 'Mostrar el foco actual y los anclados')
    .option('--pin <folder>', 'Anclar una carpeta en .gyt.json')
    .option('--unpin <folder>', 'Desanclar una carpeta de .gyt.json')
    .action(async (folder: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new GytError('El HEAD esta desacoplado (detached). Cambia a una rama antes de usar focus.');

      if (cmdOpts.pin) {
        const pins = setFocusPin(repoDir, String(cmdOpts.pin), true);
        emitOutput(rt, { repo: repoName, branch, pins }, fmt.green(`★ Carpeta anclada en .gyt.json: ${cmdOpts.pin}`));
        return;
      }
      if (cmdOpts.unpin) {
        const pins = setFocusPin(repoDir, String(cmdOpts.unpin), false);
        emitOutput(rt, { repo: repoName, branch, pins }, fmt.yellow(`Carpeta desanclada de .gyt.json: ${cmdOpts.unpin}`));
        return;
      }
      if (cmdOpts.status) {
        const current = getFocusForBranch(ctx, repoName, branch);
        const pins = getFocusPins(repoDir);
        emitOutput(
          rt,
          { repo: repoName, branch, focus: current, pins },
          [
            `${fmt.bold(repoName)} (${branch}): ${current ? fmt.cyan(`${repoName}/${current}`) : 'repo completo (sin foco)'}`,
            pins.length ? `Anclados (.gyt.json): ${pins.join(', ')}` : 'Anclados (.gyt.json): (ninguno)',
          ].join('\n')
        );
        return;
      }
      if (cmdOpts.clear) {
        const res = setFocusForBranch(ctx, repoDir, branch, null);
        emitOutput(rt, res, fmt.green(`Foco eliminado en ${repoName} (${branch}): se muestra el repo completo.`));
        return;
      }
      if (folder) {
        const res = setFocusForBranch(ctx, repoDir, branch, folder);
        emitOutput(rt, res, fmt.green(`Foco de ${repoName} (${branch}): ${repoName}/${res.focus}`));
        return;
      }

      if (!isTtyAvailable(rt) || rt.json) {
        throw new GytError(
          'Falta la carpeta (sin TTY usa "gyt focus <carpeta>", "--clear", "--status", "--pin" o "--unpin").',
          EXIT_USAGE,
          'TTY_REQUIRED'
        );
      }

      const ui = await loadUi();
      await ui.runFocusExplorer(ctx, repoDir, repoName, branch);
    });

  // ---------- gyt unfocus ----------
  program
    .command('unfocus')
    .description('Quitar el foco de la rama actual (atajo de "gyt focus --clear")')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new GytError('El HEAD esta desacoplado (detached).');
      const prev = getFocusForBranch(ctx, repoName, branch);
      const res = setFocusForBranch(ctx, repoDir, branch, null);
      emitOutput(
        rt,
        { ...res, hadFocus: Boolean(prev) },
        prev
          ? fmt.green(`Foco eliminado en ${repoName} (${branch}): se muestra el repo completo.`)
          : `${repoName} (${branch}) no tenia foco asignado.`
      );
    });

  // ---------- gyt doctor ----------
  program
    .command('doctor')
    .description('Diagnosticar problemas de Git/GitHub/conflictos y aplicar soluciones asistidas')
    .option('--fix <target>', 'Aplicar solucion sin TTY (id de accion, codigo de issue, o "all")')
    .option('--no-network', 'Omitir comprobaciones remotas (solo diagnostico local)')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (tty && !cmdOpts.fix) {
        const ui = await loadUi();
        await ui.runDoctorView(ctx, repoDir, Boolean(cmdOpts.network === false));
        return;
      }

      const report = diagnoseRepository(ctx, repoDir, { skipNetwork: cmdOpts.network === false });
      const actions = buildFixActionsForReport(ctx, report);

      if (cmdOpts.fix) {
        const target = String(cmdOpts.fix).trim();
        const chosen =
          target === 'all'
            ? actions.filter((a) => a.headlessSafe)
            : actions.filter((a) => a.id === target || a.issueCode === target);
        if (!chosen.length) {
          throw new GytError(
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

  // ---------- gyt branch ----------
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
            .map((b) => `${b.current ? '* ' : '  '}${b.name}${b.unpushed ? ` [↑${b.unpushed}]` : ''}${b.remoteOnly ? ' (solo origin)' : ''}`)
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
          .map((b) => `${b.current ? '* ' : '  '}${b.name.padEnd(28)} ${b.unpushed ? `↑${b.unpushed} ` : ''}${b.remoteOnly ? 'solo origin ' : ''}${fmt.dim(b.when)}`)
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
          throw new GytError('Falta el nombre de la rama: gyt branch switch <name>', EXIT_USAGE);
        }
        const ui = await loadUi();
        await ui.runBranchManager(ctx, repoDir, repoName);
        return;
      }
      const res = switchBranch(ctx, repoDir, name, {
        fetch: Boolean(cmdOpts.fetch),
        nonInteractive: !isTtyAvailable(rt),
      });
      emitOutput(
        rt,
        res,
        res.alreadyCurrent ? `Ya estas en ${res.branch}.` : fmt.green(`✓ Ahora en ${res.branch}.`)
      );
    });

  branchCmd
    .command('new <name>')
    .description('Crear rama, commit inicial vacio, push -u y PR en borrador (con titulo y descripcion)')
    .option('-m, --message <msg>', 'Mensaje del commit inicial vacio')
    .option('--base <branch>', 'Rama base del PR')
    .option('--title <title>', 'Titulo del PR en borrador')
    .option('--body <text>', 'Descripcion (body) del PR en borrador')
    .option('--body-file <path>', 'Archivo con la descripcion del PR')
    .option('--no-pr', 'No crear PR en borrador')
    .action(async (name: string, cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      let prTitle: string | undefined = cmdOpts.title;
      let prBody: string | undefined = cmdOpts.body;
      const prBodyFile: string | undefined = cmdOpts.bodyFile;

      if (tty && cmdOpts.pr !== false && prTitle === undefined && prBody === undefined && !prBodyFile) {
        const ui = await loadUi();
        const input = await ui.promptPrMeta({
          header: `gyt branch new · ${repoName} · ${name}`,
          defaultTitle: name,
        });
        if (!input) return;
        prTitle = input.title;
        prBody = input.body;
      }

      const res = createBranch(ctx, repoDir, {
        branch: name,
        message: cmdOpts.message,
        base: cmdOpts.base,
        prTitle,
        prBody,
        prBodyFile,
        noPr: cmdOpts.pr === false,
        nonInteractive: !tty,
      });

      const lines = [fmt.green(`✓ Rama "${res.branch}" creada desde "${res.base}" y publicada en origin.`)];
      if (res.dirtyWarning) lines.push(fmt.yellow('Aviso: habia cambios locales sin stage; se mantienen en el arbol.'));
      if (res.pr?.id) lines.push(fmt.green(`✓ PR #${res.pr.id} borrador: ${res.pr.url || ''}`));
      if (res.prWarning) lines.push(fmt.yellow(`Aviso PR: ${res.prWarning}`));
      emitOutput(rt, res, lines.join('\n'));
    });

  branchCmd
    .command('delete [name]')
    .alias('del')
    .description('Eliminar una rama en local y en origin')
    .option('-y, --yes', 'Confirmar eliminacion sin preguntar')
    .action(async (name: string | undefined, cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (!name) {
        if (!tty) throw new GytError('Falta el nombre de la rama: gyt branch delete <name> -y', EXIT_USAGE);
        const ui = await loadUi();
        await ui.runBranchManager(ctx, repoDir, repoName, 'delete');
        return;
      }

      if (!yes) {
        if (!tty) throw new GytError(`Usa -y/--yes para eliminar "${name}" sin TTY.`, EXIT_USAGE);
        const ui = await loadUi();
        const confirmed = await ui.runConfirmModal({
          title: `Eliminar rama "${name}"`,
          message: `Se eliminara "${name}" en local y origin (si existe).`,
          confirmLabel: 'Eliminar rama',
        });
        if (!confirmed) return;
      }

      const res = deleteBranch(ctx, repoDir, name, { nonInteractive: !tty });
      emitOutput(
        rt,
        res,
        fmt.green(
          `✓ Rama "${res.branch}" eliminada (${[res.deletedLocal ? 'local' : '', res.deletedRemote ? 'origin' : ''].filter(Boolean).join(' + ')}).`
        )
      );
    });

  // ---------- gyt pr ----------
  const prCmd = program.command('pr').description('Gestion completa de Pull Requests (crear, editar, review, inbox, returned)');

  prCmd
    .command('create')
    .description('Crear Pull Request para la rama actual')
    .option('--title <title>', 'Titulo del PR')
    .option('--body <text>', 'Descripcion (body) del PR')
    .option('--body-file <path>', 'Archivo con la descripcion del PR')
    .option('--base <branch>', 'Rama destino (base)')
    .option('--draft', 'Crear como borrador')
    .option('--ready', 'Crear listo para revision')
    .option('--reviewer <user>', 'Reviewer (repetible)', collect, [])
    .option('--assignee <user>', 'Assignee (repetible)', collect, [])
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;
      const branch = gitOut(repoDir, ['branch', '--show-current']);
      if (!branch) throw new GytError('HEAD desacoplado.');
      const base = cmdOpts.base || ctx.config.protectedBranches[0] || 'main';

      let title: string | undefined = cmdOpts.title;
      let body: string | undefined = cmdOpts.body;
      if (tty && title === undefined && body === undefined && !cmdOpts.bodyFile) {
        const ui = await loadUi();
        const input = await ui.promptPrMeta({ header: `gyt pr create · ${repoName} (${branch} → ${base})`, defaultTitle: branch });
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
      emitOutput(rt, pr, fmt.green(`✓ PR #${pr.id || ''} creado: ${pr.url || ''}`));
    });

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
          throw new GytError('Indica al menos una opcion (--title, --body, --body-file, --ready, --draft, --reviewer, --assignee).', EXIT_USAGE);
        }
        const current = viewPr(repoDir, prArg, false);
        const ui = await loadUi();
        const input = await ui.promptPrMeta({
          header: `gyt pr edit · ${repoName} · #${current.number}`,
          defaultTitle: current.title,
          defaultBody: current.body || '',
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
      const { repoDir } = requireRepo(ctx);
      const pr = viewPr(repoDir, prArg, !isTtyAvailable(rt));
      const lines = [
        `${fmt.bold(`#${pr.number} ${pr.title}`)} [${pr.state}${pr.isDraft ? '/DRAFT' : ''}]`,
        `${pr.headRefName} → ${pr.baseRefName} · ${pr.url}`,
        pr.body ? `\n${pr.body}` : fmt.dim('(sin descripcion)'),
      ];
      emitOutput(rt, pr, lines.join('\n'));
    });

  prCmd
    .command('review')
    .description('Ejecutar commands_up, actualizar descripcion opcional y asignar reviewer/assignee')
    .option('--reviewer <user>', 'Usuario reviewer en GitHub')
    .option('--assignee <user>', 'Usuario assignee (por defecto igual al reviewer)')
    .option('--title <title>', 'Actualizar titulo del PR antes de pedir review')
    .option('--body <text>', 'Actualizar descripcion del PR antes de pedir review')
    .option('--body-file <path>', 'Archivo con la descripcion del PR')
    .option('--no-hooks', 'Omitir commands_up de auto.json')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const { repoDir, repoName } = requireRepo(ctx);
      const tty = isTtyAvailable(rt) && !rt.json;

      if (!cmdOpts.reviewer) {
        if (!tty) throw new GytError('Sin TTY debes indicar --reviewer <usuario>.', EXIT_USAGE);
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

  prCmd
    .command('inbox')
    .alias('check')
    .description('Bandeja de PRs asignados: abrir, integrar (squash), devolver o rechazar')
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
        const res = integratePr(ctx, repoDir, pr, {
          title: cmdOpts.title,
          body: cmdOpts.body,
          bodyFile: cmdOpts.bodyFile,
          nonInteractive: !tty,
          quiet: rt.quiet || rt.json,
        });
        emitOutput(rt, res, fmt.green(`✓ PR #${res.number} integrado en "${res.base}" y rama "${res.head}" eliminada.`));
        return;
      }
      if (cmdOpts.return) {
        if (!cmdOpts.reason) throw new GytError('Al usar --return debes indicar --reason "<motivo>".', EXIT_USAGE);
        const pr = findPr(cmdOpts.return);
        const res = returnPr(repoDir, pr, me, cmdOpts.reason, !tty);
        emitOutput(rt, res, fmt.green(`✓ PR #${res.number} devuelto${res.author ? ` a @${res.author}` : ''}.`));
        return;
      }
      if (cmdOpts.reject) {
        const pr = findPr(cmdOpts.reject);
        const res = rejectPr(repoDir, pr, cmdOpts.reason, !tty);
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

  prCmd
    .command('returned')
    .alias('recheck')
    .description('Listar y retomar tus PRs devueltos o cerrados')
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

      const { me, prs } = listReturnedPrs(repoDir, !tty);
      if (cmdOpts.resume) {
        const n = Number(cmdOpts.resume);
        const pr = prs.find((p) => p.number === n) || viewPr(repoDir, String(cmdOpts.resume), !tty);
        const res = resumeReturnedPr(ctx, repoDir, pr, me, { comment: cmdOpts.comment, nonInteractive: !tty });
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

  // ---------- gyt repo ----------
  const repoCmd = program
    .command('repo')
    .alias('repos')
    .description('Gestion multi-repositorio (workspace, clonado, sync, clean, terminal)')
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
                    `${r.visible ? '[x]' : '[ ]'} ${r.name.padEnd(22)} ${r.downloaded ? r.branch : '(no descargado)'}${r.focus ? ` focus:${r.focus}` : ''}`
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

  repoCmd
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
        if (!tty) throw new GytError('Sin TTY usa --add <repo> y/o --remove <repo>.', EXIT_USAGE);
        const ui = await loadUi();
        await ui.runRepoSelector(ctx);
        return;
      }

      const { state } = ensureInitializedState(ctx);
      const next = new Set(state.work);
      for (const r of toAdd) next.add(r);
      for (const r of toRemove) next.delete(r);
      const res = applyRepoSelection(ctx, [...next], {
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

  repoCmd
    .command('show <repos...>')
    .description('Mostrar uno o mas repos en el archivo .code-workspace')
    .action((repos: string[]) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      ensureInitializedState(ctx);
      for (const r of repos) setRepoVisible(ctx, r, true);
      emitOutput(rt, { shown: repos }, fmt.green(`Visibles en workspace: ${repos.join(', ')}`));
    });

  repoCmd
    .command('hide <repos...>')
    .description('Ocultar uno o mas repos del archivo .code-workspace')
    .action((repos: string[]) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      ensureInitializedState(ctx);
      for (const r of repos) setRepoVisible(ctx, r, false);
      emitOutput(rt, { hidden: repos }, fmt.green(`Ocultos en workspace: ${repos.join(', ')}`));
    });

  repoCmd
    .command('update')
    .description('Actualizar catalogo de repositorios de la organizacion desde GitHub')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      requireOrg(ctx);
      ensureInitializedState(ctx);
      const res = updateCloudRegistry(ctx, { nonInteractive: !isTtyAvailable(rt) });
      if (!res.ok) throw new GytError(res.message, EXIT_ERROR, 'CLOUD_UPDATE_FAILED');
      emitOutput(rt, res, res.message);
    });

  repoCmd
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
            throw new GytError(
              'ADVERTENCIA: "gyt repo sync --all" actualiza TODAS las ramas locales con remoto en todos los repos de trabajo. Confirma pasando la flag --accept.',
              EXIT_USAGE,
              'ACCEPT_REQUIRED'
            );
          }
          const ui = await loadUi();
          const ok = await ui.runMassSyncWarning(ctx);
          if (!ok) return;
        }

        const results = await syncAllBranchesAcrossRepos(ctx);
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

      const results = await syncWorkRepos(ctx, { fetchOnly: Boolean(cmdOpts.fetchOnly) });
      const lines = results.map((r) => {
        const paint = r.kind === 'ok' ? fmt.green : r.kind === 'info' ? fmt.cyan : r.kind === 'skip' ? fmt.yellow : fmt.red;
        return `  ${r.name.padEnd(24)} ${paint(r.message)}`;
      });
      emitOutput(rt, { fetchOnly: Boolean(cmdOpts.fetchOnly), results }, lines.join('\n') || 'No hay repos descargados.');
    });

  repoCmd
    .command('clean')
    .description('Eliminar carpetas locales de repos eliminados o quitados de trabajo')
    .option('-y, --yes', 'Eliminar sin pedir confirmacion')
    .action(async (cmdOpts) => {
      const rt = getRuntime(program);
      const yes = rt.yes || Boolean(cmdOpts.yes);
      const ctx = getCtx(rt);
      const tty = isTtyAvailable(rt) && !rt.json;

      const cloud = ctx.config.org
        ? updateCloudRegistry(ctx, { nonInteractive: !tty })
        : { ok: true, state: loadState(ctx) || { work: [], known: [], focus: {} }, message: '' };
      const candidates = findCleanCandidates(ctx, cloud.state);
      if (!candidates.length) {
        emitOutput(rt, { deleted: [], failed: [] }, 'No hay carpetas locales para limpiar.');
        return;
      }

      if (!yes) {
        if (!tty) {
          throw new GytError(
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

  repoCmd
    .command('ext')
    .description('Instalar extensiones recomendadas desde .vscode/extensions.json')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const res = installRecommendedExtensions(ctx);
      const msg = !res.found
        ? 'No existe .vscode/extensions.json.'
        : !res.editorAvailable
          ? `No se pudo ejecutar "${ctx.config.editor}".`
          : `Extensiones: ${res.installed.length} instaladas, ${res.alreadyInstalled} ya presentes, ${res.failed.length} fallidas.`;
      emitOutput(rt, res, msg);
    });

  repoCmd
    .command('refresh')
    .description('Reaplicar enfoque por rama al archivo .code-workspace')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const changed = updateWorkspace(ctx);
      emitOutput(rt, { changed, workspaceFile: ctx.workspaceFile }, changed ? 'Workspace actualizado.' : 'Workspace sin cambios.');
    });

  repoCmd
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

  repoCmd
    .command('open [repo]')
    .description('Abrir el workspace en el editor o abrir terminal en un repo especifico')
    .action((repo?: string) => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      if (repo) {
        const res = openRepoTerminal(ctx, repo);
        emitOutput(rt, res, `Terminal cerrada (${res.label}).`);
        return;
      }
      const msg = openWorkspaceInEditor(ctx);
      emitOutput(rt, { workspaceFile: ctx.workspaceFile, editor: ctx.config.editor }, msg);
    });

  // ---------- gyt init ----------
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
        throw new GytError(
          'Sin TTY indica --org <org> junto con --root-repo <repo>, --no-root-repo, o usa "gyt init root --org <org>".',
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
        throw new GytError('Indica la organizacion con --org <org>.', EXIT_USAGE, 'MISSING_ORG');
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
      const ctx = getCtx(rt);
      const { repoDir } = requireRepo(ctx);
      const a = createAutoTemplate(repoDir, yes);
      const r = createAutoRepoTemplate(repoDir, yes);
      if ((a.existed && !a.created) || (r.existed && !r.created)) {
        throw new GytError('auto.json o auto-repo.json ya existen. Usa -y para sobrescribir.', EXIT_ERROR, 'FILE_EXISTS');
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
      const ctx = getCtx(rt);
      const { repoDir } = requireRepo(ctx);
      const r = createAutoRepoTemplate(repoDir, yes);
      if (r.existed && !r.created) {
        throw new GytError('auto-repo.json ya existe. Usa -y para sobrescribir.', EXIT_ERROR, 'FILE_EXISTS');
      }
      emitOutput(rt, r, fmt.green(`✓ Plantilla creada: ${r.file}`));
    });

  // ---------- gyt docs ----------
  program
    .command('docs')
    .description('Generar o actualizar CLI_CONFIG_GUIDE.md en la raiz del workspace')
    .action(() => {
      const rt = getRuntime(program);
      const ctx = getCtx(rt);
      const res = generateDocsGuide(ctx);
      emitOutput(rt, { file: res.file }, fmt.green(`✓ Documentacion generada en: ${res.file}`));
    });

  return program;
}
