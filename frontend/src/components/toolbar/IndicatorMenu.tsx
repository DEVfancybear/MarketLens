"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Braces,
  ChartNoAxesCombined,
  Code2,
  Search,
  ShoppingBag,
  Star,
  Trash2,
  UserRound,
  X,
} from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { authStatusAtom } from "@/store/authStore";
import {
  addCustomIndicatorFromScriptAtom,
  addCustomIndicatorFromSourceAtom,
  addIndicatorAtom,
  deletePineScriptAtom,
  loadPineScriptAtom,
  pineScriptsAtom,
  previewIndicatorAtom,
  togglePineFavoriteAtom,
} from "@/store/chartStore";
import { setBottomTabAtom } from "@/store/uiStore";
import {
  listIndicatorStore,
  type PublicIndicatorScript,
} from "@/services/api/resources/pineScriptsApi";
import {
  formatPublicBoosts,
  publicIndicatorScriptId,
} from "@/services/indicatorStoreModel";
import {
  canShowUserFavoriteControls,
  canUsePrivatePineWorkspace,
  type IndicatorBrowserTab,
} from "@/services/privateWorkspaceAccess";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import type { CustomIndicatorScript } from "@/types";
import { loadIndicatorCatalog, peekIndicatorCatalog } from "@/services/indicatorDefinitions";
import type { IndicatorRuntimeDefinition } from "@/services/api/resources/indicatorRuntimeApi";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { cn } from "@/utils/cn";
import { trapFocusWithin } from "@/utils/focusManagement";

function SidebarButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        // TradingView: 200x40, r8, 8px padding, 28px icon slot; active #303030 + 600 weight.
        "flex h-10 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[14px] text-ink-muted transition-colors",
        active ? "bg-(--menu-separator) font-semibold" : "hover:bg-(--search-chip)",
      )}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 py-8 text-center text-[14px] leading-5 text-ink-faint">
      {children}
    </div>
  );
}

function scriptMatches(script: CustomIndicatorScript, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [script.name, script.sourceCode].some((value) =>
    value.toLowerCase().includes(q),
  );
}

export interface IndicatorMenuProps {
  /** Toolbar keeps the desktop trigger/dialog; mobile renders sheet content. */
  presentation?: "toolbar" | "mobile";
  onRequestClose?: () => void;
  onOpenPine?: () => void;
}

/** The backend filters the Store; this keeps its answers so a reopened browser or a query typed again paints at once. */
const STORE_CACHE_LIMIT = 50;
const storeResultCache = new Map<string, PublicIndicatorScript[]>();

function rememberStoreResult(query: string, rows: PublicIndicatorScript[]) {
  storeResultCache.delete(query);
  storeResultCache.set(query, rows);
  if (storeResultCache.size > STORE_CACHE_LIMIT) {
    const oldest = storeResultCache.keys().next().value;
    if (oldest !== undefined) storeResultCache.delete(oldest);
  }
}

/** Store rows and the (trimmed) query the backend answered them for. */
interface StoreResult {
  query: string;
  rows: PublicIndicatorScript[];
}

function cachedStoreResult(query: string): StoreResult | null {
  const rows = storeResultCache.get(query);
  return rows ? { query, rows } : null;
}

/** Typing waits this long before asking the backend; opening the browser asks at once. */
const STORE_QUERY_DEBOUNCE_MS = 200;

function catalogIndicatorMatches(item: IndicatorRuntimeDefinition, query: string) {
  const q = query.trim().toLowerCase();
  return !q || `${item.name} ${item.shortTitle ?? ""} ${item.description ?? ""} ${item.type}`.toLowerCase().includes(q);
}

