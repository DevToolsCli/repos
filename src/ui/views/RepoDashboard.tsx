import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { isRepoAllowed } from '../../core/config.ts';
import {
  applyRepoSelection,
  executeCleanRepos,
  findCleanCandidates,
  getRepoDashboardRows,
  installRecommendedExtensions,
  openWorkspaceInEditor,
  RepoDashboardRow,
  syncAllBranchesAcrossRepos,
  syncWorkRepos,
  updateCloudRegistry,
} from '../../core/repos.ts';
import { ensureInitializedState, listLocalRepos, setRepoVisible } from '../../core/state.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export type DashboardExitAction =
  | { type: 'exit' }
  | { type: 'terminal'; repo: string };

export const RepoDashboard: React.FC<{
  ctx: WorkspaceContext;
  initialMode?: 'menu' | 'select' | 'mass-sync-confirm';
  onExit: (act: DashboardExitAction) => void;
}> = ({ ctx, initialMode = 'menu', onExit }) => {
  const { exit } = useApp();
  const [mode, setMode] = useState<'menu' | 'select' | 'mass-sync-confirm' | 'clean-confirm' | 'busy'>(initialMode);
  const [rows, setRows] = useState<RepoDashboardRow[]>(() => getRepoDashboardRows(ctx));
  const [cursor, setCursor] = useState(0);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  const [busyLabel, setBusyLabel] = useState('');

  // Select mode state
  const [selectItems, setSelectItems] = useState<Array<{ name: string; checked: boolean; local: boolean }>>([]);
  const [selectCursor, setSelectCursor] = useState(0);
  const [selectFilter, setSelectFilter] = useState('');
  const [cleanTargets, setCleanTargets] = useState<Array<{ name: string; reason: string }>>([]);

  const { cols, listRows } = useViewport(6);

  const reloadRows = () => setRows(getRepoDashboardRows(ctx));

  const enterSelectMode = () => {
    const local = new Set(listLocalRepos(ctx));
    const cloud = ctx.config.org
      ? updateCloudRegistry(ctx, { nonInteractive: true })
      : { ok: false, state: ensureInitializedState(ctx).state, message: 'Sin org configurada.' };
    const all = [...new Set([...cloud.state.known, ...local, ...cloud.state.work])]
      .filter((n) => isRepoAllowed(ctx, n))
      .sort((a, b) => a.localeCompare(b));
    const workSet = new Set(cloud.state.work);
    setSelectItems(all.map((name) => ({ name, checked: workSet.has(name), local: local.has(name) })));
    setSelectCursor(0);
    setSelectFilter('');
    if (!cloud.ok && cloud.message) setStatus(cloud.message);
    setMode('select');
  };

  // Trigger select load on mount if initialMode === 'select'
  React.useEffect(() => {
    if (initialMode === 'select') enterSelectMode();
  }, []);

  const filteredMenu = useMemo(() => {
    const f = filter.toLowerCase();
    return f ? rows.filter((r) => r.name.toLowerCase().includes(f)) : rows;
  }, [rows, filter]);

  const filteredSelect = useMemo(() => {
    const f = selectFilter.toLowerCase();
    return f ? selectItems.filter((i) => i.name.toLowerCase().includes(f)) : selectItems;
  }, [selectItems, selectFilter]);

  useInput(
    (input, key) => {
      if (mode !== 'menu') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        onExit({ type: 'exit' });
        exit();
        return;
      }
      if (key.upArrow) {
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setCursor((c) => Math.min(Math.max(0, filteredMenu.length - 1), c + 1));
        return;
      }
      if (key.backspace || key.delete) {
        if (filter) {
          setFilter((f) => f.slice(0, -1));
          setCursor(0);
        }
        return;
      }

      const sel = filteredMenu[Math.min(cursor, Math.max(0, filteredMenu.length - 1))];
      if (input === ' ' || key.return) {
        if (!sel) return;
        if (!sel.downloaded) {
          setStatus(`${sel.name} no esta descargado (usa [s] para clonar).`);
          return;
        }
        try {
          setRepoVisible(ctx, sel.name, !sel.visible);
          reloadRows();
          setStatus(`${sel.name}: ${!sel.visible ? 'visible' : 'oculto'} en workspace.`);
        } catch (e) {
          setStatus((e as Error).message);
        }
        return;
      }

      // Single-key hotkeys when filter is empty
      if (!filter && !key.ctrl && !key.meta) {
        if (input === 't' && sel) {
          if (!sel.downloaded) {
            setStatus(`${sel.name} no esta descargado.`);
            return;
          }
          onExit({ type: 'terminal', repo: sel.name });
          exit();
          return;
        }
        if (input === 's') {
          enterSelectMode();
          return;
        }
        if (input === 'u') {
          const res = updateCloudRegistry(ctx, { nonInteractive: true });
          reloadRows();
          setStatus(res.message.split('\n')[0]);
          return;
        }
        if (input === 'o') {
          try {
            setStatus(openWorkspaceInEditor(ctx));
          } catch (e) {
            setStatus((e as Error).message);
          }
          return;
        }
        if (input === 'x') {
          const res = installRecommendedExtensions(ctx);
          setStatus(
            !res.found
              ? 'No existe .vscode/extensions.json'
              : `Extensiones: +${res.installed.length} instaladas, ${res.alreadyInstalled} ya presentes.`
          );
          return;
        }
        if (input === 'y') {
          setMode('busy');
          setBusyLabel('Sincronizando repos de trabajo...');
          syncWorkRepos(ctx).then((res) => {
            const ok = res.filter((r) => r.kind === 'ok').length;
            const skip = res.filter((r) => r.kind === 'skip').length;
            const err = res.filter((r) => r.kind === 'error').length;
            reloadRows();
            setStatus(`Sync listo: ${ok} ok, ${skip} omitidos, ${err} errores.`);
            setMode('menu');
          });
          return;
        }
        if (input === 'Y') {
          setMode('mass-sync-confirm');
          return;
        }
        if (input === 'c') {
          const cloud = ctx.config.org
            ? updateCloudRegistry(ctx, { nonInteractive: true })
            : { ok: true, state: ensureInitializedState(ctx).state, message: '' };
          const cands = findCleanCandidates(ctx, cloud.state);
          if (!cands.length) {
            setStatus('No hay carpetas locales para limpiar.');
            return;
          }
          setCleanTargets(
            cands.map((c) => ({
              name: c.name,
              reason: c.reason === 'deleted_remote' ? 'eliminado en GitHub' : 'quitado de trabajo',
            }))
          );
          setMode('clean-confirm');
          return;
        }
        if (input === '/') {
          setFilter('');
          return;
        }
      }
    },
    { isActive: mode === 'menu' }
  );

  // Select mode input
  useInput(
    (input, key) => {
      if (mode !== 'select') return;
      if (key.escape || (key.ctrl && input === 'c')) {
        if (initialMode === 'select') {
          onExit({ type: 'exit' });
          exit();
        } else {
          setMode('menu');
        }
        return;
      }
      if (key.upArrow) {
        setSelectCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setSelectCursor((c) => Math.min(Math.max(0, filteredSelect.length - 1), c + 1));
        return;
      }
      if (key.backspace || key.delete) {
        setSelectFilter((f) => f.slice(0, -1));
        setSelectCursor(0);
        return;
      }
      if (input === ' ') {
        const item = filteredSelect[Math.min(selectCursor, Math.max(0, filteredSelect.length - 1))];
        if (!item) return;
        setSelectItems((prev) => prev.map((it) => (it.name === item.name ? { ...it, checked: !it.checked } : it)));
        return;
      }
      if (key.return) {
        const chosen = selectItems.filter((i) => i.checked).map((i) => i.name);
        setMode('busy');
        setBusyLabel(`Aplicando seleccion (${chosen.length} repo(s))...`);
        const res = applyRepoSelection(ctx, chosen, { nonInteractive: true, quiet: true });
        reloadRows();
        const msg = [
          `Repos activos: ${res.work.length}`,
          res.cloned.length ? `+${res.cloned.length} clonados` : '',
          res.failedClone.length ? `${res.failedClone.length} fallaron` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        setStatus(msg);
        if (initialMode === 'select') {
          onExit({ type: 'exit' });
          exit();
        } else {
          setMode('menu');
        }
        return;
      }
      if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
        setSelectFilter((f) => f + input);
        setSelectCursor(0);
      }
    },
    { isActive: mode === 'select' }
  );

  if (mode === 'busy') {
    return (
      <Box flexDirection="column">
        <HeaderBar title="gyt repo" meta={busyLabel} />
        <Text color="cyan">⏳ {busyLabel}</Text>
      </Box>
    );
  }

  if (mode === 'mass-sync-confirm') {
    const localCount = rows.filter((r) => r.downloaded).length;
    return (
      <CompactConfirm
        title={`⚠ SYNC MASIVO · ${localCount} repo(s) · TODAS las ramas`}
        lines={[
          '  Actualiza TODAS las ramas locales con remoto (fetch --all --prune + fast-forward).',
          '  Omite ramas divergidas o con cambios locales. Sin TTY requiere: --accept',
        ]}
        confirmLabel="Confirmar y sincronizar"
        onResult={(ok) => {
          if (!ok) {
            if (initialMode === 'mass-sync-confirm') {
              onExit({ type: 'exit' });
              exit();
            } else {
              setMode('menu');
            }
            return;
          }
          setMode('busy');
          setBusyLabel('Actualizando todas las ramas en todos los repos...');
          syncAllBranchesAcrossRepos(ctx).then((res) => {
            let upd = 0;
            let skip = 0;
            let err = 0;
            for (const r of res) {
              if (!r.fetchOk) err++;
              for (const b of r.branches) {
                if (b.kind === 'updated') upd++;
                else if (b.kind === 'skipped') skip++;
                else if (b.kind === 'error') err++;
              }
            }
            reloadRows();
            setStatus(`Sync masivo: ${upd} rama(s) actualizadas, ${skip} omitidas, ${err} errores.`);
            if (initialMode === 'mass-sync-confirm') {
              onExit({ type: 'exit' });
              exit();
            } else {
              setMode('menu');
            }
          });
        }}
      />
    );
  }

  if (mode === 'clean-confirm') {
    return (
      <CompactConfirm
        title={`⚠ Eliminar ${cleanTargets.length} carpeta(s) locales`}
        lines={[
          `  ${cleanTargets.map((t) => `${t.name} (${t.reason})`).join(', ')}`,
          '  Esta accion elimina permanentemente las carpetas locales seleccionadas.',
        ]}
        confirmLabel="Eliminar carpetas"
        onResult={(ok) => {
          if (ok) {
            const res = executeCleanRepos(ctx, cleanTargets.map((t) => t.name));
            reloadRows();
            setStatus(`Eliminadas: ${res.deleted.length}${res.failed.length ? ` · Fallaron: ${res.failed.length}` : ''}`);
          }
          setMode('menu');
        }}
      />
    );
  }

  if (mode === 'select') {
    const safeSel = Math.min(selectCursor, Math.max(0, filteredSelect.length - 1));
    const win = sliceWindow(filteredSelect, safeSel, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`gyt repo select · ${ctx.config.org || ctx.rootName}`} meta={`Filtro: ${selectFilter || '(escribe)'}`} />
        {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
        {win.visible.map((it, idx) => {
          const sel = win.start + idx === safeSel;
          const line = `${sel ? '❯' : ' '} [${it.checked ? 'x' : ' '}] ${it.name.padEnd(24)} ${it.local ? 'descargado' : 'remoto'}`;
          return (
            <Text key={it.name} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(line, cols)}
            </Text>
          );
        })}
        {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
        <Divider />
        <FooterBar status={status} hint="espacio marcar · enter aplicar · escribe para filtrar · esc volver" />
      </Box>
    );
  }

  const visibleCount = rows.filter((r) => r.visible).length;
  const safeIdx = Math.min(cursor, Math.max(0, filteredMenu.length - 1));
  const win = sliceWindow(filteredMenu, safeIdx, listRows);

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`gyt · ${ctx.config.org || ctx.rootName} [${ctx.mode}]`}
        meta={`${rows.length} activos · ${visibleCount} visibles`}
      />
      {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
      {filteredMenu.length === 0 ? (
        <Text dimColor>  Sin repos de trabajo. Pulsa [s] para seleccionar/clonar.</Text>
      ) : (
        win.visible.map((r, idx) => {
          const sel = win.start + idx === safeIdx;
          const badge = !r.downloaded
            ? '(no descargado)'
            : [
                r.branch || 'detached',
                r.focus ? `focus:${r.focus}` : '',
                r.ahead ? `↑${r.ahead}` : '',
                r.dirty ? `*${r.dirty}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
          const line = `${sel ? '❯' : ' '} [${r.visible ? 'x' : ' '}] ${r.name.padEnd(20)} ${badge}`;
          return (
            <Text key={r.name} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(line, cols)}
            </Text>
          );
        })
      )}
      {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
      <Divider />
      <FooterBar
        status={status}
        hint="espacio visible · t term · s select · y sync · Y sync-all · u update · c clean · o ws · x ext · esc"
      />
    </Box>
  );
};
