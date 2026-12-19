import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reposDataDir } from './config.ts';
import { cacheReposVsixFile, loadKnownEditorProfiles } from './editorProfile.ts';
import { IS_WIN, runCommand } from './exec.ts';
import { REPOS_VERSION } from './types.ts';

export const REPO_SLUG = 'DevToolsCli/repos';
export const NPM_PACKAGE_NAME = '@devtoolscli/repos';
export const VSIX_ASSET_NAME = 'repos-vscode.vsix';
export const VSIX_EXTENSION_ID = 'devtoolscli.devtoolscli-repos';
const VSCODE_EDITORS = ['code', 'cursor', 'windsurf', 'antigravity', 'codium'];
export const DEFAULT_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const LOCK_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes
const CHECK_TIMEOUT_MS = 8000;
const DOWNLOAD_TIMEOUT_MS = 60000;

const STATE_FILENAME = 'self-update.json';
const LOCK_FILENAME = 'self-update.lock';
const LOG_FILENAME = 'self-update.log';

export interface SelfUpdateState {
  lastCheckedAt: number;
  latestVersion?: string;
  updatedFrom?: string;
  updatedTo?: string;
  updatedAt?: string;
  notified?: boolean;
  lastError?: string;
  autoUpdateEnabled?: boolean;
}

interface SelfUpdateLock {
  pid: number;
  startedAt: number;
}

export type InstallMode = 'binary' | 'npm' | 'dev' | 'unsupported';

export interface InstallInfo {
  mode: InstallMode;
  targetPath: string;
  assetName?: 'repos' | 'repos.exe';
  packageManager?: 'npm' | 'pnpm' | 'bun';
  reason?: string;
}

export interface LatestReleaseInfo {
  tag: string;
  version: string;
  downloadUrl: string;
}

export interface SelfUpdateResult {
  checked: boolean;
  updated: boolean;
  upToDate: boolean;
  currentVersion: string;
  latestVersion?: string;
  mode: InstallMode;
  targetPath?: string;
  vscodeExtensionUpdated?: boolean;
  skippedReason?: string;
  error?: string;
}

export interface SelfUpdateOptions {
  force?: boolean;
  checkOnly?: boolean;
  silent?: boolean;
  skipVsCodeExtension?: boolean;
  currentVersion?: string;
  installInfo?: InstallInfo;
  baseUrl?: string;
  apiBaseUrl?: string;
  platform?: NodeJS.Platform;
  minBinarySize?: number;
}

export function normalizeVersion(raw: string): string {
  const trimmed = (raw || '').trim().replace(/^[vV]/, '');
  return trimmed.split(/\s+/)[0] || '';
}

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const norm = normalizeVersion(raw);
  const m = norm.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
  };
}

/**
 * Compares two semver strings: returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  // Stable release > prerelease of same version
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareSemver(latest, current) > 0;
}

export function selfUpdateStatePath(): string {
  return path.join(reposDataDir(), STATE_FILENAME);
}

function selfUpdateLockPath(): string {
  return path.join(reposDataDir(), LOCK_FILENAME);
}

function selfUpdateLogPath(): string {
  return path.join(reposDataDir(), LOG_FILENAME);
}

export function readSelfUpdateState(): SelfUpdateState | null {
  const file = selfUpdateStatePath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<SelfUpdateState>;
    if (!raw || typeof raw !== 'object') return null;
    return {
      lastCheckedAt: Number(raw.lastCheckedAt || 0),
      latestVersion: typeof raw.latestVersion === 'string' ? raw.latestVersion : undefined,
      updatedFrom: typeof raw.updatedFrom === 'string' ? raw.updatedFrom : undefined,
      updatedTo: typeof raw.updatedTo === 'string' ? raw.updatedTo : undefined,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
      notified: Boolean(raw.notified),
      lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
      autoUpdateEnabled: typeof raw.autoUpdateEnabled === 'boolean' ? raw.autoUpdateEnabled : undefined,
    };
  } catch {
    return null;
  }
}

export function writeSelfUpdateState(state: SelfUpdateState): void {
  const file = selfUpdateStatePath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n', 'utf8');
  } catch {
    /* ignore */
  }
}

