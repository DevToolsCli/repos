import React, { useEffect, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import { renderProgressBarLine } from '../core/progress.ts';

export function useViewport(reservedRows = 5): { cols: number; rows: number; listRows: number } {
  const { stdout } = useStdout();
  const readSize = () => ({
    cols: Math.max(24, (stdout?.columns || 80) - 4),
    rows: stdout?.rows || 18,
  });
  const [size, setSize] = useState(readSize);

  useEffect(() => {
    if (!stdout) return;
    const onResize = () => setSize(readSize());
    stdout.on('resize', onResize);
    return () => {
      stdout.off('resize', onResize);
    };
  }, [stdout]);

  return {
    cols: size.cols,
    rows: size.rows,
    listRows: Math.max(3, size.rows - reservedRows),
  };
}

export function trunc(s: string, max: number): string {
  if (s.length <= max) return s;
  return max <= 1 ? s.slice(0, max) : s.slice(0, max - 1) + '…';
}

export const HeaderBar: React.FC<{ title: string; meta?: string; color?: string }> = ({
  title,
  meta,
  color = 'cyan',
}) => {
  const { cols } = useViewport();
  const text = meta ? `${title} · ${meta}` : title;
  return (
    <Box>
      <Text bold color={color} wrap="truncate">
        {trunc(text, cols)}
      </Text>
    </Box>
  );
};

export interface ProgressBarProps {
  label: string;
  current?: number;
  total?: number;
  detail?: string;
  color?: string;
  width?: number;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  label,
  current,
  total,
  detail,
  color = 'cyan',
  width,
}) => {
  const { cols } = useViewport();
  const [frame, setFrame] = useState(0);
  const [startedAt] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setFrame((f) => f + 1), 85);
    return () => clearInterval(t);
  }, []);

  const line = renderProgressBarLine({
    label,
    current,
    total,
    frame,
    elapsedSec: (Date.now() - startedAt) / 1000,
    detail,
    width: width ?? (cols < 56 ? 10 : 18),
    maxCols: cols,
  });

  return (
    <Text color={color} wrap="truncate">
      {line}
    </Text>
  );
};

export const Divider: React.FC = () => {
  const { cols } = useViewport();
  return (
    <Text dimColor wrap="truncate">
      {'─'.repeat(Math.min(cols, 76))}
    </Text>
  );
};

export const FooterBar: React.FC<{ hint: string; status?: string; statusColor?: string }> = ({
  hint,
  status,
  statusColor = 'yellow',
}) => {
  const { cols } = useViewport();
  return (
    <Box flexDirection="column">
      {status ? (
        <Text color={statusColor} wrap="truncate">
          {trunc(status, cols)}
        </Text>
      ) : null}
      <Text dimColor wrap="truncate">
        {trunc(hint, cols)}
      </Text>
    </Box>
  );
};

export interface CompactConfirmProps {
  title: string;
  lines: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  defaultSelected?: 'confirm' | 'cancel';
  onResult: (confirmed: boolean) => void;
}

export const CompactConfirm: React.FC<CompactConfirmProps> = ({
  title,
  lines,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  defaultSelected = 'cancel',
  onResult,
}) => {
  const [selected, setSelected] = useState<'confirm' | 'cancel'>(defaultSelected);

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c') || input === 'q' || input === 'Q') {
      onResult(false);
      return;
    }
    if (key.leftArrow || key.rightArrow || key.tab) {
      setSelected((s) => (s === 'confirm' ? 'cancel' : 'confirm'));
      return;
    }
    if (input.toLowerCase() === 'y' || input.toLowerCase() === 's') {
      onResult(true);
      return;
    }
    if (input.toLowerCase() === 'n') {
      onResult(false);
      return;
    }
    if (key.return) {
      onResult(selected === 'confirm');
    }
  });

  return (
    <Box flexDirection="column">
      <HeaderBar title={title} color={danger ? 'yellow' : 'cyan'} />
      {lines.map((l, i) => (
        <Text key={i}>{l}</Text>
      ))}
      <Divider />
      <Box gap={3}>
        <Text
          bold={selected === 'confirm'}
          color={selected === 'confirm' ? (danger ? 'yellow' : 'green') : undefined}
          dimColor={selected !== 'confirm'}
        >
          {selected === 'confirm' ? '❯ ' : '  '}[{confirmLabel}]
        </Text>
        <Text bold={selected === 'cancel'} color={selected === 'cancel' ? 'cyan' : undefined} dimColor={selected !== 'cancel'}>
          {selected === 'cancel' ? '❯ ' : '  '}[{cancelLabel}]
        </Text>
      </Box>
      <FooterBar hint="←→ elegir · enter confirmar · y/n · esc cancelar" />
    </Box>
  );
};

export interface InlineInputProps {
  label: string;
  value: string;
  placeholder?: string;
  active: boolean;
  onChange: (next: string) => void;
  onSubmit?: () => void;
}

export const InlineInput: React.FC<InlineInputProps> = ({
  label,
  value,
  placeholder = '',
  active,
  onChange,
  onSubmit,
}) => {
  useInput(
    (input, key) => {
      if (!active) return;
      if (key.return) {
        onSubmit?.();
        return;
      }
      if (key.backspace || key.delete) {
        onChange(value.slice(0, -1));
        return;
      }
      if (input && !key.ctrl && !key.meta && !key.escape && !key.tab && !key.upArrow && !key.downArrow) {
        onChange(value + input);
      }
    },
    { isActive: active }
  );

  return (
    <Box>
      <Text bold={active} color={active ? 'cyan' : undefined}>
        {label}:{' '}
      </Text>
      {value ? (
        <Text>
          {value}
          {active ? <Text color="cyan">█</Text> : null}
        </Text>
      ) : (
        <Text dimColor>
          {placeholder}
          {active ? <Text color="cyan">█</Text> : null}
        </Text>
      )}
    </Box>
  );
};

export function sliceWindow<T>(items: T[], cursor: number, maxRows: number): { start: number; visible: T[]; moreAbove: number; moreBelow: number } {
  if (items.length <= maxRows) {
    return { start: 0, visible: items, moreAbove: 0, moreBelow: 0 };
  }
  const start = Math.max(0, Math.min(cursor - Math.floor(maxRows / 2), items.length - maxRows));
  const end = Math.min(items.length, start + maxRows);
  return {
    start,
    visible: items.slice(start, end),
    moreAbove: start,
    moreBelow: items.length - end,
  };
}
