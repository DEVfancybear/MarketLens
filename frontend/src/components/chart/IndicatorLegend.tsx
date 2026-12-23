import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  MoveVertical,
  Settings,
  Trash2,
} from "@/components/ui/icons";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { atom, useAtomValue } from "jotai";
import { authStatusAtom } from "@/store/authStore";
import { crosshairAtom } from "@/store/chartStore";
import type { Candle, IndicatorConfig, IndicatorResult } from "@/types";
import type { PineInputDefinition } from "@/services/pineRuntimeTypes";
import type { IndicatorRuntimeDefinition } from "@/services/api/resources/indicatorRuntimeApi";
import {
  indicatorInputsFromConfig,
  loadIndicatorDefinition,
} from "@/services/indicatorDefinitions";
import {
  indicatorStatusLineValues,
  inputsInStatusLine,
  statusLineBarTime,
  valuesInStatusLine,
} from "@/services/indicatorStyle";
import { canShowPineSourceControls } from "@/services/privateWorkspaceAccess";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import { ChartPopupSurface } from "./ChartPopupSurface";
import {
  PANE_MOVE_TARGET_LABELS,
  samePaneButtonState,
  type PaneButtonState,
  type PaneMoveTarget,
} from "./indicators/indicatorPaneLayout";
import { DrawingActionList } from "./drawing/DrawingActionList";
import { useFloatingSurface } from "@/hooks/useFloatingSurface";
import { incrementChartPerformanceCounter } from "@/services/chartPerformanceProbe";

function pineLegendInputs(
  indicator: IndicatorConfig,
  definition: IndicatorRuntimeDefinition,
): string {
  const definitions: PineInputDefinition[] = definition.inputs;
  if (definitions.length === 0) return "";
  const values = indicatorInputsFromConfig(definition, indicator);
  return definitions
    .filter((input) => input.kind !== "bool" && input.kind !== "color")
    .slice(0, 6)
    .map((input) => values[input.key] ?? input.defaultValue)
    .map((value) => String(value))
    .join(" ");
}

/** Title and input values of a legend row; status-line values render after it. */
export function indicatorLegendTitle(
  indicator: IndicatorConfig,
  definition?: IndicatorRuntimeDefinition,
): string {
  const base =
    definition?.shortTitle || indicator.name || definition?.name || indicator.type;
  const params =
    inputsInStatusLine(indicator.styleValues)
      ? definition
        ? pineLegendInputs(indicator, definition)
        : ""
      : "";
  return [base, params].filter(Boolean).join(" ");
}

const crosshairTimeAtom = atom((get) => get(crosshairAtom)?.time);
const noCrosshairTimeAtom = atom<number | undefined>(undefined);
const StatusContext = createContext<{
  results: ReadonlyMap<string, IndicatorResult>;
  errors: ReadonlyMap<string, string>;
  time: number | null;
  precision: number;
} | null>(null);

// Only the text spans follow the bar under the pointer. Keep the menus,
// buttons, definitions and drag handles out of the update path.
export function IndicatorStatusProvider({ results, errors, candles, precision, children }: {
  results: ReadonlyMap<string, IndicatorResult>;
  /** What the scripts that failed say, by indicator id. */
  errors: ReadonlyMap<string, string>;
  candles: readonly Candle[];
  precision: number;
  children: ReactNode;
}) {
  const crosshairTime = useAtomValue(results.size ? crosshairTimeAtom : noCrosshairTimeAtom);
  const time = statusLineBarTime(candles, crosshairTime);
  const value = useMemo(() => ({ results, errors, time, precision }), [results, errors, time, precision]);
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

function IndicatorTitle({ indicator, title }: { indicator: IndicatorConfig; title: string }) {
  const status = useContext(StatusContext);
  const visible = indicator.visible !== false;
  const result = status?.results.get(indicator.id);
  const values = status && result && visible && valuesInStatusLine(indicator.styleValues)
    ? indicatorStatusLineValues(result, status.time, status.precision)
    : [];
  return (
    <span
      className={`min-w-0 truncate font-semibold ${visible ? "text-ink" : "text-ink/45"}`}
      title={[title, ...values.map((value) => value.text)].join(" ")}
    >
      {title}
      {values.map((value) => (
        <span
          key={value.key}
          data-indicator-status-value={value.key}
          className="ml-1 font-normal"
          style={{ color: value.color }}
        >
          {value.text}
        </span>
      ))}
    </span>
  );
}

const RUNTIME_ERROR_TITLE = "Runtime error";

function StatusErrorIcon() {
  return (
    <svg className="tv-status-error" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9 4c-.79 0-1.38.7-1.25 1.48l.67 4.03a.59.59 0 0 0 1.16 0l.67-4.03A1.27 1.27 0 0 0 9 4zm0 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"
      />
    </svg>
  );
}

/**
 * The sign behind the title of an indicator whose script failed; a click tells
 * why. Icon, colours, card and spacing are TradingView's (measured 2026-12-23
 * on its public Advanced Charts demo, light and dark).
 */
function IndicatorErrorStatus({ id }: { id: string }) {
  const error = useContext(StatusContext)?.errors.get(id);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  if (!error) return null;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        title={RUNTIME_ERROR_TITLE}
        aria-label={RUNTIME_ERROR_TITLE}
        aria-expanded={anchor != null}
        data-indicator-error={id}
        className="tv-status-button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { x: rect.left - 15, y: rect.bottom + 7 });
        }}
      >
        <StatusErrorIcon />
      </button>
      {anchor && <IndicatorErrorCard anchor={anchor} error={error} triggerRef={buttonRef} onClose={close} />}
    </>
  );
}

