import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { runAutoReviewCommitStep } from '../../core/branch.ts';
import {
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
} from '../../core/prs.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

// ---------- Prompt Title + Description (Body) ----------
export const PrMetaPrompt: React.FC<{
  header: string;
  defaultTitle: string;
  defaultBody?: string;
  onResult: (result: { title: string; body: string } | null) => void;
}> = ({ header, defaultTitle, defaultBody = '', onResult }) => {
  const { exit } = useApp();
  const [field, setField] = useState<'title' | 'body'>('title');
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c')) {
      onResult(null);
      exit();
      return;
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
      <Divider />
      <FooterBar hint="tab cambiar campo · enter siguiente/confirmar · esc cancelar" />
    </Box>
  );
};

// ---------- PR Review (select collaborator + commands_up + assign) ----------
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
  const { cols, listRows } = useViewport(5);

  const filtered = useMemo(() => {
    const f = filter.toLowerCase();
    return f ? members.filter((m) => m.login.toLowerCase().includes(f)) : members;
  }, [members, filter]);

  const safeCursor = Math.min(cursor, Math.max(0, filtered.length - 1));

  useInput((input, key) => {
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
    if (key.return) {
      const chosen = filtered[safeCursor];
      if (!chosen) return;
      try {
        const res = requestPrReview(ctx, repoDir, {
          reviewer: chosen.login,
          title,
          body,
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
  });

  const win = sliceWindow(filtered, safeCursor, listRows);
  return (
    <Box flexDirection="column">
      <HeaderBar title={`gyt pr review · ${repoName}`} meta={`Filtro: ${filter || '(escribe)'}`} />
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
      <FooterBar status={status} hint="↑↓ mover · enter asignar reviewer+assignee · escribe para filtrar · esc" />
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
  const [textVal, setTextVal] = useState('');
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
        }
        return;
      }
      if (key.escape || (key.ctrl && input === 'c')) {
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
    { isActive: !inputMode }
  );

  if (selectedPr && inputMode) {
    const label =
      inputMode === 'merge'
        ? 'Titulo squash'
        : inputMode === 'return'
          ? 'Motivo devolucion'
          : 'Motivo rechazo (opcional)';
    return (
      <Box flexDirection="column">
        <HeaderBar title={`gyt pr inbox · #${selectedPr.number} ${selectedPr.title}`} />
        <InlineInput
          label={label}
          value={textVal}
          active={true}
          onChange={setTextVal}
          onSubmit={() => {
            try {
              if (inputMode === 'merge') {
                const r = integratePr(ctx, repoDir, selectedPr, { title: textVal, nonInteractive: true, quiet: true });
                onDone(`✓ PR #${r.number} integrado en "${r.base}" y rama "${r.head}" eliminada.`);
              } else if (inputMode === 'return') {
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
      <HeaderBar title={`gyt pr inbox · ${repoName}`} meta={`@${data.me} · ${data.prs.length} PR(s)`} />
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
      <FooterBar status={status} hint="↑↓ mover · enter elegir PR · r actualizar · esc salir" />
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
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c')) {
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
        try {
          const r = resumeReturnedPr(ctx, repoDir, selected, data.me, { nonInteractive: true });
          onDone(`✓ PR #${r.number} (${r.head}) retomado y activo.`);
          exit();
        } catch (e) {
          setStatus((e as Error).message);
        }
      } else {
        const ok = openInBrowser(repoDir, selected.url, selected.number);
        setStatus(ok ? `Abierto #${selected.number}.` : selected.url);
      }
    }
  });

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
      <HeaderBar title={`gyt pr returned · ${repoName}`} meta={`@${data.me} · ${data.prs.length} PR(s)`} />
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
      <FooterBar status={status} hint="↑↓ mover · enter ver comentario · r actualizar · esc salir" />
    </Box>
  );
};
