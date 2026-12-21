import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { checkMissingFocusGuard, runAutoReviewCommitStep } from '../../core/branch.ts';
import { gitOut } from '../../core/exec.ts';
import {
  applyIssueCodeToText,
  fetchLinearBacklogIssues,
  filterBacklogAutocomplete,
  LinearBacklogIssue,
} from '../../core/linear.ts';
import {
  createPr,
  editPr,
  FullPrView,
  integratePr,
  listAssignedPrs,
  listCollaborators,
  listReturnedPrs,
  openInBrowser,
  rejectPr,
  requestPrReview,
  resumeReturnedPr,
  ReturnedPrItem,
  returnPr,
  viewPr,
} from '../../core/prs.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';
import { StaleBranchesView } from './StaleBranchesView.tsx';

// ---------- Prompt Title + Description (Body) ----------
export const PrMetaPrompt: React.FC<{
  header: string;
  defaultTitle: string;
  defaultBody?: string;
  ctx?: WorkspaceContext;
  onResult: (result: { title: string; body: string } | null) => void;
}> = ({ header, defaultTitle, defaultBody = '', ctx, onResult }) => {
  const { exit } = useApp();
  const { cols } = useViewport(6);
  const [field, setField] = useState<'title' | 'body'>('title');
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);
  const [linearIssues, setLinearIssues] = useState<LinearBacklogIssue[]>([]);
  const [linearCursor, setLinearCursor] = useState(0);

  useEffect(() => {
    if (!ctx) return;
    let alive = true;
    fetchLinearBacklogIssues(ctx).then((res) => {
      if (alive && res.enabled && res.issues.length) setLinearIssues(res.issues);
    });
    return () => {
      alive = false;
    };
  }, [ctx]);

  const suggestions = useMemo(() => {
    if (field !== 'title' || !linearIssues.length) return [];
    return filterBacklogAutocomplete(linearIssues, title, 4);
  }, [field, linearIssues, title]);
  const safeLinearCursor = Math.min(linearCursor, Math.max(0, suggestions.length - 1));

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c')) {
      onResult(null);
      exit();
      return;
    }
    if (suggestions.length > 0 && field === 'title') {
      if (key.upArrow) {
        setLinearCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setLinearCursor((c) => Math.min(suggestions.length - 1, c + 1));
        return;
      }
      if (key.rightArrow) {
        const picked = suggestions[safeLinearCursor];
        if (picked) {
          setTitle(applyIssueCodeToText(title, picked));
          if (!body.trim() && picked.url) setBody(`Linear: ${picked.identifier} (${picked.url})`);
          return;
        }
      }
    }
    if (key.tab) {
      setField((f) => (f === 'title' ? 'body' : 'title'));
    }
  });

  return (
    <Box flexDirection="column">
      <HeaderBar title={header} />
      <InlineInput
        label="Titulo"
        value={title}
        placeholder={defaultTitle}
        active={field === 'title'}
        onChange={setTitle}
        onSubmit={() => setField('body')}
      />
      <InlineInput
        label="Descripcion"
        value={body}
        placeholder="(opcional, enter para confirmar)"
        active={field === 'body'}
        onChange={setBody}
        onSubmit={() => {
          onResult({ title: title.trim() || defaultTitle, body: body.trim() });
          exit();
        }}
      />
      {suggestions.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>Linear Backlog (↑↓ elegir · → insertar código):</Text>
          {suggestions.map((it, idx) => {
            const sel = idx === safeLinearCursor;
            return (
              <Text key={it.id} bold={sel} color={sel ? 'cyan' : undefined} dimColor={!sel} wrap="truncate">
                {trunc(`${sel ? '❯' : ' '} ${it.identifier.padEnd(9)} ${it.title}`, cols)}
              </Text>
            );
          })}
        </Box>
      ) : null}
      <Divider />
      <FooterBar
        hint={
          suggestions.length > 0
            ? 'tab campo · ↑↓/→ código Linear · enter siguiente/confirmar · esc cancelar'
            : 'tab cambiar campo · enter siguiente/confirmar · esc cancelar'
        }
      />
    </Box>
  );
};

// ---------- PR Hub Menu (`repos pr` without subcommand) ----------
export type PrHubAction = 'review' | 'inbox' | 'returned' | 'create' | 'edit' | 'view' | 'br';

