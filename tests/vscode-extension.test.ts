import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VSCODE_EXTENSION_ID,
  getBundledVersion,
  getEditorStoragePath,
  getVsCodeExtensionStatus,
  installVsCodeExtension,
  listEditorProfiles,
  selectAndInstallVsCodeExtension,
  uninstallVsCodeExtension,
  type EditorRunner,
} from '../src/core/vscode.ts';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const tmpDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-vscode-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('VS Code extension packaging, icon, profiles, and standalone installers', () => {
  test('dist/ and docs/ repos-vscode.vsix exist with valid ZIP header and packaged PNG icon', () => {
    const iconPath = path.join(REPO_ROOT, 'vscode-extension', 'media', 'icon.png');
    expect(fs.existsSync(iconPath)).toBe(true);
    const iconBuf = fs.readFileSync(iconPath);
    expect(Array.from(iconBuf.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    for (const rel of ['dist/repos-vscode.vsix', 'docs/repos-vscode.vsix']) {
      const vsixPath = path.join(REPO_ROOT, rel);
      expect(fs.existsSync(vsixPath)).toBe(true);
      const buf = fs.readFileSync(vsixPath);
      expect(buf.readUInt32LE(0)).toBe(0x04034b50);
      expect(buf.length).toBeGreaterThan(2000);
      expect(buf.includes(Buffer.from('extension/media/icon.png', 'utf8'))).toBe(true);
    }
  });

  test('passes --profile to editor CLI for install, status, and uninstall', async () => {
    const dir = createTempDir();
    const statePath = path.join(dir, 'state.json');
    const prevState = process.env.REPOS_VSCODE_STATE_PATH;
    process.env.REPOS_VSCODE_STATE_PATH = statePath;

    try {
      const calls: Array<[string, ...string[]]> = [];
      const installedByProfile = new Map<string, string>();
      const mockRunEditor: EditorRunner = (editor, args) => {
        calls.push([editor, ...args]);
        if (editor !== 'code') {
          return { ok: false, enoent: true, stdout: '', stderr: '', exitCode: 127 };
        }
        if (args[0] === '--version') {
          return { ok: true, enoent: false, stdout: '1.99.0', stderr: '', exitCode: 0 };
        }
        const profileIdx = args.indexOf('--profile');
        const profileKey = profileIdx >= 0 ? args[profileIdx + 1] : '__default__';
        if (args.includes('--list-extensions')) {
          const ver = installedByProfile.get(profileKey);
          return {
            ok: true,
            enoent: false,
            stdout: ver ? `${VSCODE_EXTENSION_ID}@${ver}\n` : '',
            stderr: '',
            exitCode: 0,
          };
        }
        if (args.includes('--install-extension')) {
          installedByProfile.set(profileKey, getBundledVersion());
          return { ok: true, enoent: false, stdout: 'installed', stderr: '', exitCode: 0 };
        }
        if (args.includes('--uninstall-extension')) {
          installedByProfile.delete(profileKey);
          return { ok: true, enoent: false, stdout: 'uninstalled', stderr: '', exitCode: 0 };
        }
        return { ok: false, enoent: false, stdout: '', stderr: '', exitCode: 1 };
      };

      const vsixPath = path.join(REPO_ROOT, 'dist', 'repos-vscode.vsix');
      const installRes = await installVsCodeExtension({
        editor: 'code',
        profile: 'navi-flotip',
        vsixPath,
        runEditor: mockRunEditor,
      });
      expect(installRes.action).toBe('installed');
      expect(installRes.profile).toBe('navi-flotip');
      expect(
        calls.some(
          (c) =>
            c[0] === 'code' &&
            c[1] === '--profile' &&
            c[2] === 'navi-flotip' &&
            c[3] === '--install-extension'
        )
      ).toBe(true);

      const stProfile = getVsCodeExtensionStatus({
        editor: 'code',
        profile: 'navi-flotip',
        runEditor: mockRunEditor,
      });
      expect(stProfile.installed).toBe(true);
      expect(stProfile.profile).toBe('navi-flotip');

      const stDefault = getVsCodeExtensionStatus({
        editor: 'code',
        runEditor: mockRunEditor,
      });
      expect(stDefault.installed).toBe(false);

      const uninstRes = uninstallVsCodeExtension({
        editor: 'code',
        profile: 'navi-flotip',
        runEditor: mockRunEditor,
      });
      expect(uninstRes.ok).toBe(true);
      expect(
        calls.some(
          (c) =>
            c[0] === 'code' &&
            c[1] === '--profile' &&
            c[2] === 'navi-flotip' &&
            c[3] === '--uninstall-extension'
        )
      ).toBe(true);
    } finally {
      if (prevState === undefined) delete process.env.REPOS_VSCODE_STATE_PATH;
      else process.env.REPOS_VSCODE_STATE_PATH = prevState;
    }
  });

  test('listEditorProfiles deduplicates storage.json and selectAndInstallVsCodeExtension covers single, all, manual, and cancel', async () => {
    const dir = createTempDir();
    const statePath = path.join(dir, 'state.json');
    const storagePath = path.join(dir, 'storage.json');
    const prevState = process.env.REPOS_VSCODE_STATE_PATH;
    process.env.REPOS_VSCODE_STATE_PATH = statePath;

    try {
      fs.writeFileSync(
        storagePath,
        JSON.stringify({
          userDataProfiles: [
            { location: 'aaa', name: 'navi-flotip' },
            { location: 'bbb', name: 'DevToolsCli' },
            { location: 'dup', name: 'NAVI-FLOTIP' },
          ],
        }),
        'utf8'
      );

      expect(listEditorProfiles({ storagePath }).map((p) => p.name)).toEqual([
        'navi-flotip',
        'DevToolsCli',
      ]);
      expect(
        getEditorStoragePath('code', {
          platform: 'win32',
          homedir: 'C:\\Users\\dev',
          env: { APPDATA: 'C:\\Users\\dev\\AppData\\Roaming' },
        })
      ).toContain('Code');
      expect(
        getEditorStoragePath('cursor', { platform: 'darwin', homedir: '/Users/dev', env: {} })
      ).toContain('Library/Application Support/Cursor');

      const installCalls: Array<[string, ...string[]]> = [];
      const mockRunEditor: EditorRunner = (editor, args) => {
        if (editor !== 'code') {
          return { ok: false, enoent: true, stdout: '', stderr: '', exitCode: 127 };
        }
        if (args[0] === '--version') {
          return { ok: true, enoent: false, stdout: '1.99.0', stderr: '', exitCode: 0 };
        }
        if (args.includes('--list-extensions')) {
          return { ok: true, enoent: false, stdout: '', stderr: '', exitCode: 0 };
        }
        if (args.includes('--install-extension')) {
          installCalls.push([editor, ...args]);
          return { ok: true, enoent: false, stdout: 'installed', stderr: '', exitCode: 0 };
        }
        return { ok: false, enoent: false, stdout: '', stderr: '', exitCode: 1 };
      };

      const vsixPath = path.join(REPO_ROOT, 'dist', 'repos-vscode.vsix');

      const single = await selectAndInstallVsCodeExtension({
        storagePath,
        vsixPath,
        runEditor: mockRunEditor,
        prompt: async () => '2',
        output: () => {},
      });
      expect(single.ok).toBe(true);
      expect(single.results).toHaveLength(1);
      expect(single.results[0].profile).toBe('navi-flotip');

      installCalls.length = 0;
      const all = await selectAndInstallVsCodeExtension({
        storagePath,
        vsixPath,
        runEditor: mockRunEditor,
        prompt: async () => '4',
        output: () => {},
      });
      expect(all.ok).toBe(true);
      expect(all.results).toHaveLength(3);
      expect(installCalls).toHaveLength(3);
      expect(installCalls.some((c) => c[1] === '--install-extension')).toBe(true);
      expect(installCalls.some((c) => c[1] === '--profile' && c[2] === 'navi-flotip')).toBe(true);
      expect(installCalls.some((c) => c[1] === '--profile' && c[2] === 'DevToolsCli')).toBe(true);

      const answers = ['5', 'perfil-manual'];
      const manual = await selectAndInstallVsCodeExtension({
        storagePath,
        vsixPath,
        runEditor: mockRunEditor,
        prompt: async () => answers.shift() ?? '',
        output: () => {},
      });
      expect(manual.ok).toBe(true);
      expect(manual.results[0].profile).toBe('perfil-manual');

      const cancelled = await selectAndInstallVsCodeExtension({
        storagePath,
        vsixPath,
        runEditor: mockRunEditor,
        prompt: async () => 'q',
        output: () => {},
      });
      expect(cancelled.ok).toBe(false);
      expect(cancelled.cancelled).toBe(true);
    } finally {
      if (prevState === undefined) delete process.env.REPOS_VSCODE_STATE_PATH;
      else process.env.REPOS_VSCODE_STATE_PATH = prevState;
    }
  });

  test('install-vscode.ps1 has UTF-8 BOM, aliases -Profile, and avoids irm | iex; install-vscode.sh passes bash -n and E2E profile selection', () => {
    const ps1Path = path.join(REPO_ROOT, 'docs', 'install-vscode.ps1');
    const shPath = path.join(REPO_ROOT, 'docs', 'install-vscode.sh');
    const vsixPath = path.join(REPO_ROOT, 'docs', 'repos-vscode.vsix');

    const ps1Buf = fs.readFileSync(ps1Path);
    expect(Array.from(ps1Buf.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const ps1 = ps1Buf.toString('utf8');
    expect(ps1).toContain("[Alias('Profile')]");
    expect(ps1).toContain('[string]$EditorProfile');
    expect(ps1).not.toMatch(/irm\s+.*\|\s*iex/i);

    if (process.platform === 'win32') return;

    const syntax = Bun.spawnSync(['bash', '-n', shPath]);
    expect(syntax.exitCode).toBe(0);

    const dir = createTempDir();
    const binDir = path.join(dir, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const logFile = path.join(dir, 'editor-calls.log');
    const fakeCode = path.join(binDir, 'code');
    fs.writeFileSync(fakeCode, `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${logFile}"\nexit 0\n`, 'utf8');
    fs.chmodSync(fakeCode, 0o755);

    const storagePath = path.join(dir, 'storage.json');
    fs.writeFileSync(
      storagePath,
      JSON.stringify({
        userDataProfiles: [
          { location: 'aaa', name: 'navi-flotip' },
          { location: 'bbb', name: 'DevToolsCli' },
        ],
      }),
      'utf8'
    );

    const baseEnv: Record<string, string> = {
      ...(process.env as Record<string, string>),
      PATH: `${binDir}:${process.env.PATH ?? ''}`,
      REPOS_EDITOR: 'code',
      REPOS_STORAGE_PATH: storagePath,
      REPOS_VSIX_PATH: vsixPath,
      REPOS_PROMPT_STDIN: '1',
      CI: '',
    };

    const pickOne = Bun.spawnSync(['bash', shPath], { stdin: Buffer.from('2\n'), env: baseEnv });
    expect(pickOne.exitCode).toBe(0);
    const calls1 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls1).toHaveLength(1);
    expect(calls1[0]).toMatch(/^--profile navi-flotip --install-extension .+ --force$/);

    fs.writeFileSync(logFile, '', 'utf8');
    const pickAll = Bun.spawnSync(['bash', shPath], { stdin: Buffer.from('4\n'), env: baseEnv });
    expect(pickAll.exitCode).toBe(0);
    const calls2 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls2).toHaveLength(3);
    expect(calls2[0]).toMatch(/^--install-extension .+ --force$/);
    expect(calls2[1]).toMatch(/^--profile navi-flotip --install-extension .+ --force$/);
    expect(calls2[2]).toMatch(/^--profile DevToolsCli --install-extension .+ --force$/);

    fs.writeFileSync(logFile, '', 'utf8');
    const pickManual = Bun.spawnSync(['bash', shPath], {
      stdin: Buffer.from('5\nperfil-manual\n'),
      env: baseEnv,
    });
    expect(pickManual.exitCode).toBe(0);
    const calls3 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls3).toHaveLength(1);
    expect(calls3[0]).toMatch(/^--profile perfil-manual --install-extension .+ --force$/);

    fs.writeFileSync(logFile, '', 'utf8');
    const cancelled = Bun.spawnSync(['bash', shPath], { stdin: Buffer.from('q\n'), env: baseEnv });
    expect(cancelled.exitCode).toBe(0);
    expect(fs.readFileSync(logFile, 'utf8').trim()).toBe('');
  });
});
