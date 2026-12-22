import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { REPOS_VERSION } from './types.ts';

export const VSCODE_EXTENSION_ID = 'devtoolscli.devtoolscli-repos';
export const VSCODE_VSIX_FILENAME = 'repos-vscode.vsix';
export const VSCODE_PAGES_VSIX_URL =
  'https://devtoolscli.github.io/repos/repos-vscode.vsix';
export const VSCODE_RELEASE_VSIX_URL =
  'https://github.com/DevToolsCli/repos/releases/latest/download/repos-vscode.vsix';

export const CANDIDATE_EDITORS = [
  'code',
  'code-insiders',
  'cursor',
  'windsurf',
  'agy',
  'codium',
] as const;

const EDITOR_CONFIG_FOLDER_MAP: Record<string, string> = {
  code: 'Code',
  'code-insiders': 'Code - Insiders',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  agy: 'Antigravity',
  codium: 'VSCodium',
};

export interface EditorRunResult {
  ok: boolean;
  enoent: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type EditorRunner = (editor: string, args: string[]) => EditorRunResult;

export interface VsCodeProfileInfo {
  name: string;
  location?: string;
}

export interface VsCodeExtensionStatus {
  editor: string;
  profile?: string;
  editorAvailable: boolean;
  extensionId: string;
  bundledVersion: string;
  vsixPath: string | null;
  installed: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
}

export interface VsCodeAutoState {
  editor: string;
  profile?: string;
  extensionId: string;
  installedVersion?: string;
  optedOut?: boolean;
  updatedAt: string;
}

export interface EnsureVsCodeResult {
  action: 'installed' | 'updated' | 'already-installed' | 'skipped' | 'failed';
  editor?: string;
  profile?: string;
  version?: string;
  message?: string;
}

export interface SelectProfileInstallResult {
  ok: boolean;
  cancelled?: boolean;
  editor?: string;
  results: EnsureVsCodeResult[];
  message: string;
}

function normalizeProfile(profile?: string): string | undefined {
  const trimmed = profile?.trim();
  return trimmed ? trimmed : undefined;
}

export function buildProfileArgs(profile?: string): string[] {
  const normalized = normalizeProfile(profile);
  return normalized ? ['--profile', normalized] : [];
}

export function getBundledVersion(): string {
  return REPOS_VERSION.replace(/-dev$/, '');
}

export function getBundledVsixPath(): string | null {
  if (process.env.REPOS_VSIX_PATH && fs.existsSync(process.env.REPOS_VSIX_PATH)) {
    return path.resolve(process.env.REPOS_VSIX_PATH);
  }
  const dataDir = process.env.REPOS_DATA_DIR
    ? path.resolve(process.env.REPOS_DATA_DIR)
    : process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'repos')
      : path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'repos');

  const execDir = path.dirname(process.execPath);
  const candidates = [
    path.resolve(import.meta.dir, '..', '..', 'dist', VSCODE_VSIX_FILENAME),
    path.resolve(import.meta.dir, '..', VSCODE_VSIX_FILENAME),
    path.join(execDir, VSCODE_VSIX_FILENAME),
    path.join(dataDir, VSCODE_VSIX_FILENAME),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function getVsCodeStatePath(): string {
  if (process.env.REPOS_VSCODE_STATE_PATH) {
    return process.env.REPOS_VSCODE_STATE_PATH;
  }
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'repos', 'cache', 'vscode-extension-state.json');
  }
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  return path.join(base, 'repos', 'vscode-extension-state.json');
}

export function readVsCodeState(): VsCodeAutoState | null {
  try {
    const file = getVsCodeStatePath();
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as VsCodeAutoState;
    if (parsed && typeof parsed === 'object') return parsed;
    return null;
  } catch {
    return null;
  }
}

export function writeVsCodeState(state: VsCodeAutoState): void {
  try {
    const file = getVsCodeStatePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  } catch {
    // non-fatal
  }
}