function writeSelfUpdateLog(line: string): void {
  const file = selfUpdateLogPath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    /* ignore */
  }
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export function isSelfUpdateRunning(): boolean {
  const lockFile = selfUpdateLockPath();
  if (!fs.existsSync(lockFile)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as Partial<SelfUpdateLock>;
    const pid = Number(raw.pid);
    const startedAt = Number(raw.startedAt || 0);
    const expired = Date.now() - startedAt > LOCK_MAX_AGE_MS;
    if (!expired && isPidAlive(pid)) {
      return true;
    }
    fs.unlinkSync(lockFile);
  } catch {
    try {
      fs.unlinkSync(lockFile);
    } catch {
      /* ignore */
    }
  }
  return false;
}

function acquireSelfUpdateLock(): string | null {
  const lockFile = selfUpdateLockPath();
  if (isSelfUpdateRunning()) return null;
  try {
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    const payload: SelfUpdateLock = { pid: process.pid, startedAt: Date.now() };
    fs.writeFileSync(lockFile, JSON.stringify(payload), { flag: 'wx', encoding: 'utf8' });
    return lockFile;
  } catch {
    return null;
  }
}

function releaseSelfUpdateLock(lockFile: string | null): void {
  if (!lockFile) return;
  try {
    fs.unlinkSync(lockFile);
  } catch {
    /* ignore */
  }
}

function looksLikeSourceCheckout(dir: string): boolean {
  return (
    fs.existsSync(path.join(dir, 'package.json')) &&
    fs.existsSync(path.join(dir, 'src', 'index.tsx'))
  );
}

export function detectInstallInfo(opts?: {
  execPath?: string;
  scriptArg?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  version?: string;
}): InstallInfo {
  const execPath = opts?.execPath ?? process.execPath;
  const scriptArg = opts?.scriptArg !== undefined ? opts.scriptArg : process.argv[1];
  const platform = opts?.platform ?? process.platform;
  const arch = opts?.arch ?? process.arch;
  const version = opts?.version ?? REPOS_VERSION;

  const isScriptRun =
    Boolean(scriptArg) &&
    !scriptArg.startsWith('/$bunfs/') &&
    /\.(tsx?|jsx?|mjs|cjs)$/i.test(scriptArg) &&
    fs.existsSync(scriptArg);

  if (isScriptRun && scriptArg) {
    let realScript = scriptArg;
    try {
      realScript = fs.realpathSync(scriptArg);
    } catch {
      /* keep raw */
    }
    const normPath = realScript.replace(/\\/g, '/');

    // Direct TS/JSX source execution (bun run src/index.tsx)
    if (/\.(tsx?|jsx?)$/i.test(realScript)) {
      return { mode: 'dev', targetPath: realScript, reason: 'source-script' };
    }

    // Check if running dist/npm/cli.mjs inside local source repo
    const maybeRoot = path.resolve(path.dirname(realScript), '..', '..');
    if (looksLikeSourceCheckout(maybeRoot)) {
      return { mode: 'dev', targetPath: realScript, reason: 'local-npm-build' };
    }

    // Global npm/pnpm/bun install: .../node_modules/@devtoolscli/repos/dist/npm/cli.mjs
    if (normPath.includes('/node_modules/@devtoolscli/repos/')) {
      const pm: 'npm' | 'pnpm' | 'bun' = normPath.includes('/.bun/')
        ? 'bun'
        : normPath.includes('/pnpm/')
          ? 'pnpm'
          : 'npm';
      return { mode: 'npm', targetPath: realScript, packageManager: pm };
    }

    return { mode: 'dev', targetPath: realScript, reason: 'unmanaged-script' };
  }

  if (normalizeVersion(version).endsWith('-dev')) {
    return { mode: 'dev', targetPath: execPath, reason: 'dev-version' };
  }

  let realBin = execPath;
  try {
    realBin = fs.realpathSync(execPath);
  } catch {
    /* keep raw */
  }

  // Never overwrite a binary built inside a local source checkout (e.g. <repo>/dist/repos)
  const binDir = path.dirname(realBin);
  if (
    looksLikeSourceCheckout(binDir) ||
    looksLikeSourceCheckout(path.resolve(binDir, '..'))
  ) {
    return { mode: 'dev', targetPath: realBin, reason: 'local-dist-binary' };
  }

  if (platform === 'linux' && arch === 'x64') {
    return { mode: 'binary', targetPath: realBin, assetName: 'repos' };
  }
  if (platform === 'win32' && arch === 'x64') {
    return { mode: 'binary', targetPath: realBin, assetName: 'repos.exe' };
  }
  return { mode: 'unsupported', targetPath: realBin, reason: `${platform}-${arch}` };
}

