import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  getFocusDetailsForBranch,
  getFocusPins,
  listChildDirectories,
  setBranchDefaultFocus,
  setFocusForBranch,
  toggleFocusPin,
} from '../../core/branch.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

type RowItem =
  | { kind: 'pin'; relPath: string }
  | { kind: 'dir'; name: string; relPath: string; childDirCount: number };

export interface FocusExplorerResult {
  message?: string;
  targetDir?: string;
}

export interface FocusExplorerProps {
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  branch: string;
  onDone: (res?: FocusExplorerResult) => void;
}

export const FocusExplorer: React.FC<FocusExplorerProps> = ({ ctx, repoDir, repoName, branch, onDone }) => {
  const { exit } = useApp();
  const [relDir, setRelDir] = useState('');
  const initDetails = useMemo(() => getFocusDetailsForBranch(ctx, repoDir, repoName, branch), [ctx, repoDir, repoName, branch]);
  const [currentFocus, setCurrentFocus] = useState<string | null>(initDetails.effective);
  const [defaultFocus, setDefaultFocus] = useState<string | null>(initDetails.defaultFocus);
  const [pins, setPins] = useState<string[]>(() => getFocusPins(repoDir));
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(5);

  const dirs = useMemo(() => listChildDirectories(repoDir, relDir), [repoDir, relDir]);

  const rows: RowItem[] = useMemo(() => {
    const pinnedRows: RowItem[] = pins.map((p) => ({ kind: 'pin', relPath: p }));
    const dirRows: RowItem[] = dirs.map((d) => ({
      kind: 'dir',
      name: d.name,
      relPath: d.relPath,
      childDirCount: d.childDirCount,
    }));
    return [...pinnedRows, ...dirRows];
  }, [pins, dirs]);

  const safeCursor = Math.min(cursor, Math.max(0, rows.length - 1));

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
      onDone();
      exit();
      return;
    }

    if (key.upArrow) {
      setCursor((c) => Math.max(0, c - 1));
      setStatus('');
      return;
    }
    if (key.downArrow) {
      setCursor((c) => Math.min(Math.max(0, rows.length - 1), c + 1));
      setStatus('');
      return;
    }

    // Drill down with right arrow
    if (key.rightArrow) {
      const sel = rows[safeCursor];
      if (!sel) return;
      const children = listChildDirectories(repoDir, sel.relPath);
      if (children.length === 0) {
        setStatus(`"${sel.relPath}" no tiene subdirectorios.`);
        return;
      }
      setRelDir(sel.relPath);
      setCursor(pins.length); // land on first child dir
      setStatus('');
      return;
    }

    // Go up with left arrow
    if (key.leftArrow) {
      if (!relDir) {
        setStatus('Ya estas en la raiz del repositorio.');
        return;
      }
      const parts = relDir.split('/');
      parts.pop();
      setRelDir(parts.join('/'));
      setCursor(pins.length);
      setStatus('');
      return;
    }

    // Pin / unpin with + or *
    if (input === '+' || input === '*') {
      const sel = rows[safeCursor];
      if (!sel) return;
      try {
        const res = toggleFocusPin(repoDir, sel.relPath);
        setPins(res.pins);
        setStatus(
          res.pinned
            ? `★ Anclado en .repos.json: ${sel.relPath}`
            : `Desanclado de .repos.json: ${sel.relPath}`
        );
      } catch (e) {
        setStatus((e as Error).message);
      }
      return;
    }

    // Set versioned initial focus for this branch with '-' (creates .repos/focus/<branch>.json + commit + push)
    if (input === '-') {
      const sel = rows[safeCursor];
      if (!sel) return;
      try {
        const res = setBranchDefaultFocus(ctx, repoDir, branch, sel.relPath, { nonInteractive: true });
        setDefaultFocus(res.focus);
        const refreshed = getFocusDetailsForBranch(ctx, repoDir, repoName, branch);
        setCurrentFocus(refreshed.effective);
        const pushNote = res.pushed ? 'y subido' : res.pushWarning ? `(sin push: ${res.pushWarning})` : '(solo local)';
        setStatus(`✓ Foco inicial de "${branch}": ${res.focus} (${res.relFile} ${pushNote})`);
      } catch (e) {
        setStatus(`✖ ${(e as Error).message}`);
      }
      return;
    }

    // Unfocus with u
    if (input.toLowerCase() === 'u') {
      const res = setFocusForBranch(ctx, repoDir, branch, null);
      setCurrentFocus(null);
      onDone({
        message: `Foco eliminado en ${repoName} (${branch}): repo completo.`,
        targetDir: res.targetDir,
      });
      exit();
      return;
    }

    // Apply focus with Enter
    if (key.return) {
      const sel = rows[safeCursor];
      if (!sel) return;
      try {
        const res = setFocusForBranch(ctx, repoDir, branch, sel.relPath);
        setCurrentFocus(res.focus);
        onDone({
          message: `Foco de ${repoName} (${branch}): ${repoName}/${res.focus}`,
          targetDir: res.targetDir,
        });
        exit();
      } catch (e) {
        setStatus((e as Error).message);
      }
    }
  });

  const win = sliceWindow(rows, safeCursor, listRows);
  const pathDisplay = relDir ? `/${relDir}` : '/';

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos focus · ${repoName} (${branch})`}
        meta={`ruta: ${pathDisplay}${currentFocus ? ` · actual: ${currentFocus}` : ''}`}
      />
      {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
      {rows.length === 0 ? (
        <Text dimColor>  (sin subdirectorios en {pathDisplay})</Text>
      ) : (
        win.visible.map((row, idx) => {
          const absIdx = win.start + idx;
          const isSel = absIdx === safeCursor;
          const isCurrent = row.relPath === currentFocus;
          const isDefault = row.relPath === defaultFocus;
          const tags = [isCurrent ? 'actual' : '', isDefault ? 'inicial' : ''].filter(Boolean);
          const tagSuffix = tags.length ? `  [${tags.join(' · ')}]` : '';
          if (row.kind === 'pin') {
            const label = `${isSel ? '❯' : ' '} ★ ${row.relPath}${tagSuffix}`;
            return (
              <Text key={`pin:${row.relPath}`} bold={isSel} color={isSel ? 'cyan' : 'yellow'} wrap="truncate">
                {trunc(label, cols)}
              </Text>
            );
          }
          const isPinned = pins.includes(row.relPath);
          const countNote =
            row.childDirCount > 0 ? `(${row.childDirCount} sub)` : '(final)';
          const label = `${isSel ? '❯' : ' '} ${row.childDirCount > 0 ? '▸' : '·'} ${row.name}/  ${countNote}${isPinned ? ' ★' : ''}${tagSuffix}`;
          return (
            <Text key={`dir:${row.relPath}`} bold={isSel} color={isSel ? 'cyan' : undefined} wrap="truncate">
              {trunc(label, cols)}
            </Text>
          );
        })
      )}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar
        status={status}
        hint="↑↓ · → entrar · ← subir · +/* anclar · - inicial · enter · u unfocus · q/esc"
      />
    </Box>
  );
};
