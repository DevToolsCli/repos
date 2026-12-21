import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getFocusPins,
  isSensitiveFile,
  listChildDirectories,
  parseCommitMessage,
  toggleFocusPin,
} from '../src/core/branch.ts';
import { parseOrgFromRemoteUrl, resolveWorkspaceContext } from '../src/core/config.ts';
import {
  clearAutoUpdatePreference,
  compareSemver,
  consumeSelfUpdateNotice,
  detectInstallInfo,
  getAutoUpdatePreference,
  hasAutoUpdatePreference,
  isAutoUpdateDisabled,
  isAutoUpdateEnabled,
  isNewerVersion,
  runSelfUpdate,
  setAutoUpdateEnabled,
  shouldCheckForUpdate,
  toggleAutoUpdateEnabled,
  validateBinaryHeader,
  validateVsixHeader,
} from '../src/core/selfUpdate.ts';
import {
  analyzeFileDiff,
  buildGitHubSuggestionBlock,
  classifyCommitFiles,
  detectInfrastructure,
  findBrokenReferencesForFile,
  highlightCodeLine,
} from '../vscode-extension/src/diffAnalyzer.ts';
import {
  buildCircuitGraphLayout,
  buildCircuitTracePath,
} from '../vscode-extension/src/circuitGraph.ts';
import { loadPrCache, markPrReadyIfDraft, resolveBranchPr, savePrCacheEntry } from '../src/core/prs.ts';
import { runNpmScripts } from '../src/core/auto.ts';
import { acquireNxLock, isNxInstallRunning, releaseNxLock, withNxInstallLock } from '../src/core/nxLock.ts';
import { listBranchFolders, parseCopyCliArgs } from '../src/core/copy.ts';
import {
  deleteStaleBranches,
  scanStaleBranchesInRepoAsync,
} from '../src/core/staleBranches.ts';
import { buildActionCategories, navigateDashboardHorizontal } from '../src/ui/views/RepoDashboard.tsx';

const ROOT_DIR = path.resolve(import.meta.dir, '..');
const BIN_PATH = path.join(ROOT_DIR, 'dist', process.platform === 'win32' ? 'repos.exe' : 'repos');

let tmpBase = '';

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, REPOS_DATA_DIR: path.join(tmpBase, 'repos-data'), ...env },
  });
}

function runRepos(args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  return run(BIN_PATH, args, cwd, env);
}

function initBareAndClone(baseDir: string, name: string, org = 'acme-org') {
  const bare = path.join(baseDir, `${name}.git`);
  const work = path.join(baseDir, name);
  fs.mkdirSync(bare, { recursive: true });
  run('git', ['init', '--bare', '-b', 'main'], bare);
  fs.mkdirSync(work, { recursive: true });
  run('git', ['init', '-b', 'main'], work);
  run('git', ['config', 'user.name', 'Test Dev'], work);
  run('git', ['config', 'user.email', 'dev@acme.test'], work);
  run('git', ['remote', 'add', 'origin', bare], work);
  fs.writeFileSync(path.join(work, 'README.md'), `# ${name}\n`);
  run('git', ['add', '-A'], work);
  run('git', ['commit', '-m', 'chore/init'], work);
  run('git', ['push', '-u', 'origin', 'main'], work);
  return { bare, work, org };
}

beforeAll(() => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-test-'));
});