export function validateBinaryHeader(
  bytes: Uint8Array,
  platform: NodeJS.Platform = process.platform,
  minSize = 1024
): boolean {
  if (!bytes || bytes.length < minSize) return false;
  if (platform === 'win32') {
    // PE executable header ("MZ")
    return bytes[0] === 0x4d && bytes[1] === 0x5a;
  }
  // Linux ELF header (\x7fELF)
  return bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46;
}

export function validateVsixHeader(bytes: Uint8Array, minSize = 256): boolean {
  if (!bytes || bytes.length < minSize) return false;
  // Standard ZIP / VSIX magic header ("PK\x03\x04")
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function detectInstalledVsCodeEditors(): string[] {
  const found: string[] = [];
  for (const ed of VSCODE_EDITORS) {
    const r = runCommand(ed, ['--version'], { shell: IS_WIN, nonInteractive: true, stdio: 'pipe' });
    if (r.ok) found.push(ed);
  }
  return found;
}

export function installVsixFile(vsixPath: string, editors?: string[]): { installedIn: string[] } {
  if (!vsixPath || !fs.existsSync(vsixPath)) return { installedIn: [] };
  cacheReposVsixFile(vsixPath);
  const targets = editors && editors.length ? editors : detectInstalledVsCodeEditors();
  const knownProfiles = loadKnownEditorProfiles();
  const installedIn: string[] = [];
  for (const ed of targets) {
    const r = runCommand(ed, ['--install-extension', vsixPath, '--force'], {
      shell: IS_WIN,
      nonInteractive: true,
      stdio: 'pipe',
    });
    if (r.ok) installedIn.push(ed);
    const edBase = path.basename(ed).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
    for (const kp of knownProfiles) {
      const kpBase = path.basename(kp.editor).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
      if (kpBase === edBase) {
        runCommand(ed, ['--profile', kp.profile, '--install-extension', vsixPath, '--force'], {
          shell: IS_WIN,
          nonInteractive: true,
          stdio: 'pipe',
        });
      }
    }
  }
  return { installedIn };
}

/**
 * Best-effort sync of the bundled VS Code extension (.vsix) matching a GitHub release tag.
 * Silently skips when no compatible editor is installed or when REPOS_NO_VSCODE=1.
 */
export async function syncVsCodeExtensionFromRelease(
  tag: string,
  opts?: { baseUrl?: string; timeoutMs?: number; editors?: string[] }
): Promise<{ updated: boolean; installedIn: string[] }> {
  if (process.env.REPOS_NO_VSCODE === '1' || process.env.REPOS_NO_VSCODE === 'true') {
    return { updated: false, installedIn: [] };
  }
  const editors = opts?.editors ?? detectInstalledVsCodeEditors();
  if (editors.length === 0) return { updated: false, installedIn: [] };

  const baseUrl = (opts?.baseUrl || process.env.REPOS_UPDATE_BASE_URL || 'https://github.com').replace(/\/+$/, '');
  const url = `${baseUrl}/${REPO_SLUG}/releases/download/${encodeURIComponent(tag)}/${VSIX_ASSET_NAME}`;
  const tmpVsix = path.join(os.tmpdir(), `repos-vscode-${process.pid}-${Date.now()}.vsix`);

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), opts?.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
    let bytes: Uint8Array;
    try {
      const resp = await fetch(url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'repos-cli-updater' },
        signal: ac.signal,
      });
      if (!resp.ok) return { updated: false, installedIn: [] };
      bytes = new Uint8Array(await resp.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }

    if (!validateVsixHeader(bytes)) return { updated: false, installedIn: [] };
    fs.writeFileSync(tmpVsix, bytes);
    const { installedIn } = installVsixFile(tmpVsix, editors);
    return { updated: installedIn.length > 0, installedIn };
  } catch {
    return { updated: false, installedIn: [] };
  } finally {
    try {
      if (fs.existsSync(tmpVsix)) fs.unlinkSync(tmpVsix);
    } catch {
      /* ignore */
    }
  }
}

