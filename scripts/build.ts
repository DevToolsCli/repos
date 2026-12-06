#!/usr/bin/env bun
import fs from 'node:fs';
import path from 'node:path';
import type { BunPlugin } from 'bun';

const rootDir = path.resolve(import.meta.dir, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
  version: string;
};
const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const stubDevtoolsPlugin: BunPlugin = {
  name: 'stub-react-devtools-core',
  setup(build) {
    build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
      path: 'react-devtools-core',
      namespace: 'stub',
    }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export default { connectToDevTools() {} };',
      loader: 'js',
    }));
  },
};

type TargetSpec = {
  key: 'linux' | 'windows';
  bunTarget: 'bun-linux-x64' | 'bun-windows-x64';
  outfile: string;
};

const ALL_TARGETS: TargetSpec[] = [
  { key: 'linux', bunTarget: 'bun-linux-x64', outfile: path.join(distDir, 'repos') },
  { key: 'windows', bunTarget: 'bun-windows-x64', outfile: path.join(distDir, 'repos.exe') },
];

const targetArg = process.argv.find((a) => a.startsWith('--target='));
const requested = targetArg ? targetArg.slice('--target='.length) : 'all';
const targets =
  requested === 'all'
    ? ALL_TARGETS
    : ALL_TARGETS.filter((t) => t.key === requested);

if (targets.length === 0) {
  console.error(`Unknown target "${requested}". Use linux, windows, or all.`);
  process.exit(1);
}

for (const t of targets) {
  console.log(`Building ${t.key} (${t.bunTarget}) -> ${path.relative(rootDir, t.outfile)}...`);
  const result = await Bun.build({
    entrypoints: [path.join(rootDir, 'src', 'index.tsx')],
    plugins: [stubDevtoolsPlugin],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env.DEV': JSON.stringify('false'),
      '__REPOS_VERSION__': JSON.stringify(pkg.version),
    },
    compile: {
      target: t.bunTarget,
      outfile: t.outfile,
    },
  });

  if (!result.success) {
    console.error(`Build failed for ${t.key}:`);
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  const stat = fs.statSync(t.outfile);
  const mb = (stat.size / (1024 * 1024)).toFixed(1);
  console.log(`  OK: ${path.relative(rootDir, t.outfile)} (${mb} MB)`);
}