export function defaultRunEditor(editor: string, args: string[]): EditorRunResult {
  const isWin = process.platform === 'win32';
  const bin =
    isWin && !editor.endsWith('.cmd') && !editor.endsWith('.exe') ? `${editor}.cmd` : editor;
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    shell: isWin,
  });
  const errCode = (res.error as NodeJS.ErrnoException | undefined)?.code;
  return {
    ok: res.status === 0,
    enoent: errCode === 'ENOENT',
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    exitCode: res.status ?? 1,
  };
}

export function detectAvailableEditors(runEditor: EditorRunner = defaultRunEditor): string[] {
  const found: string[] = [];
  for (const cmd of CANDIDATE_EDITORS) {
    const res = runEditor(cmd, ['--version']);
    if (res.ok) found.push(cmd);
  }
  return found;
}

export function resolveEditorCommand(
  explicitEditor?: string,
  runEditor: EditorRunner = defaultRunEditor
): string | null {
  const chosen = explicitEditor?.trim() || process.env.REPOS_EDITOR?.trim();
  if (chosen) return chosen;
  const available = detectAvailableEditors(runEditor);
  return available[0] ?? null;
}

export function getEditorStoragePath(
  editor: string,
  options?: {
    platform?: NodeJS.Platform;
    homedir?: string;
    env?: NodeJS.ProcessEnv;
  }
): string | null {
  const env = options?.env ?? process.env;
  if (env.REPOS_STORAGE_PATH) {
    return env.REPOS_STORAGE_PATH;
  }

  const normalized = path
    .basename(editor.trim())
    .toLowerCase()
    .replace(/\.(cmd|exe)$/i, '');
  const folderName = EDITOR_CONFIG_FOLDER_MAP[normalized];
  if (!folderName) return null;

  const platform = options?.platform ?? process.platform;
  const home = options?.homedir ?? os.homedir();

  if (platform === 'win32') {
    const base = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(base, folderName, 'User', 'globalStorage', 'storage.json');
  }
  if (platform === 'darwin') {
    return path.join(
      home,
      'Library',
      'Application Support',
      folderName,
      'User',
      'globalStorage',
      'storage.json'
    );
  }
  const base = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, folderName, 'User', 'globalStorage', 'storage.json');
}

export function listEditorProfiles(options?: {
  editor?: string;
  storagePath?: string;
  platform?: NodeJS.Platform;
  homedir?: string;
  env?: NodeJS.ProcessEnv;
  runEditor?: EditorRunner;
}): VsCodeProfileInfo[] {
  let storagePath = options?.storagePath;
  if (!storagePath) {
    const editor =
      options?.editor?.trim() ||
      resolveEditorCommand(undefined, options?.runEditor ?? defaultRunEditor) ||
      'code';
    storagePath =
      getEditorStoragePath(editor, {
        platform: options?.platform,
        homedir: options?.homedir,
        env: options?.env,
      }) ?? undefined;
  }
  if (!storagePath || !fs.existsSync(storagePath)) return [];

  try {
    const parsed = JSON.parse(fs.readFileSync(storagePath, 'utf8')) as {
      userDataProfiles?: Array<{ name?: unknown; location?: unknown }>;
    };
    if (!Array.isArray(parsed.userDataProfiles)) return [];

    const seen = new Set<string>();
    const profiles: VsCodeProfileInfo[] = [];
    for (const item of parsed.userDataProfiles) {
      if (!item || typeof item !== 'object' || typeof item.name !== 'string') continue;
      const name = item.name.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      profiles.push({
        name,
        ...(typeof item.location === 'string' && item.location.trim()
          ? { location: item.location.trim() }
          : {}),
      });
    }
    return profiles;
  } catch {
    return [];
  }
}