export async function fetchLatestReleaseInfo(opts?: {
  assetName?: 'repos' | 'repos.exe';
  baseUrl?: string;
  apiBaseUrl?: string;
  timeoutMs?: number;
}): Promise<LatestReleaseInfo | null> {
  const assetName = opts?.assetName || (IS_WIN ? 'repos.exe' : 'repos');
  const baseUrl = (opts?.baseUrl || process.env.REPOS_UPDATE_BASE_URL || 'https://github.com').replace(/\/+$/, '');
  const apiBaseUrl = (
    opts?.apiBaseUrl ||
    process.env.REPOS_UPDATE_API_BASE_URL ||
    'https://api.github.com'
  ).replace(/\/+$/, '');
  const timeoutMs = opts?.timeoutMs ?? CHECK_TIMEOUT_MS;

  const extractTag = (urlOrPath: string): string => {
    const m = urlOrPath.match(/\/releases\/tag\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  };

  let tag = '';

  // 1. Resolve via GitHub redirect (fast, zero API rate limit)
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const resp = await fetch(`${baseUrl}/${REPO_SLUG}/releases/latest`, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': 'repos-cli-updater' },
        signal: ac.signal,
      });
      const loc = resp.headers.get('location') || '';
      tag = extractTag(loc) || extractTag(resp.url || '');
      try {
        await resp.body?.cancel();
      } catch {
        /* ignore */
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    /* fall back to API */
  }

  // 2. Fallback to GitHub Releases API
  if (!tag) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const resp = await fetch(`${apiBaseUrl}/repos/${REPO_SLUG}/releases/latest`, {
          headers: {
            'User-Agent': 'repos-cli-updater',
            Accept: 'application/vnd.github+json',
          },
          signal: ac.signal,
        });
        if (resp.ok) {
          const data = (await resp.json()) as { tag_name?: string };
          if (typeof data.tag_name === 'string') tag = data.tag_name.trim();
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  const version = normalizeVersion(tag);
  if (!tag || !version || !parseSemver(version)) return null;

  return {
    tag,
    version,
    downloadUrl: `${baseUrl}/${REPO_SLUG}/releases/download/${encodeURIComponent(tag)}/${assetName}`,
  };
}

export async function downloadAndReplaceBinary(
  downloadUrl: string,
  targetPath: string,
  opts?: { platform?: NodeJS.Platform; timeoutMs?: number; minBinarySize?: number }
): Promise<{ ok: boolean; error?: string }> {
  const platform = opts?.platform ?? process.platform;
  const timeoutMs = opts?.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const minSize = opts?.minBinarySize ?? 1024;
  const dir = path.dirname(targetPath);

  try {
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    return { ok: false, error: `Sin permisos de escritura en ${dir}` };
  }

  const tmpFile = path.join(dir, `.repos.update.${process.pid}.${Date.now()}.tmp`);
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    let bytes: Uint8Array;
    try {
      const resp = await fetch(downloadUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'repos-cli-updater' },
        signal: ac.signal,
      });
      if (!resp.ok) {
        return { ok: false, error: `HTTP ${resp.status} al descargar ${downloadUrl}` };
      }
      const arrBuf = await resp.arrayBuffer();
      bytes = new Uint8Array(arrBuf);
    } finally {
      clearTimeout(timer);
    }

    if (!validateBinaryHeader(bytes, platform, minSize)) {
      return { ok: false, error: 'El archivo descargado no es un binario ejecutable valido.' };
    }

    fs.writeFileSync(tmpFile, bytes);

    if (platform === 'win32') {
      const oldFile = `${targetPath}.old`;
      try {
        if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
      } catch {
        /* ignore if still locked */
      }
      if (fs.existsSync(targetPath)) {
        fs.renameSync(targetPath, oldFile);
      }
      fs.renameSync(tmpFile, targetPath);
      try {
        if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
      } catch {
        /* cleaned up on next startup */
      }
    } else {
      fs.chmodSync(tmpFile, 0o755);
      fs.renameSync(tmpFile, targetPath);
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Error al reemplazar el binario' };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      /* ignore */
    }
  }
}

