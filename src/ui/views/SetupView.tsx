import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  checkPrerequisites,
  configureGitIdentityFromGh,
  PrerequisitesReport,
  saveSetupRecord,
  setGitGlobalIdentity,
} from '../../core/setup.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, trunc, useViewport } from '../components.tsx';

export type SetupWizardExit =
  | { type: 'ok'; report: PrerequisitesReport }
  | { type: 'cancel'; report: PrerequisitesReport }
  | { type: 'gh-login' };

export const SetupView: React.FC<{
  initialStatus?: string;
  onDone: (res: SetupWizardExit) => void;
}> = ({ initialStatus = '', onDone }) => {
  const { exit } = useApp();
  const [tick, setTick] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState(initialStatus);
  const [manualMode, setManualMode] = useState(false);
  const [field, setField] = useState<'name' | 'email'>('name');
  const [nameVal, setNameVal] = useState('');
  const [emailVal, setEmailVal] = useState('');
  const { cols } = useViewport(6);

  const report = useMemo(() => checkPrerequisites(), [tick]);

  const actions = useMemo(() => {
    const list: Array<{ id: string; label: string; note: string }> = [];
    if (report.ok) {
      list.push({ id: 'continue', label: 'Continuar (todos los requisitos listos)', note: 'Guarda la verificación inicial' });
    }
    if (report.ghInstalled && !report.ghAuthenticated) {
      list.push({
        id: 'gh-login',
        label: 'Iniciar sesión en GitHub (gh auth login + setup-git)',
        note: 'Abre el flujo oficial de GitHub CLI',
      });
    }
    if (report.gitInstalled && !report.gitIdentityConfigured) {
      if (report.ghAuthenticated) {
        list.push({
          id: 'id-from-gh',
          label: 'Configurar user.name y user.email desde GitHub (gh)',
          note: 'Autocompleta desde tu cuenta autenticada',
        });
      }
      list.push({
        id: 'id-manual',
        label: 'Ingresar user.name y user.email manualmente',
        note: 'Guarda configuración global de Git',
      });
    }
    list.push({ id: 'recheck', label: '↻ Volver a verificar requisitos', note: '' });
    return list;
  }, [report]);

  const safeCursor = Math.min(cursor, Math.max(0, actions.length - 1));

  useInput(
    (input, key) => {
      if (manualMode) {
        if (key.escape || (key.ctrl && input === 'c')) {
          setManualMode(false);
          return;
        }
        if (key.tab) setField((f) => (f === 'name' ? 'email' : 'name'));
        return;
      }

      if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
        onDone(report.ok ? { type: 'ok', report } : { type: 'cancel', report });
        exit();
        return;
      }
      if (key.upArrow) {
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (key.downArrow) {
        setCursor((c) => Math.min(actions.length - 1, c + 1));
        return;
      }
      if (input === 'r') {
        setTick((t) => t + 1);
        setStatus('Requisitos verificados.');
        return;
      }
      if (key.return) {
        const act = actions[safeCursor];
        if (!act) return;
        if (act.id === 'continue') {
          saveSetupRecord(report);
          onDone({ type: 'ok', report });
          exit();
          return;
        }
        if (act.id === 'gh-login') {
          onDone({ type: 'gh-login' });
          exit();
          return;
        }
        if (act.id === 'id-from-gh') {
          try {
            const id = configureGitIdentityFromGh();
            const next = checkPrerequisites();
            setStatus(`✓ Identidad configurada: ${id.name} <${id.email}>`);
            if (next.ok) {
              saveSetupRecord(next);
              onDone({ type: 'ok', report: next });
              exit();
              return;
            }
            setTick((t) => t + 1);
          } catch (e) {
            setStatus(`✖ ${(e as Error).message}`);
          }
          return;
        }
        if (act.id === 'id-manual') {
          setNameVal(report.gitName || '');
          setEmailVal(report.gitEmail || '');
          setField('name');
          setManualMode(true);
          return;
        }
        if (act.id === 'recheck') {
          const next = checkPrerequisites();
          if (next.ok) {
            saveSetupRecord(next);
            onDone({ type: 'ok', report: next });
            exit();
            return;
          }
          setTick((t) => t + 1);
          setStatus('Aún faltan requisitos por completar.');
        }
      }
    },
    { isActive: true }
  );

  if (manualMode) {
    return (
      <Box flexDirection="column">
        <HeaderBar title="repos setup · Identidad global de Git" />
        <InlineInput
          label="Nombre (user.name)"
          value={nameVal}
          placeholder="ej. Tu Nombre"
          active={field === 'name'}
          onChange={setNameVal}
          onSubmit={() => setField('email')}
        />
        <InlineInput
          label="Correo (user.email)"
          value={emailVal}
          placeholder="ej. tu@correo.com"
          active={field === 'email'}
          onChange={setEmailVal}
          onSubmit={() => {
            try {
              const id = setGitGlobalIdentity(nameVal, emailVal);
              const next = checkPrerequisites();
              setManualMode(false);
              setStatus(`✓ Guardado: ${id.name} <${id.email}>`);
              if (next.ok) {
                saveSetupRecord(next);
                onDone({ type: 'ok', report: next });
                exit();
                return;
              }
              setTick((t) => t + 1);
            } catch (e) {
              setStatus(`✖ ${(e as Error).message}`);
            }
          }}
        />
        <Divider />
        <FooterBar status={status} hint="tab campo · enter guardar · esc volver" />
      </Box>
    );
  }

  const missingHints = report.checks.filter((c) => !c.ok && c.hint);

  return (
    <Box flexDirection="column">
      <HeaderBar
        title="repos · Verificación inicial del entorno"
        meta={report.ok ? 'todo listo ✓' : `${report.checks.filter((c) => !c.ok).length} pendiente(s)`}
        color={report.ok ? 'green' : 'yellow'}
      />
      {report.checks.map((ch) => (
        <Text key={ch.id} color={ch.ok ? 'green' : 'red'}>
          {trunc(`  ${ch.ok ? '✓' : '✖'} ${ch.label.padEnd(36)} ${ch.detail}`, cols)}
        </Text>
      ))}
      {!report.gitInstalled || !report.ghInstalled ? (
        missingHints
          .filter((c) => c.id === 'git' || c.id === 'gh')
          .map((c) => (
            <Text key={`hint:${c.id}`} color="yellow">
              {trunc(`  → ${c.hint}`, cols)}
            </Text>
          ))
      ) : null}
      <Divider />
      {actions.map((a, idx) => (
        <Text key={a.id} bold={idx === safeCursor} color={idx === safeCursor ? 'cyan' : undefined}>
          {trunc(`${idx === safeCursor ? '❯' : ' '} ${a.label}${a.note ? `  (${a.note})` : ''}`, cols)}
        </Text>
      ))}
      <Divider />
      <FooterBar status={status} hint="↑↓ mover · enter aplicar · r re-verificar · q/esc salir" />
    </Box>
  );
};
