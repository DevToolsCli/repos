import fs from 'node:fs';
import path from 'node:path';
import { reposDataDir } from './config.ts';
import { IS_WIN, runCommand } from './exec.ts';
import { EXIT_ERROR, ReposError } from './types.ts';

export interface PrereqCheckItem {
  id: 'git' | 'gh' | 'ghAuth' | 'gitIdentity';
  label: string;
  ok: boolean;
  detail: string;
  hint?: string;
}

export interface PrerequisitesReport {
  ok: boolean;
  gitInstalled: boolean;
  gitVersion: string;
  ghInstalled: boolean;
  ghVersion: string;
  ghAuthenticated: boolean;
  ghUser: string;
  gitIdentityConfigured: boolean;
  gitName: string;
  gitEmail: string;
  checks: PrereqCheckItem[];
}

export interface SetupRecord {
  verifiedAt: string;
  gitVersion: string;
  ghVersion: string;
  ghUser: string;
  gitName: string;
  gitEmail: string;
}

export function setupFilePath(): string {
  return path.join(reposDataDir(), 'setup.json');
}

export function isSetupCompleted(): boolean {
  const file = setupFilePath();
  if (!fs.existsSync(file)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<SetupRecord>;
    return Boolean(raw && raw.verifiedAt && raw.gitName && raw.gitEmail);
  } catch {
    return false;
  }
}

export function saveSetupRecord(report: PrerequisitesReport): SetupRecord {
  const file = setupFilePath();
  const record: SetupRecord = {
    verifiedAt: new Date().toISOString(),
    gitVersion: report.gitVersion,
    ghVersion: report.ghVersion,
    ghUser: report.ghUser,
    gitName: report.gitName,
    gitEmail: report.gitEmail,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', 'utf8');
  return record;
}

export function resetSetupRecord(): boolean {
  const file = setupFilePath();
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
    return true;
  }
  return false;
}

