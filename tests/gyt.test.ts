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
const BIN_PATH = path.join(ROOT_DIR, 'dist', process.platform === 'win32' ? 'gyt.exe' : 'gyt');

let tmpBase = '';

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GYT_DATA_DIR: path.join(tmpBase, 'gyt-data'), ...env },
  });
}

function runGyt(args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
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
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'gyt-test-'));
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

describe('compiled gyt binary (non-TTY integration)', () => {
  test('--version and help commands work cleanly', () => {
    const v = runGyt(['--version'], tmpBase);
    expect(v.status).toBe(0);
    expect(v.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);

    const h = runGyt(['help'], tmpBase);
    expect(h.status).toBe(0);
    expect(h.stdout).toContain('unfocus');
    expect(h.stdout).toContain('doctor');
    expect(h.stdout).toContain('branch');
    expect(h.stdout).toContain('pr');

    const hPr = runGyt(['help', 'pr'], tmpBase);
    expect(hPr.status).toBe(0);
    expect(hPr.stdout).toContain('review');
    expect(hPr.stdout).toContain('inbox');
    expect(hPr.stdout).toContain('returned');
  });

  test('Mode A: gyt init root creates unified repo and excludes nested sub-repos', () => {
    const wsDir = path.join(tmpBase, 'unified-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    // Create a nested sub-repo inside wsDir first
    const subDir = path.join(wsDir, 'sub-service');
    fs.mkdirSync(subDir, { recursive: true });
    run('git', ['init', '-b', 'main'], subDir);
    fs.writeFileSync(path.join(subDir, 'index.ts'), 'export const x = 1;\n');

    const res = runGyt(['init', 'root', '--org', 'acme-org', '--dir', wsDir, '--json'], tmpBase);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.data.existingSubReposExcluded).toContain('sub-service');
    expect(fs.existsSync(path.join(wsDir, 'repos.config.json'))).toBe(true);

    // Ensure git status in parent does NOT show sub-service as untracked!
    const status = run('git', ['status', '--porcelain'], wsDir);
    expect(status.stdout).not.toContain('sub-service');
  });

  test('focus, unfocus, drill-down dirs, and versioned .gyt.json pins', () => {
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

    // Pin via CLI --pin (writes .gyt.json)
    const pinRes = runGyt(['focus', '--pin', 'packages/vehiculos', '--org', 'acme-org', '--json'], work);
    expect(pinRes.status).toBe(0);
    expect(fs.existsSync(path.join(work, '.gyt.json'))).toBe(true);
    expect(getFocusPins(work)).toEqual(['packages/vehiculos']);

    // Toggle pin removes it cleanly
    const toggled = toggleFocusPin(work, 'packages/vehiculos');
    expect(toggled.pinned).toBe(false);
    expect(getFocusPins(work)).toEqual([]);

    // Set focus + verify status + unfocus
    const setRes = runGyt(['focus', 'packages/vehiculos', '--org', 'acme-org', '--json'], work);
    expect(setRes.status).toBe(0);
    expect(JSON.parse(setRes.stdout).data.focus).toBe('packages/vehiculos');

    const stRes = runGyt(['focus', '--status', '--org', 'acme-org', '--json'], work);
    expect(stRes.status).toBe(0);
    expect(JSON.parse(stRes.stdout).data.focus).toBe('packages/vehiculos');

    const unfRes = runGyt(['unfocus', '--org', 'acme-org', '--json'], work);
    expect(unfRes.status).toBe(0);
    expect(JSON.parse(unfRes.stdout).data.focus).toBe(null);
    expect(JSON.parse(unfRes.stdout).data.hadFocus).toBe(true);
  });

  test('branch new (--no-pr), commit with ignoreFiles, pull, and doctor --fix', () => {
    const wsDir = path.join(tmpBase, 'flow-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runGyt(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
    // Add ignoreFiles rule for api-service
    const cfgPath = path.join(wsDir, 'repos.config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.ignoreFiles['api-service'] = ['local.config.ts'];
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

    const { work } = initBareAndClone(wsDir, 'api-service');
    // Create branch without PR
    const mk = runGyt(['branch', 'new', 'feat/demo', '--no-pr', '-m', 'chore/init demo', '--json'], work);
    expect(mk.status).toBe(0);
    expect(JSON.parse(mk.stdout).data.branch).toBe('feat/demo');

    // Modify normal file + ignored file
    fs.writeFileSync(path.join(work, 'app.ts'), 'export const ok = true;\n');
    fs.writeFileSync(path.join(work, 'local.config.ts'), 'export const port = 9999;\n');

    const cm = runGyt(['commit', '-m', 'feat: add app', '--no-pull', '--json'], work);
    expect(cm.status).toBe(0);
    const cmData = JSON.parse(cm.stdout).data;
    expect(cmData.message).toBe('feat/add app');
    expect(cmData.ignoredFiles).toContain('local.config.ts');

    // local.config.ts must still be untracked/local, not committed
    const committedFiles = run('git', ['show', '--name-only', '--pretty=format:', 'HEAD'], work).stdout;
    expect(committedFiles).toContain('app.ts');
    expect(committedFiles).not.toContain('local.config.ts');

    // Pull with --no-install --no-hooks
    const pl = runGyt(['pull', '--no-install', '--no-hooks', '--json'], work);
    expect(pl.status).toBe(0);

    // Doctor detects sensitive .env file and fixes it via --fix
    fs.writeFileSync(path.join(work, '.env'), 'SECRET=123\n');
    const doc = runGyt(['doctor', '--no-network', '--json'], work);
    expect(doc.status).toBe(0);
    const issues = JSON.parse(doc.stdout).data.issues as Array<{ code: string }>;
    expect(issues.some((i) => i.code === 'SENSITIVE_FILES_IN_WORKTREE')).toBe(true);

    const fix = runGyt(['doctor', '--no-network', '--fix', 'sensitive:gitignore', '--json'], work);
    expect(fix.status).toBe(0);
    expect(fs.readFileSync(path.join(work, '.gitignore'), 'utf8')).toContain('.env');
  });

  test('gyt repo sync --all requires --accept without TTY and updates all branches safely', () => {
    const wsDir = path.join(tmpBase, 'mass-sync-ws');
    fs.mkdirSync(wsDir, { recursive: true });
    runGyt(['init', 'root', '--org', 'acme-org', '--dir', wsDir], tmpBase);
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
    const rejected = runGyt(['repo', 'sync', '--all', '--json'], wsDir);
    expect(rejected.status).toBe(2);
    expect(JSON.parse(rejected.stderr).error.code).toBe('ACCEPT_REQUIRED');

    // With --accept must update BOTH main (current) AND dev (non-checked-out)
    const ok = runGyt(['repo', 'sync', '--all', '--accept', '--json'], wsDir);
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

    // Before answering, gyt reports needsRootRepoPrompt = true for org "my-org"
    const before = runGyt(['--org', 'my-org', '--json'], subRepo);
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
    const linked = runGyt(
      ['init', '--org', 'my-org', '--root-repo', 'my-org-hub', '--root-path', uniRepoDir, '--json'],
      subRepo
    );
    expect(linked.status).toBe(0);
    const linkedData = JSON.parse(linked.stdout).data;
    expect(linkedData.rootRepo).toBe('my-org-hub');
    expect(linkedData.configLoadedFrom).toBe('local');

    // Now needsRootRepoPrompt is false, rootRepo is recorded, and config from unification repo is inherited!
    const after = runGyt(['--org', 'my-org', '--json'], subRepo);
    expect(after.status).toBe(0);
    const afterData = JSON.parse(after.stdout).data;
    expect(afterData.needsRootRepoPrompt).toBe(false);
    expect(afterData.rootRepo).toBe('my-org-hub');

    // Verify inherited config (separator "::" and ignoreFiles) is actually applied in subRepo!
    runGyt(['branch', 'new', 'feat/check-inherit', '--no-pr', '--org', 'my-org'], subRepo);
    fs.writeFileSync(path.join(subRepo, 'feature.ts'), 'export const f = 1;\n');
    fs.writeFileSync(path.join(subRepo, 'secret-local.ts'), 'export const local = true;\n');
    const commitRes = runGyt(['commit', '-m', 'feat: inherited rule', '--no-pull', '--org', 'my-org', '--json'], subRepo);
    expect(commitRes.status).toBe(0);
    const commitData = JSON.parse(commitRes.stdout).data;
    expect(commitData.message).toBe('feat::inherited rule');
    expect(commitData.ignoredFiles).toContain('secret-local.ts');

    // Reset and mark standalone (--no-root-repo)
    const resetRes = runGyt(['init', '--org', 'my-org', '--reset-root', '--json'], subRepo);
    expect(resetRes.status).toBe(0);
    const afterReset = runGyt(['--org', 'my-org', '--json'], subRepo);
    expect(JSON.parse(afterReset.stdout).data.needsRootRepoPrompt).toBe(true);

    const standaloneRes = runGyt(['init', '--org', 'my-org', '--no-root-repo', '--json'], subRepo);
    expect(standaloneRes.status).toBe(0);
    const afterStandalone = runGyt(['--org', 'my-org', '--json'], subRepo);
    expect(JSON.parse(afterStandalone.stdout).data.needsRootRepoPrompt).toBe(false);
    expect(JSON.parse(afterStandalone.stdout).data.rootRepo).toBe(null);
  });
});
