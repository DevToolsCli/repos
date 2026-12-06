import { EXIT_ERROR, EXIT_USAGE, ReposError, RuntimeOptions, WorkspaceContext } from '../core/types.ts';

const useColor = () => Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

export const fmt = {
  bold: (s: string) => (useColor() ? `\x1b[1m${s}\x1b[22m` : s),
  dim: (s: string) => (useColor() ? `\x1b[2m${s}\x1b[22m` : s),
  cyan: (s: string) => (useColor() ? `\x1b[36m${s}\x1b[39m` : s),
  green: (s: string) => (useColor() ? `\x1b[32m${s}\x1b[39m` : s),
  yellow: (s: string) => (useColor() ? `\x1b[33m${s}\x1b[39m` : s),
  red: (s: string) => (useColor() ? `\x1b[31m${s}\x1b[39m` : s),
};

export function emitOutput(opts: RuntimeOptions, data: unknown, humanText?: string): void {
  if (opts.json) {
    console.log(JSON.stringify({ ok: true, data }, null, 2));
    return;
  }
  if (opts.quiet) return;
  if (humanText !== undefined && humanText !== '') {
    console.log(humanText);
  }
}

export function emitError(opts: Partial<RuntimeOptions>, err: unknown): number {
  const reposErr =
    err instanceof ReposError
      ? err
      : new ReposError(err instanceof Error ? err.message : String(err), EXIT_ERROR);

  if (opts.json) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: {
            code: reposErr.code || 'ERROR',
            message: reposErr.message,
            exitCode: reposErr.exitCode,
            ...(reposErr.details !== undefined ? { details: reposErr.details } : {}),
          },
        },
        null,
        2
      )
    );
  } else {
    console.error(fmt.red(`Error: ${reposErr.message}`));
  }
  return reposErr.exitCode;
}

export function requireRepo(ctx: WorkspaceContext): { repoDir: string; repoName: string } {
  if (!ctx.repoDir || !ctx.repoName) {
    throw new ReposError('No estas dentro de un repositorio git.', EXIT_USAGE, 'NOT_A_GIT_REPO');
  }
  return { repoDir: ctx.repoDir, repoName: ctx.repoName };
}

export function requireOrg(ctx: WorkspaceContext): string {
  if (!ctx.config.org) {
    throw new ReposError(
      'No se pudo detectar la organizacion de GitHub. Pasa --org <org> o ejecuta "repos init".',
      EXIT_USAGE,
      'MISSING_ORG'
    );
  }
  return ctx.config.org;
}
