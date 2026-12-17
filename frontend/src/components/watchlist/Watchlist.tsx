"use client";
/**
 * Desktop watchlist, a 1:1 copy of TradingView's widget-bar watchlist
 * (measured on tradingview.com 2026-12-03; metrics in globals.css "Watchlist").
 *
 * - Header: list title menu (Share list, Make a copy, Rename, Add section,
 *   Clear list, Create new list, Upload list, Open list Shift+W), "+" Add
 *   symbol and the "..." display menu (Group by, Customize columns, Symbol
 *   display).
 * - Column header: click to sort ascending, descending, then custom order.
 * - Rows: logo + ticker, Last with the changed trailing digits coloured by
 *   tick direction and the pip digit raised, daily Chg / Chg% (previous
 *   session close, see services/market-data/dailyChange.ts).
 * - The current chart symbol is outlined; hover shows the remove button.
 * - Rows and sections can be dragged to reorder, or onto a chart pane.
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { SymbolSearchDialog } from "@/components/toolbar/SymbolSearch";
import {
  Check,
  ChevronDown,
  Copy,
  Eraser,
  FolderOpen,
  FolderPlus,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Link2,
  Search,
  Trash2,
  Upload,
  X,
} from "@/components/ui/icons";
import {
  displaySymbol,
  displaySymbolIn,
  findMarketSymbol,
  getAllMarketSymbols,
  getMarketSymbol,
} from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import {
  activeWatchlistIdAtom,
  activeWatchlistAtom,
  watchlistListsAtom,
  watchlistSectionsAtom,
  watchlistSymbolsAtom,
  watchlistSortDirAtom,
  watchlistSortKeyAtom,
  addWatchlistSectionAtom,
  addWatchlistSymbolAtom,
  clearWatchlistAtom,
  copyWatchlistAtom,
  createWatchlistAtom,
  importWatchlistAtom,
  moveWatchlistSectionAtom,
  moveWatchlistSymbolAtom,
  removeWatchlistAtom,
  removeWatchlistSymbolAtom,
  removeWatchlistSectionAtom,
  renameWatchlistSectionAtom,
  renameWatchlistAtom,
  setActiveWatchlistAtom,
  setWatchlistSharedAtom,
  setWatchlistSortAtom,
  type SortDir,
  type SortKey,
  type WatchlistList,
  type WatchlistSection,
} from "@/store/watchlistStore";
import {
  hydrateWatchlistDisplayAtom,
  watchlistDisplayAtom,
  type WatchlistColumn,
  type WatchlistDisplaySettings,
  type WatchlistGroupBy,
} from "@/store/watchlistDisplay";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { getMarketDataState, quotesAtom } from "@/store/marketDataStore";
import { useQuote } from "@/hooks/useQuote";
import {
  drawingLayoutIdAtom,
  setActiveToolAtom,
  setDrawingLayoutContextAtom,
  setEditingDrawingAtom,
  setEditingIndicatorAtom,
  setSymbolAtom,
  setTimeframeAtom,
  symbolAtom,
  timeframeAtom,
} from "@/store/chartStore";
import {
  chartPanesAtom,
  chartSymbolDropPreviewAtom,
  dropSymbolOnChartPaneAtom,
} from "@/store/replayLayoutStore";
import { getAlertState } from "@/store/alertStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { logAtom, setAlertCenterAtom } from "@/store/uiStore";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import {
  normalizeAlertSymbol,
  resolveObservedSymbol,
} from "@/services/alertSymbols";
import { Dropdown } from "@/components/ui/Dropdown";
import { fmtPrice } from "@/utils/format";
import { cn } from "@/utils/cn";
import { SymbolLogo } from "./SymbolLogo";
import {
  PlatformContentDialog,
  usePlatformDialog,
} from "@/components/ui/PlatformDialog";
import {
  WatchlistContextMenu,
  type WatchlistMenuState,
} from "./WatchlistContextMenu";
import {
  sortByQuoteSortOrder,
  sortWatchlistSymbols,
  watchlistQuoteSortOrder,
  type SortableWatchlistSymbol,
} from "@/store/watchlistSort";
import {
  resolveDisplayedSymbolDropTarget,
  type SymbolDropEdge,
} from "@/store/watchlistLayout";
import { catalogResolver, parseWatchlistUpload } from "./watchlistUpload";
import type { AssetClass, MarketQuote } from "@/types";
import { quoteRefreshDelay } from "./quoteRefresh";
import { prefetchChartSelection } from "@/services/market-data/chartHistoryPrefetch";
import { useChartSymbolSwitch } from "@/hooks/useChartSymbolSwitch";

type DisplayRow =
  | { kind: "section"; section: WatchlistSection }
  | { kind: "group"; id: string; label: string }
  | { kind: "symbol"; ticker: string; index: number };

type SectionDropEdge = "before" | "after";
type WatchlistDragKind = "symbol" | "section";
type WatchlistDropTarget =
  | { kind: "chart"; key: string; slot: number }
  | { kind: "unsectioned"; key: string }
  | { kind: "section"; key: string; sectionId: string; edge?: SectionDropEdge }
  | {
      kind: "symbol";
      key: string;
      ticker?: string;
      index: number;
      edge: SymbolDropEdge;
    };
type WatchlistDragBase = {
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
};
type WatchlistDragState = WatchlistDragBase &
  (
    | { kind: "symbol"; ticker: string; label: string }
    | { kind: "section"; sectionId: string; label: string }
  );

/** TradingView "Group by: Symbol type" headers, in its order. */
const ASSET_CLASS_GROUPS: { assetClass: AssetClass; label: string }[] = [
  { assetClass: "stock", label: "Stocks" },
  { assetClass: "index", label: "Indices" },
  { assetClass: "forex", label: "Forex" },
  { assetClass: "crypto", label: "Crypto" },
  { assetClass: "metal", label: "Metals" },
  { assetClass: "commodity", label: "Commodities" },
];

const COLUMN_DEFS: {
  key: WatchlistColumn;
  label: string;
  menuLabel: string;
  sortKey: SortKey;
}[] = [
  { key: "last", label: "Last", menuLabel: "Last", sortKey: "price" },
  { key: "change", label: "Chg", menuLabel: "Change", sortKey: "changeAbs" },
  { key: "changePct", label: "Chg%", menuLabel: "Change %", sortKey: "change" },
];

function tvSign(s: string): string {
  return s.replace("-", "−");
}

function fmtChg(v: number | undefined, prec: number): string {
  if (v === undefined || !Number.isFinite(v)) return "—";
  return tvSign(
    v.toLocaleString("en-US", {
      minimumFractionDigits: prec,
      maximumFractionDigits: prec,
    }),
  );
}

function fmtChgPct(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return "—";
  return tvSign(`${v.toFixed(2)}%`);
}

function changeTone(v: number | undefined): "up" | "down" | undefined {
  if (v === undefined || !Number.isFinite(v) || v === 0) return undefined;
  return v > 0 ? "up" : "down";
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT")
  );
}