export function getVsCodeExtensionStatus(options?: {
  editor?: string;
  profile?: string;
  runEditor?: EditorRunner;
}): VsCodeExtensionStatus {
  const runEditor = options?.runEditor ?? defaultRunEditor;
  const bundledVersion = getBundledVersion();
  const vsixPath = getBundledVsixPath();
  const resolvedEditor = resolveEditorCommand(options?.editor, runEditor);
  const profile = normalizeProfile(options?.profile);

  if (!resolvedEditor) {
    return {
      editor: options?.editor ?? 'code',
      ...(profile ? { profile } : {}),
      editorAvailable: false,
      extensionId: VSCODE_EXTENSION_ID,
      bundledVersion,
      vsixPath,
      installed: false,
      installedVersion: null,
      updateAvailable: false,
    };
  }

  const res = runEditor(resolvedEditor, [
    ...buildProfileArgs(profile),
    '--list-extensions',
    '--show-versions',
  ]);
  if (res.enoent || !res.ok) {
    return {
      editor: resolvedEditor,
      ...(profile ? { profile } : {}),
      editorAvailable: false,
      extensionId: VSCODE_EXTENSION_ID,
      bundledVersion,
      vsixPath,
      installed: false,
      installedVersion: null,
      updateAvailable: false,
    };
  }

  const lines = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const prefix = `${VSCODE_EXTENSION_ID.toLowerCase()}@`;
  const match = lines.find((line) => line.toLowerCase().startsWith(prefix));
  const installedVersion = match ? match.slice(prefix.length) : null;
  const installed = Boolean(installedVersion);

  return {
    editor: resolvedEditor,
    ...(profile ? { profile } : {}),
    editorAvailable: true,
    extensionId: VSCODE_EXTENSION_ID,
    bundledVersion,
    vsixPath,
    installed,
    installedVersion,
    updateAvailable: installed && installedVersion !== bundledVersion,
  };
}

async function fetchValidVsix(url: string, destPath: string, timeoutMs = 10000): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      throw new Error('El archivo descargado no parece un .vsix válido.');
    }
    fs.writeFileSync(destPath, buf);
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadRemoteVsix(destPath: string): Promise<void> {
  const ts = Math.floor(Date.now() / 1000);
  try {
    await fetchValidVsix(`${VSCODE_PAGES_VSIX_URL}?t=${ts}`, destPath);
  } catch {
    await fetchValidVsix(VSCODE_RELEASE_VSIX_URL, destPath);
  }
}

