export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;
export const EXIT_CONFLICT = 3;

declare const __REPOS_VERSION__: string | undefined;
export const REPOS_VERSION = typeof __REPOS_VERSION__ === 'string' ? __REPOS_VERSION__ : '2.3.2-dev';

export class ReposError extends Error {
  readonly exitCode: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, exitCode = EXIT_ERROR, code?: string, details?: unknown) {
    super(message);
    this.name = 'ReposError';
    this.exitCode = exitCode;
    this.code = code;
    this.details = details;
  }
}

export interface CommitType {
  type: string;
  description: string;
}

export type FocusGuardMode = 'off' | 'warn' | 'block';

export interface LinearProjectConfig {
  teamId: string;
  teamKey: string;
  teamName: string;
  projectId?: string | null;
  projectName?: string | null;
}

export interface ReposConfig {
  org: string;
  workspaceFile: string;
  exclude: string[];
  include: string[] | null;
  editor: string;
  /** VS Code/IDE profile name for this org (true/undefined = auto org name, string = custom, false = disable). */
  editorProfile?: string | boolean;
  /** Automatically include locally installed unpublished (.vsix) extensions in the org profile (default: true). */
  profileIncludeLocalExtensions?: boolean;
  /** Automatically transfer root `.vscode/` settings/keybindings/tasks/snippets into the org profile (default: true). */
  profileSyncSettings?: boolean;
  protectedBranches: string[];
  ignoreFiles: Record<string, string[]>;
  focusGuard: FocusGuardMode;
  /** Optional Linear team/project linked to this root workspace (only used when user signs in to Linear). */
  linear?: LinearProjectConfig | null;
  commit: {
    separator: string;
    types: CommitType[];
  };
}

export type WorkspaceMode = 'root' | 'standalone';

export interface WorkspaceContext {
  mode: WorkspaceMode;
  /** Root directory containing sub-repos (Mode A: parent git repo; Mode B: parent dir of sibling repos). */
  rootDir: string;
  /** Name of the workspace / root directory. */
  rootName: string;
  /** True if rootDir itself is a git repository (Mode A). */
  rootIsGitRepo: boolean;
  /** Current git repository top-level directory, if cwd is inside a git repo. */
  repoDir: string | null;
  /** Basename of repoDir, if inside a git repo. */
  repoName: string | null;
  /** True when cwd is inside a sub-repo distinct from rootDir (or any repo in standalone mode). */
  inSubRepo: boolean;
  /** Config loaded from repos.config.json (Mode A) or synthesized defaults (Mode B). */
  config: ReposConfig;
  /** Path to .code-workspace file. */
  workspaceFile: string;
  /** Path to local state JSON (.git/repos-cli.json in Mode A, user data dir in Mode B). */
  stateFile: string;
  /** Path to .git/info/exclude in Mode A, null in Mode B. */
  excludeFile: string | null;
  /** Unification repo metadata persisted for this org in standalone mode. */
  orgMeta?: OrgRootMeta;
  /** True when inside a standalone org repo and the user has not yet specified whether a unification repo exists. */
  needsRootRepoPrompt: boolean;
}

export interface OrgRootMeta {
  org: string;
  rootRepoChecked: boolean;
  rootRepo: string | null;
  rootRepoPath?: string;
  cachedConfig?: Partial<ReposConfig>;
}

export interface LocalState {
  work: string[];
  known: string[];
  focus: Record<string, Record<string, string>>;
  orgMeta?: OrgRootMeta;
}

export type RepoStack = 'auto' | 'nx' | 'none';

export interface RepoStackOption {
  key: RepoStack;
  label: string;
  desc: string;
}

export const REPO_STACK_OPTIONS: RepoStackOption[] = [
  { key: 'auto', label: 'auto', desc: 'Detección automática según archivos del repo (por defecto)' },
  { key: 'nx', label: 'nx', desc: 'Monorepo Nx (auto-install silencioso en raíz al cambiar módulos)' },
  { key: 'none', label: 'none', desc: 'Ninguno (desactiva detección y comportamientos automáticos de stack)' },
];

export interface RepoPinsConfig {
  stack?: RepoStack;
  focusPins: string[];
  toPins: string[];
}

export interface BranchInfo {
  name: string;
  when: string;
  current: boolean;
  hasLocal: boolean;
  hasRemote: boolean;
  remoteOnly: boolean;
  ahead: number;
  behind: number;
  uncommitted: number;
  unpushed: number;
}

export interface FileChange {
  status: string;
  file: string;
  deleted: boolean;
}

export interface PrCacheEntry {
  id?: number;
  url?: string;
  title?: string;
  base?: string;
  draft?: boolean;
  state?: string;
  returned?: boolean;
  lastReviewComment?: string;
  reviewer?: string | null;
  assignee?: string | null;
}

export interface RuntimeOptions {
  nonInteractive: boolean;
  json: boolean;
  quiet: boolean;
  yes: boolean;
  orgOverride?: string;
}

export function isTtyAvailable(opts?: Partial<RuntimeOptions>): boolean {
  if (opts?.nonInteractive) return false;
  if (
    process.env.REPOS_NON_INTERACTIVE === '1' ||
    process.env.REPOS_NON_INTERACTIVE === 'true'
  ) {
    return false;
  }
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