function updateGlobalNpmPackage(pm: 'npm' | 'pnpm' | 'bun'): { ok: boolean; error?: string } {
  const spec = `${NPM_PACKAGE_NAME}@latest`;
  const args =
    pm === 'npm'
      ? ['install', '-g', spec]
      : pm === 'pnpm'
        ? ['add', '-g', spec]
        : ['add', '-g', spec];
  const res = runCommand(pm, args, {
    stdio: 'pipe',
    shell: IS_WIN,
    nonInteractive: true,
  });
  if (!res.ok) {
    return { ok: false, error: (res.stderr || res.stdout || `exit ${res.status}`).trim() };
  }
  return { ok: true };
}

export function cleanupOldWindowsBinary(execPath = process.execPath): void {
  if (!IS_WIN) return;
  try {
    const oldFile = `${execPath}.old`;
    if (fs.existsSync(oldFile)) {
      fs.unlinkSync(oldFile);
    }
  } catch {
    /* ignore */
  }
}

export function getCheckIntervalMs(): number {
  const envVal = Number(process.env.REPOS_UPDATE_INTERVAL_MS);
  if (Number.isFinite(envVal) && envVal >= 0) return envVal;
  return DEFAULT_CHECK_INTERVAL_MS;
}

export function isAutoUpdateDisabledByEnv(): boolean {
  if (
    process.env.REPOS_NO_AUTO_UPDATE === '1' ||
    process.env.REPOS_NO_AUTO_UPDATE === 'true' ||
    process.env.REPOS_DISABLE_AUTO_UPDATE === '1' ||
    process.env.REPOS_DISABLE_AUTO_UPDATE === 'true'
  ) {
    return true;
  }
  if (process.env.CI === '1' || process.env.CI === 'true') {
    return true;
  }
  return false;
}

/**
 * Returns the saved user preference for background auto-update:
 * - `true`: enabled by user
 * - `false`: disabled by user
 * - `null`: not yet configured (first run)
 */
export function getAutoUpdatePreference(): boolean | null {
  const state = readSelfUpdateState();
  if (!state || typeof state.autoUpdateEnabled !== 'boolean') return null;
  return state.autoUpdateEnabled;
}

export function hasAutoUpdatePreference(): boolean {
  return getAutoUpdatePreference() !== null;
}

export function isAutoUpdateEnabled(): boolean {
  if (isAutoUpdateDisabledByEnv()) return false;
  return getAutoUpdatePreference() === true;
}

export function setAutoUpdateEnabled(enabled: boolean): SelfUpdateState {
  const prev = readSelfUpdateState();
  const next: SelfUpdateState = {
    ...(prev || { lastCheckedAt: 0 }),
    autoUpdateEnabled: Boolean(enabled),
  };
  writeSelfUpdateState(next);
  return next;
}

export function toggleAutoUpdateEnabled(): boolean {
  const current = getAutoUpdatePreference() === true;
  const next = !current;
  setAutoUpdateEnabled(next);
  return next;
}

