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

    // Ensure git status in parent does NOT show sub-service as untracked!
    const status = run('git', ['status', '--porcelain'], wsDir);
    expect(status.stdout).not.toContain('sub-service');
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
});
