"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  FolderPlus,
  Lock,
  LockOpen,
  MoveDown,
  MoveUp,
  Pencil,
  Globe2,
  Trash2,
} from "@/components/ui/icons";
import type { Drawing, DrawingSyncMode } from "@/types";
import {
  drawingsAtom,
  selectedDrawingIdsAtom,
  setSelectedDrawingIdsAtom,
  updateDrawingAtom,
  drawingLayoutIdAtom,
  drawingChartIdAtom,
  symbolAtom,
  newDrawingSyncModeAtom,
  setNewDrawingSyncModeAtom,
} from "@/store/chartStore";
import { useI18n } from "@/hooks/useI18n";
import { cn } from "@/utils/cn";
import {
  BatchPropertyChangeCommand,
  PropertyChangeCommand,
  drawingCommandManager,
} from "../history/CommandManager";
import {
  buildDrawingObjectTree,
  createDrawingGroup,
  drawingObjectLabel,
  normalizeDrawingObjectName,
  reorderDrawingObjectTree,
} from "./drawingObjectTree";
import {
  DRAWING_SYNC_MODE_OPTIONS,
  canGroupDrawingsBySyncMode,
  drawingSyncBinding,
  drawingSyncMode,
} from "../persistence/drawingSyncScope";
import { useDrawingBulkActions } from "../bulk/useDrawingBulkActions";
import type { DrawingBulkScope } from "../bulk/drawingBulkOperations";

type RenameTarget = { kind: "drawing" | "group"; id: string; value: string };

const INITIAL_ACTION_ROWS = 12;
// Keep row names, selection and keyboard navigation available without
// mounting seven buttons and their SVGs for every offscreen drawing.
const pendingRows = new Map<Element, () => void>();
let rowObserver: IntersectionObserver | undefined;

/** Outside the component: the React Compiler skips a component that assigns with `??=`. */
function sharedRowObserver(): IntersectionObserver {
  rowObserver ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) pendingRows.get(entry.target)?.();
    }
  });
  return rowObserver;
}

function dropRowObserver() {
  rowObserver?.disconnect();
  rowObserver = undefined;
}

function RowActions({ immediate, children }: { immediate: boolean; children: () => React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [visited, setVisited] = useState(false);
  const ready = immediate || visited;
  useEffect(() => {
    const target = host.current;
    if (ready || !target) return;
    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setVisited(true));
      return () => cancelAnimationFrame(frame);
    }
    pendingRows.set(target, () => setVisited(true));
    sharedRowObserver().observe(target);
    return () => {
      rowObserver?.unobserve(target);
      pendingRows.delete(target);
      if (!pendingRows.size) dropRowObserver();
    };
  }, [ready]);

  useLayoutEffect(() => {
    if (ready && host.current === document.activeElement) {
      host.current?.querySelector("button")?.focus();
    }
  }, [ready]);

  return (
    <div
      ref={host}
      className="ml-auto flex h-7 min-w-px shrink-0"
      tabIndex={ready ? undefined : 0}
      onFocus={ready ? undefined : () => setVisited(true)}
    >
      {ready ? children() : null}
    </div>
  );
}

