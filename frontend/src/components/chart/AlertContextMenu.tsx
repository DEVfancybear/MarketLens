'use client';
/**
 * Right-click / long-press menu of a chart alert line, as tradingview.com
 * shows it (measured 2026-12-11, signed-in USDCHF alert, probe deleted):
 * Pause (Restart when paused) · Edit… · Delete, a separator, then the chart
 * wide "Alert lines" checkbox and "Change alerts color…". MarketLens keeps
 * Clone, placed where TradingView's alert list menu has it (after Edit…).
 * No title row; the glass `tv-menu-glass` chrome. Portalled, clamped to the
 * viewport, closes on outside press / Esc.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, CirclePause, CirclePlay, Copy, Settings, Trash2 } from '@/components/ui/icons';
import { useAlertStore } from '@/store/alertStore';
import { cn } from '@/utils/cn';
import { useFloatingSurface } from '@/hooks/useFloatingSurface';
import { useTerminalPlatform } from '@/hooks/useTerminalPlatform';
import { ChartPopupSurface } from './ChartPopupSurface';
import type { AlertLineDisplay } from './alertLineDisplay';

export interface AlertMenuState {
  id: string;
  x: number;
  y: number;
}

const ICON = { size: 28, strokeWidth: 1, absoluteStrokeWidth: true } as const;

type MenuRow =
  | { separator: true }
  | {
      label: string;
      icon?: ReactNode;
      onSelect: () => void;
      checked?: boolean;
      disabled?: boolean;
    };

export function AlertContextMenu({
  state,
  lineDisplay,
  onClose,
  onEdit,
  onClone,
  onToggleEnabled,
  onDelete,
  onToggleLines,
  onChangeColor,
}: {
  state: AlertMenuState;
  lineDisplay: AlertLineDisplay;
  onClose: () => void;
  onEdit: (id: string) => void;
  onClone: (id: string) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onDelete: (id: string) => void;
  onToggleLines: (visible: boolean) => void;
  /** Opens the colour picker where the menu was. */
  onChangeColor: (at: { x: number; y: number }) => void;
}) {
  const alert = useAlertStore((s) => s.alerts.find((a) => a.id === state.id));
  const mobile = useTerminalPlatform() === 'mobile';
  const { surfaceRef, layout } = useFloatingSurface({
    x: state.x,
    y: state.y,
  });

  if (typeof document === 'undefined' || !alert) return null;

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const rows: MenuRow[] = [
    alert.enabled
      ? { label: 'Pause', icon: <CirclePause {...ICON} />, onSelect: act(() => onToggleEnabled(alert.id, false)) }
      : { label: 'Restart', icon: <CirclePlay {...ICON} />, onSelect: act(() => onToggleEnabled(alert.id, true)) },
    { label: 'Edit…', icon: <Settings {...ICON} />, onSelect: act(() => onEdit(alert.id)) },
    { label: 'Clone', icon: <Copy {...ICON} />, onSelect: act(() => onClone(alert.id)) },
    { label: 'Delete', icon: <Trash2 {...ICON} />, onSelect: act(() => onDelete(alert.id)), disabled: alert.locked },
    { separator: true },
    {
      label: 'Alert lines',
      checked: lineDisplay.lines,
      onSelect: act(() => onToggleLines(!lineDisplay.lines)),
    },
    {
      label: 'Change alerts color…',
      onSelect: act(() => onChangeColor({ x: layout.x, y: layout.y })),
    },
  ];

  return createPortal(
    <ChartPopupSurface
      ref={surfaceRef}
      dragLabel="Move alert actions menu"
      showDragHandle={mobile}
      dragHandleRole={mobile ? 'menuitem' : undefined}
      resetKey={`${state.id}:${state.x}:${state.y}`}
      onDismiss={onClose}
      consumeOutsidePointerDown={mobile}
      className={cn(
        'tv-menu tv-menu-glass context-menu-pop fixed z-120 overflow-x-hidden overflow-y-auto',
        mobile && 'mobile-chart-popup-portal',
      )}
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
      }}
      role="menu"
      aria-label={`${alert.symbol} alert actions`}
      data-alert-menu=""
    >
      {rows.map((row, i) =>
        'separator' in row ? (
          <div key={`s${i}`} role="separator" className="tv-menu-separator" />
        ) : (
          <button
            key={row.label}
            type="button"
            role={row.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={row.checked}
            disabled={row.disabled}
            onClick={row.onSelect}
            className="tv-menu-item"
          >
            <span className="tv-menu-icon" aria-hidden="true">
              {row.checked === undefined ? row.icon : row.checked ? <Check {...ICON} /> : null}
            </span>
            <span className="tv-menu-label">{row.label}</span>
          </button>
        ),
      )}
    </ChartPopupSurface>,
    document.body,
  );
}
