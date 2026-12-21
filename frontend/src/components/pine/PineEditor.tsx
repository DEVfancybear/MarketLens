"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  ChevronDown,
  FilePlus2,
  Plus,
  Save,
  Search,
  Star,
  Trash2,
  Upload,
} from "@/components/ui/icons";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  authStatusAtom,
  backendSessionAtom,
  setBackendSessionAtom,
} from "@/store/authStore";
import {
  addCustomIndicatorFromScriptAtom,
  candlesAtom,
  deletePineScriptAtom,
  loadPineScriptAtom,
  newPineScriptAtom,
  pineEditorScriptIdAtom,
  pineEditorSourceAtom,
  pineEditorTitleAtom,
  pineScriptsAtom,
  savePineScriptAtom,
  togglePineFavoriteAtom,
} from "@/store/chartStore";
import { logAtom } from "@/store/uiStore";
import {
  compilePineRuntime,
  getPineRuntimeMeta,
} from "@/services/api/resources/pineRuntimeApi";
import { publishPineScriptRemote } from "@/services/api/resources/pineScriptsApi";
import { ensureCurrentBackendSession } from "@/services/auth/authClient";
import { userFacingErrorMessage } from "@/services/feedback/errorReporter";
import type { PineScriptMeta } from "@/services/pineRuntimeTypes";
import type { CustomIndicatorScript } from "@/types";
import { cn } from "@/utils/cn";
import { withFinally } from "@/utils/async";
import { canUsePrivatePineWorkspace } from "@/services/privateWorkspaceAccess";
import { Dropdown } from "@/components/ui/Dropdown";
import { caretPosition, pineVersion, tokenizePineLine } from "./pineSyntax";

const INDENT = "    ";

type EditorStatus = { level: "idle" | "ok" | "error"; text: string };

/**
 * Pine Editor laid out like TradingView's: a toolbar with the script name and
 * its scripts menu on the left, Save / Add to chart / Publish on the right,
 * a highlighted code area, and a status bar with messages and the caret.
 */
