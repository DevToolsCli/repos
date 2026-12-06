import React, { useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';

export function useViewport(reservedRows = 5): { cols: number; listRows: number } {
  const { stdout } = useStdout();
  const cols = Math.max(40, (stdout?.columns || 80) - 2);
  const rows = stdout?.rows || 18;
  return { cols, listRows: Math.max(3, rows - reservedRows) };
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
      <Text bold color={color}>
        {trunc(text, cols)}
      </Text>
    </Box>
  );
};

export const Divider: React.FC = () => {
  const { cols } = useViewport();
  return <Text dimColor>{'─'.repeat(Math.min(cols, 76))}</Text>;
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
        <Text color={statusColor}>{trunc(status, cols)}</Text>
      ) : null}
      <Text dimColor>{trunc(hint, cols)}</Text>
    </Box>
  );
};

export interface CompactConfirmProps {
  title: string;
  lines: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onResult: (confirmed: boolean) => void;
}

export const CompactConfirm: React.FC<CompactConfirmProps> = ({
  title,
  lines,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  onResult,
}) => {
  const [selected, setSelected] = useState<'confirm' | 'cancel'>('cancel');

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c')) {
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
