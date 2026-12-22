#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const extRoot = path.resolve(import.meta.dir, '..');
const repoRoot = path.resolve(extRoot, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
  version: string;
};
const extPkgPath = path.join(extRoot, 'package.json');
const extPkg = JSON.parse(fs.readFileSync(extPkgPath, 'utf8')) as {
  name: string;
  publisher: string;
  displayName: string;
  description: string;
  version: string;
};

// Keep extension version synchronized with CLI version
if (extPkg.version !== rootPkg.version) {
  extPkg.version = rootPkg.version;
  fs.writeFileSync(extPkgPath, JSON.stringify(extPkg, null, 2) + '\n', 'utf8');
}

const outDir = path.join(extRoot, 'dist');
fs.mkdirSync(outDir, { recursive: true });

console.log('Bundling VS Code extension host -> vscode-extension/dist/extension.js...');
const bundleRes = await Bun.build({
  entrypoints: [path.join(extRoot, 'src', 'extension.ts')],
  outdir: outDir,
  naming: 'extension.js',
  target: 'node',
  format: 'cjs',
  external: ['vscode'],
  minify: true,
});

if (!bundleRes.success) {
  console.error('Failed to bundle VS Code extension:');
  for (const log of bundleRes.logs) console.error(log);
  process.exit(1);
}

// Package a standard spec-compliant VSIX archive -> dist/repos-vscode.vsix
const rootDistDir = path.join(repoRoot, 'dist');
fs.mkdirSync(rootDistDir, { recursive: true });
const vsixOut = path.join(rootDistDir, 'repos-vscode.vsix');

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repos-vsix-'));
try {
  const stageExt = path.join(stageDir, 'extension');
  fs.mkdirSync(path.join(stageExt, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(stageExt, 'media'), { recursive: true });

  fs.copyFileSync(extPkgPath, path.join(stageExt, 'package.json'));
  fs.copyFileSync(outDir + '/extension.js', path.join(stageExt, 'dist', 'extension.js'));
  fs.copyFileSync(path.join(extRoot, 'media', 'icon.svg'), path.join(stageExt, 'media', 'icon.svg'));
  fs.copyFileSync(path.join(extRoot, 'media', 'icon.png'), path.join(stageExt, 'media', 'icon.png'));
  fs.copyFileSync(path.join(extRoot, 'media', 'activity-icon.svg'), path.join(stageExt, 'media', 'activity-icon.svg'));
  fs.copyFileSync(path.join(extRoot, 'media', 'kanban-icon.svg'), path.join(stageExt, 'media', 'kanban-icon.svg'));
  fs.copyFileSync(path.join(extRoot, 'media', 'review-icon.svg'), path.join(stageExt, 'media', 'review-icon.svg'));
  if (fs.existsSync(path.join(repoRoot, 'README.md'))) {
    fs.copyFileSync(path.join(repoRoot, 'README.md'), path.join(stageExt, 'README.md'));
  }

  const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
`;
  fs.writeFileSync(path.join(stageDir, '[Content_Types].xml'), contentTypesXml, 'utf8');

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(extPkg.name)}" Version="${escapeXml(extPkg.version)}" Publisher="${escapeXml(extPkg.publisher)}"/>
    <DisplayName>${escapeXml(extPkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(extPkg.description)}</Description>
    <Icon>extension/media/icon.png</Icon>
    <Tags>git,multi-repo,workspace,pull-request,devtoolscli,repos</Tags>
    <Categories>SCM Providers,Visualization</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.85.0"/>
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
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
`;
  fs.writeFileSync(path.join(stageDir, 'extension.vsixmanifest'), manifestXml, 'utf8');

  if (fs.existsSync(vsixOut)) fs.unlinkSync(vsixOut);

  const zipRes = spawnSync('zip', ['-qr', vsixOut, '.'], { cwd: stageDir, encoding: 'utf8' });
  if (zipRes.status !== 0) {
    // Fallback to Python zipfile (cross-platform)
    const pyCode = [
      'import os, sys, zipfile',
      'src, dst = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zf:',
      '    for root, _, files in os.walk(src):',
      '        for fn in files:',
      '            full = os.path.join(root, fn)',
      '            zf.write(full, os.path.relpath(full, src))',
    ].join('\n');
    const pyRes = spawnSync('python3', ['-c', pyCode, stageDir, vsixOut], { encoding: 'utf8' });
    if (pyRes.status !== 0) {
      console.error('Failed to package VSIX:', zipRes.stderr || pyRes.stderr);
      process.exit(1);
    }
  }

  const kb = (fs.statSync(vsixOut).size / 1024).toFixed(1);
  console.log(`  OK: dist/repos-vscode.vsix (${kb} KB)`);

  const docsDir = path.join(repoRoot, 'docs');
  if (fs.existsSync(docsDir)) {
    const docsVsix = path.join(docsDir, 'repos-vscode.vsix');
    fs.copyFileSync(vsixOut, docsVsix);
    console.log(`  OK: docs/repos-vscode.vsix (${kb} KB)`);
  }
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
