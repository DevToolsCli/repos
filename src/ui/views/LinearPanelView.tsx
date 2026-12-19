import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  clearLinearAuth,
  fetchLinearBacklogIssues,
  filterBacklogAutocomplete,
  getLinearApiKey,
  LINEAR_SETTINGS_API_URL,
  LinearBacklogIssue,
  LinearTeamOption,
  listLinearTeamsAndProjects,
  maskLinearApiKey,
  readLinearAuth,
  saveLinearAuth,
  saveLinearProjectToWorkspace,
  suggestBranchNameForIssue,
  validateLinearApiKey,
} from '../../core/linear.ts';
import { openInBrowser } from '../../core/prs.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, ProgressBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export type LinearPanelMode = 'auto' | 'login' | 'link' | 'backlog';

export type LinearPanelExit =
  | { type: 'exit' }
  | { type: 'create-branch'; issue: LinearBacklogIssue };

export interface LinearPanelViewProps {
  ctx: WorkspaceContext;
  initialMode?: LinearPanelMode;
  onExit: (action: LinearPanelExit) => void;
}

type ScreenState = 'login' | 'validating' | 'loading-teams' | 'pick-team' | 'pick-project' | 'backlog';

export const LinearPanelView: React.FC<LinearPanelViewProps> = ({
  ctx,
  initialMode = 'auto',
  onExit,
}) => {
  const { exit } = useApp();
  const { cols, listRows } = useViewport(7);

  const initialAuth = getLinearApiKey();
  const initialLinked = Boolean(ctx.config.linear && (ctx.config.linear.projectId || ctx.config.linear.teamId));

  const computeStartScreen = (): ScreenState => {
    if (initialMode === 'login') return 'login';
    if (!initialAuth) return 'login';
    if (initialMode === 'link' || !initialLinked) return 'loading-teams';
    return 'backlog';
  };

  const [screen, setScreen] = useState<ScreenState>(computeStartScreen);
  const [status, setStatus] = useState('');
  const [statusColor, setStatusColor] = useState<'yellow' | 'green' | 'red' | 'cyan'>('yellow');

  // Login screen state
  const [apiKeyInput, setApiKeyInput] = useState('');

  // Team / project link state
  const [teams, setTeams] = useState<LinearTeamOption[]>([]);
  const [teamCursor, setTeamCursor] = useState(0);
  const [selectedTeam, setSelectedTeam] = useState<LinearTeamOption | null>(null);
  const [projCursor, setProjCursor] = useState(0);

  // Backlog screen state
  const [loadingBacklog, setLoadingBacklog] = useState(false);
  const [issues, setIssues] = useState<LinearBacklogIssue[]>([]);
  const [filterText, setFilterText] = useState('');
  const [issueCursor, setIssueCursor] = useState(0);
  const [viewerLabel, setViewerLabel] = useState(() => {
    const rec = readLinearAuth();
    return rec?.viewer?.displayName || rec?.viewer?.name || rec?.viewer?.email || '';
  });

  const closePanel = (action: LinearPanelExit = { type: 'exit' }) => {
    onExit(action);
    exit();
  };

  const loadTeams = async () => {
    const keyInfo = getLinearApiKey();
    if (!keyInfo) {
      setScreen('login');
      return;
    }
    setScreen('loading-teams');
    setStatus('');
    const res = await listLinearTeamsAndProjects(keyInfo.apiKey);
    if (!res.ok) {
      setStatus(res.error || 'No se pudieron cargar equipos de Linear.');
      setStatusColor('red');
      setScreen('login');
      return;
    }
    setTeams(res.teams);
    const curTeamIdx = ctx.config.linear?.teamId
      ? Math.max(0, res.teams.findIndex((t) => t.id === ctx.config.linear?.teamId))
      : 0;
    setTeamCursor(curTeamIdx);
    setScreen('pick-team');
  };

  const loadBacklog = async (force = false) => {
    setLoadingBacklog(true);
    setStatus('');
    const res = await fetchLinearBacklogIssues(ctx, { force });
    setLoadingBacklog(false);
    if (!res.authenticated) {
      setScreen('login');
      return;
    }
    if (!res.configured) {
      await loadTeams();
      return;
    }
    if (res.viewer) {
      setViewerLabel(res.viewer.displayName || res.viewer.name || res.viewer.email || '');
    }
    setIssues(res.issues);
    setIssueCursor(0);
    if (res.error) {
      setStatus(res.error);
      setStatusColor('yellow');
    } else {
      setStatus(
        `${res.issues.length} tarea(s) en Backlog${res.fromCache ? ' (caché · Ctrl+R refresca)' : ''}`
      );
      setStatusColor('cyan');
    }
  };

  useEffect(() => {
    if (screen === 'loading-teams') {
      void loadTeams();
    } else if (screen === 'backlog') {
      void loadBacklog(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredIssues = useMemo(
    () => (filterText.trim() ? filterBacklogAutocomplete(issues, filterText, 100) : issues),
    [issues, filterText]
  );

  const safeIssueCursor = Math.min(issueCursor, Math.max(0, filteredIssues.length - 1));

  // Project options for selected team: [All team backlog, ...projects, optional Unlink]
  const projectChoices = useMemo(() => {
    if (!selectedTeam) return [];
    const list: Array<{ id: string | null; label: string; note: string; unlink?: boolean }> = [
      { id: null, label: `(Todo el Backlog del equipo ${selectedTeam.key})`, note: 'Sin filtrar por proyecto' },
      ...selectedTeam.projects.map((p) => ({
        id: p.id,
        label: p.name,
        note: p.state || 'activo',
      })),
    ];
    if (ctx.config.linear) {
      list.push({ id: '__unlink__', label: 'Desvincular Linear de este workspace', note: 'Quita "linear" de repos.config.json', unlink: true });
    }
    return list;
  }, [selectedTeam, ctx.config.linear]);

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      closePanel();
      return;
    }

    if (screen === 'validating' || screen === 'loading-teams') {
      if (key.escape) closePanel();
      return;
    }

    // ---------- LOGIN SCREEN ----------
    if (screen === 'login') {
      if (key.escape) {
        closePanel();
        return;
      }
      if (key.ctrl && input === 'o') {
        openInBrowser(ctx.rootDir, LINEAR_SETTINGS_API_URL);
        setStatus(`Abriendo ${LINEAR_SETTINGS_API_URL}...`);
        setStatusColor('cyan');
        return;
      }
      if (key.ctrl && input === 'x') {
        const removed = clearLinearAuth();
        setApiKeyInput('');
        setViewerLabel('');
        setStatus(removed ? 'Sesión de Linear cerrada.' : 'No había sesión guardada.');
        setStatusColor('yellow');
        return;
      }
      if (key.return) {
        const clean = apiKeyInput.trim();
        if (!clean) {
          setStatus('Pega tu Personal API Key (lin_api_...) o pulsa Ctrl+O para crearla.');
          setStatusColor('yellow');
          return;
        }
        setScreen('validating');
        setStatus('');
        void (async () => {
          const check = await validateLinearApiKey(clean);
          if (!check.ok || !check.viewer) {
            setStatus(check.error || 'API Key inválida.');
            setStatusColor('red');
            setScreen('login');
            return;
          }
          saveLinearAuth(clean, check.viewer);
          setViewerLabel(check.viewer.displayName || check.viewer.name || check.viewer.email);
          setApiKeyInput('');
          setStatus(`✓ Sesión iniciada como ${check.viewer.name} (${check.viewer.email})`);
          setStatusColor('green');
          if (!ctx.config.linear || initialMode === 'link') {
            await loadTeams();
          } else {
            setScreen('backlog');
            await loadBacklog(true);
          }
        })();
        return;
      }
      if (key.backspace || key.delete) {
        setApiKeyInput((prev) => prev.slice(0, -1));
        return;
      }
      if (input && !key.ctrl && !key.meta && !key.tab && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow) {
        setApiKeyInput((prev) => prev + input.replace(/[\r\n]/g, ''));
      }
      return;
    }

    // ---------- PICK TEAM SCREEN ----------
    if (screen === 'pick-team') {
      if (key.escape || input === 'q' || input === 'Q') {
        if (ctx.config.linear && initialMode !== 'link') {
          setScreen('backlog');
          return;
        }
        closePanel();
        return;
      }
      if (key.upArrow) {
        setTeamCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setTeamCursor((c) => Math.min(Math.max(0, teams.length - 1), c + 1));
        return;
      }
      if (key.return && teams[teamCursor]) {
        const t = teams[teamCursor];
        setSelectedTeam(t);
        const curProjIdx = ctx.config.linear?.projectId
          ? Math.max(0, t.projects.findIndex((p) => p.id === ctx.config.linear?.projectId) + 1)
          : 0;
        setProjCursor(curProjIdx);
        setScreen('pick-project');
      }
      return;
    }

    // ---------- PICK PROJECT SCREEN ----------
    if (screen === 'pick-project') {
      if (key.escape || key.leftArrow) {
        setScreen('pick-team');
        return;
      }
      if (key.upArrow) {
        setProjCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setProjCursor((c) => Math.min(Math.max(0, projectChoices.length - 1), c + 1));
        return;
      }
      if (key.return && selectedTeam && projectChoices[projCursor]) {
        const picked = projectChoices[projCursor];
        if (picked.unlink) {
          saveLinearProjectToWorkspace(ctx, null);
          setStatus('Linear desvinculado de este workspace.');
          setStatusColor('yellow');
          closePanel();
          return;
        }
        const saved = saveLinearProjectToWorkspace(ctx, {
          teamId: selectedTeam.id,
          teamKey: selectedTeam.key,
          teamName: selectedTeam.name,
          projectId: picked.id,
          projectName: picked.id ? picked.label : null,
        });
        setStatus(`✓ Vinculado (${selectedTeam.key}${picked.id ? ` · ${picked.label}` : ''}) en ${saved.mode === 'root-config' ? 'repos.config.json' : 'config local'}`);
        setStatusColor('green');
        setScreen('backlog');
        void loadBacklog(true);
      }
      return;
    }

    // ---------- BACKLOG SCREEN ----------
    if (screen === 'backlog') {
      if (key.escape) {
        if (filterText) {
          setFilterText('');
          setIssueCursor(0);
          return;
        }
        closePanel();
        return;
      }
      if (!filterText && (input === 'q' || input === 'Q')) {
        closePanel();
        return;
      }
      if (key.ctrl && input === 'r') {
        void loadBacklog(true);
        return;
      }
      if (key.ctrl && input === 'p') {
        void loadTeams();
        return;
      }
      if (key.ctrl && input === 'l') {
        setScreen('login');
        return;
      }
      if (key.ctrl && input === 'x') {
        clearLinearAuth();
        setViewerLabel('');
        setIssues([]);
        setStatus('✓ Sesión local de Linear cerrada.');
        setStatusColor('yellow');
        setScreen('login');
        return;
      }
      if (key.upArrow) {
        setIssueCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setIssueCursor((c) => Math.min(Math.max(0, filteredIssues.length - 1), c + 1));
        return;
      }
      if (key.return && filteredIssues[safeIssueCursor]) {
        const issue = filteredIssues[safeIssueCursor];
        if (ctx.repoDir) {
          closePanel({ type: 'create-branch', issue });
        } else {
          setStatus(`${issue.identifier} · rama sugerida: ${suggestBranchNameForIssue(issue)} (entra a un repo para crearla)`);
          setStatusColor('cyan');
        }
        return;
      }
      if (key.backspace || key.delete) {
        setFilterText((f) => f.slice(0, -1));
        setIssueCursor(0);
        return;
      }
      if (input && !key.ctrl && !key.meta && !key.tab && !key.leftArrow && !key.rightArrow) {
        setFilterText((f) => f + input);
        setIssueCursor(0);
      }
    }
  });

  // ---------- RENDER ----------
  if (screen === 'validating' || screen === 'loading-teams') {
    return (
      <Box flexDirection="column">
        <HeaderBar title="repos linear" meta={ctx.rootName} />
        <Divider />
        <ProgressBar
          label={screen === 'validating' ? 'Validando Personal API Key con Linear' : 'Cargando equipos y proyectos de Linear'}
        />
        <FooterBar hint="esc cancelar" />
      </Box>
    );
  }

  if (screen === 'login') {
    const existingAuth = getLinearApiKey();
    const maskedInput = apiKeyInput ? maskLinearApiKey(apiKeyInput) : '';
    return (
      <Box flexDirection="column">
        <HeaderBar title="repos linear · Iniciar sesión" meta="Personal API Key (opcional)" />
        <Divider />
        <Text wrap="truncate">
          {trunc(`1. Linear → Preferences → Security & Access → Personal API keys (Ctrl+O abrir)`, cols)}
        </Text>
        <Text wrap="truncate">
          {trunc(`2. Pulsa "New API key" · Nombre: ej. repos-cli · Permissions: Full access · Team access: All teams`, cols)}
        </Text>
        <Text wrap="truncate">
          {trunc(`3. Copia la clave generada (lin_api_...), pégala abajo y pulsa Enter:`, cols)}
        </Text>
        <Box marginTop={1}>
          <Text bold color="cyan">
            API Key:{' '}
          </Text>
          {apiKeyInput ? (
            <Text>
              {maskedInput} ({apiKeyInput.length} chars)
              <Text color="cyan">█</Text>
            </Text>
          ) : (
            <Text dimColor>
              lin_api_...
              <Text color="cyan">█</Text>
            </Text>
          )}
        </Box>
        {existingAuth ? (
          <Text dimColor>
            Sesión actual: {viewerLabel || maskLinearApiKey(existingAuth.apiKey)} ({existingAuth.source === 'env' ? 'LINEAR_API_KEY' : 'guardada'}) · Ctrl+X cerrar sesión
          </Text>
        ) : (
          <Text dimColor>Linear es 100% opcional; la clave se guarda solo en tu equipo (nunca en Git).</Text>
        )}
        <Divider />
        <FooterBar
          hint="enter validar · ctrl+o abrir linear · ctrl+x cerrar sesión · esc salir"
          status={status}
          statusColor={statusColor}
        />
      </Box>
    );
  }

  if (screen === 'pick-team') {
    const win = sliceWindow(teams, teamCursor, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title="repos linear · Vincular Equipo" meta={ctx.rootName} />
        <Divider />
        {teams.length === 0 ? (
          <Text color="yellow">  No se encontraron equipos accesibles en tu cuenta de Linear.</Text>
        ) : (
          <>
            {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
            {win.visible.map((t, idx) => {
              const sel = win.start + idx === teamCursor;
              const isLinked = ctx.config.linear?.teamId === t.id;
              const line = `${sel ? '❯' : ' '} ${t.key.padEnd(6)} ${t.name} (${t.projects.length} proyectos)${isLinked ? ' ★' : ''}`;
              return (
                <Text key={t.id} bold={sel} color={sel ? 'cyan' : isLinked ? 'green' : undefined} wrap="truncate">
                  {trunc(line, cols)}
                </Text>
              );
            })}
            {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
          </>
        )}
        <Divider />
        <FooterBar
          hint="↑↓ equipo · enter elegir proyecto · esc volver"
          status={status}
          statusColor={statusColor}
        />
      </Box>
    );
  }

  if (screen === 'pick-project' && selectedTeam) {
    const win = sliceWindow(projectChoices, projCursor, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos linear · Proyecto (${selectedTeam.key})`} meta="Se guarda en repos.config.json" />
        <Divider />
        {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
        {win.visible.map((p, idx) => {
          const sel = win.start + idx === projCursor;
          const isLinked =
            !p.unlink &&
            ctx.config.linear?.teamId === selectedTeam.id &&
            (ctx.config.linear?.projectId || null) === p.id;
          const line = `${sel ? '❯' : ' '} ${p.label}  · ${p.note}${isLinked ? ' ★' : ''}`;
          return (
            <Text
              key={p.id || 'all-team'}
              bold={sel}
              color={p.unlink ? (sel ? 'red' : 'yellow') : sel ? 'cyan' : isLinked ? 'green' : undefined}
              wrap="truncate"
            >
              {trunc(line, cols)}
            </Text>
          );
        })}
        {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
        <Divider />
        <FooterBar
          hint="↑↓ proyecto · enter vincular al repo raíz · ←/esc equipos"
          status={status}
          statusColor={statusColor}
        />
      </Box>
    );
  }

  // Backlog screen
  const linked = ctx.config.linear;
  const projectLabel = linked
    ? `${linked.teamKey}${linked.projectName ? ` · ${linked.projectName}` : ' · Todo el equipo'}`
    : 'Sin proyecto';
  const win = sliceWindow(filteredIssues, safeIssueCursor, Math.max(3, listRows - 1));

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos linear · Backlog`}
        meta={`${projectLabel}${viewerLabel ? ` · ${viewerLabel}` : ''}`}
      />
      <Text dimColor>
        Filtro: {filterText || '(escribe código ej. TUS-42 o título)'} · {filteredIssues.length}/{issues.length}
      </Text>
      <Divider />
      {loadingBacklog ? (
        <ProgressBar label="Consultando Backlog en Linear" />
      ) : filteredIssues.length === 0 ? (
        <Text dimColor>
          {issues.length === 0
            ? '  No hay tareas en estado Backlog en este proyecto.'
            : '  Sin coincidencias para este filtro (Esc limpia).'}
        </Text>
      ) : (
        <>
          {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
          {win.visible.map((it, idx) => {
            const sel = win.start + idx === safeIssueCursor;
            const prio = it.priority > 0 ? ` [${it.priorityLabel}]` : '';
            const line = `${sel ? '❯' : ' '} ${it.identifier.padEnd(9)} ${it.title}${prio}`;
            return (
              <Text key={it.id} bold={sel} color={sel ? 'cyan' : undefined} wrap="truncate">
                {trunc(line, cols)}
              </Text>
            );
          })}
          {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
        </>
      )}
      <Divider />
      <FooterBar
        hint={
          ctx.repoDir
            ? '↑↓ elegir · enter crear rama+PR · ctrl+r refrescar · ctrl+p proyecto · ctrl+l cuenta · q salir'
            : '↑↓ ver · enter ver rama sugerida · ctrl+r refrescar · ctrl+p proyecto · ctrl+l cuenta · q salir'
        }
        status={status}
        statusColor={statusColor}
      />
    </Box>
  );
};
