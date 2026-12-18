import React, { useMemo, useState } from 'react';
import path from 'node:path';
import { Box, Text, useApp, useInput } from 'ink';
import {
  buildDefaultCopyBranchName,
  buildDefaultCopyCommitMessage,
  CopyOperationMode,
  DestRepoOption,
  executeCopyOrMove,
  ExecuteCopyResult,
  listBranchFolders,
  listDestinationBranches,
  listDestinationRepos,
  listOriginEntries,
  ResolvedCopyTarget,
} from '../../core/copy.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

type ActivePanel = 'origin' | 'dest';
type DestLevel = 'repos' | 'branches' | 'folders';
type FlowStep = 'explore' | 'confirm' | 'done';
type ConfirmFocus = 'strategy' | 'new-branch' | 'commit-msg';

export interface CopyExplorerViewProps {
  ctx: WorkspaceContext;
  cwd: string;
  initial?: ResolvedCopyTarget;
  initialMode?: CopyOperationMode;
  initialNewBranch?: string;
  initialCommitMessage?: string;
  noPush?: boolean;
  onDone: (result?: { result?: ExecuteCopyResult; message?: string }) => void;
}

export const CopyExplorerView: React.FC<CopyExplorerViewProps> = ({
  ctx,
  cwd,
  initial,
  initialMode = 'copy',
  initialNewBranch,
  initialCommitMessage,
  noPush = false,
  onDone,
}) => {
  const { exit } = useApp();
  const { cols, listRows } = useViewport(7);

  // Operation mode & overall flow step
  const [mode, setMode] = useState<CopyOperationMode>(initialMode);
  const [step, setStep] = useState<FlowStep>('explore');
  const [activePanel, setActivePanel] = useState<ActivePanel>(() =>
    initial?.preselectedPaths?.length && !initial.destRepo ? 'dest' : 'origin'
  );
  const [status, setStatus] = useState('');

  // Left panel: Origin state (starts where console is currently standing)
  const originRootBound = useMemo(() => {
    if (ctx.repoDir) return path.resolve(ctx.repoDir);
    return path.parse(path.resolve(cwd)).root;
  }, [ctx.repoDir, cwd]);

  const [originDir, setOriginDir] = useState<string>(() => path.resolve(initial?.originDir || cwd));
  const [originCursor, setOriginCursor] = useState(0);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(
    () => new Set((initial?.preselectedPaths || []).map((p) => path.resolve(p)))
  );

  // Right panel: Destination 3-level drill-down (Repos -> Branches -> Folders)
  const destRepos = useMemo(() => listDestinationRepos(ctx), [ctx]);
  const [destLevel, setDestLevel] = useState<DestLevel>(() => {
    if (initial?.destRepo && initial?.destBranch) return 'folders';
    if (initial?.destRepo) return 'branches';
    return 'repos';
  });
  const [destRepo, setDestRepo] = useState<DestRepoOption | null>(() => initial?.destRepo || null);
  const [destBranch, setDestBranch] = useState<string>(() => initial?.destBranch || '');
  const [destRelDir, setDestRelDir] = useState<string>(() => initial?.destSubfolder || '');
  const [markedDestSubfolder, setMarkedDestSubfolder] = useState<string | null>(() =>
    initial?.destSubfolder !== undefined ? initial.destSubfolder : null
  );
  const [destCursor, setDestCursor] = useState(0);
  const [creatingSubfolder, setCreatingSubfolder] = useState(false);
  const [newSubfolderInput, setNewSubfolderInput] = useState('');

  // Step 2: Confirm target branch (new branch vs direct main/selected) + commit message
  const [createNewBranch, setCreateNewBranch] = useState<boolean>(() => Boolean(initialNewBranch) || true);
  const [newBranchName, setNewBranchName] = useState<string>(() => initialNewBranch || '');
  const [commitMessage, setCommitMessage] = useState<string>(() => initialCommitMessage || '');
  const [confirmFocus, setConfirmFocus] = useState<ConfirmFocus>('strategy');

  // Step 3: Result
  const [execResult, setExecResult] = useState<ExecuteCopyResult | null>(null);

  const originEntries = useMemo(() => listOriginEntries(originDir, originRootBound), [originDir, originRootBound]);
  const destBranches = useMemo(
    () => (destRepo ? listDestinationBranches(destRepo.dir) : []),
    [destRepo]
  );
  const destFolders = useMemo(
    () => (destRepo && destBranch ? listBranchFolders(destRepo.dir, destBranch, destRelDir) : []),
    [destRepo, destBranch, destRelDir]
  );

  const effectiveDestSubfolder = markedDestSubfolder !== null ? markedDestSubfolder : destRelDir;
  const selectedArray = useMemo(() => [...selectedPaths], [selectedPaths]);

  const openConfirmStep = () => {
    if (selectedArray.length === 0) {
      setActivePanel('origin');
      setStatus('Marca al menos un archivo o carpeta en ORIGEN con [Espacio].');
      return;
    }
    if (!destRepo || !destBranch) {
      setActivePanel('dest');
      setStatus('Selecciona el repositorio y la rama en el panel DESTINO.');
      return;
    }
    if (!newBranchName.trim()) {
      setNewBranchName(buildDefaultCopyBranchName(selectedArray, mode));
    }
    if (!commitMessage.trim()) {
      setCommitMessage(
        buildDefaultCopyCommitMessage(ctx, {
          mode,
          sourcePaths: selectedArray,
          sourceRepoName: ctx.repoName,
          destSubfolder: effectiveDestSubfolder,
        })
      );
    }
    setConfirmFocus('strategy');
    setStatus('');
    setStep('confirm');
  };

  const runTransfer = () => {
    if (!destRepo || !destBranch) return;
    if (createNewBranch && !newBranchName.trim()) {
      setConfirmFocus('new-branch');
      setStatus('Escribe un nombre válido para la nueva rama.');
      return;
    }
    try {
      const res = executeCopyOrMove(ctx, {
        sourcePaths: selectedArray,
        sourceBaseDir: originDir,
        sourceRepoDir: ctx.repoDir,
        sourceRepoName: ctx.repoName,
        destRepoDir: destRepo.dir,
        destRepoName: destRepo.name,
        destBaseBranch: destBranch,
        createNewBranch,
        newBranchName: createNewBranch ? newBranchName.trim() : undefined,
        destSubfolder: effectiveDestSubfolder,
        mode,
        commitMessage: commitMessage.trim() || undefined,
        push: !noPush,
        nonInteractive: true,
      });
      setExecResult(res);
      setStatus('');
      setStep('done');
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      onDone();
      exit();
      return;
    }

    // --- STEP 3: DONE ---
    if (step === 'done') {
      if (key.return || key.escape || input === ' ' || input === 'q' || input === 'Q') {
        const verb = execResult?.mode === 'move' ? 'movido(s)' : 'copiado(s)';
        const summary = execResult
          ? `✓ ${execResult.copiedFiles.length} archivo(s) ${verb} a ${execResult.destRepoName}:${execResult.targetBranch}${execResult.destSubfolder ? `/${execResult.destSubfolder}` : ''}${execResult.pushed ? ' (sincronizado con remoto)' : ''}.`
          : undefined;
        onDone({ result: execResult || undefined, message: summary });
        exit();
      }
      return;
    }

    // --- STEP 2: CONFIRM (new branch vs main/selected + commit message) ---
    if (step === 'confirm') {
      if (key.escape) {
        setStep('explore');
        setStatus('');
        return;
      }
      if (key.ctrl && input === 's') {
        runTransfer();
        return;
      }

      const focusOrder: ConfirmFocus[] = createNewBranch
        ? ['strategy', 'new-branch', 'commit-msg']
        : ['strategy', 'commit-msg'];

      if (key.tab) {
        const curIdx = focusOrder.indexOf(confirmFocus);
        setConfirmFocus(focusOrder[(curIdx + 1) % focusOrder.length]);
        setStatus('');
        return;
      }
      if (key.upArrow) {
        const curIdx = focusOrder.indexOf(confirmFocus);
        if (curIdx > 0) setConfirmFocus(focusOrder[curIdx - 1]);
        else if (confirmFocus === 'strategy') setCreateNewBranch(true);
        return;
      }
      if (key.downArrow) {
        const curIdx = focusOrder.indexOf(confirmFocus);
        if (curIdx < focusOrder.length - 1) setConfirmFocus(focusOrder[curIdx + 1]);
        return;
      }

      if (confirmFocus === 'strategy') {
        if (key.leftArrow || key.rightArrow || input === ' ') {
          setCreateNewBranch((v) => !v);
          setStatus('');
          return;
        }
        if (input === '1') {
          setCreateNewBranch(true);
          return;
        }
        if (input === '2') {
          setCreateNewBranch(false);
          return;
        }
        if (key.return) {
          setConfirmFocus(createNewBranch ? 'new-branch' : 'commit-msg');
          return;
        }
        return;
      }

      if (confirmFocus === 'new-branch') {
        if (key.return) {
          setConfirmFocus('commit-msg');
          return;
        }
        if (key.backspace || key.delete) {
          setNewBranchName((v) => v.slice(0, -1));
          return;
        }
        if (input && !key.ctrl && !key.meta && input >= ' ') {
          setNewBranchName((v) => v + input);
        }
        return;
      }

      if (confirmFocus === 'commit-msg') {
        if (key.return) {
          runTransfer();
          return;
        }
        if (key.backspace || key.delete) {
          setCommitMessage((v) => v.slice(0, -1));
          return;
        }
        if (input && !key.ctrl && !key.meta && input >= ' ') {
          setCommitMessage((v) => v + input);
        }
        return;
      }
      return;
    }

    // --- STEP 1: EXPLORE (2 panels) ---
    // Inline new subfolder input in Right Panel level 3
    if (creatingSubfolder) {
      if (key.escape) {
        setCreatingSubfolder(false);
        setNewSubfolderInput('');
        return;
      }
      if (key.return) {
        const clean = newSubfolderInput.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (clean && !clean.split('/').includes('..')) {
          const combined = destRelDir ? `${destRelDir}/${clean}` : clean;
          setMarkedDestSubfolder(combined);
          setStatus(`Carpeta destino fijada: ${combined} (se creará al copiar)`);
        }
        setCreatingSubfolder(false);
        setNewSubfolderInput('');
        return;
      }
      if (key.backspace || key.delete) {
        setNewSubfolderInput((v) => v.slice(0, -1));
        return;
      }
      if (input && !key.ctrl && !key.meta && input >= ' ') {
        setNewSubfolderInput((v) => v + input);
      }
      return;
    }

    if (key.escape || input === 'q' || input === 'Q') {
      onDone();
      exit();
      return;
    }

    if (key.tab) {
      setActivePanel((p) => (p === 'origin' ? 'dest' : 'origin'));
      setStatus('');
      return;
    }

    if (!key.ctrl && !key.meta && (input === 'm' || input === 'M')) {
      setMode((prev) => {
        const next: CopyOperationMode = prev === 'copy' ? 'move' : 'copy';
        setStatus(`Modo cambiado a: ${next === 'move' ? 'MOVER (elimina origen al sincronizar)' : 'COPIAR'}`);
        return next;
      });
      return;
    }

    // --- LEFT PANEL: ORIGIN ---
    if (activePanel === 'origin') {
      const safeIdx = Math.min(originCursor, Math.max(0, originEntries.length - 1));
      const currentEntry = originEntries[safeIdx];

      if (key.upArrow) {
        setOriginCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setOriginCursor((c) => Math.min(Math.max(0, originEntries.length - 1), c + 1));
        return;
      }
      if (key.rightArrow) {
        if (currentEntry?.isDir) {
          setOriginDir(currentEntry.absPath);
          setOriginCursor(0);
          setStatus('');
        }
        return;
      }
      if (key.leftArrow) {
        const parent = path.dirname(originDir);
        if (parent !== originDir && path.resolve(originDir) !== path.resolve(originRootBound)) {
          setOriginDir(parent);
          setOriginCursor(0);
          setStatus('');
        }
        return;
      }
      if (input === ' ') {
        if (!currentEntry) return;
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          if (next.has(currentEntry.absPath)) next.delete(currentEntry.absPath);
          else next.add(currentEntry.absPath);
          return next;
        });
        setStatus('');
        return;
      }
      if (input === 'a' || input === 'A') {
        if (!originEntries.length) return;
        const allChecked = originEntries.every((e) => selectedPaths.has(e.absPath));
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          for (const e of originEntries) {
            if (allChecked) next.delete(e.absPath);
            else next.add(e.absPath);
          }
          return next;
        });
        return;
      }
      if (key.return) {
        openConfirmStep();
      }
      return;
    }

    // --- RIGHT PANEL: DESTINATION (Repos -> Branches -> Folders) ---
    if (destLevel === 'repos') {
      const safeIdx = Math.min(destCursor, Math.max(0, destRepos.length - 1));
      const chosen = destRepos[safeIdx];
      if (key.upArrow) {
        setDestCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setDestCursor((c) => Math.min(Math.max(0, destRepos.length - 1), c + 1));
        return;
      }
      if (key.rightArrow || key.return || input === ' ') {
        if (!chosen) return;
        setDestRepo(chosen);
        setDestBranch('');
        setDestRelDir('');
        setMarkedDestSubfolder(null);
        setDestLevel('branches');
        setDestCursor(0);
        setStatus('');
      }
      return;
    }

    if (destLevel === 'branches') {
      const safeIdx = Math.min(destCursor, Math.max(0, destBranches.length - 1));
      const chosen = destBranches[safeIdx];
      if (key.upArrow) {
        setDestCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setDestCursor((c) => Math.min(Math.max(0, destBranches.length - 1), c + 1));
        return;
      }
      if (key.leftArrow) {
        setDestLevel('repos');
        setDestCursor(Math.max(0, destRepos.findIndex((r) => r.name === destRepo?.name)));
        setStatus('');
        return;
      }
      if (key.rightArrow || key.return || input === ' ') {
        if (!chosen) return;
        setDestBranch(chosen.name);
        setDestRelDir('');
        setMarkedDestSubfolder('');
        setDestLevel('folders');
        setDestCursor(0);
        setStatus('');
      }
      return;
    }

    // Level 3: Folders inside destRepo:destBranch
    // Row 0 is always "." (current folder / repo root) so user can explicitly mark root or enter subfolders
    const folderRows = [
      { name: destRelDir ? `. (${destRelDir})` : '. (raíz del repo)', relPath: destRelDir, isSelf: true },
      ...destFolders.map((f) => ({ name: `${f.name}/`, relPath: f.relPath, isSelf: false })),
    ];
    const safeIdx = Math.min(destCursor, Math.max(0, folderRows.length - 1));
    const chosen = folderRows[safeIdx];

    if (key.upArrow) {
      setDestCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (key.downArrow) {
      setDestCursor((c) => Math.min(Math.max(0, folderRows.length - 1), c + 1));
      return;
    }
    if (key.rightArrow) {
      if (chosen && !chosen.isSelf) {
        setDestRelDir(chosen.relPath);
        setMarkedDestSubfolder(chosen.relPath);
        setDestCursor(0);
        setStatus('');
      }
      return;
    }
    if (key.leftArrow) {
      if (destRelDir) {
        const parts = destRelDir.split('/');
        parts.pop();
        const up = parts.join('/');
        setDestRelDir(up);
        setMarkedDestSubfolder(up);
        setDestCursor(0);
        setStatus('');
      } else {
        setDestLevel('branches');
        setDestCursor(Math.max(0, destBranches.findIndex((b) => b.name === destBranch)));
        setStatus('');
      }
      return;
    }
    if (input === ' ') {
      if (chosen) {
        setMarkedDestSubfolder(chosen.relPath);
        setStatus(`Destino marcado: ${destRepo?.name}:${destBranch}/${chosen.relPath || '(raíz)'}`);
      }
      return;
    }
    if (!key.ctrl && !key.meta && (input === 'n' || input === 'N')) {
      setCreatingSubfolder(true);
      setNewSubfolderInput('');
      setStatus('');
      return;
    }
    if (key.return) {
      openConfirmStep();
    }
  });

  // ---------- RENDER STEP 3: DONE ----------
  if (step === 'done' && execResult) {
    const verb = execResult.mode === 'move' ? 'movido(s)' : 'copiado(s)';
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`✓ ${execResult.copiedFiles.length} archivo(s) ${verb} → ${execResult.destRepoName}:${execResult.targetBranch}`}
          color="green"
        />
        <Text wrap="truncate">
          {trunc(
            `  Carpeta destino: ${execResult.destSubfolder || '(raíz del repo)'} · Rama: ${execResult.targetBranch}${execResult.createdNewBranch ? ' (nueva)' : ''}`,
            cols
          )}
        </Text>
        <Text wrap="truncate">
          {trunc(`  Commit: ${execResult.commitSha.slice(0, 8)} · ${execResult.commitMessage}`, cols)}
        </Text>
        <Text color={execResult.pushed ? 'green' : 'yellow'} wrap="truncate">
          {trunc(
            execResult.pushed
              ? `  Remoto: ✓ sincronizado con origin/${execResult.targetBranch}`
              : execResult.pushWarning
                ? `  Remoto: ⚠ ${execResult.pushWarning}`
                : '  Remoto: omitido (--no-push o sin origin)',
            cols
          )}
        </Text>
        {execResult.mode === 'move' && execResult.removedSources.length > 0 ? (
          <Text color="cyan" wrap="truncate">
            {trunc(
              `  Origen: ${execResult.removedSources.length} elemento(s) movidos y eliminados${execResult.sourceCommitted ? (execResult.sourcePushed ? ' (commit + push en origen)' : ' (commit en origen)') : ''}`,
              cols
            )}
          </Text>
        ) : null}
        <Divider />
        <FooterBar hint="enter / esc salir" />
      </Box>
    );
  }

  // ---------- RENDER STEP 2: CONFIRM ----------
  if (step === 'confirm') {
    const previewNames = selectedArray.map((p) => path.basename(p));
    const itemsPreview =
      previewNames.length <= 4
        ? previewNames.join(', ')
        : `${previewNames.slice(0, 4).join(', ')} (+${previewNames.length - 4})`;
    const destDisplay = `${destRepo?.name}:${destBranch}${effectiveDestSubfolder ? `/${effectiveDestSubfolder}` : ''}`;

    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`Confirmar ${mode === 'move' ? 'MOVER' : 'COPIAR'} · ${selectedArray.length} elemento(s) → ${destDisplay}`}
          color={mode === 'move' ? 'yellow' : 'cyan'}
        />
        <Text dimColor wrap="truncate">
          {trunc(`  Elementos: ${itemsPreview}`, cols)}
        </Text>
        <Text bold={confirmFocus === 'strategy'} color={confirmFocus === 'strategy' ? 'cyan' : undefined} wrap="truncate">
          {trunc(
            `${confirmFocus === 'strategy' ? '❯' : ' '} (${createNewBranch ? '●' : ' '}) Crear rama adicional en ${destRepo?.name} desde "${destBranch}"`,
            cols
          )}
        </Text>
        <Text bold={confirmFocus === 'strategy'} color={confirmFocus === 'strategy' ? 'cyan' : undefined} wrap="truncate">
          {trunc(
            `  (${!createNewBranch ? '●' : ' '}) Aplicar directamente en "${destBranch}"`,
            cols
          )}
        </Text>
        {createNewBranch ? (
          <Text bold={confirmFocus === 'new-branch'} color={confirmFocus === 'new-branch' ? 'green' : undefined} wrap="truncate">
            {trunc(
              `${confirmFocus === 'new-branch' ? '❯' : ' '} Nueva rama: ${newBranchName}${confirmFocus === 'new-branch' ? '█' : ''}`,
              cols
            )}
          </Text>
        ) : null}
        <Text bold={confirmFocus === 'commit-msg'} color={confirmFocus === 'commit-msg' ? 'green' : undefined} wrap="truncate">
          {trunc(
            `${confirmFocus === 'commit-msg' ? '❯' : ' '} Commit: ${commitMessage}${confirmFocus === 'commit-msg' ? '█' : ''}`,
            cols
          )}
        </Text>
        <Divider />
        <FooterBar
          status={status}
          hint="←→/esp elegir rama · tab campo · enter continuar/ejecutar+push · esc volver"
        />
      </Box>
    );
  }

  // ---------- RENDER STEP 1: TWO-PANEL EXPLORER ----------
  const leftW = Math.max(24, Math.floor((cols - 3) / 2));
  const rightW = Math.max(24, cols - leftW - 3);
  const panelRows = Math.max(3, listRows - 1);

  const originRelHeader = ctx.repoDir
    ? path.relative(ctx.repoDir, originDir).replace(/\\/g, '/') || '.'
    : path.basename(originDir) || originDir;
  const originHeader = `${ctx.repoName || 'origen'}/${originRelHeader === '.' ? '' : originRelHeader}`;

  const destSummary = !destRepo
    ? '(elige destino)'
    : !destBranch
      ? `${destRepo.name} › (elige rama)`
      : `${destRepo.name}:${destBranch}${effectiveDestSubfolder ? `/${effectiveDestSubfolder}` : ''}`;

  const safeOriginCursor = Math.min(originCursor, Math.max(0, originEntries.length - 1));
  const winOrigin = sliceWindow(originEntries, safeOriginCursor, panelRows);

  const hasSelectedDescendant = (dirAbs: string): boolean => {
    for (const p of selectedPaths) {
      const rel = path.relative(dirAbs, p);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return true;
    }
    return false;
  };

  // Right panel rows computation
  let rightHeader = 'DESTINO · 1/3 Repositorios';
  let rightLines: Array<{ key: string; text: string; selected: boolean; accent?: string }> = [];

  if (destLevel === 'repos') {
    const safeIdx = Math.min(destCursor, Math.max(0, destRepos.length - 1));
    const win = sliceWindow(destRepos, safeIdx, panelRows);
    rightLines = win.visible.map((r, idx) => {
      const sel = win.start + idx === safeIdx;
      const isChosen = destRepo?.name === r.name;
      return {
        key: r.name,
        selected: sel,
        accent: isChosen ? 'green' : undefined,
        text: `${sel && activePanel === 'dest' ? '❯' : ' '} ${r.name} (${r.currentBranch})${r.isCurrent ? ' · actual' : ''}`,
      };
    });
  } else if (destLevel === 'branches') {
    rightHeader = `DESTINO · 2/3 ${destRepo?.name} › Ramas`;
    const safeIdx = Math.min(destCursor, Math.max(0, destBranches.length - 1));
    const win = sliceWindow(destBranches, safeIdx, panelRows);
    rightLines = win.visible.map((b, idx) => {
      const sel = win.start + idx === safeIdx;
      const isChosen = destBranch === b.name;
      return {
        key: b.name,
        selected: sel,
        accent: isChosen ? 'green' : b.current ? 'yellow' : undefined,
        text: `${sel && activePanel === 'dest' ? '❯' : ' '} ${b.name}${b.current ? ' *' : ''}${b.remoteOnly ? ' (remoto)' : ''}`,
      };
    });
  } else {
    rightHeader = `DESTINO · 3/3 ${destRepo?.name}:${destBranch}/${destRelDir}`;
    const folderRows = [
      { name: destRelDir ? `. (${destRelDir})` : '. (raíz del repo)', relPath: destRelDir, isSelf: true },
      ...destFolders.map((f) => ({ name: `${f.name}/`, relPath: f.relPath, isSelf: false })),
    ];
    const safeIdx = Math.min(destCursor, Math.max(0, folderRows.length - 1));
    const win = sliceWindow(folderRows, safeIdx, panelRows);
    rightLines = win.visible.map((f, idx) => {
      const sel = win.start + idx === safeIdx;
      const marked = effectiveDestSubfolder === f.relPath;
      return {
        key: f.isSelf ? '__self__' : f.relPath,
        selected: sel,
        accent: marked ? 'green' : undefined,
        text: `${sel && activePanel === 'dest' ? '❯' : ' '} [${marked ? 'x' : ' '}] ${f.name}${marked ? ' ★' : ''}`,
      };
    });
  }

  const exploreHint = creatingSubfolder
    ? 'escribe nueva subcarpeta · enter crear/fijar · esc cancelar'
    : activePanel === 'origin'
      ? 'tab destino · ↑↓ mover · → entrar · ← subir · esp marcar · a todo · m copiar/mover · enter seguir · q'
      : destLevel === 'folders'
        ? 'tab origen · ↑↓ mover · → entrar · ← subir/ramas · esp marcar · n nueva carpeta · enter seguir · q'
        : 'tab origen · ↑↓ mover · →/enter elegir · ← volver · m copiar/mover · q/esc';

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos copy · [${mode === 'move' ? 'Mover' : 'Copiar'}] · ${selectedArray.length} sel. → ${destSummary}`}
        color={mode === 'move' ? 'yellow' : 'cyan'}
      />
      <Box>
        <Box flexDirection="column" width={leftW}>
          <Text bold={activePanel === 'origin'} color={activePanel === 'origin' ? 'cyan' : undefined} dimColor={activePanel !== 'origin'} wrap="truncate">
            {trunc(`${activePanel === 'origin' ? '▸ ' : '  '}ORIGEN: ${originHeader}`, leftW)}
          </Text>
          {originEntries.length === 0 ? (
            <Text dimColor>  (carpeta vacía)</Text>
          ) : (
            winOrigin.visible.map((e, idx) => {
              const sel = winOrigin.start + idx === safeOriginCursor;
              const checked = selectedPaths.has(e.absPath);
              const partial = !checked && e.isDir && hasSelectedDescendant(e.absPath);
              const box = checked ? '[x]' : partial ? '[~]' : '[ ]';
              const icon = e.isDir ? '📁' : '📄';
              const line = `${sel && activePanel === 'origin' ? '❯' : ' '} ${box} ${icon} ${e.name}${e.isDir ? '/' : ''}`;
              return (
                <Text
                  key={e.absPath}
                  bold={sel && activePanel === 'origin'}
                  color={sel && activePanel === 'origin' ? 'cyan' : checked ? 'green' : undefined}
                  dimColor={activePanel !== 'origin' && !checked}
                  wrap="truncate"
                >
                  {trunc(line, leftW)}
                </Text>
              );
            })
          )}
        </Box>
        <Box width={3} flexDirection="column">
          <Text dimColor> │ </Text>
          {Array.from({ length: Math.max(1, Math.max(winOrigin.visible.length, rightLines.length)) }).map((_, i) => (
            <Text key={i} dimColor> │ </Text>
          ))}
        </Box>
        <Box flexDirection="column" width={rightW}>
          <Text bold={activePanel === 'dest'} color={activePanel === 'dest' ? 'cyan' : undefined} dimColor={activePanel !== 'dest'} wrap="truncate">
            {trunc(`${activePanel === 'dest' ? '▸ ' : '  '}${rightHeader}`, rightW)}
          </Text>
          {creatingSubfolder ? (
            <Text color="green" wrap="truncate">
              {trunc(`  Nueva carpeta: ${newSubfolderInput}█`, rightW)}
            </Text>
          ) : rightLines.length === 0 ? (
            <Text dimColor>  (sin elementos)</Text>
          ) : (
            rightLines.map((rl) => (
              <Text
                key={rl.key}
                bold={rl.selected && activePanel === 'dest'}
                color={rl.selected && activePanel === 'dest' ? 'cyan' : rl.accent}
                dimColor={activePanel !== 'dest' && !rl.accent}
                wrap="truncate"
              >
                {trunc(rl.text, rightW)}
              </Text>
            ))
          )}
        </Box>
      </Box>
      <Divider />
      <FooterBar status={status} hint={exploreHint} />
    </Box>
  );
};
