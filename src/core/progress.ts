import { RuntimeOptions } from './types.ts';

export const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

export interface ProgressBarRenderInput {
  label: string;
  current?: number;
  total?: number;
  frame?: number;
  elapsedSec?: number;
  detail?: string;
  width?: number;
  maxCols?: number;
}

export function renderProgressBarLine(input: ProgressBarRenderInput): string {
  const frameIdx = Math.abs(Math.floor(input.frame || 0));
  const spin = SPINNER_FRAMES[frameIdx % SPINNER_FRAMES.length];
  const barWidth = Math.max(8, Math.min(24, input.width ?? 16));
  const detailSuffix = input.detail && input.detail.trim() ? ` · ${input.detail.trim()}` : '';

  let body: string;
  if (typeof input.total === 'number' && input.total > 0) {
    const safeCur = Math.max(0, Math.min(input.total, Math.floor(input.current ?? 0)));
    const pct = Math.round((safeCur / input.total) * 100);
    const filled = Math.round((safeCur / input.total) * barWidth);
    const bar = '█'.repeat(filled) + '░'.repeat(Math.max(0, barWidth - filled));
    body = `${spin} ${input.label} [${bar}] ${safeCur}/${input.total} (${pct}%)${detailSuffix}`;
  } else {
    const segLen = Math.max(3, Math.floor(barWidth / 4));
    const span = barWidth + segLen;
    const pos = frameIdx % span;
    let track = '';
    for (let i = 0; i < barWidth; i++) {
      track += i >= pos - segLen && i < pos ? '━' : '─';
    }
    const elapsed =
      typeof input.elapsedSec === 'number' && input.elapsedSec >= 1 ? ` ${Math.floor(input.elapsedSec)}s` : '';
    body = `${spin} ${input.label} [${track}]${elapsed}${detailSuffix}`;
  }

  const maxCols = input.maxCols;
  if (typeof maxCols === 'number' && maxCols > 4 && body.length > maxCols) {
    return body.slice(0, maxCols - 1) + '…';
  }
  return body;
}

export interface CliProgressHandle {
  readonly active: boolean;
  setLabel: (label: string) => void;
  setDetail: (detail?: string) => void;
  setTotal: (total: number) => void;
  update: (current: number, detail?: string) => void;
  increment: (detail?: string) => void;
  stop: () => void;
}

const NOOP_PROGRESS: CliProgressHandle = {
  active: false,
  setLabel: () => {},
  setDetail: () => {},
  setTotal: () => {},
  update: () => {},
  increment: () => {},
  stop: () => {},
};

export function isCliProgressEnabled(rt: Pick<RuntimeOptions, 'json' | 'quiet' | 'nonInteractive'>): boolean {
  if (rt.json || rt.quiet || rt.nonInteractive) return false;
  if (process.env.REPOS_NON_INTERACTIVE === '1' || process.env.REPOS_NON_INTERACTIVE === 'true') return false;
  return Boolean(process.stderr.isTTY);
}

export function createCliProgress(
  rt: Pick<RuntimeOptions, 'json' | 'quiet' | 'nonInteractive'>,
  initialLabel: string,
  initialTotal?: number
): CliProgressHandle {
  if (!isCliProgressEnabled(rt)) return NOOP_PROGRESS;

  const useColor = !process.env.NO_COLOR;
  let label = initialLabel;
  let total = typeof initialTotal === 'number' && initialTotal > 0 ? initialTotal : 0;
  let current = 0;
  let detail: string | undefined;
  let frame = 0;
  let stopped = false;
  const startedAt = Date.now();

  const render = () => {
    if (stopped) return;
    const cols = Math.max(30, (process.stderr.columns || 80) - 2);
    const line = renderProgressBarLine({
      label,
      current,
      total: total > 0 ? total : undefined,
      frame,
      elapsedSec: (Date.now() - startedAt) / 1000,
      detail,
      width: cols < 60 ? 10 : 16,
      maxCols: cols,
    });
    const painted = useColor ? `\x1b[36m${line}\x1b[0m` : line;
    try {
      process.stderr.write(`\r\x1b[2K${painted}`);
    } catch {
      /* ignore broken pipe */
    }
  };

  render();
  const timer = setInterval(() => {
    frame++;
    render();
  }, 85);
  if (typeof timer.unref === 'function') timer.unref();

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    try {
      process.stderr.write('\r\x1b[2K');
    } catch {
      /* ignore */
    }
  };

  return {
    active: true,
    setLabel: (next: string) => {
      label = next;
      render();
    },
    setDetail: (next?: string) => {
      detail = next;
      render();
    },
    setTotal: (next: number) => {
      total = Math.max(0, Math.floor(next));
      render();
    },
    update: (nextCur: number, nextDetail?: string) => {
      current = Math.max(0, Math.floor(nextCur));
      if (nextDetail !== undefined) detail = nextDetail;
      render();
    },
    increment: (nextDetail?: string) => {
      current++;
      if (nextDetail !== undefined) detail = nextDetail;
      render();
    },
    stop,
  };
}

export async function withCliProgress<T>(
  rt: Pick<RuntimeOptions, 'json' | 'quiet' | 'nonInteractive'>,
  label: string,
  fn: (bar: CliProgressHandle) => Promise<T> | T,
  total?: number
): Promise<T> {
  const bar = createCliProgress(rt, label, total);
  try {
    return await fn(bar);
  } finally {
    bar.stop();
  }
}
