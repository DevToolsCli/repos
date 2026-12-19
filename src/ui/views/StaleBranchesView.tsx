import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import {
  deleteStaleBranches,
  DeleteStaleBranchResult,
  formatStaleBranchBadge,
  scanStaleBranchesAcrossWorkspaceAsync,
  scanStaleBranchesInRepoAsync,
  StaleBranchCandidate,
} from '../../core/staleBranches.ts';
import { WorkspaceContext } from '../../core/types.ts';
import { Divider, FooterBar, HeaderBar, ProgressBar, sliceWindow, trunc, useViewport } from '../components.tsx';

export type StaleFilterMode = 'all' | 'pr' | 'no-pr';

export interface StaleBranchesViewProps {
  ctx: WorkspaceContext;
  /** Restrict scan to a single repo when provided (unless allRepos=true). */
  repoDir?: string;
  repoName?: string;
  allRepos?: boolean;
  /** Pre-scanned candidates (e.g. startup auto-scan overlay inside RepoDashboard). */
  initialCandidates?: StaleBranchCandidate[];
  /** Default filter tab ('all' | 'pr' | 'no-pr'). */
  initialFilter?: StaleFilterMode;
  /** Include branches without PR during scanning (default: true). */
  includeNoPr?: boolean;
  /** Skip network fetch/gh during scanning. */
  noNetwork?: boolean;
  /** Skip git fetch --prune before scanning. */
  noFetch?: boolean;
  /** Optional custom header title (used by startup prompt). */
  title?: string;
  /** Optional subtitle/explanation line (used by startup prompt). */
  subtitle?: string;
  /** When true, component is embedded as an overlay and will NOT call Ink's exit(). */
  embedded?: boolean;
  onDone: (result?: { deleted: DeleteStaleBranchResult[]; message?: string }) => void;
}

function candidateKey(c: StaleBranchCandidate): string {
  return `${c.repoDir}::${c.branch}`;
}

