import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  applyConflictResolution,
  checkMissingFocusGuard,
  executeCommitAndPush,
  fileHasConflictMarkers,
  findOutOfFocusFiles,
  getUnmergedFiles,
  listChanges,
  parseCommitMessage,
  partitionChangesForBranch,
  PullConflictContext,
  pullOriginBeforeCommit,
} from '../../core/branch.ts';
import { openInEditor } from '../../core/exec.ts';
import {
  applyIssueCodeToText,
  fetchLinearBacklogIssues,
  filterBacklogAutocomplete,
  LinearBacklogIssue,
} from '../../core/linear.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, InlineInput, ProgressBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export const ConflictResolverView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  conflict: PullConflictContext;
  onResolved: (ok: boolean) => void;
}> = ({ ctx, repoDir, conflict, onResolved }) => {
  const { exit } = useApp();
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [tick, setTick] = useState(0);
  const { cols } = useViewport(6);

  const unmerged = useMemo(() => getUnmergedFiles(repoDir), [repoDir, tick]);
  const allChanged = useMemo(() => listChanges(repoDir).map((c) => c.file), [repoDir, tick]);
  const withMarkers = useMemo(
    () => [...new Set([...unmerged, ...allChanged])].filter((f) => fileHasConflictMarkers(repoDir, f)),
    [repoDir, unmerged, allChanged]
  );

  const options = [
    ...(unmerged.length || withMarkers.length
      ? [{ id: 'open' as const, label: 'Abrir archivos en conflicto en editor' }]
      : []),
    { id: 'continue' as const, label: 'Marcar conflictos resueltos y continuar commit' },
    ...(unmerged.length
      ? [
          { id: 'ours' as const, label: 'Conservar TODOS mis cambios locales (ours)' },
          { id: 'theirs' as const, label: `Aceptar TODOS los entrantes (origin/${conflict.targetBranch})` },
        ]
      : []),
    { id: 'abort' as const, label: 'Abortar pull y restaurar archivos locales' },
  ];

  const safeCursor = Math.min(cursor, Math.max(0, options.length - 1));

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
      applyConflictResolution(repoDir, conflict, 'abort');
      onResolved(false);
      exit();
      return;
    }
    if (key.upArrow) {
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (key.downArrow) {
      setCursor((c) => Math.min(options.length - 1, c + 1));
      return;
    }
    if (key.return) {
      const opt = options[safeCursor];
      if (!opt) return;
      if (opt.id === 'open') {
        openInEditor(ctx.config.editor, repoDir, unmerged.length ? unmerged : withMarkers, true);
        setTick((t) => t + 1);
        setStatus('Archivos abiertos en editor. Guardalos y selecciona "Marcar resueltos".');
        return;
      }
      const res = applyConflictResolution(repoDir, conflict, opt.id);
      if (opt.id === 'abort') {
        onResolved(false);
        exit();
        return;
      }
      if (!res.resolved) {
        setTick((t) => t + 1);
        setStatus(res.message);
        return;
      }
      onResolved(true);
      exit();
    }
  });

  const displayFiles = unmerged.length ? unmerged : withMarkers;
  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`⚠ Conflictos al traer origin/${conflict.targetBranch}`}
        meta={`${unmerged.length} sin fusionar · ${withMarkers.length} con <<<<<<<`}
        color="yellow"
      />
      {displayFiles.length === 0 ? (
        <Text color="green">  • Todos los archivos en conflicto fueron editados ✓</Text>
      ) : (
        displayFiles.slice(0, 4).map((f) => {
          const hasMark = withMarkers.includes(f);
          return (
            <Text key={f} color={hasMark ? 'red' : 'green'}>
              {trunc(`  • ${f} ${hasMark ? '(con marcadores <<<<<<<)' : '(sin marcadores ✓)'}`, cols)}
            </Text>
          );
        })
      )}
      {displayFiles.length > 4 ? <Text dimColor>  ... y {displayFiles.length - 4} archivo(s) mas</Text> : null}
      <Divider />
      {options.map((o, idx) => (
        <Text key={o.id} bold={idx === safeCursor} color={idx === safeCursor ? 'cyan' : undefined}>
          {idx === safeCursor ? '❯ ' : '  '}
          {trunc(o.label, cols)}
        </Text>
      ))}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter aplicar · esc abortar pull" />
    </Box>
  );
};