export function IndicatorMenu({
  presentation = "toolbar",
  onRequestClose,
  onOpenPine,
}: IndicatorMenuProps = {}) {
  const mobile = presentation === "mobile";
  const [toolbarOpen, setToolbarOpen] = useState(false);
  const open = mobile || toolbarOpen;
  const [tab, setTab] = useState<IndicatorBrowserTab>("store");
  const [query, setQuery] = useState("");
  const [deleteTarget, setDeleteTarget] =
    useState<CustomIndicatorScript | null>(null);
  const [storeResult, setStoreResult] = useState<StoreResult | null>(() => cachedStoreResult(""));
  // Until the catalog arrives the browser is loading, not empty: no "No indicators found" flash.
  const [catalog, setCatalog] = useState<IndicatorRuntimeDefinition[]>(() => peekIndicatorCatalog() ?? []);
  const [catalogLoading, setCatalogLoading] = useState(() => peekIndicatorCatalog() === null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const storeQueryRef = useRef<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const storeRequestRef = useRef(0);
  // Destructured: the React Compiler treats an object holding a `...Ref` as a ref.
  const {
    dialogRef: indicatorDialogRef,
    dialogStyle: indicatorDialogStyle,
    dragHandleProps: indicatorDragHandleProps,
    dragHandleClassName: indicatorDragHandleClassName,
  } = useDraggableDialog();
  const {
    dialogRef: deleteDialogRef,
    dialogStyle: deleteDialogStyle,
    dragHandleProps: deleteDragHandleProps,
    dragHandleClassName: deleteDragHandleClassName,
  } = useDraggableDialog();

  const authStatus = useAtomValue(authStatusAtom);
  const scripts = useAtomValue(pineScriptsAtom);
  const addCustomIndicator = useSetAtom(addCustomIndicatorFromScriptAtom);
  const addCustomIndicatorFromSource = useSetAtom(addCustomIndicatorFromSourceAtom);
  const addCatalogDefinition = useSetAtom(addIndicatorAtom);
  const previewCatalogDefinition = useSetAtom(previewIndicatorAtom);
  const deleteScript = useSetAtom(deletePineScriptAtom);
  const loadPineScript = useSetAtom(loadPineScriptAtom);
  const togglePineFavorite = useSetAtom(togglePineFavoriteAtom);
  const setBottomTab = useSetAtom(setBottomTabAtom);
  const canUsePrivatePine = canUsePrivatePineWorkspace(authStatus);
  const canShowFavorites = canShowUserFavoriteControls(authStatus);
  const closeBrowser = useCallback(() => {
    if (mobile) onRequestClose?.();
    else setToolbarOpen(false);
  }, [mobile, onRequestClose]);

  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timeout);
  }, [open]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => triggerRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!canUsePrivatePine && tab !== "store") {
      setTab("store");
      setQuery("");
    }
  }, [canUsePrivatePine, tab]);

  useEffect(() => {
    if (!open) setDeleteTarget(null);
  }, [open]);

  useEffect(() => {
    // MobileSheet owns Escape handling for the mobile presentation. Registering
    // another window listener here would call history.back() twice and could
    // navigate away from the terminal.
    if (!open || mobile) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (deleteTarget) setDeleteTarget(null);
      else closeBrowser();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeBrowser, deleteTarget, mobile, open]);

  useEffect(() => {
    if (!open || tab !== "store") {
      storeQueryRef.current = null;
      return;
    }
    const key = query.trim();
    // A query the backend already answered paints now; the request below refreshes it.
    const cached = cachedStoreResult(key);
    if (cached) setStoreResult(cached);
    const delay = storeQueryRef.current === null ? 0 : STORE_QUERY_DEBOUNCE_MS;
    storeQueryRef.current = key;
    const requestId = storeRequestRef.current + 1;
    storeRequestRef.current = requestId;
    const timeout = window.setTimeout(() => {
      setStoreLoading(true);
      setStoreError(null);
      listIndicatorStore(key)
        .then((rows) => {
          if (storeRequestRef.current !== requestId) return;
          rememberStoreResult(key, rows);
          setStoreResult({ query: key, rows });
        })
        .catch((error) => {
          if (storeRequestRef.current !== requestId) return;
          const description = reportFrontendError(error, {
            title: "Indicator Store load failed",
            toast: false,
          });
          setStoreResult({ query: key, rows: [] });
          setStoreError(description.message);
        })
        .finally(() => {
          if (storeRequestRef.current === requestId) setStoreLoading(false);
        });
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [open, query, tab]);

  // Warm only the shared definitions while the desktop chart is idle.
  // A click can join the same promise or retry a failed preload.
  useEffect(() => {
    if (mobile || peekIndicatorCatalog() || typeof window.requestIdleCallback !== "function") return;
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
    const idle = window.requestIdleCallback(() => {
      void loadIndicatorCatalog().catch(() => undefined);
    });
    return () => window.cancelIdleCallback(idle);
  }, [mobile]);

  useEffect(() => {
    if (!open || tab !== "store") return;
    if (peekIndicatorCatalog() === catalog) return;
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    loadIndicatorCatalog()
      .then((definitions) => {
        if (!active) return;
        setCatalog(definitions);
        setCatalogLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        const description = reportFrontendError(error, {
          title: "Indicator catalog load failed",
          toast: false,
        });
        setCatalogError(description.message);
        setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, tab, catalog]);

  const filteredScripts = useMemo(() => {
    if (!canUsePrivatePine) return [];
    const sorted = [...scripts].sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt,
    );
    const base =
      tab === "favorites"
        ? sorted.filter((script) => script.favorite)
        : tab === "myScripts"
          ? sorted
          : [];
    return base.filter((script) => scriptMatches(script, query));
  }, [canUsePrivatePine, query, scripts, tab]);
  const filteredCatalog = useMemo(
    () => catalog.filter((item) => catalogIndicatorMatches(item, query)),
    [catalog, query],
  );
  useEffect(() => {
    if (!open || tab !== "store" || !query.trim() || filteredCatalog.length !== 1) return;
    const timer = window.setTimeout(() => previewCatalogDefinition(filteredCatalog[0]), 80);
    return () => window.clearTimeout(timer);
  }, [filteredCatalog, open, previewCatalogDefinition, query, tab]);
  // Store rows stay on screen while the backend answers a new query (dimmed when they
  // belong to another query) instead of being swapped for a "Loading" line and back.
  const storeRows = storeResult?.rows ?? [];
  const storeStale = storeResult?.query !== query.trim();
  const storeEmptyKnown = !storeStale && !storeLoading && !storeError && storeRows.length === 0;
  const showStoreLoading =
    storeLoading && !catalogLoading && storeRows.length === 0 && filteredCatalog.length === 0;
  const showNoIndicators = !catalogLoading && !catalogError && storeEmptyKnown && filteredCatalog.length === 0;

  const openPineEditor = () => {
    if (!canUsePrivatePine) return;
    if (mobile) {
      onOpenPine?.();
      return;
    }
    closeBrowser();
    setBottomTab("pine");
  };

  const openScriptSource = (script: CustomIndicatorScript) => {
    if (!canUsePrivatePine) return;
    loadPineScript(script.id);
    if (mobile) {
      onOpenPine?.();
      return;
    }
    closeBrowser();
    setBottomTab("pine");
  };

  const confirmDeleteScript = () => {
    if (!deleteTarget) return;
    deleteScript(deleteTarget.id);
    setDeleteTarget(null);
  };

  const selectTab = (next: IndicatorBrowserTab) => {
    if (!canUsePrivatePine && next !== "store") return;
    setTab(next);
    setQuery("");
  };

  const addPublicScript = async (script: PublicIndicatorScript) => {
    await addCustomIndicatorFromSource({
      name: script.name,
      sourceCode: script.sourceCode,
      scriptId: publicIndicatorScriptId(script),
    });
    closeBrowser();
  };

  const addCatalogIndicator = (definition: IndicatorRuntimeDefinition) => {
    addCatalogDefinition(definition);
    closeBrowser();
  };

  if (mobile) {
    return (
      <div className="mobile-indicator-browser" data-mobile-indicator-browser>
        <label className="mobile-workspace-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search indicators"
            placeholder="Search indicators and scripts"
            inputMode="search"
          />
        </label>

        <div className="mobile-indicator-tabs" role="tablist" aria-label="Indicator library">
          <MobileIndicatorTab active={tab === "store"} icon={<ShoppingBag />} label="Store" onClick={() => selectTab("store")} />
          {canUsePrivatePine && (
            <>
              <MobileIndicatorTab active={tab === "favorites"} icon={<Star />} label="Favorites" onClick={() => selectTab("favorites")} />
              <MobileIndicatorTab active={tab === "myScripts"} icon={<UserRound />} label="My scripts" onClick={() => selectTab("myScripts")} />
            </>
          )}
        </div>

        {canUsePrivatePine && (
          <button type="button" className="mobile-open-pine" onClick={openPineEditor}>
            <span><Code2 size={19} /><span><strong>Open Pine workspace</strong><small>Create, compile and manage source code</small></span></span>
            <Braces size={18} />
          </button>
        )}

        <section className="mobile-indicator-results" aria-live="polite">
          {canUsePrivatePine && (tab === "favorites" || tab === "myScripts") && (
            <>
              {filteredScripts.map((script) => (
                <MobileScriptRow
                  key={script.id}
                  script={script}
                  onAdd={async () => {
                    await addCustomIndicator(script);
                    closeBrowser();
                  }}
                  onFavorite={() => togglePineFavorite(script.id)}
                  onSource={() => openScriptSource(script)}
                  onDelete={() => setDeleteTarget(script)}
                />
              ))}
              {filteredScripts.length === 0 && (
                <EmptyState>{tab === "favorites" ? "No favorites found." : "No scripts found."}</EmptyState>
              )}
            </>
          )}
          {tab === "store" && (
            <>
              {filteredCatalog.map((item) => (
                <MobileCatalogRow key={`catalog:${item.type}`} item={item} onAdd={() => addCatalogIndicator(item)} />
              ))}
              {catalogLoading && <EmptyState>Loading indicator catalog...</EmptyState>}
              {!catalogLoading && catalogError && <EmptyState>{catalogError}</EmptyState>}
              {showStoreLoading && <EmptyState>Loading public indicators...</EmptyState>}
              {!storeLoading && storeError && <EmptyState>{storeError}</EmptyState>}
              {!storeError && storeRows.map((item) => (
                <MobileStoreRow key={item.id} item={item} stale={storeStale} showFavoriteMarker={canShowFavorites} onAdd={() => void addPublicScript(item)} />
              ))}
              {showNoIndicators && <EmptyState>No indicators found.</EmptyState>}
            </>
          )}
        </section>

        {deleteTarget && (
          <div className="mobile-inline-confirm" role="alertdialog" aria-modal="true" aria-label="Delete this script?">
            <div>
              <span className="mobile-confirm-icon"><Trash2 size={21} /></span>
              <h3>Delete this script?</h3>
              <p><strong>{deleteTarget.name}</strong> and its source code will be removed permanently.</p>
              <div><button type="button" onClick={() => setDeleteTarget(null)}>Cancel</button><button type="button" className="is-danger" onClick={confirmDeleteScript}>Delete</button></div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Indicators"
        onClick={() => {
          const definitions = peekIndicatorCatalog();
          if (definitions) {
            setCatalog(definitions);
            setCatalogLoading(false);
            setCatalogError(null);
          }
          setToolbarOpen(true);
        }}
        className={cn(
          "flex h-[34px] items-center gap-1.5 rounded-[4px] px-2 text-[14px] transition-colors",
          open
            ? "bg-terminal-hover text-ink"
            : "text-ink hover:bg-terminal-hover",
        )}
      >
        <ChartNoAxesCombined size={20} />
        <span className="hidden lg:inline">Indicators</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="platform-dialog-overlay fixed inset-0 z-1000 flex items-center justify-center bg-(--scrim) px-3"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeBrowser();
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <div
              ref={indicatorDialogRef}
              style={indicatorDialogStyle}
              role="dialog"
              aria-modal="true"
              aria-label="Indicators, metrics, and strategies"
              tabIndex={-1}
              onKeyDown={trapFocusWithin}
              // Avoid a cold GPU blur pass over the live chart on first open.
              className="platform-dialog platform-dialog--fullscreen tv-dialog mx-auto h-[min(638px,calc(100dvh-24px))] w-[min(calc(100vw-24px),840px)] rounded-[12px] shadow-none outline-1 -outline-offset-1 outline-terminal-border-strong"
            >
              <header
                data-dialog-header
                {...indicatorDragHandleProps}
                className={cn(
                  "tv-dialog-header shrink-0",
                  indicatorDragHandleClassName,
                )}
              >
                <h2 className="tv-dialog-title">
                  Indicators, metrics, and strategies
                </h2>
                <button
                  type="button"
                  onClick={closeBrowser}
                  className="flex h-9 w-9 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand"
                  aria-label="Close"
                  title="Close"
                >
                  <X size={22} />
                </button>
              </header>

              <div className="px-5">
                <div
                  data-testid="indicator-search-control"
                  className="flex h-10 items-center gap-2.5 border-b border-(--menu-separator) px-1.5 transition-colors focus-within:border-brand"
                >
                  <Search size={22} className="shrink-0 text-ink-muted" />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    aria-label="Search indicators"
                    placeholder="Search"
                    className="h-full min-w-0 flex-1 border-0 bg-transparent text-[16px] text-ink-muted outline-hidden placeholder:text-ink-faint focus-visible:outline-hidden!"
                  />
                </div>
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr] gap-5 px-5 pb-5">
                <aside className="min-h-0 space-y-2 overflow-auto pt-2">
                  <div>
                    <div className="flex h-[30px] items-center text-[11px] uppercase tracking-[0.4px] text-ink-faint">
                      Personal
                    </div>
                    <div>
                      {canUsePrivatePine && (
                        <>
                          <SidebarButton
                            active={tab === "favorites" && !query.trim()}
                            icon={<Star size={22} />}
                            label="Favorites"
                            onClick={() => selectTab("favorites")}
                          />
                          <SidebarButton
                            active={tab === "myScripts" && !query.trim()}
                            icon={<UserRound size={22} />}
                            label="My scripts"
                            onClick={() => selectTab("myScripts")}
                          />
                        </>
                      )}
                      <SidebarButton
                        active={tab === "store" && !query.trim()}
                        icon={<ShoppingBag size={22} />}
                        label="Store"
                        onClick={() => selectTab("store")}
                      />
                    </div>
                  </div>

                  {canUsePrivatePine && (
                    <button
                      type="button"
                      onClick={openPineEditor}
                      className="flex h-10 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[14px] text-ink-muted transition-colors hover:bg-(--search-chip)"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center"><Code2 size={22} /></span>
                      <span className="min-w-0 truncate">Open Pine Editor</span>
                    </button>
                  )}
                </aside>

                <section className="flex min-h-0 min-w-0 flex-col overflow-hidden">
                  <div className="grid h-10 shrink-0 grid-cols-[minmax(220px,1fr)_140px_92px] items-center pl-[30px] pr-4 text-[11px] uppercase tracking-[0.4px] text-ink-faint">
                    <div>{tab === "myScripts" ? "Script name" : "Name"}</div>
                    <div>{tab === "store" ? "Author" : ""}</div>
                    <div>{tab === "store" ? "Boosts" : ""}</div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-auto pb-3">
                    {canUsePrivatePine &&
                      (tab === "favorites" || tab === "myScripts") && (
                      <>
                        {filteredScripts.map((script) => (
                          <ScriptRow
                            key={`script:${script.id}`}
                            script={script}
                            onAdd={() => addCustomIndicator(script)}
                            onFavorite={() => togglePineFavorite(script.id)}
                            onSource={() => openScriptSource(script)}
                            onDelete={() => setDeleteTarget(script)}
                          />
                        ))}
                        {filteredScripts.length === 0 && (
                          <EmptyState>
                            {tab === "favorites"
                              ? "No favorites found."
                              : "No scripts found."}
                          </EmptyState>
                        )}
                      </>
                    )}

                    {tab === "store" && (
                      <>
                        {filteredCatalog.map((item) => (
                          <CatalogIndicatorRow key={`catalog:${item.type}`} item={item} onAdd={() => addCatalogIndicator(item)} />
                        ))}
                        {catalogLoading && <EmptyState>Loading indicator catalog...</EmptyState>}
                        {!catalogLoading && catalogError && <EmptyState>{catalogError}</EmptyState>}
                        {showStoreLoading && <EmptyState>Loading public indicators...</EmptyState>}
                        {!storeLoading && storeError && <EmptyState>{storeError}</EmptyState>}
                        {!storeError && storeRows.map((item) => (
                          <StoreRow
                            key={`store:${item.id}`}
                            item={item}
                            stale={storeStale}
                            showFavoriteMarker={canShowFavorites}
                            onAdd={() => void addPublicScript(item)}
                          />
                        ))}
                        {showNoIndicators && <EmptyState>No indicators found.</EmptyState>}
                      </>
                    )}
                  </div>
                </section>
              </div>
            </div>

            {deleteTarget && (
              <div
                className="platform-dialog-overlay fixed inset-0 z-1001 flex items-center justify-center bg-(--scrim) px-4"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget)
                    setDeleteTarget(null);
                }}
              >
                <div
                  ref={deleteDialogRef}
                  style={deleteDialogStyle}
                  role="alertdialog"
                  aria-modal="true"
                  aria-label="Delete this script?"
                  tabIndex={-1}
                  onKeyDown={trapFocusWithin}
                  className="platform-dialog tv-dialog w-full max-w-[440px] px-5 pb-5 pt-4"
                >
                  <div
                    {...deleteDragHandleProps}
                    className={cn(
                      "flex items-start justify-between gap-4",
                      deleteDragHandleClassName,
                    )}
                  >
                    <h3 className="tv-dialog-title pt-2">
                      Delete this script?
                    </h3>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(null)}
                      className="flex h-9 w-9 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand"
                      aria-label="Cancel delete"
                      title="Cancel"
                    >
                      <X size={24} strokeWidth={1.5} />
                    </button>
                  </div>
                  <p className="mt-4 text-[14px] leading-6 text-ink-muted">
                    Doing this will permanently delete your &quot;
                    {deleteTarget.name}&quot; script. You will lose access to
                    its source code forever.
                  </p>
                  <div className="mt-6 flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(null)}
                      className="tv-button tv-button-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={confirmDeleteScript}
                      className="tv-button tv-button-primary"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

function MobileIndicatorTab({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={cn(active && "is-active")}
      onClick={onClick}
    >
      {icon}<span>{label}</span>
    </button>
  );
}

function MobileScriptRow({
  script,
  onAdd,
  onFavorite,
  onSource,
  onDelete,
}: {
  script: CustomIndicatorScript;
  onAdd: () => void | Promise<void>;
  onFavorite: () => void;
  onSource: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="mobile-indicator-card">
      <button type="button" className="mobile-indicator-main" onClick={() => void onAdd()}>
        <span className="mobile-indicator-glyph"><ChartNoAxesCombined size={19} /></span>
        <span><strong>{script.name}</strong><small>Your Pine script · Tap to add to chart</small></span>
      </button>
      <div className="mobile-indicator-actions">
        <button type="button" aria-label={`${script.favorite ? "Remove" : "Add"} ${script.name} ${script.favorite ? "from" : "to"} favorites`} aria-pressed={script.favorite} className={cn(script.favorite && "is-active")} onClick={onFavorite}><Star size={17} fill={script.favorite ? "currentColor" : "none"} /></button>
        <button type="button" aria-label={`Open ${script.name} source`} onClick={onSource}><Braces size={17} /></button>
        <button type="button" aria-label={`Delete ${script.name}`} className="is-danger" onClick={onDelete}><Trash2 size={17} /></button>
      </div>
    </article>
  );
}

function MobileStoreRow({
  item,
  stale,
  showFavoriteMarker,
  onAdd,
}: {
  item: PublicIndicatorScript;
  /** Row answered for the previous query while the backend answers the new one. */
  stale: boolean;
  showFavoriteMarker: boolean;
  onAdd: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("mobile-store-indicator transition-opacity", stale && "opacity-60")}
      aria-busy={stale || undefined}
      onClick={onAdd}
    >
      <span className="mobile-indicator-glyph"><ShoppingBag size={19} /></span>
      <span><strong>{item.name}</strong><small>{item.author} · {formatPublicBoosts(item.boosts)} boosts</small></span>
      {showFavoriteMarker && <Star size={16} aria-hidden="true" />}
      <span className="mobile-add-label">Add</span>
    </button>
  );
}

function MobileCatalogRow({
  item,
  onAdd,
}: {
  item: IndicatorRuntimeDefinition;
  onAdd: () => void;
}) {
  const preview = useSetAtom(previewIndicatorAtom);
  return (
    <button type="button" className="mobile-store-indicator" onPointerDown={() => preview(item)} onClick={onAdd}>
      <span className="mobile-indicator-glyph"><ChartNoAxesCombined size={19} /></span>
      <span><strong>{item.name}</strong><small>{item.description} · Built-in</small></span>
      <span className="mobile-add-label">Add</span>
    </button>
  );
}

function CatalogIndicatorRow({
  item,
  onAdd,
}: {
  item: IndicatorRuntimeDefinition;
  onAdd: () => void;
}) {
  const preview = useSetAtom(previewIndicatorAtom);
  const timer = useRef<number | undefined>(undefined);
  const cancelPreview = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => cancelPreview, [cancelPreview]);

  return (
    <div
      className="group grid h-8 grid-cols-[minmax(220px,1fr)_140px_92px] items-center rounded-[8px] pl-1 pr-4 text-[14px] text-ink-muted transition-colors hover:bg-(--search-chip)"
      onPointerEnter={(event) => {
        // Skip rows crossed on the way to the intended selection.
        if (event.pointerType === "mouse") timer.current = window.setTimeout(() => preview(item), 45);
      }}
      onPointerLeave={cancelPreview}
      onPointerDown={() => {
        cancelPreview();
        preview(item);
      }}
      onFocus={(event) => {
        if (event.target.matches(":focus-visible")) preview(item);
      }}
    >
      <div className="flex min-w-0 items-center gap-1">
        <ChartNoAxesCombined size={18} className="h-[22px] w-[22px] shrink-0 p-0.5 text-ink-faint" />
        <button
          type="button"
          onClick={onAdd}
          className="min-w-0 flex-1 truncate text-left"
          title={item.name}
        >
          {item.name}
        </button>
      </div>
      <button type="button" onClick={onAdd} className="truncate text-left text-ink-muted">
        Built-in
      </button>
      <button type="button" onClick={onAdd} className="truncate text-left text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
        Add
      </button>
    </div>
  );
}

function ScriptRow({
  script,
  onAdd,
  onFavorite,
  onSource,
  onDelete,
}: {
  script: CustomIndicatorScript;
  onAdd: () => void;
  onFavorite: () => void;
  onSource: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group grid h-8 grid-cols-[minmax(220px,1fr)_140px_92px] items-center rounded-[8px] pl-1 pr-4 text-[14px] text-ink-muted transition-colors hover:bg-(--search-chip)">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={onFavorite}
          className={cn(
            "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-sm text-ink-muted transition-colors hover:text-choch",
            script.favorite && "text-choch",
          )}
          aria-label="Add to favorites"
          title="Add to favorites"
        >
          <Star size={16} fill={script.favorite ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={onAdd}
          className="min-w-0 flex-1 truncate text-left"
          title={script.name}
        >
          {script.name}
        </button>
      </div>
      <div className="truncate text-ink-muted">You</div>
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={onSource}
          className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink"
          aria-label="Open source"
          title="Open source"
        >
          <Braces size={15} />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-bear"
          aria-label="Delete script"
          title="Delete script"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

function StoreRow({
  item,
  stale,
  showFavoriteMarker,
  onAdd,
}: {
  item: PublicIndicatorScript;
  /** Row answered for the previous query while the backend answers the new one. */
  stale: boolean;
  showFavoriteMarker: boolean;
  onAdd: () => void;
}) {
  return (
    <div
      aria-busy={stale || undefined}
      className={cn(
        "group grid h-8 grid-cols-[minmax(220px,1fr)_140px_92px] items-center rounded-[8px] pl-1 pr-4 text-[14px] text-ink-muted transition-[background-color,opacity] hover:bg-(--search-chip)",
        stale && "opacity-60",
      )}
    >
      <div className="flex min-w-0 items-center gap-1">
        {showFavoriteMarker && (
          <Star
            size={16}
            fill="none"
            className="h-[22px] w-[22px] shrink-0 p-[3px] text-ink-muted"
          />
        )}
        <button
          type="button"
          onClick={onAdd}
          className="min-w-0 flex-1 truncate text-left"
          title={item.name}
        >
          {item.name}
        </button>
      </div>
      <button
        type="button"
        onClick={onAdd}
        className="truncate text-left text-ink-muted hover:text-ink"
        title={item.author}
      >
        {item.author}
      </button>
      <button
        type="button"
        onClick={onAdd}
        className="truncate text-left text-ink-muted"
        title={formatPublicBoosts(item.boosts)}
      >
        {formatPublicBoosts(item.boosts)}
      </button>
    </div>
  );
}
