import React, { useEffect, useMemo, useState } from 'react';
import fs from 'node:fs';
import { Box, Text, useApp, useInput } from 'ink';
import { isRepoAllowed } from '../../core/config.ts';
import { generateDocsGuide } from '../../core/docs.ts';
import { fetchPendingPrCountsByRepoAsync } from '../../core/prs.ts';
import {
  applyRepoSelectionAsync,
  executeCleanRepos,
  fetchWorkReposBackgroundAsync,
  findCleanCandidates,
  getRepoDashboardRows,
  installRecommendedExtensions,
  openWorkspaceInEditor,
  RepoDashboardRow,
  syncAllBranchesAcrossRepos,
  syncWorkRepos,
  updateCloudRegistryAsync,
} from '../../core/repos.ts';
import {
  consumeSelfUpdateNotice,
  getAutoUpdatePreference,
  isAutoUpdateDisabledByEnv,
  runSelfUpdate,
  toggleAutoUpdateEnabled,
  triggerSilentSelfUpdate,
} from '../../core/selfUpdate.ts';
import { scanStaleBranchesAcrossWorkspaceAsync, StaleBranchCandidate } from '../../core/staleBranches.ts';
import { applyIgnore, ensureInitializedState, listLocalRepos, setRepoVisible, updateWorkspace } from '../../core/state.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, ProgressBar, sliceWindow, trunc, useViewport } from '../components.tsx';
import { StaleBranchesView } from './StaleBranchesView.tsx';

export type DashboardExitAction =
  | { type: 'exit' }
  | { type: 'terminal'; repo: string }
  | { type: 'pr-inbox'; repo: string }
  | { type: 'subview'; view: 'init' | 'config' | 'linear' | 'branch' | 'focus' | 'pr' | 'pr-br' | 'prune-branches' | 'copy' | 'doctor' };

type TabId = 'view' | 'download' | 'actions';
type OverlayMode = 'none' | 'mass-sync-confirm' | 'clean-confirm' | 'stale-branches' | 'busy' | 'log';

export type ActionCategoryId = 'sync' | 'update' | 'config' | 'repo';

export interface ActionItem {
  id: string;
  label: string;
  note: string;
}

export interface ActionCategory {
  id: ActionCategoryId;
  label: string;
  mediumLabel: string;
  shortLabel: string;
  items: ActionItem[];
}

export function buildActionCategories(
  ctx: WorkspaceContext,
  opts?: { autoUpdateEnabled?: boolean; autoUpdateDisabledByEnv?: boolean }
): ActionCategory[] {
  const autoUpdateEnabled = opts?.autoUpdateEnabled ?? getAutoUpdatePreference() === true;
  const autoUpdateDisabledByEnv = opts?.autoUpdateDisabledByEnv ?? isAutoUpdateDisabledByEnv();
  const categories: ActionCategory[] = [
    {
      id: 'sync',
      label: 'Sincronización',
      mediumLabel: 'Sincronización',
      shortLabel: 'Sync',
      items: [
        { id: 'sync', label: 'Sincronizar repos de trabajo', note: 'fetch --prune + pull --ff-only' },
        { id: 'sync-all', label: '⚠ Sync masivo (TODAS las ramas)', note: 'Actualiza todas las ramas locales' },
        { id: 'refresh', label: 'Reaplicar workspace (focus) y exclude', note: 'refresh + .git/info/exclude' },
        { id: 'copy', label: 'Copiar / mover archivos entre repos o ramas', note: 'repos copy' },
      ],
    },
    {
      id: 'update',
      label: 'Actualización e instalación',
      mediumLabel: 'Actualizar/Instalar',
      shortLabel: 'Act/Inst',
      items: [
        { id: 'select', label: 'Seleccionar / descargar repos de trabajo', note: 'Ir a pestaña [Descargar]' },
        { id: 'update', label: 'Actualizar catálogo desde GitHub', note: `org: ${ctx.config.org || '(sin org)'}` },
        { id: 'ext', label: 'Perfil y extensiones de organización', note: `.vscode/extensions.json → perfil ${ctx.config.org || ctx.rootName}` },
        { id: 'clean', label: 'Limpiar carpetas de repos eliminados', note: 'Borra carpetas fuera de trabajo' },
        { id: 'prune-branches', label: 'Limpiar ramas locales sin remoto (pr br)', note: 'PR cerrados y sin PR' },
        { id: 'upgrade', label: 'Actualizar CLI repos a última versión', note: 'repos upgrade' },
        {
          id: 'auto-update',
          label: autoUpdateEnabled ? 'Auto-actualización: Activa [ON]' : 'Auto-actualización: Inactiva [OFF]',
          note: autoUpdateDisabledByEnv
            ? 'bloqueada por REPOS_NO_AUTO_UPDATE / CI'
            : autoUpdateEnabled
              ? 'Enter para desactivar (cada 6h)'
              : 'Enter para activar (cada 6h)',
        },
      ],
    },
    {
      id: 'config',
      label: 'Configuración',
      mediumLabel: 'Configuración',
      shortLabel: 'Config',
      items: [
        { id: 'config', label: 'Configurar repos y ramas (repos config)', note: 'root + sub-repos por rama' },
        {
          id: 'linear',
          label: 'Linear · vincular proyecto y Backlog',
          note: ctx.config.linear
            ? `${ctx.config.linear.teamKey}${ctx.config.linear.projectName ? ` · ${ctx.config.linear.projectName}` : ''}`
            : 'opcional (API Key + Backlog)',
        },
        { id: 'init', label: 'Configurar org / repo de unificación', note: 'Enlazar, standalone o init root' },
        { id: 'open', label: 'Abrir workspace con perfil de org', note: `${ctx.config.workspaceFile} (--profile)` },
        { id: 'docs', label: 'Generar guía CLI_CONFIG_GUIDE.md', note: 'repos docs' },
      ],
    },
  ];
  if (ctx.repoDir) {
    categories.push({
      id: 'repo',
      label: 'Repo actual',
      mediumLabel: 'Repo',
      shortLabel: 'Repo',
      items: [
        { id: 'sub:branch', label: `Ramas de ${ctx.repoName}`, note: 'repos branch' },
        { id: 'sub:focus', label: `Enfocar carpeta en ${ctx.repoName}`, note: 'repos focus' },
        { id: 'sub:pr', label: `Pull Requests de ${ctx.repoName}`, note: 'repos pr' },
        { id: 'sub:pr-br', label: `Limpiar ramas sin remoto de ${ctx.repoName}`, note: 'repos pr br' },
        { id: 'sub:doctor', label: `Diagnóstico de ${ctx.repoName}`, note: 'repos doctor' },
      ],
    });
  }
  return categories;
}

