#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const isWin = process.platform === 'win32';
const rootDir = path.resolve(import.meta.dir, '..');
const binName = isWin ? 'repos.exe' : 'repos';
const sourceBin = path.join(rootDir, 'dist', binName);
const sourceVsix = path.join(rootDir, 'dist', 'repos-vscode.vsix');
const VSIX_EXT_ID = 'devtoolscli.devtoolscli-repos';
const VSCODE_EDITORS = ['code', 'code-insiders', 'cursor', 'windsurf', 'agy', 'codium'];
const args = process.argv.slice(2);

function reposDataDirLocal(): string {
  if (process.env.REPOS_DATA_DIR) return path.resolve(process.env.REPOS_DATA_DIR);
  if (isWin) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos');
}

function syncVsCodeExtensionLocal(uninstall = false): void {
  if (process.env.REPOS_NO_VSCODE === '1' || args.includes('--no-vscode')) return;
  if (!uninstall && !fs.existsSync(sourceVsix)) return;
  const dataDir = reposDataDirLocal();
  if (!uninstall) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.copyFileSync(sourceVsix, path.join(dataDir, 'repos-vscode.vsix'));
    } catch {
      /* ignore cache write failure */
    }
  }
  let knownProfiles: Array<{ editor: string; profile: string }> = [];
  try {
    const fp = path.join(dataDir, 'editor-profiles.json');
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as { profiles?: Array<{ editor: string; profile: string }> };
      if (Array.isArray(parsed.profiles)) knownProfiles = parsed.profiles;
    }
  } catch {
    knownProfiles = [];
  }
  for (const ed of VSCODE_EDITORS) {
    const probe = spawnSync(ed, ['--version'], { shell: isWin, encoding: 'utf8' });
    if (probe.status !== 0) continue;
    const cmdArgs = uninstall
      ? ['--uninstall-extension', VSIX_EXT_ID]
      : ['--install-extension', sourceVsix, '--force'];
    const res = spawnSync(ed, cmdArgs, { shell: isWin, encoding: 'utf8' });
    if (res.status === 0) {
      console.log(
        uninstall
          ? `Extensión VS Code desinstalada en ${ed}: ${VSIX_EXT_ID}`
          : `Extensión VS Code instalada/actualizada en ${ed}: ${sourceVsix}`
      );
    }
    for (const kp of knownProfiles) {
      const kpBase = path.basename(kp.editor).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
      if (kpBase === ed) {
        spawnSync(ed, ['--profile', kp.profile, ...cmdArgs], { shell: isWin, encoding: 'utf8' });
      }
    }
  }
}

function targetDir(): string {
  if (isWin) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos', 'bin');
  }
  return path.join(os.homedir(), '.local', 'bin');
}

function legacyLauncherDir(): string {
  if (isWin) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos-cli');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'repos-cli');
}

function cleanLegacyGitAliases(): void {
  const aliases = ['repos', 'rama', 'docs', 'repo'];
  for (const name of aliases) {
    const cur = spawnSync('git', ['config', '--global', '--get', `alias.${name}`], { encoding: 'utf8' });
    const val = (cur.stdout || '').trim();
    if (val.includes('repos.js') || val.includes('repos-launcher')) {
      spawnSync('git', ['config', '--global', '--unset', `alias.${name}`], { encoding: 'utf8' });
      console.log(`Alias legacy eliminado: git ${name}`);
    }
  }
  const oldDir = legacyLauncherDir();
  if (fs.existsSync(oldDir)) {
    fs.rmSync(oldDir, { recursive: true, force: true });
    console.log(`Carpeta legacy eliminada: ${oldDir}`);
  }
}

const dir = targetDir();
const dest = path.join(dir, binName);

if (args.includes('--uninstall')) {
  if (fs.existsSync(dest)) {
    fs.unlinkSync(dest);
    console.log(`Desinstalado: ${dest}`);
  } else {
    console.log(`No estaba instalado en ${dest}`);
  }
  if (args.includes('--clean-legacy')) cleanLegacyGitAliases();
  syncVsCodeExtensionLocal(true);
  process.exit(0);
}

if (!fs.existsSync(sourceBin)) {
  console.error(`Falta el binario compilado: ${sourceBin}`);
  console.error('Ejecuta primero: bun run build');
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(sourceBin, dest);
if (!isWin) {
  fs.chmodSync(dest, 0o755);
}
console.log(`Binario instalado en: ${dest}`);
syncVsCodeExtensionLocal(false);

if (args.includes('--clean-legacy')) {
  cleanLegacyGitAliases();
}

const pathEnv = (process.env.PATH || '').split(path.delimiter).map((p) => path.resolve(p || '.'));
if (!pathEnv.includes(path.resolve(dir))) {
  console.log('');
  console.log(`Nota: "${dir}" no parece estar en tu PATH.`);
  if (isWin) {
    console.log(`Agregalo en PowerShell: [Environment]::SetEnvironmentVariable("Path", $env:Path + ";${dir}", "User")`);
  } else {
    console.log(`Agrega a tu ~/.bashrc o ~/.zshrc:  export PATH="${dir}:$PATH"`);
  }
} else {
  console.log('Listo: ya puedes ejecutar "repos help" desde cualquier directorio.');
}