export interface CommitFlowProps {
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  branch: string;
  initialMessage: string;
  yes: boolean;
  noPull: boolean;
  noHooks: boolean;
  onDone: (summary?: string) => void;
}

export const CommitFlowView: React.FC<CommitFlowProps> = ({
  ctx,
  repoDir,
  repoName,
  branch,
  initialMessage,
  yes,
  noPull,
  noHooks,
  onDone,
}) => {
  const { exit } = useApp();
  const isProtected = ctx.config.protectedBranches.includes(branch) && !yes;

  const parsedInit = initialMessage ? parseCommitMessage(ctx, initialMessage) : null;
  const initType = parsedInit?.kind === 'missing_description' ? parsedInit.type : '';
  const initDesc = parsedInit?.kind === 'missing_type' ? parsedInit.rawText : '';

  const [step, setStep] = useState<'protected' | 'pulling' | 'conflict' | 'type' | 'desc' | 'confirm' | 'committing'>(
    isProtected ? 'protected' : 'pulling'
  );
  const [conflict, setConflict] = useState<PullConflictContext | null>(null);
  const [selectedType, setSelectedType] = useState(initType);
  const [typeCursor, setTypeCursor] = useState(0);
  const [typeFilter, setTypeFilter] = useState('');
  const [desc, setDesc] = useState(initDesc);
  const [pendingFinalMsg, setPendingFinalMsg] = useState('');
  const [status, setStatus] = useState('');
  const [linearIssues, setLinearIssues] = useState<LinearBacklogIssue[]>([]);
  const [linearCursor, setLinearCursor] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchLinearBacklogIssues(ctx).then((res) => {
      if (alive && res.enabled && res.issues.length) setLinearIssues(res.issues);
    });
    return () => {
      alive = false;
    };
  }, [ctx]);

  const linearSuggestions = useMemo(() => {
    if (step !== 'desc' || !linearIssues.length) return [];
    return filterBacklogAutocomplete(linearIssues, desc, 4);
  }, [step, linearIssues, desc]);
  const safeLinearCursor = Math.min(linearCursor, Math.max(0, linearSuggestions.length - 1));
  const { cols, listRows } = useViewport(6);

  const changesInfo = useMemo(
    () => partitionChangesForBranch(ctx, repoDir, repoName, listChanges(repoDir), branch),
    [ctx, repoDir, repoName, branch, step]
  );

  const focusWarn = useMemo(() => {
    if (ctx.config.focusGuard !== 'warn') return null;
    const res = findOutOfFocusFiles(ctx, repoName, branch, changesInfo.allowed);
    return res.focus && res.outside.length ? res : null;
  }, [ctx, repoName, branch, changesInfo.allowed]);

  const missingFocusWarn = useMemo(() => {
    if (ctx.config.focusGuard !== 'warn') return null;
    return checkMissingFocusGuard(ctx, repoDir, repoName, branch, 'hacer commit').warning || null;
  }, [ctx, repoDir, repoName, branch]);

  const filteredTypes = useMemo(() => {
    const f = typeFilter.toLowerCase();
    return f
      ? ctx.config.commit.types.filter(
          (t) => t.type.toLowerCase().includes(f) || t.description.toLowerCase().includes(f)
        )
      : ctx.config.commit.types;
  }, [ctx.config.commit.types, typeFilter]);

  const finishCommit = (finalMsg: string) => {
    setStep('committing');
    try {
      const res = executeCommitAndPush(ctx, repoDir, branch, finalMsg, {
        noHooks,
        nonInteractive: true,
        quiet: true,
      });
      const extra = res.prMarkedReady ? ' · PR marcado ready' : '';
      onDone(`✓ ${res.committedCount} archivo(s) subidos a ${res.branch} ("${res.message}")${extra}`);
      exit();
    } catch (e) {
      const msg = (e as Error).message || String(e);
      if (msg.includes('\n')) {
        onDone(`Error en commit: ${msg}`);
        exit();
        return;
      }
      setStatus(msg);
      setStep('desc');
    }
  };

  React.useEffect(() => {
    if (step !== 'pulling') return;
    if (noPull) {
      if (parsedInit?.kind === 'ok') finishCommit(parsedInit.message);
      else if (initType) setStep('desc');
      else setStep('type');
      return;
    }
    try {
      const pr = pullOriginBeforeCommit(ctx, repoDir, branch, { noHooks, nonInteractive: true, quiet: true });
      if (!pr.ok && pr.conflict) {
        setConflict(pr.conflict);
        setStep('conflict');
        return;
      }
      if (parsedInit?.kind === 'ok') finishCommit(parsedInit.message);
      else if (initType) setStep('desc');
      else setStep('type');
    } catch (e) {
      onDone(`Error en auto-pull: ${(e as Error).message}`);
      exit();
    }
  }, [step]);

  useInput(
    (input, key) => {
      if (step !== 'type') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        onDone('Commit cancelado.');
        exit();
        return;
      }
      if (key.upArrow) {
        setTypeCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setTypeCursor((c) => Math.min(Math.max(0, filteredTypes.length - 1), c + 1));
        return;
      }
      if (key.backspace || key.delete) {
        setTypeFilter((f) => f.slice(0, -1));
        setTypeCursor(0);
        return;
      }
      if (key.return) {
        const chosen = filteredTypes[Math.min(typeCursor, Math.max(0, filteredTypes.length - 1))];
        if (!chosen) return;
        setSelectedType(chosen.type);
        if (desc.trim()) {
          setPendingFinalMsg(`${chosen.type}${ctx.config.commit.separator}${desc.trim()}`);
          setStep('confirm');
        } else {
          setStep('desc');
        }
        return;
      }
      if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
        setTypeFilter((f) => f + input);
        setTypeCursor(0);
      }
    },
    { isActive: step === 'type' }
  );

  useInput(
    (input, key) => {
      if (step !== 'desc') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        onDone('Commit cancelado.');
        exit();
        return;
      }
      if (linearSuggestions.length > 0) {
        if (key.upArrow) {
          setLinearCursor((c) => Math.max(0, c - 1));
          return;
        }
        if (key.downArrow) {
          setLinearCursor((c) => Math.min(linearSuggestions.length - 1, c + 1));
          return;
        }
        if (key.tab || key.rightArrow) {
          const picked = linearSuggestions[safeLinearCursor];
          if (picked) {
            setDesc(applyIssueCodeToText(desc, picked));
            setStatus(`✓ Código Linear insertado: ${picked.identifier}`);
            return;
          }
        }
      }
    },
    { isActive: step === 'desc' }
  );

  if (step === 'protected') {
    return (
      <CompactConfirm
        title={`⚠ Rama protegida: ${branch}`}
        lines={[`  Estas sobre "${branch}". ¿Hacer commit y push directo?`]}
        confirmLabel="Commit directo"
        onResult={(ok) => {
          if (!ok) {
            onDone('Cancelado.');
            exit();
          } else {
            setStep('pulling');
          }
        }}
      />
    );
  }

  if (step === 'pulling' || step === 'committing') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos commit · ${repoName} (${branch})`} />
        <ProgressBar
          label={step === 'pulling' ? 'Sincronizando rama base (auto-pull)' : 'Ejecutando hooks, commit y push'}
        />
      </Box>
    );
  }

  if (step === 'conflict' && conflict) {
    return (
      <ConflictResolverView
        ctx={ctx}
        repoDir={repoDir}
        conflict={conflict}
        onResolved={(ok) => {
          if (!ok) {
            onDone('Pull abortado; no se hizo commit.');
            exit();
          } else if (parsedInit?.kind === 'ok') {
            finishCommit(parsedInit.message);
          } else if (initType) {
            setStep('desc');
          } else {
            setStep('type');
          }
        }}
      />
    );
  }

  const meta = `${changesInfo.allowed.length} archivo(s)${changesInfo.ignored.length ? ` · ${changesInfo.ignored.length} omitido(s)` : ''}`;

  if (step === 'type') {
    const safeIdx = Math.min(typeCursor, Math.max(0, filteredTypes.length - 1));
    const win = sliceWindow(filteredTypes, safeIdx, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos commit · ${repoName} (${branch})`} meta={meta} />
        <Text dimColor>
          {desc ? `Texto: "${desc}" · ` : ''}Filtro tipo: {typeFilter || '(escribe)'}
        </Text>
        {win.visible.map((t, idx) => {
          const sel = win.start + idx === safeIdx;
          return (
            <Text key={t.type} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(`${sel ? '❯' : ' '} ${t.type.padEnd(10)} ${t.description}`, cols)}
            </Text>
          );
        })}
        <Divider />
        <FooterBar status={status} hint="↑↓ mover · enter elegir tipo · escribe para filtrar · esc cancelar" />
      </Box>
    );
  }

  if (step === 'confirm') {
    const filePreview = changesInfo.allowed
      .slice(0, 4)
      .map((c) => `${c.status} ${c.file}`)
      .join(', ');
    const lines = [
      `  Mensaje: ${pendingFinalMsg}`,
      `  Archivos (${changesInfo.allowed.length}): ${filePreview}${changesInfo.allowed.length > 4 ? ` (+${changesInfo.allowed.length - 4})` : ''}`,
      ...(changesInfo.ignored.length
        ? [`  ℹ Omitidos por ignoreFiles: ${changesInfo.ignored.map((i) => i.file).join(', ')}`]
        : []),
      ...(missingFocusWarn ? [`  ⚠ ${missingFocusWarn}`] : []),
      ...(focusWarn
        ? [
            `  ⚠ ${focusWarn.outside.length} archivo(s) fuera del focus "${focusWarn.focus}": ${focusWarn.outside
              .slice(0, 3)
              .map((f) => f.file)
              .join(', ')}${focusWarn.outside.length > 3 ? ` (+${focusWarn.outside.length - 3})` : ''}`,
          ]
        : []),
    ];
    return (
      <CompactConfirm
        title={`Confirmar commit · ${repoName} (${branch})`}
        lines={lines}
        confirmLabel="Commit y push"
        danger={false}
        onResult={(ok) => {
          if (!ok) {
            onDone('Commit cancelado.');
            exit();
          } else {
            finishCommit(pendingFinalMsg);
          }
        }}
      />
    );
  }

  const prefix = `${selectedType}${ctx.config.commit.separator}`;
  return (
    <Box flexDirection="column">
      <HeaderBar title={`repos commit · ${repoName} (${branch})`} meta={meta} />
      {changesInfo.ignored.length > 0 ? (
        <Text color="yellow">
          {trunc(`ℹ Omitidos por ignoreFiles: ${changesInfo.ignored.map((i) => i.file).join(', ')}`, cols)}
        </Text>
      ) : null}
      {missingFocusWarn ? (
        <Text color="yellow">{trunc(`⚠ ${missingFocusWarn}`, cols)}</Text>
      ) : null}
      {focusWarn ? (
        <Text color="yellow">
          {trunc(
            `⚠ ${focusWarn.outside.length} archivo(s) fuera del focus "${focusWarn.focus}": ${focusWarn.outside
              .slice(0, 3)
              .map((f) => f.file)
              .join(', ')}`,
            cols
          )}
        </Text>
      ) : null}
      <Text dimColor>
        {trunc(
          `Archivos: ${changesInfo.allowed
            .slice(0, 4)
            .map((c) => `${c.status} ${c.file}`)
            .join(', ')}${changesInfo.allowed.length > 4 ? ` (+${changesInfo.allowed.length - 4})` : ''}`,
          cols
        )}
      </Text>
      <Divider />
      <InlineInput
        label={`Mensaje (${prefix})`}
        value={desc}
        placeholder="describe tu cambio"
        active={true}
        onChange={setDesc}
        onSubmit={() => {
          if (!desc.trim()) {
            setStatus('Escribe una descripcion para el commit.');
            return;
          }
          setPendingFinalMsg(`${prefix}${desc.trim()}`);
          setStep('confirm');
        }}
      />
      {linearSuggestions.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>Linear Backlog (↑↓ elegir · Tab/→ insertar código):</Text>
          {linearSuggestions.map((it, idx) => {
            const sel = idx === safeLinearCursor;
            return (
              <Text key={it.id} bold={sel} color={sel ? 'cyan' : undefined} dimColor={!sel} wrap="truncate">
                {trunc(`${sel ? '❯' : ' '} ${it.identifier.padEnd(9)} ${it.title}`, cols)}
              </Text>
            );
          })}
        </Box>
      ) : null}
      <FooterBar
        status={status}
        hint={
          linearSuggestions.length > 0
            ? '↑↓/tab código Linear · enter continuar a preview · esc cancelar'
            : 'enter continuar a preview · esc cancelar'
        }
      />
    </Box>
  );
};
