import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  getDirtyFilesForTo,
  listToTargetBranches,
  PushToResult,
  syncBranchToTarget,
  ToBranchCandidate,
  toggleToPin,
  ToSyncMode,
} from '../../core/to.ts';
import { ReposError, WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

export type ToFlowExit =
  | { type: 'done'; result?: PushToResult; message?: string }
  | { type: 'need-commit'; targetBranch: string; mode: ToSyncMode };

export const ToBranchView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  currentBranch: string;
  initialTarget?: string;
  initialMode?: ToSyncMode;
  autoRunAfterCommit?: boolean;
  onDone: (res: ToFlowExit) => void;
}> = ({
  ctx,
  repoDir,
  repoName,
  currentBranch,
  initialTarget,
  initialMode,
  autoRunAfterCommit = false,
  onDone,
}) => {
  const { exit } = useApp();
  const [step, setStep] = useState<'pick-branch' | 'custom-branch' | 'pick-mode' | 'dirty' | 'conflict'>(
    initialTarget ? 'pick-mode' : 'pick-branch'
  );
  const [candidates, setCandidates] = useState<ToBranchCandidate[]>(() => listToTargetBranches(ctx, repoDir));
  const [filter, setFilter] = useState('');
  const [branchCursor, setBranchCursor] = useState(0);
  const [customBranch, setCustomBranch] = useState('');
  const [targetBranch, setTargetBranch] = useState(initialTarget || '');
  const [modeCursor, setModeCursor] = useState(0);
  const [selectedMode, setSelectedMode] = useState<ToSyncMode>(initialMode || 'merge');
  const [dirtyFiles, setDirtyFiles] = useState<string[]>([]);
  const [dirtyCursor, setDirtyCursor] = useState(0);
  const [conflictFiles, setConflictFiles] = useState<string[]>([]);
  const [conflictCursor, setConflictCursor] = useState(0);
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  const filteredCandidates = useMemo(() => {
    const f = filter.toLowerCase();
    return f ? candidates.filter((c) => c.name.toLowerCase().includes(f)) : candidates;
  }, [candidates, filter]);

  const modeOptions: Array<{ id: ToSyncMode; label: string; note: string }> = [
    {
      id: 'merge',
      label: `Sumar "${currentBranch}" sobre "${targetBranch}" [Recomendado]`,
      note: `Conserva origin/${targetBranch} y mezcla tus cambios sin tocar tu rama`,
    },
    {
      id: 'base',
      label: `Sincronizar "${targetBranch}" limpio desde main`,
      note: `Resetea origin/${targetBranch} al estado de origin/main`,
    },
    {
      id: 'replace',
      label: `Reemplazar "${targetBranch}" con "${currentBranch}"`,
      note: `Deja origin/${targetBranch} igual a tu rama actual`,
    },
  ];

  const executePush = (target: string, mode: ToSyncMode, onConflict?: 'theirs' | 'ours') => {
    if (mode !== 'base') {
      const dirty = getDirtyFilesForTo(ctx, repoDir, repoName, currentBranch);
      if (dirty.length > 0) {
        setDirtyFiles(dirty);
        setSelectedMode(mode);
        setDirtyCursor(0);
        setStep('dirty');
        return;
      }
    }

    try {
      const result = syncBranchToTarget(ctx, repoDir, {
        targetBranch: target,
        mode,
        onConflict,
        nonInteractive: true,
      });
      const verb =
        result.mode === 'merge'
          ? `sumada sobre origin/${result.targetBranch}`
          : result.mode === 'base'
            ? `sincronizada desde ${result.sourceBranch}`
            : `reemplazada con ${result.sourceBranch}`;
      onDone({
        type: 'done',
        result,
        message: `✓ ${result.targetBranch} ${verb} (${result.commitSha})${result.createdRemote ? ' [rama creada]' : ''}.`,
      });
      exit();
    } catch (e) {
      if (e instanceof ReposError && e.code === 'TO_MERGE_CONFLICT') {
        const det = (e.details || {}) as { conflicts?: string[] };
        setConflictFiles(det.conflicts || []);
        setConflictCursor(0);
        setSelectedMode(mode);
        setStep('conflict');
        return;
      }
      setStatus((e as Error).message);
    }
  };

  React.useEffect(() => {
    if (autoRunAfterCommit && initialTarget && initialMode) {
      executePush(initialTarget, initialMode);
    }
  }, []);

  useInput(
    (input, key) => {
      if (step === 'custom-branch') {
        if (key.escape || (key.ctrl && input === 'c')) {
          setStep('pick-branch');
        }
        return;
      }

      if (key.ctrl && input === 'c') {
        onDone({ type: 'done' });
        exit();
        return;
      }

      if (step === 'pick-branch') {
        const total = filteredCandidates.length + 1;
        if (key.escape) {
          if (filter) {
            setFilter('');
            setBranchCursor(0);
            return;
          }
          onDone({ type: 'done' });
          exit();
          return;
        }
        if (key.upArrow) { setBranchCursor((c) => Math.max(0, c - 1)); return; }
        if (key.downArrow) { setBranchCursor((c) => Math.min(total - 1, c + 1)); return; }
        if (key.backspace || key.delete) {
          setFilter((f) => f.slice(0, -1));
          setBranchCursor(0);
          return;
        }
        if (input === '+' || input === '*') {
          const safeIdx = Math.min(branchCursor, total - 1);
          const item = filteredCandidates[safeIdx];
          if (!item) return;
          const r = toggleToPin(repoDir, item.name);
          setCandidates(listToTargetBranches(ctx, repoDir));
          setStatus(r.pinned ? `★ Anclada en .repos.json: ${item.name}` : `Desanclada de .repos.json: ${item.name}`);
          return;
        }
        if (key.return) {
          const safeIdx = Math.min(branchCursor, total - 1);
          if (safeIdx >= filteredCandidates.length) {
            setCustomBranch(filter);
            setStep('custom-branch');
          } else {
            setTargetBranch(filteredCandidates[safeIdx].name);
            setModeCursor(0);
            setStatus('');
            setStep('pick-mode');
          }
          return;
        }
        if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
          setFilter((f) => f + input);
          setBranchCursor(0);
        }
        return;
      }

      if (step === 'pick-mode') {
        if (key.escape || input === 'q' || input === 'Q') {
          if (initialTarget) {
            onDone({ type: 'done' });
            exit();
          } else {
            setStep('pick-branch');
          }
          return;
        }
        if (key.upArrow) { setModeCursor((c) => Math.max(0, c - 1)); return; }
        if (key.downArrow) { setModeCursor((c) => Math.min(modeOptions.length - 1, c + 1)); return; }
        if (key.return) {
          const chosen = modeOptions[modeCursor];
          if (chosen) executePush(targetBranch, chosen.id);
        }
        return;
      }

      if (step === 'dirty') {
        if (key.escape || input === 'q' || input === 'Q') {
          onDone({ type: 'done', message: 'Cancelado: haz "repos commit" antes de enviar cambios.' });
          exit();
          return;
        }
        if (key.upArrow || key.downArrow) {
          setDirtyCursor((c) => (c === 0 ? 1 : 0));
          return;
        }
        if (key.return) {
          if (dirtyCursor === 0) {
            onDone({ type: 'need-commit', targetBranch, mode: selectedMode });
            exit();
          } else {
            onDone({ type: 'done', message: 'Cancelado.' });
            exit();
          }
        }
        return;
      }

      if (step === 'conflict') {
        if (key.escape || input === 'q' || input === 'Q') {
          onDone({ type: 'done', message: `Cancelado: origin/${targetBranch} no se modifico.` });
          exit();
          return;
        }
        if (key.upArrow) { setConflictCursor((c) => Math.max(0, c - 1)); return; }
        if (key.downArrow) { setConflictCursor((c) => Math.min(2, c + 1)); return; }
        if (key.return) {
          if (conflictCursor === 0) executePush(targetBranch, 'merge', 'theirs');
          else if (conflictCursor === 1) executePush(targetBranch, 'replace');
          else {
            onDone({ type: 'done', message: `Cancelado: origin/${targetBranch} no se modifico.` });
            exit();
          }
        }
      }
    },
    { isActive: true }
  );

  if (step === 'custom-branch') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos to · ${repoName} (${currentBranch})`} meta="Nueva rama destino" />
        <InlineInput
          label="Rama destino"
          value={customBranch}
          placeholder="ej. test, staging, qa"
          active={true}
          onChange={setCustomBranch}
          onSubmit={() => {
            const name = customBranch.trim();
            if (!name) {
              setStatus('Escribe el nombre de la rama destino.');
              return;
            }
            if (ctx.config.protectedBranches.includes(name)) {
              setStatus(`"${name}" es una rama protegida y no puede ser destino.`);
              return;
            }
            setTargetBranch(name);
            setModeCursor(0);
            setStatus('');
            setStep('pick-mode');
          }}
        />
        <Divider />
        <FooterBar status={status} hint="enter continuar · esc volver" />
      </Box>
    );
  }

  if (step === 'dirty') {
    const preview = dirtyFiles.slice(0, 4).join(', ') + (dirtyFiles.length > 4 ? ` (+${dirtyFiles.length - 4})` : '');
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`⚠ Cambios sin commitear en "${currentBranch}" (${dirtyFiles.length})`}
          color="yellow"
        />
        <Text dimColor wrap="truncate">  Archivos: {trunc(preview, cols - 12)}</Text>
        <Divider />
        <Text bold={dirtyCursor === 0} color={dirtyCursor === 0 ? 'cyan' : undefined} wrap="truncate">
          {dirtyCursor === 0 ? '❯ ' : '  '}Abrir asistente de commit ahora y luego enviar a "{targetBranch}"
        </Text>
        <Text bold={dirtyCursor === 1} color={dirtyCursor === 1 ? 'cyan' : undefined} wrap="truncate">
          {dirtyCursor === 1 ? '❯ ' : '  '}Cancelar (hacer commit manualmente primero)
        </Text>
        <Divider />
        <FooterBar hint="↑↓ elegir · enter confirmar · q/esc cancelar" />
      </Box>
    );
  }

  if (step === 'conflict') {
    const preview = conflictFiles.slice(0, 4).join(', ') + (conflictFiles.length > 4 ? ` (+${conflictFiles.length - 4})` : '');
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`⚠ Conflictos al sumar "${currentBranch}" sobre "origin/${targetBranch}"`}
          color="yellow"
        />
        <Text color="red" wrap="truncate">  {trunc(preview || 'Archivos en conflicto', cols)}</Text>
        <Divider />
        <Text bold={conflictCursor === 0} color={conflictCursor === 0 ? 'cyan' : undefined} wrap="truncate">
          {conflictCursor === 0 ? '❯ ' : '  '}Priorizar cambios de "{currentBranch}" en conflictos (merge -X theirs)
        </Text>
        <Text bold={conflictCursor === 1} color={conflictCursor === 1 ? 'cyan' : undefined} wrap="truncate">
          {conflictCursor === 1 ? '❯ ' : '  '}Reemplazar "origin/{targetBranch}" completo con "{currentBranch}"
        </Text>
        <Text bold={conflictCursor === 2} color={conflictCursor === 2 ? 'cyan' : undefined} wrap="truncate">
          {conflictCursor === 2 ? '❯ ' : '  '}Cancelar sin modificar "origin/{targetBranch}"
        </Text>
        <Divider />
        <FooterBar status={status} hint="↑↓ mover · enter aplicar · q/esc cancelar" />
      </Box>
    );
  }

  if (step === 'pick-mode') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos to ${targetBranch} · ${repoName}`} meta={`desde: ${currentBranch}`} />
        {modeOptions.map((o, idx) => (
          <Text key={o.id} bold={idx === modeCursor} color={idx === modeCursor ? 'cyan' : undefined} wrap="truncate">
            {trunc(`${idx === modeCursor ? '❯' : ' '} ${o.label}`, cols)}
          </Text>
        ))}
        <Divider />
        <FooterBar status={status} hint="↑↓ elegir modo · enter ejecutar · q/esc volver" />
      </Box>
    );
  }

  const rows = [
    ...filteredCandidates.map((c) => ({ kind: 'branch' as const, item: c })),
    { kind: 'custom' as const },
  ];
  const safeIdx = Math.min(branchCursor, Math.max(0, rows.length - 1));
  const win = sliceWindow(rows, safeIdx, listRows);

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos to · ${repoName} (${currentBranch})`}
        meta={`Filtro: ${filter || '(escribe)'}`}
      />
      {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
      {win.visible.map((row, idx) => {
        const sel = win.start + idx === safeIdx;
        if (row.kind === 'custom') {
          return (
            <Text key="__custom" bold={sel} color={sel ? 'cyan' : undefined} dimColor={!sel} wrap="truncate">
              {trunc(`${sel ? '❯' : ' '} + Escribir / crear rama destino (ej. test)`, cols)}
            </Text>
          );
        }
        const c = row.item;
        const loc = c.hasLocal && c.hasRemote ? 'local+origin' : c.hasRemote ? 'solo origin' : c.hasLocal ? 'solo local' : 'nueva';
        const prefix = c.pinned ? '★ ' : '  ';
        const line = `${sel ? '❯' : ' '} ${prefix}${c.name.padEnd(22)} ${loc} · ${c.when}`;
        return (
          <Text key={c.name} bold={sel} color={sel ? 'cyan' : c.pinned ? 'yellow' : undefined} wrap="truncate">
            {trunc(line, cols)}
          </Text>
        );
      })}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter elegir · +/* anclar (.repos.json) · escribe filtrar · esc" />
    </Box>
  );
};
