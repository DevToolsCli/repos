import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILENAME, DEFAULT_COMMIT_TYPES, gitPathFor } from './config.ts';
import { gh, git, IS_WIN, runCommand } from './exec.ts';
import { withNxInstallLock } from './nxLock.ts';
import { writeExcludeBlock } from './state.ts';
import { EXIT_ERROR, ReposError } from './types.ts';

function formatOutputTail(stderr: string, stdout: string, maxLines = 10): string {
  const combined = [stderr, stdout]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join('\n');
  if (!combined) return '';
  const lines = combined
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  return lines.slice(-maxLines).join('\n');
}

export interface AutoConfig {
  commandsUp: string[];
  commandsDown: string[];
  commandsCommit: string[];
  message: string;
}

export interface AutoRepoManager {
  key: string;
  cmd: string;
  args: string[];
  label: string;
}

export const AUTO_REPO_MANAGERS: AutoRepoManager[] = [
  { key: 'npm', cmd: 'npm', args: ['install'], label: 'npm install' },
  { key: 'pnpm', cmd: 'pnpm', args: ['install'], label: 'pnpm install' },
  { key: 'yarn', cmd: 'yarn', args: ['install'], label: 'yarn install' },
  { key: 'bun', cmd: 'bun', args: ['install'], label: 'bun install' },
  { key: 'pip', cmd: 'pip', args: ['install', '-r', 'requirements.txt'], label: 'pip install -r requirements.txt' },
  { key: 'poetry', cmd: 'poetry', args: ['install'], label: 'poetry install' },
  { key: 'uv', cmd: 'uv', args: ['sync'], label: 'uv sync' },
  { key: 'maven', cmd: 'mvn', args: ['dependency:resolve'], label: 'mvn dependency:resolve' },
  { key: 'gradle', cmd: 'gradle', args: ['dependencies'], label: 'gradle dependencies' },
  { key: 'go', cmd: 'go', args: ['mod', 'download'], label: 'go mod download' },
  { key: 'cargo', cmd: 'cargo', args: ['fetch'], label: 'cargo fetch' },
  { key: 'dotnet', cmd: 'dotnet', args: ['restore'], label: 'dotnet restore' },
];

