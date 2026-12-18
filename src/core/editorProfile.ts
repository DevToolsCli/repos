import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJsonc, reposDataDir } from './config.ts';
import { IS_WIN, openInEditor } from './exec.ts';
import { WorkspaceContext } from './types.ts';

export const REPOS_DX_EXTENSION_ID = 'devtoolscli.devtoolscli-repos';

const VSCODE_LIKE_EDITORS = new Set([
  'code',
  'code-insiders',
  'codium',
  'cursor',
  'windsurf',
  'antigravity',
  'agy',
]);

const profileSupportCache = new Map<string, boolean>();

export interface LocalInstalledExtension {
  id: string;
  version: string;
  dirPath: string;
  isLocalUnpublished: boolean;
}

export interface KnownEditorProfile {
  editor: string;
  profile: string;
}

export interface ProfileConfigSyncResult {
  profileDir: string | null;
  settingsSynced: boolean;
  settingsKeysApplied: number;
  syncedConfigFiles: string[];
}

export interface OrgProfileSyncResult {
  found: boolean;
  editorAvailable: boolean;
  profileName: string | null;
  profileUsed: boolean;
  recommendations: string[];
  installed: string[];
  installedLocal: string[];
  failed: string[];
  alreadyInstalled: number;
  profileDir: string | null;
  settingsSynced: boolean;
  settingsKeysApplied: number;
  syncedConfigFiles: string[];
}

export function isVsCodeLikeEditor(editorCmd: string): boolean {
  const base = path.basename(editorCmd.trim()).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
  return VSCODE_LIKE_EDITORS.has(base);
}

export function cachedReposVsixPath(): string {
  return path.join(reposDataDir(), 'repos-vscode.vsix');
}

export function cacheReposVsixFile(vsixPath: string): string | null {
  try {
    if (!vsixPath || !fs.existsSync(vsixPath)) return null;
    const dest = cachedReposVsixPath();
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (path.resolve(vsixPath) !== path.resolve(dest)) {
      fs.copyFileSync(vsixPath, dest);
    }
    return dest;
  } catch {
    return null;
  }
}

export function resolveEditorProfileName(
  ctx: WorkspaceContext,
  opts: { profileOverride?: string; noProfile?: boolean } = {}
): string | null {
  if (opts.noProfile) return null;
  if (opts.profileOverride && opts.profileOverride.trim()) return opts.profileOverride.trim();
  if (ctx.config.editorProfile === false) return null;
  if (typeof ctx.config.editorProfile === 'string' && ctx.config.editorProfile.trim()) {
    return ctx.config.editorProfile.trim();
  }
  const org = ctx.config.org?.trim();
  if (org) return org;
  const rootName = ctx.rootName?.trim();
  return rootName || null;
}

export function supportsEditorProfileFlag(editorCmd: string, cwd: string): boolean {
  const key = editorCmd.trim();
  if (!key) return false;
  if (profileSupportCache.has(key)) return profileSupportCache.get(key)!;
  const res = openInEditor(editorCmd, cwd, ['--help']);
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  const supported = res.ok && /--profile\b/i.test(out);
  profileSupportCache.set(key, supported);
  return supported;
}

export function resolveEditorExtensionsDirs(editorCmd: string): string[] {
  if (process.env.REPOS_EDITOR_EXTENSIONS_DIR) {
    return [path.resolve(process.env.REPOS_EDITOR_EXTENSIONS_DIR)];
  }
  const home = os.homedir();
  const base = path.basename(editorCmd.trim()).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
  const map: Record<string, string[]> = {
    code: [path.join(home, '.vscode', 'extensions')],
    'code-insiders': [path.join(home, '.vscode-insiders', 'extensions')],
    codium: [path.join(home, '.vscode-oss', 'extensions')],
    cursor: [path.join(home, '.cursor', 'extensions'), path.join(home, '.vscode', 'extensions')],
    windsurf: [path.join(home, '.windsurf', 'extensions'), path.join(home, '.vscode', 'extensions')],
    antigravity: [path.join(home, '.antigravity', 'extensions'), path.join(home, '.vscode', 'extensions')],
    agy: [path.join(home, '.antigravity', 'extensions'), path.join(home, '.vscode', 'extensions')],
  };
  const candidates = map[base] || [path.join(home, '.vscode', 'extensions')];
  return [...new Set(candidates.filter((d) => fs.existsSync(d)))];
}

