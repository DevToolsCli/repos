import fs from 'node:fs';
import path from 'node:path';
import {
  detectOngoingOperation,
  fileHasConflictMarkers,
  getUnmergedFiles,
  isSensitiveFile,
  listChanges,
  OngoingOperation,
  pullBranch,
} from './branch.ts';
import { BASE_BRANCHES, gitPathFor } from './config.ts';
import { gh, git, gitOut, openInEditor } from './exec.ts';
import { markPrReadyIfDraft, resolveBranchPr, savePrCacheEntry } from './prs.ts';
import { updateWorkspace } from './state.ts';
import { WorkspaceContext } from './types.ts';

export interface DiagnosticIssue {
  code: string;
  severity: 'error' | 'warn';
  title: string;
  explanation: string;
  detail?: string;
  data?: Record<string, unknown>;
}

export interface DiagnosisReport {
  repoDir: string;
  repoName: string;
  branch: string;
  originUrl: string;
  issues: DiagnosticIssue[];
}

export interface DoctorFixAction {
  id: string;
  issueCode: string;
  label: string;
  note: string;
  needsInput?: 'branchName' | 'originUrl' | 'identity';
  needsShell?: boolean;
  dangerous?: boolean;
  headlessSafe: boolean;
  run: (input?: Record<string, string>) => { ok: boolean; message: string };
}

function classifyRemoteError(stderrText: string, originUrl: string): DiagnosticIssue {
  const raw = stderrText.trim();
  const low = raw.toLowerCase();

  if (
    low.includes('could not resolve host') ||
    low.includes('failed to connect to') ||
    low.includes('connection timed out') ||
    low.includes('network is unreachable') ||
    (low.includes('unable to access') && (low.includes('ssl') || low.includes('timed out') || low.includes('recv failure')))
  ) {
    return {
      code: 'NETWORK_ERROR',
      severity: 'error',
      title: 'Sin conexion con el servidor remoto (Red / DNS / SSL)',
      explanation: 'Git no pudo conectarse con GitHub (red, firewall/VPN o DNS).',
      detail: raw,
    };
  }
  if (low.includes('permission denied (publickey)') || low.includes('host key verification failed')) {
    return {
      code: 'SSH_AUTH_ERROR',
      severity: 'error',
      title: 'Fallo de autenticacion por SSH (publickey)',
      explanation: `El remoto "${originUrl}" requiere una llave SSH no cargada o prefieres HTTPS con gh.`,
      detail: raw,
    };
  }
  if (
    low.includes('authentication failed') ||
    low.includes('invalid username or token') ||
    low.includes('invalid credentials') ||
    low.includes('could not read username') ||
    low.includes('terminal prompts disabled') ||
    low.includes('bad credentials') ||
    low.includes('error: 401')
  ) {
    return {
      code: 'AUTH_MISSING_OR_EXPIRED',
      severity: 'error',
      title: 'Falta de credenciales o sesion expirada en Git/GitHub',
      explanation: 'No se encontraron credenciales validas o tu token expiro.',
      detail: raw,
    };
  }
  if (
    (low.includes('permission to') && low.includes('denied to')) ||
    low.includes('error: 403') ||
    low.includes('write access to repository not granted')
  ) {
    return {
      code: 'PERMISSION_DENIED',
      severity: 'error',
      title: 'Sin permisos suficientes en este repositorio',
      explanation: 'La cuenta activa no tiene permisos de lectura/escritura o falta autorizar SSO/org.',
      detail: raw,
    };
  }
  if (
    low.includes('repository not found') ||
    low.includes('does not appear to be a git repository') ||
    low.includes('error: 404')
  ) {
    return {
      code: 'REMOTE_REPO_NOT_FOUND',
      severity: 'error',
      title: 'El repositorio remoto no existe o no tienes acceso',
      explanation: `origin (${originUrl}) devolvio "Repository not found".`,
      detail: raw,
    };
  }
  return {
    code: 'REMOTE_UNKNOWN_ERROR',
    severity: 'error',
    title: 'Error al comunicarse con el repositorio remoto',
    explanation: `No fue posible consultar "${originUrl}".`,
    detail: raw,
  };
}