/** Uploaded list text mapped onto the MT5 catalog, plus the skipped-symbols warning. */
/**
 * The live order of the whole list for a quote sort (`watchlistQuoteSortOrder`).
 * The derived atom re-sorts on every quote, but the Watchlist re-renders only
 * when the order changes; the mobile list re-sorts on quotes too.
 */
function useQuoteSortOrder(
  symbols: readonly string[],
  sortKey: SortKey,
  sortDir: SortDir,
): string {
  const orderAtom = useMemo(
    () =>
      atom((get) =>
        sortKey === "manual" || sortKey === "symbol"
          ? ""
          : watchlistQuoteSortOrder(symbols, sortKey, sortDir, get(quotesAtom)),
      ),
    [sortDir, sortKey, symbols],
  );
  return useAtomValue(orderAtom);
}

function readWatchlistUpload(fileName: string, text: string) {
  const parsed = parseWatchlistUpload(
    text,
    catalogResolver(getAllMarketSymbols().map((symbol) => symbol.id)),
  );
  const name = fileName.replace(/\.[^.]+$/, "").trim() || "Untitled list";
  const warning = parsed.skipped.length
    ? `Upload list: ${parsed.skipped.length} symbol(s) are not in the MT5 catalog (${parsed.skipped.slice(0, 5).join(", ")}${parsed.skipped.length > 5 ? ", ..." : ""})`
    : null;
  return { name, items: parsed.items, warning };
}

