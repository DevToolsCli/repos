import React, { useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { initRootWorkspace } from '../../core/auto.ts';
import { resolveWorkspaceContext } from '../../core/config.ts';
import { linkUnificationRepo, listAllOrgReposRaw, markOrgStandalone } from '../../core/repos.ts';
import { ensureInitializedState } from '../../core/state.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, InlineInput, sliceWindow, trunc, useViewport } from '../components.tsx';

export const InitWizard: React.FC<{
  ctx: WorkspaceContext;
  onDone: (msg?: string) => void;
}> = ({ ctx, onDone }) => {
  const { exit } = useApp();
  const [step, setStep] = useState<'org' | 'ask-root' | 'pick-repo' | 'manual-repo' | 'link-action'>(
    ctx.config.org ? 'ask-root' : 'org'
  );
  const [org, setOrg] = useState(ctx.config.org || '');
  const [choice, setChoice] = useState(0);
  const [orgRepos, setOrgRepos] = useState<string[]>([]);
  const [repoFilter, setRepoFilter] = useState('');
  const [repoCursor, setRepoCursor] = useState(0);
  const [selectedRootRepo, setSelectedRootRepo] = useState('');
  const [manualRepo, setManualRepo] = useState('');
  const [linkChoice, setLinkChoice] = useState<0 | 1>(0);
  const [status, setStatus] = useState('');
  const { cols, listRows } = useViewport(6);

  const effectiveCtx = useMemo(
    () => (org.trim() && org.trim() !== ctx.config.org ? resolveWorkspaceContext({ orgOverride: org.trim(), nonInteractive: true }) : ctx),
    [ctx, org]
  );

  const filteredRepos = useMemo(() => {
    const f = repoFilter.toLowerCase();
    return f ? orgRepos.filter((r) => r.toLowerCase().includes(f)) : orgRepos;
  }, [orgRepos, repoFilter]);

  const askOptions = [
    { id: 'existing', label: `Si, ya existe un repo de unificacion en "${org || 'la org'}"` },
    { id: 'standalone', label: 'No, trabajar sin repo de unificacion (modo standalone)' },
    { id: 'create', label: 'Crear repo de unificacion aqui (repos init root)' },
  ];

  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c') || ((step === 'ask-root' || step === 'link-action') && (input === 'q' || input === 'Q'))) {
        if (step === 'link-action') {
          setStep(orgRepos.length ? 'pick-repo' : 'manual-repo');
          return;
        }
        if (step === 'pick-repo' || step === 'manual-repo') {
          setStep('ask-root');
          return;
        }
        onDone();
        exit();
        return;
      }

      if (step === 'ask-root') {
        if (key.upArrow) setChoice((c) => Math.max(0, c - 1));
        else if (key.downArrow) setChoice((c) => Math.min(askOptions.length - 1, c + 1));
        else if (key.return) {
          const picked = askOptions[choice];
          if (picked.id === 'existing') {
            const list = listAllOrgReposRaw(effectiveCtx, true);
            setOrgRepos(list);
            setRepoFilter('');
            setRepoCursor(0);
            setStep(list.length > 0 ? 'pick-repo' : 'manual-repo');
          } else if (picked.id === 'standalone') {
            markOrgStandalone(effectiveCtx);
            ensureInitializedState(effectiveCtx);
            onDone(`✓ Modo standalone guardado para "${effectiveCtx.config.org}" (no volvera a preguntar).`);
            exit();
          } else {
            try {
              const res = initRootWorkspace({ targetDir: process.cwd(), org: effectiveCtx.config.org, nonInteractive: true });
              onDone(`✓ Repo padre unificado creado en ${res.dir} (org: ${effectiveCtx.config.org}).`);
              exit();
            } catch (e) {
              setStatus((e as Error).message);
            }
          }
        }
        return;
      }

      if (step === 'pick-repo') {
        const total = filteredRepos.length + 1; // last row = escribir manualmente
        if (key.upArrow) setRepoCursor((c) => Math.max(0, c - 1));
        else if (key.downArrow) setRepoCursor((c) => Math.min(total - 1, c + 1));
        else if (key.backspace || key.delete) {
          setRepoFilter((f) => f.slice(0, -1));
          setRepoCursor(0);
        } else if (key.return) {
          const safeIdx = Math.min(repoCursor, total - 1);
          if (safeIdx >= filteredRepos.length) {
            setManualRepo(repoFilter);
            setStep('manual-repo');
          } else {
            setSelectedRootRepo(filteredRepos[safeIdx]);
            setLinkChoice(0);
            setStep('link-action');
          }
        } else if (input && input.length === 1 && input > ' ' && !key.ctrl && !key.meta) {
          setRepoFilter((f) => f + input);
          setRepoCursor(0);
        }
        return;
      }

      if (step === 'link-action') {
        if (key.upArrow || key.downArrow) setLinkChoice((c) => (c === 0 ? 1 : 0));
        else if (key.return) {
          try {
            const res = linkUnificationRepo(effectiveCtx, {
              rootRepo: selectedRootRepo,
              clone: linkChoice === 1,
              nonInteractive: true,
              quiet: true,
            });
            const cfgNote =
              res.configLoadedFrom === 'local'
                ? 'config cargada de disco'
                : res.configLoadedFrom === 'remote'
                  ? 'config cargada de GitHub'
                  : 'sin repos.config.json remoto';
            onDone(
              `✓ Repo de unificacion "${res.rootRepo}" enlazado (${cfgNote})${res.cloned ? ` · clonado en ${res.rootRepoPath}` : ''}.`
            );
            exit();
          } catch (e) {
            setStatus((e as Error).message);
          }
        }
      }
    },
    { isActive: step !== 'org' && step !== 'manual-repo' }
  );

  // Allow Esc while typing in org / manual-repo
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        if (step === 'manual-repo') {
          setStep('ask-root');
          return;
        }
        onDone();
        exit();
      }
    },
    { isActive: step === 'org' || step === 'manual-repo' }
  );

  if (step === 'org') {
    return (
      <Box flexDirection="column">
        <HeaderBar title="repos init · Configurar organizacion" />
        <InlineInput
          label="Organizacion GitHub"
          value={org}
          placeholder="ej. navi-flotip"
          active={true}
          onChange={setOrg}
          onSubmit={() => {
            if (!org.trim()) {
              setStatus('Ingresa el nombre de la organizacion.');
              return;
            }
            setStatus('');
            setStep('ask-root');
          }}
        />
        <Divider />
        <FooterBar status={status} hint="enter continuar · esc cancelar" />
      </Box>
    );
  }

  if (step === 'ask-root') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`repos · org: ${org}`} meta="¿Existe un repositorio de unificacion?" color="yellow" />
        {askOptions.map((o, idx) => (
          <Text key={o.id} bold={idx === choice} color={idx === choice ? 'cyan' : undefined}>
            {trunc(`${idx === choice ? '❯' : ' '} ${o.label}`, cols)}
          </Text>
        ))}
        <Divider />
        <FooterBar status={status} hint="↑↓ elegir · enter confirmar · esc omitir" />
      </Box>
    );
  }

  if (step === 'pick-repo') {
    const rows = [...filteredRepos, '+ Escribir nombre manualmente'];
    const safeIdx = Math.min(repoCursor, Math.max(0, rows.length - 1));
    const win = sliceWindow(rows, safeIdx, listRows);
    return (
      <Box flexDirection="column">
        <HeaderBar title={`¿Cual es el repo de unificacion de ${org}?`} meta={`Filtro: ${repoFilter || '(escribe)'}`} />
        {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} mas</Text> : null}
        {win.visible.map((name, idx) => {
          const sel = win.start + idx === safeIdx;
          return (
            <Text key={name} bold={sel} color={sel ? 'cyan' : undefined}>
              {trunc(`${sel ? '❯' : ' '} ${name}`, cols)}
            </Text>
          );
        })}
        {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} mas</Text> : null}
        <Divider />
        <FooterBar status={status} hint="↑↓ mover · enter elegir · escribe para filtrar · esc volver" />
      </Box>
    );
  }

  if (step === 'manual-repo') {
    return (
      <Box flexDirection="column">
        <HeaderBar title={`Repo de unificacion de ${org}`} />
        <InlineInput
          label="Nombre del repo"
          value={manualRepo}
          placeholder="ej. Proyecto-FLOTIP"
          active={true}
          onChange={setManualRepo}
          onSubmit={() => {
            if (!manualRepo.trim()) {
              setStatus('Ingresa el nombre del repositorio.');
              return;
            }
            setSelectedRootRepo(manualRepo.trim());
            setLinkChoice(0);
            setStatus('');
            setStep('link-action');
          }}
        />
        <Divider />
        <FooterBar status={status} hint="enter continuar · esc volver" />
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <HeaderBar title={`Enlazar repo de unificacion: ${org}/${selectedRootRepo}`} />
      <Text bold={linkChoice === 0} color={linkChoice === 0 ? 'cyan' : undefined}>
        {linkChoice === 0 ? '❯ ' : '  '}Solo enlazar su configuracion (hereda repos.config.json local/GitHub)
      </Text>
      <Text bold={linkChoice === 1} color={linkChoice === 1 ? 'cyan' : undefined}>
        {trunc(`${linkChoice === 1 ? '❯' : ' '} Clonar "${selectedRootRepo}" en ${effectiveCtx.rootDir} y enlazarlo`, cols)}
      </Text>
      <Divider />
      <FooterBar status={status} hint="↑↓ elegir · enter aplicar · esc volver" />
    </Box>
  );
};