function classifyPushRejection(stderrText: string, branch: string): DiagnosticIssue {
  const raw = stderrText.trim();
  const low = raw.toLowerCase();

  if (low.includes('gh006') || low.includes('protected branch hook declined') || low.includes('required status check')) {
    return {
      code: 'PUSH_PROTECTED_BRANCH',
      severity: 'error',
      title: `Push bloqueado por proteccion de rama ("${branch}")`,
      explanation: `GitHub rechazo el push directo a "${branch}" (GH006).`,
      detail: raw,
    };
  }
  if (low.includes('gh013') || low.includes('push protection') || low.includes('secret scanning') || low.includes('gh009')) {
    return {
      code: 'PUSH_SECRET_BLOCKED',
      severity: 'error',
      title: 'Push bloqueado por deteccion de secretos (GH013)',
      explanation: 'GitHub detecto una credencial o llave en los commits locales.',
      detail: raw,
    };
  }
  if (low.includes('gh001') || low.includes('large files detected') || low.includes("exceeds github's file size limit")) {
    return {
      code: 'PUSH_LARGE_FILE',
      severity: 'error',
      title: 'Push bloqueado por archivo >100 MB (GH001)',
      explanation: 'Uno de los commits locales incluye un archivo que supera el limite de GitHub.',
      detail: raw,
    };
  }
  if (
    low.includes('non-fast-forward') ||
    low.includes('fetch first') ||
    low.includes('updates were rejected because the remote contains work') ||
    low.includes('updates were rejected because the tip of your current branch is behind')
  ) {
    return {
      code: 'PUSH_NON_FAST_FORWARD',
      severity: 'error',
      title: `Push rechazado: origin/${branch} tiene cambios nuevos`,
      explanation: 'La rama remota contiene commits que no tienes en local.',
      detail: raw,
    };
  }
  if (low.includes('permission to') || low.includes('403') || low.includes('write access to repository not granted')) {
    return {
      code: 'PERMISSION_DENIED',
      severity: 'error',
      title: 'Push rechazado por falta de permisos de escritura',
      explanation: 'Tu cuenta actual no tiene permisos WRITE/ADMIN.',
      detail: raw,
    };
  }
  if (low.includes('pre-push') && low.includes('hook')) {
    return {
      code: 'PRE_PUSH_HOOK_FAILED',
      severity: 'error',
      title: 'Hook local "pre-push" rechazo la subida',
      explanation: 'Un script en .git/hooks/pre-push fallo.',
      detail: raw,
    };
  }
  return {
    code: 'PUSH_REJECTED_GENERIC',
    severity: 'error',
    title: `El push de "${branch}" no se pudo completar`,
    explanation: 'Git reporto un error validando el push hacia origin.',
    detail: raw,
  };
}

