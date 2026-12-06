import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { deleteBranch, getFocusForBranch, listBranches, switchBranch } from '../../core/branch.ts';
import { git } from '../../core/exec.ts';
import { BranchInfo, WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export const BranchManager: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  initialAction?: 'switch' | 'delete';
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, repoName, initialAction = 'switch', onDone }) => {
  const { exit } = useApp();
  const [action, setAction] = useState<'switch' | 'delete'>(initialAction);
  const [branches, setBranches] = useState<BranchInfo[]>(() => listBranches(repoDir));
  const [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [pendingDelete, setPendingDelete] = useState<BranchInfo | null>(null);
  const { cols, listRows } = useViewport(6);

  const protectedSet = useMemo(() => new Set(ctx.config.protectedBranches), [ctx.config.protectedBranches]);
  const currentBranch = branches.find((b) => b.current)?.name || '(detached)';
  const currentFocus = currentBranch !== '(detached)' ? getFocusForBranch(ctx, repoName, currentBranch) : null;

  const filtered = useMemo(() => {
    const f = filter.toLowerCase();
    return branches.filter((b) => {
      if (action === 'delete' && protectedSet.has(b.name)) return false;
      return !f || b.name.toLowerCase().includes(f);
    });
  }, [branches, filter, action, protectedSet]);

  const safeCursor = Math.min(cursor, Math.max(0, filtered.length - 1));

  useInput(
    (input, key) => {
      if (pendingDelete) return;
      if (key.escape || (key.ctrl && input === 'c')) {
        onDone();
        exit();
        return;
      }
      if (key.upArrow) {
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setCursor((c) => Math.min(Math.max(0, filtered.length - 1), c + 1));
        return;
      }
      if (key.backspace || key.delete) {
        setFilter((f) => f.slice(0, -1));
        setCursor(0);
        return;
      }
      if (key.tab) {
        setAction((a) => (a === 'switch' ? 'delete' : 'switch'));
        setCursor(0);
        return;
      }
      if (key.ctrl && input === 'r') {
        const res = git(repoDir, ['fetch', '--prune'], { nonInteractive: true });
        setBranches(listBranches(repoDir));
        setStatus(res.ok ? 'Lista actualizada (git fetch --prune).' : 'Fallo git fetch.');
        return;
      }
      if (key.return) {
        const sel = filtered[safeCursor];
        if (!sel) return;
        if (action === 'delete') {
          setPendingDelete(sel);
          return;
        }
        try {
          const r = switchBranch(ctx, repoDir, sel.name, { nonInteractive: true });
          onDone(r.alreadyCurrent ? `Ya estas en ${r.branch}.` : `Ahora en ${r.branch}.`);
          exit();
        } catch (e) {
          setStatus((e as Error).message);
        }
        return;
      }
      if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
        setFilter((f) => f + input);
        setCursor(0);
      }
    },
    { isActive: !pendingDelete }
  );

  if (pendingDelete) {
    return (
      <CompactConfirm
        title={`⚠ Eliminar rama "${pendingDelete.name}"`}
        lines={[`  Se eliminara en ${pendingDelete.hasLocal && pendingDelete.hasRemote ? 'local + origin' : pendingDelete.hasLocal ? 'local' : 'origin'}.`]}
        confirmLabel="Eliminar rama"
        onResult={(ok) => {
          if (ok) {
            try {
              const r = deleteBranch(ctx, repoDir, pendingDelete.name, { nonInteractive: true });
              setPendingDelete(null);
              onDone(`Rama "${r.branch}" eliminada.`);
              exit();
              return;
            } catch (e) {
              setStatus((e as Error).message);
            }
          }
          setPendingDelete(null);
        }}
      />
    );
  }

  const win = sliceWindow(filtered, safeCursor, listRows);
  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`gyt branch [${action === 'delete' ? 'eliminar' : 'cambiar'}] · ${repoName}`}
        meta={`${currentBranch}${currentFocus ? ` · focus:${currentFocus}` : ''}`}
        color={action === 'delete' ? 'yellow' : 'cyan'}
      />
      <Text dimColor>Filtro: {filter || '(escribe para filtrar)'}</Text>
      {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
      {filtered.length === 0 ? (
        <Text dimColor>  (sin ramas coincidentes)</Text>
      ) : (
        win.visible.map((b, idx) => {
          const sel = win.start + idx === safeCursor;
          const note = [
            b.current ? '● actual' : '',
            b.unpushed ? `↑${b.unpushed}` : '',
            b.remoteOnly ? 'solo origin' : '',
            b.when,
          ]
            .filter(Boolean)
            .join(' · ');
          const line = `${sel ? '❯' : ' '} ${b.name.padEnd(24)} ${note}`;
          return (
            <Text key={b.name} bold={sel} color={sel ? (action === 'delete' ? 'yellow' : 'cyan') : undefined}>
              {trunc(line, cols)}
            </Text>
          );
        })
      )}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter elegir · tab modo cambiar/borrar · ctrl+r fetch · esc" />
    </Box>
  );
};