export function clearAutoUpdatePreference(): boolean {
  const prev = readSelfUpdateState();
  if (!prev || typeof prev.autoUpdateEnabled !== 'boolean') return false;
  const next: SelfUpdateState = { ...prev, autoUpdateEnabled: undefined };
  writeSelfUpdateState(next);
  return true;
}

export function isAutoUpdateDisabled(): boolean {
  if (isAutoUpdateDisabledByEnv()) return true;
  return getAutoUpdatePreference() !== true;
}

export function shouldCheckForUpdate(now = Date.now(), intervalMs = getCheckIntervalMs()): boolean {
  const prev = readSelfUpdateState();
  if (!prev || !prev.lastCheckedAt) return true;
  return now - prev.lastCheckedAt >= intervalMs;
}

/**
 * Checks GitHub Releases and, if a newer version exists (or force=true),
 * discreetly replaces the installed binary or global npm package.
 */
export async function runSelfUpdate(opts: SelfUpdateOptions = {}): Promise<SelfUpdateResult> {
  const currentVersion = normalizeVersion(opts.currentVersion || REPOS_VERSION);
  const info = opts.installInfo || detectInstallInfo({ version: currentVersion });
  const platform = opts.platform ?? process.platform;

  if (!opts.checkOnly && (info.mode === 'dev' || info.mode === 'unsupported')) {
    return {
      checked: false,
      updated: false,
      upToDate: false,
      currentVersion,
      mode: info.mode,
      targetPath: info.targetPath,
      skippedReason: info.mode === 'dev' ? 'dev-checkout' : `unsupported-${info.reason || platform}`,
    };
  }

  const lockFile = opts.checkOnly ? null : acquireSelfUpdateLock();
  if (!opts.checkOnly && !lockFile) {
    return {
      checked: false,
      updated: false,
      upToDate: false,
      currentVersion,
      mode: info.mode,
      targetPath: info.targetPath,
      skippedReason: 'already-running',
    };
  }

  const prevState = readSelfUpdateState();
  const now = Date.now();

  try {
    const release = await fetchLatestReleaseInfo({
      assetName: info.assetName,
      baseUrl: opts.baseUrl,
      apiBaseUrl: opts.apiBaseUrl,
    });

    if (!release) {
      writeSelfUpdateState({
        ...(prevState || {}),
        lastCheckedAt: now,
        lastError: 'network-unavailable',
      });
      writeSelfUpdateLog('check failed: could not resolve latest release');
      return {
        checked: false,
        updated: false,
        upToDate: false,
        currentVersion,
        mode: info.mode,
        targetPath: info.targetPath,
        error: 'No se pudo consultar la última versión en GitHub Releases.',
      };
    }

    const newer = isNewerVersion(release.version, currentVersion);
    if (!newer && !opts.force) {
      writeSelfUpdateState({
        ...(prevState || {}),
        lastCheckedAt: now,
        latestVersion: release.version,
        lastError: undefined,
      });
      writeSelfUpdateLog(`up-to-date: current=${currentVersion} latest=${release.version}`);
      return {
        checked: true,
        updated: false,
        upToDate: true,
        currentVersion,
        latestVersion: release.version,
        mode: info.mode,
        targetPath: info.targetPath,
      };
    }

    if (opts.checkOnly) {
      writeSelfUpdateState({
        ...(prevState || {}),
        lastCheckedAt: now,
        latestVersion: release.version,
        lastError: undefined,
      });
      return {
        checked: true,
        updated: false,
        upToDate: !newer,
        currentVersion,
        latestVersion: release.version,
        mode: info.mode,
        targetPath: info.targetPath,
      };
    }

    let applyRes: { ok: boolean; error?: string };
    if (info.mode === 'binary') {
      applyRes = await downloadAndReplaceBinary(release.downloadUrl, info.targetPath, {
        platform,
        minBinarySize: opts.minBinarySize,
      });
    } else if (info.mode === 'npm') {
      applyRes = updateGlobalNpmPackage(info.packageManager || 'npm');
    } else {
      applyRes = { ok: false, error: `Modo de instalación no actualizable (${info.mode}).` };
    }

    if (!applyRes.ok) {
      writeSelfUpdateState({
        ...(prevState || {}),
        lastCheckedAt: now,
        latestVersion: release.version,
        lastError: applyRes.error,
      });
      writeSelfUpdateLog(`update failed (${currentVersion} -> ${release.version}): ${applyRes.error}`);
      return {
        checked: true,
        updated: false,
        upToDate: false,
        currentVersion,
        latestVersion: release.version,
        mode: info.mode,
        targetPath: info.targetPath,
        error: applyRes.error,
      };
    }

    let vscodeExtensionUpdated = false;
    if (!opts.skipVsCodeExtension) {
      const vsixRes = await syncVsCodeExtensionFromRelease(release.tag, {
        baseUrl: opts.baseUrl,
      });
      vscodeExtensionUpdated = vsixRes.updated;
    }

    writeSelfUpdateState({
      lastCheckedAt: now,
      latestVersion: release.version,
      updatedFrom: currentVersion,
      updatedTo: release.version,
      updatedAt: new Date().toISOString(),
      notified: !opts.silent,
      lastError: undefined,
      autoUpdateEnabled: prevState?.autoUpdateEnabled,
    });
    writeSelfUpdateLog(
      `updated: ${currentVersion} -> ${release.version} (${info.mode})${vscodeExtensionUpdated ? ' + vscode-ext' : ''}`
    );

    return {
      checked: true,
      updated: true,
      upToDate: false,
      currentVersion,
      latestVersion: release.version,
      mode: info.mode,
      targetPath: info.targetPath,
      vscodeExtensionUpdated,
    };
  } finally {
    releaseSelfUpdateLock(lockFile);
  }
}