function IndicatorErrorCard({ anchor, error, triggerRef, onClose }: {
  anchor: { x: number; y: number };
  error: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { surfaceRef, layout } = useFloatingSurface(anchor);
  if (typeof document === "undefined") return null;
  return createPortal(
    <ChartPopupSurface
      ref={surfaceRef}
      dragLabel="Move error message"
      showDragHandle={false}
      onDismiss={onClose}
      triggerRef={triggerRef}
      className="tv-status-card fixed z-120"
      style={{ left: layout.x, top: layout.y }}
      role="dialog"
      aria-label={RUNTIME_ERROR_TITLE}
    >
      <StatusErrorIcon />
      <div className="min-w-0">
        <div className="tv-status-card-title">{RUNTIME_ERROR_TITLE}</div>
        <p className="tv-status-card-text">{error}</p>
      </div>
    </ChartPopupSurface>,
    document.body,
  );
}

function IndicatorLegendView({
  className = "",
  indicators,
  onToggleVisibility,
  onSettings,
  onSource,
  onRemove,
  moveTargets,
  onMoveTo,
}: {
  className?: string;
  indicators: IndicatorConfig[];
  onToggleVisibility: (indicator: IndicatorConfig) => void;
  onSettings: (indicator: IndicatorConfig) => void;
  onSource: (indicator: IndicatorConfig) => void;
  onRemove: (id: string) => void;
  /** TradingView "More > Move to" items of each indicator (none: no More button). */
  moveTargets?: ReadonlyMap<string, readonly PaneMoveTarget[]>;
  onMoveTo?: (id: string, target: PaneMoveTarget) => void;
}) {
  incrementChartPerformanceCounter("react.IndicatorLegend.renders");
  const platform = useTerminalPlatform();
  const mobile = platform === "mobile";
  const authStatus = useAtomValue(authStatusAtom);
  const canShowSourceControls = canShowPineSourceControls(authStatus);
  const [moreMenu, setMoreMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [definitionsById, setDefinitionsById] = useState<
    Record<string, IndicatorRuntimeDefinition>
  >({});

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      indicators.map(async (indicator) => {
        try {
          const definition = await loadIndicatorDefinition({
            indicatorType: indicator.type,
            sourceCode: indicator.sourceCode,
          });
          return [indicator.id, definition] as const;
        } catch {
          return [
            indicator.id,
            {
              type: indicator.type,
              name: indicator.name || indicator.type,
              overlay: !indicator.separatePane,
              inputs: [],
              styles: [],
              requiresHistoryContext: indicator.requiresHistoryContext ?? false,
              sourceAvailable: Boolean(indicator.sourceCode),
            } satisfies IndicatorRuntimeDefinition,
          ] as const;
        }
      }),
    ).then((entries) => {
      if (!cancelled) setDefinitionsById(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [indicators]);

  if (indicators.length === 0) return null;

  return (
    <ChartPopupSurface
      dragLabel="Move indicator legend"
      showDragHandle={mobile}
      handleClassName="indicator-legend-drag-handle"
      data-indicator-legend
      data-chart-snapshot
      // Only the rows (and the mobile drag handle) take input, as on
      // TradingView: the box spans the widest row, and the chart beside a
      // shorter row must still get taps, drawing clicks and pans.
      className={[
        "pointer-events-none relative flex max-w-full flex-col items-start gap-0.5 text-[12px] leading-none text-ink",
        className,
      ].join(" ")}
    >
      {indicators.map((indicator, index) => {
        const visible = indicator.visible !== false;
        const sourceEnabled = !!indicator.sourceCode;
        const title = indicatorLegendTitle(indicator, definitionsById[indicator.id]);
        return (
          <div
            key={indicator.id}
            className="group pointer-events-auto flex h-6 max-w-full items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-terminal-raised/85 focus-within:bg-terminal-raised/85"
            style={mobile && index === 0 ? { paddingLeft: 48 } : undefined}
          >
            <IndicatorTitle indicator={indicator} title={title} />
            <IndicatorErrorStatus id={indicator.id} />
            <LegendButton
              title={visible ? "Hide indicator" : "Show indicator"}
              onClick={() => onToggleVisibility(indicator)}
            >
              {visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </LegendButton>
            <LegendButton
              title="Indicator settings"
              onClick={() => onSettings(indicator)}
            >
              <Settings size={14} />
            </LegendButton>
            {canShowSourceControls && (
              <LegendButton
                title={sourceEnabled ? "Open source code" : "Source unavailable"}
                disabled={!sourceEnabled}
                onClick={() => onSource(indicator)}
              >
                <Braces size={14} />
              </LegendButton>
            )}
            <LegendButton
              danger
              title="Remove indicator"
              onClick={() => onRemove(indicator.id)}
            >
              <Trash2 size={14} />
            </LegendButton>
            {onMoveTo && (moveTargets?.get(indicator.id)?.length ?? 0) > 0 && (
              <LegendButton
                title="More"
                active={moreMenu?.id === indicator.id}
                onClick={(button) => {
                  const rect = button.getBoundingClientRect();
                  setMoreMenu((current) =>
                    current?.id === indicator.id
                      ? null
                      : { id: indicator.id, x: rect.left, y: rect.bottom + 4 },
                  );
                }}
              >
                <MoreHorizontal size={14} />
              </LegendButton>
            )}
          </div>
        );
      })}
      {moreMenu && onMoveTo && (
        <IndicatorMoreMenu
          state={moreMenu}
          targets={moveTargets?.get(moreMenu.id) ?? []}
          onMoveTo={(target) => onMoveTo(moreMenu.id, target)}
          onClose={() => setMoreMenu(null)}
        />
      )}
    </ChartPopupSurface>
  );
}

/**
 * The legend "More" menu of an indicator. MarketLens copies TradingView's
 * "Move to" sub-menu (measured 2026-12-10); its other rows live elsewhere
 * (settings, visibility and remove are legend buttons, alerts in the alert
 * dialog).
 */
function IndicatorMoreMenu({
  state,
  targets,
  onMoveTo,
  onClose,
}: {
  state: { id: string; x: number; y: number };
  targets: readonly PaneMoveTarget[];
  onMoveTo: (target: PaneMoveTarget) => void;
  onClose: () => void;
}) {
  const mobile = useTerminalPlatform() === "mobile";
  const { surfaceRef, layout } = useFloatingSurface({ x: state.x, y: state.y });
  if (typeof document === "undefined" || targets.length === 0) return null;
  return createPortal(
    <ChartPopupSurface
      ref={surfaceRef}
      dragLabel="Move indicator menu"
      showDragHandle={mobile}
      dragHandleRole={mobile ? "menuitem" : undefined}
      resetKey={`${state.id}:${state.x}:${state.y}`}
      onDismiss={onClose}
      consumeOutsidePointerDown={mobile}
      className="tv-menu tv-action-menu context-menu-pop fixed z-120"
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
      }}
      role="menu"
      aria-label="Indicator actions"
    >
      <DrawingActionList
        items={[{
          label: "Move to",
          icon: <MoveVertical size={18} />,
          children: targets.map((target) => ({
            label: PANE_MOVE_TARGET_LABELS[target],
            onClick: () => {
              onClose();
              onMoveTo(target);
            },
          })),
        }]}
      />
    </ChartPopupSurface>,
    document.body,
  );
}

function LegendButton({
  children,
  active,
  danger,
  disabled,
  title,
  onClick,
}: {
  children: React.ReactNode;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title: string;
  onClick: (button: HTMLButtonElement) => void;
}) {
  return (
    <button
      data-indicator-action
      type="button"
      title={title}
      disabled={disabled}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!disabled) onClick(event.currentTarget);
      }}
      className={[
        "flex h-5 w-5 items-center justify-center rounded-sm text-ink/75 opacity-0 transition hover:bg-terminal-hover hover:text-ink focus:opacity-100 disabled:cursor-not-allowed disabled:text-ink/25 disabled:hover:bg-transparent group-hover:opacity-100",
        danger ? "hover:text-red-300" : "",
        active ? "bg-terminal-hover opacity-100" : "",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

/** Status text updates independently of these controls. */
export const IndicatorLegend = memo(IndicatorLegendView);

/**
 * TradingView's pane buttons: top right of a pane, left of the price scale,
 * shown while the pointer is over that pane (measured 2026-12-10: 24x24
 * buttons 4px below the pane top, in this order: Move pane up, Move pane
 * down, Delete pane, Collapse / Restore pane, Maximize / Restore pane). Which
 * ones show comes from `paneButtonState` (`indicatorPaneLayout.ts`).
 */
/**
 * The pane under the pointer. TradingView shows a pane's buttons while the
 * pointer is over it; kept outside React state so a pointer crossing panes
 * re-renders only the two button groups, not the whole chart.
 */
export interface HoveredPaneStore {
  get: () => string | null;
  set: (id: string | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createHoveredPaneStore(): HoveredPaneStore {
  let hovered: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => hovered,
    set: (id) => {
      if (id === hovered) return;
      hovered = id;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function PaneButtonsView({
  paneId,
  hovered,
  state,
  onMove,
  onRemove,
  onCollapse,
  onMaximize,
}: {
  paneId: string;
  hovered: HoveredPaneStore;
  state: PaneButtonState;
  onMove: (id: string, direction: "up" | "down") => void;
  onRemove: (id: string) => void;
  onCollapse: (id: string, collapsed: boolean) => void;
  onMaximize: (id: string | null) => void;
}) {
  const isHovered = useCallback(() => hovered.get() === paneId, [hovered, paneId]);
  const visible = useSyncExternalStore(hovered.subscribe, isHovered, isHovered);
  return (
    <div
      data-pane-buttons={paneId}
      data-visible={visible || undefined}
      className={[
        "pointer-events-auto flex items-center gap-1 transition-opacity focus-within:opacity-100",
        visible ? "opacity-100" : "pointer-events-none opacity-0",
      ].join(" ")}
    >
      {state.moveUp && (
        <PaneButton title="Move pane up" action="move-up" onClick={() => onMove(paneId, "up")}>
          <ArrowUp size={16} />
        </PaneButton>
      )}
      {state.moveDown && (
        <PaneButton title="Move pane down" action="move-down" onClick={() => onMove(paneId, "down")}>
          <ArrowDown size={16} />
        </PaneButton>
      )}
      {state.remove && (
        <PaneButton title="Delete pane" action="delete" onClick={() => onRemove(paneId)}>
          <Trash2 size={16} />
        </PaneButton>
      )}
      {state.collapse && (
        <PaneButton title="Collapse pane" action="collapse" onClick={() => onCollapse(paneId, true)}>
          <ChevronsDownUp size={16} />
        </PaneButton>
      )}
      {state.restoreCollapsed && (
        <PaneButton title="Restore pane" action="restore-collapsed" onClick={() => onCollapse(paneId, false)}>
          <ChevronsUpDown size={16} />
        </PaneButton>
      )}
      {state.maximize && (
        <PaneButton title="Maximize pane" action="maximize" onClick={() => onMaximize(paneId)}>
          <Maximize2 size={16} />
        </PaneButton>
      )}
      {state.restoreMaximized && (
        <PaneButton title="Restore pane" action="restore-maximized" onClick={() => onMaximize(null)}>
          <Minimize2 size={16} />
        </PaneButton>
      )}
    </div>
  );
}

function PaneButton({
  children,
  title,
  action,
  onClick,
}: {
  children: React.ReactNode;
  title: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      data-pane-action={action}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      className="flex h-6 w-6 items-center justify-center rounded-md text-ink/75 transition-colors hover:bg-terminal-hover hover:text-ink"
    >
      {children}
    </button>
  );
}

// `state` is rebuilt on every PriceChart render: compare it by value, or
// every pane's buttons re-render on each tick and viewport frame.
export const PaneButtons = memo(PaneButtonsView, (previous, next) =>
  previous.paneId === next.paneId &&
  previous.hovered === next.hovered &&
  samePaneButtonState(previous.state, next.state) &&
  previous.onMove === next.onMove &&
  previous.onRemove === next.onRemove &&
  previous.onCollapse === next.onCollapse &&
  previous.onMaximize === next.onMaximize);
