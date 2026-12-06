import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { buildFixActionsForReport, diagnoseRepository, DoctorFixAction } from '../../core/doctor.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { CompactConfirm, Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

export type DoctorExit =
  | { type: 'done'; message?: string }
  | { type: 'shell'; action: DoctorFixAction };

export const DoctorView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  skipNetwork?: boolean;
  initialStatus?: string;
  onDone: (res: DoctorExit) => void;
}> = ({ ctx, repoDir, skipNetwork = false, initialStatus = '', onDone }) => {
  const { exit } = useApp();
  const [tick, setTick] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState(initialStatus);
  const [confirmAction, setConfirmAction] = useState<DoctorFixAction | null>(null);
  const [inputAction, setInputAction] = useState<DoctorFixAction | null>(null);
  const [inputVal1, setInputVal1] = useState('');
  const [inputVal2, setInputVal2] = useState('');
  const [inputStep, setInputStep] = useState<0 | 1>(0);
  const { cols, listRows } = useViewport(6);

  const report = useMemo(() => diagnoseRepository(ctx, repoDir, { skipNetwork }), [ctx, repoDir, skipNetwork, tick]);
  const actions = useMemo(() => buildFixActionsForReport(ctx, report), [ctx, report]);
  const totalItems = actions.length + 1;
  const safeCursor = Math.min(cursor, Math.max(0, totalItems - 1));

  const executeAction = (act: DoctorFixAction, input?: Record<string, string>) => {
    if (act.needsShell) {
      onDone({ type: 'shell', action: act });
      exit();
      return;
    }
    const res = act.run(input);
    setStatus(`${res.ok ? '✓' : '✖'} ${res.message}`);
    setTick((t) => t + 1);
  };

  useInput(
    (input, key) => {
      if (confirmAction) return;
      if (inputAction) {
        if (key.escape || (key.ctrl && input === 'c')) {
          setInputAction(null);
          return;
        }
        if (inputAction.needsInput === 'identity' && key.tab) {
          setInputStep((s) => (s === 0 ? 1 : 0));
        }
        return;
      }

      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        onDone({ type: 'done' });
        exit();
        return;
      }
      if (key.upArrow) {
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setCursor((c) => Math.min(totalItems - 1, c + 1));
        return;
      }
      if (input === 'r') {
        setTick((t) => t + 1);
        setStatus('Diagnostico actualizado.');
        return;
      }
      if (key.return) {
        if (safeCursor >= actions.length) {
          setTick((t) => t + 1);
          setStatus('Diagnostico actualizado.');
          return;
        }
        const act = actions[safeCursor];
        if (act.needsInput) {
          setInputVal1('');
          setInputVal2('');
          setInputStep(0);
          setInputAction(act);
          return;
        }
        if (act.dangerous) {
          setConfirmAction(act);
          return;
        }
        executeAction(act);
      }
    },
    { isActive: !confirmAction }
  );

  if (confirmAction) {
    return (
      <CompactConfirm
        title={`⚠ Confirmar: ${confirmAction.label}`}
        lines={[`  ${confirmAction.note}`]}
        confirmLabel="Aplicar solucion"
        onResult={(ok) => {
          const act = confirmAction;
          setConfirmAction(null);
          if (ok) executeAction(act);
        }}
      />
    );
  }

  if (inputAction) {
    if (inputAction.needsInput === 'identity') {
      return (
        <Box flexDirection="column">
          <HeaderBar title={`repos doctor · ${inputAction.label}`} />
          <InlineInput
            label="Nombre (user.name)"
            value={inputVal1}
            active={inputStep === 0}
            onChange={setInputVal1}
            onSubmit={() => setInputStep(1)}
          />
          <InlineInput
            label="Correo (user.email)"
            value={inputVal2}
            active={inputStep === 1}
            onChange={setInputVal2}
            onSubmit={() => {
              const act = inputAction;
              setInputAction(null);
              executeAction(act, { name: inputVal1, email: inputVal2 });
            }}
          />
          <Divider />
          <FooterBar hint="tab campo · enter guardar · esc cancelar" />
        </Box>
      );
    }

    const isBranch = inputAction.needsInput === 'branchName';
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos doctor · ${inputAction.label}`} />
        <InlineInput
          label={isBranch ? 'Nombre nueva rama' : 'URL de origin'}
          value={inputVal1}
          placeholder={isBranch ? 'ej. feat/mis-cambios' : 'https://github.com/org/repo.git'}
          active={true}
          onChange={setInputVal1}
          onSubmit={() => {
            const act = inputAction;
            setInputAction(null);
            executeAction(act, isBranch ? { branchName: inputVal1 } : { originUrl: inputVal1 });
          }}
        />
        <Divider />
        <FooterBar hint="enter aplicar · esc cancelar" />
      </Box>
    );
  }

  const issueSummary = report.issues
    .slice(0, 2)
    .map((i) => `${i.severity === 'error' ? '✖' : '▲'} ${i.title}`)
    .join(' | ');

  const allRows = [
    ...actions.map((a) => ({ id: a.id, label: a.label, note: a.note })),
    { id: '__rediag', label: '↻ Volver a diagnosticar', note: '' },
  ];
  const win = sliceWindow(allRows, safeCursor, listRows);

  return (
    <Box flexDirection="column">
      <HeaderBar
        title={`repos doctor · ${report.repoName} (${report.branch || 'detached'})`}
        meta={`${report.issues.length} problema(s)`}
        color={report.issues.length === 0 ? 'green' : 'yellow'}
      />
      {report.issues.length === 0 ? (
        <Text color="green">✓ Sin conflictos, bloqueos ni errores detectados.</Text>
      ) : (
        <Text color="yellow">
          {trunc(`${issueSummary}${report.issues.length > 2 ? ` (+${report.issues.length - 2})` : ''}`, cols)}
        </Text>
      )}
      <Divider />
      {win.visible.map((row, idx) => {
        const sel = win.start + idx === safeCursor;
        const line = `${sel ? '❯' : ' '} ${row.label}${row.note ? `  (${row.note})` : ''}`;
        return (
          <Text key={row.id} bold={sel} color={sel ? 'cyan' : undefined}>
            {trunc(line, cols)}
          </Text>
        );
      })}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter aplicar solucion · r re-diagnosticar · q/esc salir" />
    </Box>
  );
};