/**
 * Returns a one-time discreet status message when a silent background update
 * recently upgraded this binary, and marks it as notified.
 */
export function consumeSelfUpdateNotice(currentVersion = REPOS_VERSION): string | null {
  try {
    const state = readSelfUpdateState();
    if (!state || state.notified || !state.updatedTo || !state.updatedFrom) return null;
    if (normalizeVersion(state.updatedTo) !== normalizeVersion(currentVersion)) return null;
    writeSelfUpdateState({ ...state, notified: true });
    return `✓ repos actualizado automáticamente (v${state.updatedFrom} → v${state.updatedTo})`;
  } catch {
    return null;
  }
}

function buildSelfUpdateWorkerCommand(): { cmd: string; args: string[] } {
  const scriptArg = process.argv[1];
  const isScriptRun =
    Boolean(scriptArg) &&
    !scriptArg.startsWith('/$bunfs/') &&
    /\.(tsx?|jsx?|mjs|cjs)$/i.test(scriptArg) &&
    fs.existsSync(scriptArg);

  if (isScriptRun) {
    return {
      cmd: process.execPath,
      args: [scriptArg, '__self-update'],
    };
  }
  return {
    cmd: process.execPath,
    args: ['__self-update'],
  };
}

/**
 * Fast, non-blocking (<1ms) hook called on normal CLI startup.
 * If the check interval has elapsed and this is a real installed binary/npm package,
 * spawns a detached silent background worker to check and install updates without
 * blocking or printing anything to the user's terminal.
 */
export function triggerSilentSelfUpdate(): boolean {
  try {
    cleanupOldWindowsBinary();
    if (isAutoUpdateDisabled()) return false;
    const info = detectInstallInfo();
    if (info.mode !== 'binary' && info.mode !== 'npm') return false;
    if (!shouldCheckForUpdate()) return false;
    if (isSelfUpdateRunning()) return false;

    const { cmd, args } = buildSelfUpdateWorkerCommand();
    const child = spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        REPOS_SKIP_SETUP: '1',
        REPOS_NON_INTERACTIVE: '1',
        REPOS_DISABLE_NX_AUTO: '1',
        REPOS_NO_AUTO_UPDATE: '1',
      },
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