export function discoverLocalInstalledExtensions(editorCmd: string): LocalInstalledExtension[] {
  const dirs = resolveEditorExtensionsDirs(editorCmd);
  const byId = new Map<string, LocalInstalledExtension>();

  for (const extRoot of dirs) {
    if (!fs.existsSync(extRoot)) continue;

    // 1. Parse VS Code's official extensions.json manifest if available
    const manifestPath = path.join(extRoot, 'extensions.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (Array.isArray(raw)) {
          for (const item of raw) {
            const id = String(item?.identifier?.id || '').trim();
            if (!id || !/^[\w.-]+$/.test(id)) continue;
            const relLoc = typeof item?.relativeLocation === 'string' ? item.relativeLocation : '';
            const locPath =
              typeof item?.location?.fsPath === 'string' && item.location.fsPath
                ? item.location.fsPath
                : typeof item?.location?.path === 'string' && item.location.path
                  ? item.location.path
                  : relLoc
                    ? path.join(extRoot, relLoc)
                    : '';
            if (!locPath || !fs.existsSync(locPath)) continue;
            const meta = (item?.metadata && typeof item.metadata === 'object' ? item.metadata : {}) as Record<
              string,
              unknown
            >;
            const hasGalleryId =
              Boolean(item?.identifier?.uuid) ||
              Boolean(meta.id) ||
              Boolean(meta.publisherId) ||
              meta.source === 'gallery';
            const isLocalUnpublished =
              id.toLowerCase() === REPOS_DX_EXTENSION_ID ||
              meta.source === 'vsix' ||
              !hasGalleryId;
            const version = String(item?.version || '0.0.0');
            const key = id.toLowerCase();
            if (!byId.has(key)) {
              byId.set(key, {
                id,
                version,
                dirPath: path.resolve(locPath),
                isLocalUnpublished,
              });
            }
          }
        }
      } catch {
        /* fallback to folder scan */
      }
    }

    // 2. Fallback scan for unpacked extension directories not present in extensions.json
    try {
      for (const ent of fs.readdirSync(extRoot, { withFileTypes: true })) {
        if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
        const folderPath = path.join(extRoot, ent.name);
        const pkgPath = path.join(folderPath, 'package.json');
        if (!fs.existsSync(pkgPath)) continue;
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
            publisher?: string;
            name?: string;
            version?: string;
          };
          if (!pkg.publisher || !pkg.name) continue;
          const id = `${pkg.publisher}.${pkg.name}`;
          const key = id.toLowerCase();
          if (!byId.has(key)) {
            byId.set(key, {
              id,
              version: String(pkg.version || '0.0.0'),
              dirPath: path.resolve(folderPath),
              isLocalUnpublished: true,
            });
          }
        } catch {
          /* ignore invalid package.json */
        }
      }
    } catch {
      /* ignore unreadable directory */
    }
  }

  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function escapeXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === '.vsixmanifest') continue;
    const from = path.join(src, ent.name);
    const to = path.join(dest, ent.name);
    if (ent.isDirectory()) {
      copyDirRecursive(from, to);
    } else if (ent.isFile()) {
      fs.copyFileSync(from, to);
    } else if (ent.isSymbolicLink()) {
      try {
        const real = fs.realpathSync(from);
        const st = fs.statSync(real);
        if (st.isDirectory()) copyDirRecursive(real, to);
        else if (st.isFile()) fs.copyFileSync(real, to);
      } catch {
        /* ignore broken symlink */
      }
    }
  }
}

function collectExtensionsInDir(dir: string, out: Set<string>): void {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      collectExtensionsInDir(full, out);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if (ext && /^\.[a-z0-9_-]+$/i.test(ext)) out.add(ext);
    }
  }
}