export function diagnoseRepository(
  ctx: WorkspaceContext,
  repoDir: string,
  opts: { skipNetwork?: boolean } = {}
): DiagnosisReport {
  const repoName = path.basename(repoDir);
  const issues: DiagnosticIssue[] = [];

  for (const lockName of ['index.lock', 'HEAD.lock', 'shallow.lock', 'config.lock']) {
    const lockPath = gitPathFor(repoDir, lockName);
    if (lockPath && fs.existsSync(lockPath)) {
      issues.push({
        code: 'GIT_LOCK_FILE',
        severity: 'error',
        title: `Repositorio bloqueado (.git/${lockName})`,
        explanation: `Existe "${lockPath}" de un proceso git interrumpido.`,
        data: { lockPath, lockName },
      });
    }
  }

  const userName = gitOut(repoDir, ['config', 'user.name']);
  const userEmail = gitOut(repoDir, ['config', 'user.email']);
  if (!userName || !userEmail) {
    issues.push({
      code: 'GIT_IDENTITY_MISSING',
      severity: 'warn',
      title: 'Falta identidad Git (user.name / user.email)',
      explanation: `user.name="${userName || '(vacio)'}", user.email="${userEmail || '(vacio)'}".`,
      data: { userName, userEmail },
    });
  }

  const ongoing = detectOngoingOperation(repoDir);
  const unmerged = getUnmergedFiles(repoDir);
  if (ongoing || unmerged.length > 0) {
    const withMarkers = unmerged.filter((f) => fileHasConflictMarkers(repoDir, f));
    issues.push({
      code: 'CONFLICTS_OR_ONGOING_OP',
      severity: 'error',
      title: ongoing
        ? `${ongoing.label}${unmerged.length ? ` (${unmerged.length} conflicto(s))` : ''}`
        : `${unmerged.length} archivo(s) con conflictos sin resolver`,
      explanation: unmerged.length
        ? unmerged
            .map((f) => `${f} (${withMarkers.includes(f) ? 'con marcadores <<<<<<<' : 'falta git add'})`)
            .join(', ')
        : `Hay un "${ongoing?.label}" pendiente de finalizar o abortar.`,
      data: { ongoing, unmerged, withMarkers },
    });
  }

  const branch = gitOut(repoDir, ['branch', '--show-current']);
  if (!branch && (!ongoing || ongoing.kind !== 'rebase')) {
    const headSha = gitOut(repoDir, ['rev-parse', '--short', 'HEAD']);
    issues.push({
      code: 'DETACHED_HEAD',
      severity: 'error',
      title: `HEAD desacoplado (${headSha || 'HEAD'})`,
      explanation: 'No estas sobre ninguna rama local.',
      data: { headSha },
    });
  }

  const changes = listChanges(repoDir);
  const sensitiveFiles = changes.filter((f) => !f.deleted && isSensitiveFile(f.file)).map((f) => f.file);
  if (sensitiveFiles.length) {
    issues.push({
      code: 'SENSITIVE_FILES_IN_WORKTREE',
      severity: 'warn',
      title: `${sensitiveFiles.length} archivo(s) sensible(s) sin ignorar`,
      explanation: `Bloquearan repos commit: ${sensitiveFiles.join(', ')}`,
      data: { sensitiveFiles },
    });
  }

  const originUrl = gitOut(repoDir, ['remote', 'get-url', 'origin']);
  if (!originUrl) {
    issues.push({
      code: 'MISSING_ORIGIN_REMOTE',
      severity: 'error',
      title: 'No tiene configurado el remoto "origin"',
      explanation: 'Sin origin no se puede hacer pull ni push.',
      data: { suggestedUrl: ctx.config.org ? `https://github.com/${ctx.config.org}/${repoName}.git` : '' },
    });
    return { repoDir, repoName, branch, originUrl: '', issues };
  }

  if (opts.skipNetwork) {
    return { repoDir, repoName, branch, originUrl, issues };
  }

  const ghAuth = gh(repoDir, ['auth', 'status'], { nonInteractive: true });
  const ghLoggedOut = !ghAuth.ok;

  const lsRemote = git(repoDir, ['ls-remote', '--heads', 'origin'], { nonInteractive: true });
  if (!lsRemote.ok) {
    const remoteIssue = classifyRemoteError((lsRemote.stderr || lsRemote.stdout).trim(), originUrl);
    remoteIssue.data = { originUrl, ghLoggedOut };
    issues.push(remoteIssue);
    return { repoDir, repoName, branch, originUrl, issues };
  }

  if (ghLoggedOut) {
    issues.push({
      code: 'GH_CLI_NOT_AUTHENTICATED',
      severity: 'warn',
      title: 'GitHub CLI (gh) sin sesion activa',
      explanation: 'Funciones de PRs y catalogo requieren "gh auth login".',
      detail: (ghAuth.stderr || ghAuth.stdout).trim(),
      data: { originUrl },
    });
  } else {
    const permRes = gh(repoDir, ['repo', 'view', '--json', 'viewerPermission,nameWithOwner'], { nonInteractive: true });
    if (permRes.ok && permRes.stdout) {
      try {
        const meta = JSON.parse(permRes.stdout) as { viewerPermission?: string; nameWithOwner?: string };
        if (meta.viewerPermission === 'READ' || meta.viewerPermission === 'TRIAGE') {
          issues.push({
            code: 'READ_ONLY_PERMISSION',
            severity: 'warn',
            title: `Permiso solo "${meta.viewerPermission}" en ${meta.nameWithOwner}`,
            explanation: 'GitHub rechazara push directo sin permiso WRITE/ADMIN.',
            data: { meta },
          });
        }
      } catch {
        /* ignore */
      }
    }
  }

  if (!branch) return { repoDir, repoName, branch, originUrl, issues };

  git(repoDir, ['fetch', 'origin', '--prune'], { nonInteractive: true });

  if (!ctx.config.protectedBranches.includes(branch) && !ghLoggedOut) {
    const prInfo = resolveBranchPr(repoDir, branch, true);
    if (prInfo && (prInfo.state === 'MERGED' || prInfo.state === 'CLOSED')) {
      issues.push({
        code: 'BRANCH_PR_CLOSED_OR_MERGED',
        severity: 'warn',
        title:
          prInfo.state === 'MERGED'
            ? `PR #${prInfo.id} de "${branch}" ya fue fusionado (MERGED)`
            : `PR #${prInfo.id} de "${branch}" esta cerrado (CLOSED)`,
        explanation:
          prInfo.state === 'MERGED'
            ? 'Vuelve a la rama base y limpia esta rama.'
            : 'Usa "repos pr returned" para reabrirlo o cambia de rama.',
        data: { branch, prInfo },
      });
    }
  }

  const hasUpstream = git(repoDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;
  const hasOriginBranch = git(repoDir, ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).ok;

  if (!hasUpstream) {
    if (hasOriginBranch) {
      const cnt = gitOut(repoDir, ['rev-list', '--left-right', '--count', `HEAD...origin/${branch}`]);
      const [ahead = 0, behind = 0] = cnt ? cnt.split(/\s+/).map((n) => parseInt(n, 10) || 0) : [0, 0];
      issues.push({
        code: 'BRANCH_NO_UPSTREAM_REMOTE_EXISTS',
        severity: 'warn',
        title: `Rama "${branch}" sin upstream (existe origin/${branch})`,
        explanation: `Adelante ${ahead}, atras ${behind}.`,
        data: { branch, ahead, behind },
      });
    } else {
      issues.push({
        code: 'BRANCH_UNPUBLISHED',
        severity: 'warn',
        title: `Rama "${branch}" no publicada en origin`,
        explanation: 'Aun existe solo en local.',
        data: { branch },
      });
    }
  } else {
    const cnt = gitOut(repoDir, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
    const [ahead = 0, behind = 0] = cnt ? cnt.split(/\s+/).map((n) => parseInt(n, 10) || 0) : [0, 0];
    if (ahead > 0 && behind > 0) {
      issues.push({
        code: 'BRANCH_DIVERGED',
        severity: 'error',
        title: `Divergencia: ↑${ahead} locales, ↓${behind} en origin/${branch}`,
        explanation: 'El push sera rechazado hasta integrar los cambios remotos.',
        data: { branch, ahead, behind, dirty: changes.length > 0 },
      });
    } else if (behind > 0) {
      issues.push({
        code: 'BRANCH_BEHIND',
        severity: changes.length > 0 ? 'error' : 'warn',
        title: `Atras ↓${behind} commit(s) de origin/${branch}${changes.length ? ` (${changes.length} locales)` : ''}`,
        explanation: changes.length
          ? 'Hay commits remotos y cambios locales sin guardar.'
          : 'Hay commits nuevos en origin por descargar.',
        data: { branch, behind, dirty: changes.length > 0 },
      });
    } else if (ahead > 0) {
      const dryPush = git(repoDir, ['push', '--dry-run', 'origin', branch], { nonInteractive: true });
      if (!dryPush.ok) {
        const pushIssue = classifyPushRejection((dryPush.stderr || dryPush.stdout).trim(), branch);
        pushIssue.data = { branch, ahead };
        issues.push(pushIssue);
      } else {
        issues.push({
          code: 'UNPUSHED_COMMITS_READY',
          severity: 'warn',
          title: `${ahead} commit(s) listos sin subir en "${branch}"`,
          explanation: 'Pasaron validacion dry-run contra origin.',
          data: { branch, ahead },
        });
      }
    }
  }

  return { repoDir, repoName, branch, originUrl, issues };
}

export function buildFixActionsForReport(ctx: WorkspaceContext, report: DiagnosisReport): DoctorFixAction[] {
  const actions: DoctorFixAction[] = [];
  const { repoDir, branch } = report;

  for (const iss of report.issues) {
    const d = iss.data || {};
    switch (iss.code) {
      case 'GIT_LOCK_FILE':
        actions.push({
          id: `unlock:${d.lockName}`,
          issueCode: iss.code,
          label: `Eliminar bloqueo .git/${d.lockName}`,
          note: 'Desbloquea el repositorio',
          headlessSafe: true,
          run: () => {
            const p = String(d.lockPath || '');
            if (p && fs.existsSync(p)) fs.unlinkSync(p);
            return { ok: true, message: `Eliminado ${p}` };
          },
        });
        break;

      case 'GIT_IDENTITY_MISSING':
        actions.push({
          id: 'identity:gh',
          issueCode: iss.code,
          label: 'Configurar user.name/email desde GitHub (gh)',
          note: 'Usa tu cuenta autenticada en gh',
          headlessSafe: true,
          run: () => {
            const r = gh(repoDir, ['api', 'user', '--jq', '[.login, (.name // .login), (.email // "")] | @tsv'], {
              nonInteractive: true,
            });
            if (!r.ok || !r.stdout.trim()) return { ok: false, message: 'No se pudo consultar gh api user.' };
            const [login, name, email] = r.stdout.trim().split('\t');
            const finalName = (name || login || '').trim();
            const finalEmail = (email || `${login}@users.noreply.github.com`).trim();
            git(repoDir, ['config', '--global', 'user.name', finalName]);
            git(repoDir, ['config', '--global', 'user.email', finalEmail]);
            return { ok: true, message: `Identidad configurada: ${finalName} <${finalEmail}>` };
          },
        });
        actions.push({
          id: 'identity:manual',
          issueCode: iss.code,
          label: 'Ingresar nombre y correo manualmente',
          note: 'Guarda user.name y user.email en este repo',
          needsInput: 'identity',
          headlessSafe: false,
          run: (inp) => {
            const n = (inp?.name || '').trim();
            const em = (inp?.email || '').trim();
            if (!n || !em) return { ok: false, message: 'Nombre y correo son obligatorios.' };
            git(repoDir, ['config', 'user.name', n]);
            git(repoDir, ['config', 'user.email', em]);
            return { ok: true, message: `Configurado en ${report.repoName}: ${n} <${em}>` };
          },
        });
        break;

      case 'CONFLICTS_OR_ONGOING_OP': {
        const ongoing = d.ongoing as OngoingOperation | null;
        const unmerged = (d.unmerged as string[]) || [];
        const withMarkers = (d.withMarkers as string[]) || [];
        if (unmerged.length) {
          actions.push({
            id: 'conflict:open',
            issueCode: iss.code,
            label: `Abrir ${unmerged.length} archivo(s) en conflicto en editor`,
            note: unmerged.slice(0, 3).join(', '),
            headlessSafe: false,
            run: () => {
              openInEditor(ctx.config.editor, repoDir, unmerged, true);
              return { ok: true, message: 'Archivos abiertos en el editor.' };
            },
          });
        }
        if (withMarkers.length === 0) {
          actions.push({
            id: 'conflict:continue',
            issueCode: iss.code,
            label: `Marcar resueltos (git add -A) y continuar ${ongoing ? ongoing.kind : 'commit'}`,
            note: 'Sin marcadores <<<<<<< detectados',
            headlessSafe: true,
            run: () => {
              git(repoDir, ['add', '-A'], { nonInteractive: true });
              const res = ongoing
                ? git(repoDir, ongoing.continueCmd, { nonInteractive: true })
                : git(repoDir, ['commit', '--no-edit'], { nonInteractive: true });
              return { ok: res.ok, message: res.ok ? 'Operacion completada.' : (res.stderr || res.stdout).trim() };
            },
          });
        }
        if (unmerged.length) {
          actions.push({
            id: 'conflict:ours',
            issueCode: iss.code,
            label: 'Conservar TODOS mis cambios locales (--ours)',
            note: 'Descarta lineas entrantes en conflictos',
            dangerous: true,
            headlessSafe: false,
            run: () => {
              for (const f of unmerged) {
                git(repoDir, ['checkout', '--ours', '--', f]);
                git(repoDir, ['add', '--', f]);
              }
              return { ok: true, message: 'Conflictos marcados con --ours.' };
            },
          });
          actions.push({
            id: 'conflict:theirs',
            issueCode: iss.code,
            label: 'Aceptar TODOS los cambios entrantes (--theirs)',
            note: 'Sobrescribe conflictos con version entrante',
            dangerous: true,
            headlessSafe: false,
            run: () => {
              for (const f of unmerged) {
                git(repoDir, ['checkout', '--theirs', '--', f]);
                git(repoDir, ['add', '--', f]);
              }
              return { ok: true, message: 'Conflictos marcados con --theirs.' };
            },
          });
        }
        if (ongoing) {
          actions.push({
            id: 'conflict:abort',
            issueCode: iss.code,
            label: `Abortar ${ongoing.label}`,
            note: `git ${ongoing.abortCmd.join(' ')}`,
            headlessSafe: true,
            run: () => {
              const r = git(repoDir, ongoing.abortCmd, { nonInteractive: true });
              return { ok: r.ok, message: r.ok ? 'Operacion abortada.' : r.stderr.trim() };
            },
          });
        }
        break;
      }

      case 'DETACHED_HEAD':
        actions.push({
          id: 'detached:new-branch',
          issueCode: iss.code,
          label: 'Crear rama nueva desde esta posicion (conservar commits)',
          note: 'git checkout -b <nueva-rama>',
          needsInput: 'branchName',
          headlessSafe: false,
          run: (inp) => {
            const name = (inp?.branchName || '').trim();
            if (!name || !git(repoDir, ['check-ref-format', '--branch', name]).ok) {
              return { ok: false, message: `"${name}" no es un nombre de rama valido.` };
            }
            const r = git(repoDir, ['checkout', '-b', name], { nonInteractive: true });
            try { updateWorkspace(ctx); } catch { /* ignore */ }
            return { ok: r.ok, message: r.ok ? `Rama "${name}" creada.` : r.stderr.trim() };
          },
        });
        actions.push({
          id: 'detached:base',
          issueCode: iss.code,
          label: 'Volver a la rama principal (main/master)',
          note: 'git checkout <base>',
          headlessSafe: true,
          run: () => {
            const base =
              BASE_BRANCHES.find((b) => git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${b}`]).ok) ||
              'main';
            const r = git(repoDir, ['checkout', base], { nonInteractive: true });
            try {
              updateWorkspace(ctx);
            } catch {
              /* ignore */
            }
            return { ok: r.ok, message: r.ok ? `Cambiado a ${base}.` : r.stderr.trim() };
          },
        });
        break;

      case 'SENSITIVE_FILES_IN_WORKTREE': {
        const sensitiveFiles = (d.sensitiveFiles as string[]) || [];
        actions.push({
          id: 'sensitive:gitignore',
          issueCode: iss.code,
          label: `Agregar ${sensitiveFiles.join(', ')} a .gitignore y quitar de stage`,
          note: 'Conserva los archivos en disco sin subirlos',
          headlessSafe: true,
          run: () => {
            const giPath = path.join(repoDir, '.gitignore');
            const existing = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
            const lines = existing.split(/\r?\n/).map((s) => s.trim());
            const toAdd = sensitiveFiles.filter((f) => !lines.includes(f));
            if (toAdd.length) {
              const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
              fs.writeFileSync(giPath, existing + prefix + toAdd.join('\n') + '\n', 'utf8');
            }
            for (const f of sensitiveFiles) git(repoDir, ['rm', '--cached', '--ignore-unmatch', '--', f]);
            return { ok: true, message: `Protegidos en .gitignore: ${sensitiveFiles.join(', ')}` };
          },
        });
        break;
      }

      case 'MISSING_ORIGIN_REMOTE': {
        const suggested = String(d.suggestedUrl || '');
        if (suggested) {
          actions.push({
            id: 'origin:set-suggested',
            issueCode: iss.code,
            label: `Configurar origin = ${suggested}`,
            note: `Org "${ctx.config.org}"`,
            headlessSafe: true,
            run: () => {
              const r = git(repoDir, ['remote', 'add', 'origin', suggested]);
              return { ok: r.ok, message: r.ok ? `origin configurado: ${suggested}` : r.stderr.trim() };
            },
          });
        }
        actions.push({
          id: 'origin:manual',
          issueCode: iss.code,
          label: 'Ingresar URL del remoto origin manualmente',
          note: 'git remote add origin <url>',
          needsInput: 'originUrl',
          headlessSafe: false,
          run: (inp) => {
            const url = (inp?.originUrl || '').trim();
            if (!url) return { ok: false, message: 'URL vacia.' };
            const r = git(repoDir, ['remote', 'add', 'origin', url]);
            return { ok: r.ok, message: r.ok ? `origin configurado: ${url}` : r.stderr.trim() };
          },
        });
        if (ctx.config.org) {
          actions.push({
            id: 'origin:create-gh',
            issueCode: iss.code,
            label: `Crear repo "${ctx.config.org}/${report.repoName}" en GitHub (privado) y enlazar`,
            note: 'gh repo create --private --source=. --push',
            dangerous: true,
            headlessSafe: false,
            run: () => {
              const r = gh(
                repoDir,
                ['repo', 'create', `${ctx.config.org}/${report.repoName}`, '--private', '--source=.', '--remote=origin', '--push'],
                { nonInteractive: true }
              );
              return { ok: r.ok, message: r.ok ? 'Repo creado y enlazado.' : (r.stderr || r.stdout).trim() };
            },
          });
        }
        break;
      }

      case 'AUTH_MISSING_OR_EXPIRED':
      case 'GH_CLI_NOT_AUTHENTICATED':
      case 'SSH_AUTH_ERROR': {
        actions.push({
          id: 'auth:gh-login',
          issueCode: iss.code,
          label: 'Iniciar sesion en GitHub CLI + configurar Git (gh auth login)',
          note: 'Abre el flujo oficial de autenticacion',
          needsShell: true,
          headlessSafe: false,
          run: () => {
            const l = gh(repoDir, ['auth', 'login'], { stdio: 'inherit' });
            gh(repoDir, ['auth', 'setup-git'], { stdio: 'inherit' });
            return { ok: l.ok, message: l.ok ? 'Sesion iniciada en gh.' : 'gh auth login fallo.' };
          },
        });
        const originUrl = String(d.originUrl || '');
        if (iss.code === 'SSH_AUTH_ERROR' && originUrl.startsWith('git@github.com:')) {
          actions.push({
            id: 'auth:ssh-to-https',
            issueCode: iss.code,
            label: 'Cambiar origin de SSH a HTTPS + gh auth setup-git',
            note: originUrl.replace(/^git@github\.com:/, 'https://github.com/'),
            headlessSafe: true,
            run: () => {
              const httpsUrl = originUrl.replace(/^git@github\.com:/, 'https://github.com/');
              git(repoDir, ['remote', 'set-url', 'origin', httpsUrl]);
              gh(repoDir, ['auth', 'setup-git'], { nonInteractive: true });
              return { ok: true, message: `origin actualizado a ${httpsUrl}` };
            },
          });
        }
        break;
      }

      case 'PERMISSION_DENIED':
      case 'READ_ONLY_PERMISSION':
        actions.push({
          id: 'auth:gh-switch',
          issueCode: iss.code,
          label: 'Cambiar de cuenta en GitHub CLI (gh auth switch / login)',
          note: 'Cambia a una cuenta con permisos de escritura',
          needsShell: true,
          headlessSafe: false,
          run: () => {
            const sw = gh(repoDir, ['auth', 'switch'], { stdio: 'inherit' });
            if (!sw.ok) gh(repoDir, ['auth', 'login'], { stdio: 'inherit' });
            gh(repoDir, ['auth', 'setup-git'], { stdio: 'inherit' });
            return { ok: true, message: 'Cuenta de GitHub actualizada.' };
          },
        });
        break;

      case 'REMOTE_REPO_NOT_FOUND':
        actions.push({
          id: 'remote:set-url',
          issueCode: iss.code,
          label: 'Corregir / cambiar URL del remoto origin',
          note: `Actual: ${String(d.originUrl || '')}`,
          needsInput: 'originUrl',
          headlessSafe: false,
          run: (inp) => {
            const url = (inp?.originUrl || '').trim();
            if (!url) return { ok: false, message: 'URL vacia.' };
            const r = git(repoDir, ['remote', 'set-url', 'origin', url]);
            return { ok: r.ok, message: r.ok ? `origin actualizado a ${url}` : r.stderr.trim() };
          },
        });
        actions.push({
          id: 'auth:gh-login',
          issueCode: iss.code,
          label: 'Cambiar o verificar cuenta de GitHub (gh auth login)',
          note: 'Si el repo es privado verifica permisos',
          needsShell: true,
          headlessSafe: false,
          run: () => {
            const l = gh(repoDir, ['auth', 'login'], { stdio: 'inherit' });
            gh(repoDir, ['auth', 'setup-git'], { stdio: 'inherit' });
            return { ok: l.ok, message: l.ok ? 'Sesion actualizada.' : 'gh auth login fallo.' };
          },
        });
        break;

      case 'BRANCH_NO_UPSTREAM_REMOTE_EXISTS':
        actions.push({
          id: 'upstream:link-rebase',
          issueCode: iss.code,
          label: `Enlazar origin/${branch} y hacer pull --rebase`,
          note: 'Recomendado',
          headlessSafe: true,
          run: () => {
            git(repoDir, ['branch', `--set-upstream-to=origin/${branch}`, branch]);
            const r = git(repoDir, ['pull', '--rebase', 'origin', branch], { nonInteractive: true });
            return { ok: r.ok, message: r.ok ? `Upstream enlazado y sincronizado.` : (r.stderr || r.stdout).trim() };
          },
        });
        break;

      case 'BRANCH_UNPUBLISHED':
        actions.push({
          id: 'branch:publish',
          issueCode: iss.code,
          label: `Publicar "${branch}" en origin (push -u)`,
          note: `git push -u origin ${branch}`,
          headlessSafe: true,
          run: () => {
            const r = git(repoDir, ['push', '-u', 'origin', branch], { nonInteractive: true });
            return { ok: r.ok, message: r.ok ? `Rama ${branch} publicada.` : (r.stderr || r.stdout).trim() };
          },
        });
        break;

      case 'BRANCH_DIVERGED':
      case 'PUSH_NON_FAST_FORWARD':
        actions.push({
          id: 'diverged:rebase-push',
          issueCode: iss.code,
          label: 'Rebase + push (pull --rebase && push) [Recomendado]',
          note: 'Auto-stash si hay cambios locales',
          headlessSafe: true,
          run: () => {
            const dirty = Boolean(d.dirty);
            if (dirty) git(repoDir, ['stash', 'push', '-u', '-m', 'repos-doctor-autostash'], { nonInteractive: true });
            const p = git(repoDir, ['pull', '--rebase', 'origin', branch], { nonInteractive: true });
            if (!p.ok) return { ok: false, message: 'Conflictos en rebase; ejecuta repos doctor de nuevo.' };
            const ps = git(repoDir, ['push', '-u', 'origin', branch], { nonInteractive: true });
            if (dirty) git(repoDir, ['stash', 'pop']);
            return { ok: ps.ok, message: ps.ok ? 'Rebase y push completados.' : (ps.stderr || ps.stdout).trim() };
          },
        });
        actions.push({
          id: 'diverged:merge-push',
          issueCode: iss.code,
          label: 'Merge + push (pull --no-rebase && push)',
          note: 'Crea commit de fusion',
          headlessSafe: true,
          run: () => {
            const p = git(repoDir, ['pull', '--no-rebase', 'origin', branch], { nonInteractive: true });
            if (!p.ok) return { ok: false, message: 'Conflictos en merge; ejecuta repos doctor de nuevo.' };
            const ps = git(repoDir, ['push', '-u', 'origin', branch], { nonInteractive: true });
            return { ok: ps.ok, message: ps.ok ? 'Merge y push completados.' : (ps.stderr || ps.stdout).trim() };
          },
        });
        actions.push({
          id: 'diverged:force-lease',
          issueCode: iss.code,
          label: `Forzar subida segura (git push --force-with-lease origin ${branch})`,
          note: 'Sobrescribe origin si reescribiste tu propia rama',
          dangerous: true,
          headlessSafe: false,
          run: () => {
            const ps = git(repoDir, ['push', '--force-with-lease', 'origin', branch], { nonInteractive: true });
            return { ok: ps.ok, message: ps.ok ? `Force-with-lease en origin/${branch} completado.` : (ps.stderr || ps.stdout).trim() };
          },
        });
        break;

      case 'PUSH_PROTECTED_BRANCH':
        actions.push({
          id: 'protected:move-to-branch',
          issueCode: iss.code,
          label: `Mover commits locales a una rama nueva y restaurar "${branch}"`,
          note: `Resetea "${branch}" a origin/${branch} y sube tus commits en nueva rama`,
          needsInput: 'branchName',
          headlessSafe: false,
          run: (inp) => {
            const target = (inp?.branchName || '').trim();
            if (!target || !git(repoDir, ['check-ref-format', '--branch', target]).ok) {
              return { ok: false, message: `"${target}" no es un nombre de rama valido.` };
            }
            if (!git(repoDir, ['branch', target, 'HEAD']).ok) return { ok: false, message: `No se pudo crear "${target}".` };
            git(repoDir, ['reset', '--hard', `origin/${branch}`]);
            git(repoDir, ['checkout', target]);
            const ps = git(repoDir, ['push', '-u', 'origin', target], { nonInteractive: true });
            try { updateWorkspace(ctx); } catch { /* ignore */ }
            return {
              ok: ps.ok,
              message: ps.ok
                ? `Commits movidos a "${target}" y "${branch}" restaurada.`
                : (ps.stderr || ps.stdout).trim(),
            };
          },
        });
        break;

      case 'BRANCH_BEHIND':
        actions.push({
          id: 'behind:pull',
          issueCode: iss.code,
          label: d.dirty ? 'Auto-stash + pull --rebase + stash pop' : 'Actualizar rama (repos pull)',
          note: d.dirty ? 'Protege cambios locales' : 'Descarga commits nuevos',
          headlessSafe: true,
          run: () => {
            if (d.dirty) {
              const st = git(repoDir, ['stash', 'push', '-u', '-m', 'repos-doctor-autostash'], { nonInteractive: true });
              if (!st.ok) return { ok: false, message: st.stderr.trim() };
              const p = git(repoDir, ['pull', '--rebase', 'origin', branch], { nonInteractive: true });
              if (p.ok) git(repoDir, ['stash', 'pop']);
              return { ok: p.ok, message: p.ok ? 'Rama actualizada y cambios restaurados.' : p.stderr.trim() };
            }
            try {
              pullBranch(repoDir, { nonInteractive: true, quiet: true });
              return { ok: true, message: `Rama ${branch} actualizada.` };
            } catch (e) {
              return { ok: false, message: (e as Error).message };
            }
          },
        });
        break;

      case 'BRANCH_PR_CLOSED_OR_MERGED': {
        const prInfo = d.prInfo as { state?: string } | undefined;
        const base =
          BASE_BRANCHES.find((b) => git(repoDir, ['show-ref', '--verify', '--quiet', `refs/heads/${b}`]).ok) || 'main';
        if (prInfo?.state === 'MERGED') {
          actions.push({
            id: 'merged:cleanup',
            issueCode: iss.code,
            label: `Volver a "${base}", pull y borrar rama local "${branch}"`,
            note: 'Limpia la rama ya fusionada',
            headlessSafe: true,
            run: () => {
              const ck = git(repoDir, ['checkout', base], { nonInteractive: true });
              if (!ck.ok) return { ok: false, message: ck.stderr.trim() };
              git(repoDir, ['pull'], { nonInteractive: true });
              git(repoDir, ['branch', '-D', branch]);
              savePrCacheEntry(repoDir, branch, null);
              try {
                updateWorkspace(ctx);
              } catch {
                /* ignore */
              }
              return { ok: true, message: `En ${base} y rama ${branch} eliminada.` };
            },
          });
        }
        break;
      }

      case 'PUSH_SECRET_BLOCKED':
      case 'PUSH_LARGE_FILE':
        actions.push({
          id: 'push:soft-reset',
          issueCode: iss.code,
          label: 'Deshacer ultimo commit suavemente (reset --soft HEAD~1)',
          note: 'Conserva tus cambios locales para retirar el archivo',
          headlessSafe: true,
          run: () => {
            const r = git(repoDir, ['reset', '--soft', 'HEAD~1']);
            git(repoDir, ['restore', '--staged', '.']);
            return { ok: r.ok, message: r.ok ? 'Ultimo commit deshecho conservando cambios.' : r.stderr.trim() };
          },
        });
        break;

      case 'UNPUSHED_COMMITS_READY':
        actions.push({
          id: 'unpushed:push',
          issueCode: iss.code,
          label: `Subir cambios ahora (git push -u origin ${branch})`,
          note: 'Publica tus commits locales',
          headlessSafe: true,
          run: () => {
            const r = git(repoDir, ['push', '-u', 'origin', branch], { nonInteractive: true });
            if (r.ok && branch) markPrReadyIfDraft(ctx, repoDir, branch, true);
            return { ok: r.ok, message: r.ok ? `Commits subidos a origin/${branch}.` : (r.stderr || r.stdout).trim() };
          },
        });
        if (branch && ctx.config.protectedBranches.includes(branch)) {
          actions.push({
            id: 'protected:move-to-branch',
            issueCode: iss.code,
            label: `Mover estos commits a una rama nueva y restaurar "${branch}"`,
            note: `Ideal si hiciste commit por accidente en "${branch}"`,
            needsInput: 'branchName',
            headlessSafe: false,
            run: (inp) => {
              const target = (inp?.branchName || '').trim();
              if (!target || !git(repoDir, ['check-ref-format', '--branch', target]).ok) {
                return { ok: false, message: `"${target}" no es un nombre de rama valido.` };
              }
              if (!git(repoDir, ['branch', target, 'HEAD']).ok) return { ok: false, message: `No se pudo crear "${target}".` };
              git(repoDir, ['reset', '--hard', `origin/${branch}`]);
              git(repoDir, ['checkout', target]);
              const ps = git(repoDir, ['push', '-u', 'origin', target], { nonInteractive: true });
              try { updateWorkspace(ctx); } catch { /* ignore */ }
              return {
                ok: ps.ok,
                message: ps.ok
                  ? `Commits movidos a "${target}" y "${branch}" restaurada.`
                  : (ps.stderr || ps.stdout).trim(),
              };
            },
          });
        }
        break;
    }
  }

  return actions;
}