export function ObjectTreePanel() {
  const drawings = useAtomValue(drawingsAtom);
  const selected = useAtomValue(selectedDrawingIdsAtom);
  const setSelected = useSetAtom(setSelectedDrawingIdsAtom);
  const updateDrawing = useSetAtom(updateDrawingAtom);
  const layoutId = useAtomValue(drawingLayoutIdAtom);
  const chartId = useAtomValue(drawingChartIdAtom);
  const symbol = useAtomValue(symbolAtom);
  const bulk = useDrawingBulkActions();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [rename, setRename] = useState<RenameTarget | null>(null);
  const [syncMenu, setSyncMenu] = useState<string | null>(null);
  // Scope of drawings created from now on (was the left toolbar globe button;
  // TradingView has no such toolbar button, so it lives with the object list).
  const { t: tr, drawingSyncModeText } = useI18n();
  const newDrawingSyncMode = useAtomValue(newDrawingSyncModeAtom);
  const setNewDrawingSyncMode = useSetAtom(setNewDrawingSyncModeAtom);
  const [newSyncMenuOpen, setNewSyncMenuOpen] = useState(false);
  const newSyncOptions = DRAWING_SYNC_MODE_OPTIONS.map((option) => ({
    ...option,
    ...drawingSyncModeText(option.id, option),
  }));
  const newSyncLabel = newSyncOptions.find((option) => option.id === newDrawingSyncMode)?.label;
  const tree = useMemo(() => buildDrawingObjectTree(drawings), [drawings]);

  const executeBatch = (
    targets: readonly Drawing[],
    patch: (drawing: Drawing) => Partial<Drawing>,
    oldPatch: (drawing: Drawing) => Partial<Drawing>,
    label: string,
  ) => {
    if (targets.length === 0) return;
    drawingCommandManager.execute(
      new BatchPropertyChangeCommand(
        updateDrawing,
        targets.map((drawing) => ({
          id: drawing.id,
          newProps: patch(drawing),
          oldProps: oldPatch(drawing),
        })),
        label,
      ),
    );
  };

  const commitRename = () => {
    if (!rename) return;
    const value = normalizeDrawingObjectName(rename.value);
    if (rename.kind === "drawing") {
      const drawing = drawings.find((item) => item.id === rename.id);
      if (drawing && value !== drawing.name) {
        drawingCommandManager.execute(
          new PropertyChangeCommand(
            updateDrawing,
            drawing.id,
            { name: value },
            { name: drawing.name },
          ),
        );
      }
    } else if (value) {
      const members = drawings.filter((item) => item.group?.id === rename.id);
      executeBatch(
        members,
        (drawing) => ({ group: { id: rename.id, name: value } }),
        (drawing) => ({ group: drawing.group }),
        "Rename Group",
      );
    }
    setRename(null);
  };

  const groupSelected = () => {
    const members = drawings.filter((drawing) => selected.has(drawing.id));
    if (!canGroupDrawingsBySyncMode(members)) return;
    const group = createDrawingGroup(drawings);
    executeBatch(members, () => ({ group }), (drawing) => ({ group: drawing.group }), "Group Objects");
  };

  const setSyncMode = (members: readonly Drawing[], mode: DrawingSyncMode) => {
    const groupId = members[0]?.group?.id;
    const targets = groupId
      ? drawings.filter((drawing) => drawing.group?.id === groupId)
      : members;
    const context = { symbol, layoutId, chartId };
    executeBatch(
      targets,
      () => ({ sync: drawingSyncBinding(mode, context) }),
      (drawing) => ({ sync: drawing.sync }),
      "Change Drawing Sync",
    );
    setSyncMenu(null);
  };

  const ungroupSelected = () => {
    const members = drawings.filter((drawing) => selected.has(drawing.id) && drawing.group);
    executeBatch(members, () => ({ group: undefined }), (drawing) => ({ group: drawing.group }), "Ungroup Objects");
  };

  const moveNode = (nodeId: string, direction: "up" | "down") => {
    const zIndices = reorderDrawingObjectTree(drawings, nodeId, direction);
    const targets = drawings.filter((drawing) => zIndices.has(drawing.id));
    executeBatch(
      targets,
      (drawing) => ({ zIndex: zIndices.get(drawing.id) }),
      (drawing) => ({ zIndex: drawing.zIndex }),
      direction === "up" ? "Move Object Up" : "Move Object Down",
    );
  };

  const renameInput = (target: RenameTarget) => (
    <input
      autoFocus
      value={rename?.value ?? target.value}
      onChange={(event) => setRename({ ...target, value: event.target.value })}
      onBlur={commitRename}
      onKeyDown={(event) => {
        if (event.key === "Enter") commitRename();
        if (event.key === "Escape") setRename(null);
      }}
      onClick={(event) => event.stopPropagation()}
      aria-label={`Rename ${target.kind}`}
      className="min-w-0 flex-1 rounded-sm border border-brand bg-terminal-bg px-1 py-0.5 text-xs text-ink outline-hidden"
    />
  );

  const rowActions = (
    members: readonly Drawing[],
    nodeId: string,
    startRename: () => void,
  ) => {
    const visible = members.some((drawing) => drawing.visible !== false);
    const locked = members.length > 0 && members.every((drawing) => drawing.locked);
    const mode = drawingSyncMode(members[0]);
    const scope: DrawingBulkScope =
      members.length > 1 && members[0]?.group
        ? { kind: "group", groupId: members[0].group.id }
        : { kind: "object", drawingId: members[0].id };
    return (
      <div className="ml-auto flex shrink-0 items-center">
        <TreeButton label="Rename" onClick={startRename}><Pencil size={12} /></TreeButton>
        <TreeButton label={visible ? "Hide" : "Show"} onClick={() => bulk.toggleVisibility(scope)}>{visible ? <Eye size={13} /> : <EyeOff size={13} />}</TreeButton>
        <TreeButton label={locked ? "Unlock" : "Lock"} onClick={() => bulk.toggleLock(scope)}>{locked ? <Lock size={12} /> : <LockOpen size={12} />}</TreeButton>
        <div className="relative">
          <TreeButton label={`Sync: ${mode}`} onClick={() => setSyncMenu(syncMenu === nodeId ? null : nodeId)}><Globe2 size={12} /></TreeButton>
          {syncMenu === nodeId && (
            <div className="mobile-popover absolute right-0 top-full z-50 mt-1 w-40 rounded-sm border border-terminal-border bg-terminal-panel-2 p-1 shadow-xl">
              {DRAWING_SYNC_MODE_OPTIONS.map((option) => (
                <button key={option.id} type="button" aria-label={`${option.label} ${nodeId}`} onClick={(event) => { event.stopPropagation(); setSyncMode(members, option.id); }} className={cn("w-full rounded-sm px-2 py-1.5 text-left text-[10px] hover:bg-terminal-hover", mode === option.id ? "text-brand" : "text-ink")}>{option.label}</button>
              ))}
            </div>
          )}
        </div>
        <TreeButton label="Move up" onClick={() => moveNode(nodeId, "up")}><MoveUp size={12} /></TreeButton>
        <TreeButton label="Move down" onClick={() => moveNode(nodeId, "down")}><MoveDown size={12} /></TreeButton>
        <TreeButton label={members.length > 1 ? "Delete group" : "Delete"} onClick={() => bulk.remove(scope)}><Trash2 size={12} /></TreeButton>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-terminal-panel" data-object-tree>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-terminal-border px-2">
        <span className="mr-auto text-sm font-semibold text-ink">Drawings</span>
        <TreeButton label="Lock selected" disabled={selected.size === 0} onClick={() => bulk.toggleLock({ kind: "selected" })}><Lock size={14} /></TreeButton>
        <TreeButton label="Hide selected" disabled={selected.size === 0} onClick={() => bulk.toggleVisibility({ kind: "selected" })}><EyeOff size={14} /></TreeButton>
        <TreeButton label="Delete selected" disabled={selected.size === 0} onClick={() => bulk.remove({ kind: "selected" })}><Trash2 size={14} /></TreeButton>
        <TreeButton label="Group selected" disabled={!canGroupDrawingsBySyncMode(drawings.filter((drawing) => selected.has(drawing.id)))} onClick={groupSelected}><FolderPlus size={15} /></TreeButton>
        <TreeButton label="Ungroup selected" disabled={!drawings.some((drawing) => selected.has(drawing.id) && drawing.group)} onClick={ungroupSelected}><FolderMinus size={15} /></TreeButton>
        <div className="relative">
          <TreeButton
            label={`${tr("drawing.newDrawings")}: ${newSyncLabel}`}
            aria-haspopup="menu"
            aria-expanded={newSyncMenuOpen}
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-sm hover:bg-terminal-hover",
              newDrawingSyncMode !== "chart-only" ? "text-brand" : "text-ink-muted hover:text-ink",
            )}
            onClick={() => setNewSyncMenuOpen((open) => !open)}
          >
            <Globe2 size={14} />
          </TreeButton>
          {newSyncMenuOpen && (
            <div data-chart-ui role="menu" className="tv-menu absolute right-0 top-full z-50 mt-1 w-56">
              <div className="tv-menu-section">{tr("drawing.newDrawings")}</div>
              {newSyncOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={newDrawingSyncMode === option.id}
                  aria-label={option.label}
                  onClick={() => {
                    setNewDrawingSyncMode(option.id);
                    setNewSyncMenuOpen(false);
                  }}
                  className={cn("tv-menu-item flex-col items-start", newDrawingSyncMode === option.id && "text-brand")}
                >
                  <span className="text-[13px] font-semibold">{option.label}</span>
                  <span className="text-[11px] text-ink-faint">{option.description}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {tree.length === 0 && <div className="px-3 py-8 text-center text-xs text-ink-faint">No drawings on this chart</div>}
        {tree.map((node, index) => {
          const showActions = index < INITIAL_ACTION_ROWS;
          if (node.kind === "drawing") {
            const active = selected.has(node.drawing.id);
            return (
              <div key={node.drawing.id} className={cn("group flex h-8 items-center gap-1 px-2 text-xs hover:bg-terminal-hover", active && "bg-brand/15 text-brand")} onClick={(event) => setSelected(event.ctrlKey || event.metaKey ? toggleId(selected, node.drawing.id) : [node.drawing.id])} data-object-id={node.drawing.id}>
                <span className="w-4 text-center text-ink-faint">•</span>
                {rename?.kind === "drawing" && rename.id === node.drawing.id ? renameInput(rename) : <span className="min-w-0 flex-1 truncate text-ink">{drawingObjectLabel(node.drawing)}</span>}
                <RowActions immediate={showActions}>
                  {() => rowActions([node.drawing], node.drawing.id, () => setRename({ kind: "drawing", id: node.drawing.id, value: node.drawing.name ?? "" }))}
                </RowActions>
              </div>
            );
          }
          const isCollapsed = collapsed.has(node.id);
          const groupSelectedState = node.drawings.every((drawing) => selected.has(drawing.id));
          return (
            <div key={node.id} data-object-group={node.id}>
              <div className={cn("group flex h-8 items-center gap-1 px-2 text-xs hover:bg-terminal-hover", groupSelectedState && "bg-brand/15")} onClick={() => setSelected(node.drawings.map((drawing) => drawing.id))}>
                <button type="button" aria-label={isCollapsed ? "Expand group" : "Collapse group"} onClick={(event) => { event.stopPropagation(); setCollapsed(toggleId(collapsed, node.id)); }} className="text-ink-muted">{isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button>
                <Folder size={14} className="shrink-0 text-brand" />
                {rename?.kind === "group" && rename.id === node.id ? renameInput(rename) : <span className="min-w-0 flex-1 truncate font-semibold text-ink">{node.name}</span>}
                <RowActions immediate={showActions}>
                  {() => rowActions(node.drawings, node.id, () => setRename({ kind: "group", id: node.id, value: node.name }))}
                </RowActions>
              </div>
              {!isCollapsed && node.drawings.map((drawing, childIndex) => (
                <div key={drawing.id} className={cn("group ml-5 flex h-8 items-center gap-1 border-l border-terminal-border px-2 text-xs hover:bg-terminal-hover", selected.has(drawing.id) && "bg-brand/10")} onClick={(event) => { event.stopPropagation(); setSelected(event.ctrlKey || event.metaKey ? toggleId(selected, drawing.id) : [drawing.id]); }} data-object-id={drawing.id}>
                  <span className="w-3 text-center text-ink-faint">•</span>
                  {rename?.kind === "drawing" && rename.id === drawing.id ? renameInput(rename) : <span className="min-w-0 flex-1 truncate text-ink">{drawingObjectLabel(drawing)}</span>}
                  <RowActions immediate={index + childIndex + 1 < INITIAL_ACTION_ROWS}>
                    {() => rowActions([drawing], drawing.id, () => setRename({ kind: "drawing", id: drawing.id, value: drawing.name ?? "" }))}
                  </RowActions>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function toggleId(values: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(values);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function TreeButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" title={label} aria-label={label} className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted hover:bg-terminal-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-30" {...props}>{children}</button>;
}