/**
 * Re-packages an already-installed VS Code extension directory into a spec-compliant
 * `.vsix` file so unpublished/internal extensions can be cleanly installed into a new
 * VS Code `--profile <org>` via the official CLI.
 */
export function packExtensionDirToVsix(extDir: string, outVsixPath: string): boolean {
  const pkgPath = path.join(extDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return false;

  let pkg: {
    name?: string;
    publisher?: string;
    version?: string;
    displayName?: string;
    description?: string;
    icon?: string;
    engines?: { vscode?: string };
  };
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch {
    return false;
  }
  if (!pkg.name || !pkg.publisher) return false;

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-pack-vsix-'));
  try {
    const extTarget = path.join(stageDir, 'extension');
    copyDirRecursive(extDir, extTarget);

    const exts = new Set<string>(['.json', '.js', '.vsixmanifest', '.xml', '.md', '.svg', '.png', '.txt']);
    collectExtensionsInDir(extTarget, exts);
    const mimeMap: Record<string, string> = {
      '.json': 'application/json',
      '.js': 'application/javascript',
      '.cjs': 'application/javascript',
      '.mjs': 'application/javascript',
      '.css': 'text/css',
      '.html': 'text/html',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.md': 'text/markdown',
      '.txt': 'text/plain',
      '.xml': 'text/xml',
      '.vsixmanifest': 'text/xml',
    };
    const defaultTags = [...exts]
      .sort()
      .map((ext) => `  <Default Extension="${escapeXml(ext)}" ContentType="${mimeMap[ext] || 'application/octet-stream'}"/>`)
      .join('\n');

    const contentTypesXml =
      `<?xml version="1.0" encoding="utf-8"?>\n` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n` +
      `${defaultTags}\n` +
      `</Types>\n`;
    fs.writeFileSync(path.join(stageDir, '[Content_Types].xml'), contentTypesXml, 'utf8');

    const hasReadme = fs.existsSync(path.join(extTarget, 'README.md'));
    const iconRel = typeof pkg.icon === 'string' ? pkg.icon.replace(/\\/g, '/').replace(/^\/+/, '') : '';
    const hasIcon = Boolean(iconRel && fs.existsSync(path.join(extTarget, iconRel)));
    const engine = pkg.engines?.vscode || '^1.85.0';
    const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(pkg.name)}" Version="${escapeXml(pkg.version || '0.0.1')}" Publisher="${escapeXml(pkg.publisher)}"/>
    <DisplayName>${escapeXml(pkg.displayName || pkg.name)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(pkg.description || '')}</Description>${
      hasIcon ? `\n    <Icon>extension/${escapeXml(iconRel)}</Icon>` : ''
    }
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(engine)}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>${
      hasReadme
        ? '\n    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>'
        : ''
    }${
      hasIcon
        ? `\n    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${escapeXml(iconRel)}" Addressable="true"/>`
        : ''
    }
  </Assets>
</PackageManifest>
`;
    fs.writeFileSync(path.join(stageDir, 'extension.vsixmanifest'), manifestXml, 'utf8');

    fs.mkdirSync(path.dirname(outVsixPath), { recursive: true });
    if (fs.existsSync(outVsixPath)) fs.unlinkSync(outVsixPath);

    // 1. Try native `zip` (Linux/macOS)
    const zipRes = spawnSync('zip', ['-qr', outVsixPath, '.'], {
      cwd: stageDir,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (zipRes.status === 0 && fs.existsSync(outVsixPath)) return true;

    // 2. Fallback to Python zipfile
    const pyCode = [
      'import os, sys, zipfile',
      'src, dst = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zf:',
      '    for root, _, files in os.walk(src):',
      '        for fn in files:',
      '            full = os.path.join(root, fn)',
      '            zf.write(full, os.path.relpath(full, src))',
    ].join('\n');
    for (const py of ['python3', 'python']) {
      const pyRes = spawnSync(py, ['-c', pyCode, stageDir, outVsixPath], {
        encoding: 'utf8',
        windowsHide: true,
      });
      if (pyRes.status === 0 && fs.existsSync(outVsixPath)) return true;
    }

    // 3. Windows PowerShell Compress-Archive fallback
    if (IS_WIN) {
      const tmpZip = `${outVsixPath}.zip`;
      const psRes = spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Compress-Archive -Path '${stageDir.replace(/'/g, "''")}\\*' -DestinationPath '${tmpZip.replace(/'/g, "''")}' -Force`,
        ],
        { encoding: 'utf8', windowsHide: true }
      );
      if (psRes.status === 0 && fs.existsSync(tmpZip)) {
        fs.renameSync(tmpZip, outVsixPath);
        return true;
      }
    }

    return false;
  } finally {
    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function knownProfilesFilePath(): string {
  return path.join(reposDataDir(), 'editor-profiles.json');
}

export function loadKnownEditorProfiles(): KnownEditorProfile[] {
  try {
    const fp = knownProfilesFilePath();
    if (!fs.existsSync(fp)) return [];
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8')) as { profiles?: unknown[] };
    if (!Array.isArray(raw.profiles)) return [];
    return raw.profiles
      .filter((x): x is KnownEditorProfile => Boolean(x && typeof (x as any).editor === 'string' && typeof (x as any).profile === 'string'))
      .map((x) => ({ editor: x.editor.trim(), profile: x.profile.trim() }))
      .filter((x) => Boolean(x.editor && x.profile));
  } catch {
    return [];
  }
}

export function recordKnownEditorProfile(editor: string, profile: string): void {
  const ed = editor.trim();
  const pr = profile.trim();
  if (!ed || !pr) return;
  try {
    const existing = loadKnownEditorProfiles();
    if (existing.some((x) => x.editor === ed && x.profile === pr)) return;
    existing.push({ editor: ed, profile: pr });
    const fp = knownProfilesFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify({ profiles: existing }, null, 2) + '\n', 'utf8');
  } catch {
    /* ignore */
  }
}

