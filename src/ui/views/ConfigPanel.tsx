import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { AUTO_REPO_MANAGERS } from '../../core/auto.ts';
import { listBranches } from '../../core/branch.ts';
import {
  BranchConfigSnapshot,
  ConfigTargetRepo,
  listConfigurableRepos,
  loadBranchConfigSnapshot,
  RootBranchConfigSnapshot,
  RootConfigPatch,
  saveAndPushBranchConfig,
  SubRepoBranchConfigSnapshot,
  SubRepoConfigPatch,
} from '../../core/configManager.ts';
import { listLocalRepos } from '../../core/state.ts';
import { BranchInfo, FocusGuardMode, REPO_STACK_OPTIONS, RepoStack, WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

const EDITOR_PRESETS = ['code', 'cursor', 'windsurf', 'antigravity', 'codium'];
const FOCUS_GUARD_MODES: FocusGuardMode[] = ['off', 'warn', 'block'];

interface OptionInfo {
  title: string;
  file: string;
  desc: string;
  tip?: string;
}

const OPTION_INFO: Record<string, OptionInfo> = {
  // Root options (repos.config.json)
  editor: {
    title: 'editor',
    file: 'repos.config.json',
    desc: 'Comando del editor usado al abrir el workspace ("repos open") o resolver conflictos.',
    tip: 'Usa ←→ para alternar presets (code, cursor, windsurf, antigravity).',
  },
  focusGuard: {
    title: 'focusGuard',
    file: 'repos.config.json',
    desc: 'Controla qué ocurre en "repos commit" si hay cambios fuera de la carpeta en focus.',
    tip: 'off: sin control · warn: avisa · block: bloquea salvo --allow-outside-focus.',
  },
  commitSeparator: {
    title: 'commit.separator',
    file: 'repos.config.json',
    desc: 'Separador entre el tipo y la descripción al validar/normalizar mensajes de commit.',
    tip: 'Ej.: "/" produce "feat/mi cambio", ": " produce "feat: mi cambio".',
  },
  protectedBranches: {
    title: 'protectedBranches',
    file: 'repos.config.json',
    desc: 'Ramas protegidas: piden confirmación en commit directo y bloquean borrado o "repos to".',
    tip: 'Separadas por coma. Ej.: main, master, production.',
  },
  exclude: {
    title: 'exclude',
    file: 'repos.config.json',
    desc: 'Repositorios de la organización que se ocultan del catálogo al listar o seleccionar.',
    tip: 'Útil para archivar repos legados sin borrarlos de GitHub.',
  },
  ignoreFiles: {
    title: 'ignoreFiles',
    file: 'repos.config.json',
    desc: 'Archivos locales que "repos commit" des-stagea y omite automáticamente en ramas feat.',
    tip: 'Usa "*" para todos los repos o elige un repo específico.',
  },
  workspaceFile: {
    title: 'workspaceFile',
    file: 'repos.config.json',
    desc: 'Nombre del archivo .code-workspace que repos mantiene sincronizado con visibilidad y focus.',
    tip: 'Ej.: mi-org.code-workspace.',
  },

  // Sub-repo options
  stack: {
    title: 'stack / framework',
    file: '.repos.json',
    desc: 'Indica el stack del repositorio para habilitar integraciones automáticas (por ahora Nx). Por defecto "auto" lo detecta solo.',
    tip: 'auto: detección automática · nx: forzar monorepo Nx · none: desactivar.',
  },
  autoRepo: {
    title: 'auto-repo.json',
    file: 'auto-repo.json',
    desc: 'Gestor de paquetes que se ejecuta automáticamente al clonar el repo y al hacer "repos pull".',
    tip: 'Activa el gestor del proyecto (bun, pnpm, npm, uv, cargo, go, etc.).',
  },
  commandsDown: {
    title: 'commands_down',
    file: 'auto.json',
    desc: 'Scripts de package.json ejecutados tras "repos pull" y el auto-pull previo a "repos commit".',
    tip: 'Ideal para regenerar tipos, prisma generate o sincronizar esquemas.',
  },
  commandsCommit: {
    title: 'commands_commit',
    file: 'auto.json',
    desc: 'Scripts de package.json ejecutados justo antes de hacer git add y commit en "repos commit".',
    tip: 'Ideal para lint, format o typecheck antes de subir cambios.',
  },
  commandsUp: {
    title: 'commands_up',
    file: 'auto.json',
    desc: 'Scripts ejecutados antes de solicitar revisión ("repos pr review"); sus cambios se commitean.',
    tip: 'Ideal para build, docs o generación de artefactos para el PR.',
  },
  autoMessage: {
    title: 'auto.json · message',
    file: 'auto.json',
    desc: 'Mensaje de commit personalizado cuando "commands_up" genera archivos automáticamente.',
    tip: 'Déjalo vacío para usar el mensaje automático por defecto.',
  },
  focusPins: {
    title: 'focusPins',
    file: '.repos.json',
    desc: 'Carpetas ancladas (★) que aparecen destacadas arriba en "repos focus" para todo el equipo.',
    tip: 'Rutas relativas separadas por coma. Ej.: apps/web, packages/ui.',
  },
  toPins: {
    title: 'toPins',
    file: '.repos.json',
    desc: 'Ramas destino ancladas (★) que aparecen primero en "repos to" (p. ej. test, qa, staging).',
    tip: 'Separadas por coma. Viajan versionadas con el repositorio.',
  },
  branchFocus: {
    title: 'Foco inicial de rama',
    file: '.repos/focus/<rama>.json',
    desc: 'Subcarpeta por defecto al abrir esta rama por primera vez o al ejecutar "repos into".',
    tip: 'Si ya tienes foco local, se respeta. Vacío elimina el archivo de foco inicial.',
  },

  // Actions
  'save-push': {
    title: 'Guardar, commitear y subir',
    file: 'git commit --only + push',
    desc: 'Crea/edita solo los archivos configurados, hace un commit aislado y lo sube a origin.',
    tip: 'Si editas otra rama, usa un worktree temporal sin tocar tu rama actual.',
  },
  'save-local': {
    title: 'Guardar solo en local',
    file: 'git commit --only',
    desc: 'Guarda los archivos y crea el commit aislado en la rama seleccionada sin hacer git push.',
    tip: 'Útil para probar la configuración antes de compartirla en el remoto.',
  },
};

function wrapText(text: string, maxWidth: number): string[] {
  const w = Math.max(10, maxWidth);
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    if (!cur) {
      cur = word.length > w ? trunc(word, w) : word;
    } else if (cur.length + 1 + word.length <= w) {
      cur += ` ${word}`;
    } else {
      lines.push(cur);
      cur = word.length > w ? trunc(word, w) : word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

const InfoSideBox: React.FC<{ info: OptionInfo; width: number; maxRows: number; compact?: boolean }> = ({
  info,
  width,
  maxRows,
  compact = false,
}) => {
  const innerW = Math.max(12, width - 4);
  if (compact) {
    return (
      <Box flexDirection="column" borderStyle="round" borderColor="gray" paddingX={1} height={4} overflow="hidden">
        <Text bold color="cyan" wrap="truncate">
          {trunc(`${info.title} · ${info.file}`, innerW)}
        </Text>
        <Text wrap="truncate">{trunc(info.desc, innerW)}</Text>
      </Box>
    );
  }
  const boxH = Math.max(5, maxRows);
  const innerH = Math.max(3, boxH - 2);
  const bodyBudget = Math.max(1, innerH - 2);
  const descLines = wrapText(info.desc, innerW);
  const tipLines = info.tip ? wrapText(info.tip, innerW) : [];

  const shownDesc = descLines.slice(0, bodyBudget);
  const remaining = bodyBudget - shownDesc.length;
  const shownTip = remaining >= 2 && tipLines.length ? tipLines.slice(0, remaining - 1) : [];

  return (
    <Box
      flexDirection="column"
      width={width}
      height={boxH}
      flexShrink={0}
      borderStyle="round"
      borderColor="gray"
      paddingX={1}
      marginLeft={1}
    >
      <Text bold color="cyan" wrap="truncate">
        {trunc(info.title, innerW)}
      </Text>
      <Text dimColor wrap="truncate">
        {trunc(info.file, innerW)}
      </Text>
      {shownDesc.map((l, idx) => (
        <Text key={`d-${idx}`} wrap="truncate">
          {l}
        </Text>
      ))}
      {shownTip.length > 0 ? <Text> </Text> : null}
      {shownTip.map((l, idx) => (
        <Text key={`t-${idx}`} dimColor wrap="truncate">
          {l}
        </Text>
      ))}
    </Box>
  );
};

interface RootDraft {
  editor: string;
  focusGuard: FocusGuardMode;
  commitSeparator: string;
  protectedBranches: string[];
  exclude: string[];
  ignoreFiles: Record<string, string[]>;
  workspaceFile: string;
}

interface SubRepoDraft {
  stack: RepoStack;
  autoRepoManager: string | null;
  commandsDown: string[];
  commandsCommit: string[];
  commandsUp: string[];
  autoMessage: string;
  focusPins: string[];
  toPins: string[];
  branchDefaultFocus: string | null;
}

type Screen =
  | 'repos'
  | 'branches'
  | 'edit'
  | 'text-edit'
  | 'stack-picker'
  | 'manager-picker'
  | 'script-picker'
  | 'ignore-files';

type ScriptField = 'commandsDown' | 'commandsCommit' | 'commandsUp';

interface TextEditState {
  title: string;
  label: string;
  placeholder: string;
  value: string;
  onApply: (val: string) => void;
}

function parseCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function rootDraftFromSnapshot(s: RootBranchConfigSnapshot): RootDraft {
  const ignoreCopy: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.config.ignoreFiles || {})) {
    ignoreCopy[k] = [...v];
  }
  return {
    editor: s.config.editor,
    focusGuard: s.config.focusGuard || 'off',
    commitSeparator: s.config.commit.separator,
    protectedBranches: [...s.config.protectedBranches],
    exclude: [...s.config.exclude],
    ignoreFiles: ignoreCopy,
    workspaceFile: s.config.workspaceFile,
  };
}

function subRepoDraftFromSnapshot(s: SubRepoBranchConfigSnapshot): SubRepoDraft {
  return {
    stack: s.stack || 'auto',
    autoRepoManager: s.autoRepoManager,
    commandsDown: [...s.commandsDown],
    commandsCommit: [...s.commandsCommit],
    commandsUp: [...s.commandsUp],
    autoMessage: s.autoMessage,
    focusPins: [...s.focusPins],
    toPins: [...s.toPins],
    branchDefaultFocus: s.branchDefaultFocus,
  };
}

export interface ConfigPanelProps {
  ctx: WorkspaceContext;
  initialRepo?: string;
  initialBranch?: string;
  onDone: (msg?: string) => void;
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({ ctx, initialRepo, initialBranch, onDone }) => {
  const { exit } = useApp();
  const { cols, listRows } = useViewport(6);

  const repos = useMemo(() => listConfigurableRepos(ctx), [ctx]);
  const [screen, setScreen] = useState<Screen>('repos');
  const [status, setStatus] = useState('');
  const [statusColor, setStatusColor] = useState<'yellow' | 'green' | 'red'>('yellow');

  // Level 1: repos
  const [repoCursor, setRepoCursor] = useState(0);
  const [selectedRepo, setSelectedRepo] = useState<ConfigTargetRepo | null>(null);

  // Level 2: branches
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [branchCursor, setBranchCursor] = useState(0);
  const [branchFilter, setBranchFilter] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');

  // Level 3: edit snapshot & draft
  const [snapshot, setSnapshot] = useState<BranchConfigSnapshot | null>(null);
  const [rootDraft, setRootDraft] = useState<RootDraft | null>(null);
  const [repoDraft, setRepoDraft] = useState<SubRepoDraft | null>(null);
  const [editCursor, setEditCursor] = useState(0);
  const [dirty, setDirty] = useState(false);

  // Sub-editors inside Level 3
  const [textEdit, setTextEdit] = useState<TextEditState | null>(null);
  const [stackCursor, setStackCursor] = useState(0);
  const [managerCursor, setManagerCursor] = useState(0);
  const [scriptField, setScriptField] = useState<ScriptField>('commandsUp');
  const [scriptChoices, setScriptChoices] = useState<Array<{ name: string; checked: boolean }>>([]);
  const [scriptCursor, setScriptCursor] = useState(0);
  const [addingScript, setAddingScript] = useState(false);
  const [newScriptVal, setNewScriptVal] = useState('');
  const [ignoreCursor, setIgnoreCursor] = useState(0);

  const openBranchEditor = (repo: ConfigTargetRepo, branch: string) => {
    try {
      const snap = loadBranchConfigSnapshot(ctx, repo, branch);
      setSelectedRepo(repo);
      setSelectedBranch(branch);
      setSnapshot(snap);
      if (snap.kind === 'root') {
        setRootDraft(rootDraftFromSnapshot(snap));
        setRepoDraft(null);
      } else {
        setRepoDraft(subRepoDraftFromSnapshot(snap));
        setRootDraft(null);
      }
      setEditCursor(0);
      setDirty(false);
      setStatus('');
      setScreen('edit');
    } catch (e) {
      setStatusColor('red');
      setStatus((e as Error).message);
    }
  };

  const openRepoBranches = (repo: ConfigTargetRepo) => {
    try {
      const list = listBranches(repo.dir);
      setSelectedRepo(repo);
      setBranches(list);
      const curIdx = Math.max(
        0,
        list.findIndex((b) => b.current)
      );
      setBranchCursor(curIdx);
      setBranchFilter('');
      setStatus('');
      setScreen('branches');
    } catch (e) {
      setStatusColor('red');
      setStatus((e as Error).message);
    }
  };

  // Preselection when user runs `repos config --repo X [--branch Y]`
  useEffect(() => {
    if (!initialRepo) return;
    const q = initialRepo.trim();
    const target =
      q.toLowerCase() === 'root' ? repos.find((r) => r.isRoot) : repos.find((r) => r.name === q);
    if (!target) return;
    if (initialBranch) {
      openBranchEditor(target, initialBranch.trim());
    } else {
      openRepoBranches(target);
    }
  }, []);

  const filteredBranches = useMemo(() => {
    const f = branchFilter.toLowerCase();
    return f ? branches.filter((b) => b.name.toLowerCase().includes(f)) : branches;
  }, [branches, branchFilter]);

  const ignoreTargets = useMemo(() => {
    const keys = new Set<string>(['*', ...listLocalRepos(ctx)]);
    if (rootDraft) {
      for (const k of Object.keys(rootDraft.ignoreFiles)) keys.add(k);
    }
    return [...keys];
  }, [ctx, rootDraft]);

  const managerOptions = useMemo(() => {
    const detected = snapshot?.kind === 'repo' ? snapshot.detectedManager : null;
    return [
      { key: null as string | null, label: '(ninguno)', note: 'desactivar auto-repo.json' },
      ...AUTO_REPO_MANAGERS.map((m) => ({
        key: m.key as string | null,
        label: m.key,
        note: detected === m.key ? `${m.label} · detectado` : m.label,
      })),
    ];
  }, [snapshot]);

  const handleSave = (push: boolean) => {
    if (!selectedRepo || !selectedBranch || !snapshot) return;
    try {
      let patch: RootConfigPatch | SubRepoConfigPatch;
      if (snapshot.kind === 'root' && rootDraft) {
        patch = {
          editor: rootDraft.editor.trim() || 'code',
          focusGuard: rootDraft.focusGuard,
          commitSeparator: rootDraft.commitSeparator || '/',
          protectedBranches: rootDraft.protectedBranches,
          exclude: rootDraft.exclude,
          ignoreFiles: rootDraft.ignoreFiles,
          workspaceFile: rootDraft.workspaceFile.trim() || snapshot.config.workspaceFile,
        };
      } else if (snapshot.kind === 'repo' && repoDraft) {
        patch = {
          stack: repoDraft.stack,
          autoRepoManager: repoDraft.autoRepoManager,
          commandsDown: repoDraft.commandsDown,
          commandsCommit: repoDraft.commandsCommit,
          commandsUp: repoDraft.commandsUp,
          autoMessage: repoDraft.autoMessage,
          focusPins: repoDraft.focusPins,
          toPins: repoDraft.toPins,
          branchDefaultFocus: repoDraft.branchDefaultFocus,
        };
      } else {
        return;
      }

      const res = saveAndPushBranchConfig(ctx, selectedRepo, selectedBranch, patch, {
        push,
        nonInteractive: true,
      });

      // Reload fresh snapshot
      const refreshed = loadBranchConfigSnapshot(ctx, selectedRepo, selectedBranch);
      setSnapshot(refreshed);
      if (refreshed.kind === 'root') setRootDraft(rootDraftFromSnapshot(refreshed));
      else setRepoDraft(subRepoDraftFromSnapshot(refreshed));
      setDirty(false);

      if (!res.committed) {
        setStatusColor('yellow');
        setStatus(`Sin cambios nuevos para commitear en ${res.repoName} (${res.branch}).`);
      } else if (res.pushed) {
        setStatusColor('green');
        setStatus(`✓ Guardado, commiteado y subido a origin/${res.branch} (${res.commitSha})`);
      } else if (res.pushWarning) {
        setStatusColor('yellow');
        setStatus(`✓ Commiteado local (${res.commitSha}) · aviso push: ${res.pushWarning}`);
      } else {
        setStatusColor('green');
        setStatus(`✓ Guardado y commiteado en local (${res.commitSha})`);
      }
    } catch (e) {
      setStatusColor('red');
      setStatus(`✖ ${(e as Error).message}`);
    }
  };

  interface EditRow {
    id: string;
    label: string;
    value: string;
    accent?: 'green' | 'cyan';
  }

  const editRows = useMemo<EditRow[]>(() => {
    if (!snapshot) return [];
    if (snapshot.kind === 'root' && rootDraft) {
      const igEntries = Object.entries(rootDraft.ignoreFiles);
      const igSummary = igEntries.length
        ? igEntries.map(([k, v]) => `${k}(${v.length})`).join(', ')
        : '(ninguno)';
      return [
        { id: 'editor', label: 'editor', value: rootDraft.editor },
        { id: 'focusGuard', label: 'focusGuard', value: rootDraft.focusGuard },
        { id: 'commitSeparator', label: 'commit.separator', value: `"${rootDraft.commitSeparator}"` },
        {
          id: 'protectedBranches',
          label: 'protectedBranches',
          value: rootDraft.protectedBranches.join(', ') || '(ninguna)',
        },
        { id: 'exclude', label: 'exclude', value: rootDraft.exclude.join(', ') || '(ninguno)' },
        { id: 'ignoreFiles', label: 'ignoreFiles', value: igSummary },
        { id: 'workspaceFile', label: 'workspaceFile', value: rootDraft.workspaceFile },
        {
          id: 'save-push',
          label: `✓ Guardar, commitear y subir a origin/${selectedBranch}`,
          value: '',
          accent: 'green',
        },
        { id: 'save-local', label: 'Guardar y commitear solo en local (sin push)', value: '', accent: 'cyan' },
      ];
    }
    if (snapshot.kind === 'repo' && repoDraft) {
      const stackVal =
        repoDraft.stack === 'auto' && snapshot.detectedStack
          ? `auto (detectado: ${snapshot.detectedStack})`
          : repoDraft.stack;
      const mgrVal = repoDraft.autoRepoManager
        ? repoDraft.autoRepoManager
        : snapshot.detectedManager
          ? `(ninguno · detectado: ${snapshot.detectedManager})`
          : '(ninguno)';
      return [
        { id: 'stack', label: 'stack / framework', value: stackVal },
        { id: 'autoRepo', label: 'auto-repo.json', value: mgrVal },
        {
          id: 'commandsDown',
          label: 'auto.json · commands_down',
          value: repoDraft.commandsDown.join(', ') || '(ninguno)',
        },
        {
          id: 'commandsCommit',
          label: 'auto.json · commands_commit',
          value: repoDraft.commandsCommit.join(', ') || '(ninguno)',
        },
        {
          id: 'commandsUp',
          label: 'auto.json · commands_up',
          value: repoDraft.commandsUp.join(', ') || '(ninguno)',
        },
        { id: 'autoMessage', label: 'auto.json · message', value: repoDraft.autoMessage || '(por defecto)' },
        { id: 'focusPins', label: '.repos.json · focusPins', value: repoDraft.focusPins.join(', ') || '(ninguno)' },
        { id: 'toPins', label: '.repos.json · toPins', value: repoDraft.toPins.join(', ') || '(ninguno)' },
        {
          id: 'branchFocus',
          label: `.repos/focus (${selectedBranch})`,
          value: repoDraft.branchDefaultFocus || '(ninguno)',
        },
        {
          id: 'save-push',
          label: `✓ Guardar, commitear y subir a origin/${selectedBranch}`,
          value: '',
          accent: 'green',
        },
        { id: 'save-local', label: 'Guardar y commitear solo en local (sin push)', value: '', accent: 'cyan' },
      ];
    }
    return [];
  }, [snapshot, rootDraft, repoDraft, selectedBranch]);

  const openScriptPicker = (field: ScriptField) => {
    if (!snapshot || snapshot.kind !== 'repo' || !repoDraft) return;
    const current = repoDraft[field];
    const allNames = [...new Set([...snapshot.packageScripts, ...current])];
    setScriptField(field);
    setScriptChoices(allNames.map((name) => ({ name, checked: current.includes(name) })));
    setScriptCursor(0);
    setAddingScript(false);
    setNewScriptVal('');
    setScreen('script-picker');
  };

  const openTextEditor = (cfg: TextEditState) => {
    setTextEdit(cfg);
    setScreen('text-edit');
  };

  // Level 1: Repos input
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        onDone();
        exit();
        return;
      }
      if (key.upArrow) {
        setRepoCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setRepoCursor((c) => Math.min(Math.max(0, repos.length - 1), c + 1));
        return;
      }
      if (key.return) {
        const target = repos[Math.min(repoCursor, Math.max(0, repos.length - 1))];
        if (target) openRepoBranches(target);
      }
    },
    { isActive: screen === 'repos' }
  );

  // Level 2: Branches input
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'c') {
        onDone();
        exit();
        return;
      }
      if (key.escape) {
        if (branchFilter) {
          setBranchFilter('');
          setBranchCursor(0);
          return;
        }
        setStatus('');
        setScreen('repos');
        return;
      }
      if (key.upArrow) {
        setBranchCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setBranchCursor((c) => Math.min(Math.max(0, filteredBranches.length - 1), c + 1));
        return;
      }
      if (key.backspace || key.delete) {
        setBranchFilter((f) => f.slice(0, -1));
        setBranchCursor(0);
        return;
      }
      if (key.return) {
        const b = filteredBranches[Math.min(branchCursor, Math.max(0, filteredBranches.length - 1))];
        if (b && selectedRepo) openBranchEditor(selectedRepo, b.name);
        return;
      }
      if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
        setBranchFilter((f) => f + input);
        setBranchCursor(0);
      }
    },
    { isActive: screen === 'branches' }
  );

  // Level 3: Edit menu input
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'c') {
        onDone();
        exit();
        return;
      }
      if (input === 'q' || input === 'Q') {
        onDone();
        exit();
        return;
      }
      if (key.escape) {
        setStatus('');
        setScreen('branches');
        return;
      }
      if (key.upArrow) {
        setEditCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setEditCursor((c) => Math.min(Math.max(0, editRows.length - 1), c + 1));
        return;
      }
      if (input === 's' || input === 'S') {
        handleSave(true);
        return;
      }

      const row = editRows[Math.min(editCursor, Math.max(0, editRows.length - 1))];
      if (!row) return;

      // Quick cycle with left/right arrows for preset fields
      if ((key.leftArrow || key.rightArrow) && snapshot?.kind === 'root' && rootDraft) {
        const dir = key.rightArrow ? 1 : -1;
        if (row.id === 'editor') {
          const idx = EDITOR_PRESETS.indexOf(rootDraft.editor);
          const next = EDITOR_PRESETS[(idx < 0 ? 0 : idx + dir + EDITOR_PRESETS.length) % EDITOR_PRESETS.length];
          setRootDraft({ ...rootDraft, editor: next });
          setDirty(true);
          return;
        }
        if (row.id === 'focusGuard') {
          const idx = FOCUS_GUARD_MODES.indexOf(rootDraft.focusGuard);
          const next = FOCUS_GUARD_MODES[(idx + dir + FOCUS_GUARD_MODES.length) % FOCUS_GUARD_MODES.length];
          setRootDraft({ ...rootDraft, focusGuard: next });
          setDirty(true);
          return;
        }
      }
      if ((key.leftArrow || key.rightArrow) && snapshot?.kind === 'repo' && repoDraft && row.id === 'stack') {
        const dir = key.rightArrow ? 1 : -1;
        const idx = Math.max(
          0,
          REPO_STACK_OPTIONS.findIndex((o) => o.key === repoDraft.stack)
        );
        const next = REPO_STACK_OPTIONS[(idx + dir + REPO_STACK_OPTIONS.length) % REPO_STACK_OPTIONS.length].key;
        setRepoDraft({ ...repoDraft, stack: next });
        setDirty(true);
        return;
      }

      if (!key.return) return;

      if (row.id === 'save-push') {
        handleSave(true);
        return;
      }
      if (row.id === 'save-local') {
        handleSave(false);
        return;
      }

      // Root field activations
      if (snapshot?.kind === 'root' && rootDraft) {
        if (row.id === 'editor') {
          openTextEditor({
            title: 'Editar editor por defecto',
            label: 'editor',
            placeholder: 'code | cursor | windsurf | antigravity',
            value: rootDraft.editor,
            onApply: (v) => {
              setRootDraft({ ...rootDraft, editor: v.trim() || 'code' });
              setDirty(true);
            },
          });
        } else if (row.id === 'focusGuard') {
          const idx = FOCUS_GUARD_MODES.indexOf(rootDraft.focusGuard);
          const next = FOCUS_GUARD_MODES[(idx + 1) % FOCUS_GUARD_MODES.length];
          setRootDraft({ ...rootDraft, focusGuard: next });
          setDirty(true);
        } else if (row.id === 'commitSeparator') {
          openTextEditor({
            title: 'Separador de commits',
            label: 'commit.separator',
            placeholder: '/ o ": "',
            value: rootDraft.commitSeparator,
            onApply: (v) => {
              setRootDraft({ ...rootDraft, commitSeparator: v || '/' });
              setDirty(true);
            },
          });
        } else if (row.id === 'protectedBranches') {
          openTextEditor({
            title: 'Ramas protegidas (separadas por coma)',
            label: 'protectedBranches',
            placeholder: 'main, master, develop',
            value: rootDraft.protectedBranches.join(', '),
            onApply: (v) => {
              setRootDraft({ ...rootDraft, protectedBranches: parseCsv(v) });
              setDirty(true);
            },
          });
        } else if (row.id === 'exclude') {
          openTextEditor({
            title: 'Repos excluidos del catalogo (separados por coma)',
            label: 'exclude',
            placeholder: 'repo-viejo, repo-archivado',
            value: rootDraft.exclude.join(', '),
            onApply: (v) => {
              setRootDraft({ ...rootDraft, exclude: parseCsv(v) });
              setDirty(true);
            },
          });
        } else if (row.id === 'ignoreFiles') {
          setIgnoreCursor(0);
          setScreen('ignore-files');
        } else if (row.id === 'workspaceFile') {
          openTextEditor({
            title: 'Archivo .code-workspace',
            label: 'workspaceFile',
            placeholder: 'mi-workspace.code-workspace',
            value: rootDraft.workspaceFile,
            onApply: (v) => {
              setRootDraft({ ...rootDraft, workspaceFile: v.trim() || rootDraft.workspaceFile });
              setDirty(true);
            },
          });
        }
        return;
      }

      // Sub-repo field activations
      if (snapshot?.kind === 'repo' && repoDraft) {
        if (row.id === 'stack') {
          const idx = Math.max(
            0,
            REPO_STACK_OPTIONS.findIndex((o) => o.key === repoDraft.stack)
          );
          setStackCursor(idx);
          setScreen('stack-picker');
        } else if (row.id === 'autoRepo') {
          const idx = Math.max(
            0,
            managerOptions.findIndex((o) => o.key === repoDraft.autoRepoManager)
          );
          setManagerCursor(idx);
          setScreen('manager-picker');
        } else if (row.id === 'commandsDown' || row.id === 'commandsCommit' || row.id === 'commandsUp') {
          openScriptPicker(row.id);
        } else if (row.id === 'autoMessage') {
          openTextEditor({
            title: 'Mensaje de commit automatico (auto.json)',
            label: 'message',
            placeholder: 'chore/auto: build (vacio = por defecto)',
            value: repoDraft.autoMessage,
            onApply: (v) => {
              setRepoDraft({ ...repoDraft, autoMessage: v.trim() });
              setDirty(true);
            },
          });
        } else if (row.id === 'focusPins') {
          openTextEditor({
            title: 'Carpetas ancladas para focus (.repos.json)',
            label: 'focusPins',
            placeholder: 'apps/web, packages/ui (separadas por coma)',
            value: repoDraft.focusPins.join(', '),
            onApply: (v) => {
              setRepoDraft({ ...repoDraft, focusPins: parseCsv(v) });
              setDirty(true);
            },
          });
        } else if (row.id === 'toPins') {
          openTextEditor({
            title: 'Ramas destino ancladas para "repos to" (.repos.json)',
            label: 'toPins',
            placeholder: 'test, qa, staging (separadas por coma)',
            value: repoDraft.toPins.join(', '),
            onApply: (v) => {
              setRepoDraft({ ...repoDraft, toPins: parseCsv(v) });
              setDirty(true);
            },
          });
        } else if (row.id === 'branchFocus') {
          openTextEditor({
            title: `Foco inicial de rama "${selectedBranch}"`,
            label: 'carpeta',
            placeholder: 'apps/web (vacio = quitar foco inicial)',
            value: repoDraft.branchDefaultFocus || '',
            onApply: (v) => {
              setRepoDraft({ ...repoDraft, branchDefaultFocus: v.trim() || null });
              setDirty(true);
            },
          });
        }
      }
    },
    { isActive: screen === 'edit' }
  );

  // Sub-editor: text-edit Esc handler (InlineInput handles typing + Enter)
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        setScreen('edit');
      }
    },
    { isActive: screen === 'text-edit' }
  );

  // Sub-editor: stack-picker
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        setScreen('edit');
        return;
      }
      if (key.upArrow) {
        setStackCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setStackCursor((c) => Math.min(REPO_STACK_OPTIONS.length - 1, c + 1));
        return;
      }
      if (key.return && repoDraft) {
        const picked = REPO_STACK_OPTIONS[Math.min(stackCursor, REPO_STACK_OPTIONS.length - 1)];
        setRepoDraft({ ...repoDraft, stack: picked.key });
        setDirty(true);
        setScreen('edit');
      }
    },
    { isActive: screen === 'stack-picker' }
  );

  // Sub-editor: manager-picker
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        setScreen('edit');
        return;
      }
      if (key.upArrow) {
        setManagerCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setManagerCursor((c) => Math.min(managerOptions.length - 1, c + 1));
        return;
      }
      if (key.return && repoDraft) {
        const picked = managerOptions[Math.min(managerCursor, managerOptions.length - 1)];
        setRepoDraft({ ...repoDraft, autoRepoManager: picked.key });
        setDirty(true);
        setScreen('edit');
      }
    },
    { isActive: screen === 'manager-picker' }
  );

  // Sub-editor: script-picker
  useInput(
    (input, key) => {
      if (addingScript) {
        if (key.escape) setAddingScript(false);
        return;
      }
      if (key.escape || (key.ctrl && input === 'c')) {
        setScreen('edit');
        return;
      }
      if (key.upArrow) {
        setScriptCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setScriptCursor((c) => Math.min(Math.max(0, scriptChoices.length - 1), c + 1));
        return;
      }
      if (input === ' ') {
        setScriptChoices((prev) =>
          prev.map((it, idx) => (idx === scriptCursor ? { ...it, checked: !it.checked } : it))
        );
        return;
      }
      if (input === 'a' || input === 'A') {
        setNewScriptVal('');
        setAddingScript(true);
        return;
      }
      if (key.return && repoDraft) {
        const chosen = scriptChoices.filter((s) => s.checked).map((s) => s.name);
        setRepoDraft({ ...repoDraft, [scriptField]: chosen });
        setDirty(true);
        setScreen('edit');
      }
    },
    { isActive: screen === 'script-picker' }
  );

  // Sub-editor: ignoreFiles repo selector
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        setScreen('edit');
        return;
      }
      if (key.upArrow) {
        setIgnoreCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setIgnoreCursor((c) => Math.min(Math.max(0, ignoreTargets.length - 1), c + 1));
        return;
      }
      if (key.return && rootDraft) {
        const repoKey = ignoreTargets[Math.min(ignoreCursor, Math.max(0, ignoreTargets.length - 1))];
        if (!repoKey) return;
        const current = rootDraft.ignoreFiles[repoKey] || [];
        openTextEditor({
          title: `ignoreFiles para "${repoKey}" (separados por coma)`,
          label: repoKey,
          placeholder: 'src/config.local.ts, dist/ (vacio = quitar)',
          value: current.join(', '),
          onApply: (v) => {
            const nextMap = { ...rootDraft.ignoreFiles };
            const list = parseCsv(v);
            if (list.length) nextMap[repoKey] = list;
            else delete nextMap[repoKey];
            setRootDraft({ ...rootDraft, ignoreFiles: nextMap });
            setDirty(true);
          },
        });
      }
    },
    { isActive: screen === 'ignore-files' }
  );

  // ---------- RENDER ----------
  const sideBySide = cols >= 68;
  const infoWidth = sideBySide ? Math.max(28, Math.min(44, Math.floor(cols * 0.42))) : cols;
  const leftWidth = sideBySide ? Math.max(24, cols - infoWidth - 1) : cols;

  if (screen === 'repos') {
    const safeIdx = Math.min(repoCursor, Math.max(0, repos.length - 1));
    const activeRepo = repos[safeIdx];
    const effRows = sideBySide ? listRows : Math.max(3, listRows - 4);
    const win = sliceWindow(repos, safeIdx, effRows);
    const repoInfo: OptionInfo = activeRepo?.isRoot
      ? {
          title: `[root] ${activeRepo.name}`,
          file: 'repos.config.json',
          desc: 'Repositorio padre del workspace. Configura editor, focusGuard, ramas protegidas, ignoreFiles y reglas de commit.',
          tip: 'Pulsa Enter para elegir la rama donde guardar los cambios.',
        }
      : {
          title: activeRepo?.name || 'Sub-repositorio',
          file: 'auto-repo.json · auto.json · .repos.json',
          desc: 'Sub-repositorio del workspace. Configura gestor de paquetes, hooks automáticos, anclados y foco inicial por rama.',
          tip: 'Pulsa Enter para elegir la rama a configurar.',
        };

    return (
      <Box flexDirection="column">
        <HeaderBar title="repos config · Seleccionar repositorio" meta={`${repos.length} repo(s)`} />
        <Divider />
        <Box flexDirection={sideBySide ? 'row' : 'column'}>
          <Box flexDirection="column" width={leftWidth} flexShrink={0}>
            {repos.length === 0 ? (
              <Text dimColor>  No hay repositorios descargados ni repo padre configurado.</Text>
            ) : (
              win.visible.map((r, i) => {
                const sel = win.start + i === safeIdx;
                const badge = r.isRoot ? '[root] ' : '       ';
                return (
                  <Text key={r.dir} bold={sel} color={sel ? 'cyan' : r.isRoot ? 'green' : undefined} wrap="truncate">
                    {trunc(`${sel ? '❯' : ' '} ${badge}${r.name.padEnd(20)} (${r.currentBranch})`, leftWidth)}
                  </Text>
                );
              })
            )}
          </Box>
          {activeRepo ? <InfoSideBox info={repoInfo} width={infoWidth} maxRows={effRows} compact={!sideBySide} /> : null}
        </Box>
        <Divider />
        <FooterBar
          status={status}
          statusColor={statusColor}
          hint="↑↓ mover · enter ver ramas del repo · q/esc salir"
        />
      </Box>
    );
  }

  if (screen === 'branches' && selectedRepo) {
    const safeIdx = Math.min(branchCursor, Math.max(0, filteredBranches.length - 1));
    const activeBranch = filteredBranches[safeIdx];
    const effRows = sideBySide ? Math.max(3, listRows - 1) : Math.max(3, listRows - 5);
    const win = sliceWindow(filteredBranches, safeIdx, effRows);
    const label = selectedRepo.isRoot ? `[root] ${selectedRepo.name}` : selectedRepo.name;
    const branchInfo: OptionInfo = activeBranch
      ? {
          title: `Rama: ${activeBranch.name}`,
          file: activeBranch.current ? 'Modo: rama actual (directo)' : 'Modo: worktree temporal',
          desc: activeBranch.current
            ? 'Al guardar, los cambios se commitean de forma aislada sobre esta rama sin incluir otros archivos modificados.'
            : 'Al guardar, se usa un worktree temporal para commitear y subir a esta rama sin tocar tu rama actual ni tu WIP.',
          tip: activeBranch.remoteOnly
            ? 'Rama remota: se leerá desde origin y se subirá directamente a origin.'
            : 'Pulsa Enter para abrir la configuración de esta rama.',
        }
      : {
          title: 'Sin ramas coincidentes',
          file: label,
          desc: 'Borra el filtro con Backspace o Esc para ver todas las ramas.',
        };

    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos config · ${label} · Ramas`} meta={`${filteredBranches.length}/${branches.length}`} />
        <Text dimColor wrap="truncate">
          {trunc(`Filtro: ${branchFilter || '(escribe para buscar rama)'}`, cols)}
        </Text>
        <Divider />
        <Box flexDirection={sideBySide ? 'row' : 'column'}>
          <Box flexDirection="column" width={leftWidth} flexShrink={0}>
            {filteredBranches.length === 0 ? (
              <Text dimColor>  Sin ramas coincidentes.</Text>
            ) : (
              win.visible.map((b, i) => {
                const sel = win.start + i === safeIdx;
                const tag = b.current ? '● actual' : b.remoteOnly ? 'remota' : b.when;
                return (
                  <Text key={b.name} bold={sel} color={sel ? 'cyan' : b.current ? 'green' : undefined} wrap="truncate">
                    {trunc(`${sel ? '❯' : ' '} ${b.name.padEnd(24)} ${tag}`, leftWidth)}
                  </Text>
                );
              })
            )}
          </Box>
          <InfoSideBox info={branchInfo} width={infoWidth} maxRows={effRows} compact={!sideBySide} />
        </Box>
        <Divider />
        <FooterBar
          status={status}
          statusColor={statusColor}
          hint="↑↓ mover · enter configurar rama · escribe filtrar · esc volver a repos"
        />
      </Box>
    );
  }

  if (screen === 'text-edit' && textEdit) {
    return (
      <Box flexDirection="column">
        <HeaderBar title={textEdit.title} color="cyan" />
        <Divider />
        <InlineInput
          label={textEdit.label}
          value={textEdit.value}
          placeholder={textEdit.placeholder}
          active={true}
          onChange={(next) => setTextEdit({ ...textEdit, value: next })}
          onSubmit={() => {
            textEdit.onApply(textEdit.value);
            setScreen('edit');
          }}
        />
        <Divider />
        <FooterBar hint="enter aplicar al borrador · esc cancelar" />
      </Box>
    );
  }

  if (screen === 'stack-picker') {
    const safeIdx = Math.min(stackCursor, Math.max(0, REPO_STACK_OPTIONS.length - 1));
    const detected = snapshot?.kind === 'repo' ? snapshot.detectedStack : null;
    const win = sliceWindow(REPO_STACK_OPTIONS, safeIdx, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`stack / framework · ${selectedRepo?.name} (${selectedBranch})`} />
        <Divider />
        {win.visible.map((opt, i) => {
          const sel = win.start + i === safeIdx;
          const active = repoDraft?.stack === opt.key;
          const badge = detected === opt.key ? ' (detectado)' : '';
          return (
            <Text key={opt.key} bold={sel} color={sel ? 'cyan' : active ? 'green' : undefined} wrap="truncate">
              {trunc(`${sel ? '❯' : ' '} ${active ? '●' : ' '} ${(opt.label + badge).padEnd(18)} ${opt.desc}`, cols)}
            </Text>
          );
        })}
        <Divider />
        <FooterBar hint="↑↓ mover · enter elegir stack · esc volver" />
      </Box>
    );
  }

  if (screen === 'manager-picker') {
    const safeIdx = Math.min(managerCursor, Math.max(0, managerOptions.length - 1));
    const win = sliceWindow(managerOptions, safeIdx, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`auto-repo.json · ${selectedRepo?.name} (${selectedBranch})`} />
        <Divider />
        {win.visible.map((opt, i) => {
          const sel = win.start + i === safeIdx;
          const active = repoDraft?.autoRepoManager === opt.key;
          return (
            <Text key={opt.label} bold={sel} color={sel ? 'cyan' : active ? 'green' : undefined} wrap="truncate">
              {trunc(`${sel ? '❯' : ' '} ${active ? '●' : ' '} ${opt.label.padEnd(12)} ${opt.note}`, cols)}
            </Text>
          );
        })}
        <Divider />
        <FooterBar hint="↑↓ mover · enter elegir gestor · esc volver" />
      </Box>
    );
  }

  if (screen === 'script-picker') {
    const fieldName =
      scriptField === 'commandsDown'
        ? 'commands_down'
        : scriptField === 'commandsCommit'
          ? 'commands_commit'
          : 'commands_up';
    const safeIdx = Math.min(scriptCursor, Math.max(0, scriptChoices.length - 1));
    const win = sliceWindow(scriptChoices, safeIdx, Math.max(3, listRows - (addingScript ? 2 : 0)));
    return (
      <Box flexDirection="column">
        <HeaderBar title={`auto.json · ${fieldName} · ${selectedRepo?.name} (${selectedBranch})`} />
        <Divider />
        {scriptChoices.length === 0 ? (
          <Text dimColor>  No hay scripts en package.json. Pulsa "a" para agregar uno manual.</Text>
        ) : (
          win.visible.map((s, i) => {
            const sel = win.start + i === safeIdx;
            return (
              <Text key={s.name} bold={sel} color={sel ? 'cyan' : s.checked ? 'green' : undefined} wrap="truncate">
                {trunc(`${sel ? '❯' : ' '} [${s.checked ? 'x' : ' '}] ${s.name}`, cols)}
              </Text>
            );
          })
        )}
        {addingScript ? (
          <InlineInput
            label="Nuevo script"
            value={newScriptVal}
            placeholder="build"
            active={true}
            onChange={setNewScriptVal}
            onSubmit={() => {
              const clean = newScriptVal.trim();
              if (clean && !scriptChoices.some((s) => s.name === clean)) {
                setScriptChoices((prev) => [...prev, { name: clean, checked: true }]);
              }
              setAddingScript(false);
            }}
          />
        ) : null}
        <Divider />
        <FooterBar
          hint={
            addingScript
              ? 'enter agregar script · esc cancelar'
              : 'espacio marcar · a agregar script · enter aplicar · esc cancelar'
          }
        />
      </Box>
    );
  }

  if (screen === 'ignore-files' && rootDraft) {
    const safeIdx = Math.min(ignoreCursor, Math.max(0, ignoreTargets.length - 1));
    const win = sliceWindow(ignoreTargets, safeIdx, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`ignoreFiles · [root] ${selectedRepo?.name} (${selectedBranch})`} />
        <Divider />
        {win.visible.map((repoKey, i) => {
          const sel = win.start + i === safeIdx;
          const files = rootDraft.ignoreFiles[repoKey] || [];
          return (
            <Text key={repoKey} bold={sel} color={sel ? 'cyan' : files.length ? 'green' : undefined} wrap="truncate">
              {trunc(`${sel ? '❯' : ' '} ${repoKey.padEnd(20)} ${files.join(', ') || '(ninguno)'}`, cols)}
            </Text>
          );
        })}
        <Divider />
        <FooterBar hint="↑↓ elegir repo (* = todos) · enter editar rutas · esc volver" />
      </Box>
    );
  }

  // Level 3: Edit menu
  const safeEditIdx = Math.min(editCursor, Math.max(0, editRows.length - 1));
  const effEditRows = sideBySide ? listRows : Math.max(3, listRows - 4);
  const win = sliceWindow(editRows, safeEditIdx, effEditRows);
  const titlePrefix = selectedRepo?.isRoot ? `[root] ${selectedRepo.name}` : selectedRepo?.name || '';
  const meta = `${selectedBranch}${dirty ? ' · * sin guardar' : ''}`;
  const activeRow = editRows[safeEditIdx];
  const activeInfo: OptionInfo = (activeRow && OPTION_INFO[activeRow.id]) || {
    title: activeRow?.label || 'Configuración',
    file: selectedRepo?.isRoot ? 'repos.config.json' : 'sub-repo',
    desc: 'Selecciona una opción con ↑↓ y pulsa Enter para editarla.',
  };

  return (
    <Box flexDirection="column">
      <HeaderBar title={`repos config · ${titlePrefix}`} meta={meta} color={dirty ? 'yellow' : 'cyan'} />
      <Divider />
      <Box flexDirection={sideBySide ? 'row' : 'column'}>
        <Box flexDirection="column" width={leftWidth} flexShrink={0}>
          {win.visible.map((r, i) => {
            const sel = win.start + i === safeEditIdx;
            const labelW = Math.min(24, Math.max(16, Math.floor(leftWidth * 0.48)));
            const line = r.value ? `${r.label.padEnd(labelW)} ${r.value}` : r.label;
            const color = sel ? 'cyan' : r.accent;
            return (
              <Text key={r.id} bold={sel || r.accent === 'green'} color={color} wrap="truncate">
                {trunc(`${sel ? '❯' : ' '} ${line}`, leftWidth)}
              </Text>
            );
          })}
        </Box>
        <InfoSideBox info={activeInfo} width={infoWidth} maxRows={effEditRows} compact={!sideBySide} />
      </Box>
      <Divider />
      <FooterBar
        status={status}
        statusColor={statusColor}
        hint="↑↓ mover · enter editar/guardar · s guardar+push · esc ramas · q salir"
      />
    </Box>
  );
};
