import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  getFocusForBranch,
  getFocusPins,
  listChildDirectories,
  setFocusForBranch,
  toggleFocusPin,
} from '../../core/branch.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

type RowItem =
  | { kind: 'pin'; relPath: string }
  | { kind: 'dir'; name: string; relPath: string; childDirCount: number };

export interface FocusExplorerProps {
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  branch: string;
  onDone: (summary?: string) => void;
}

export const FocusExplorer: React.FC<FocusExplorerProps> = ({ ctx, repoDir, repoName, branch, onDone }) => {
  const { exit } = useApp();
  const [relDir, setRelDir] = useState('');
  const [currentFocus, setCurrentFocus] = useState<string | null>(() => getFocusForBranch(ctx, repoName, branch));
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
    if (key.escape || (key.ctrl && input === 'c')) {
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
            ? `★ Anclado en .gyt.json: ${sel.relPath}`
            : `Desanclado de .gyt.json: ${sel.relPath}`
        );
      } catch (e) {
        setStatus((e as Error).message);
      }
      return;
    }

    // Unfocus with u
    if (input.toLowerCase() === 'u') {
      setFocusForBranch(ctx, repoDir, branch, null);
      setCurrentFocus(null);
      onDone(`Foco eliminado en ${repoName} (${branch}): repo completo.`);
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
        onDone(`Foco de ${repoName} (${branch}): ${repoName}/${res.focus}`);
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
        title={`gyt focus · ${repoName} (${branch})`}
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
          if (row.kind === 'pin') {
            const label = `${isSel ? '❯' : ' '} ★ ${row.relPath}${isCurrent ? '  [actual]' : ''}`;
            return (
              <Text key={`pin:${row.relPath}`} bold={isSel} color={isSel ? 'cyan' : 'yellow'}>
                {trunc(label, cols)}
              </Text>
            );
          }
          const isPinned = pins.includes(row.relPath);
          const countNote =
            row.childDirCount > 0 ? `(${row.childDirCount} sub)` : '(final)';
          const label = `${isSel ? '❯' : ' '} ${row.childDirCount > 0 ? '▸' : '·'} ${row.name}/  ${countNote}${isPinned ? ' ★' : ''}${isCurrent ? ' [actual]' : ''}`;
          return (
            <Text key={`dir:${row.relPath}`} bold={isSel} color={isSel ? 'cyan' : undefined}>
              {trunc(label, cols)}
            </Text>
          );
        })
      )}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar
        status={status}
        hint="↑↓ mover · → entrar · ← subir · +/* anclar (.gyt.json) · enter enfocar · u unfocus · esc"
      />
    </Box>
  );
};