export function loadAutoConfig(repoDir: string): AutoConfig | null {
  const autoFile = path.join(repoDir, 'auto.json');
  if (!fs.existsSync(autoFile)) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(fs.readFileSync(autoFile, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch (e) {
    throw new ReposError(
      `El archivo auto.json en ${path.basename(repoDir)} no contiene JSON valido: ${(e as Error).message}`,
      EXIT_ERROR,
      'INVALID_AUTO_JSON'
    );
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const normalizeList = (val: unknown): string[] => {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : typeof val === 'string' ? [val] : [];
    return arr
      .map((s) => String(s || '').trim().replace(/^npm\s+run\s+/i, '').trim())
      .filter(Boolean);
  };

  return {
    commandsUp: normalizeList(raw.commands_up ?? raw.command_up ?? raw.comands_up ?? raw.commands ?? raw.command),
    commandsDown: normalizeList(raw.commands_down ?? raw.command_down ?? raw.comands_down),
    commandsCommit: normalizeList(raw.commands_commit ?? raw.command_commit ?? raw.comands_commit),
    message: String(raw.message || raw.commitMessage || '').trim(),
  };
}

export function runNpmScripts(
  repoDir: string,
  scripts: string[],
  propName: string,
  opts: { nonInteractive?: boolean; quiet?: boolean; onStep?: (script: string) => void } = {}
): void {
  if (!scripts.length) return;
  const repoName = path.basename(repoDir);
  const pkgFile = path.join(repoDir, 'package.json');
  if (!fs.existsSync(pkgFile)) {
    throw new ReposError(
      `Existe auto.json (${propName}) en ${repoName}, pero no se encontro package.json.`,
      EXIT_ERROR,
      'MISSING_PACKAGE_JSON'
    );
  }

  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as Record<string, unknown>;
  } catch (e) {
    throw new ReposError(
      `No se pudo leer package.json en ${repoName}: ${(e as Error).message}`,
      EXIT_ERROR,
      'INVALID_PACKAGE_JSON'
    );
  }

  const pkgScripts =
    pkg.scripts && typeof pkg.scripts === 'object' && !Array.isArray(pkg.scripts)
      ? (pkg.scripts as Record<string, unknown>)
      : {};

  for (const s of scripts) {
    if (!Object.prototype.hasOwnProperty.call(pkgScripts, s)) {
      throw new ReposError(
        `El comando "${s}" definido en "${propName}" de auto.json no existe en "scripts" de package.json (${repoName}).`,
        EXIT_ERROR,
        'SCRIPT_NOT_FOUND'
      );
    }
  }

  withNxInstallLock(repoDir, () => {
    for (const s of scripts) {
      opts.onStep?.(s);
      const res = runCommand('npm', ['run', s], {
        cwd: repoDir,
        stdio: opts.quiet ? 'pipe' : 'inherit',
        shell: IS_WIN,
        nonInteractive: opts.nonInteractive,
      });
      if (!res.ok) {
        const tail = opts.quiet ? formatOutputTail(res.stderr, res.stdout) : '';
        const detail = tail ? `\n${tail}` : '';
        throw new ReposError(
          `Fallo el comando automatico "npm run ${s}" (codigo ${res.status}).${detail}\nTip: corrige el error o usa "--no-hooks" para omitir auto.json temporalmente.`,
          EXIT_ERROR,
          'AUTO_SCRIPT_FAILED',
          { script: s, status: res.status, stderr: res.stderr, stdout: res.stdout }
        );
      }
    }
  });
}

export function buildAutoRepoTemplate(): Record<string, boolean> {
  const tpl: Record<string, boolean> = {};
  for (const m of AUTO_REPO_MANAGERS) tpl[m.key] = false;
  return tpl;
}

export function loadAutoRepoManager(repoDir: string): AutoRepoManager | null {
  const file = path.join(repoDir, 'auto-repo.json');
  if (!fs.existsSync(file)) return null;

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch (e) {
    throw new ReposError(
      `El archivo auto-repo.json en ${path.basename(repoDir)} no contiene JSON valido: ${(e as Error).message}`,
      EXIT_ERROR,
      'INVALID_AUTO_REPO_JSON'
    );
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  for (const [k, v] of Object.entries(raw)) {
    if (v !== true) continue;
    const keyLower = String(k).trim().toLowerCase();
    const found = AUTO_REPO_MANAGERS.find((m) => m.key === keyLower);
    if (found) return found;
  }
  return null;
}

export function runAutoRepoInstall(
  repoDir: string,
  opts: { nonInteractive?: boolean; quiet?: boolean; onStart?: (mgr: AutoRepoManager) => void } = {}
): { ran: boolean; manager?: AutoRepoManager; ok: boolean; status: number; output?: string } {
  const mgr = loadAutoRepoManager(repoDir);
  if (!mgr) return { ran: false, ok: true, status: 0 };

  opts.onStart?.(mgr);
  return withNxInstallLock(repoDir, () => {
    const res = runCommand(mgr.cmd, mgr.args, {
      cwd: repoDir,
      stdio: opts.quiet ? 'pipe' : 'inherit',
      shell: IS_WIN,
      nonInteractive: opts.nonInteractive,
    });
    const output = !res.ok && opts.quiet ? formatOutputTail(res.stderr, res.stdout) : undefined;
    return { ran: true, manager: mgr, ok: res.ok, status: res.status, output };
  });
}

export function createAutoRepoTemplate(repoDir: string, overwrite = false): {
  file: string;
  created: boolean;
  existed: boolean;
} {
  const file = path.join(repoDir, 'auto-repo.json');
  const existed = fs.existsSync(file);
  if (existed && !overwrite) return { file, created: false, existed: true };
  const tpl = buildAutoRepoTemplate();
  fs.writeFileSync(file, JSON.stringify(tpl, null, 2) + '\n', 'utf8');
  return { file, created: true, existed };
}

export function createAutoTemplate(repoDir: string, overwrite = false): {
  file: string;
  created: boolean;
  existed: boolean;
  availableScripts: string[];
} {
  const file = path.join(repoDir, 'auto.json');
  const existed = fs.existsSync(file);
  let availableScripts: string[] = [];
  const pkgFile = path.join(repoDir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as { scripts?: Record<string, unknown> };
      if (pkg.scripts && typeof pkg.scripts === 'object') availableScripts = Object.keys(pkg.scripts);
    } catch {
      /* ignore */
    }
  }
  if (existed && !overwrite) return { file, created: false, existed: true, availableScripts };
  const tpl = {
    commands_up: [],
    commands_down: [],
    commands_commit: [],
  };
  fs.writeFileSync(file, JSON.stringify(tpl, null, 2) + '\n', 'utf8');
  return { file, created: true, existed, availableScripts };
}

export interface InitRootOptions {
  targetDir: string;
  org: string;
  workspaceName?: string;
  editor?: string;
  createRemote?: boolean;
  visibility?: 'private' | 'public';
  nonInteractive?: boolean;
}

export interface InitRootResult {
  dir: string;
  configFile: string;
  workspaceFile: string;
  gitignoreUpdated: boolean;
  excludeUpdated: boolean;
  existingSubReposExcluded: string[];
  remoteCreated: boolean;
  remoteUrl?: string;
}

export function initRootWorkspace(opts: InitRootOptions): InitRootResult {
  const dir = path.resolve(opts.targetDir);
  const org = opts.org.trim();
  if (!org) {
    throw new ReposError('Se requiere el nombre de la organizacion (--org <org>).', EXIT_ERROR, 'MISSING_ORG');
  }

  fs.mkdirSync(dir, { recursive: true });
  const folderName = opts.workspaceName?.trim() || path.basename(dir);

  // Initialize git repo if needed
  const isGit = fs.existsSync(path.join(dir, '.git'));
  if (!isGit) {
    const initRes = git(dir, ['init', '-b', 'main'], { nonInteractive: opts.nonInteractive });
    if (!initRes.ok) {
      const fallback = git(dir, ['init'], { nonInteractive: opts.nonInteractive });
      if (!fallback.ok) {
        throw new ReposError(`No se pudo inicializar el repositorio git en ${dir}: ${fallback.stderr}`, EXIT_ERROR);
      }
    }
  }

  // Write repos.config.json
  const configFile = path.join(dir, CONFIG_FILENAME);
  const wsFileName = `${folderName}.code-workspace`;
  const configContent = {
    org,
    workspaceFile: wsFileName,
    exclude: [],
    include: null,
    editor: opts.editor || 'code',
    protectedBranches: ['main', 'master'],
    ignoreFiles: {
      '*': [],
    },
    commit: {
      separator: '/',
      types: DEFAULT_COMMIT_TYPES,
    },
  };
  fs.writeFileSync(configFile, JSON.stringify(configContent, null, 2) + '\n', 'utf8');

  // Detect any existing sub-repos already inside dir and exclude them in .git/info/exclude
  const existingSubRepos = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '.git' && fs.existsSync(path.join(dir, d.name, '.git')))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const excludeFile = gitPathFor(dir, 'info/exclude');
  let excludeUpdated = false;
  if (excludeFile) {
    excludeUpdated = writeExcludeBlock(excludeFile, existingSubRepos);
  }

  // Add safeguard to .gitignore so nested workspace file & temp artifacts don't accidentally pollute
  const gitignorePath = path.join(dir, '.gitignore');
  const existingIgnore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
  const marker = '# repos-root-workspace';
  let gitignoreUpdated = false;
  if (!existingIgnore.includes(marker)) {
    const lines = [
      '',
      marker,
      '# Los sub-repos clonados se excluyen automaticamente en .git/info/exclude.',
      '# Agrega aqui archivos locales generados si no quieres versionarlos:',
      `${wsFileName}`,
      '.DS_Store',
      'Thumbs.db',
      '',
    ].join('\n');
    fs.writeFileSync(gitignorePath, (existingIgnore.trimEnd() + '\n' + lines).replace(/^\n+/, ''), 'utf8');
    gitignoreUpdated = true;
  }

  // Create initial .code-workspace
  const workspaceFile = path.join(dir, wsFileName);
  if (!fs.existsSync(workspaceFile)) {
    const ws = {
      folders: [{ name: folderName, path: '.' }],
      settings: {
        'git.openRepositoryInParentFolders': 'always',
        'files.exclude': Object.fromEntries(existingSubRepos.map((n) => [n, true])),
      },
    };
    fs.writeFileSync(workspaceFile, JSON.stringify(ws, null, 2) + '\n', 'utf8');
  }

  // Optionally create remote repository on GitHub
  let remoteCreated = false;
  let remoteUrl: string | undefined;
  if (opts.createRemote) {
    const visFlag = opts.visibility === 'public' ? '--public' : '--private';
    const hasCommits = git(dir, ['rev-parse', '--verify', 'HEAD']).ok;
    if (!hasCommits) {
      git(dir, ['add', CONFIG_FILENAME, '.gitignore'], { nonInteractive: opts.nonInteractive });
      git(dir, ['commit', '-m', 'chore/init repos root workspace'], { nonInteractive: opts.nonInteractive });
    }
    const ghArgs = ['repo', 'create', `${org}/${folderName}`, visFlag, '--source=.', '--remote=origin', '--push'];
    const r = gh(dir, ghArgs, { nonInteractive: opts.nonInteractive });
    if (!r.ok) {
      throw new ReposError(
        `Repo local creado en ${dir}, pero fallo "gh repo create ${org}/${folderName}": ${(r.stderr || r.stdout).trim()}`,
        EXIT_ERROR,
        'REMOTE_CREATE_FAILED'
      );
    }
    remoteCreated = true;
    remoteUrl = `https://github.com/${org}/${folderName}`;
  }

  return {
    dir,
    configFile,
    workspaceFile,
    gitignoreUpdated,
    excludeUpdated,
    existingSubReposExcluded: existingSubRepos,
    remoteCreated,
    remoteUrl,
  };
}