export async function installVsCodeExtension(options?: {
  editor?: string;
  profile?: string;
  vsixPath?: string;
  remote?: boolean;
  runEditor?: EditorRunner;
}): Promise<EnsureVsCodeResult> {
  const runEditor = options?.runEditor ?? defaultRunEditor;
  const bundledVersion = getBundledVersion();
  const profile = normalizeProfile(options?.profile);

  const status = getVsCodeExtensionStatus({ editor: options?.editor, profile, runEditor });
  if (!status.editorAvailable) {
    return {
      action: 'failed',
      editor: status.editor,
      ...(profile ? { profile } : {}),
      message: `No se detectó ningún editor compatible (${CANDIDATE_EDITORS.join(', ')}).`,
    };
  }

  let tempDir: string | null = null;
  let vsixPath = options?.remote ? null : (options?.vsixPath ?? getBundledVsixPath());

  try {
    if (!vsixPath || !fs.existsSync(vsixPath)) {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-vsix-'));
      vsixPath = path.join(tempDir, VSCODE_VSIX_FILENAME);
      try {
        await downloadRemoteVsix(vsixPath);
      } catch (err) {
        return {
          action: 'failed',
          editor: status.editor,
          ...(profile ? { profile } : {}),
          message: `No se encontró ${VSCODE_VSIX_FILENAME} local y falló la descarga remota: ${(err as Error).message}`,
        };
      }
    }

    const res = runEditor(status.editor, [
      ...buildProfileArgs(profile),
      '--install-extension',
      vsixPath,
      '--force',
    ]);
    if (!res.ok) {
      return {
        action: 'failed',
        editor: status.editor,
        ...(profile ? { profile } : {}),
        message: res.stderr || res.stdout || `Error instalando extensión (código ${res.exitCode}).`,
      };
    }

    writeVsCodeState({
      editor: status.editor,
      ...(profile ? { profile } : {}),
      extensionId: VSCODE_EXTENSION_ID,
      installedVersion: bundledVersion,
      optedOut: false,
      updatedAt: new Date().toISOString(),
    });

    const action = status.installed ? 'updated' : 'installed';
    const profileSuffix = profile ? ` (perfil "${profile}")` : '';
    return {
      action,
      editor: status.editor,
      ...(profile ? { profile } : {}),
      version: bundledVersion,
      message:
        action === 'updated'
          ? `Extensión ${VSCODE_EXTENSION_ID} actualizada a v${bundledVersion} en ${status.editor}${profileSuffix}.`
          : `Extensión ${VSCODE_EXTENSION_ID}@${bundledVersion} instalada en ${status.editor}${profileSuffix}.`,
    };
  } finally {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

export function uninstallVsCodeExtension(options?: {
  editor?: string;
  profile?: string;
  runEditor?: EditorRunner;
}): { ok: boolean; editor: string; profile?: string; message: string } {
  const runEditor = options?.runEditor ?? defaultRunEditor;
  const profile = normalizeProfile(options?.profile);
  const status = getVsCodeExtensionStatus({ editor: options?.editor, profile, runEditor });

  if (!status.editorAvailable) {
    return {
      ok: false,
      editor: status.editor,
      ...(profile ? { profile } : {}),
      message: `No se detectó ningún editor compatible (${CANDIDATE_EDITORS.join(', ')}).`,
    };
  }

  const res = runEditor(status.editor, [
    ...buildProfileArgs(profile),
    '--uninstall-extension',
    VSCODE_EXTENSION_ID,
  ]);
  writeVsCodeState({
    editor: status.editor,
    ...(profile ? { profile } : {}),
    extensionId: VSCODE_EXTENSION_ID,
    optedOut: true,
    updatedAt: new Date().toISOString(),
  });

  if (!res.ok) {
    return {
      ok: false,
      editor: status.editor,
      ...(profile ? { profile } : {}),
      message:
        res.stderr || res.stdout || 'La extensión no estaba instalada o no pudo desinstalarse.',
    };
  }

  const profileSuffix = profile ? ` (perfil "${profile}")` : '';
  return {
    ok: true,
    editor: status.editor,
    ...(profile ? { profile } : {}),
    message: `Extensión ${VSCODE_EXTENSION_ID} desinstalada de ${status.editor}${profileSuffix} (auto-instalación desactivada).`,
  };
}

export async function selectAndInstallVsCodeExtension(options?: {
  editor?: string;
  vsixPath?: string;
  remote?: boolean;
  storagePath?: string;
  runEditor?: EditorRunner;
  prompt?: (question: string) => Promise<string>;
  output?: (line: string) => void;
  isTTY?: boolean;
}): Promise<SelectProfileInstallResult> {
  const runEditor = options?.runEditor ?? defaultRunEditor;
  const output = options?.output ?? ((line: string) => console.log(line));
  const isTTY = options?.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  if (!options?.prompt && !isTTY) {
    return {
      ok: false,
      results: [],
      message:
        'La selección interactiva requiere una terminal TTY. Usa repos --install-vscode --profile "<nombre>" en entornos no interactivos.',
    };
  }

  let selectedEditor = options?.editor?.trim() || null;
  let availableEditors: string[] = [];

  if (!selectedEditor) {
    availableEditors = detectAvailableEditors(runEditor);
    if (availableEditors.length === 0) {
      return {
        ok: false,
        results: [],
        message: `No se detectó ningún editor compatible (${CANDIDATE_EDITORS.join(', ')}).`,
      };
    }
    if (availableEditors.length === 1) {
      selectedEditor = availableEditors[0];
    }
  }

  const rl = options?.prompt
    ? null
    : readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = options?.prompt ?? ((question: string) => rl!.question(question));

  try {
    if (!selectedEditor && availableEditors.length > 1) {
      output('\nEditores detectados:');
      availableEditors.forEach((ed, idx) => {
        output(`  ${idx + 1}. ${ed}`);
      });
      const edAnswer = (
        await ask(`\nSelecciona el editor [1-${availableEditors.length}] (Enter = ${availableEditors[0]}): `)
      ).trim();

      if (!edAnswer) {
        selectedEditor = availableEditors[0];
      } else if (/^\d+$/.test(edAnswer)) {
        const idx = Number(edAnswer) - 1;
        if (idx < 0 || idx >= availableEditors.length) {
          return { ok: false, results: [], message: `Opción de editor inválida: "${edAnswer}".` };
        }
        selectedEditor = availableEditors[idx];
      } else {
        selectedEditor = edAnswer;
      }
    }

    const editor = selectedEditor!;
    const profiles = listEditorProfiles({
      editor,
      storagePath: options?.storagePath,
      runEditor,
    });

    output(`\nEditor detectado: ${editor}`);
    if (profiles.length > 0) {
      output('Perfiles detectados:');
    } else {
      output('No se detectaron perfiles personalizados (puedes elegir Default o escribir uno manualmente):');
    }

    const menuItems: Array<{
      label: string;
      kind: 'default' | 'profile' | 'all' | 'custom';
      profileName?: string;
    }> = [
      { label: 'Default (perfil predeterminado)', kind: 'default' },
      ...profiles.map((p) => ({ label: p.name, kind: 'profile' as const, profileName: p.name })),
    ];

    if (profiles.length > 0) {
      menuItems.push({
        label: `Todos los perfiles (Default + ${profiles.length} personalizado${profiles.length === 1 ? '' : 's'})`,
        kind: 'all',
      });
    }
    menuItems.push({
      label: 'Escribir otro nombre de perfil manualmente...',
      kind: 'custom',
    });

    menuItems.forEach((item, idx) => {
      output(`  ${idx + 1}. ${item.label}`);
    });

    const rawAnswer = (
      await ask(`\n¿En qué perfil deseas instalar la extensión? [1-${menuItems.length}] (Enter = 1, "q" para cancelar): `)
    ).trim();

    if (/^(q|quit|cancel|salir)$/i.test(rawAnswer)) {
      return {
        ok: false,
        cancelled: true,
        editor,
        results: [],
        message: 'Instalación cancelada por el usuario.',
      };
    }

    let targets: Array<string | undefined> = [];

    if (!rawAnswer || /^default$/i.test(rawAnswer)) {
      targets = [undefined];
    } else if (/^\d+$/.test(rawAnswer)) {
      const idx = Number(rawAnswer) - 1;
      const chosen = menuItems[idx];
      if (!chosen) {
        return {
          ok: false,
          editor,
          results: [],
          message: `Opción inválida: "${rawAnswer}". Debe estar entre 1 y ${menuItems.length}.`,
        };
      }
      if (chosen.kind === 'default') {
        targets = [undefined];
      } else if (chosen.kind === 'profile') {
        targets = [chosen.profileName];
      } else if (chosen.kind === 'all') {
        targets = [undefined, ...profiles.map((p) => p.name)];
      } else {
        const manualName = (await ask('Escribe el nombre exacto del perfil de VS Code: ')).trim();
        if (!manualName) {
          return {
            ok: false,
            cancelled: true,
            editor,
            results: [],
            message: 'No se ingresó ningún nombre de perfil. Operación cancelada.',
          };
        }
        targets = [manualName];
      }
    } else {
      const matched = profiles.find((p) => p.name.toLowerCase() === rawAnswer.toLowerCase());
      targets = [matched ? matched.name : rawAnswer];
    }

    const results: EnsureVsCodeResult[] = [];
    for (const targetProfile of targets) {
      const res = await installVsCodeExtension({
        editor,
        profile: targetProfile,
        vsixPath: options?.vsixPath,
        remote: options?.remote,
        runEditor,
      });
      results.push(res);
    }

    const failures = results.filter((r) => r.action === 'failed');
    if (failures.length > 0) {
      return {
        ok: false,
        editor,
        results,
        message: failures.map((f) => f.message ?? 'Error al instalar la extensión.').join(' | '),
      };
    }

    return {
      ok: true,
      editor,
      results,
      message:
        results.length === 1
          ? (results[0].message ?? `Extensión instalada en ${editor}.`)
          : `Extensión instalada en ${results.length} perfiles de ${editor}.`,
    };
  } finally {
    rl?.close();
  }
}