function installLocalExtensionIntoProfile(
  editor: string,
  cwd: string,
  profileArgs: string[],
  local: LocalInstalledExtension,
  tmpRoot: string
): boolean {
  // Prefer cached official repos-vscode.vsix when installing Repos DX
  if (local.id.toLowerCase() === REPOS_DX_EXTENSION_ID) {
    const cached = cachedReposVsixPath();
    if (fs.existsSync(cached)) {
      const r = openInEditor(editor, cwd, [...profileArgs, '--install-extension', cached, '--force']);
      if (r.ok) return true;
    }
  }
  const safeName = local.id.replace(/[^a-z0-9._-]+/gi, '_');
  const tmpVsix = path.join(tmpRoot, `${safeName}.vsix`);
  if (!packExtensionDirToVsix(local.dirPath, tmpVsix)) return false;
  const r = openInEditor(editor, cwd, [...profileArgs, '--install-extension', tmpVsix, '--force']);
  return r.ok;
}

export function resolveEditorUserDataDir(editorCmd: string): string | null {
  if (process.env.REPOS_EDITOR_USER_DIR) {
    return path.resolve(process.env.REPOS_EDITOR_USER_DIR);
  }
  const home = os.homedir();
  const base = path.basename(editorCmd.trim()).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
  const folderNameMap: Record<string, string> = {
    code: 'Code',
    'code-insiders': 'Code - Insiders',
    codium: 'VSCodium',
    cursor: 'Cursor',
    windsurf: 'Windsurf',
    antigravity: 'Antigravity',
    agy: 'Antigravity',
  };
  const appDir = folderNameMap[base] || 'Code';

  let root: string;
  if (IS_WIN) {
    root = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  } else if (process.platform === 'darwin') {
    root = path.join(home, 'Library', 'Application Support');
  } else {
    root = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  }

  const userDir = path.join(root, appDir, 'User');
  return fs.existsSync(userDir) ? userDir : null;
}