export const StaleBranchesView: React.FC<StaleBranchesViewProps> = ({
  ctx,
  repoDir,
  repoName,
  allRepos = false,
  initialCandidates,
  initialFilter = 'all',
  includeNoPr = true,
  noNetwork = false,
  noFetch = false,
  title,
  subtitle,
  embedded = false,
  onDone,
}) => {
  const { exit } = useApp();
  const [loading, setLoading] = useState(!initialCandidates);
  const [candidates, setCandidates] = useState<StaleBranchCandidate[]>(initialCandidates || []);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const c of initialCandidates || []) {
      if ((c.kind === 'pr-merged' || c.kind === 'pr-closed') && c.uncommitted === 0) {
        initial.add(candidateKey(c));
      }
    }
    return initial;
  });
  const [filter, setFilter] = useState<StaleFilterMode>(initialFilter);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [summaryLines, setSummaryLines] = useState<string[] | null>(null);
  const [lastResults, setLastResults] = useState<DeleteStaleBranchResult[]>([]);

  const { cols, listRows } = useViewport(subtitle ? 8 : 7);

  const finish = (res?: { deleted: DeleteStaleBranchResult[]; message?: string }) => {
    onDone(res);
    if (!embedded) exit();
  };

  useEffect(() => {
    if (initialCandidates) return;
    let alive = true;
    setLoading(true);
    const run = async () => {
      const found =
        !allRepos && repoDir && repoName
          ? await scanStaleBranchesInRepoAsync(ctx, repoDir, repoName, {
              fetchPrune: !noFetch,
              includeNoPr,
              noNetwork,
            })
          : await scanStaleBranchesAcrossWorkspaceAsync(ctx, {
              allRepos: allRepos || !ctx.repoDir,
              fetchPrune: !noFetch,
              includeNoPr,
              noNetwork,
            });
      if (!alive) return;
      setCandidates(found);
      const nextChecked = new Set<string>();
      for (const c of found) {
        if ((c.kind === 'pr-merged' || c.kind === 'pr-closed') && c.uncommitted === 0) {
          nextChecked.add(candidateKey(c));
        }
      }
      setCheckedKeys(nextChecked);
      setCursor(0);
      setLoading(false);
    };
    run();
    return () => {
      alive = false;
    };
  }, [ctx, repoDir, repoName, allRepos, includeNoPr, noNetwork, noFetch, initialCandidates]);

  const counts = useMemo(() => {
    let pr = 0;
    let noPr = 0;
    for (const c of candidates) {
      if (c.kind === 'no-pr') noPr++;
      else pr++;
    }
    return { all: candidates.length, pr, noPr };
  }, [candidates]);

  const multiRepo = useMemo(() => {
    const names = new Set(candidates.map((c) => c.repoName));
    return names.size > 1 || allRepos;
  }, [candidates, allRepos]);

  const filtered = useMemo(() => {
    if (filter === 'pr') return candidates.filter((c) => c.kind !== 'no-pr');
    if (filter === 'no-pr') return candidates.filter((c) => c.kind === 'no-pr');
    return candidates;
  }, [candidates, filter]);

  const showFilterTabs = includeNoPr && !initialCandidates;
  const safeCursor = Math.min(cursor, Math.max(0, filtered.length - 1));

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      finish();
      return;
    }

    if (summaryLines) {
      if (key.return || key.escape || input === ' ' || input === 'q' || input === 'Q') {
        const okCount = lastResults.filter((r) => r.ok).length;
        const errCount = lastResults.filter((r) => !r.ok).length;
        const msg =
          okCount > 0 || errCount > 0
            ? `Ramas limpiadas: ${okCount} borrada(s)${errCount ? ` · ${errCount} omitida(s)/error` : ''}.`
            : undefined;
        finish({ deleted: lastResults, message: msg });
      }
      return;
    }

    if (key.escape || input === 'q' || input === 'Q' || (initialCandidates && (input === 'n' || input === 'N'))) {
      finish();
      return;
    }

    if (loading) return;

    if (showFilterTabs && (key.rightArrow || key.tab)) {
      setFilter((f) => (f === 'all' ? 'pr' : f === 'pr' ? 'no-pr' : 'all'));
      setCursor(0);
      setStatus('');
      return;
    }
    if (showFilterTabs && key.leftArrow) {
      setFilter((f) => (f === 'all' ? 'no-pr' : f === 'no-pr' ? 'pr' : 'all'));
      setCursor(0);
      setStatus('');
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

    if (input === ' ') {
      const item = filtered[safeCursor];
      if (!item) return;
      const k = candidateKey(item);
      setCheckedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(k)) next.delete(k);
        else next.add(k);
        return next;
      });
      setStatus('');
      return;
    }

    if (input === 'a' || input === 'A') {
      if (!filtered.length) return;
      const allVisibleChecked = filtered.every((c) => checkedKeys.has(candidateKey(c)));
      setCheckedKeys((prev) => {
        const next = new Set(prev);
        for (const c of filtered) {
          const k = candidateKey(c);
          if (allVisibleChecked) next.delete(k);
          else next.add(k);
        }
        return next;
      });
      setStatus('');
      return;
    }

    if (key.return) {
      if (candidates.length === 0) {
        finish();
        return;
      }
      const selected = candidates.filter((c) => checkedKeys.has(candidateKey(c)));
      if (selected.length === 0) {
        setStatus('Marca al menos una rama con [Espacio] (o pulsa Esc/q para salir).');
        return;
      }
      const res = deleteStaleBranches(ctx, selected);
      setLastResults(res);
      const lines = res.map((r) => {
        const label = multiRepo ? `${r.repoName}:${r.branch}` : r.branch;
        if (r.ok) {
          return `✓ ${label}${r.switchedTo ? ` (cambió a ${r.switchedTo})` : ''}`;
        }
        return `✖ ${label}: ${r.error || 'error'}`;
      });
      setSummaryLines(lines);
    }
  });

  const headerTitle =
    title ||
    `repos pr br · ${!allRepos && repoName ? repoName : ctx.config.org || ctx.rootName} · Limpieza de ramas`;

  if (summaryLines) {
    const okCount = lastResults.filter((r) => r.ok).length;
    const errCount = lastResults.filter((r) => !r.ok).length;
    const visibleSummary = summaryLines.slice(0, Math.max(3, listRows));
    return (
      <Box flexDirection="column">
        <HeaderBar
          title={`Limpieza completada · ${okCount} borrada(s)${errCount ? ` · ${errCount} error(es)` : ''}`}
          color={errCount > 0 ? 'yellow' : 'green'}
        />
        {visibleSummary.map((ln, idx) => (
          <Text key={idx} color={ln.startsWith('✖') ? 'red' : 'green'} wrap="truncate">
            {trunc(`  ${ln}`, cols)}
          </Text>
        ))}
        {summaryLines.length > visibleSummary.length ? (
          <Text dimColor>  … y {summaryLines.length - visibleSummary.length} más</Text>
        ) : null}
        <Divider />
        <FooterBar hint="enter / esc continuar" />
      </Box>
    );
  }

  const win = sliceWindow(filtered, safeCursor, Math.max(3, listRows));
  const selectedTotal = candidates.filter((c) => checkedKeys.has(candidateKey(c))).length;

  return (
    <Box flexDirection="column">
      <HeaderBar title={headerTitle} color={initialCandidates ? 'yellow' : 'cyan'} />
      {subtitle ? (
        <Text dimColor wrap="truncate">
          {trunc(`  ${subtitle}`, cols)}
        </Text>
      ) : null}
      {showFilterTabs ? (
        <Box gap={2} overflow="hidden">
          <Text bold={filter === 'all'} color={filter === 'all' ? 'cyan' : undefined} dimColor={filter !== 'all'}>
            {filter === 'all' ? `[Todas (${counts.all})]` : `Todas (${counts.all})`}
          </Text>
          <Text bold={filter === 'pr'} color={filter === 'pr' ? 'cyan' : undefined} dimColor={filter !== 'pr'}>
            {filter === 'pr' ? `[PR cerrado (${counts.pr})]` : `PR cerrado (${counts.pr})`}
          </Text>
          <Text bold={filter === 'no-pr'} color={filter === 'no-pr' ? 'cyan' : undefined} dimColor={filter !== 'no-pr'}>
            {filter === 'no-pr' ? `[Sin PR (${counts.noPr})]` : `Sin PR (${counts.noPr})`}
          </Text>
        </Box>
      ) : null}

      {loading ? (
        <ProgressBar label="Escaneando ramas locales sin remoto y estado de PRs" />
      ) : filtered.length === 0 ? (
        <Text color="green">
          {candidates.length === 0
            ? '  ✓ No hay ramas locales huérfanas sin remoto para limpiar.'
            : '  (No hay ramas en este filtro · usa ←→ o Tab para ver otras)'}
        </Text>
      ) : (
        <>
          {win.moreAbove > 0 ? <Text dimColor>  ↑ {win.moreAbove} más</Text> : null}
          {win.visible.map((c, idx) => {
            const sel = win.start + idx === safeCursor;
            const checked = checkedKeys.has(candidateKey(c));
            const branchLabel = multiRepo ? `${c.repoName}/${c.branch}` : c.branch;
            const badge = formatStaleBranchBadge(c);
            const line = `${sel ? '❯' : ' '} [${checked ? 'x' : ' '}] ${branchLabel.padEnd(28)} ${badge}`;
            const color = sel
              ? 'cyan'
              : c.uncommitted > 0
                ? 'yellow'
                : c.kind === 'no-pr'
                  ? undefined
                  : 'green';
            return (
              <Text key={candidateKey(c)} bold={sel} color={color} dimColor={!sel && c.kind === 'no-pr'} wrap="truncate">
                {trunc(line, cols)}
              </Text>
            );
          })}
          {win.moreBelow > 0 ? <Text dimColor>  ↓ {win.moreBelow} más</Text> : null}
        </>
      )}

      <Divider />
      <FooterBar
        status={status}
        hint={
          loading
            ? 'esc cancelar'
            : `${selectedTotal} marcada(s) · esp marcar · a todas · enter borrar${showFilterTabs ? ' · ←→ filtro' : ''} · ${initialCandidates ? 'n/esc omitir' : 'q/esc salir'}`
        }
      />
    </Box>
  );
};