export function Watchlist() {
  const replayActive = Boolean(useReplayClientProjection().snapshot);
  const activeList = useAtomValue(activeWatchlistAtom);
  const activeListId = useAtomValue(activeWatchlistIdAtom);
  const lists = useAtomValue(watchlistListsAtom);
  const symbols = useAtomValue(watchlistSymbolsAtom);
  const catalog = useMarketSymbols();
  const sections = useAtomValue(watchlistSectionsAtom);
  const sortKey = useAtomValue(watchlistSortKeyAtom);
  const sortDir = useAtomValue(watchlistSortDirAtom);
  const display = useAtomValue(watchlistDisplayAtom);
  const setDisplay = useSetAtom(watchlistDisplayAtom);
  const hydrateDisplay = useSetAtom(hydrateWatchlistDisplayAtom);

  const add = useSetAtom(addWatchlistSymbolAtom);
  const remove = useSetAtom(removeWatchlistSymbolAtom);
  const setSort = useSetAtom(setWatchlistSortAtom);
  const renameWatchlist = useSetAtom(renameWatchlistAtom);
  const createWatchlist = useSetAtom(createWatchlistAtom);
  const copyWatchlist = useSetAtom(copyWatchlistAtom);
  const importWatchlist = useSetAtom(importWatchlistAtom);
  const setShared = useSetAtom(setWatchlistSharedAtom);
  const setActiveWatchlist = useSetAtom(setActiveWatchlistAtom);
  const removeWatchlist = useSetAtom(removeWatchlistAtom);
  const clearWatchlist = useSetAtom(clearWatchlistAtom);
  const addSection = useSetAtom(addWatchlistSectionAtom);
  const renameSection = useSetAtom(renameWatchlistSectionAtom);
  const removeSection = useSetAtom(removeWatchlistSectionAtom);
  const moveSection = useSetAtom(moveWatchlistSectionAtom);
  const moveSymbol = useSetAtom(moveWatchlistSymbolAtom);
  const panes = useAtomValue(chartPanesAtom);
  const activeTimeframe = useAtomValue(timeframeAtom);
  const drawingLayoutId = useAtomValue(drawingLayoutIdAtom);
  const dropSymbolOnChartPane = useSetAtom(dropSymbolOnChartPaneAtom);
  const setChartDropPreview = useSetAtom(chartSymbolDropPreviewAtom);

  const activeSymbol = useAtomValue(symbolAtom);
  const setSymbol = useSetAtom(setSymbolAtom);
  const setTimeframe = useSetAtom(setTimeframeAtom);
  const setActiveTool = useSetAtom(setActiveToolAtom);
  const setEditingDrawing = useSetAtom(setEditingDrawingAtom);
  const setEditingIndicator = useSetAtom(setEditingIndicatorAtom);
  const setDrawingContext = useSetAtom(setDrawingLayoutContextAtom);
  const setAlertCenter = useSetAtom(setAlertCenterAtom);

  const { requestPrompt, requestConfirm, dialog } = usePlatformDialog();
  const [addSymbolOpen, setAddSymbolOpen] = useState(false);
  const [openListOpen, setOpenListOpen] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState("");
  const skipSectionBlurRef = useRef(false);
  const [dragState, setDragState] = useState<WatchlistDragState | null>(null);
  const [dropTarget, setDropTarget] = useState<WatchlistDropTarget | null>(null);
  const watchlistBodyRef = useRef<HTMLDivElement>(null);
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const dragFrameRef = useRef<number | null>(null);
  const dragGhostPointRef = useRef<{ x: number; y: number } | null>(null);
  const dragStateRef = useRef<WatchlistDragState | null>(null);
  const dropTargetRef = useRef<WatchlistDropTarget | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    hydrateDisplay();
  }, [hydrateDisplay]);

  const groupBy: WatchlistGroupBy = display.groupBy;
  const showSections = groupBy === "sections";

  const quoteSortOrder = useQuoteSortOrder(symbols, sortKey, sortDir);
  const displayRows = useMemo<DisplayRow[]>(() => {
    const sorted = (entries: SortableWatchlistSymbol[]) =>
      quoteSortOrder
        ? sortByQuoteSortOrder(entries, quoteSortOrder)
        : sortWatchlistSymbols(entries, sortKey, sortDir, {});
    const all = symbols.map((ticker, index) => ({ ticker, index }));

    if (groupBy === "type") {
      const rows: DisplayRow[] = [];
      const byClass = new Map<string, SortableWatchlistSymbol[]>();
      for (const entry of all) {
        const assetClass = findMarketSymbol(catalog, entry.ticker)?.assetClass ?? "other";
        byClass.set(assetClass, [...(byClass.get(assetClass) ?? []), entry]);
      }
      const known = ASSET_CLASS_GROUPS.map((group) => group.assetClass as string);
      const groups = [
        ...ASSET_CLASS_GROUPS,
        ...[...byClass.keys()]
          .filter((key) => !known.includes(key))
          .map((key) => ({ assetClass: key, label: "Other" })),
      ];
      for (const group of groups) {
        const entries = byClass.get(group.assetClass);
        if (!entries?.length) continue;
        rows.push({ kind: "group", id: `type:${group.assetClass}`, label: group.label });
        for (const entry of sorted(entries)) {
          rows.push({ kind: "symbol", ticker: entry.ticker, index: entry.index });
        }
      }
      return rows;
    }

    if (!showSections || !sections.length) {
      return sorted(all).map(({ ticker, index }) => ({ kind: "symbol", ticker, index }));
    }

    const rows: DisplayRow[] = [];
    const sortedSections = [...sections].sort((a, b) => a.index - b.index);
    const pushSymbols = (from: number, to: number) => {
      const end = Math.min(to, symbols.length);
      for (const entry of sorted(all.slice(from, end))) {
        rows.push({ kind: "symbol", ticker: entry.ticker, index: entry.index });
      }
    };
    let cursor = 0;
    for (const section of sortedSections) {
      pushSymbols(cursor, section.index);
      rows.push({ kind: "section", section });
      cursor = Math.max(cursor, section.index);
    }
    pushSymbols(cursor, symbols.length);
    return rows;
  }, [catalog, groupBy, quoteSortOrder, sections, showSections, sortDir, sortKey, symbols]);

  const displayedSymbolOrder = useMemo(
    () =>
      displayRows.flatMap((row) => (row.kind === "symbol" ? [row.ticker] : [])),
    [displayRows],
  );

  // ------------------------------------------------------------ list actions
  const promptRename = useCallback(() => {
    void requestPrompt({
      title: "Rename",
      label: "List name",
      defaultValue: activeList.name,
    }).then((value) => {
      if (value == null) return;
      renameWatchlist(value);
    });
  }, [activeList.name, renameWatchlist, requestPrompt]);

  const openCreateWatchlistDialog = useCallback(() => {
    void requestPrompt({
      title: "Create new list",
      label: "List name",
      defaultValue: "Untitled list",
    }).then((value) => {
      if (value == null) return;
      createWatchlist(value.trim() || "Untitled list");
    });
  }, [createWatchlist, requestPrompt]);

  const promptCopy = useCallback(() => {
    void requestPrompt({
      title: "Make a copy",
      label: "List name",
      defaultValue: `${activeList.name} copy`,
    }).then((value) => {
      if (value == null) return;
      copyWatchlist(value);
    });
  }, [activeList.name, copyWatchlist, requestPrompt]);

  const confirmClear = useCallback(() => {
    void requestConfirm({
      title: "Clear list",
      description: `Remove all symbols and sections from "${activeList.name}"?`,
      confirmLabel: "Clear",
      tone: "danger",
    }).then((ok) => {
      if (ok) clearWatchlist();
    });
  }, [activeList.name, clearWatchlist, requestConfirm]);

  const addSectionAt = useCallback(
    (index: number) => {
      addSection({ title: `SECTION ${sections.length + 1}`, index });
      if (!showSections) setDisplay({ groupBy: "sections" });
    },
    [addSection, sections.length, setDisplay, showSections],
  );

  const log = useSetAtom(logAtom);
  const onUploadFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const upload = readWatchlistUpload(file.name, text);
        importWatchlist({ name: upload.name, items: upload.items });
        if (upload.warning !== null) log("warn", upload.warning);
      } catch (error) {
        reportFrontendError(error, {
          title: "Upload list failed",
          logPrefix: "Watchlist upload failed",
        });
      }
    },
    [importWatchlist, log],
  );

  // Shift+W opens the list picker, as on TradingView.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyW" ||
        !event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      setOpenListOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ------------------------------------------------------------ rows
  // Read a row's chart window ahead of the click (hover, press, arrow keys).
  // Reads the chart selection through a ref so the memoized rows keep one
  // hover handler across symbol switches.
  const chartSelectionRef = useRef({ symbol: activeSymbol, timeframe: activeTimeframe });
  useEffect(() => {
    chartSelectionRef.current = { symbol: activeSymbol, timeframe: activeTimeframe };
  }, [activeSymbol, activeTimeframe]);

  // The picked row is highlighted while the chart prepares it (useChartSymbolSwitch).
  const { switchSymbol, pendingSymbol } = useChartSymbolSwitch();
  const highlightedSymbol = pendingSymbol ?? activeSymbol;

  const onRowClick = useCallback(
    (ticker: string) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      const meta = getMarketSymbol(ticker);
      if (!meta) {
        log("warn", `${ticker} is not available in the MT5 catalog`);
        return;
      }
      switchSymbol(meta.id);
    },
    [log, switchSymbol],
  );
  const onRemove = useCallback((ticker: string) => remove(ticker), [remove]);
  const prefetchRow = useCallback((ticker: string) => {
    const meta = getMarketSymbol(ticker);
    const selection = chartSelectionRef.current;
    if (meta && meta.id !== selection.symbol) prefetchChartSelection(meta.id, selection.timeframe);
  }, []);
  const rowPrefetchTimerRef = useRef<number | null>(null);
  const onRowHover = useCallback(
    (ticker: string | null) => {
      if (rowPrefetchTimerRef.current !== null) window.clearTimeout(rowPrefetchTimerRef.current);
      rowPrefetchTimerRef.current = ticker === null
        ? null
        : window.setTimeout(() => {
          rowPrefetchTimerRef.current = null;
          prefetchRow(ticker);
        }, ROW_PREFETCH_HOVER_MS);
    },
    [prefetchRow],
  );
  useEffect(() => () => {
    if (rowPrefetchTimerRef.current !== null) window.clearTimeout(rowPrefetchTimerRef.current);
  }, []);

  /** Up/Down walk the visible rows and load the symbol; Delete removes it. */
  const onBodyKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (isTypingTarget(event.target)) return;
      const visible = displayRows
        .filter((row): row is Extract<DisplayRow, { kind: "symbol" }> => row.kind === "symbol")
        .map((row) => row.ticker);
      if (!visible.length) return;
      const current = visible.indexOf(highlightedSymbol);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          current < 0
            ? (step > 0 ? 0 : visible.length - 1)
            : Math.min(visible.length - 1, Math.max(0, current + step));
        const next = visible[nextIndex];
        if (next && next !== highlightedSymbol) onRowClick(next);
        // A held arrow key walks on: the row after this one is read ahead.
        const following = visible[nextIndex + step];
        if (following) prefetchRow(following);
      } else if (event.key === "Delete" && current >= 0) {
        event.preventDefault();
        onRemove(visible[current]);
      }
    },
    [displayRows, highlightedSymbol, onRemove, onRowClick, prefetchRow],
  );

  const beginSectionRename = useCallback((section: WatchlistSection) => {
    setSectionDraft(section.title);
    setEditingSectionId(section.id);
  }, []);

  const commitSectionRename = useCallback(() => {
    if (!editingSectionId) return;
    renameSection(editingSectionId, sectionDraft);
    setEditingSectionId(null);
  }, [editingSectionId, renameSection, sectionDraft]);

  const cancelSectionRename = useCallback(() => {
    skipSectionBlurRef.current = true;
    setEditingSectionId(null);
    setSectionDraft("");
  }, []);

  // ------------------------------------------------------------ drag & drop
  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  useEffect(() => {
    dropTargetRef.current = dropTarget;
  }, [dropTarget]);

  const resolvePointerDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      dragKind: WatchlistDragKind,
    ): WatchlistDropTarget | null => {
      const elements = document
        .elementsFromPoint(clientX, clientY)
        .filter((element): element is HTMLElement => element instanceof HTMLElement);

      const closest = <T extends HTMLElement>(selector: string): T | null => {
        for (const element of elements) {
          const match = element.closest<T>(selector);
          if (match) return match;
        }
        return null;
      };

      if (dragKind === "symbol") {
        const chart = closest<HTMLElement>("[data-chart-slot]");
        const slot = Number(chart?.dataset.chartSlot);
        if (chart && Number.isInteger(slot)) {
          return { kind: "chart", key: `chart-${slot}`, slot };
        }
      }

      const unsectioned = closest<HTMLElement>("[data-watchlist-drop='unsectioned']");
      if (unsectioned) {
        return { kind: "unsectioned", key: "unsectioned-start" };
      }

      const section = closest<HTMLElement>("[data-watchlist-section-id]");
      if (section?.dataset.watchlistSectionId) {
        const sectionId = section.dataset.watchlistSectionId;
        const activeDrag = dragStateRef.current;
        if (
          dragKind === "section" &&
          activeDrag?.kind === "section" &&
          activeDrag.sectionId === sectionId
        ) {
          return null;
        }
        const sectionRect = section.getBoundingClientRect();
        const edge =
          dragKind === "section"
            ? clientY > sectionRect.top + sectionRect.height / 2
              ? "after"
              : "before"
            : undefined;
        return {
          kind: "section",
          key: `section-${sectionId}${edge ? `-${edge}` : ""}`,
          sectionId,
          edge,
        };
      }

      const symbol = closest<HTMLElement>("[data-watchlist-symbol-index]");
      if (symbol?.dataset.watchlistSymbolIndex) {
        const ticker = symbol.dataset.watchlistSymbol;
        if (!ticker) return null;
        const rect = symbol.getBoundingClientRect();
        const after = clientY > rect.top + rect.height / 2;
        const resolved = resolveDisplayedSymbolDropTarget(
          ticker,
          after,
          displayedSymbolOrder,
        );
        if (!resolved) return null;
        return {
          kind: "symbol",
          key: `symbol-${ticker}-${after ? "after" : "before"}`,
          ...resolved,
        };
      }

      const body = watchlistBodyRef.current;
      if (!body) return null;

      const bodyRect = body.getBoundingClientRect();
      const insideBody =
        clientX >= bodyRect.left &&
        clientX <= bodyRect.right &&
        clientY >= bodyRect.top &&
        clientY <= bodyRect.bottom;
      if (!insideBody) return null;

      const sectionRows = Array.from(
        body.querySelectorAll<HTMLElement>("[data-watchlist-section-id]"),
      );
      let activeSectionId: string | null = null;
      for (const sectionRow of sectionRows) {
        const rect = sectionRow.getBoundingClientRect();
        if (clientY < rect.top) break;
        activeSectionId = sectionRow.dataset.watchlistSectionId ?? null;
      }

      if (activeSectionId) {
        if (dragKind === "section") {
          return {
            kind: "symbol",
            key: `symbol-end-${symbols.length}`,
            index: symbols.length,
            edge: "after",
          };
        }
        return {
          kind: "section",
          key: `section-${activeSectionId}`,
          sectionId: activeSectionId,
        };
      }

      return null;
    },
    [displayedSymbolOrder, symbols.length],
  );

  const applyPointerDrop = useCallback(
    (state: WatchlistDragState, target: WatchlistDropTarget | null) => {
      if (!target) return;
      if (target.kind === "chart") {
        if (state.kind !== "symbol") return;
        const pane = panes.find((candidate) => candidate.slot === target.slot);
        if (!pane) return;
        const timeframe = pane.initialized
          ? pane.timeframe
          : activeTimeframe;
        setActiveTool("crosshair");
        setEditingDrawing(null);
        setEditingIndicator(null);
        setDrawingContext({ layoutId: drawingLayoutId, chartId: pane.id });
        dropSymbolOnChartPane({
          slot: target.slot,
          selection: { symbol: state.ticker, timeframe },
        });
        setSymbol(state.ticker);
        setTimeframe(timeframe);
        return;
      }
      if (state.kind === "section") {
        if (target.kind === "unsectioned") {
          moveSection({
            sectionId: state.sectionId,
            target: { kind: "start" },
            displayedOrder: displayedSymbolOrder,
          });
          return;
        }
        if (target.kind === "section") {
          moveSection({
            sectionId: state.sectionId,
            target: {
              kind: "section",
              sectionId: target.sectionId,
              edge: target.edge ?? "after",
            },
            displayedOrder: displayedSymbolOrder,
          });
          return;
        }
        moveSection({
          sectionId: state.sectionId,
          target: { kind: "symbol-boundary", index: target.index },
          displayedOrder: displayedSymbolOrder,
        });
        return;
      }

      if (target.kind === "unsectioned") {
        moveSymbol({
          ticker: state.ticker,
          index: 0,
          mode: "before-section",
          displayedOrder: displayedSymbolOrder,
          unsectionedStart: true,
        });
        return;
      }
      if (target.kind === "section") {
        moveSymbol({
          ticker: state.ticker,
          index: 0,
          mode: "inside-section",
          displayedOrder: displayedSymbolOrder,
          targetSectionId: target.sectionId,
        });
        return;
      }
      if (!target.ticker) return;
      moveSymbol({
        ticker: state.ticker,
        targetTicker: target.ticker,
        edge: target.edge,
        displayedOrder: displayedSymbolOrder,
      });
    },
    [
      activeTimeframe,
      displayedSymbolOrder,
      drawingLayoutId,
      dropSymbolOnChartPane,
      moveSection,
      moveSymbol,
      panes,
      setActiveTool,
      setDrawingContext,
      setEditingDrawing,
      setEditingIndicator,
      setSymbol,
      setTimeframe,
    ],
  );

  const updateDropTarget = useCallback((target: WatchlistDropTarget | null) => {
    if (dropTargetRef.current?.key === target?.key) return;
    dropTargetRef.current = target;
    setDropTarget(target);
    const drag = dragStateRef.current;
    setChartDropPreview(
      target?.kind === "chart" && drag?.kind === "symbol"
        ? { slot: target.slot, symbol: drag.ticker }
        : null,
    );
  }, [setChartDropPreview]);

  const moveDragGhost = useCallback((x: number, y: number) => {
    dragGhostPointRef.current = { x, y };
    if (dragFrameRef.current !== null) return;

    dragFrameRef.current = window.requestAnimationFrame(() => {
      dragFrameRef.current = null;
      const point = dragGhostPointRef.current;
      const ghost = dragGhostRef.current;
      if (!point || !ghost) return;
      ghost.style.transform = `translate3d(${point.x + 12}px, ${point.y + 12}px, 0)`;
    });
  }, []);

  const cancelDragGhostFrame = useCallback(() => {
    if (dragFrameRef.current === null) return;
    window.cancelAnimationFrame(dragFrameRef.current);
    dragFrameRef.current = null;
  }, []);

  useEffect(
    () => () => {
      cancelDragGhostFrame();
      setChartDropPreview(null);
    },
    [cancelDragGhostFrame, setChartDropPreview],
  );

  useEffect(() => {
    if (!dragState) return;

    const onPointerMove = (event: PointerEvent) => {
      const prev = dragStateRef.current;
      if (!prev) return;

      const dx = event.clientX - prev.startX;
      const dy = event.clientY - prev.startY;
      const active = prev.active || Math.hypot(dx, dy) > 5;
      const next = { ...prev, x: event.clientX, y: event.clientY, active };

      dragStateRef.current = next;
      if (active !== prev.active) {
        setDragState(next);
      }

      if (active) {
        event.preventDefault();
        moveDragGhost(event.clientX, event.clientY);
        updateDropTarget(
          resolvePointerDropTarget(event.clientX, event.clientY, next.kind),
        );
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const state = dragStateRef.current;
      if (state?.active) {
        suppressNextClickRef.current = true;
        const finalTarget =
          resolvePointerDropTarget(event.clientX, event.clientY, state.kind) ??
          dropTargetRef.current;
        applyPointerDrop(state, finalTarget);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }
      dragStateRef.current = null;
      cancelDragGhostFrame();
      dragGhostPointRef.current = null;
      setDragState(null);
      updateDropTarget(null);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp, { once: true });
    window.addEventListener("pointercancel", onPointerUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [
    applyPointerDrop,
    cancelDragGhostFrame,
    dragState,
    moveDragGhost,
    resolvePointerDropTarget,
    updateDropTarget,
  ]);

  const startSymbolDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, ticker: string) => {
      if (e.button !== 0) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        target.closest("[data-watchlist-no-drag]")
      ) {
        return;
      }
      const next = {
        kind: "symbol" as const,
        ticker,
        label: displaySymbol(ticker),
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
      };
      dragStateRef.current = next;
      setDragState(next);
    },
    [],
  );

  const startSectionDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, section: WatchlistSection) => {
      if (e.button !== 0) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        target.closest("[data-watchlist-no-drag]")
      ) {
        return;
      }
      const next = {
        kind: "section" as const,
        sectionId: section.id,
        label: section.title,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
      };
      dragStateRef.current = next;
      setDragState(next);
    },
    [],
  );

  const consumeSuppressedClick = useCallback(() => {
    if (!suppressNextClickRef.current) return false;
    suppressNextClickRef.current = false;
    return true;
  }, []);

  // ------------------------------------------------------------ context menu
  const [menu, setMenu] = useState<WatchlistMenuState | null>(null);
  const onRowContext = useCallback((e: React.MouseEvent, ticker: string) => {
    e.preventDefault();
    setMenu({ ticker, x: e.clientX, y: e.clientY });
  }, []);

  const onCreateAlert = useCallback(
    (ticker: string) => {
      if (replayActive) return;
      const store = getAlertState();
      const normalizedTicker = normalizeAlertSymbol(ticker);
      const quotes = getMarketDataState().quotes;
      const observedSymbol = resolveObservedSymbol(
        normalizedTicker,
        Object.keys(quotes),
      );
      const quote = observedSymbol ? quotes[observedSymbol] : undefined;
      const price = quote?.last ?? 0;
      if (!Number.isFinite(price) || price <= 0) {
        reportFrontendError(
          new Error(`No live MT5 price is available for ${normalizedTicker}.`),
          {
            title: "Alert not created",
            logPrefix: "Watchlist alert creation skipped",
          },
        );
        return;
      }
      try {
        store.createAlert({
          symbol: normalizedTicker,
          condition: "crossUp",
          price,
        });
        setAlertCenter(true);
      } catch (error) {
        reportFrontendError(error, {
          title: "Alert not created",
          logPrefix: "Watchlist alert validation failed",
        });
      }
    },
    [replayActive, setAlertCenter],
  );

  // ------------------------------------------------------------ render
  const visibleColumns = COLUMN_DEFS.filter((column) => display.columns[column.key]);

  const renderRows = () => {
    let hidden = false;
    return displayRows.map((row) => {
      if (row.kind === "group") {
        hidden = !!collapsedGroups[row.id];
        return (
          <GroupRow
            key={row.id}
            label={row.label}
            collapsed={hidden}
            onToggle={() =>
              setCollapsedGroups((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
            }
          />
        );
      }
      if (row.kind === "section") {
        hidden = !!collapsedGroups[row.section.id];
        const sectionDropPlacement =
          dropTarget?.kind === "section" &&
          dropTarget.sectionId === row.section.id
            ? dragState?.kind === "section"
              ? (dropTarget.edge ?? "after")
              : "inside"
            : null;
        return (
          <SectionRow
            key={`section-${row.section.id}`}
            section={row.section}
            collapsed={hidden}
            onToggle={() =>
              setCollapsedGroups((prev) => ({
                ...prev,
                [row.section.id]: !prev[row.section.id],
              }))
            }
            editing={editingSectionId === row.section.id}
            draft={sectionDraft}
            dragging={
              dragState?.active === true &&
              dragState.kind === "section" &&
              dragState.sectionId === row.section.id
            }
            dropPlacement={sectionDropPlacement}
            onDraftChange={setSectionDraft}
            onStartRename={() => beginSectionRename(row.section)}
            onCommitRename={commitSectionRename}
            onCancelRename={cancelSectionRename}
            shouldSkipBlur={() => {
              if (!skipSectionBlurRef.current) return false;
              skipSectionBlurRef.current = false;
              return true;
            }}
            onRemove={() => removeSection(row.section.id)}
            onPointerDown={(e) => startSectionDrag(e, row.section)}
            consumeSuppressedClick={consumeSuppressedClick}
          />
        );
      }

      if (hidden) return null;
      return (
        <WatchRow
          key={row.ticker}
          ticker={row.ticker}
          active={row.ticker === highlightedSymbol}
          display={display}
          onSelect={onRowClick}
          onRemove={onRemove}
          onContextMenu={onRowContext}
          dragging={
            dragState?.active === true &&
            dragState.kind === "symbol" &&
            dragState.ticker === row.ticker
          }
          dropEdge={
            dropTarget?.kind === "symbol" &&
            dropTarget.key.startsWith(`symbol-${row.ticker}-`)
              ? dropTarget.edge
              : null
          }
          index={row.index}
          onPointerDown={(e) => {
            if (e.button === 0) prefetchRow(row.ticker);
            startSymbolDrag(e, row.ticker);
          }}
          onHover={onRowHover}
        />
      );
    });
  };

  return (
    <div className="wl-root">
      <div className="wl-header">
        <WatchlistTitleMenu
          name={activeList.name}
          shared={activeList.shared}
          symbolCount={symbols.length}
          onToggleShared={() => setShared()}
          onCopy={promptCopy}
          onRename={promptRename}
          onAddSection={() => {
            const activeIndex = symbols.indexOf(activeSymbol);
            addSectionAt(activeIndex >= 0 ? activeIndex : symbols.length);
          }}
          onClear={confirmClear}
          onCreate={openCreateWatchlistDialog}
          onUpload={() => uploadInputRef.current?.click()}
          onOpenList={() => setOpenListOpen(true)}
        />
        <div className="wl-header-actions">
          <button
            type="button"
            className="wl-header-button focus-ring"
            aria-label="Add symbol"
            title="Add symbol"
            onClick={() => setAddSymbolOpen(true)}
          >
            <Plus size={18} strokeWidth={1.6} />
          </button>
          <WatchlistSettingsMenu display={display} onChange={setDisplay} />
        </div>
      </div>

      <div
        className={cn("wl-columns", dragState?.active && "bg-terminal-panel")}
        data-watchlist-drop="unsectioned"
      >
        <div className="wl-cell wl-col-symbol">
          <HeaderLabel
            label="Symbol"
            k="symbol"
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={setSort}
          />
        </div>
        {visibleColumns.map((column) => (
          <div key={column.key} className={`wl-cell wl-col-${column.key}`}>
            <HeaderLabel
              label={column.label}
              k={column.sortKey}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={setSort}
            />
          </div>
        ))}
      </div>

      <div
        ref={watchlistBodyRef}
        className="wl-body focus-visible:outline-none"
        tabIndex={0}
        role="list"
        aria-label={`${activeList.name} symbols`}
        onKeyDown={onBodyKeyDown}
      >
        {dragState?.active && showSections && sections.length > 0 && (
          <div
            className="relative h-3"
            data-watchlist-drop="unsectioned"
            aria-label="Drop outside sections"
          >
            {dropTarget?.key === "unsectioned-start" && (
              <span className="wl-drop-line top-1/2 -translate-y-1/2" />
            )}
          </div>
        )}
        {renderRows()}
        {symbols.length === 0 && (
          <div className="wl-empty">
            <div className="wl-empty-title">Your watchlist is empty</div>
            <div className="wl-empty-text">
              Add symbols to follow their last price and daily change.
            </div>
            <div className="pt-2">
              <button
                type="button"
                className="tv-button tv-button-secondary"
                onClick={() => setAddSymbolOpen(true)}
              >
                <Plus size={18} /> Add to watchlist
              </button>
            </div>
          </div>
        )}
      </div>

      {dragState?.active && (
        <div
          ref={dragGhostRef}
          className="pointer-events-none fixed left-0 top-0 z-9999 rounded-md bg-terminal-raised px-2.5 py-1.5 text-[13px] text-ink shadow-terminal will-change-transform"
          style={{
            transform: `translate3d(${dragState.x + 12}px, ${dragState.y + 12}px, 0)`,
          }}
        >
          {dragState.label}
        </div>
      )}

      {menu && (
        <WatchlistContextMenu
          state={menu}
          onClose={() => setMenu(null)}
          onRemove={onRemove}
          onCreateAlert={onCreateAlert}
          onAddSection={(ticker) => {
            const index = symbols.indexOf(ticker);
            addSectionAt(index >= 0 ? index : symbols.length);
          }}
          onAddSymbol={() => setAddSymbolOpen(true)}
          disableAlertCreation={replayActive}
        />
      )}
      {addSymbolOpen &&
        createPortal(
          <SymbolSearchDialog
            title="Add symbol"
            exclude={symbols}
            onSelect={(id) => {
              add(id);
              setAddSymbolOpen(false);
            }}
            onClose={() => setAddSymbolOpen(false)}
          />,
          document.body,
        )}
      <OpenListDialog
        open={openListOpen}
        lists={lists}
        activeId={activeListId}
        onClose={() => setOpenListOpen(false)}
        onSelect={(id) => {
          setActiveWatchlist(id);
          setOpenListOpen(false);
        }}
        onRemove={(list) => {
          void requestConfirm({
            title: "Delete list",
            description: `Delete "${list.name}"? This cannot be undone.`,
            confirmLabel: "Delete",
            tone: "danger",
          }).then((ok) => {
            if (ok) removeWatchlist(list.id);
          });
        }}
        onCreate={() => {
          setOpenListOpen(false);
          openCreateWatchlistDialog();
        }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept=".txt,.csv,text/plain,text/csv"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onUploadFile(file);
        }}
      />
      {dialog}
    </div>
  );
}