export function findEditorProfileDir(editorCmd: string, profileName: string): string | null {
  const userDir = resolveEditorUserDataDir(editorCmd);
  if (!userDir || !profileName.trim()) return null;
  const storagePath = path.join(userDir, 'globalStorage', 'storage.json');
  if (!fs.existsSync(storagePath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(storagePath, 'utf8')) as {
      userDataProfiles?: Array<{ name?: string; location?: string }>;
    };
    const profiles = Array.isArray(raw?.userDataProfiles) ? raw.userDataProfiles : [];
    const wanted = profileName.trim();
    const match =
      profiles.find((p) => typeof p?.name === 'string' && p.name.trim() === wanted) ||
      profiles.find((p) => typeof p?.name === 'string' && p.name.trim().toLowerCase() === wanted.toLowerCase());
    if (!match || typeof match.location !== 'string' || !match.location.trim()) return null;
    const profDir = path.join(userDir, 'profiles', match.location.trim());
    fs.mkdirSync(profDir, { recursive: true });
    return profDir;
  } catch {
    return null;
  }
}

export function hasRootVsCodeConfigFiles(rootDir: string): boolean {
  const vsDir = path.join(rootDir, '.vscode');
  if (!fs.existsSync(vsDir)) return false;
  for (const name of ['settings.json', 'keybindings.json', 'tasks.json', 'snippets']) {
    if (fs.existsSync(path.join(vsDir, name))) return true;
  }
  try {
    return fs.readdirSync(vsDir).some((f) => f.endsWith('.code-snippets'));
  } catch {
    return false;
  }
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function mergeProfileSettings(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...existing };
  for (const [k, v] of Object.entries(incoming)) {
    if (isPlainObj(v) && isPlainObj(out[k])) {
      out[k] = { ...(out[k] as Record<string, unknown>), ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Transfers root repository `.vscode/` configuration (`settings.json`, `keybindings.json`,
 * `tasks.json`, and snippets) into the organization's VS Code profile directory.
 * Merges `settings.json` safely so unrelated personal preferences in the profile are preserved.
 */
export function syncRootVsCodeConfigToProfile(
  ctx: WorkspaceContext,
  editorCmd: string,
  profileName: string
): ProfileConfigSyncResult {
  const vsDir = path.join(ctx.rootDir, '.vscode');
  if (!fs.existsSync(vsDir)) {
    return { profileDir: null, settingsSynced: false, settingsKeysApplied: 0, syncedConfigFiles: [] };
  }

  const profileDir = findEditorProfileDir(editorCmd, profileName);
  if (!profileDir) {
    return { profileDir: null, settingsSynced: false, settingsKeysApplied: 0, syncedConfigFiles: [] };
  }

  const syncedConfigFiles: string[] = [];
  let settingsSynced = false;
  let settingsKeysApplied = 0;

  // 1. Merge `.vscode/settings.json` -> `<profileDir>/settings.json`
  const srcSettings = path.join(vsDir, 'settings.json');
  if (fs.existsSync(srcSettings)) {
    try {
      const incoming = parseJsonc<Record<string, unknown>>(fs.readFileSync(srcSettings, 'utf8'));
      if (isPlainObj(incoming)) {
        const destSettings = path.join(profileDir, 'settings.json');
        let existing: Record<string, unknown> = {};
        if (fs.existsSync(destSettings)) {
          try {
            const parsedDest = parseJsonc<Record<string, unknown>>(fs.readFileSync(destSettings, 'utf8'));
            if (isPlainObj(parsedDest)) existing = parsedDest;
          } catch {
            existing = {};
          }
        }
        const merged = mergeProfileSettings(existing, incoming);
        fs.mkdirSync(profileDir, { recursive: true });
        fs.writeFileSync(destSettings, JSON.stringify(merged, null, 2) + '\n', 'utf8');
        settingsSynced = true;
        settingsKeysApplied = Object.keys(incoming).length;
        syncedConfigFiles.push('settings.json');
      }
    } catch {
      /* ignore invalid JSONC */
    }
  }

  // 2. Copy optional `keybindings.json` and `tasks.json`
  for (const name of ['keybindings.json', 'tasks.json']) {
    const src = path.join(vsDir, name);
    if (fs.existsSync(src)) {
      try {
        fs.copyFileSync(src, path.join(profileDir, name));
        syncedConfigFiles.push(name);
      } catch {
        /* ignore copy error */
      }
    }
  }

  // 3. Copy `.vscode/snippets/*` and root `.vscode/*.code-snippets` -> `<profileDir>/snippets/`
  const destSnippetsDir = path.join(profileDir, 'snippets');
  const srcSnippetsDir = path.join(vsDir, 'snippets');
  if (fs.existsSync(srcSnippetsDir)) {
    try {
      fs.mkdirSync(destSnippetsDir, { recursive: true });
      for (const ent of fs.readdirSync(srcSnippetsDir, { withFileTypes: true })) {
        if (!ent.isFile()) continue;
        fs.copyFileSync(path.join(srcSnippetsDir, ent.name), path.join(destSnippetsDir, ent.name));
        syncedConfigFiles.push(`snippets/${ent.name}`);
      }
    } catch {
      /* ignore */
    }
  }
  try {
    for (const ent of fs.readdirSync(vsDir, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.code-snippets')) continue;
      fs.mkdirSync(destSnippetsDir, { recursive: true });
      fs.copyFileSync(path.join(vsDir, ent.name), path.join(destSnippetsDir, ent.name));
      syncedConfigFiles.push(`snippets/${ent.name}`);
    }
  } catch {
    /* ignore */
  }

  return {
    profileDir,
    settingsSynced,
    settingsKeysApplied,
    syncedConfigFiles,
  };
}

/**
 * Creates/updates the organization editor profile using `.vscode/extensions.json` from
 * the root repository, automatically carries over unpublished/local `.vsix` extensions
 * already installed on the machine, and transfers root `.vscode/` configuration into the profile.
 */
export function syncOrgEditorProfile(
  ctx: WorkspaceContext,
  opts: {
    profileOverride?: string;
    noProfile?: boolean;
    includeLocal?: boolean;
    syncSettings?: boolean;
    onProgress?: (msg: string) => void;
  } = {}
): OrgProfileSyncResult {
  const extJsonPath = path.join(ctx.rootDir, '.vscode', 'extensions.json');
  const hasExtJson = fs.existsSync(extJsonPath);
  let recommendations: string[] = [];
  if (hasExtJson) {
    try {
      const parsed = parseJsonc<{ recommendations?: unknown[] }>(fs.readFileSync(extJsonPath, 'utf8'));
      recommendations = [...new Set((parsed.recommendations || []).map(String).filter((id) => /^[\w.-]+$/.test(id)))];
    } catch {
      recommendations = [];
    }
  }

  const editor = ctx.config.editor;
  const requestedProfile = isVsCodeLikeEditor(editor) ? resolveEditorProfileName(ctx, opts) : null;
  const profileUsed = Boolean(requestedProfile && supportsEditorProfileFlag(editor, ctx.rootDir));
  const profileName = profileUsed ? requestedProfile : null;
  const profileArgs = profileName ? ['--profile', profileName] : [];
  const includeLocal =
    opts.includeLocal !== undefined ? opts.includeLocal : ctx.config.profileIncludeLocalExtensions !== false;
  const syncSettings =
    opts.syncSettings !== undefined ? opts.syncSettings : ctx.config.profileSyncSettings !== false;

  if (!hasExtJson && !profileName) {
    return {
      found: false,
      editorAvailable: true,
      profileName: null,
      profileUsed: false,
      recommendations: [],
      installed: [],
      installedLocal: [],
      failed: [],
      alreadyInstalled: 0,
      profileDir: null,
      settingsSynced: false,
      settingsKeysApplied: 0,
      syncedConfigFiles: [],
    };
  }

  const list = openInEditor(editor, ctx.rootDir, [...profileArgs, '--list-extensions']);
  if (!list.ok) {
    return {
      found: hasExtJson,
      editorAvailable: false,
      profileName,
      profileUsed,
      recommendations,
      installed: [],
      installedLocal: [],
      failed: [],
      alreadyInstalled: 0,
      profileDir: null,
      settingsSynced: false,
      settingsKeysApplied: 0,
      syncedConfigFiles: [],
    };
  }

  const have = new Set(
    list.stdout
      .split(/\r?\n/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  const localExtensions = discoverLocalInstalledExtensions(editor);
  const localById = new Map(localExtensions.map((e) => [e.id.toLowerCase(), e]));

  const installed: string[] = [];
  const installedLocal: string[] = [];
  const failed: string[] = [];
  let alreadyInstalled = 0;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-profile-sync-'));
  try {
    // 1. Install all recommendations from root repo `.vscode/extensions.json`
    const handledIds = new Set<string>();
    for (const id of recommendations) {
      const lower = id.toLowerCase();
      handledIds.add(lower);
      if (have.has(lower)) {
        alreadyInstalled++;
        continue;
      }
      const localMatch = localById.get(lower);
      if (localMatch && localMatch.isLocalUnpublished) {
        opts.onProgress?.(`Empaquetando extensión local ${id} → perfil "${profileName || 'default'}"...`);
        const ok = installLocalExtensionIntoProfile(editor, ctx.rootDir, profileArgs, localMatch, tmpRoot);
        if (ok) {
          installed.push(id);
          installedLocal.push(id);
          have.add(lower);
        } else {
          failed.push(id);
        }
        continue;
      }

      opts.onProgress?.(`Instalando ${id}${profileName ? ` en perfil "${profileName}"` : ''}...`);
      const r = openInEditor(editor, ctx.rootDir, [...profileArgs, '--install-extension', id]);
      if (r.ok) {
        installed.push(id);
        have.add(lower);
      } else if (localMatch) {
        // Fallback: Marketplace install failed (likely unpublished internal extension), install from local copy
        opts.onProgress?.(`Instalando ${id} desde copia local instalada...`);
        const okLocal = installLocalExtensionIntoProfile(editor, ctx.rootDir, profileArgs, localMatch, tmpRoot);
        if (okLocal) {
          installed.push(id);
          installedLocal.push(id);
          have.add(lower);
        } else {
          failed.push(id);
        }
      } else {
        failed.push(id);
      }
    }

    // 2. Automatically carry over unpublished/local extensions already installed on the developer's editor
    if (profileName && includeLocal) {
      for (const local of localExtensions) {
        if (!local.isLocalUnpublished) continue;
        const lower = local.id.toLowerCase();
        if (handledIds.has(lower) || have.has(lower)) continue;
        opts.onProgress?.(`Incluyendo extensión local no publicada ${local.id} en perfil "${profileName}"...`);
        const ok = installLocalExtensionIntoProfile(editor, ctx.rootDir, profileArgs, local, tmpRoot);
        if (ok) {
          installed.push(local.id);
          installedLocal.push(local.id);
          have.add(lower);
        } else {
          failed.push(local.id);
        }
      }

      // Also ensure cached Repos DX VSIX is installed into the org profile even if not in default profile yet
      if (!have.has(REPOS_DX_EXTENSION_ID)) {
        const cached = cachedReposVsixPath();
        if (fs.existsSync(cached)) {
          const r = openInEditor(editor, ctx.rootDir, [...profileArgs, '--install-extension', cached, '--force']);
          if (r.ok) {
            installed.push(REPOS_DX_EXTENSION_ID);
            installedLocal.push(REPOS_DX_EXTENSION_ID);
            have.add(REPOS_DX_EXTENSION_ID);
          }
        }
      }
    }

    if (profileName) {
      recordKnownEditorProfile(editor, profileName);
    }
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  const cfgRes: ProfileConfigSyncResult =
    profileName && syncSettings
      ? syncRootVsCodeConfigToProfile(ctx, editor, profileName)
      : { profileDir: null, settingsSynced: false, settingsKeysApplied: 0, syncedConfigFiles: [] };

  return {
    found: hasExtJson,
    editorAvailable: true,
    profileName,
    profileUsed,
    recommendations,
    installed,
    installedLocal,
    failed,
    alreadyInstalled,
    profileDir: cfgRes.profileDir,
    settingsSynced: cfgRes.settingsSynced,
    settingsKeysApplied: cfgRes.settingsKeysApplied,
    syncedConfigFiles: cfgRes.syncedConfigFiles,
  };
}
