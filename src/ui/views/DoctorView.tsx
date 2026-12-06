import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { buildFixActionsForReport, diagnoseRepository } from '../../core/doctor.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export const DoctorView: React.FC<{
  ctx: WorkspaceContext;
  repoDir: string;
  skipNetwork?: boolean;
  onDone: (msg?: string) => void;
}> = ({ ctx, repoDir, skipNetwork = false, onDone }) => {
  const { exit } = useApp();
  const [tick, setTick] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  const report = useMemo(() => diagnoseRepository(ctx, repoDir, { skipNetwork }), [ctx, repoDir, skipNetwork, tick]);
  const actions = useMemo(() => buildFixActionsForReport(ctx, report), [ctx, report]);
  const totalItems = actions.length + 1; // +1 for Re-diagnose
  const safeCursor = Math.min(cursor, Math.max(0, totalItems - 1));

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
      const res = act.run();
      setStatus(`${res.ok ? '✓' : '✖'} ${res.message}`);
      setTick((t) => t + 1);
    }
  });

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
        title={`gyt doctor · ${report.repoName} (${report.branch || 'detached'})`}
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
      <FooterBar status={status} hint="↑↓ mover · enter aplicar solucion · r re-diagnosticar · esc salir" />
    </Box>
  );
};