export const PrHubView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, repoName, onDone }) => {
  const { exit } = useApp();
  const [sub, setSub] = useState<PrHubAction | null>(null);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const { cols } = useViewport(5);
  const branch = useMemo(() => gitOut(repoDir, ['branch', '--show-current']) || '(detached)', [repoDir]);

  const items: Array<{ id: PrHubAction; label: string; note: string }> = [
    { id: 'review', label: 'Pedir review (asignar reviewer + assignee)', note: 'commands_up + editar título/body opcional' },
    { id: 'inbox', label: 'Bandeja de PRs asignados (inbox)', note: 'Abrir, merge squash, devolver o rechazar' },
    { id: 'returned', label: 'PRs devueltos o cerrados (returned)', note: 'Ver comentario del revisor y retomar' },
    { id: 'create', label: 'Crear PR para la rama actual', note: 'Título y descripción' },
    { id: 'edit', label: 'Editar título y descripción del PR actual', note: 'Actualiza el PR en GitHub' },
    { id: 'view', label: 'Ver detalle del PR actual', note: 'Estado, descripción y enlace' },
    { id: 'br', label: 'Limpiar ramas locales sin remoto (pr br)', note: 'PR cerrados/merged y sin PR' },
  ];

  useInput(
    (input, key) => {
      if (sub) return;
      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        onDone();
        exit();
        return;
      }
      if (key.upArrow) setCursor((c) => Math.max(0, c - 1));
      else if (key.downArrow) setCursor((c) => Math.min(items.length - 1, c + 1));
      else if (key.return) {
        const chosen = items[cursor];
        if (!chosen) return;
        if (chosen.id === 'view') {
          try {
            const pr = viewPr(repoDir, undefined, true);
            onDone(
              `#${pr.number} ${pr.title} [${pr.state}${pr.isDraft ? '/DRAFT' : ''}] (${pr.headRefName} → ${pr.baseRefName})\n${pr.url}\n${pr.body || '(sin descripcion)'}`
            );
            exit();
          } catch (e) {
            setStatus((e as Error).message);
          }
          return;
        }
        if (chosen.id === 'create') {
          const base = ctx.config.protectedBranches[0] || 'main';
          if (branch === base) {
            setStatus(`No puedes crear un PR desde "${branch}" hacia la misma rama "${base}".`);
            return;
          }
          const focusCheck = checkMissingFocusGuard(ctx, repoDir, repoName, branch, `crear PR en "${branch}"`);
          if (focusCheck.blocked) {
            setStatus(focusCheck.errorMessage || 'Falta focus de componente (focusGuard=block).');
            return;
          }
        }
        setStatus('');
        setSub(chosen.id);
      }
    },
    { isActive: !sub }
  );

  if (sub === 'review') return <PrReviewView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={onDone} />;
  if (sub === 'inbox') return <PrInboxView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={onDone} />;
  if (sub === 'returned') return <PrReturnedView ctx={ctx} repoDir={repoDir} repoName={repoName} onDone={onDone} />;
  if (sub === 'br') {
    return (
      <StaleBranchesView
        ctx={ctx}
        repoDir={repoDir}
        repoName={repoName}
        onDone={(res) => onDone(res?.message)}
      />
    );
  }
  if (sub === 'create') {
    const base = ctx.config.protectedBranches[0] || 'main';
    return (
      <PrMetaPrompt
        header={`repos pr create · ${repoName} (${branch} → ${base})`}
        defaultTitle={branch}
        onResult={(meta) => {
          if (!meta) {
            onDone();
            return;
          }
          try {
            const pr = createPr(repoDir, {
              branch,
              base,
              title: meta.title,
              body: meta.body,
              nonInteractive: true,
            });
            onDone(`✓ PR #${pr.id || ''} creado: ${pr.url || ''}`);
          } catch (e) {
            onDone(`Error: ${(e as Error).message}`);
          }
        }}
      />
    );
  }
  if (sub === 'edit') {
    let currentTitle = branch;
    let currentBody = '';
    try {
      const cur = viewPr(repoDir, undefined, true);
      currentTitle = cur.title;
      currentBody = cur.body || '';
    } catch (e) {
      setStatus((e as Error).message);
      setSub(null);
      return null;
    }
    return (
      <PrMetaPrompt
        header={`repos pr edit · ${repoName} (${branch})`}
        defaultTitle={currentTitle}
        defaultBody={currentBody}
        onResult={(meta) => {
          if (!meta) {
            onDone();
            return;
          }
          try {
            const updated = editPr(repoDir, { title: meta.title, body: meta.body, nonInteractive: true });
            onDone(`✓ PR #${updated.id || ''} actualizado.`);
          } catch (e) {
            onDone(`Error: ${(e as Error).message}`);
          }
        }}
      />
    );
  }

  return (
    <Box flexDirection="column">
      <HeaderBar title={`repos pr · ${repoName}`} meta={`rama: ${branch}`} />
      {items.map((it, idx) => (
        <Text key={it.id} bold={idx === cursor} color={idx === cursor ? 'cyan' : undefined}>
          {trunc(`${idx === cursor ? '❯' : ' '} ${it.label.padEnd(42)} ${it.note}`, cols)}
        </Text>
      ))}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter abrir · q/esc salir" />
    </Box>
  );
};

