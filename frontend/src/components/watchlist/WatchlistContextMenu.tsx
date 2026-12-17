'use client';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Bell, List, Plus, Trash2 } from '@/components/ui/icons';
import { useFloatingSurface } from '@/hooks/useFloatingSurface';
import { useDisplaySymbol } from '@/store/marketSymbolStore';

export interface WatchlistMenuState {
  ticker: string;
  x: number;
  y: number;
}

interface Props {
  state: WatchlistMenuState;
  onClose: () => void;
  onRemove: (ticker: string) => void;
  onCreateAlert: (ticker: string) => void;
  onAddSection: (ticker: string) => void;
  onAddSymbol: () => void;
  disableAlertCreation?: boolean;
}

/**
 * Right-click menu of a watchlist row, with TradingView's item wording and
 * the shared `tv-menu` chrome (the items MarketLens supports: alert, section,
 * add symbol, remove).
 */
export function WatchlistContextMenu({
  state,
  onClose,
  onRemove,
  onCreateAlert,
  onAddSection,
  onAddSymbol,
  disableAlertCreation,
}: Props) {
  const { surfaceRef: ref, layout } = useFloatingSurface({
    x: state.x,
    y: state.y,
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, ref]);
  const label = useDisplaySymbol(state.ticker);

  if (typeof document === 'undefined') return null;

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return createPortal(
    <div
      ref={ref}
      className="tv-menu context-menu-pop fixed z-120 min-w-[240px]"
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
      }}
      role="menu"
      aria-label={`${label} actions`}
    >
      <button
        type="button"
        role="menuitem"
        className="tv-menu-item"
        disabled={disableAlertCreation}
        onClick={act(() => onCreateAlert(state.ticker))}
      >
        <span className="tv-menu-icon"><Bell size={18} /></span>
        Add alert on {label}…
      </button>
      <div className="tv-menu-separator" />
      <button
        type="button"
        role="menuitem"
        className="tv-menu-item"
        onClick={act(() => onAddSection(state.ticker))}
      >
        <span className="tv-menu-icon"><List size={18} /></span>
        Add section
      </button>
      <button type="button" role="menuitem" className="tv-menu-item" onClick={act(onAddSymbol)}>
        <span className="tv-menu-icon"><Plus size={18} /></span>
        Add symbol
      </button>
      <div className="tv-menu-separator" />
      <button
        type="button"
        role="menuitem"
        className="tv-menu-item"
        onClick={act(() => onRemove(state.ticker))}
      >
        <span className="tv-menu-icon"><Trash2 size={18} /></span>
        Remove from watchlist
        <span className="tv-menu-shortcut">Del</span>
      </button>
    </div>,
    document.body,
  );
}