export function PineEditor() {
  const authStatus = useAtomValue(authStatusAtom);
  const backendSession = useAtomValue(backendSessionAtom);
  const [scriptId] = useAtom(pineEditorScriptIdAtom);
  const [title, setTitle] = useAtom(pineEditorTitleAtom);
  const [source, setSource] = useAtom(pineEditorSourceAtom);
  const candles = useAtomValue(candlesAtom);
  const scripts = useAtomValue(pineScriptsAtom);
  const saveScript = useSetAtom(savePineScriptAtom);
  const addCustomIndicator = useSetAtom(addCustomIndicatorFromScriptAtom);
  const loadScript = useSetAtom(loadPineScriptAtom);
  const deleteScript = useSetAtom(deletePineScriptAtom);
  const toggleFavorite = useSetAtom(togglePineFavoriteAtom);
  const newScript = useSetAtom(newPineScriptAtom);
  const doLog = useSetAtom(logAtom);
  const setBackendSession = useSetAtom(setBackendSessionAtom);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<EditorStatus>({ level: "idle", text: "Ready" });
  const [query, setQuery] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [running, setRunning] = useState(false);
  const [caret, setCaret] = useState(0);
  const [meta, setMeta] = useState<PineScriptMeta>({
    name: "Untitled script",
    overlay: true,
  });

  useEffect(() => {
    let cancelled = false;
    getPineRuntimeMeta(source)
      .then((next) => {
        if (!cancelled) setMeta(next);
      })
      .catch(() => {
        if (!cancelled) setMeta({ name: "Untitled script", overlay: true });
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  const filteredScripts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scripts
      .filter((script) => {
        if (!q) return true;
        return (
          script.name.toLowerCase().includes(q) ||
          script.sourceCode.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt,
      );
  }, [query, scripts]);
  const lines = useMemo(() => source.split("\n"), [source]);
  const highlighted = useMemo(
    () => lines.map((line) => tokenizePineLine(line)),
    [lines],
  );
  const version = pineVersion(source);
  const position = caretPosition(source, caret);
  // The untouched default title is a placeholder — let the script's own
  // indicator("…") title win until the user names it explicitly.
  const trimmedTitle = title.trim();
  const dirtyTitle =
    (trimmedTitle && trimmedTitle !== "Untitled script"
      ? trimmedTitle
      : meta.name) || "Untitled script";
  const storedScript = scripts.find((script) => script.id === scriptId);
  const unsaved = storedScript?.sourceCode !== source;
  const displayedStatus =
    !backendSession && status.level !== "error"
      ? { level: "idle" as const, text: "Connecting backend session..." }
      : status;

  const syncScroll = () => {
    const area = textareaRef.current;
    if (!area) return;
    if (gutterRef.current) gutterRef.current.scrollTop = area.scrollTop;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = area.scrollTop;
      highlightRef.current.scrollLeft = area.scrollLeft;
    }
  };

  const ensureBackendReady = async (): Promise<boolean> => {
    if (backendSession) return true;
    setStatus({ level: "idle", text: "Connecting backend session..." });
    const connected = await ensureCurrentBackendSession();
    setBackendSession(connected);
    return connected;
  };

  const saveCurrentScript = () =>
    saveScript({
      id: scriptId,
      name: dirtyTitle,
      sourceCode: source,
    });

  const handleSave = async () => {
    const saved = await saveCurrentScript();
    setStatus({ level: "ok", text: `Saved ${saved.name}` });
    doLog("info", `Saved Pine script: ${saved.name}`);
  };

  const handleRun = async () => {
    setRunning(true);
    await withFinally(async () => {
      setStatus({ level: "idle", text: "Compiling..." });
      const preview = await compilePineRuntime({
        scriptId: "preview",
        sourceCode: source,
        candles: candles.slice(-500),
      }).catch((error) => ({
        meta,
        result: { id: "preview", series: [] },
        errors: [error instanceof Error ? error.message : "Pine backend compile failed"],
      }));
      if (preview.errors.length > 0) {
        const message = preview.errors[0];
        setStatus({ level: "error", text: message });
        doLog("error", `Pine compile failed: ${message}`);
        return;
      }

      const saved = await saveCurrentScript();
      await addCustomIndicator(saved);
      setStatus({ level: "ok", text: `Added ${saved.name} to chart` });
      doLog("info", `Added Pine indicator: ${saved.name}`);
    }, () => setRunning(false));
  };

  const handlePublish = async () => {
    setPublishing(true);
    await withFinally(async () => {
      try {
        if (!(await ensureBackendReady())) {
          const message =
            "Backend login is not ready. Sign out and sign in again if it does not reconnect.";
          setStatus({ level: "error", text: message });
          doLog("error", `Publish script failed: ${message}`);
          return;
        }

        const saved = await saveCurrentScript();
        const published = await publishPineScriptRemote(saved.id, {
          name: saved.name,
        });
        setStatus({ level: "ok", text: `Published ${published.name}` });
        doLog("info", `Published Pine script: ${published.name}`);
      } catch (error) {
        const message = userFacingErrorMessage(error, "Publish script failed");
        setStatus({ level: "error", text: message });
        doLog("error", `Publish script failed: ${message}`);
      }
    }, () => setPublishing(false));
  };

  const handleNew = () => {
    newScript();
    setStatus({ level: "idle", text: "New script" });
  };

  const handleLoad = async (script: CustomIndicatorScript) => {
    await loadScript(script.id);
    setStatus({ level: "idle", text: `Loaded ${script.name}` });
  };

  const handleAddSaved = async (script: CustomIndicatorScript) => {
    await addCustomIndicator(script);
    setStatus({ level: "ok", text: `Added ${script.name} to chart` });
    doLog("info", `Added Pine indicator: ${script.name}`);
  };

  const handleDelete = async (script: CustomIndicatorScript) => {
    await deleteScript(script.id);
    setStatus({ level: "idle", text: `Deleted ${script.name}` });
  };

  const replaceSelection = (text: string, selectFrom: number, selectTo: number) => {
    const area = textareaRef.current;
    if (!area) return;
    const next = source.slice(0, area.selectionStart) + text + source.slice(area.selectionEnd);
    setSource(next);
    setStatus({ level: "idle", text: "Ready" });
    requestAnimationFrame(() => {
      area.selectionStart = selectFrom;
      area.selectionEnd = selectTo;
      setCaret(selectTo);
    });
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void handleSave();
      return;
    }
    if (mod && event.key === "Enter") {
      event.preventDefault();
      if (!running) void handleRun();
      return;
    }
    const area = event.currentTarget;
    if (event.key === "Tab" && !event.shiftKey && area.selectionStart === area.selectionEnd) {
      event.preventDefault();
      const at = area.selectionStart + INDENT.length;
      replaceSelection(INDENT, at, at);
      return;
    }
    if (event.key === "Enter" && !mod && !event.shiftKey && !event.altKey) {
      // Keep the current line's indentation, like the TradingView editor.
      const lineStart = source.lastIndexOf("\n", area.selectionStart - 1) + 1;
      const indent = /^[ \t]*/.exec(source.slice(lineStart, area.selectionStart))?.[0] ?? "";
      if (!indent) return;
      event.preventDefault();
      const at = area.selectionStart + 1 + indent.length;
      replaceSelection(`\n${indent}`, at, at);
    }
  };

  if (!canUsePrivatePineWorkspace(authStatus)) {
    return null;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-terminal-panel" data-pine-editor>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-(--menu-separator) px-2">
        <Dropdown
          align="left"
          width={340}
          trigger={(open) => (
            <button
              type="button"
              aria-label="Open script"
              aria-haspopup="menu"
              aria-expanded={open}
              title="Open script"
              className={cn(
                "flex h-[34px] max-w-[320px] items-center gap-1.5 rounded-[6px] px-2 text-[15px] font-semibold transition-colors focus-ring",
                open ? "bg-terminal-hover text-ink" : "text-ink hover:bg-terminal-hover",
              )}
            >
              <span className="truncate">{dirtyTitle}</span>
              {unsaved && (
                <span aria-label="Unsaved changes" className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted" />
              )}
              <ChevronDown size={16} className="shrink-0 text-ink-muted" />
            </button>
          )}
        >
          {(close) => (
            <div className="flex max-h-[360px] flex-col py-1">
              <button
                type="button"
                className="tv-menu-item"
                onClick={() => {
                  handleNew();
                  close();
                }}
              >
                <span className="tv-menu-icon"><FilePlus2 size={18} /></span>
                <span>Create new indicator</span>
              </button>
              <div className="tv-menu-section">My scripts</div>
              <div className="px-3 pb-1.5">
                <label className="flex h-8 items-center gap-2 rounded-[6px] border border-terminal-border-strong bg-terminal-input px-2 focus-within:border-brand">
                  <Search size={14} className="shrink-0 text-ink-faint" aria-hidden="true" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search"
                    aria-label="Search scripts"
                    className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-hidden placeholder:text-ink-faint"
                  />
                </label>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                {filteredScripts.length === 0 ? (
                  <div className="px-3 py-3 text-[13px] text-ink-faint">
                    {scripts.length === 0 ? "No saved scripts." : "No scripts match."}
                  </div>
                ) : (
                  filteredScripts.map((script) => (
                    <div
                      key={script.id}
                      className={cn(
                        "group flex h-9 items-center gap-1 pl-2 pr-1.5 text-[13px] hover:bg-(--menu-hover)",
                        script.id === scriptId && "text-ink",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleFavorite(script.id)}
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] text-ink-faint hover:text-choch",
                          script.favorite && "text-choch",
                        )}
                        title={script.favorite ? "Remove from favorites" : "Add to favorites"}
                        aria-label="Favorite"
                        aria-pressed={Boolean(script.favorite)}
                      >
                        <Star size={14} fill={script.favorite ? "currentColor" : "none"} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleLoad(script);
                          close();
                        }}
                        className={cn(
                          "min-w-0 flex-1 truncate text-left",
                          script.id === scriptId ? "font-semibold text-ink" : "text-ink-muted hover:text-ink",
                        )}
                        title={`Open ${script.name}`}
                      >
                        {script.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleAddSaved(script);
                          close();
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] text-ink-faint opacity-0 hover:bg-terminal-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                        title="Add to chart"
                        aria-label={`Add ${script.name} to chart`}
                      >
                        <Plus size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(script)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] text-ink-faint opacity-0 hover:bg-bear/10 hover:text-bear focus-visible:opacity-100 group-hover:opacity-100"
                        title="Delete"
                        aria-label={`Delete ${script.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </Dropdown>

        <span className="ml-1 rounded-[4px] bg-terminal-hover px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
          {meta.overlay ? "Overlay" : "Separate pane"}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <ToolbarTextButton onClick={handleNew} label="New script" title="Create new indicator">
            <FilePlus2 size={16} />
          </ToolbarTextButton>
          <ToolbarTextButton onClick={() => void handleSave()} label="Save" title="Save script (Ctrl+S)">
            <Save size={16} />
          </ToolbarTextButton>
          <ToolbarTextButton
            onClick={() => void handlePublish()}
            label={publishing ? "Publishing..." : "Publish script"}
            ariaLabel="Publish script"
            title="Publish script"
            disabled={publishing}
          >
            <Upload size={16} />
          </ToolbarTextButton>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={running}
            className="ml-1 flex h-[34px] items-center gap-1.5 rounded-[6px] bg-brand px-3 text-[14px] font-medium text-white transition-colors hover:bg-brand-hover focus-ring disabled:cursor-default disabled:opacity-60"
            title="Save and add to chart (Ctrl+Enter)"
            aria-label="Save and add to chart"
          >
            <Plus size={16} />
            Add to chart
          </button>
        </div>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-(--menu-separator) px-3">
        <label htmlFor="pine-script-name" className="text-[12px] text-ink-faint">
          Script name
        </label>
        <input
          id="pine-script-name"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={meta.name}
          className="h-6 w-[260px] rounded-[4px] border border-transparent bg-transparent px-1.5 text-[13px] text-ink outline-hidden hover:border-terminal-border-strong focus:border-brand"
        />
      </div>

      <div className="pine-editor relative grid min-h-0 flex-1 grid-cols-[52px_1fr] overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="overflow-hidden py-2 text-right text-ink-faint"
        >
          {lines.map((_, index) => (
            <div
              key={index}
              className={cn("pine-editor-line pr-3 tabular-nums", index + 1 === position.line && "text-ink")}
            >
              {index + 1}
            </div>
          ))}
        </div>
        <div className="relative min-w-0">
          <pre ref={highlightRef} aria-hidden="true" className="pine-editor-code pine-editor-highlight">
            {highlighted.map((tokens, index) => (
              <div key={index} className="pine-editor-line">
                {tokens.length === 0 ? "\u200b" : tokens.map((token, tokenIndex) =>
                  token.kind === "text"
                    ? token.text
                    : <span key={tokenIndex} className={`pine-tok-${token.kind}`}>{token.text}</span>,
                )}
              </div>
            ))}
          </pre>
          <textarea
            ref={textareaRef}
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              setCaret(event.target.selectionStart);
              setStatus({ level: "idle", text: "Ready" });
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onKeyDown={onEditorKeyDown}
            onScroll={syncScroll}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            wrap="off"
            aria-label="Pine source code"
            className="pine-editor-code pine-editor-input"
          />
        </div>
      </div>

      <div className="flex h-6 shrink-0 items-center gap-3 border-t border-(--menu-separator) px-3 text-[12px]">
        <span
          role="status"
          aria-live="polite"
          className={cn(
            "min-w-0 flex-1 truncate",
            displayedStatus.level === "ok" && "text-bull",
            displayedStatus.level === "error" && "text-bear",
            displayedStatus.level === "idle" && "text-ink-faint",
          )}
          title={displayedStatus.text}
        >
          {displayedStatus.text}
        </span>
        <span className="shrink-0 tabular-nums text-ink-faint">
          Line {position.line}, Col {position.column}
        </span>
        <span className="shrink-0 text-ink-faint">
          {version ? `Pine v${version}` : "Pine"}
        </span>
      </div>
    </div>
  );
}

function ToolbarTextButton({
  onClick,
  label,
  title,
  ariaLabel,
  disabled,
  children,
}: {
  onClick: () => void;
  label: string;
  ariaLabel?: string;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      className="flex h-[34px] items-center gap-1.5 rounded-[6px] px-2.5 text-[14px] text-ink transition-colors hover:bg-terminal-hover focus-ring disabled:cursor-default disabled:opacity-50"
    >
      {children}
      <span>{label}</span>
    </button>
  );
}