// ---------- PR Review (select collaborator + optional edit title/body + commands_up + assign) ----------
export const PrReviewView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  title?: string;
  body?: string;
  bodyFile?: string;
  noHooks?: boolean;
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, repoName, title, body, bodyFile, noHooks, onDone }) => {
  const { exit } = useApp();
  const members = useMemo(() => listCollaborators(ctx, repoDir, true), [ctx, repoDir]);
  const [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [editingMeta, setEditingMeta] = useState(false);
  const [customTitle, setCustomTitle] = useState<string | undefined>(title);
  const [customBody, setCustomBody] = useState<string | undefined>(body);
  const [editField, setEditField] = useState<'title' | 'body'>('title');
  const [draftTitle, setDraftTitle] = useState(title || '');
  const [draftBody, setDraftBody] = useState(body || '');
  const { cols, listRows } = useViewport(5);

  const filtered = useMemo(() => {
    const f = filter.toLowerCase();
    return f ? members.filter((m) => m.login.toLowerCase().includes(f)) : members;
  }, [members, filter]);

  const safeCursor = Math.min(cursor, Math.max(0, filtered.length - 1));

  useInput(
    (input, key) => {
      if (editingMeta) {
        if (key.escape || (key.ctrl && input === 'c')) {
          setEditingMeta(false);
          return;
        }
        if (key.tab) setEditField((f) => (f === 'title' ? 'body' : 'title'));
        return;
      }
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
      if (key.ctrl && input === 'e') {
        try {
          const cur = viewPr(repoDir, undefined, true);
          setDraftTitle(customTitle ?? cur.title);
          setDraftBody(customBody ?? (cur.body || ''));
        } catch {
          setDraftTitle(customTitle || '');
          setDraftBody(customBody || '');
        }
        setEditField('title');
        setEditingMeta(true);
        return;
      }
      if (key.return) {
        const chosen = filtered[safeCursor];
        if (!chosen) return;
        try {
          const res = requestPrReview(ctx, repoDir, {
            reviewer: chosen.login,
            title: customTitle,
            body: customBody,
            bodyFile,
            noHooks,
            nonInteractive: true,
            quiet: true,
            runAutoStep: (b) => {
              runAutoReviewCommitStep(ctx, repoDir, b, { nonInteractive: true, quiet: true });
            },
          });
          onDone(
            `✓ PR #${res.pr.id} asignado a @${res.reviewer}${res.reviewerWarning ? ` (aviso: ${res.reviewerWarning})` : ''}`
          );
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
    { isActive: true }
  );

  if (editingMeta) {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`Editar título/descripción antes de review · ${repoName}`} />
        <InlineInput
          label="Titulo"
          value={draftTitle}
          active={editField === 'title'}
          onChange={setDraftTitle}
          onSubmit={() => setEditField('body')}
        />
        <InlineInput
          label="Descripcion"
          value={draftBody}
          placeholder="(opcional)"
          active={editField === 'body'}
          onChange={setDraftBody}
          onSubmit={() => {
            if (draftTitle.trim()) setCustomTitle(draftTitle.trim());
            setCustomBody(draftBody.trim());
            setStatus('Título/descripción listos para aplicar al asignar.');
            setEditingMeta(false);
          }}
        />
        <Divider />
        <FooterBar hint="tab campo · enter guardar y volver · esc cancelar" />
      </Box>
    );
  }

  const win = sliceWindow(filtered, safeCursor, listRows);
  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos pr review · ${repoName}`}
        meta={`Filtro: ${filter || '(escribe)'}${customTitle || customBody ? ' · [desc editada]' : ''}`}
      />
      {filtered.length === 0 ? (
        <Text dimColor>  (sin colaboradores coincidentes)</Text>
      ) : (
        win.visible.map((u, idx) => {
          const sel = win.start + idx === safeCursor;
          const note = [u.isMe ? '(tu)' : '', u.role].filter(Boolean).join(' · ');
          return (
            <Text key={u.login} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(`${sel ? '❯' : ' '} @${u.login.padEnd(20)} ${note}`, cols)}
            </Text>
          );
        })
      )}
      <Divider />
      <FooterBar status={status} hint="enter asignar · ctrl+e editar título/desc · escribe para filtrar · esc" />
    </Box>
  );
};

// ---------- PR Inbox ----------
export const PrInboxView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, repoName, onDone }) => {
  const { exit } = useApp();
  const [data, setData] = useState<{ me: string; prs: FullPrView[] }>(() => listAssignedPrs(repoDir, true));
  const [selectedPr, setSelectedPr] = useState<FullPrView | null>(null);
  const [cursor, setCursor] = useState(0);
  const [actCursor, setActCursor] = useState(0);
  const [inputMode, setInputMode] = useState<null | 'merge' | 'return' | 'reject'>(null);
  const [mergeField, setMergeField] = useState<'title' | 'body'>('title');
  const [textVal, setTextVal] = useState('');
  const [mergeBodyVal, setMergeBodyVal] = useState('');
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  const actions = selectedPr
    ? [
        { id: 'open', label: 'Abrir PR en navegador' },
        { id: 'merge', label: `Aceptar e integrar en "${selectedPr.baseRefName}" (squash)` },
        { id: 'return', label: 'Devolver PR (solicitar cambios)' },
        { id: 'reject', label: 'Rechazar y cerrar PR (mantiene rama)' },
      ]
    : [];

  useInput(
    (input, key) => {
      if (inputMode) {
        if (key.escape || (key.ctrl && input === 'c')) {
          setInputMode(null);
          setTextVal('');
          setMergeBodyVal('');
        } else if (inputMode === 'merge' && key.tab) {
          setMergeField((f) => (f === 'title' ? 'body' : 'title'));
        }
        return;
      }
      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        if (selectedPr) {
          setSelectedPr(null);
          setActCursor(0);
          return;
        }
        onDone();
        exit();
        return;
      }
      if (!selectedPr) {
        if (key.upArrow) setCursor((c) => Math.max(0, c - 1));
        else if (key.downArrow) setCursor((c) => Math.min(Math.max(0, data.prs.length - 1), c + 1));
        else if (input === 'r') {
          setData(listAssignedPrs(repoDir, true));
          setStatus('Lista actualizada.');
        } else if (key.return && data.prs[cursor]) {
          setSelectedPr(data.prs[cursor]);
          setActCursor(0);
          setStatus('');
        }
        return;
      }

      if (key.upArrow) setActCursor((c) => Math.max(0, c - 1));
      else if (key.downArrow) setActCursor((c) => Math.min(actions.length - 1, c + 1));
      else if (key.return) {
        const act = actions[actCursor];
        if (!act) return;
        if (act.id === 'open') {
          const ok = openInBrowser(repoDir, selectedPr.url, selectedPr.number);
          setStatus(ok ? `PR #${selectedPr.number} abierto.` : selectedPr.url);
        } else if (act.id === 'merge') {
          setTextVal(selectedPr.title);
          setMergeBodyVal('');
          setMergeField('title');
          setInputMode('merge');
        } else if (act.id === 'return') {
          setTextVal('');
          setInputMode('return');
        } else if (act.id === 'reject') {
          setTextVal('');
          setInputMode('reject');
        }
      }
    },
    { isActive: true }
  );

  if (selectedPr && inputMode === 'merge') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`Integrar squash · #${selectedPr.number} (${selectedPr.headRefName} → ${selectedPr.baseRefName})`} />
        <InlineInput
          label="Titulo squash"
          value={textVal}
          active={mergeField === 'title'}
          onChange={setTextVal}
          onSubmit={() => setMergeField('body')}
        />
        <InlineInput
          label="Descripcion"
          value={mergeBodyVal}
          placeholder="(opcional, enter para integrar)"
          active={mergeField === 'body'}
          onChange={setMergeBodyVal}
          onSubmit={() => {
            try {
              const r = integratePr(ctx, repoDir, selectedPr, {
                title: textVal,
                body: mergeBodyVal,
                nonInteractive: true,
                quiet: true,
              });
              onDone(`✓ PR #${r.number} integrado en "${r.base}" y rama "${r.head}" eliminada.`);
              exit();
            } catch (e) {
              setStatus((e as Error).message);
              setInputMode(null);
            }
          }}
        />
        <Divider />
        <FooterBar status={status} hint="tab campo · enter siguiente/integrar · esc volver" />
      </Box>
    );
  }

  if (selectedPr && inputMode) {
    const label = inputMode === 'return' ? 'Motivo devolucion' : 'Motivo rechazo (opcional)';
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos pr inbox · #${selectedPr.number} ${selectedPr.title}`} />
        <InlineInput
          label={label}
          value={textVal}
          active={true}
          onChange={setTextVal}
          onSubmit={() => {
            try {
              if (inputMode === 'return') {
                const r = returnPr(repoDir, selectedPr, data.me, textVal, true);
                onDone(`✓ PR #${r.number} devuelto${r.author ? ` a @${r.author}` : ''}.`);
              } else {
                const r = rejectPr(repoDir, selectedPr, textVal, true);
                onDone(`✓ PR #${r.number} rechazado y cerrado.`);
              }
              exit();
            } catch (e) {
              setStatus((e as Error).message);
              setInputMode(null);
            }
          }}
        />
        <Divider />
        <FooterBar status={status} hint="enter confirmar · esc volver" />
      </Box>
    );
  }

  if (selectedPr) {
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`#${selectedPr.number} ${selectedPr.title}`}
          meta={`${selectedPr.headRefName} → ${selectedPr.baseRefName}`}
        />
        {selectedPr.body ? <Text dimColor>{trunc(selectedPr.body.replace(/\s+/g, ' '), cols)}</Text> : null}
        <Divider />
        {actions.map((a, idx) => (
          <Text key={a.id} bold={idx === actCursor} color={idx === actCursor ? 'cyan' : undefined}>
            {idx === actCursor ? '❯ ' : '  '}
            {trunc(a.label, cols)}
          </Text>
        ))}
        <Divider />
        <FooterBar status={status} hint="↑↓ mover · enter ejecutar · esc volver a lista" />
      </Box>
    );
  }

  const safeIdx = Math.min(cursor, Math.max(0, data.prs.length - 1));
  const win = sliceWindow(data.prs, safeIdx, listRows);
  return (
    <Box flexDirection="column">
      <HeaderBar title={`repos pr inbox · ${repoName}`} meta={`@${data.me} · ${data.prs.length} PR(s)`} />
      {data.prs.length === 0 ? (
        <Text dimColor>  No tienes PRs abiertas asignadas.</Text>
      ) : (
        win.visible.map((pr, idx) => {
          const sel = win.start + idx === safeIdx;
          const line = `${sel ? '❯' : ' '} #${pr.number} ${pr.title}  (${pr.headRefName} → ${pr.baseRefName})`;
          return (
            <Text key={pr.number} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(line, cols)}
            </Text>
          );
        })
      )}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter elegir PR · r actualizar · q/esc salir" />
    </Box>
  );
};