// ---------------------------------------------------------------- header

function MenuIcon({ children }: { children: React.ReactNode }) {
  return <span className="tv-menu-icon">{children}</span>;
}

function WatchlistTitleMenu({
  name,
  shared,
  symbolCount,
  onToggleShared,
  onCopy,
  onRename,
  onAddSection,
  onClear,
  onCreate,
  onUpload,
  onOpenList,
}: {
  name: string;
  shared: boolean;
  symbolCount: number;
  onToggleShared: () => void;
  onCopy: () => void;
  onRename: () => void;
  onAddSection: () => void;
  onClear: () => void;
  onCreate: () => void;
  onUpload: () => void;
  onOpenList: () => void;
}) {
  const run = (close: () => void, action: () => void) => () => {
    close();
    action();
  };
  return (
    <Dropdown
      width={240}
      trigger={(open) => (
        <button
          type="button"
          className="wl-title focus-ring"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={name}
          title="Watchlists"
        >
          <span className="wl-title-text">{name}</span>
          <svg className="wl-title-caret" width="8" height="4" viewBox="0 0 8 4" aria-hidden="true">
            <path d="M0 0l4 4 4-4" fill="currentColor" />
          </svg>
        </button>
      )}
    >
      {(close) => (
        <div role="menu" aria-label="Watchlist menu">
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={shared}
            aria-label="Share list"
            className="tv-menu-item"
            onClick={onToggleShared}
          >
            <span className="pl-1">Share list</span>
            <span className="wl-menu-switch" data-checked={shared} aria-hidden="true" />
          </button>
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onCopy)}>
            <MenuIcon><Copy size={18} /></MenuIcon>
            Make a copy…
          </button>
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onRename)}>
            <MenuIcon><Pencil size={18} /></MenuIcon>
            Rename
          </button>
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onAddSection)}>
            <MenuIcon><List size={18} /></MenuIcon>
            Add section
          </button>
          <button
            type="button"
            role="menuitem"
            className="tv-menu-item"
            disabled={symbolCount === 0}
            onClick={run(close, onClear)}
          >
            <MenuIcon><Eraser size={18} /></MenuIcon>
            Clear list
          </button>
          <div className="tv-menu-separator" />
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onCreate)}>
            <MenuIcon><FolderPlus size={18} /></MenuIcon>
            Create new list…
          </button>
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onUpload)}>
            <MenuIcon><Upload size={18} /></MenuIcon>
            Upload list…
          </button>
          <div className="tv-menu-separator" />
          <button type="button" role="menuitem" className="tv-menu-item" onClick={run(close, onOpenList)}>
            <MenuIcon><FolderOpen size={18} /></MenuIcon>
            Open list…
            <span className="tv-menu-shortcut">Shift + W</span>
          </button>
        </div>
      )}
    </Dropdown>
  );
}