afterAll(() => {
  if (tmpBase && fs.existsSync(tmpBase)) {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

describe('core utilities', () => {
  test('parseOrgFromRemoteUrl handles SSH and HTTPS URLs', () => {
    expect(parseOrgFromRemoteUrl('git@github.com:navi-flotip/frontend-web.git')).toBe('navi-flotip');
    expect(parseOrgFromRemoteUrl('https://github.com/my-org/api-auth.git')).toBe('my-org');
    expect(parseOrgFromRemoteUrl('https://github.com/my-org/api-auth')).toBe('my-org');
  });

  test('isSensitiveFile blocks secrets and allows example templates', () => {
    expect(isSensitiveFile('.env')).toBe(true);
    expect(isSensitiveFile('config/.env.production')).toBe(true);
    expect(isSensitiveFile('certs/server.pem')).toBe(true);
    expect(isSensitiveFile('.env.example')).toBe(false);
    expect(isSensitiveFile('src/index.ts')).toBe(false);
  });

  test('parseCommitMessage normalizes separator and detects missing parts', () => {
    const ctx = resolveWorkspaceContext({ cwd: tmpBase, orgOverride: 'test-org' });
    expect(parseCommitMessage(ctx, 'feat: add filter')).toEqual({
      kind: 'ok',
      message: 'feat/add filter',
      normalized: true,
    });
    expect(parseCommitMessage(ctx, 'fix/bug')).toEqual({
      kind: 'ok',
      message: 'fix/bug',
      normalized: false,
    });
    expect(parseCommitMessage(ctx, 'feat/')).toEqual({
      kind: 'missing_description',
      type: 'feat',
      prefix: 'feat/',
    });
    expect(parseCommitMessage(ctx, 'sin tipo')).toEqual({
      kind: 'missing_type',
      rawText: 'sin tipo',
    });
  });

  test('buildActionCategories divides Actions into sync, update, config and optional repo tabs without losing actions', () => {
    const baseCtx = resolveWorkspaceContext({ cwd: tmpBase, orgOverride: 'test-org' });
    const withoutRepo = buildActionCategories({ ...baseCtx, repoDir: null, repoName: null });
    expect(withoutRepo.map((c) => c.id)).toEqual(['sync', 'update', 'config']);
    const flatWithout = withoutRepo.flatMap((c) => c.items.map((i) => i.id));
    expect(new Set(flatWithout).size).toBe(flatWithout.length);
    expect(flatWithout.sort()).toEqual([
      'auto-update',
      'clean',
      'config',
      'copy',
      'docs',
      'ext',
      'init',
      'linear',
      'open',
      'prune-branches',
      'refresh',
      'select',
      'sync',
      'sync-all',
      'update',
      'upgrade',
    ]);

    const updateTabOff = buildActionCategories(
      { ...baseCtx, repoDir: null, repoName: null },
      { autoUpdateEnabled: false, autoUpdateDisabledByEnv: false }
    ).find((c) => c.id === 'update')!;
    const autoOff = updateTabOff.items.find((i) => i.id === 'auto-update')!;
    expect(autoOff.label).toContain('[OFF]');
    expect(autoOff.note).toContain('activar');

    const updateTabOn = buildActionCategories(
      { ...baseCtx, repoDir: null, repoName: null },
      { autoUpdateEnabled: true, autoUpdateDisabledByEnv: false }
    ).find((c) => c.id === 'update')!;
    const autoOn = updateTabOn.items.find((i) => i.id === 'auto-update')!;
    expect(autoOn.label).toContain('[ON]');
    expect(autoOn.note).toContain('desactivar');

    const withRepo = buildActionCategories({ ...baseCtx, repoDir: '/tmp/frontend-web', repoName: 'frontend-web' });
    expect(withRepo.map((c) => c.id)).toEqual(['sync', 'update', 'config', 'repo']);
    const repoTab = withRepo.find((c) => c.id === 'repo')!;
    expect(repoTab.items.map((i) => i.id)).toEqual(['sub:branch', 'sub:focus', 'sub:pr', 'sub:pr-br', 'sub:doctor']);
  });

  test('navigateDashboardHorizontal cycles smoothly across main tabs and action category sub-tabs', () => {
    // Forward loop with 4 categories
    let state = navigateDashboardHorizontal('view', 0, 4, 'next');
    expect(state).toEqual({ tab: 'download', actCatIdx: 0 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 4, 'next');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 0 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 4, 'next');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 1 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 4, 'next');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 2 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 4, 'next');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 3 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 4, 'next');
    expect(state).toEqual({ tab: 'view', actCatIdx: 0 });

    // Backward loop with 3 categories
    state = navigateDashboardHorizontal('view', 0, 3, 'prev');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 2 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 3, 'prev');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 1 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 3, 'prev');
    expect(state).toEqual({ tab: 'actions', actCatIdx: 0 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 3, 'prev');
    expect(state).toEqual({ tab: 'download', actCatIdx: 0 });
    state = navigateDashboardHorizontal(state.tab, state.actCatIdx, 3, 'prev');
    expect(state).toEqual({ tab: 'view', actCatIdx: 0 });
  });

  test('self-update semver, binary header validation, and install mode detection work accurately', () => {
    expect(compareSemver('v2.2.0', '2.1.0')).toBe(1);
    expect(compareSemver('2.1.0', '2.1.0-dev')).toBe(1);
    expect(compareSemver('2.1.0', 'v2.1.0')).toBe(0);
    expect(compareSemver('2.0.9', '2.1.0')).toBe(-1);
    expect(isNewerVersion('v2.1.1', '2.1.0')).toBe(true);
    expect(isNewerVersion('v2.1.0', '2.1.0')).toBe(false);

    const fakeElf = new Uint8Array(2048);
    fakeElf.set([0x7f, 0x45, 0x4c, 0x46]);
    expect(validateBinaryHeader(fakeElf, 'linux')).toBe(true);
    expect(validateBinaryHeader(fakeElf, 'win32')).toBe(false);

    const fakePe = new Uint8Array(2048);
    fakePe.set([0x4d, 0x5a]);
    expect(validateBinaryHeader(fakePe, 'win32')).toBe(true);
    expect(validateBinaryHeader(fakePe, 'linux')).toBe(false);

    const htmlErr = new TextEncoder().encode('<html>404 Not Found</html>'.repeat(60));
    expect(validateBinaryHeader(htmlErr, 'linux')).toBe(false);

    // Local dist binary inside source repo must be detected as dev checkout
    const devInfo = detectInstallInfo({
      execPath: BIN_PATH,
      scriptArg: '/$bunfs/root/repos',
      platform: 'linux',
      arch: 'x64',
      version: '2.1.0',
    });
    expect(devInfo.mode).toBe('dev');

    // Standalone installed binary outside source repo is updatable
    const installedBin = path.join(tmpBase, 'installed-bin', 'repos');
    fs.mkdirSync(path.dirname(installedBin), { recursive: true });
    fs.writeFileSync(installedBin, fakeElf);
    const binInfo = detectInstallInfo({
      execPath: installedBin,
      scriptArg: '/$bunfs/root/repos',
      platform: 'linux',
      arch: 'x64',
      version: '2.1.0',
    });
    expect(binInfo.mode).toBe('binary');
    expect(binInfo.assetName).toBe('repos');
  });

  test('runSelfUpdate downloads, validates, atomically replaces binary, respects cooldown and exposes one-time notice', async () => {
    const prevDataDir = process.env.REPOS_DATA_DIR;
    const updateDataDir = path.join(tmpBase, 'self-update-data');
    process.env.REPOS_DATA_DIR = updateDataDir;

    const fakeNewElf = new Uint8Array(4096);
    fakeNewElf.set([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    fakeNewElf.set(new TextEncoder().encode('REPOS_NEW_BINARY_2_9_0'), 16);

    const fakeOldElf = new Uint8Array(2048);
    fakeOldElf.set([0x7f, 0x45, 0x4c, 0x46]);
    fakeOldElf.set(new TextEncoder().encode('REPOS_OLD_BINARY_2_1_0'), 16);

    let serveCorrupt = false;
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/DevToolsCli/repos/releases/latest') {
          return new Response(null, {
            status: 302,
            headers: { location: '/DevToolsCli/repos/releases/tag/v2.9.0' },
          });
        }
        if (url.pathname === '/DevToolsCli/repos/releases/download/v2.9.0/repos') {
          if (serveCorrupt) {
            return new Response('<html>broken gateway</html>'.repeat(80), { status: 200 });
          }
          return new Response(fakeNewElf, { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      },
    });

    try {
      const baseUrl = `http://127.0.0.1:${server.port}`;
      const binDir = path.join(tmpBase, 'mock-user-bin');
      fs.mkdirSync(binDir, { recursive: true });
      const targetBin = path.join(binDir, 'repos');
      fs.writeFileSync(targetBin, fakeOldElf);
      fs.chmodSync(targetBin, 0o755);

      // 1. Corrupted download must be rejected without touching the existing binary
      serveCorrupt = true;
      const badRes = await runSelfUpdate({
        silent: true,
        currentVersion: '2.1.0',
        baseUrl,
        apiBaseUrl: baseUrl,
        platform: 'linux',
        installInfo: { mode: 'binary', targetPath: targetBin, assetName: 'repos' },
      });
      expect(badRes.updated).toBe(false);
      expect(badRes.error).toContain('binario ejecutable');
      expect(fs.readFileSync(targetBin).includes(Buffer.from('REPOS_OLD_BINARY_2_1_0'))).toBe(true);

      // 2. Valid ELF download replaces binary atomically and sets cooldown + one-time discreet notice
      serveCorrupt = false;
      setAutoUpdateEnabled(true);
      const okRes = await runSelfUpdate({
        silent: true,
        skipVsCodeExtension: true,
        currentVersion: '2.1.0',
        baseUrl,
        apiBaseUrl: baseUrl,
        platform: 'linux',
        installInfo: { mode: 'binary', targetPath: targetBin, assetName: 'repos' },
      });
      expect(okRes.updated).toBe(true);
      expect(okRes.latestVersion).toBe('2.9.0');
      expect(getAutoUpdatePreference()).toBe(true);
      expect(fs.readFileSync(targetBin).includes(Buffer.from('REPOS_NEW_BINARY_2_9_0'))).toBe(true);
      expect(shouldCheckForUpdate(Date.now(), 60_000)).toBe(false);

      // Discreet notice shown once when running the upgraded version, then consumed
      const notice1 = consumeSelfUpdateNotice('2.9.0');
      expect(notice1).toContain('v2.1.0 → v2.9.0');
      const notice2 = consumeSelfUpdateNotice('2.9.0');
      expect(notice2).toBeNull();

      // 3. Running again on 2.9.0 reports up-to-date
      const upToDateRes = await runSelfUpdate({
        silent: false,
        currentVersion: '2.9.0',
        baseUrl,
        apiBaseUrl: baseUrl,
        platform: 'linux',
        installInfo: { mode: 'binary', targetPath: targetBin, assetName: 'repos' },
      });
      expect(upToDateRes.upToDate).toBe(true);
      expect(upToDateRes.updated).toBe(false);

      // 4. Compiled CLI `repos upgrade --check --json` works against mock server & skips overwriting dev checkout
      const runReposAsync = async (args: string[], envExtra: Record<string, string>) => {
        const proc = Bun.spawn([BIN_PATH, ...args], {
          cwd: tmpBase,
          stdout: 'pipe',
          stderr: 'pipe',
          env: { ...process.env, REPOS_DATA_DIR: updateDataDir, ...envExtra },
        });
        const [stdout, stderr, status] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]);
        return { stdout, stderr, status };
      };

      const checkOut = await runReposAsync(['upgrade', '--check', '--json'], {
        REPOS_UPDATE_BASE_URL: baseUrl,
        REPOS_UPDATE_API_BASE_URL: baseUrl,
      });
      expect(checkOut.status).toBe(0);
      const parsedCheck = JSON.parse(checkOut.stdout);
      expect(parsedCheck.ok).toBe(true);
      expect(parsedCheck.data.latestVersion).toBe('2.9.0');
      expect(parsedCheck.data.mode).toBe('dev');

      const devSkipOut = await runReposAsync(['upgrade', '--json'], {
        REPOS_UPDATE_BASE_URL: baseUrl,
        REPOS_UPDATE_API_BASE_URL: baseUrl,
      });
      expect(devSkipOut.status).toBe(0);
      expect(JSON.parse(devSkipOut.stdout).data.skippedReason).toBe('dev-checkout');
    } finally {
      server.stop(true);
      if (prevDataDir === undefined) delete process.env.REPOS_DATA_DIR;
      else process.env.REPOS_DATA_DIR = prevDataDir;
    }
  });

  test('auto-update preference defaults to unconfigured, toggles cleanly, respects env overrides, and works via repos upgrade --auto-update', () => {
    const prevDataDir = process.env.REPOS_DATA_DIR;
    const prevNoAuto = process.env.REPOS_NO_AUTO_UPDATE;
    const prevCi = process.env.CI;
    const prefDataDir = path.join(tmpBase, 'auto-update-pref-data');
    process.env.REPOS_DATA_DIR = prefDataDir;
    delete process.env.REPOS_NO_AUTO_UPDATE;
    delete process.env.CI;

    try {
      // 1. Fresh install: not configured yet -> background auto-update stays disabled until user chooses
      expect(getAutoUpdatePreference()).toBeNull();
      expect(hasAutoUpdatePreference()).toBe(false);
      expect(isAutoUpdateEnabled()).toBe(false);
      expect(isAutoUpdateDisabled()).toBe(true);

      // 2. Enable via API & toggle
      setAutoUpdateEnabled(true);
      expect(getAutoUpdatePreference()).toBe(true);
      expect(hasAutoUpdatePreference()).toBe(true);
      expect(isAutoUpdateEnabled()).toBe(true);
      expect(isAutoUpdateDisabled()).toBe(false);

      // Env var still overrides saved preference
      process.env.REPOS_NO_AUTO_UPDATE = '1';
      expect(isAutoUpdateEnabled()).toBe(false);
      expect(isAutoUpdateDisabled()).toBe(true);
      delete process.env.REPOS_NO_AUTO_UPDATE;

      expect(toggleAutoUpdateEnabled()).toBe(false);
      expect(getAutoUpdatePreference()).toBe(false);
      expect(isAutoUpdateDisabled()).toBe(true);

      expect(toggleAutoUpdateEnabled()).toBe(true);
      expect(getAutoUpdatePreference()).toBe(true);

      // 3. Clear resets to first-run state
      expect(clearAutoUpdatePreference()).toBe(true);
      expect(getAutoUpdatePreference()).toBeNull();
      expect(hasAutoUpdatePreference()).toBe(false);

      // 4. Compiled CLI `repos upgrade --auto-update status|on|off --json`
      const cleanEnv: NodeJS.ProcessEnv = {
        REPOS_DATA_DIR: prefDataDir,
        REPOS_NO_AUTO_UPDATE: '',
        REPOS_DISABLE_AUTO_UPDATE: '',
        CI: '',
      };
      const st0 = runRepos(['upgrade', '--auto-update', 'status', '--json'], tmpBase, cleanEnv);
      expect(st0.status).toBe(0);
      expect(JSON.parse(st0.stdout).data).toEqual({
        autoUpdateEnabled: false,
        configured: false,
        disabledByEnv: false,
        effectiveEnabled: false,
      });

      const onRes = runRepos(['upgrade', '--auto-update', 'on', '--json'], tmpBase, cleanEnv);
      expect(onRes.status).toBe(0);
      expect(JSON.parse(onRes.stdout).data.autoUpdateEnabled).toBe(true);
      expect(JSON.parse(onRes.stdout).data.effectiveEnabled).toBe(true);

      const offRes = runRepos(['upgrade', '--auto-update', 'off', '--json'], tmpBase, cleanEnv);
      expect(offRes.status).toBe(0);
      expect(JSON.parse(offRes.stdout).data.autoUpdateEnabled).toBe(false);
      expect(JSON.parse(offRes.stdout).data.configured).toBe(true);

      const resetRes = runRepos(['setup', '--reset', '--json'], tmpBase, cleanEnv);
      expect(resetRes.status).toBe(0);
      expect(JSON.parse(resetRes.stdout).data.autoUpdateReset).toBe(true);
      expect(getAutoUpdatePreference()).toBeNull();
    } finally {
      if (prevDataDir === undefined) delete process.env.REPOS_DATA_DIR;
      else process.env.REPOS_DATA_DIR = prevDataDir;
      if (prevNoAuto === undefined) delete process.env.REPOS_NO_AUTO_UPDATE;
      else process.env.REPOS_NO_AUTO_UPDATE = prevNoAuto;
      if (prevCi === undefined) delete process.env.CI;
      else process.env.CI = prevCi;
    }
  });

  test('staleBranches scans PR-closed/merged and no-PR orphan branches, deletes safely, and works via repos pr br', async () => {
    const baseDir = path.join(tmpBase, 'stale-branches-case');
    fs.mkdirSync(baseDir, { recursive: true });
    const { work } = initBareAndClone(baseDir, 'demo-app');
    const ctx = resolveWorkspaceContext({ cwd: work, orgOverride: 'acme-org' });

    // 1. Branch pushed to origin, then deleted on origin (MERGED PR)
    run('git', ['checkout', '-b', 'feat/merged-pr'], work);
    fs.writeFileSync(path.join(work, 'a.txt'), 'a\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/merged'], work);
    run('git', ['push', '-u', 'origin', 'feat/merged-pr'], work);
    run('git', ['push', 'origin', '--delete', 'feat/merged-pr'], work);

    // 2. Branch pushed to origin, then deleted on origin (CLOSED PR)
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'fix/closed-pr'], work);
    fs.writeFileSync(path.join(work, 'b.txt'), 'b\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'fix/closed'], work);
    run('git', ['push', '-u', 'origin', 'fix/closed-pr'], work);
    run('git', ['push', 'origin', '--delete', 'fix/closed-pr'], work);

    // 3. Branch pushed to origin and STILL exists on origin (must NOT be flagged)
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'feat/active-remote'], work);
    run('git', ['push', '-u', 'origin', 'feat/active-remote'], work);

    // 4. Branch without remote but with OPEN PR (must NOT be flagged)
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'feat/open-pr-local'], work);

    // 5. Local-only branch without remote AND without PR
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'wip/no-pr-orphan'], work);

    // Switch onto feat/merged-pr (clean) to verify auto-switch to main during deletion
    run('git', ['checkout', 'feat/merged-pr'], work);

    // Prune origin refs locally
    run('git', ['fetch', '--prune', 'origin'], work);

    const prMap = {
      'feat/merged-pr': { number: 101, title: 'Merged feature', state: 'MERGED' as const },
      'fix/closed-pr': { number: 102, title: 'Closed fix', state: 'CLOSED' as const },
      'feat/open-pr-local': { number: 103, title: 'Still open', state: 'OPEN' as const },
    };

    // Startup mode (includeNoPr: false) -> ONLY PR-closed/merged branches without remote
    const startupOnly = await scanStaleBranchesInRepoAsync(ctx, work, 'demo-app', {
      fetchPrune: false,
      includeNoPr: false,
      noNetwork: true,
      prLookupOverride: prMap,
    });
    expect(startupOnly.map((c) => `${c.branch}:${c.kind}`)).toEqual([
      'feat/merged-pr:pr-merged',
      'fix/closed-pr:pr-closed',
    ]);
    expect(startupOnly[0].upstreamGone).toBe(true);
    expect(startupOnly[0].current).toBe(true);

    // Full mode (`repos pr br`, includeNoPr: true) -> PR-closed/merged + no-PR orphan
    const allStale = await scanStaleBranchesInRepoAsync(ctx, work, 'demo-app', {
      fetchPrune: false,
      includeNoPr: true,
      noNetwork: true,
      prLookupOverride: prMap,
    });
    expect(allStale.map((c) => `${c.branch}:${c.kind}`)).toEqual([
      'feat/merged-pr:pr-merged',
      'fix/closed-pr:pr-closed',
      'wip/no-pr-orphan:no-pr',
    ]);

    // Dirty current branch protection: refuse deleting current branch if it has uncommitted edits
    fs.writeFileSync(path.join(work, 'dirty.tmp'), 'unsaved\n');
    const blockedRes = deleteStaleBranches(ctx, [startupOnly[0]]);
    expect(blockedRes[0].ok).toBe(false);
    expect(blockedRes[0].error).toContain('sin guardar');
    fs.unlinkSync(path.join(work, 'dirty.tmp'));

    // Save PR cache entries so `repos pr br --no-network` CLI sees PR states offline
    savePrCacheEntry(work, 'feat/merged-pr', { id: 101, state: 'MERGED', title: 'Merged feature' });
    savePrCacheEntry(work, 'fix/closed-pr', { id: 102, state: 'CLOSED', title: 'Closed fix' });
    savePrCacheEntry(work, 'feat/open-pr-local', { id: 103, state: 'OPEN', title: 'Still open' });

    // CLI `repos pr br --no-network --list --json` lists all 3 candidates without deleting
    const listOut = runRepos(['pr', 'br', '--no-network', '--list', '--json'], work, { REPOS_SKIP_SETUP: '1' });
    expect(listOut.status).toBe(0);
    const listData = JSON.parse(listOut.stdout);
    expect(listData.ok).toBe(true);
    expect(listData.data.candidates.map((c: { branch: string }) => c.branch)).toEqual([
      'feat/merged-pr',
      'fix/closed-pr',
      'wip/no-pr-orphan',
    ]);
    expect(listData.data.deleted).toEqual([]);

    // CLI `repos pr br --no-network -y --json` deletes ONLY PR-closed/merged by default (keeps no-PR safe)
    const delPrOut = runRepos(['pr', 'br', '--no-network', '-y', '--json'], work, { REPOS_SKIP_SETUP: '1' });
    expect(delPrOut.status).toBe(0);
    const delPrData = JSON.parse(delPrOut.stdout);
    expect(delPrData.ok).toBe(true);
    expect(delPrData.data.deleted.map((d: { branch: string; ok: boolean }) => `${d.branch}:${d.ok}`)).toEqual([
      'feat/merged-pr:true',
      'fix/closed-pr:true',
    ]);
    // Automatically switched from feat/merged-pr to main before deleting!
    expect(run('git', ['branch', '--show-current'], work).stdout.trim()).toBe('main');

    // CLI `repos pr br --no-network --without-pr -y --json` deletes remaining no-PR orphan branch
    const delNoPrOut = runRepos(['pr', 'br', '--no-network', '--without-pr', '-y', '--json'], work, { REPOS_SKIP_SETUP: '1' });
    expect(delNoPrOut.status).toBe(0);
    const delNoPrData = JSON.parse(delNoPrOut.stdout);
    expect(delNoPrData.data.deleted.map((d: { branch: string; ok: boolean }) => `${d.branch}:${d.ok}`)).toEqual([
      'wip/no-pr-orphan:true',
    ]);

    // Active remote branch and main remain completely untouched
    const remainingBranches = run('git', ['branch', '--format=%(refname:short)'], work)
      .stdout.split(/\r?\n/)
      .filter(Boolean)
      .sort();
    expect(remainingBranches).toEqual(['feat/active-remote', 'feat/open-pr-local', 'main']);
  });

  test('repos copy supports copying/moving files & folders across repos/branches (new branch and direct main) with commit + push', () => {
    expect(parseCopyCliArgs(['src/utils', 'to', 'api-gateway:develop/shared'])).toEqual({
      originArg: 'src/utils',
      destArg: 'api-gateway:develop/shared',
    });
    expect(parseCopyCliArgs(['a.ts', 'target-repo'])).toEqual({
      originArg: 'a.ts',
      destArg: 'target-repo',
    });
    expect(parseCopyCliArgs([])).toEqual({});

    // Create a Mode A workspace with two sibling sub-repos: source-repo and target-repo
    const wsDir = path.join(tmpBase, 'copy-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    run('git', ['init', '-b', 'main'], wsDir);
    fs.writeFileSync(
      path.join(wsDir, 'repos.config.json'),
      JSON.stringify({ org: 'acme-org', workspaceFile: 'acme.code-workspace' }, null, 2)
    );

    const { work: srcRepo } = initBareAndClone(wsDir, 'source-repo');
    const { bare: dstBare, work: dstRepo } = initBareAndClone(wsDir, 'target-repo');

    // Create folders & files in source-repo
    fs.mkdirSync(path.join(srcRepo, 'src', 'utils'), { recursive: true });
    fs.writeFileSync(path.join(srcRepo, 'src', 'utils', 'math.ts'), 'export const add = (a: number, b: number) => a + b;\n');
    fs.writeFileSync(path.join(srcRepo, 'src', 'move-me.ts'), 'export const moved = true;\n');
    run('git', ['add', '-A'], srcRepo);
    run('git', ['commit', '-m', 'feat/add utils and move-me'], srcRepo);
    run('git', ['push', 'origin', 'main'], srcRepo);

    // Create a non-checked-out branch `develop` with a folder `packages/core` in target-repo to test git-tree browsing
    run('git', ['checkout', '-b', 'develop'], dstRepo);
    fs.mkdirSync(path.join(dstRepo, 'packages', 'core'), { recursive: true });
    fs.writeFileSync(path.join(dstRepo, 'packages', 'core', 'keep.txt'), 'ok\n');
    run('git', ['add', '-A'], dstRepo);
    run('git', ['commit', '-m', 'chore/dev folder'], dstRepo);
    run('git', ['push', '-u', 'origin', 'develop'], dstRepo);
    run('git', ['checkout', 'main'], dstRepo);

    // listBranchFolders must inspect `develop` tree WITHOUT switching target-repo off `main`
    const devFolders = listBranchFolders(dstRepo, 'develop', '');
    expect(devFolders.map((f) => f.relPath)).toContain('packages');
    expect(listBranchFolders(dstRepo, 'develop', 'packages').map((f) => f.relPath)).toEqual(['packages/core']);
    expect(run('git', ['branch', '--show-current'], dstRepo).stdout.trim()).toBe('main');

    // 1. Copy folder `src/utils` into target-repo on a NEW branch `feat/import-utils` under `shared`
    const copyNewOut = runRepos(
      ['copy', 'src/utils', 'to', 'target-repo:main/shared', '--new-branch', 'feat/import-utils', '-y', '--json'],
      srcRepo,
      { REPOS_SKIP_SETUP: '1' }
    );
    expect(copyNewOut.status).toBe(0);
    const copyNew = JSON.parse(copyNewOut.stdout);
    expect(copyNew.ok).toBe(true);
    expect(copyNew.data.targetBranch).toBe('feat/import-utils');
    expect(copyNew.data.createdNewBranch).toBe(true);
    expect(copyNew.data.pushed).toBe(true);
    expect(copyNew.data.copiedFiles).toEqual(['shared/utils/math.ts']);

    // Verify commit exists on bare remote `feat/import-utils` while target-repo stays on `main`
    const remoteShow = run('git', ['show', 'refs/heads/feat/import-utils:shared/utils/math.ts'], dstBare);
    expect(remoteShow.status).toBe(0);
    expect(remoteShow.stdout).toContain('export const add');
    expect(run('git', ['branch', '--show-current'], dstRepo).stdout.trim()).toBe('main');

    // 2. Copy single file directly onto target-repo `main` under `docs`
    const copyMainOut = runRepos(
      ['copy', 'src/utils/math.ts', 'to', 'target-repo:main/docs', '--direct', '-y', '--json'],
      srcRepo,
      { REPOS_SKIP_SETUP: '1' }
    );
    expect(copyMainOut.status).toBe(0);
    const copyMain = JSON.parse(copyMainOut.stdout);
    expect(copyMain.ok).toBe(true);
    expect(copyMain.data.targetBranch).toBe('main');
    expect(copyMain.data.pushed).toBe(true);
    expect(copyMain.data.localSynced).toBe(true);
    expect(fs.existsSync(path.join(dstRepo, 'docs', 'math.ts'))).toBe(true);

    // 3. Move `src/move-me.ts` to target-repo `develop/packages/core` while keeping unrelated WIP untouched in source-repo
    fs.writeFileSync(path.join(srcRepo, 'unrelated-wip.txt'), 'keep me\n');
    const moveOut = runRepos(
      ['copy', 'src/move-me.ts', 'to', 'target-repo:develop/packages/core', '--move', '--direct', '-y', '--json'],
      srcRepo,
      { REPOS_SKIP_SETUP: '1' }
    );
    expect(moveOut.status).toBe(0);
    const moved = JSON.parse(moveOut.stdout);
    expect(moved.ok).toBe(true);
    expect(moved.data.mode).toBe('move');
    expect(moved.data.pushed).toBe(true);
    expect(moved.data.removedSources.length).toBe(1);
    expect(moved.data.sourceCommitted).toBe(true);
    expect(fs.existsSync(path.join(srcRepo, 'src', 'move-me.ts'))).toBe(false);
    expect(fs.existsSync(path.join(srcRepo, 'unrelated-wip.txt'))).toBe(true);
    expect(run('git', ['show', 'refs/heads/develop:packages/core/move-me.ts'], dstBare).stdout).toContain('moved = true');
  });

  test('VS Code extension diffAnalyzer classifies new/deleted + infra, >90% rewrite, <50% ghost hunks, and circuitGraph lays out traces', () => {
    // 1. Infrastructure detection
    expect(detectInfrastructure('.github/workflows/release.yml').isInfrastructure).toBe(true);
    expect(detectInfrastructure('Dockerfile.prod').isInfrastructure).toBe(true);
    expect(detectInfrastructure('package.json').isInfrastructure).toBe(true);
    expect(detectInfrastructure('src/components/Button.tsx').isInfrastructure).toBe(false);

    // 2. Commit classification: pure new-files commit stands out clearly
    const onlyAddedCls = classifyCommitFiles([
      { path: 'src/a.ts', status: 'added', isInfrastructure: false },
      { path: 'src/b.ts', status: 'added', isInfrastructure: false },
    ]);
    expect(onlyAddedCls.onlyAdded).toBe(true);
    expect(onlyAddedCls.badgeKind).toBe('only-added');
    expect(onlyAddedCls.badgeText).toBe('+2 nuevos');

    // 3. New infrastructure file
    const addedInfra = analyzeFileDiff({
      filePath: 'Dockerfile',
      status: 'added',
      rawPatch: '@@ -0,0 +1,2 @@\n+FROM node:20\n+CMD ["node"]',
      newContent: 'FROM node:20\nCMD ["node"]',
    });
    expect(addedInfra.kind).toBe('added');
    expect(addedInfra.infra.isInfrastructure).toBe(true);
    expect(addedInfra.fileSuggestedComments.some((c) => c.tone === 'infra')).toBe(true);

    // 4. Deleted file
    const deletedRes = analyzeFileDiff({
      filePath: 'src/legacy.ts',
      status: 'deleted',
      rawPatch: '@@ -1,2 +0,0 @@\n-old1\n-old2',
      oldContent: 'old1\nold2',
    });
    expect(deletedRes.kind).toBe('deleted');
    expect(deletedRes.deletions).toBe(2);

    // 5. >90% rewrite triggers part-by-part section breakdown
    const oldBig = Array.from({ length: 20 }, (_, i) => `const old_${i} = ${i};`).join('\n');
    const newBig = [
      'import fs from "node:fs";',
      'export function alpha() {',
      ...Array.from({ length: 8 }, (_, i) => `  return ${i};`),
      '}',
      'export function beta() {',
      ...Array.from({ length: 8 }, (_, i) => `  return ${i + 10};`),
      '}',
    ].join('\n');
    const rewritePatch = `@@ -1,20 +1,20 @@\n${oldBig.split('\n').map((l) => `-${l}`).join('\n')}\n${newBig.split('\n').map((l) => `+${l}`).join('\n')}`;
    const rewriteRes = analyzeFileDiff({
      filePath: 'src/service.ts',
      status: 'modified',
      rawPatch: rewritePatch,
      oldContent: oldBig,
      newContent: newBig,
    });
    expect(rewriteRes.kind).toBe('rewritten-90');
    expect(rewriteRes.changePercent).toBeGreaterThanOrEqual(90);
    expect(rewriteRes.sections.map((s) => s.title)).toContain('function alpha');
    expect(rewriteRes.sections.map((s) => s.title)).toContain('function beta');

    // 6. <50% surgical edit activates Ghost Popup mode with hunks & pre-generated comments
    const oldSmall = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
    const newSmallLines = oldSmall.split('\n');
    newSmallLines[4] = 'line 5 updated';
    newSmallLines[5] = 'line 6 updated';
    const surgicalPatch = '@@ -4,4 +4,4 @@ function handleSubmit\n line 4\n-line 5\n-line 6\n+line 5 updated\n+line 6 updated\n line 7';
    const surgicalRes = analyzeFileDiff({
      filePath: 'src/form.ts',
      status: 'modified',
      rawPatch: surgicalPatch,
      oldContent: oldSmall,
      newContent: newSmallLines.join('\n'),
    });
    expect(surgicalRes.kind).toBe('surgical-under-50');
    expect(surgicalRes.changePercent).toBeLessThan(50);
    expect(surgicalRes.hunks.length).toBe(1);
    expect(surgicalRes.hunks[0].removedLines).toEqual(['line 5', 'line 6']);
    expect(surgicalRes.hunks[0].addedLines).toEqual(['line 5 updated', 'line 6 updated']);
    expect(surgicalRes.hunks[0].anchorNewLine).toBe(5);
    expect(surgicalRes.hunks[0].suggestedComments.length).toBeGreaterThanOrEqual(2);

    // 7. Circuit graph lane layout & chamfered trace path
    const layout = buildCircuitGraphLayout([
      { sha: 'c3', shortSha: 'c3', parents: ['c2', 'c1b'], subject: 'merge', author: 'a', relativeDate: '1m', refs: ['HEAD -> main'], isHead: true, files: [], classification: onlyAddedCls },
      { sha: 'c1b', shortSha: 'c1b', parents: ['c1'], subject: 'feat', author: 'a', relativeDate: '2m', refs: ['feat/x'], isHead: false, files: [], classification: onlyAddedCls },
      { sha: 'c2', shortSha: 'c2', parents: ['c1'], subject: 'main2', author: 'a', relativeDate: '3m', refs: [], isHead: false, files: [], classification: onlyAddedCls },
      { sha: 'c1', shortSha: 'c1', parents: [], subject: 'init', author: 'a', relativeDate: '4m', refs: [], isHead: false, files: [], classification: onlyAddedCls },
    ]);
    expect(layout.laneCount).toBe(2);
    expect(layout.edges.length).toBe(4);
    expect(buildCircuitTracePath(12, 20, 26, 60)).toContain('L 20 28');

    // 8. Built VSIX package has valid ZIP/VSIX header
    const vsixPath = path.join(ROOT_DIR, 'dist', 'repos-vscode.vsix');
    if (fs.existsSync(vsixPath)) {
      expect(validateVsixHeader(new Uint8Array(fs.readFileSync(vsixPath)))).toBe(true);
    }

    // 9. Syntax highlighting, GitHub suggestion block, and deleted-file broken-import detection
    const hl = highlightCodeLine('export const count = 42; // total', 'src/app.ts');
    expect(hl).toContain('tok-kw');
    expect(hl).toContain('tok-num');
    expect(hl).toContain('tok-com');

    const sug = buildGitHubSuggestionBlock('const x = 2;', 'Simplificar');
    expect(sug).toContain('```suggestion\nconst x = 2;\n```');

    const refDir = path.join(tmpBase, 'broken-ref-check');
    fs.mkdirSync(path.join(refDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(refDir, 'src', 'consumer.ts'),
      "import { legacyHelper } from './legacyHelper';\nconsole.log(legacyHelper());\n"
    );
    const hits = findBrokenReferencesForFile(refDir, 'src/legacyHelper.ts');
    expect(hits.length).toBe(1);
    expect(hits[0].file).toBe('src/consumer.ts');
    expect(hits[0].line).toBe(1);
  });

  test('CLI dxContext syncs terminal repo & branch selection with VS Code DX extension', async () => {
    const { writeDxContext, readDxContext: readCliDxContext } = await import('../src/core/dxContext.ts');
    const { writeCdTarget } = await import('../src/core/exec.ts');
    const { readDxContext: readExtDxContext, discoverWorkspaceRepos } = await import(
      '../vscode-extension/src/gitBridge.ts'
    );

    const prevDataDir = process.env.REPOS_DATA_DIR;
    const prevCdFile = process.env.REPOS_CD_FILE;
    const dxDataDir = path.join(tmpBase, 'dx-sync-data');
    const sampleRepo = path.join(tmpBase, 'dx-sync-repo');
    fs.mkdirSync(path.join(sampleRepo, 'apps', 'web'), { recursive: true });
    run('git', ['init', '-b', 'main'], sampleRepo);
    run('git', ['config', 'user.email', 'test@example.com'], sampleRepo);
    run('git', ['config', 'user.name', 'Test User'], sampleRepo);
    fs.writeFileSync(path.join(sampleRepo, 'apps', 'web', 'index.ts'), 'export const ok = true;\n');
    run('git', ['add', '-A'], sampleRepo);
    run('git', ['commit', '-m', 'chore/init'], sampleRepo);
    run('git', ['checkout', '-b', 'feat/dx-console-sync'], sampleRepo);

    try {
      process.env.REPOS_DATA_DIR = dxDataDir;
      delete process.env.REPOS_CD_FILE;

      // 1. Explicit CLI writeDxContext (e.g. TUI key `t`)
      const written = writeDxContext({
        repoDir: sampleRepo,
        repoName: 'dx-sync-repo',
        targetDir: path.join(sampleRepo, 'apps', 'web'),
        branch: 'feat/dx-console-sync',
        source: 'tui-t',
      });
      expect(written).not.toBeNull();
      expect(written!.branch).toBe('feat/dx-console-sync');

      // 2. Both CLI and VS Code extension read the exact same live context
      const cliRead = readCliDxContext();
      const extRead = readExtDxContext();
      expect(cliRead).not.toBeNull();
      expect(extRead).not.toBeNull();
      expect(extRead!.repoDir).toBe(path.resolve(sampleRepo));
      expect(extRead!.branch).toBe('feat/dx-console-sync');
      expect(extRead!.source).toBe('tui-t');

      // 3. Extension discovers the terminal-selected repo even if not directly in workspaceFolders
      const discovered = discoverWorkspaceRepos([], undefined, [extRead!.repoDir]);
      expect(discovered.length).toBe(1);
      expect(discovered[0].name).toBe('dx-sync-repo');
      expect(discovered[0].currentBranch).toBe('feat/dx-console-sync');

      // 4. writeCdTarget updates dx-context.json even without REPOS_CD_FILE set
      run('git', ['checkout', 'main'], sampleRepo);
      const cdResult = writeCdTarget(path.join(sampleRepo, 'apps', 'web'));
      expect(cdResult).toBe(false);
      const afterCd = readExtDxContext();
      expect(afterCd).not.toBeNull();
      expect(afterCd!.branch).toBe('main');
      expect(afterCd!.repoDir).toBe(path.resolve(sampleRepo));
    } finally {
      if (prevDataDir === undefined) delete process.env.REPOS_DATA_DIR;
      else process.env.REPOS_DATA_DIR = prevDataDir;
      if (prevCdFile === undefined) delete process.env.REPOS_CD_FILE;
      else process.env.REPOS_CD_FILE = prevCdFile;
    }
  });

  test('org editor profile installs .vscode/extensions.json, repacks unpublished local extensions, and opens workspace with --profile', async () => {
    const {
      discoverLocalInstalledExtensions,
      loadKnownEditorProfiles,
      packExtensionDirToVsix,
      syncOrgEditorProfile,
    } = await import('../src/core/editorProfile.ts');
    const { openWorkspaceInEditor } = await import('../src/core/repos.ts');
    const { normalizeConfig } = await import('../src/core/config.ts');

    const prevDataDir = process.env.REPOS_DATA_DIR;
    const prevExtDir = process.env.REPOS_EDITOR_EXTENSIONS_DIR;
    const prevUserDir = process.env.REPOS_EDITOR_USER_DIR;
    const profileBase = path.join(tmpBase, 'org-profile-test');
    const dataDir = path.join(profileBase, 'data');
    const rootDir = path.join(profileBase, 'acme-root');
    const extDir = path.join(profileBase, 'vscode-extensions');
    const editorUserDir = path.join(profileBase, 'vscode-user');
    const profileStorageDir = path.join(editorUserDir, 'profiles', 'prof-acme');
    const mockBinDir = path.join(profileBase, 'bin');
    const mockLogFile = path.join(profileBase, 'mock-code.log');
    const mockStateFile = path.join(profileBase, 'mock-code-profiles.json');
    fs.mkdirSync(path.join(rootDir, '.vscode', 'snippets'), { recursive: true });
    fs.mkdirSync(extDir, { recursive: true });
    fs.mkdirSync(path.join(editorUserDir, 'globalStorage'), { recursive: true });
    fs.mkdirSync(profileStorageDir, { recursive: true });
    fs.mkdirSync(mockBinDir, { recursive: true });

    // Simulated VS Code User storage.json & existing personal preference inside profile
    fs.writeFileSync(
      path.join(editorUserDir, 'globalStorage', 'storage.json'),
      JSON.stringify({ userDataProfiles: [{ name: 'acme-org', location: 'prof-acme' }] }, null, 2)
    );
    fs.writeFileSync(
      path.join(profileStorageDir, 'settings.json'),
      JSON.stringify({
        'workbench.colorTheme': 'Default Dark Modern',
        'editor.formatOnSave': false,
        '[typescript]': { 'editor.tabSize': 2 },
      }, null, 2)
    );

    // Root repo `.vscode/` configuration (settings JSONC, keybindings, tasks, snippets)
    fs.writeFileSync(
      path.join(rootDir, '.vscode', 'settings.json'),
      '{\n  // Org default settings\n  "editor.formatOnSave": true,\n  "[typescript]": { "editor.defaultFormatter": "esbenp.prettier-vscode" }\n}\n'
    );
    fs.writeFileSync(path.join(rootDir, '.vscode', 'keybindings.json'), '[{"key":"ctrl+alt+r","command":"repos.openPrBoard"}]\n');
    fs.writeFileSync(path.join(rootDir, '.vscode', 'tasks.json'), '{"version":"2.0.0","tasks":[]}\n');
    fs.writeFileSync(path.join(rootDir, '.vscode', 'snippets', 'team.code-snippets'), '{"log":{"prefix":"tlog","body":["console.log($1)"]}}\n');

    // Root repo `.vscode/extensions.json` with 1 Marketplace ext + 1 unpublished org ext
    fs.writeFileSync(
      path.join(rootDir, '.vscode', 'extensions.json'),
      JSON.stringify({
        recommendations: ['esbenp.prettier-vscode', 'acme.internal-linter'],
      }, null, 2)
    );
    fs.writeFileSync(path.join(rootDir, 'acme-root.code-workspace'), JSON.stringify({ folders: [] }));

    // Create installed extensions in fake ~/.vscode/extensions
    const makeInstalledExt = (folder: string, publisher: string, name: string, version: string) => {
      const dir = path.join(extDir, folder);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ publisher, name, version, displayName: name, engines: { vscode: '^1.85.0' } })
      );
      fs.writeFileSync(path.join(dir, 'extension.js'), 'exports.activate = () => {};\n');
      return dir;
    };
    const prettierDir = makeInstalledExt('esbenp.prettier-vscode-10.0.0', 'esbenp', 'prettier-vscode', '10.0.0');
    const linterDir = makeInstalledExt('acme.internal-linter-0.4.0', 'acme', 'internal-linter', '0.4.0');
    const privateToolDir = makeInstalledExt('acme.other-private-tool-0.2.0', 'acme', 'other-private-tool', '0.2.0');

    fs.writeFileSync(
      path.join(extDir, 'extensions.json'),
      JSON.stringify([
        {
          identifier: { id: 'esbenp.prettier-vscode', uuid: 'gallery-uuid-123' },
          version: '10.0.0',
          location: { path: prettierDir, fsPath: prettierDir },
          metadata: { id: 'gallery-uuid-123', publisherId: 'pub-1', source: 'gallery' },
        },
        {
          identifier: { id: 'acme.internal-linter' },
          version: '0.4.0',
          location: { path: linterDir, fsPath: linterDir },
          metadata: { source: 'vsix' },
        },
        {
          identifier: { id: 'acme.other-private-tool' },
          version: '0.2.0',
          location: { path: privateToolDir, fsPath: privateToolDir },
          metadata: {},
        },
      ], null, 2)
    );

    // Create mock `code` CLI executable (named `code` so isVsCodeLikeEditor recognizes it)
    const mockCodePath = path.join(mockBinDir, 'code');
    const mockScript = `#!/usr/bin/env bun
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const logFile = ${JSON.stringify(mockLogFile)};
const stateFile = ${JSON.stringify(mockStateFile)};
fs.appendFileSync(logFile, JSON.stringify(args) + '\\n');
if (args.includes('--help')) {
  console.log('  --profile <profileName>  Opens the workspace with the given profile');
  process.exit(0);
}
const pIdx = args.indexOf('--profile');
const profile = pIdx >= 0 ? args[pIdx + 1] : '__default__';
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
state[profile] = state[profile] || [];
if (args.includes('--list-extensions')) {
  console.log(state[profile].join('\\n'));
  process.exit(0);
}
const iIdx = args.indexOf('--install-extension');
if (iIdx >= 0) {
  const target = args[iIdx + 1] || '';
  if (target.endsWith('.vsix')) {
    const buf = fs.readFileSync(target);
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) process.exit(1);
    const id = path.basename(target, '.vsix');
    if (!state[profile].includes(id)) state[profile].push(id);
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    process.exit(0);
  }
  if (target === 'esbenp.prettier-vscode') {
    if (!state[profile].includes(target)) state[profile].push(target);
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    process.exit(0);
  }
  console.error('Extension not found on Marketplace: ' + target);
  process.exit(1);
}
process.exit(0);
`;
    fs.writeFileSync(mockCodePath, mockScript, { mode: 0o755 });

    try {
      process.env.REPOS_DATA_DIR = dataDir;
      process.env.REPOS_EDITOR_EXTENSIONS_DIR = extDir;
      process.env.REPOS_EDITOR_USER_DIR = editorUserDir;

      // 1. Discovery classifies gallery vs local unpublished accurately
      const localList = discoverLocalInstalledExtensions(mockCodePath);
      expect(localList.find((x) => x.id === 'esbenp.prettier-vscode')?.isLocalUnpublished).toBe(false);
      expect(localList.find((x) => x.id === 'acme.internal-linter')?.isLocalUnpublished).toBe(true);
      expect(localList.find((x) => x.id === 'acme.other-private-tool')?.isLocalUnpublished).toBe(true);

      // 2. VSIX repacker builds valid PK zip
      const checkVsix = path.join(profileBase, 'check.vsix');
      expect(packExtensionDirToVsix(linterDir, checkVsix)).toBe(true);
      expect(validateVsixHeader(new Uint8Array(fs.readFileSync(checkVsix)))).toBe(true);

      const ctx = {
        mode: 'root' as const,
        rootDir,
        rootName: 'acme-root',
        rootIsGitRepo: true,
        repoDir: rootDir,
        repoName: 'acme-root',
        inSubRepo: false,
        config: normalizeConfig({ org: 'acme-org', editor: mockCodePath }, 'acme-root'),
        workspaceFile: path.join(rootDir, 'acme-root.code-workspace'),
        stateFile: path.join(profileBase, 'state.json'),
        excludeFile: null,
        needsRootRepoPrompt: false,
      };

      // 3. First sync creates org profile `acme-org`, installs Marketplace + BOTH unpublished local extensions
      const first = syncOrgEditorProfile(ctx);
      expect(first.found).toBe(true);
      expect(first.editorAvailable).toBe(true);
      expect(first.profileUsed).toBe(true);
      expect(first.profileName).toBe('acme-org');
      expect(first.failed).toEqual([]);
      expect(first.installed).toContain('esbenp.prettier-vscode');
      expect(first.installedLocal).toContain('acme.internal-linter');
      expect(first.installedLocal).toContain('acme.other-private-tool');
      expect(first.settingsSynced).toBe(true);
      expect(first.syncedConfigFiles).toContain('settings.json');
      expect(first.syncedConfigFiles).toContain('keybindings.json');
      expect(first.syncedConfigFiles).toContain('tasks.json');
      expect(first.syncedConfigFiles).toContain('snippets/team.code-snippets');

      // Verify root `.vscode/` settings merged cleanly without wiping existing personal profile settings
      const mergedProfileSettings = JSON.parse(fs.readFileSync(path.join(profileStorageDir, 'settings.json'), 'utf8'));
      expect(mergedProfileSettings['workbench.colorTheme']).toBe('Default Dark Modern');
      expect(mergedProfileSettings['editor.formatOnSave']).toBe(true);
      expect(mergedProfileSettings['[typescript]']['editor.tabSize']).toBe(2);
      expect(mergedProfileSettings['[typescript]']['editor.defaultFormatter']).toBe('esbenp.prettier-vscode');
      expect(fs.existsSync(path.join(profileStorageDir, 'keybindings.json'))).toBe(true);
      expect(fs.existsSync(path.join(profileStorageDir, 'tasks.json'))).toBe(true);
      expect(fs.existsSync(path.join(profileStorageDir, 'snippets', 'team.code-snippets'))).toBe(true);

      // 4. Second sync is idempotent (already present in profile)
      const second = syncOrgEditorProfile(ctx);
      expect(second.installed).toEqual([]);
      expect(second.alreadyInstalled).toBe(2);

      // 5. Known profile persisted for future `repos upgrade`
      const known = loadKnownEditorProfiles();
      expect(known.some((k) => k.profile === 'acme-org')).toBe(true);

      // 6. openWorkspaceInEditor launches editor with `--profile acme-org -r <workspaceFile>`
      const openMsg = openWorkspaceInEditor(ctx, { skipSyncProfile: true });
      expect(openMsg).toContain('perfil "acme-org"');
      // Wait briefly for detached mock child to flush its log
      await new Promise((r) => setTimeout(r, 250));
      const logLines = fs.readFileSync(mockLogFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);
      expect(
        logLines.some(
          (a) =>
            a[0] === '--profile' &&
            a[1] === 'acme-org' &&
            a[2] === '-r' &&
            a[3] === ctx.workspaceFile
        )
      ).toBe(true);

      // 7. editorProfile: false disables profile isolation cleanly
      const noProfRes = syncOrgEditorProfile({
        ...ctx,
        config: { ...ctx.config, editorProfile: false },
      });
      expect(noProfRes.profileUsed).toBe(false);
      expect(noProfRes.profileName).toBeNull();
    } finally {
      if (prevDataDir === undefined) delete process.env.REPOS_DATA_DIR;
      else process.env.REPOS_DATA_DIR = prevDataDir;
      if (prevExtDir === undefined) delete process.env.REPOS_EDITOR_EXTENSIONS_DIR;
      else process.env.REPOS_EDITOR_EXTENSIONS_DIR = prevExtDir;
      if (prevUserDir === undefined) delete process.env.REPOS_EDITOR_USER_DIR;
      else process.env.REPOS_EDITOR_USER_DIR = prevUserDir;
    }
  });

  test('VS Code DX PR board stays below GitHub GraphQL 500k node limit, maps assigned PRs, and discovers deeply focused sub-repos', async () => {
    const {
      PR_BOARD_GRAPHQL_QUERY,
      PR_BOARD_QUERY_ATTEMPTS,
      mapRawPrToBoardCard,
      mapRestPrToBoardCard,
      parseGithubRemoteSlug,
      discoverWorkspaceRepos,
    } = await import('../vscode-extension/src/gitBridge.ts');

    // 1. 1-point GraphQL query uses `commits { totalCount }` (never `authors(first: 100)`), and fallback attempts drop `commits`
    expect(PR_BOARD_GRAPHQL_QUERY).toContain('commits { totalCount }');
    expect(PR_BOARD_GRAPHQL_QUERY).toContain('comments { totalCount }');
    expect(PR_BOARD_GRAPHQL_QUERY).not.toContain('authors(');
    expect(PR_BOARD_QUERY_ATTEMPTS.every((a) => !a.fields.split(',').includes('commits'))).toBe(true);

    // 1b. Remote URL parser extracts host/owner/repo locally with 0 API calls
    expect(parseGithubRemoteSlug('https://github.com/navi-flotip/frontend-web.git')).toEqual({
      host: 'github.com',
      owner: 'navi-flotip',
      repo: 'frontend-web',
    });
    expect(parseGithubRemoteSlug('git@github.com:DevToolsCli/repos.git')).toEqual({
      host: 'github.com',
      owner: 'DevToolsCli',
      repo: 'repos',
    });

    // 1c. REST fallback maps GitHub REST PR payload accurately into `assigned` column
    const restCard = mapRestPrToBoardCard(
      { name: 'frontend-web', dir: '/tmp/ws/frontend-web' },
      {
        number: 11,
        title: 'Renombramiento de componente a page login',
        body: '',
        draft: false,
        state: 'open',
        head: { ref: 'fix/page-login-rename' },
        base: { ref: 'main' },
        user: { login: 'Tsurematsu' },
        assignees: [{ login: 'revolt3user' }],
        requested_reviewers: [{ login: 'revolt3user' }],
        updated_at: '2026-12-19T16:02:34Z',
        html_url: 'https://github.com/navi-flotip/frontend-web/pull/11',
      },
      'revolt3user'
    );
    expect(restCard.assignedToMe).toBe(true);
    expect(restCard.column).toBe('assigned');
    expect(restCard.headRefName).toBe('fix/page-login-rename');

    // 2. Open PR authored by another user and assigned/review-requested to `revolt3user` lands in `assigned`
    const card = mapRawPrToBoardCard(
      { name: 'frontend-web', dir: '/tmp/ws/frontend-web' },
      {
        number: 11,
        title: 'Renombramiento de componente a page login',
        body: '',
        headRefName: 'fix/page-login-rename',
        baseRefName: 'main',
        author: { login: 'Tsurematsu' },
        isDraft: false,
        state: 'OPEN',
        reviewDecision: '',
        statusCheckRollup: [],
        mergeable: 'MERGEABLE',
        assignees: [{ login: 'Revolt3User' }],
        reviewRequests: [{ login: 'revolt3user' }],
        additions: 14,
        deletions: 10,
        changedFiles: 7,
        commits: [{ oid: 'abc' }, { oid: 'def' }],
        comments: [{ id: '1' }],
        updatedAt: '2026-12-19T16:02:34Z',
        url: 'https://github.com/org/frontend-web/pull/11',
      },
      'revolt3user'
    );
    expect(card.assignedToMe).toBe(true);
    expect(card.column).toBe('assigned');
    expect(card.commitsCount).toBe(2);
    expect(card.commentsCount).toBe(1);

    // 3. Deeply focused subfolder (e.g. frontend-web/packages/page-login) resolves repo and sibling sub-repos under repos.config.json
    const deepWs = path.join(tmpBase, 'deep-focus-dx');
    const feRepo = path.join(deepWs, 'frontend-web');
    const apiRepo = path.join(deepWs, 'api-auth');
    const focusedSub = path.join(feRepo, 'packages', 'page-login');
    fs.mkdirSync(focusedSub, { recursive: true });
    fs.mkdirSync(apiRepo, { recursive: true });
    fs.writeFileSync(path.join(deepWs, 'repos.config.json'), JSON.stringify({ org: 'acme' }));
    run('git', ['init', '-b', 'main'], feRepo);
    run('git', ['init', '-b', 'main'], apiRepo);

    const discovered = discoverWorkspaceRepos([focusedSub]);
    expect(discovered.map((r) => r.name)).toEqual(['api-auth', 'frontend-web']);

    // 4. Native DX Create Branch + PR metadata & CLI arg builder
    const { inspectRepoBranchesForCreate, buildCreateBranchArgs } = await import(
      '../vscode-extension/src/gitBridge.ts'
    );
    fs.writeFileSync(path.join(feRepo, 'index.ts'), 'export const a = 1;\n');
    run('git', ['config', 'user.email', 'test@example.com'], feRepo);
    run('git', ['config', 'user.name', 'Test User'], feRepo);
    run('git', ['add', '-A'], feRepo);
    run('git', ['commit', '-m', 'chore/init'], feRepo);
    run('git', ['branch', 'develop'], feRepo);

    const brMeta = inspectRepoBranchesForCreate(feRepo);
    expect(brMeta.currentBranch).toBe('main');
    expect(brMeta.branches).toEqual(['main', 'develop']);
    expect(brMeta.hasStagedChanges).toBe(false);
    expect(brMeta.commitSeparator).toBe('/');

    const cliArgs = buildCreateBranchArgs({
      repoDir: feRepo,
      branch: 'feat/native-dx-pr',
      baseBranch: 'develop',
      prTitle: 'Native DX PR creation',
      prBody: 'Ticket TUS-99',
      commitMessage: 'chore/init native dx pr',
    });
    expect(cliArgs).toEqual([
      'new',
      'branch',
      'feat/native-dx-pr',
      '--non-interactive',
      '--json',
      '--base',
      'develop',
      '--title',
      'Native DX PR creation',
      '--body',
      'Ticket TUS-99',
      '--message',
      'chore/init native dx pr',
    ]);

    // 5. Rate-limit info builder computes earliest reset timestamp when blocked & degradedToRest when only GraphQL is empty
    const { buildRateLimitInfo } = await import('../vscode-extension/src/gitBridge.ts');
    const now = Date.now();
    const blockedRl = buildRateLimitInfo({
      blocked: true,
      graphqlLimited: true,
      restLimited: true,
      core: { limit: 5000, remaining: 0, used: 5000, resetAt: now + 900_000 },
      graphql: { limit: 5000, remaining: 0, used: 5000, resetAt: now + 400_000 },
    });
    expect(blockedRl.blocked).toBe(true);
    expect(blockedRl.degradedToRest).toBe(false);
    expect(blockedRl.resource).toBe('both');
    expect(blockedRl.resetAt).toBe(now + 400_000);
    expect(blockedRl.reason).toContain('GraphQL');

    const degradedRl = buildRateLimitInfo({
      blocked: false,
      graphqlLimited: true,
      restLimited: false,
      core: { limit: 5000, remaining: 4980, used: 20, resetAt: now + 3_000_000 },
      graphql: { limit: 5000, remaining: 0, used: 5000, resetAt: now + 600_000 },
    });
    expect(degradedRl.blocked).toBe(false);
    expect(degradedRl.degradedToRest).toBe(true);
    expect(degradedRl.resource).toBe('graphql');
    expect(degradedRl.resetAt).toBe(now + 600_000);

    // 6. All VS Code DX webview inline scripts must parse cleanly with zero template-escaping syntax errors
    const vm = await import('node:vm');
    const { buildPrBoardAndExplorerHtml } = await import('../vscode-extension/src/webviews/prBoardHtml.ts');
    const { buildPrSidebarHtml } = await import('../vscode-extension/src/webviews/prSidebarHtml.ts');
    const { buildCircuitSidebarHtml } = await import('../vscode-extension/src/webviews/circuitSidebarHtml.ts');
    for (const html of [
      buildPrBoardAndExplorerHtml('testnonce'),
      buildPrSidebarHtml('testnonce'),
      buildCircuitSidebarHtml('testnonce'),
    ]) {
      const m = html.match(/<script nonce="testnonce">([\s\S]*?)<\/script>/);
      expect(m).not.toBeNull();
      expect(() => new vm.Script(m![1])).not.toThrow();
    }
  });

  test('CLI progress bar renders determinate/indeterminate bars cleanly and is a strict no-op in --json/non-TTY mode', async () => {
    const {
      createCliProgress,
      isCliProgressEnabled,
      renderProgressBarLine,
      withCliProgress,
    } = await import('../src/core/progress.ts');

    const det = renderProgressBarLine({
      label: 'Sincronizando repos',
      current: 3,
      total: 6,
      frame: 0,
      detail: 'frontend-web',
      width: 10,
    });
    expect(det).toContain('Sincronizando repos');
    expect(det).toContain('[█████░░░░░]');
    expect(det).toContain('3/6 (50%)');
    expect(det).toContain('frontend-web');

    const ind = renderProgressBarLine({
      label: 'Actualizando catálogo',
      frame: 4,
      elapsedSec: 3,
      width: 12,
    });
    expect(ind).toContain('Actualizando catálogo');
    expect(ind).toContain('3s');
    expect(ind).toMatch(/\[[─━]{12}\]/);

    // Must never activate in --json, --quiet, or --non-interactive modes
    expect(isCliProgressEnabled({ json: true, quiet: false, nonInteractive: false })).toBe(false);
    expect(isCliProgressEnabled({ json: false, quiet: true, nonInteractive: false })).toBe(false);
    expect(isCliProgressEnabled({ json: false, quiet: false, nonInteractive: true })).toBe(false);

    const bar = createCliProgress({ json: true, quiet: false, nonInteractive: false }, 'Test', 5);
    expect(bar.active).toBe(false);
    const val = await withCliProgress({ json: true, quiet: false, nonInteractive: false }, 'Test', () => 42);
    expect(val).toBe(42);
  });

  test('optional Linear integration is 100% resilient when unconfigured, persists auth/project, and autocompletes Backlog codes', async () => {
    const {
      applyIssueCodeToText,
      clearLinearAuth,
      fetchLinearBacklogIssues,
      filterBacklogAutocomplete,
      getLinearApiKey,
      maskLinearApiKey,
      readLinearAuth,
      saveLinearAuth,
      saveLinearProjectToWorkspace,
      suggestBranchNameForIssue,
    } = await import('../src/core/linear.ts');
    const { loadLinearBacklogForWorkspace, readLinearProjectConfigFromPaths } = await import(
      '../vscode-extension/src/linearBridge.ts'
    );
    const { normalizeConfig } = await import('../src/core/config.ts');

    const prevDataDir = process.env.REPOS_DATA_DIR;
    const prevEnvKey = process.env.LINEAR_API_KEY;
    const linBase = path.join(tmpBase, 'linear-opt-test');
    const linDataDir = path.join(linBase, 'data');
    const wsRoot = path.join(linBase, 'ws-root');
    const subRepo = path.join(wsRoot, 'frontend-web', 'packages', 'login');
    fs.mkdirSync(subRepo, { recursive: true });
    fs.writeFileSync(path.join(wsRoot, 'repos.config.json'), JSON.stringify({ org: 'acme' }, null, 2));

    try {
      process.env.REPOS_DATA_DIR = linDataDir;
      delete process.env.LINEAR_API_KEY;

      const ctx = {
        mode: 'root' as const,
        rootDir: wsRoot,
        rootName: 'ws-root',
        rootIsGitRepo: true,
        repoDir: path.join(wsRoot, 'frontend-web'),
        repoName: 'frontend-web',
        inSubRepo: true,
        config: normalizeConfig({ org: 'acme' }, 'ws-root'),
        workspaceFile: path.join(wsRoot, 'ws-root.code-workspace'),
        stateFile: path.join(linBase, 'state.json'),
        excludeFile: null,
        needsRootRepoPrompt: false,
      };

      // 1. Unauthenticated + unconfigured -> 0 network calls, clean disabled state in both CLI and VS Code extension
      const cliOff = await fetchLinearBacklogIssues(ctx);
      expect(cliOff.enabled).toBe(false);
      expect(cliOff.authenticated).toBe(false);
      expect(cliOff.configured).toBe(false);
      expect(cliOff.issues).toEqual([]);

      const extOff = await loadLinearBacklogForWorkspace([subRepo]);
      expect(extOff.enabled).toBe(false);
      expect(extOff.issues).toEqual([]);

      // 2. Save auth + link Linear project into root repos.config.json
      saveLinearAuth('lin_api_test_secret_123456', {
        id: 'u-1',
        name: 'Dev Tester',
        email: 'dev@acme.test',
      });
      expect(getLinearApiKey()?.apiKey).toBe('lin_api_test_secret_123456');
      expect(readLinearAuth()?.viewer?.name).toBe('Dev Tester');
      expect(maskLinearApiKey('lin_api_test_secret_123456')).toBe('lin_api_te…3456');

      const savedProj = saveLinearProjectToWorkspace(ctx, {
        teamId: 'team-1',
        teamKey: 'TUS',
        teamName: 'Tsurematsu',
        projectId: 'proj-1',
        projectName: 'Proyecto FLOTIP',
      });
      expect(savedProj.mode).toBe('root-config');
      const cfgOnDisk = JSON.parse(fs.readFileSync(path.join(wsRoot, 'repos.config.json'), 'utf8'));
      expect(cfgOnDisk.linear.teamKey).toBe('TUS');
      expect(cfgOnDisk.linear.projectName).toBe('Proyecto FLOTIP');

      // VS Code extension discovers linear config walking up from deep focused subfolder
      const extCfg = readLinearProjectConfigFromPaths([subRepo]);
      expect(extCfg?.teamKey).toBe('TUS');
      expect(extCfg?.projectId).toBe('proj-1');

      // 3. Task-code autocomplete ranking, branch suggestion & title injection
      const sampleIssues = [
        {
          id: '1',
          identifier: 'TUS-42',
          title: 'Migrar componente login',
          branchName: 'tsure/tus-42-migrar-componente-login',
          priority: 2,
          priorityLabel: 'High',
          url: 'https://linear.app/team/issue/TUS-42',
          stateName: 'Backlog',
          labels: [],
        },
        {
          id: '2',
          identifier: 'TUS-105',
          title: 'Agregar filtros en dashboard',
          branchName: '',
          priority: 3,
          priorityLabel: 'Medium',
          url: 'https://linear.app/team/issue/TUS-105',
          stateName: 'Backlog',
          labels: [],
        },
      ];
      expect(filterBacklogAutocomplete(sampleIssues, '42')[0].identifier).toBe('TUS-42');
      expect(filterBacklogAutocomplete(sampleIssues, 'dashboard')[0].identifier).toBe('TUS-105');
      expect(suggestBranchNameForIssue(sampleIssues[0], 'fix/')).toBe('fix/tus-42-migrar-componente-login');
      expect(suggestBranchNameForIssue(sampleIssues[1], '')).toBe('feat/tus-105-agregar-filtros-en-dashboard');
      expect(applyIssueCodeToText('ajusta validacion TUS-', sampleIssues[0])).toBe('ajusta validacion TUS-42');
      expect(applyIssueCodeToText('ajusta validacion TUS-42', sampleIssues[0])).toBe('ajusta validacion TUS-42');

      // 4. Logout clears local credentials cleanly
      expect(clearLinearAuth()).toBe(true);
      expect(getLinearApiKey()).toBeNull();
    } finally {
      if (prevDataDir === undefined) delete process.env.REPOS_DATA_DIR;
      else process.env.REPOS_DATA_DIR = prevDataDir;
      if (prevEnvKey === undefined) delete process.env.LINEAR_API_KEY;
      else process.env.LINEAR_API_KEY = prevEnvKey;
    }
  });
});