export function navigateDashboardHorizontal(
  tab: TabId,
  actCatIdx: number,
  catCount: number,
  dir: 'next' | 'prev'
): { tab: TabId; actCatIdx: number } {
  const safeCount = Math.max(1, catCount);
  if (dir === 'next') {
    if (tab === 'view') return { tab: 'download', actCatIdx: 0 };
    if (tab === 'download') return { tab: 'actions', actCatIdx: 0 };
    if (actCatIdx < safeCount - 1) return { tab: 'actions', actCatIdx: actCatIdx + 1 };
    return { tab: 'view', actCatIdx: 0 };
  }
  if (tab === 'view') return { tab: 'actions', actCatIdx: safeCount - 1 };
  if (tab === 'download') return { tab: 'view', actCatIdx: 0 };
  if (actCatIdx > 0) return { tab: 'actions', actCatIdx: actCatIdx - 1 };
  return { tab: 'download', actCatIdx: 0 };
}

interface SelectItem {
  name: string;
  checked: boolean;
  wasWork: boolean;
  local: boolean;
}

export const RepoDashboard: React.FC<{
  ctx: WorkspaceContext;
  initialMode?: 'menu' | 'select' | 'mass-sync-confirm';
  onExit: (act: DashboardExitAction) => void;
}> = ({ ctx, initialMode = 'menu', onExit }) => {
  const { exit } = useApp();
  const [tab, setTab] = useState<TabId>(initialMode === 'select' ? 'download' : 'view');
  const [overlay, setOverlay] = useState<OverlayMode>(
    initialMode === 'mass-sync-confirm' ? 'mass-sync-confirm' : 'none'
  );

  // Tab 1: Vista / Workspace
  const [rows, setRows] = useState<RepoDashboardRow[]>(() => getRepoDashboardRows(ctx));
  const [viewCursor, setViewCursor] = useState(0);
  const [viewFilter, setViewFilter] = useState('');
  const [viewFiltering, setViewFiltering] = useState(false);
  const [prCounts, setPrCounts] = useState<Record<string, number>>({});
  const [prTotal, setPrTotal] = useState(0);

  // Tab 2: Descargar / Seleccionar repos de trabajo
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [selectItems, setSelectItems] = useState<SelectItem[]>([]);
  const [selectCursor, setSelectCursor] = useState(0);
  const [selectFilter, setSelectFilter] = useState('');

  // Tab 3: Acciones (sub-pestañas por categoría)
  const [actCatIdx, setActCatIdx] = useState(0);
  const [actCursor, setActCursor] = useState(0);
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(() => getAutoUpdatePreference() === true);
  const autoUpdateDisabledByEnv = isAutoUpdateDisabledByEnv();

  // Shared overlays (busy progress + scrollable result log + clean targets)
  const [status, setStatus] = useState(() => consumeSelfUpdateNotice() || '');
  const [busyTitle, setBusyTitle] = useState('');
  const [busyProgress, setBusyProgress] = useState<{ current: number; total: number; detail?: string } | null>(null);
  const [logTitle, setLogTitle] = useState('');
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logScroll, setLogScroll] = useState(0);
  const [cleanTargets, setCleanTargets] = useState<Array<{ name: string; reason: string }>>([]);
  const [stalePromptCandidates, setStalePromptCandidates] = useState<StaleBranchCandidate[]>([]);

  const { cols, listRows } = useViewport(6);

  const reloadRows = () => setRows(getRepoDashboardRows(ctx));

  const loadCatalog = async (forceRefresh = false) => {
    if (catalogLoading) return;
    if (catalogLoaded && !forceRefresh) return;
    setCatalogLoading(true);
    setStatus('Consultando repositorios en GitHub...');
    const local = new Set(listLocalRepos(ctx));
    const cloud = ctx.config.org
      ? await updateCloudRegistryAsync(ctx)
      : { ok: false, state: ensureInitializedState(ctx).state, message: 'Sin organizacion configurada.' };
    const all = [...new Set([...cloud.state.known, ...local, ...cloud.state.work])]
      .filter((n) => isRepoAllowed(ctx, n))
      .sort((a, b) => a.localeCompare(b));
    const workSet = new Set(cloud.state.work);
    setSelectItems(
      all.map((name) => ({
        name,
        checked: workSet.has(name),
        wasWork: workSet.has(name),
        local: local.has(name),
      }))
    );
    setSelectCursor(0);
    setCatalogLoaded(true);
    setCatalogLoading(false);
    setStatus(cloud.ok ? `${all.length} repo(s) disponibles en ${ctx.config.org}.` : cloud.message);
  };

  useEffect(() => {
    let alive = true;
    fetchPendingPrCountsByRepoAsync(ctx).then((res) => {
      if (!alive) return;
      setPrCounts(res.counts);
      setPrTotal(res.total);
    });
    fetchWorkReposBackgroundAsync(ctx).then(() => {
      if (!alive) return;
      setRows(getRepoDashboardRows(ctx));
    });
    if (initialMode === 'menu' && process.env.REPOS_NO_STALE_SCAN !== '1') {
      scanStaleBranchesAcrossWorkspaceAsync(ctx, {
        allRepos: !ctx.repoDir,
        includeNoPr: false,
        fetchPrune: true,
      })
        .then((found) => {
          if (!alive || found.length === 0) return;
          setStalePromptCandidates(found);
          setOverlay((cur) => (cur === 'none' ? 'stale-branches' : cur));
        })
        .catch(() => {
          /* ignore background scan errors */
        });
    }
    return () => {
      alive = false;
    };
  }, [ctx, initialMode]);

  useEffect(() => {
    if (tab === 'download' && !catalogLoaded && !catalogLoading) {
      loadCatalog(false);
    }
  }, [tab]);

  const filteredView = useMemo(() => {
    const f = viewFilter.toLowerCase();
    return f ? rows.filter((r) => r.name.toLowerCase().includes(f)) : rows;
  }, [rows, viewFilter]);

  const filteredSelect = useMemo(() => {
    const f = selectFilter.toLowerCase();
    return f ? selectItems.filter((i) => i.name.toLowerCase().includes(f)) : selectItems;
  }, [selectItems, selectFilter]);

  const actionCategories = useMemo(
    () => buildActionCategories(ctx, { autoUpdateEnabled, autoUpdateDisabledByEnv }),
    [ctx, autoUpdateEnabled, autoUpdateDisabledByEnv]
  );
  const safeActCatIdx = Math.min(actCatIdx, Math.max(0, actionCategories.length - 1));
  const activeActionCategory = actionCategories[safeActCatIdx] || actionCategories[0];
  const activeActionItems = activeActionCategory ? activeActionCategory.items : [];

  const showResultLog = (title: string, lines: string[]) => {
    setLogTitle(title);
    setLogLines(lines.length ? lines : ['Sin detalles adicionales.']);
    setLogScroll(0);
    setOverlay('log');
  };

  const runSync = async () => {
    const total = rows.filter((r) => r.downloaded).length;
    setBusyTitle('Sincronizando repos de trabajo...');
    setBusyProgress(total > 0 ? { current: 0, total } : null);
    setLogLines([]);
    setOverlay('busy');
    const lines: string[] = [];
    let done = 0;
    const results = await syncWorkRepos(ctx, {
      onResult: (r) => {
        done++;
        const icon = r.kind === 'ok' ? '✓' : r.kind === 'info' ? 'ℹ' : r.kind === 'skip' ? '•' : '✖';
        lines.push(`${icon} ${r.name.padEnd(22)} ${r.message}`);
        setLogLines([...lines]);
        if (total > 0) setBusyProgress({ current: done, total, detail: r.name });
      },
    });
    setBusyProgress(null);
    reloadRows();
    const ok = results.filter((r) => r.kind === 'ok').length;
    const skip = results.filter((r) => r.kind === 'skip').length;
    const err = results.filter((r) => r.kind === 'error').length;
    showResultLog(`Sync terminado · ${ok} ok · ${skip} omitidos · ${err} errores`, lines.length ? lines : ['No hay repos descargados.']);
  };

  const runMassSync = async () => {
    const total = rows.filter((r) => r.downloaded).length;
    setBusyTitle('Sync masivo · actualizando todas las ramas...');
    setBusyProgress(total > 0 ? { current: 0, total } : null);
    setLogLines([]);
    setOverlay('busy');
    const lines: string[] = [];
    let done = 0;
    const results = await syncAllBranchesAcrossRepos(ctx, {
      onRepoDone: (r) => {
        done++;
        if (!r.fetchOk) {
          lines.push(`✖ ${r.repo}: ${r.error || 'fallo fetch'}`);
        } else {
          const upd = r.branches.filter((b) => b.kind === 'updated');
          const sk = r.branches.filter((b) => b.kind === 'skipped');
          const er = r.branches.filter((b) => b.kind === 'error');
          lines.push(`● ${r.repo} (${r.branches.length} ramas: +${upd.length} act, ${sk.length} omit, ${er.length} err)`);
          for (const b of r.branches) {
            if (b.kind !== 'up-to-date') {
              const ic = b.kind === 'updated' ? '↑' : b.kind === 'skipped' ? '•' : '✖';
              lines.push(`   ${ic} ${b.branch}: ${b.message}`);
            }
          }
        }
        setLogLines([...lines]);
        if (total > 0) setBusyProgress({ current: done, total, detail: r.repo });
      },
    });
    setBusyProgress(null);
    reloadRows();
    let updTotal = 0;
    for (const r of results) updTotal += r.branches.filter((b) => b.kind === 'updated').length;
    showResultLog(`Sync masivo terminado · ${results.length} repo(s) · ${updTotal} rama(s) actualizadas`, lines);
  };

  const runCloudUpdate = async () => {
    setBusyTitle(`Actualizando catálogo de ${ctx.config.org}...`);
    setBusyProgress(null);
    setLogLines([]);
    setOverlay('busy');
    const res = await updateCloudRegistryAsync(ctx);
    reloadRows();
    setCatalogLoaded(false);
    showResultLog('Catálogo de GitHub actualizado', res.message.split('\n'));
  };

  const triggerClean = async () => {
    setBusyTitle('Verificando carpetas locales para limpiar...');
    setBusyProgress(null);
    setLogLines([]);
    setOverlay('busy');
    const cloud = ctx.config.org
      ? await updateCloudRegistryAsync(ctx)
      : { ok: true, state: ensureInitializedState(ctx).state, message: '' };
    const cands = findCleanCandidates(ctx, cloud.state);
    if (!cands.length) {
      setStatus('No hay carpetas locales para limpiar.');
      setOverlay('none');
      return;
    }
    setCleanTargets(
      cands.map((c) => ({
        name: c.name,
        reason: c.reason === 'deleted_remote' ? 'eliminado en GitHub' : 'quitado de trabajo',
      }))
    );
    setOverlay('clean-confirm');
  };

  const runActionById = async (id: string) => {
    switch (id) {
      case 'select':
        setTab('download');
        return;
      case 'sync':
        await runSync();
        return;
      case 'sync-all':
        setOverlay('mass-sync-confirm');
        return;
      case 'update':
        await runCloudUpdate();
        return;
      case 'clean':
        await triggerClean();
        return;
      case 'prune-branches':
        onExit({ type: 'subview', view: 'prune-branches' });
        exit();
        return;
      case 'copy':
        onExit({ type: 'subview', view: 'copy' });
        exit();
        return;
      case 'upgrade': {
        setBusyTitle('Comprobando actualizaciones de repos...');
        setBusyProgress(null);
        setLogLines([]);
        setOverlay('busy');
        const res = await runSelfUpdate({ silent: false });
        if (res.error) {
          showResultLog('Actualización de repos', [`✖ ${res.error}`]);
        } else if (res.skippedReason === 'dev-checkout') {
          showResultLog('Actualización de repos', [
            `ℹ repos v${res.currentVersion} corre desde código fuente local.`,
            `  Ruta: ${res.targetPath}`,
          ]);
        } else if (res.skippedReason) {
          showResultLog('Actualización de repos', [`ℹ Omitida (${res.skippedReason}).`]);
        } else if (res.upToDate) {
          showResultLog('Actualización de repos', [
            `✓ repos v${res.currentVersion} ya está en la última versión.`,
          ]);
        } else {
          showResultLog('Actualización de repos', [
            `✓ repos actualizado (v${res.currentVersion} → v${res.latestVersion}) [${res.mode}].`,
            '→ Cierra y vuelve a abrir repos para usar la nueva versión.',
          ]);
        }
        return;
      }
      case 'auto-update': {
        const next = toggleAutoUpdateEnabled();
        setAutoUpdateEnabledState(next);
        if (autoUpdateDisabledByEnv) {
          setStatus(
            `Preferencia guardada (${next ? 'activada' : 'desactivada'}), pero bloqueada en esta sesión por REPOS_NO_AUTO_UPDATE/CI.`
          );
        } else if (next) {
          triggerSilentSelfUpdate();
          setStatus('✓ Auto-actualización activada (comprueba en segundo plano cada 6h).');
        } else {
          setStatus('✓ Auto-actualización desactivada (actualización manual con "repos upgrade").');
        }
        return;
      }
      case 'ext': {
        const res = installRecommendedExtensions(ctx);
        const localSet = new Set(res.installedLocal.map((x) => x.toLowerCase()));
        const lines = !res.found && !res.profileName
          ? ['No existe .vscode/extensions.json.']
          : !res.editorAvailable
            ? [`No se pudo ejecutar "${ctx.config.editor}".`]
            : [
                ...(res.profileName ? [`Perfil del editor: ${res.profileName}`] : []),
                ...(res.syncedConfigFiles.length
                  ? [`✓ Config .vscode trasladada al perfil: ${res.syncedConfigFiles.join(', ')}`]
                  : []),
                `Ya instaladas: ${res.alreadyInstalled}`,
                ...res.installed.map((e) =>
                  localSet.has(e.toLowerCase()) ? `✓ Instalada (local/no publicada): ${e}` : `✓ Instalada: ${e}`
                ),
                ...res.failed.map((e) => `✖ Fallo: ${e}`),
              ];
        showResultLog('Perfil y extensiones del editor', lines);
        return;
      }
      case 'open':
        try {
          setStatus(openWorkspaceInEditor(ctx));
        } catch (e) {
          setStatus((e as Error).message);
        }
        return;
      case 'refresh': {
        const { state } = ensureInitializedState(ctx);
        const changed = updateWorkspace(ctx);
        const tracked = applyIgnore(ctx, state);
        reloadRows();
        setStatus(
          `${changed ? 'Workspace actualizado' : 'Workspace sin cambios'}${tracked.length ? ` · rastreados: ${tracked.join(', ')}` : ''}.`
        );
        return;
      }
      case 'config':
        onExit({ type: 'subview', view: 'config' });
        exit();
        return;
      case 'linear':
        onExit({ type: 'subview', view: 'linear' });
        exit();
        return;
      case 'init':
        onExit({ type: 'subview', view: 'init' });
        exit();
        return;
      case 'docs': {
        const res = generateDocsGuide(ctx);
        setStatus(`Documentación generada: ${res.file}`);
        return;
      }
      case 'sub:branch':
      case 'sub:focus':
      case 'sub:pr':
      case 'sub:pr-br':
      case 'sub:doctor':
        onExit({ type: 'subview', view: id.slice(4) as 'branch' | 'focus' | 'pr' | 'pr-br' | 'doctor' });
        exit();
        return;
    }
  };

  const applySelection = async () => {
    const chosen = selectItems.filter((i) => i.checked).map((i) => i.name);
    const toCloneCount = selectItems.filter((i) => i.checked && !i.local).length;
    setBusyTitle(`Aplicando selección (${chosen.length} repo(s))...`);
    setBusyProgress(toCloneCount > 0 ? { current: 0, total: toCloneCount } : null);
    setLogLines([]);
    setOverlay('busy');
    const lines: string[] = [];
    let clonedDone = 0;
    const res = await applyRepoSelectionAsync(ctx, chosen, (line) => {
      lines.push(line);
      setLogLines([...lines]);
      if (toCloneCount > 0) {
        if (line.startsWith('✓') || line.startsWith('✖')) clonedDone++;
        setBusyProgress({ current: Math.min(clonedDone, toCloneCount), total: toCloneCount, detail: line.replace(/^[→✓✖•⚠]\s*/, '') });
      }
    });
    setBusyProgress(null);
    reloadRows();
    setCatalogLoaded(false);
    if (res.removed.length) lines.push(`• Quitados de trabajo (siguen en disco): ${res.removed.join(', ')}`);
    if (res.trackedSubrepos.length) lines.push(`⚠ Rastreados por el padre: ${res.trackedSubrepos.join(', ')}`);
    if (!lines.length) lines.push(`Repos de trabajo activos: ${res.work.length}.`);
    if (initialMode === 'select') {
      showResultLog(`Selección aplicada · ${res.work.length} activo(s)`, lines);
    } else {
      setTab('view');
      showResultLog(`Selección aplicada · ${res.work.length} activo(s)`, lines);
    }
  };

  // Overlay: Log viewer input
  useInput(
    (input, key) => {
      if (overlay !== 'log') return;
      if (key.upArrow) {
        setLogScroll((s) => Math.max(0, s - 1));
        return;
      }
      if (key.downArrow) {
        setLogScroll((s) => Math.min(Math.max(0, logLines.length - listRows), s + 1));
        return;
      }
      if (key.return || key.escape || input === ' ' || input === 'q' || input === 'Q' || (key.ctrl && input === 'c')) {
        if (initialMode === 'select' || initialMode === 'mass-sync-confirm') {
          onExit({ type: 'exit' });
          exit();
        } else {
          setOverlay('none');
        }
      }
    },
    { isActive: overlay === 'log' }
  );

  // Main tabbed input (when no overlay is active)
  useInput(
    (input, key) => {
      if (overlay !== 'none') return;

      if (key.ctrl && input === 'c') {
        onExit({ type: 'exit' });
        exit();
        return;
      }

      // Natural tab & action-category navigation with ← / → (and Tab)
      if (key.rightArrow || key.tab) {
        setViewFiltering(false);
        const next = navigateDashboardHorizontal(tab, safeActCatIdx, actionCategories.length, 'next');
        setTab(next.tab);
        setActCatIdx(next.actCatIdx);
        setActCursor(0);
        setStatus('');
        return;
      }
      if (key.leftArrow) {
        setViewFiltering(false);
        const prev = navigateDashboardHorizontal(tab, safeActCatIdx, actionCategories.length, 'prev');
        setTab(prev.tab);
        setActCatIdx(prev.actCatIdx);
        setActCursor(0);
        setStatus('');
        return;
      }

      // --- TAB 1: VISTA / WORKSPACE ---
      if (tab === 'view') {
        if (key.escape) {
          if (viewFiltering || viewFilter) {
            setViewFiltering(false);
            setViewFilter('');
            setViewCursor(0);
            return;
          }
          onExit({ type: 'exit' });
          exit();
          return;
        }
        if (key.upArrow) {
          setViewCursor((c) => Math.max(0, c - 1));
          return;
        }
        if (key.downArrow) {
          setViewCursor((c) => Math.min(Math.max(0, filteredView.length - 1), c + 1));
          return;
        }
        if (viewFiltering) {
          if (key.backspace || key.delete) {
            setViewFilter((f) => f.slice(0, -1));
            setViewCursor(0);
            return;
          }
          if (key.return) {
            setViewFiltering(false);
            return;
          }
          if (input && input.length === 1 && input >= ' ' && !key.ctrl && !key.meta) {
            setViewFilter((f) => f + input);
            setViewCursor(0);
          }
          return;
        }

        const sel = filteredView[Math.min(viewCursor, Math.max(0, filteredView.length - 1))];
        if (input === ' ' || key.return) {
          if (!sel) {
            setTab('download');
            return;
          }
          if (!sel.downloaded) {
            setStatus(`${sel.name} no está descargado: pulsa [→] o [s] para clonarlo.`);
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

        if (!key.ctrl && !key.meta) {
          if (input === 'q' || input === 'Q') { onExit({ type: 'exit' }); exit(); return; }
          if (input === 's') { setTab('download'); return; }
          if (input === '/') { setViewFiltering(true); return; }
          if (input === 't') {
            if (sel) {
              if (!sel.downloaded) { setStatus(`${sel.name} no está descargado.`); return; }
              onExit({ type: 'terminal', repo: sel.name });
              exit();
              return;
            }
            if (ctx.mode === 'root') {
              onExit({ type: 'terminal', repo: ctx.rootName });
              exit();
              return;
            }
          }
          if (input === 'p' && sel) {
            if (!sel.downloaded) { setStatus(`${sel.name} no está descargado.`); return; }
            onExit({ type: 'pr-inbox', repo: sel.name });
            exit();
            return;
          }
          if (input === 'y') { runSync(); return; }
          if (input === 'Y') { setOverlay('mass-sync-confirm'); return; }
          if (input === 'u') { runCloudUpdate(); return; }
          if (input === 'c') { triggerClean(); return; }
          if (input === 'o') {
            if (!fs.existsSync(ctx.workspaceFile)) {
              setStatus(`No existe ${ctx.config.workspaceFile} en ${ctx.rootDir}.`);
              return;
            }
            runActionById('open');
            return;
          }
          if (input === 'x') { runActionById('ext'); return; }
        }
        return;
      }

      // --- TAB 2: DESCARGAR / SELECCIONAR REPOS ---
      if (tab === 'download') {
        if (key.escape) {
          if (selectFilter) {
            setSelectFilter('');
            setSelectCursor(0);
            return;
          }
          onExit({ type: 'exit' });
          exit();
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
        if (key.ctrl && input === 'r') {
          loadCatalog(true);
          return;
        }
        if (input === ' ') {
          const item = filteredSelect[Math.min(selectCursor, Math.max(0, filteredSelect.length - 1))];
          if (!item) return;
          setSelectItems((prev) => prev.map((it) => (it.name === item.name ? { ...it, checked: !it.checked } : it)));
          return;
        }
        if (key.return) {
          if (catalogLoading) return;
          applySelection();
          return;
        }
        if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
          setSelectFilter((f) => f + input);
          setSelectCursor(0);
        }
        return;
      }

      // --- TAB 3: ACCIONES (por categorías) ---
      if (tab === 'actions') {
        if (key.escape || input === 'q' || input === 'Q') {
          onExit({ type: 'exit' });
          exit();
          return;
        }
        if (key.upArrow) {
          setActCursor((c) => Math.max(0, c - 1));
          return;
        }
        if (key.downArrow) {
          setActCursor((c) => Math.min(Math.max(0, activeActionItems.length - 1), c + 1));
          return;
        }
        if (!key.ctrl && !key.meta && input >= '1' && input <= '9') {
          const idx = Number(input) - 1;
          if (idx < actionCategories.length) {
            setActCatIdx(idx);
            setActCursor(0);
            setStatus('');
            return;
          }
        }
        if (input === 's') { setTab('download'); return; }
        if (key.return) {
          const act = activeActionItems[Math.min(actCursor, Math.max(0, activeActionItems.length - 1))];
          if (act) runActionById(act.id);
        }
      }
    },
    { isActive: overlay === 'none' }
  );

  const totalPendingPush = useMemo(
    () => rows.reduce((acc, r) => acc + r.pendingPush, 0),
    [rows]
  );
  const totalPendingPull = useMemo(
    () => rows.reduce((acc, r) => acc + r.pendingPull, 0),
    [rows]
  );

  // ---------- OVERLAYS ----------
  if (overlay === 'busy') {
    const tail = logLines.slice(-Math.max(3, listRows - 1));
    return (
      <Box flexDirection="column">
        <HeaderBar title={busyTitle} color="cyan" />
        <ProgressBar
          label={busyProgress ? 'Progreso' : 'Trabajando'}
          current={busyProgress?.current}
          total={busyProgress?.total}
          detail={busyProgress?.detail}
        />
        {tail.map((l, i) => (
          <Text key={i}>{trunc(`  ${l}`, cols)}</Text>
        ))}
      </Box>
    );
  }

  if (overlay === 'log') {
    const visibleLines = logLines.slice(logScroll, logScroll + listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={logTitle} color="green" />
        {logScroll > 0 ? <Text dimColor>  ↑ {logScroll} más</Text> : null}
        {visibleLines.map((l, i) => (
          <Text key={i}>{trunc(`  ${l}`, cols)}</Text>
        ))}
        {logScroll + listRows < logLines.length ? (
          <Text dimColor>  ↓ {logLines.length - (logScroll + listRows)} más</Text>
        ) : null}
        <Divider />
        <FooterBar hint="↑↓ desplazar · enter/espacio/esc volver" />
      </Box>
    );
  }

  if (overlay === 'mass-sync-confirm') {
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
              setOverlay('none');
            }
            return;
          }
          runMassSync();
        }}
      />
    );
  }

  if (overlay === 'stale-branches') {
    return (
      <StaleBranchesView
        ctx={ctx}
        embedded
        initialCandidates={stalePromptCandidates}
        includeNoPr={false}
        title={`⚠ ${stalePromptCandidates.length} rama(s) locales con PR cerrado y sin remoto`}
        subtitle="Estas ramas ya no tienen origen y su PR fue cerrado/merged. ¿Deseas borrarlas?"
        onDone={(res) => {
          reloadRows();
          if (res?.message) setStatus(res.message);
          setStalePromptCandidates([]);
          setOverlay('none');
        }}
      />
    );
  }

  if (overlay === 'clean-confirm') {
    return (
      <CompactConfirm
        title={`⚠ Eliminar ${cleanTargets.length} carpeta(s) locales`}
        lines={[
          `  ${cleanTargets.map((t) => `${t.name} (${t.reason})`).join(', ')}`,
          '  Esta acción elimina permanentemente las carpetas locales seleccionadas.',
        ]}
        confirmLabel="Eliminar carpetas"
        onResult={(ok) => {
          if (ok) {
            const res = executeCleanRepos(ctx, cleanTargets.map((t) => t.name));
            reloadRows();
            setCatalogLoaded(false);
            setStatus(`Eliminadas: ${res.deleted.length}${res.failed.length ? ` · Fallaron: ${res.failed.length}` : ''}`);
          }
          setOverlay('none');
        }}
      />
    );
  }

  // ---------- TAB BAR HEADER (1 line) ----------
  const TabHeader = () => (
    <Box gap={1} overflow="hidden">
      <Text bold color="cyan" wrap="truncate">
        repos · {ctx.config.org || ctx.rootName}
      </Text>
      <Text dimColor>│</Text>
      <Text bold={tab === 'view'} color={tab === 'view' ? 'green' : undefined} dimColor={tab !== 'view'} wrap="truncate">
        {tab === 'view' ? '[Vista]' : 'Vista'}
      </Text>
      <Text bold={tab === 'download'} color={tab === 'download' ? 'green' : undefined} dimColor={tab !== 'download'} wrap="truncate">
        {tab === 'download' ? '[Descargar]' : 'Descargar'}
      </Text>
      <Text bold={tab === 'actions'} color={tab === 'actions' ? 'green' : undefined} dimColor={tab !== 'actions'} wrap="truncate">
        {tab === 'actions' ? '[Acciones]' : 'Acciones'}
      </Text>
      {prTotal > 0 ? (
        <Text bold color="yellow" wrap="truncate">
          · PR:{prTotal}
        </Text>
      ) : null}
      {totalPendingPush > 0 ? (
        <Text bold color="magenta" wrap="truncate">
          · ↑{totalPendingPush}
        </Text>
      ) : null}
      {totalPendingPull > 0 ? (
        <Text bold color="cyan" wrap="truncate">
          · ↓{totalPendingPull}
        </Text>
      ) : null}
    </Box>
  );

  // ---------- TAB 1: VISTA / WORKSPACE ----------
  if (tab === 'view') {
    const safeIdx = Math.min(viewCursor, Math.max(0, filteredView.length - 1));
    const win = sliceWindow(filteredView, safeIdx, listRows);
    const hasWorkspace = fs.existsSync(ctx.workspaceFile);
    const viewHint =
      hasWorkspace && prTotal > 0
        ? '←→ tab · esp vis · o ws · p pr · t term · y sync · / buscar · q/esc'
        : hasWorkspace
          ? '←→ tab · esp visible · o workspace · t term · y sync · / buscar · q/esc'
          : prTotal > 0
            ? '←→ tab · esp vis · p pr · t term · s desc · y sync · / buscar · q/esc'
            : '←→ tab · esp visible · t term · s descargar · y sync · / buscar · q/esc';
    return (
      <Box flexDirection="column">
        <TabHeader />
        {viewFiltering || viewFilter ? (
          <Text color="cyan">Filtro: {viewFilter}█</Text>
        ) : null}
        {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
        {filteredView.length === 0 ? (
          <Text color="yellow">  Sin repos activos. Pulsa [→] o [s] para ir a [Descargar] y elegir repos.</Text>
        ) : (
          win.visible.map((r, idx) => {
            const sel = win.start + idx === safeIdx;
            const pendingPrs = prCounts[r.name.toLowerCase()] || 0;
            const branchesTag = r.branchCount > 0 ? `${r.branchCount}r` : '';
            const pushTag = r.pendingPush > 0 ? `↑${r.pendingPush}` : '';
            const pullTag = r.pendingPull > 0 ? `↓${r.pendingPull}` : '';
            const badge = !r.downloaded
              ? pendingPrs > 0
                ? `(no descargado) · PR:${pendingPrs}`
                : '(no descargado)'
              : [
                  r.branch || 'detached',
                  branchesTag,
                  pushTag,
                  pullTag,
                  pendingPrs > 0 ? `PR:${pendingPrs}` : '',
                  r.focus ? `focus:${r.focus}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
            const line = `${sel ? '❯' : ' '} [${r.visible ? 'x' : ' '}] ${r.name.padEnd(20)} ${badge}`;
            return (
              <Text key={r.name} bold={sel} color={sel ? 'cyan' : pendingPrs > 0 ? 'yellow' : undefined} wrap="truncate">
                {trunc(line, cols)}
              </Text>
            );
          })
        )}
        {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
        <Divider />
        <FooterBar status={status} hint={viewHint} />
      </Box>
    );
  }

  // ---------- TAB 2: DESCARGAR / SELECCIONAR REPOS ----------
  if (tab === 'download') {
    const safeSel = Math.min(selectCursor, Math.max(0, filteredSelect.length - 1));
    const win = sliceWindow(filteredSelect, safeSel, listRows);
    const toClone = selectItems.filter((i) => i.checked && !i.local).length;
    const toRemove = selectItems.filter((i) => !i.checked && i.wasWork).length;
    return (
      <Box flexDirection="column">
        <TabHeader />
        <Text dimColor>
          Filtro: {selectFilter || '(escribe para buscar)'} · {selectItems.filter((i) => i.checked).length} marcados
          {toClone ? ` (+${toClone} por clonar)` : ''}
          {toRemove ? ` (-${toRemove} a quitar)` : ''}
        </Text>
        {catalogLoading ? (
          <ProgressBar label="Consultando repositorios en GitHub" />
        ) : filteredSelect.length === 0 ? (
          <Text dimColor>  (sin coincidencias · Ctrl+R para actualizar desde GitHub)</Text>
        ) : (
          <>
            {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
            {win.visible.map((it, idx) => {
              const sel = win.start + idx === safeSel;
              const rowInfo = rows.find((r) => r.name === it.name);
              const pendingPrs = prCounts[it.name.toLowerCase()] || 0;
              const extras = [
                rowInfo && rowInfo.branchCount > 0 ? `${rowInfo.branchCount}r` : '',
                rowInfo && rowInfo.pendingPush > 0 ? `↑${rowInfo.pendingPush}` : '',
                rowInfo && rowInfo.pendingPull > 0 ? `↓${rowInfo.pendingPull}` : '',
                pendingPrs > 0 ? `PR:${pendingPrs}` : '',
              ].filter(Boolean);
              const baseTag = !it.local && it.checked
                ? 'remoto → clonar'
                : it.wasWork && !it.checked
                  ? 'descargado → quitar'
                  : it.local
                    ? 'descargado'
                    : 'remoto';
              const tag = [baseTag, ...extras].join(' · ');
              const line = `${sel ? '❯' : ' '} [${it.checked ? 'x' : ' '}] ${it.name.padEnd(24)} ${tag}`;
              return (
                <Text key={it.name} bold={sel} color={sel ? 'cyan' : !it.local && it.checked ? 'green' : undefined} wrap="truncate">
                  {trunc(line, cols)}
                </Text>
              );
            })}
            {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
          </>
        )}
        <Divider />
        <FooterBar status={status} hint="espacio marcar · enter aplicar/clonar · ←→ pestaña · ctrl+r actualizar · esc" />
      </Box>
    );
  }

  // ---------- TAB 3: ACCIONES (sub-pestañas por categoría) ----------
  const safeAct = Math.min(actCursor, Math.max(0, activeActionItems.length - 1));
  const winAct = sliceWindow(activeActionItems, safeAct, Math.max(3, listRows - 1));
  const fullBarLen = actionCategories.reduce((acc, c, i) => acc + `${i + 1}:${c.label}`.length + 2, 2);
  const medBarLen = actionCategories.reduce((acc, c, i) => acc + `${i + 1}:${c.mediumLabel}`.length + 2, 2);
  const pickCatLabel = (c: ActionCategory) =>
    cols >= fullBarLen ? c.label : cols >= medBarLen ? c.mediumLabel : c.shortLabel;
  return (
    <Box flexDirection="column">
      <TabHeader />
      <Box gap={2} overflow="hidden">
        {actionCategories.map((cat, idx) => {
          const active = idx === safeActCatIdx;
          const text = `${idx + 1}:${pickCatLabel(cat)}`;
          return (
            <Text key={cat.id} bold={active} color={active ? 'cyan' : undefined} dimColor={!active} wrap="truncate">
              {active ? `[${text}]` : text}
            </Text>
          );
        })}
      </Box>
      {winAct.moreAbove > 0 ? <Text dimColor>  ↑ {winAct.moreAbove} más</Text> : null}
      {winAct.visible.map((a, idx) => {
        const sel = winAct.start + idx === safeAct;
        const line = `${sel ? '❯' : ' '} ${a.label.padEnd(40)} ${a.note}`;
        return (
          <Text key={a.id} bold={sel} color={sel ? 'cyan' : undefined} wrap="truncate">
            {trunc(line, cols)}
          </Text>
        );
      })}
      {winAct.moreBelow > 0 ? <Text dimColor>  ↓ {winAct.moreBelow} más</Text> : null}
      <Divider />
      <FooterBar
        status={status}
        hint={`↑↓ mover · enter ejecutar · ←→/1-${actionCategories.length} categoría/pestaña · q/esc salir`}
      />
    </Box>
  );
};