export function checkPrerequisites(cwd = process.cwd()): PrerequisitesReport {
  const gitVerRes = runCommand('git', ['--version'], { cwd, nonInteractive: true });
  const gitInstalled = gitVerRes.ok;
  const gitVersion = gitInstalled ? gitVerRes.stdout.split(/\r?\n/)[0].trim() : '';

  const ghVerRes = runCommand('gh', ['--version'], { cwd, nonInteractive: true });
  const ghInstalled = ghVerRes.ok;
  const ghVersion = ghInstalled ? ghVerRes.stdout.split(/\r?\n/)[0].trim() : '';

  let ghAuthenticated = false;
  let ghUser = '';
  if (ghInstalled) {
    const authRes = runCommand('gh', ['auth', 'status'], { cwd, nonInteractive: true });
    ghAuthenticated = authRes.ok;
    if (ghAuthenticated) {
      const userRes = runCommand('gh', ['api', 'user', '--jq', '.login'], { cwd, nonInteractive: true });
      if (userRes.ok && userRes.stdout.trim()) {
        ghUser = userRes.stdout.trim();
      } else {
        const m = `${authRes.stdout}\n${authRes.stderr}`.match(/account\s+([^\s(]+)/i);
        if (m) ghUser = m[1];
      }
    }
  }

  let gitName = '';
  let gitEmail = '';
  if (gitInstalled) {
    const nameRes = runCommand('git', ['config', '--get', 'user.name'], { cwd, nonInteractive: true });
    const emailRes = runCommand('git', ['config', '--get', 'user.email'], { cwd, nonInteractive: true });
    gitName = nameRes.ok ? nameRes.stdout.trim() : '';
    gitEmail = emailRes.ok ? emailRes.stdout.trim() : '';
  }
  const gitIdentityConfigured = Boolean(gitName && gitEmail);

  const checks: PrereqCheckItem[] = [
    {
      id: 'git',
      label: 'git instalado',
      ok: gitInstalled,
      detail: gitInstalled ? gitVersion : 'no encontrado en el PATH',
      hint: gitInstalled
        ? undefined
        : IS_WIN
          ? 'Instala Git: winget install Git.Git (https://git-scm.com)'
          : 'Instala Git: sudo apt install git (o el gestor de tu distro)',
    },
    {
      id: 'gh',
      label: 'GitHub CLI (gh) instalado',
      ok: ghInstalled,
      detail: ghInstalled ? ghVersion : 'no encontrado en el PATH',
      hint: ghInstalled
        ? undefined
        : IS_WIN
          ? 'Instala gh: winget install GitHub.cli (https://cli.github.com)'
          : 'Instala gh: https://cli.github.com (ej. sudo apt install gh)',
    },
    {
      id: 'ghAuth',
      label: 'Sesión activa en GitHub (gh)',
      ok: ghInstalled && ghAuthenticated,
      detail: !ghInstalled
        ? 'requiere instalar gh primero'
        : ghAuthenticated
          ? ghUser
            ? `autenticado como @${ghUser}`
            : 'sesión activa'
          : 'no has iniciado sesión',
      hint: !ghInstalled || ghAuthenticated ? undefined : 'Ejecuta: gh auth login && gh auth setup-git',
    },
    {
      id: 'gitIdentity',
      label: 'Identidad Git (user.name y user.email)',
      ok: gitInstalled && gitIdentityConfigured,
      detail: !gitInstalled
        ? 'requiere instalar git primero'
        : gitIdentityConfigured
          ? `${gitName} <${gitEmail}>`
          : `user.name="${gitName || '(vacío)'}", user.email="${gitEmail || '(vacío)'}"`,
      hint:
        !gitInstalled || gitIdentityConfigured
          ? undefined
          : 'Ejecuta: repos setup --from-gh  o  repos setup --name "Tu Nombre" --email "tu@correo.com"',
    },
  ];

  const ok = gitInstalled && ghInstalled && ghAuthenticated && gitIdentityConfigured;
  return {
    ok,
    gitInstalled,
    gitVersion,
    ghInstalled,
    ghVersion,
    ghAuthenticated,
    ghUser,
    gitIdentityConfigured,
    gitName,
    gitEmail,
    checks,
  };
}

export function setGitGlobalIdentity(name: string, email: string): { name: string; email: string } {
  const n = name.trim();
  const em = email.trim();
  if (!n || !em) {
    throw new ReposError('Nombre (user.name) y correo (user.email) son obligatorios.', EXIT_ERROR, 'INVALID_IDENTITY');
  }
  const r1 = runCommand('git', ['config', '--global', 'user.name', n], { nonInteractive: true });
  const r2 = runCommand('git', ['config', '--global', 'user.email', em], { nonInteractive: true });
  if (!r1.ok || !r2.ok) {
    throw new ReposError(
      `No se pudo guardar la identidad global de Git: ${(r1.stderr || r2.stderr).trim()}`,
      EXIT_ERROR,
      'GIT_CONFIG_FAILED'
    );
  }
  return { name: n, email: em };
}

export function configureGitIdentityFromGh(): { name: string; email: string } {
  const r = runCommand('gh', ['api', 'user', '--jq', '[.login, (.name // .login), (.email // "")] | @tsv'], {
    nonInteractive: true,
  });
  if (!r.ok || !r.stdout.trim()) {
    throw new ReposError(
      'No se pudo obtener tu perfil desde GitHub CLI (verifica "gh auth status").',
      EXIT_ERROR,
      'GH_USER_FETCH_FAILED'
    );
  }
  const [login, name, email] = r.stdout.trim().split('\t');
  const finalName = (name || login || '').trim();
  const finalEmail = (email || `${login}@users.noreply.github.com`).trim();
  return setGitGlobalIdentity(finalName, finalEmail);
}

export function runGhInteractiveLogin(): boolean {
  const login = runCommand('gh', ['auth', 'login'], { stdio: 'inherit' });
  if (login.ok) {
    runCommand('gh', ['auth', 'setup-git'], { stdio: 'inherit' });
  }
  return login.ok;
}