describe('compiled repos binary (non-TTY integration)', () => {
  test('--version and help commands work cleanly', () => {
    const v = runRepos(['--version'], tmpBase);
    expect(v.status).toBe(0);
    expect(v.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);

    const h = runRepos(['help'], tmpBase);
    expect(h.status).toBe(0);
    expect(h.stdout).toContain('list');
    expect(h.stdout).toContain('sync');
    expect(h.stdout).toContain('unfocus');
    expect(h.stdout).toContain('doctor');
    expect(h.stdout).toContain('branch');
    expect(h.stdout).toContain('pr');

    const ls = runRepos(['list', '--org', 'acme-org', '--json'], tmpBase);
    expect(ls.status).toBe(0);
    expect(JSON.parse(ls.stdout).ok).toBe(true);

    const hPr = runRepos(['help', 'pr'], tmpBase);
    expect(hPr.status).toBe(0);
    expect(hPr.stdout).toContain('review');
    expect(hPr.stdout).toContain('inbox');
    expect(hPr.stdout).toContain('returned');
  });

  test('Mode A: repos init root creates unified repo and excludes nested sub-repos', () => {
    const wsDir = path.join(tmpBase, 'unified-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    // Create a nested sub-repo inside wsDir first
    const subDir = path.join(wsDir, 'sub-service');
    fs.mkdirSync(subDir, { recursive: true });
    run('git', ['init', '-b', 'main'], subDir);
    fs.writeFileSync(path.join(subDir, 'index.ts'), 'export const x = 1;\n');

    const res = runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir, '--json'], tmpBase);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.data.existingSubReposExcluded).toContain('sub-service');
    expect(fs.existsSync(path.join(wsDir, 'repos.config.json'))).toBe(true);
    const wsJson = JSON.parse(fs.readFileSync(path.join(wsDir, 'unified-ws.code-workspace'), 'utf8'));
    expect(wsJson.settings['git.openRepositoryInParentFolders']).toBe('always');

    // Ensure git status in parent does NOT show sub-service as untracked!
    const status = run('git', ['status', '--porcelain'], wsDir);
    expect(status.stdout).not.toContain('sub-service');

    // Hiding the last visible sub-repo from inside that sub-repo redirects REPOS_CD_FILE back to rootDir
    runRepos(['show', 'sub-service', '--json'], subDir);
    const rootCdFile = path.join(tmpBase, 'hide-root-cd.txt');
    const hideRes = runRepos(['hide', 'sub-service', '--json'], subDir, { REPOS_CD_FILE: rootCdFile });
    expect(hideRes.status).toBe(0);
    expect(fs.readFileSync(rootCdFile, 'utf8').trim()).toBe(wsDir);
  });

  test('focus, unfocus, drill-down dirs, and versioned .repos.json pins', () => {
    const area = path.join(tmpBase, 'focus-area');
    fs.mkdirSync(area, { recursive: true });
    const { work } = initBareAndClone(area, 'frontend-web');
    fs.mkdirSync(path.join(work, 'packages', 'vehiculos', 'components'), { recursive: true });
    fs.mkdirSync(path.join(work, 'packages', 'shared'), { recursive: true });
    fs.mkdirSync(path.join(work, 'node_modules', 'ignored-pkg'), { recursive: true });

    // Drill-down should list only directories and skip node_modules
    const topDirs = listChildDirectories(work, '');
    expect(topDirs.map((d) => d.name)).toEqual(['packages']);
    expect(topDirs[0].childDirCount).toBe(2);

    // Pin via CLI --pin (writes .repos.json)
    const pinRes = runRepos(['focus', '--pin', 'packages/vehiculos', '--org', 'acme-org', '--json'], work);
    expect(pinRes.status).toBe(0);
    expect(fs.existsSync(path.join(work, '.repos.json'))).toBe(true);
    expect(getFocusPins(work)).toEqual(['packages/vehiculos']);

    // Toggle pin removes it cleanly
    const toggled = toggleFocusPin(work, 'packages/vehiculos');
    expect(toggled.pinned).toBe(false);
    expect(getFocusPins(work)).toEqual([]);

    // Set focus + verify REPOS_CD_FILE receives focused directory + unfocus writes repo root
    const cdFile = path.join(tmpBase, 'cd-target.txt');
    const setRes = runRepos(['focus', 'packages/vehiculos', '--org', 'acme-org', '--json'], work, {
      REPOS_CD_FILE: cdFile,
    });
    expect(setRes.status).toBe(0);
    expect(JSON.parse(setRes.stdout).data.focus).toBe('packages/vehiculos');
    expect(fs.readFileSync(cdFile, 'utf8').trim()).toBe(path.join(work, 'packages', 'vehiculos'));

    const stRes = runRepos(['focus', '--status', '--org', 'acme-org', '--json'], work);
    expect(stRes.status).toBe(0);
    expect(JSON.parse(stRes.stdout).data.focus).toBe('packages/vehiculos');

    const unfRes = runRepos(['unfocus', '--org', 'acme-org', '--json'], work, {
      REPOS_CD_FILE: cdFile,
    });
    expect(unfRes.status).toBe(0);
    expect(JSON.parse(unfRes.stdout).data.focus).toBe(null);
    expect(JSON.parse(unfRes.stdout).data.hadFocus).toBe(true);
    expect(fs.readFileSync(cdFile, 'utf8').trim()).toBe(work);

    const shRes = runRepos(['shell-init', 'bash'], tmpBase);
    expect(shRes.status).toBe(0);
    expect(shRes.stdout).toContain('REPOS_CD_FILE');
  });

  test('branch new (--no-pr), commit with ignoreFiles, pull, and doctor --fix', () => {
    const wsDir = path.join(tmpBase, 'flow-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    // Add ignoreFiles rule for api-service
    const cfgPath = path.join(wsDir, 'repos.config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.ignoreFiles['api-service'] = ['local.config.ts'];
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

    const { work } = initBareAndClone(wsDir, 'api-service');
    // Create branch without PR
    const mk = runRepos(['branch', 'new', 'feat/demo', '--no-pr', '-m', 'chore/init demo', '--json'], work);
    expect(mk.status).toBe(0);
    expect(JSON.parse(mk.stdout).data.branch).toBe('feat/demo');

    // Modify normal file + ignored file
    fs.writeFileSync(path.join(work, 'app.ts'), 'export const ok = true;\n');
    fs.writeFileSync(path.join(work, 'local.config.ts'), 'export const port = 9999;\n');

    const cm = runRepos(['commit', '-m', 'feat: add app', '--no-pull', '--json'], work);
    expect(cm.status).toBe(0);
    const cmData = JSON.parse(cm.stdout).data;
    expect(cmData.message).toBe('feat/add app');
    expect(cmData.ignoredFiles).toContain('local.config.ts');

    // local.config.ts must still be untracked/local, not committed
    const committedFiles = run('git', ['show', '--name-only', '--pretty=format:', 'HEAD'], work).stdout;
    expect(committedFiles).toContain('app.ts');
    expect(committedFiles).not.toContain('local.config.ts');

    // Pull with --no-install --no-hooks
    const pl = runRepos(['pull', '--no-install', '--no-hooks', '--json'], work);
    expect(pl.status).toBe(0);

    // Doctor detects sensitive .env file and fixes it via --fix
    fs.writeFileSync(path.join(work, '.env'), 'SECRET=123\n');
    const doc = runRepos(['doctor', '--no-network', '--json'], work);
    expect(doc.status).toBe(0);
    const issues = JSON.parse(doc.stdout).data.issues as Array<{ code: string }>;
    expect(issues.some((i) => i.code === 'SENSITIVE_FILES_IN_WORKTREE')).toBe(true);

    const fix = runRepos(['doctor', '--no-network', '--fix', 'sensitive:gitignore', '--json'], work);
    expect(fix.status).toBe(0);
    expect(fs.readFileSync(path.join(work, '.gitignore'), 'utf8')).toContain('.env');
  });

  test('repos sync --all requires --accept without TTY and updates all branches safely', () => {
    const wsDir = path.join(tmpBase, 'mass-sync-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    const { bare, work } = initBareAndClone(wsDir, 'svc-a');

    // Create second branch dev and push it
    run('git', ['checkout', '-b', 'dev'], work);
    fs.writeFileSync(path.join(work, 'dev.txt'), 'v1\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'chore/dev1'], work);
    run('git', ['push', '-u', 'origin', 'dev'], work);
    run('git', ['checkout', 'main'], work);

    // Clone a second copy to push new commits to BOTH main and dev remotely
    const peer = path.join(tmpBase, 'peer-svc-a');
    run('git', ['clone', bare, peer], tmpBase);
    run('git', ['config', 'user.name', 'Peer'], peer);
    run('git', ['config', 'user.email', 'peer@acme.test'], peer);
    fs.writeFileSync(path.join(peer, 'main-update.txt'), 'remote main\n');
    run('git', ['add', '-A'], peer);
    run('git', ['commit', '-m', 'feat/remote main'], peer);
    run('git', ['push', 'origin', 'main'], peer);

    run('git', ['checkout', '-b', 'dev', 'origin/dev'], peer);
    fs.writeFileSync(path.join(peer, 'dev-update.txt'), 'remote dev\n');
    run('git', ['add', '-A'], peer);
    run('git', ['commit', '-m', 'feat/remote dev'], peer);
    run('git', ['push', 'origin', 'dev'], peer);

    // Without --accept must fail with exit code 2
    const rejected = runRepos(['sync', '--all', '--json'], wsDir);
    expect(rejected.status).toBe(2);
    expect(JSON.parse(rejected.stderr).error.code).toBe('ACCEPT_REQUIRED');

    // With --accept must update BOTH main (current) AND dev (non-checked-out)
    const ok = runRepos(['sync', '--all', '--accept', '--json'], wsDir);
    expect(ok.status).toBe(0);
    const data = JSON.parse(ok.stdout).data;
    const svc = data.results.find((r: { repo: string }) => r.repo === 'svc-a');
    expect(svc.fetchOk).toBe(true);
    const mainItem = svc.branches.find((b: { branch: string }) => b.branch === 'main');
    const devItem = svc.branches.find((b: { branch: string }) => b.branch === 'dev');
    expect(mainItem.kind).toBe('updated');
    expect(devItem.kind).toBe('updated');
    expect(fs.existsSync(path.join(work, 'main-update.txt'))).toBe(true);
  });

  test('Mode B: detects missing unification repo prompt, links existing unification repo config, and supports --no-root-repo', () => {
    // 1. Create a standalone org repo (no repos.config.json in parent dirs)
    const soloArea = path.join(tmpBase, 'solo-org');
    fs.mkdirSync(soloArea, { recursive: true });
    const { work: subRepo } = initBareAndClone(soloArea, 'billing-api');

    // Before answering, repos reports needsRootRepoPrompt = true for org "my-org"
    const before = runRepos(['--org', 'my-org', '--json'], subRepo);
    expect(before.status).toBe(0);
    const beforeData = JSON.parse(before.stdout).data;
    expect(beforeData.mode).toBe('standalone');
    expect(beforeData.needsRootRepoPrompt).toBe(true);
    expect(beforeData.rootRepo).toBe(null);

    // 2. Create a separate existing unification repo with custom commit separator "::" and ignoreFiles
    const uniRepoDir = path.join(tmpBase, 'my-org-hub');
    fs.mkdirSync(uniRepoDir, { recursive: true });
    run('git', ['init', '-b', 'main'], uniRepoDir);
    fs.writeFileSync(
      path.join(uniRepoDir, 'repos.config.json'),
      JSON.stringify(
        {
          org: 'my-org',
          protectedBranches: ['main', 'release'],
          ignoreFiles: { 'billing-api': ['secret-local.ts'] },
          commit: { separator: '::', types: [{ type: 'feat', description: 'Feature' }] },
        },
        null,
        2
      )
    );

    // Link existing unification repo via CLI
    const linked = runRepos(
      ['init', '--org', 'my-org', '--root-repo', 'my-org-hub', '--root-path', uniRepoDir, '--json'],
      subRepo
    );
    expect(linked.status).toBe(0);
    const linkedData = JSON.parse(linked.stdout).data;
    expect(linkedData.rootRepo).toBe('my-org-hub');
    expect(linkedData.configLoadedFrom).toBe('local');

    // Now needsRootRepoPrompt is false, rootRepo is recorded, and config from unification repo is inherited!
    const after = runRepos(['--org', 'my-org', '--json'], subRepo);
    expect(after.status).toBe(0);
    const afterData = JSON.parse(after.stdout).data;
    expect(afterData.needsRootRepoPrompt).toBe(false);
    expect(afterData.rootRepo).toBe('my-org-hub');

    // Verify inherited config (separator "::" and ignoreFiles) is actually applied in subRepo!
    runRepos(['branch', 'new', 'feat/check-inherit', '--no-pr', '--org', 'my-org'], subRepo);
    fs.writeFileSync(path.join(subRepo, 'feature.ts'), 'export const f = 1;\n');
    fs.writeFileSync(path.join(subRepo, 'secret-local.ts'), 'export const local = true;\n');
    const commitRes = runRepos(['commit', '-m', 'feat: inherited rule', '--no-pull', '--org', 'my-org', '--json'], subRepo);
    expect(commitRes.status).toBe(0);
    const commitData = JSON.parse(commitRes.stdout).data;
    expect(commitData.message).toBe('feat::inherited rule');
    expect(commitData.ignoredFiles).toContain('secret-local.ts');

    // Reset and mark standalone (--no-root-repo)
    const resetRes = runRepos(['init', '--org', 'my-org', '--reset-root', '--json'], subRepo);
    expect(resetRes.status).toBe(0);
    const afterReset = runRepos(['--org', 'my-org', '--json'], subRepo);
    expect(JSON.parse(afterReset.stdout).data.needsRootRepoPrompt).toBe(true);

    const standaloneRes = runRepos(['init', '--org', 'my-org', '--no-root-repo', '--json'], subRepo);
    expect(standaloneRes.status).toBe(0);
    const afterStandalone = runRepos(['--org', 'my-org', '--json'], subRepo);
    expect(JSON.parse(afterStandalone.stdout).data.needsRootRepoPrompt).toBe(false);
    expect(JSON.parse(afterStandalone.stdout).data.rootRepo).toBe(null);
  });

  test('First-run setup check validates git, gh, gh auth, and git identity and persists setup.json', () => {
    const freshDataDir = path.join(tmpBase, 'fresh-setup-data');
    const emptyGitCfg = path.join(tmpBase, 'empty.gitconfig');
    fs.writeFileSync(emptyGitCfg, '');

    // 1. Missing user.name / user.email on first run must fail with PREREQ_FAILED
    const failRun = runRepos(['list', '--org', 'acme-org', '--json'], tmpBase, {
      REPOS_DATA_DIR: freshDataDir,
      GIT_CONFIG_GLOBAL: emptyGitCfg,
      GIT_CONFIG_NOSYSTEM: '1',
    });
    expect(failRun.status).toBe(1);
    const errPayload = JSON.parse(failRun.stderr);
    expect(errPayload.ok).toBe(false);
    expect(errPayload.error.code).toBe('PREREQ_FAILED');
    expect(errPayload.error.details.gitIdentityConfigured).toBe(false);
    expect(fs.existsSync(path.join(freshDataDir, 'setup.json'))).toBe(false);

    // 2. Missing gh auth (isolated empty GH_CONFIG_DIR) is caught by repos setup --check
    const emptyGhDir = path.join(tmpBase, 'empty-gh');
    fs.mkdirSync(emptyGhDir, { recursive: true });
    const noGhAuth = runRepos(['setup', '--check', '--json'], tmpBase, {
      REPOS_DATA_DIR: freshDataDir,
      GH_CONFIG_DIR: emptyGhDir,
      GH_TOKEN: '',
      GITHUB_TOKEN: '',
    });
    expect(noGhAuth.status).toBe(1);
    expect(JSON.parse(noGhAuth.stdout).data.ghAuthenticated).toBe(false);

    // 3. Configure git identity via repos setup --name/--email (into isolated GIT_CONFIG_GLOBAL)
    const cfgRes = runRepos(
      ['setup', '--name', 'Setup Tester', '--email', 'setup@test.dev', '--json'],
      tmpBase,
      {
        REPOS_DATA_DIR: freshDataDir,
        GIT_CONFIG_GLOBAL: emptyGitCfg,
        GIT_CONFIG_NOSYSTEM: '1',
      }
    );
    expect(cfgRes.status).toBe(0);
    const cfgData = JSON.parse(cfgRes.stdout).data;
    expect(cfgData.identity).toEqual({ name: 'Setup Tester', email: 'setup@test.dev' });
    expect(cfgData.report.gitIdentityConfigured).toBe(true);
    expect(fs.existsSync(path.join(freshDataDir, 'setup.json'))).toBe(true);

    // 4. Subsequent run succeeds cleanly without repeating setup failure
    const okRun = runRepos(['list', '--org', 'acme-org', '--json'], tmpBase, {
      REPOS_DATA_DIR: freshDataDir,
      GIT_CONFIG_GLOBAL: emptyGitCfg,
      GIT_CONFIG_NOSYSTEM: '1',
    });
    expect(okRun.status).toBe(0);
    expect(JSON.parse(okRun.stdout).ok).toBe(true);
  }, 15000);

  test('repos list reports branchCount, unpushed commits (↑) and remote behind commits (↓) across ALL branches', () => {
    const wsDir = path.join(tmpBase, 'unpushed-all-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    const { bare, work } = initBareAndClone(wsDir, 'multi-branch-svc');

    // Push 2 new remote commits to main from a peer clone and fetch in work (not pulled yet -> pendingPull = 2)
    const peer = path.join(tmpBase, 'peer-multi-branch');
    run('git', ['clone', bare, peer], tmpBase);
    run('git', ['config', 'user.name', 'Peer'], peer);
    run('git', ['config', 'user.email', 'peer@acme.test'], peer);
    fs.writeFileSync(path.join(peer, 'r1.txt'), 'r1\n');
    run('git', ['add', '-A'], peer);
    run('git', ['commit', '-m', 'feat/r1'], peer);
    fs.writeFileSync(path.join(peer, 'r2.txt'), 'r2\n');
    run('git', ['add', '-A'], peer);
    run('git', ['commit', '-m', 'feat/r2'], peer);
    run('git', ['push', 'origin', 'main'], peer);
    run('git', ['fetch', '--prune'], work);

    // Create two local branches with unpushed commits, then switch back to main
    run('git', ['checkout', '-b', 'feat/a'], work);
    fs.writeFileSync(path.join(work, 'a.txt'), 'a1\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/a1'], work);

    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'feat/b'], work);
    fs.writeFileSync(path.join(work, 'b1.txt'), 'b1\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/b1'], work);
    fs.writeFileSync(path.join(work, 'b2.txt'), 'b2\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/b2'], work);

    // Return to main and leave 1 uncommitted file
    run('git', ['checkout', 'main'], work);
    fs.writeFileSync(path.join(work, 'wip.txt'), 'dirty\n');

    const res = runRepos(['list', '--json'], wsDir);
    expect(res.status).toBe(0);
    const rows = JSON.parse(res.stdout).data.repos as Array<{
      name: string;
      branchCount: number;
      ahead: number;
      unpushedCommits: number;
      unpushedBranches: number;
      pendingPull: number;
      dirty: number;
      pendingPush: number;
    }>;
    const svc = rows.find((r) => r.name === 'multi-branch-svc')!;
    expect(svc.branchCount).toBe(3); // main + feat/a + feat/b
    expect(svc.ahead).toBe(0);
    expect(svc.unpushedCommits).toBe(3);
    expect(svc.unpushedBranches).toBe(2);
    expect(svc.pendingPull).toBe(2);
    expect(svc.dirty).toBe(1);
    expect(svc.pendingPush).toBe(4);

    // Verify per-branch breakdown in "repos branch list --json"
    const brRes = runRepos(['branch', 'list', '--json'], work);
    expect(brRes.status).toBe(0);
    const brList = JSON.parse(brRes.stdout).data.branches as Array<{
      name: string;
      behind: number;
      unpushed: number;
      uncommitted: number;
    }>;
    const bMain = brList.find((b) => b.name === 'main')!;
    const bA = brList.find((b) => b.name === 'feat/a')!;
    const bB = brList.find((b) => b.name === 'feat/b')!;
    expect(bMain.behind).toBe(2);
    expect(bMain.uncommitted).toBe(1);
    expect(bMain.unpushed).toBe(1);
    expect(bA.unpushed).toBe(1);
    expect(bA.behind).toBe(0);
    expect(bB.unpushed).toBe(2);
    expect(bB.behind).toBe(0);
  });

  test('repos to supports toPins, blocks protected/dirty, merges cleanly via temp worktree, resolves conflicts, resets from base and replaces', () => {
    const wsDir = path.join(tmpBase, 'to-branch-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    const { bare, work } = initBareAndClone(wsDir, 'checkout-svc');

    // 1. Pin target branch "test" in .repos.json
    const pin = runRepos(['to', '--pin', 'test', '--json'], work);
    expect(pin.status).toBe(0);
    expect(JSON.parse(pin.stdout).data.toPins).toEqual(['test']);
    expect(JSON.parse(fs.readFileSync(path.join(work, '.repos.json'), 'utf8')).toPins).toEqual(['test']);

    // 2. Protected branch "main" must be rejected
    const prot = runRepos(['to', 'main', '--json'], work);
    expect(prot.status).toBe(2);
    expect(JSON.parse(prot.stderr).error.code).toBe('PROTECTED_BRANCH');

    // 3. Create feat/one and commit a file; dirty worktree must block
    run('git', ['checkout', '-b', 'feat/one'], work);
    fs.writeFileSync(path.join(work, 'one.txt'), 'from one\n');
    const dirtyRes = runRepos(['to', 'test', '--json'], work);
    expect(dirtyRes.status).toBe(1);
    expect(JSON.parse(dirtyRes.stderr).error.code).toBe('DIRTY_WORKTREE');

    // Commit one.txt and push to origin/test (creates origin/test cleanly)
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/one'], work);
    const firstTo = runRepos(['to', 'test', '--json'], work);
    expect(firstTo.status).toBe(0);
    expect(JSON.parse(firstTo.stdout).data.createdRemote).toBe(true);

    // 4. Create feat/two from main (independent file) and SUM (default merge) onto origin/test
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'feat/two'], work);
    fs.writeFileSync(path.join(work, 'two.txt'), 'from two\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/two'], work);

    const mergeTo = runRepos(['to', 'test', '--json'], work);
    expect(mergeTo.status).toBe(0);
    expect(JSON.parse(mergeTo.stdout).data.mode).toBe('merge');

    // Verify origin/test has BOTH one.txt AND two.txt while current branch is still feat/two without one.txt!
    const testFiles = run('git', ['ls-tree', '--name-only', 'origin/test'], work).stdout;
    expect(testFiles).toContain('one.txt');
    expect(testFiles).toContain('two.txt');
    expect(fs.existsSync(path.join(work, 'one.txt'))).toBe(false);

    // 5. Conflict detection + resolution with --on-conflict theirs
    run('git', ['checkout', 'main'], work);
    run('git', ['checkout', '-b', 'feat/conflict'], work);
    fs.writeFileSync(path.join(work, 'one.txt'), 'conflicting change\n');
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'feat/conflict one'], work);

    const conflictRes = runRepos(['to', 'test', '--json'], work);
    expect(conflictRes.status).toBe(3);
    expect(JSON.parse(conflictRes.stderr).error.code).toBe('TO_MERGE_CONFLICT');

    const resolvedRes = runRepos(['to', 'test', '--on-conflict', 'theirs', '--json'], work);
    expect(resolvedRes.status).toBe(0);
    const contentOnTest = run('git', ['show', 'origin/test:one.txt'], work).stdout.trim();
    expect(contentOnTest).toBe('conflicting change');

    // 6. Mode replace: origin/test matches feat/conflict only (no two.txt)
    const repRes = runRepos(['to', 'test', '--mode', 'replace', '--json'], work);
    expect(repRes.status).toBe(0);
    const repFiles = run('git', ['ls-tree', '--name-only', 'origin/test'], work).stdout;
    expect(repFiles).toContain('one.txt');
    expect(repFiles).not.toContain('two.txt');

    // 7. Mode base: reset origin/test cleanly back to origin/main
    const baseRes = runRepos(['to', 'test', '--mode', 'base', '--json'], work);
    expect(baseRes.status).toBe(0);
    const testSha = run('git', ['rev-parse', 'refs/heads/test'], bare).stdout.trim();
    const mainSha = run('git', ['rev-parse', 'refs/heads/main'], bare).stdout.trim();
    expect(testSha).toBe(mainSha);
  });

  test('branch initial focus (.repos/focus/<branch>.json) auto-commits/pushes isolated, respects local overrides, and syncs via repos into', () => {
    const area = path.join(tmpBase, 'default-focus-area');
    fs.mkdirSync(area, { recursive: true });
    const { bare, work } = initBareAndClone(area, 'web-app');
    fs.mkdirSync(path.join(work, 'packages', 'vehiculos'), { recursive: true });
    fs.mkdirSync(path.join(work, 'packages', 'shared'), { recursive: true });

    // Create feature branch and leave an unrelated modified file in working tree
    run('git', ['checkout', '-b', 'feat/vehiculos'], work);
    run('git', ['push', '-u', 'origin', 'feat/vehiculos'], work);
    fs.writeFileSync(path.join(work, 'wip-unrelated.ts'), 'export const wip = true;\n');

    // 1. Set branch initial focus via --default: must create .repos/focus/feat__vehiculos.json,
    //    commit ONLY that file (not wip-unrelated.ts), and push to origin!
    const defRes = runRepos(['focus', 'packages/vehiculos', '--default', '--org', 'acme-org', '--json'], work);
    expect(defRes.status).toBe(0);
    const defData = JSON.parse(defRes.stdout).data;
    expect(defData.relFile).toBe('.repos/focus/feat__vehiculos.json');
    expect(defData.committed).toBe(true);
    expect(defData.pushed).toBe(true);

    const lastCommitted = run('git', ['show', '--name-only', '--pretty=format:', 'HEAD'], work).stdout.trim();
    expect(lastCommitted).toBe('.repos/focus/feat__vehiculos.json');
    // Remote branch has the file too
    const remoteFiles = run('git', ['ls-tree', '-r', '--name-only', 'refs/heads/feat/vehiculos'], bare).stdout;
    expect(remoteFiles).toContain('.repos/focus/feat__vehiculos.json');

    // 2. Fresh user (fresh REPOS_DATA_DIR with no local focus) automatically gets the initial focus!
    const freshData = path.join(tmpBase, 'fresh-focus-user');
    const stAuto = runRepos(['focus', '--status', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    expect(stAuto.status).toBe(0);
    const stAutoData = JSON.parse(stAuto.stdout).data;
    expect(stAutoData.localFocus).toBe(null);
    expect(stAutoData.defaultFocus).toBe('packages/vehiculos');
    expect(stAutoData.focus).toBe('packages/vehiculos');

    // 3. Setting a personal local focus overrides default without changing defaultFocus
    runRepos(['focus', 'packages/shared', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    const stLocal = runRepos(['focus', '--status', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    expect(JSON.parse(stLocal.stdout).data.focus).toBe('packages/shared');
    expect(JSON.parse(stLocal.stdout).data.defaultFocus).toBe('packages/vehiculos');

    // 4. Explicit unfocus sets local override to repo root (focus = null) even though defaultFocus exists
    runRepos(['unfocus', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    const stUnf = runRepos(['focus', '--status', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    expect(JSON.parse(stUnf.stdout).data.focus).toBe(null);

    // 5. "repos into" syncs local focus back to the branch's initial focus and writes REPOS_CD_FILE!
    const cdFile = path.join(tmpBase, 'into-cd.txt');
    const intoRes = runRepos(['into', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
      REPOS_CD_FILE: cdFile,
    });
    expect(intoRes.status).toBe(0);
    expect(JSON.parse(intoRes.stdout).data.focus).toBe('packages/vehiculos');
    expect(fs.readFileSync(cdFile, 'utf8').trim()).toBe(path.join(work, 'packages', 'vehiculos'));

    const stAfterInto = runRepos(['focus', '--status', '--org', 'acme-org', '--json'], work, {
      REPOS_DATA_DIR: freshData,
      REPOS_SKIP_SETUP: '1',
    });
    expect(JSON.parse(stAfterInto.stdout).data.localFocus).toBe('packages/vehiculos');
    expect(JSON.parse(stAfterInto.stdout).data.focus).toBe('packages/vehiculos');
  });

  test('repos config lists [root] first, edits root repos.config.json and sub-repo other branch via worktree with isolated commit & push', () => {
    const wsDir = path.join(tmpBase, 'config-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    run('git', ['config', 'user.name', 'Test Dev'], wsDir);
    run('git', ['config', 'user.email', 'dev@acme.test'], wsDir);
    // Attach bare remote to root workspace repo
    const rootBare = path.join(tmpBase, 'config-ws-bare.git');
    run('git', ['init', '--bare', '-b', 'main', rootBare], tmpBase);
    run('git', ['remote', 'add', 'origin', rootBare], wsDir);
    run('git', ['push', '-u', 'origin', 'main'], wsDir);

    // Add a sub-repo with main and a second branch "develop"
    const { bare: subBare, work: subWork } = initBareAndClone(wsDir, 'api-service');
    run('git', ['checkout', '-b', 'develop'], subWork);
    fs.writeFileSync(path.join(subWork, 'package.json'), JSON.stringify({ name: 'api', scripts: { build: 'echo ok', lint: 'echo lint' } }));
    run('git', ['add', '-A'], subWork);
    run('git', ['commit', '-m', 'chore/pkg'], subWork);
    run('git', ['push', '-u', 'origin', 'develop'], subWork);
    // Switch back to main and leave an unrelated WIP file on main
    run('git', ['checkout', 'main'], subWork);
    fs.writeFileSync(path.join(subWork, 'wip.txt'), 'do not touch\n');

    // 1. repos config --json must list [root] FIRST, then api-service
    const listRes = runRepos(['config', '--json'], wsDir);
    expect(listRes.status).toBe(0);
    const cfgRepos = JSON.parse(listRes.stdout).data.repos as Array<{ name: string; isRoot: boolean }>;
    expect(cfgRepos[0].isRoot).toBe(true);
    expect(cfgRepos.some((r) => !r.isRoot && r.name === 'api-service')).toBe(true);

    // 2. Edit root editor + focusGuard on main -> committed & pushed to rootBare
    const setRoot = runRepos(['config', 'set', 'editor', 'cursor', '--repo', 'root', '--branch', 'main', '--json'], wsDir);
    expect(setRoot.status).toBe(0);
    const setRootData = JSON.parse(setRoot.stdout).data;
    expect(setRootData.committed).toBe(true);
    expect(setRootData.pushed).toBe(true);
    const remoteRootCfg = JSON.parse(run('git', ['show', 'refs/heads/main:repos.config.json'], rootBare).stdout);
    expect(remoteRootCfg.editor).toBe('cursor');

    // 3. Edit NON-CHECKED-OUT branch "develop" of api-service while api-service is on "main" with WIP!
    const setSub = runRepos(
      ['config', 'set', 'auto-repo', 'bun', '--repo', 'api-service', '--branch', 'develop', '--json'],
      wsDir
    );
    expect(setSub.status).toBe(0);
    const setSubData = JSON.parse(setSub.stdout).data;
    expect(setSubData.committed).toBe(true);
    expect(setSubData.pushed).toBe(true);

    // Verify develop on remote has auto-repo.json with bun: true, while main is still checked out with wip.txt intact!
    const remoteAutoRepo = JSON.parse(run('git', ['show', 'refs/heads/develop:auto-repo.json'], subBare).stdout);
    expect(remoteAutoRepo.bun).toBe(true);
    expect(run('git', ['branch', '--show-current'], subWork).stdout.trim()).toBe('main');
    expect(fs.readFileSync(path.join(subWork, 'wip.txt'), 'utf8')).toBe('do not touch\n');
    expect(fs.existsSync(path.join(subWork, 'auto-repo.json'))).toBe(false);

    // 4. repos config show --repo api-service --branch develop reflects bun
    const showSub = runRepos(['config', 'show', '--repo', 'api-service', '--branch', 'develop', '--json'], wsDir);
    expect(showSub.status).toBe(0);
    expect(JSON.parse(showSub.stdout).data.autoRepoManager).toBe('bun');
  });

  test('focusGuard=block prevents committing files outside focused subfolder unless --allow-outside-focus is passed', () => {
    const wsDir = path.join(tmpBase, 'focus-guard-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    run('git', ['config', 'user.name', 'Test Dev'], wsDir);
    run('git', ['config', 'user.email', 'dev@acme.test'], wsDir);

    // Set focusGuard=block on root config (no remote -> --no-push)
    const setGuard = runRepos(
      ['config', 'set', 'focusGuard', 'block', '--repo', 'root', '--branch', 'main', '--no-push', '--json'],
      wsDir
    );
    expect(setGuard.status).toBe(0);

    const { work } = initBareAndClone(wsDir, 'guarded-app');
    fs.mkdirSync(path.join(work, 'apps', 'web'), { recursive: true });
    fs.mkdirSync(path.join(work, 'apps', 'api'), { recursive: true });
    run('git', ['checkout', '-b', 'feat/web-only'], work);
    run('git', ['push', '-u', 'origin', 'feat/web-only'], work);

    // Focus on apps/web
    const foc = runRepos(['focus', 'apps/web', '--no-cd', '--json'], work);
    expect(foc.status).toBe(0);

    // Modify a file OUTSIDE apps/web (in apps/api)
    fs.writeFileSync(path.join(work, 'apps', 'api', 'leak.ts'), 'export const leak = 1;\n');

    // Commit must be blocked with OUTSIDE_FOCUS
    const blocked = runRepos(['commit', '-m', 'feat/accidental api edit', '--no-pull', '--no-hooks', '--json'], work);
    expect(blocked.status).toBe(1);
    expect(JSON.parse(blocked.stderr).error.code).toBe('OUTSIDE_FOCUS');

    // With --allow-outside-focus it succeeds
    const allowed = runRepos(
      ['commit', '-m', 'feat/intentional api edit', '--allow-outside-focus', '--no-pull', '--no-hooks', '--json'],
      work
    );
    expect(allowed.status).toBe(0);
    expect(JSON.parse(allowed.stdout).data.committedCount).toBe(1);
  });

  test('Nx repos silently auto-install root dependencies on show/focus/pull when outdated or another module changes, and skip when up-to-date', () => {
    const wsDir = path.join(tmpBase, 'nx-auto-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);

    // Create stub pnpm & npm binaries in a temp bin dir to record installs without hitting the registry
    const fakeBin = path.join(tmpBase, 'fake-nx-bin');
    fs.mkdirSync(fakeBin, { recursive: true });
    const logFile = path.join(tmpBase, 'nx-install-calls.log');
    const stubScript = (mgr: string) => `#!/bin/sh
echo "${mgr}|$PWD|$*" >> "${logFile}"
mkdir -p "$PWD/node_modules"
exit 0
`;
    fs.writeFileSync(path.join(fakeBin, 'pnpm'), stubScript('pnpm'), { mode: 0o755 });
    fs.writeFileSync(path.join(fakeBin, 'npm'), stubScript('npm'), { mode: 0o755 });

    const nxEnv = {
      PATH: `${fakeBin}:${process.env.PATH || ''}`,
      REPOS_NX_SYNC_FOREGROUND: '1',
    };

    // 1. Create a NON-Nx repo AND an Nx monorepo before initializing workspace state
    const { work: plainWork } = initBareAndClone(wsDir, 'plain-svc');
    fs.writeFileSync(path.join(plainWork, 'package.json'), JSON.stringify({ name: 'plain' }));
    run('git', ['add', '-A'], plainWork);
    run('git', ['commit', '-m', 'chore/pkg'], plainWork);
    run('git', ['push', 'origin', 'main'], plainWork);

    // 2. Create an Nx monorepo configured with pnpm (auto-repo.json + nx.json + apps/web + libs/shared)
    const { bare: nxBare, work: nxWork } = initBareAndClone(wsDir, 'nx-monorepo');
    fs.mkdirSync(path.join(nxWork, 'apps', 'web'), { recursive: true });
    fs.mkdirSync(path.join(nxWork, 'libs', 'shared'), { recursive: true });
    fs.writeFileSync(path.join(nxWork, '.gitignore'), 'node_modules/\n');
    fs.writeFileSync(path.join(nxWork, 'nx.json'), JSON.stringify({ npmScope: 'acme' }));
    fs.writeFileSync(path.join(nxWork, 'package.json'), JSON.stringify({ name: 'nx-root', devDependencies: { nx: '19.0.0' } }));
    fs.writeFileSync(path.join(nxWork, 'auto-repo.json'), JSON.stringify({ pnpm: true }));
    fs.writeFileSync(path.join(nxWork, 'apps', 'web', 'package.json'), JSON.stringify({ name: '@acme/web', dependencies: {} }));
    fs.writeFileSync(path.join(nxWork, 'libs', 'shared', 'package.json'), JSON.stringify({ name: '@acme/shared', dependencies: {} }));
    run('git', ['add', '-A'], nxWork);
    run('git', ['commit', '-m', 'chore/init nx'], nxWork);
    run('git', ['push', 'origin', 'main'], nxWork);

    // Non-Nx repo -> must NOT trigger any install
    const showPlain = runRepos(['show', 'plain-svc', '--json'], wsDir, nxEnv);
    expect(showPlain.status).toBe(0);
    expect(fs.existsSync(logFile)).toBe(false);

    // Trigger #1: repos show nx-monorepo -> runs pnpm install silently in root (JSON stdout stays pure!)
    const showNx = runRepos(['show', 'nx-monorepo', '--json'], wsDir, nxEnv);
    expect(showNx.status).toBe(0);
    expect(JSON.parse(showNx.stdout).ok).toBe(true);
    expect(fs.existsSync(path.join(nxWork, 'node_modules'))).toBe(true);
    let calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(1);
    expect(calls[0]).toBe(`pnpm|${nxWork}|install`);
    // git status must stay clean (state lives in .git/)
    expect(run('git', ['status', '--porcelain'], nxWork).stdout.trim()).toBe('');

    // Trigger #2: focusing apps/web when already up-to-date must NOT re-run pnpm install!
    const focusNx = runRepos(['focus', 'apps/web', '--no-cd', '--json'], nxWork, nxEnv);
    expect(focusNx.status).toBe(0);
    calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(1);

    // Trigger #3: peer pushes a dependency change in ANOTHER module (libs/shared/package.json)
    const peer = path.join(tmpBase, 'nx-peer');
    run('git', ['clone', nxBare, peer], tmpBase);
    run('git', ['config', 'user.name', 'Peer'], peer);
    run('git', ['config', 'user.email', 'peer@acme.test'], peer);
    fs.writeFileSync(
      path.join(peer, 'libs', 'shared', 'package.json'),
      JSON.stringify({ name: '@acme/shared', dependencies: { zod: '^3.23.0' } })
    );
    run('git', ['add', '-A'], peer);
    run('git', ['commit', '-m', 'feat/add zod to shared'], peer);
    run('git', ['push', 'origin', 'main'], peer);

    // Trigger #4: repos sync pulls the other module's change and triggers root pnpm install via detached background worker!
    const syncRes = runRepos(['sync', '--json'], wsDir, { PATH: nxEnv.PATH });
    expect(syncRes.status).toBe(0);
    // Poll briefly for detached background worker (__nx-sync) to finish
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean);
      if (lines.length >= 2) break;
      Bun.sleepSync(80);
    }
    calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(2);
    expect(calls[1]).toBe(`pnpm|${nxWork}|install`);

    // Subsequent call is a NO-OP again!
    const statusAgain = runRepos(['focus', '--status', '--json'], nxWork, nxEnv);
    expect(statusAgain.status).toBe(0);
    calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(2);

    // 5. Explicit stack override via repos config set stack:
    //    - Setting stack=none on nx-monorepo disables Nx auto-install even if node_modules is removed
    const setNone = runRepos(['config', 'set', 'stack', 'none', '--repo', 'nx-monorepo', '--branch', 'main', '--json'], wsDir, nxEnv);
    expect(setNone.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(nxWork, '.repos.json'), 'utf8')).stack).toBe('none');
    fs.rmSync(path.join(nxWork, 'node_modules'), { recursive: true, force: true });
    runRepos(['show', 'nx-monorepo', '--json'], wsDir, nxEnv);
    calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(2);

    //    - Setting stack=nx on plain-svc (no nx.json) enables Nx auto-install on show!
    const setNx = runRepos(['config', 'set', 'stack', 'nx', '--repo', 'plain-svc', '--branch', 'main', '--json'], wsDir, nxEnv);
    expect(setNx.status).toBe(0);
    const showPlainAsNx = runRepos(['show', 'plain-svc', '--json'], wsDir, nxEnv);
    expect(showPlainAsNx.status).toBe(0);
    calls = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    expect(calls.length).toBe(3);
    expect(calls[2]).toBe(`npm|${plainWork}|install`);
  });

  test('verb-first branch shortcuts (new/delete branch) and top-level PR shortcuts (review/inbox/returned) work', () => {
    // Help surfaces all new shortcuts
    const h = runRepos(['help'], tmpBase);
    expect(h.status).toBe(0);
    expect(h.stdout).toContain('new');
    expect(h.stdout).toContain('delete');
    expect(h.stdout).toContain('review');
    expect(h.stdout).toContain('inbox');
    expect(h.stdout).toContain('returned');

    expect(runRepos(['help', 'new'], tmpBase).stdout).toContain('branch');
    expect(runRepos(['help', 'new'], tmpBase).stdout).toContain('pr');
    expect(runRepos(['help', 'delete'], tmpBase).stdout).toContain('branch');
    expect(runRepos(['help', 'review'], tmpBase).stdout).toContain('--reviewer');
    expect(runRepos(['help', 'inbox'], tmpBase).stdout).toContain('--merge');
    expect(runRepos(['help', 'returned'], tmpBase).stdout).toContain('--resume');

    // End-to-end: repos new branch + repos delete branch on a fresh repo
    const base = path.join(tmpBase, 'shortcut-ws');
    fs.mkdirSync(base, { recursive: true });
    const { work } = initBareAndClone(base, 'shortcut-repo');

    const created = runRepos(['new', 'branch', 'feat/shortcut-test', '--no-pr', '--json'], work);
    expect(created.status).toBe(0);
    const createdJson = JSON.parse(created.stdout);
    expect(createdJson.ok).toBe(true);
    expect(createdJson.data.branch).toBe('feat/shortcut-test');
    expect(run('git', ['branch', '--show-current'], work).stdout.trim()).toBe('feat/shortcut-test');

    // Top-level `repos review` without --reviewer in non-TTY hits the exact PR review handler
    const revErr = runRepos(['review', '--json'], work);
    expect(revErr.status).toBe(2);
    expect(JSON.parse(revErr.stderr).error.message).toContain('--reviewer');

    // Delete via `repos delete branch <name> -y`
    const deleted = runRepos(['delete', 'branch', 'feat/shortcut-test', '-y', '--json'], work);
    expect(deleted.status).toBe(0);
    const deletedJson = JSON.parse(deleted.stdout);
    expect(deletedJson.ok).toBe(true);
    expect(deletedJson.data.deletedLocal).toBe(true);
    expect(deletedJson.data.deletedRemote).toBe(true);
    expect(run('git', ['branch', '--show-current'], work).stdout.trim()).toBe('main');
  });

  test('docs/install.ps1 is pure ASCII without UTF-8 BOM for Windows PowerShell 5.1 irm | iex', () => {
    const raw = fs.readFileSync(path.join(ROOT_DIR, 'docs', 'install.ps1'));
    expect(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf).toBe(false);
    const nonAsciiIndex = raw.findIndex((b) => b > 127);
    expect(nonAsciiIndex).toBe(-1);
    expect(raw.toString('utf8').startsWith('# Auto-instalador')).toBe(true);
  });

  test('runNpmScripts surfaces stderr tail when quiet=true and serializes via Nx install lock', () => {
    const wsDir = path.join(tmpBase, 'auto-script-err-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    const { work } = initBareAndClone(wsDir, 'hook-app');

    // Create a failing npm script that writes to stderr
    fs.writeFileSync(
      path.join(work, 'package.json'),
      JSON.stringify({
        name: 'hook-app',
        scripts: {
          openapi: 'node -e "console.error(\'SyntaxError: Unexpected end of input in @orval/core\'); process.exit(1)"',
          okhook: 'node -e "process.exit(0)"',
        },
      })
    );

    // 1. Failing script in quiet mode must include stderr detail and --no-hooks tip
    let caughtMsg = '';
    try {
      runNpmScripts(work, ['openapi'], 'commands_down', { nonInteractive: true, quiet: true });
    } catch (e) {
      caughtMsg = (e as Error).message;
    }
    expect(caughtMsg).toContain('npm run openapi');
    expect(caughtMsg).toContain('Unexpected end of input');
    expect(caughtMsg).toContain('--no-hooks');

    // 2. withNxInstallLock holds and releases the lock around foreground scripts
    let lockedInside = false;
    withNxInstallLock(work, () => {
      lockedInside = isNxInstallRunning(work);
    });
    expect(lockedInside).toBe(true);
    expect(isNxInstallRunning(work)).toBe(false);

    // 3. Stale lock with dead PID is automatically cleaned up
    const lock = acquireNxLock(work);
    expect(lock).not.toBeNull();
    fs.writeFileSync(lock!, JSON.stringify({ pid: 99999999, startedAt: Date.now() }));
    expect(isNxInstallRunning(work)).toBe(false);
    releaseNxLock(lock);
  });

  test('resolveBranchPr and markPrReadyIfDraft recover cleanly when cached PR was closed or deleted', () => {
    const wsDir = path.join(tmpBase, 'stale-pr-cache-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    const { work } = initBareAndClone(wsDir, 'pr-cache-repo');
    run('git', ['checkout', '-b', 'feat/recreated-pr'], work);
    run('git', ['push', '-u', 'origin', 'feat/recreated-pr'], work);

    const fakeBin = path.join(tmpBase, 'fake-gh-stale-pr');
    fs.mkdirSync(fakeBin, { recursive: true });
    const modeFile = path.join(tmpBase, 'fake-gh-mode.txt');
    fs.writeFileSync(
      path.join(fakeBin, 'gh'),
      `#!/bin/sh
MODE="$(cat "${modeFile}")"
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  if [ "$MODE" = "deleted" ]; then
    echo "no pull requests found for branch or id" >&2
    exit 1
  fi
  if [ "$MODE" = "replaced" ]; then
    if [ "$3" = "10" ]; then
      echo '{"number":10,"url":"https://github.com/acme/repo/pull/10","title":"Old","isDraft":false,"state":"CLOSED","baseRefName":"main"}'
      exit 0
    fi
    echo '{"number":11,"url":"https://github.com/acme/repo/pull/11","title":"New PR","isDraft":true,"state":"OPEN","baseRefName":"main"}'
    exit 0
  fi
fi
if [ "$1" = "pr" ] && [ "$2" = "list" ]; then
  if [ "$MODE" = "replaced" ]; then
    echo '[{"number":11,"url":"https://github.com/acme/repo/pull/11","title":"New PR","isDraft":true,"state":"OPEN","baseRefName":"main"}]'
    exit 0
  fi
  echo '[]'
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "ready" ]; then
  if [ "$MODE" = "deleted" ]; then
    echo "Could not resolve to a PullRequest with the number of 10." >&2
    exit 1
  fi
  exit 0
fi
exit 1
`,
      { mode: 0o755 }
    );

    const prevPath = process.env.PATH;
    process.env.PATH = `${fakeBin}:${prevPath || ''}`;
    try {
      const ctx = resolveWorkspaceContext({ cwd: work, orgOverride: 'acme-org' });

      // Case 1: Cached PR #10 was deleted on GitHub -> resolveBranchPr clears stale id (preserves base) & markPrReadyIfDraft does not warn
      savePrCacheEntry(work, 'feat/recreated-pr', {
        id: 10,
        url: 'https://github.com/acme/repo/pull/10',
        title: 'Deleted PR',
        base: 'main',
        draft: true,
        state: 'OPEN',
      });
      fs.writeFileSync(modeFile, 'deleted');

      const readyDeleted = markPrReadyIfDraft(ctx, work, 'feat/recreated-pr', true);
      expect(readyDeleted.changed).toBe(false);
      expect(readyDeleted.warning).toBeUndefined();
      const cacheAfterDelete = loadPrCache(work)['feat/recreated-pr'];
      expect(cacheAfterDelete?.id).toBeUndefined();
      expect(cacheAfterDelete?.base).toBe('main');

      // Case 2: Cached PR #10 was closed and PR #11 was opened on the same branch -> resolves to #11!
      savePrCacheEntry(work, 'feat/recreated-pr', {
        id: 10,
        url: 'https://github.com/acme/repo/pull/10',
        title: 'Old Closed PR',
        base: 'main',
        draft: false,
        state: 'CLOSED',
      });
      fs.writeFileSync(modeFile, 'replaced');

      const resolved = resolveBranchPr(work, 'feat/recreated-pr', true);
      expect(resolved?.id).toBe(11);
      expect(resolved?.state).toBe('OPEN');
      expect(loadPrCache(work)['feat/recreated-pr']?.id).toBe(11);
    } finally {
      process.env.PATH = prevPath;
    }
  });

  test('monorepo focusGuard=block prevents branch/PR/commit without component focus and auto-infers focus from subfolder', () => {
    const wsDir = path.join(tmpBase, 'focus-branch-guard-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runRepos(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    run('git', ['config', 'user.name', 'Test Dev'], wsDir);
    run('git', ['config', 'user.email', 'dev@acme.test'], wsDir);
    expect(
      runRepos(['config', 'set', 'focusGuard', 'block', '--repo', 'root', '--branch', 'main', '--no-push', '--json'], wsDir).status
    ).toBe(0);

    const { work } = initBareAndClone(wsDir, 'frontend-nx');
    fs.mkdirSync(path.join(work, 'packages', 'vehiculos'), { recursive: true });
    fs.mkdirSync(path.join(work, 'packages', 'billing'), { recursive: true });
    fs.writeFileSync(path.join(work, 'nx.json'), JSON.stringify({ npmScope: 'flotip' }));
    fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ name: 'frontend-nx', devDependencies: { nx: '19.0.0' } }));
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'chore/init nx'], work);
    run('git', ['push', 'origin', 'main'], work);

    // 1. Creating a branch from repo root without --focus must be blocked (NO_FOCUS_SET)
    const blockedBranch = runRepos(
      ['new', 'branch', 'feat/root-mistake', '--no-pr', '--json'],
      work,
      { REPOS_DISABLE_NX_AUTO: '1' }
    );
    expect(blockedBranch.status).toBe(1);
    expect(JSON.parse(blockedBranch.stderr).error.code).toBe('NO_FOCUS_SET');

    // 2. Creating a branch from INSIDE packages/vehiculos auto-infers focus and succeeds!
    const inferredBranch = runRepos(
      ['new', 'branch', 'feat/vehiculos-ui', '--no-pr', '--json'],
      path.join(work, 'packages', 'vehiculos'),
      { REPOS_DISABLE_NX_AUTO: '1' }
    );
    expect(inferredBranch.status).toBe(0);
    const inferredData = JSON.parse(inferredBranch.stdout).data;
    expect(inferredData.focus).toBe('packages/vehiculos');

    // 3. Creating a branch from repo root with explicit --focus works too
    run('git', ['checkout', 'main'], work);
    const explicitBranch = runRepos(
      ['new', 'branch', 'feat/billing-ui', '--focus', 'packages/billing', '--no-pr', '--json'],
      work,
      { REPOS_DISABLE_NX_AUTO: '1' }
    );
    expect(explicitBranch.status).toBe(0);
    expect(JSON.parse(explicitBranch.stdout).data.focus).toBe('packages/billing');

    // 4. Attempting `repos new pr` on main -> main fails fast with SAME_BRANCH_PR
    run('git', ['checkout', 'main'], work);
    const samePr = runRepos(['new', 'pr', '--json'], work, { REPOS_DISABLE_NX_AUTO: '1' });
    expect(samePr.status).toBe(1);
    expect(JSON.parse(samePr.stderr).error.code).toBe('SAME_BRANCH_PR');

    // 5. Creating a branch without focus using --allow-outside-focus succeeds, then PR create without focus is blocked unless --allow-outside-focus
    const bypassBranch = runRepos(
      ['new', 'branch', 'feat/global-config', '--no-pr', '--allow-outside-focus', '--json'],
      work,
      { REPOS_DISABLE_NX_AUTO: '1' }
    );
    expect(bypassBranch.status).toBe(0);
    const blockedPr = runRepos(['new', 'pr', '--json'], work, { REPOS_DISABLE_NX_AUTO: '1' });
    expect(blockedPr.status).toBe(1);
    expect(JSON.parse(blockedPr.stderr).error.code).toBe('NO_FOCUS_SET');
  });

  test('repos pull runs Nx install synchronously BEFORE commands_down so generated node_modules/@api is never pruned afterward', () => {
    const wsDir = path.join(tmpBase, 'nx-pull-order-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    const { work } = initBareAndClone(wsDir, 'nx-openapi-app');

    // Configure Nx monorepo with commands_down: ["openapi"] (no auto-repo.json)
    fs.writeFileSync(path.join(work, 'nx.json'), '{}\n');
    fs.mkdirSync(path.join(work, 'packages', 'app-a'), { recursive: true });
    fs.writeFileSync(
      path.join(work, 'package.json'),
      JSON.stringify(
        {
          name: '@org/source',
          private: true,
          workspaces: ['packages/*'],
          scripts: {
            openapi:
              'node -e "const fs=require(\'fs\'); fs.mkdirSync(\'node_modules/@api\',{recursive:true}); fs.writeFileSync(\'node_modules/@api/api.js\',\'export default {};\\n\'); fs.appendFileSync(\'.order.log\',\'openapi\\n\');"',
          },
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(work, 'packages', 'app-a', 'package.json'),
      JSON.stringify({ name: '@org/app-a', version: '0.0.0', private: true }, null, 2)
    );
    fs.writeFileSync(
      path.join(work, 'auto.json'),
      JSON.stringify({ commands_up: [], commands_down: ['openapi'] }, null, 2)
    );
    run('git', ['add', '-A'], work);
    run('git', ['commit', '-m', 'chore: add nx + auto.json'], work);
    run('git', ['push', 'origin', 'main'], work);

    // Run `repos pull --json` with Nx auto-install enabled (NOT disabled!)
    const pullRes = runRepos(['pull', '--json'], work);
    expect(pullRes.status).toBe(0);
    const pullData = JSON.parse(pullRes.stdout).data;
    expect(pullData.hooksRun).toEqual(['openapi']);
    expect(pullData.installedManager).toBe('npm install');

    // `node_modules/@api/api.js` created by `openapi` MUST exist and remain intact (not pruned by a late npm install)
    expect(fs.existsSync(path.join(work, 'node_modules', '@api', 'api.js'))).toBe(true);
    // And the workspace package symlink MUST also exist (proving npm install actually ran first)
    expect(fs.existsSync(path.join(work, 'node_modules', '@org', 'app-a'))).toBe(true);
    // And Nx root state is already recorded as up-to-date so no late background install will trigger
    expect(fs.existsSync(path.join(work, '.git', 'repos-nx-install.json'))).toBe(true);
  });
});