function WatchlistSettingsMenu({
  display,
  onChange,
}: {
  display: WatchlistDisplaySettings;
  onChange: (patch: Partial<WatchlistDisplaySettings>) => void;
}) {
  const groups: { key: WatchlistGroupBy; label: string }[] = [
    { key: "none", label: "No group" },
    { key: "sections", label: "Custom sections" },
    { key: "type", label: "Symbol type" },
  ];
  return (
    <Dropdown
      align="right"
      width={222}
      trigger={(open) => (
        <button
          type="button"
          className="wl-header-button focus-ring"
          aria-label="Watchlist settings"
          aria-haspopup="menu"
          aria-expanded={open}
          title="More"
        >
          <MoreHorizontal size={22} />
        </button>
      )}
    >
      {() => (
        <div role="menu" aria-label="Watchlist settings">
          <div className="tv-menu-section uppercase">Group by</div>
          {groups.map((group) => (
            <button
              key={group.key}
              type="button"
              role="menuitemradio"
              aria-checked={display.groupBy === group.key}
              className={cn(
                "tv-menu-item",
                display.groupBy === group.key && "wl-menu-item-selected",
              )}
              onClick={() => onChange({ groupBy: group.key })}
            >
              {group.label}
            </button>
          ))}
          <div className="tv-menu-separator ml-0" />
          <div className="tv-menu-section uppercase">Customize columns</div>
          {COLUMN_DEFS.map((column) => (
            <button
              key={column.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={display.columns[column.key]}
              className="tv-menu-item"
              onClick={() =>
                onChange({
                  columns: {
                    ...display.columns,
                    [column.key]: !display.columns[column.key],
                  },
                })
              }
            >
              <span className="wl-menu-check" data-checked={display.columns[column.key]}>
                {display.columns[column.key] && <Check size={14} strokeWidth={2.4} />}
              </span>
              {column.menuLabel}
            </button>
          ))}
          <div className="tv-menu-separator ml-0" />
          <div className="tv-menu-section uppercase">Symbol display</div>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={display.logo}
            className="tv-menu-item"
            onClick={() => onChange({ logo: !display.logo })}
          >
            <span className="wl-menu-check" data-checked={display.logo}>
              {display.logo && <Check size={14} strokeWidth={2.4} />}
            </span>
            Logo
          </button>
          {(
            [
              { key: "symbol", label: "Symbol" },
              { key: "name", label: "Name" },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={display.symbolText === option.key}
              className="tv-menu-item"
              onClick={() => onChange({ symbolText: option.key })}
            >
              <span className="wl-menu-radio" data-checked={display.symbolText === option.key} />
              {option.label}
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  );
}

function HeaderLabel({
  label,
  k,
  sortKey,
  sortDir,
  onSort,
}: {
  label: string;
  k: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (k: SortKey) => void;
}) {
  const sorted = sortKey === k;
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      className="wl-column-label focus-ring"
      data-sorted={sorted}
      aria-label={
        sorted
          ? `${label}, sorted ${sortDir === "asc" ? "ascending" : "descending"}`
          : `Sort by ${label}`
      }
      title={`Sort by ${label}`}
    >
      {sorted && (
        <span className="wl-sort-arrow" data-dir={sortDir} aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 18 18">
            <path d="M9 4.5v9M5.5 8L9 4.5 12.5 8" fill="none" stroke="currentColor" strokeWidth="1.3" />
          </svg>
        </span>
      )}
      {label}
    </button>
  );
}

// ---------------------------------------------------------------- rows

function GroupRow({
  label,
  collapsed,
  onToggle,
}: {
  label: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="wl-section">
      <div className="wl-section-inner cursor-default" onClick={onToggle}>
        <button
          type="button"
          className="wl-section-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <ChevronDown size={18} />
        </button>
        <span className="wl-section-label">{label}</span>
      </div>
    </div>
  );
}

function SectionRow({
  section,
  collapsed,
  editing,
  draft,
  dragging,
  dropPlacement,
  onToggle,
  onDraftChange,
  onStartRename,
  onCommitRename,
  onCancelRename,
  shouldSkipBlur,
  onRemove,
  onPointerDown,
  consumeSuppressedClick,
}: {
  section: WatchlistSection;
  collapsed: boolean;
  editing: boolean;
  draft: string;
  dragging: boolean;
  dropPlacement: SectionDropEdge | "inside" | null;
  onToggle: () => void;
  onDraftChange: (value: string) => void;
  onStartRename: () => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  shouldSkipBlur: () => boolean;
  onRemove: () => void;
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  consumeSuppressedClick: () => boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) return;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [editing]);

  return (
    <div
      onPointerDown={onPointerDown}
      className="wl-section"
      data-dragging={dragging}
      data-watchlist-section-id={section.id}
    >
      {dropPlacement === "before" && <span className="wl-drop-line -top-px" />}
      <div
        className="wl-section-inner"
        onClick={() => {
          if (consumeSuppressedClick()) return;
          if (!editing) onToggle();
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStartRename();
        }}
        title="Double-click to rename"
      >
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (consumeSuppressedClick()) return;
            onToggle();
          }}
          data-watchlist-no-drag
          className="wl-section-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand section" : "Collapse section"}
        >
          <ChevronDown size={18} />
        </button>
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            data-watchlist-no-drag
            onBlur={() => {
              if (shouldSkipBlur()) return;
              onCommitRename();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCommitRename();
              if (e.key === "Escape") onCancelRename();
            }}
            className="wl-section-input"
            aria-label={`Rename ${section.title}`}
          />
        ) : (
          <span className="wl-section-label">{section.title}</span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          data-watchlist-no-drag
          className="wl-remove"
          aria-label={`Delete ${section.title}`}
          title="Remove section"
        >
          <X size={14} />
        </button>
      </div>
      {(dropPlacement === "after" || dropPlacement === "inside") && (
        <span className="wl-drop-line -bottom-px" />
      )}
    </div>
  );
}

/**
 * How long the pointer rests on a row before its chart window is read ahead.
 * Long enough to skip rows the pointer only crosses, shorter than the usual
 * aim-and-click, so a quick symbol switch paints from the store instead of
 * blanking the chart while the window loads.
 */
const ROW_PREFETCH_HOVER_MS = 80;


interface RowProps {
  ticker: string;
  active: boolean;
  display: WatchlistDisplaySettings;
  onSelect: (t: string) => void;
  onRemove: (t: string) => void;
  onContextMenu: (e: React.MouseEvent, ticker: string) => void;
  dragging: boolean;
  dropEdge: SymbolDropEdge | null;
  index: number;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  /** The pointer rests on (ticker) or left (null) the row: read its chart ahead. */
  onHover: (ticker: string | null) => void;
}

/** How long TradingView keeps a ticked price fully coloured (measured 2026-12-03). */
const TICK_FLASH_MS = 500;
/**
 * Leading + trailing throttle of a row's quote: a new tick shows at most once
 * per `ROW_REFRESH_MS`, but the first price and the daily change filling in
 * show at once (`quoteRefresh.ts`).
 */
function useThrottledQuote(quote: MarketQuote | undefined): MarketQuote | undefined {
  const [shown, setShown] = useState(quote);
  const shownRef = useRef(quote);
  const lastPriceShownAt = useRef<number | null>(null);
  useEffect(() => {
    if (quote === shownRef.current) return;
    const show = () => {
      shownRef.current = quote;
      lastPriceShownAt.current = quote ? Date.now() : null;
      setShown(quote);
    };
    const wait = quoteRefreshDelay(
      shownRef.current,
      quote,
      lastPriceShownAt.current,
      Date.now(),
    );
    if (wait <= 0) {
      show();
      return;
    }
    const timer = window.setTimeout(show, wait);
    return () => window.clearTimeout(timer);
  }, [quote]);
  return shown;
}

/**
 * TradingView's tick feedback on the Last price: on every change the whole
 * price flashes green (up) or red (down) for ~500 ms, then only the trailing
 * characters that changed stay coloured until the next change.
 */
function useChangedDigits(price: number | undefined, text: string) {
  const previous = useRef<{ price?: number; text: string }>({ text: "" });
  const [changed, setChanged] = useState<{
    from: number;
    tone: "up" | "down";
    flash: boolean;
  } | null>(null);
  // Layout effect: the new price must not paint once uncoloured before its flash.
  useLayoutEffect(() => {
    const prev = previous.current;
    previous.current = { price, text };
    if (price === undefined || prev.price === undefined || price === prev.price) return;
    let from = 0;
    while (from < text.length && text[from] === prev.text[from]) from += 1;
    setChanged({ from, tone: price > prev.price ? "up" : "down", flash: true });
    const timer = window.setTimeout(
      () => setChanged((current) => (current ? { ...current, flash: false } : current)),
      TICK_FLASH_MS,
    );
    return () => window.clearTimeout(timer);
  }, [price, text]);
  return changed;
}

const WatchRow = memo(function WatchRow({
  ticker,
  active,
  display,
  onSelect,
  onRemove,
  onContextMenu,
  dragging,
  dropEdge,
  index,
  onPointerDown,
  onHover,
}: RowProps) {
  const quote = useThrottledQuote(useQuote(ticker));
  const catalog = useMarketSymbols();
  const meta = findMarketSymbol(catalog, ticker);
  const shown = displaySymbolIn(catalog, ticker);
  const prec = meta?.pricePrecision ?? 2;
  const pip = meta?.assetClass === "forex" || meta?.assetClass === "metal";
  const priceText =
    quote?.last !== undefined && Number.isFinite(quote.last)
      ? fmtPrice(quote.last, prec)
      : "";
  const changed = useChangedDigits(quote?.last, priceText);
  const tone = changeTone(quote?.change);
  const label =
    display.symbolText === "name" && meta?.name ? meta.name : shown;

  const renderPrice = () => {
    if (!priceText) return "—";
    const pipStart = pip && prec >= 1 ? priceText.length - 1 : priceText.length;
    const from =
      changed && !changed.flash
        ? Math.min(changed.from, priceText.length)
        : priceText.length;
    const segment = (start: number, end: number) => {
      if (start >= end) return null;
      const plainEnd = Math.min(Math.max(from, start), end);
      return (
        <>
          {priceText.slice(start, plainEnd)}
          {plainEnd < end && (
            <span className="wl-price-tick" data-tone={changed?.tone}>
              {priceText.slice(plainEnd, end)}
            </span>
          )}
        </>
      );
    };
    return (
      <>
        {segment(0, pipStart)}
        {pipStart < priceText.length && (
          <sup className="wl-pip">{segment(pipStart, priceText.length)}</sup>
        )}
      </>
    );
  };

  return (
    <div
      onClick={() => onSelect(ticker)}
      onContextMenu={(e) => onContextMenu(e, ticker)}
      onPointerDown={onPointerDown}
      onPointerEnter={() => onHover(ticker)}
      onPointerLeave={() => onHover(null)}
      className="wl-row"
      role="listitem"
      data-active={active}
      data-dragging={dragging}
      data-watchlist-symbol={ticker}
      data-watchlist-symbol-index={index}
      title={meta?.name ? `${shown} · ${meta.name}` : undefined}
    >
      {dropEdge === "before" && <span className="wl-drop-line -top-px" />}
      {dropEdge === "after" && <span className="wl-drop-line -bottom-px" />}
      <div className="wl-cell wl-col-symbol">
        {display.logo && (
          <span className="wl-symbol-logo">
            <SymbolLogo id={ticker} />
          </span>
        )}
        <span className="wl-symbol-text">{label}</span>
      </div>
      {display.columns.last && (
        <div className="wl-cell wl-col-last">
          <span
            className="wl-value"
            data-tone={changed?.flash ? changed.tone : undefined}
            data-tick-flash={changed?.flash || undefined}
          >
            {renderPrice()}
          </span>
        </div>
      )}
      {display.columns.change && (
        <div className="wl-cell wl-col-change">
          <span className="wl-value" data-tone={tone}>
            {fmtChg(quote?.change, prec)}
          </span>
        </div>
      )}
      {display.columns.changePct && (
        <div className="wl-cell wl-col-changePct">
          <span className="wl-value" data-tone={tone}>
            {fmtChgPct(quote?.changePct)}
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove(ticker);
        }}
        data-watchlist-no-drag
        className="wl-remove"
        title="Remove from watchlist"
        aria-label={`Remove ${ticker}`}
      >
        <X size={14} />
      </button>
    </div>
  );
});

// ---------------------------------------------------------------- open list

function OpenListDialog({
  open,
  lists,
  activeId,
  onClose,
  onSelect,
  onRemove,
  onCreate,
}: {
  open: boolean;
  lists: WatchlistList[];
  activeId: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onRemove: (list: WatchlistList) => void;
  onCreate: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? lists.filter((list) => list.name.toLowerCase().includes(q)) : lists;
  }, [lists, query]);

  return (
    <PlatformContentDialog
      open={open}
      onClose={() => {
        setQuery("");
        onClose();
      }}
      title="Watchlists"
      footer={
        <button type="button" className="tv-button tv-button-secondary focus-ring" onClick={onCreate}>
          <Plus size={18} /> Create new list
        </button>
      }
    >
      <div className="-mx-4 -mt-4 sm:-mx-5 sm:-mt-5">
        <label className="flex h-11 items-center gap-2 border-b border-terminal-border px-5 text-ink-muted">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search lists"
            className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-faint"
          />
        </label>
        <div className="px-0 py-1" role="listbox" aria-label="Watchlists">
          {filtered.map((list) => (
            <div
              key={list.id}
              role="option"
              aria-selected={list.id === activeId}
              className="group flex h-10 cursor-pointer items-center gap-3 px-5 text-[14px] text-ink-muted hover:bg-(--menu-hover)"
              onClick={() => onSelect(list.id)}
            >
              <span className="flex w-4 shrink-0 justify-center text-brand">
                {list.id === activeId && <Check size={16} />}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink">{list.name}</span>
              {list.shared && <Link2 size={14} className="shrink-0 text-ink-faint" />}
              <span className="shrink-0 text-[12px] text-ink-faint">
                {list.symbols.length}
              </span>
              {lists.length > 1 && (
                <button
                  type="button"
                  className="wl-remove static flex translate-y-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Delete ${list.name}`}
                  title="Delete list"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(list);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="px-5 py-6 text-center text-[14px] text-ink-faint">
              No lists match &ldquo;{query}&rdquo;
            </div>
          )}
        </div>
      </div>
    </PlatformContentDialog>
  );
}
