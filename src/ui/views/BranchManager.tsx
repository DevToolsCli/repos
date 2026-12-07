import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { createBranch, deleteBranch, getFocusForBranch, listBranches, switchBranch } from '../../core/branch.ts';
import { git, gitAsync, writeCdTarget } from '../../core/exec.ts';
import { BranchPrBadge, fetchOpenPrsByBranchAsync, loadPrCache } from '../../core/prs.ts';
import { BranchInfo, WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

export type BranchManagerExit =
  | { type: 'done'; message?: string }
  | { type: 'focus'; branch: string };

export const BranchManager: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  initialAction?: 'switch' | 'delete' | 'create';
  onDone: (res: BranchManagerExit) => void;
}> = ({ ctx, repoDir, repoName, initialAction = 'switch', onDone }) => {
  const { exit } = useApp();
  const [action, setAction] = useState<'switch' | 'delete' | 'create'>(initialAction);
  const [branches, setBranches] = useState<BranchInfo[]>(() => listBranches(repoDir));
  const [branchPrs, setBranchPrs] = useState<Record<string, BranchPrBadge>>(() => {
    const cached = loadPrCache(repoDir);
    const init: Record<string, BranchPrBadge> = {};
    for (const [b, info] of Object.entries(cached)) {
      if (info?.id && (!info.state || info.state === 'OPEN')) {
        init[b] = { number: info.id, isDraft: Boolean(info.draft), assignedToMe: false };
      }
    }
    return init;
  });
  const [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [pendingDelete, setPendingDelete] = useState<BranchInfo | null>(null);

  useEffect(() => {
    let alive = true;
    fetchOpenPrsByBranchAsync(repoDir).then((map) => {
      if (!alive) return;
      if (Object.keys(map).length > 0) setBranchPrs(map);
    });
    gitAsync(repoDir, ['fetch', '--prune']).then((res) => {
      if (!alive || !res.ok) return;
      setBranches(listBranches(repoDir));
    });
    return () => {
      alive = false;
    };
  }, [repoDir]);

  // Create branch inline form
  const [newName, setNewName] = useState('');
  const [newPrTitle, setNewPrTitle] = useState('');
  const [newPrBody, setNewPrBody] = useState('');
  const [createField, setCreateField] = useState<'name' | 'title' | 'body'>('name');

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
      if (pendingDelete || action === 'create') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        onDone({ type: 'done' });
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
      if (key.ctrl && input === 'n') {
        setNewName(filter);
        setNewPrTitle('');
        setNewPrBody('');
        setCreateField('name');
        setAction('create');
        setStatus('');
        return;
      }
      if (key.ctrl && input === 'f') {
        if (currentBranch === '(detached)') {
          setStatus('HEAD desacoplado: cambia a una rama antes de enfocar.');
          return;
        }
        onDone({ type: 'focus', branch: currentBranch });
        exit();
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
          writeCdTarget(r.targetDir);
          onDone({
            type: 'done',
            message: r.alreadyCurrent
              ? `Ya estas en ${r.branch}.`
              : `Ahora en ${r.branch}${r.focus ? ` (focus: ${r.focus})` : ''}.`,
          });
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
    { isActive: !pendingDelete && action !== 'create' }
  );

  // Create form navigation
  useInput(
    (input, key) => {
      if (action !== 'create') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        setAction('switch');
        setStatus('');
        return;
      }
      if (key.tab) {
        setCreateField((f) => (f === 'name' ? 'title' : f === 'title' ? 'body' : 'name'));
      }
    },
    { isActive: action === 'create' }
  );

  const totalPush = useMemo(() => branches.reduce((acc, b) => acc + b.unpushed, 0), [branches]);
  const totalPull = useMemo(() => branches.reduce((acc, b) => acc + b.behind, 0), [branches]);

  if (action === 'create') {
    const submitCreate = () => {
      const name = newName.trim();
      if (!name) {
        setStatus('Escribe el nombre de la nueva rama.');
        setCreateField('name');
        return;
      }
      try {
        const res = createBranch(ctx, repoDir, {
          branch: name,
          prTitle: newPrTitle.trim() || name,
          prBody: newPrBody.trim(),
          nonInteractive: true,
        });
        const prInfo = res.pr?.id ? ` · PR #${res.pr.id} draft` : res.prWarning ? ` (${res.prWarning})` : '';
        onDone({ type: 'done', message: `✓ Rama "${res.branch}" creada desde ${res.base}${prInfo}` });
        exit();
      } catch (e) {
        setStatus((e as Error).message);
      }
    };

    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos branch new · ${repoName}`} meta={`desde: ${currentBranch}`} color="green" />
        <InlineInput
          label="Rama"
          value={newName}
          placeholder="ej. feat/mi-cambio"
          active={createField === 'name'}
          onChange={setNewName}
          onSubmit={() => setCreateField('title')}
        />
        <InlineInput
          label="Titulo PR"
          value={newPrTitle}
          placeholder={`(Enter = "${newName || 'nombre de rama'}")`}
          active={createField === 'title'}
          onChange={setNewPrTitle}
          onSubmit={() => setCreateField('body')}
        />
        <InlineInput
          label="Descripcion"
          value={newPrBody}
          placeholder="(opcional, Enter para crear)"
          active={createField === 'body'}
          onChange={setNewPrBody}
          onSubmit={submitCreate}
        />
        <Divider />
        <FooterBar status={status} hint="tab campo · enter siguiente/crear · esc volver" />
      </Box>
    );
  }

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
              onDone({ type: 'done', message: `Rama "${r.branch}" eliminada.` });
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

  const totalPrs = Object.keys(branchPrs).length;

  const win = sliceWindow(filtered, safeCursor, listRows);
  const headerMeta = [
    currentBranch,
    `${branches.length}r`,
    totalPush > 0 ? `↑${totalPush}` : '',
    totalPull > 0 ? `↓${totalPull}` : '',
    totalPrs > 0 ? `PR:${totalPrs}` : '',
    currentFocus ? `focus:${currentFocus}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos branch [${action === 'delete' ? 'eliminar' : 'cambiar'}] · ${repoName}`}
        meta={headerMeta}
        color={action === 'delete' ? 'yellow' : 'cyan'}
      />
      <Text dimColor wrap="truncate">Filtro: {filter || '(escribe para filtrar)'}</Text>
      {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
      {filtered.length === 0 ? (
        <Text dimColor>  (sin ramas coincidentes)</Text>
      ) : (
        win.visible.map((b, idx) => {
          const sel = win.start + idx === safeCursor;
          const pr = branchPrs[b.name];
          const prTag = pr ? (pr.isDraft ? `PR#${pr.number}(draft)` : `PR#${pr.number}`) : '';
          const note = [
            b.current ? '● actual' : '',
            b.unpushed > 0 ? `↑${b.unpushed}` : '',
            b.behind > 0 ? `↓${b.behind}` : '',
            prTag,
            b.remoteOnly ? 'solo origin' : '',
            b.when,
          ]
            .filter(Boolean)
            .join(' · ');
          const line = `${sel ? '❯' : ' '} ${b.name.padEnd(24)} ${note}`;
          return (
            <Text
              key={b.name}
              bold={sel}
              color={sel ? (action === 'delete' ? 'yellow' : 'cyan') : pr?.assignedToMe ? 'yellow' : undefined}
              wrap="truncate"
            >
              {trunc(line, cols)}
            </Text>
          );
        })
      )}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar
        status={status}
        hint="enter elegir · tab cambiar/borrar · ctrl+n nueva · ctrl+f focus · ctrl+r fetch · esc"
      />
    </Box>
  );
};