// ---------- PR Returned ----------
export const PrReturnedView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  repoName: string;
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, repoName, onDone }) => {
  const { exit } = useApp();
  const [data, setData] = useState<{ me: string; prs: ReturnedPrItem[] }>(() => listReturnedPrs(repoDir, true));
  const [selected, setSelected] = useState<ReturnedPrItem | null>(null);
  const [cursor, setCursor] = useState(0);
  const [actCursor, setActCursor] = useState(0);
  const [resumingInput, setResumingInput] = useState(false);
  const [resumeComment, setResumeComment] = useState('');
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  useInput(
    (input, key) => {
      if (resumingInput) {
        if (key.escape || (key.ctrl && input === 'c')) {
          setResumingInput(false);
          setResumeComment('');
        }
        return;
      }
      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        if (selected) {
          setSelected(null);
          setActCursor(0);
          return;
        }
        onDone();
        exit();
        return;
      }
      if (!selected) {
        if (key.upArrow) setCursor((c) => Math.max(0, c - 1));
        else if (key.downArrow) setCursor((c) => Math.min(Math.max(0, data.prs.length - 1), c + 1));
        else if (input === 'r') {
          setData(listReturnedPrs(repoDir, true));
          setStatus('Lista actualizada.');
        } else if (key.return && data.prs[cursor]) {
          setSelected(data.prs[cursor]);
          setActCursor(0);
        }
        return;
      }

      if (key.upArrow) setActCursor((c) => Math.max(0, c - 1));
      else if (key.downArrow) setActCursor((c) => Math.min(1, c + 1));
      else if (key.return) {
        if (actCursor === 0) {
          setResumeComment('');
          setResumingInput(true);
        } else {
          const ok = openInBrowser(repoDir, selected.url, selected.number);
          setStatus(ok ? `Abierto #${selected.number}.` : selected.url);
        }
      }
    },
    { isActive: true }
  );

  if (selected && resumingInput) {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`Retomar PR #${selected.number} (${selected.headRefName})`} />
        <InlineInput
          label="Comentario"
          value={resumeComment}
          placeholder="(opcional, enter para retomar)"
          active={true}
          onChange={setResumeComment}
          onSubmit={() => {
            try {
              const r = resumeReturnedPr(ctx, repoDir, selected, data.me, {
                comment: resumeComment,
                nonInteractive: true,
              });
              onDone(`✓ PR #${r.number} (${r.head}) retomado y activo.`);
              exit();
            } catch (e) {
              setStatus((e as Error).message);
              setResumingInput(false);
            }
          }}
        />
        <Divider />
        <FooterBar status={status} hint="enter retomar · esc volver" />
      </Box>
    );
  }

  if (selected) {
    const cm = selected.feedback.lastReviewerComment;
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`#${selected.number} [${selected.state === 'CLOSED' ? 'CERRADO' : 'DEVUELTO'}] ${selected.headRefName} → ${selected.baseRefName}`}
          color="yellow"
        />
        <Text color="yellow">
          {trunc(cm ? `@${cm.author}: "${cm.text.replace(/\s+/g, ' ')}"` : '(sin comentario registrado)', cols)}
        </Text>
        <Divider />
        <Text bold={actCursor === 0} color={actCursor === 0 ? 'cyan' : undefined}>
          {actCursor === 0 ? '❯ ' : '  '}Retomar PR (reabrir + checkout {selected.headRefName})
        </Text>
        <Text bold={actCursor === 1} color={actCursor === 1 ? 'cyan' : undefined}>
          {actCursor === 1 ? '❯ ' : '  '}Abrir PR en navegador
        </Text>
        <Divider />
        <FooterBar status={status} hint="↑↓ mover · enter ejecutar · esc volver" />
      </Box>
    );
  }

  const safeIdx = Math.min(cursor, Math.max(0, data.prs.length - 1));
  const win = sliceWindow(data.prs, safeIdx, listRows);
  return (
    <Box flexDirection="column">
      <HeaderBar title={`repos pr returned · ${repoName}`} meta={`@${data.me} · ${data.prs.length} PR(s)`} />
      {data.prs.length === 0 ? (
        <Text dimColor>  No tienes PRs devueltos ni cerrados.</Text>
      ) : (
        win.visible.map((pr, idx) => {
          const sel = win.start + idx === safeIdx;
          const badge = pr.state === 'CLOSED' ? '[CERRADO]' : '[DEVUELTO]';
          const cm = pr.feedback.lastReviewerComment;
          const preview = cm ? `"${cm.text.replace(/\s+/g, ' ')}"` : '';
          return (
            <Text key={pr.number} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(`${sel ? '❯' : ' '} #${pr.number} ${badge} ${pr.title} ${preview}`, cols)}
            </Text>
          );
        })
      )}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter ver comentario · r actualizar · q/esc salir" />
    </Box>
  );
};
