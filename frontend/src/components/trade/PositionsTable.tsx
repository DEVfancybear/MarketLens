"use client";
import { useState } from "react";
import {
  positionsAtom,
  closePositionAtom,
  cancelPendingAtom,
  timeAtom,
} from "@/store/tradeStore";
import {
  closeMt5PositionAtom,
  cancelMt5OrderAtom,
  executionModeAtom,
  mt5PendingOrdersAtom,
  mt5PositionsAtom,
} from "@/store/mt5Store";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import { makeClientCommandId } from "@/services/execution/identifiers";
import { fmtMoney, fmtPrice } from "@/utils/format";
import { fmtDateTime } from "@/utils/time";
import { useAtomValue, useSetAtom } from "jotai";
import { cn } from "@/utils/cn";
import { Activity, Ban, Copy, Pencil, X } from "@/components/ui/icons";
import { useReplayTrading } from "@/store/replayTradingClientStore";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import {
  CopyTradeDialog,
  type CopyableMt5Trade,
} from "./CopyTradeDialog";
import {
  Mt5OrderEditorDialog,
  type EditableMt5Trade,
} from "./Mt5OrderEditorDialog";

/** Open & pending positions with mark-to-market P/L and close controls. */
export function PositionsTable() {
  const catalog = useMarketSymbols();
  const positions = useAtomValue(positionsAtom);
  // Replay clock shown under pending orders.
  const tradeTime = useAtomValue(timeAtom);
  const executionMode = useAtomValue(executionModeAtom);
  const mt5Positions = useAtomValue(mt5PositionsAtom);
  const mt5PendingOrders = useAtomValue(mt5PendingOrdersAtom);
  const closePosition = useSetAtom(closePositionAtom);
  const cancelPending = useSetAtom(cancelPendingAtom);
  const closeMt5Position = useSetAtom(closeMt5PositionAtom);
  const cancelMt5Order = useSetAtom(cancelMt5OrderAtom);
  const replayTrading = useReplayTrading();
  const { requestPrompt, requestConfirm, dialog } = usePlatformDialog();
  const [copyTrade, setCopyTrade] = useState<CopyableMt5Trade | null>(null);
  const [editingTrade, setEditingTrade] = useState<EditableMt5Trade | null>(null);

  const live = positions.filter(
    (p) => p.status === "open" || p.status === "pending",
  );

  if (executionMode === "mt5") {
    const rows = [
      ...mt5Positions.map((position) => ({ kind: "position" as const, position })),
      ...mt5PendingOrders.map((order) => ({ kind: "order" as const, order })),
    ];
    return (
      <>
      <div className="min-w-0 flex-1 overflow-auto bg-terminal-panel">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-terminal-panel text-ink-faint shadow-[inset_0_-1px_0_var(--border)]">
            <tr className="[&>th]:h-9 [&>th]:px-3 [&>th]:text-left [&>th]:text-[11px] [&>th]:font-medium [&>th]:whitespace-nowrap">
              <th>Symbol</th>
              <th>Side</th>
              <th>Type</th>
              <th>Volume</th>
              <th>Entry</th>
              <th>Current</th>
              <th>SL</th>
              <th>TP</th>
              <th className="text-right">P/L</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <EmptyRow
                title="No broker positions"
                description="Connect the EA and send a live order from the ticket."
              />
            )}
            {rows.map((row) => {
              if (row.kind === "order") {
                const order = row.order;
                const prec = findMarketSymbol(catalog, order.symbol)?.pricePrecision ?? 2;
                return (
                  <tr
                    key={`order-${order.ticket}`}
                    className="border-b border-terminal-border/70 transition-colors hover:bg-terminal-panel-3 [&>td]:h-10 [&>td]:px-3 [&>td]:whitespace-nowrap"
                  >
                    <td className="font-semibold text-ink">{order.symbol}</td>
                    <td>
                      <SidePill side={order.side === "buy" ? "long" : "short"} />
                    </td>
                    <td className="capitalize text-ink-muted">{order.type}</td>
                    <td className="tabular">{order.volume.toFixed(4)}</td>
                    <td className="tabular">{fmtPrice(order.price, prec)}</td>
                    <td className="text-ink-faint">pending</td>
                    <td className="tabular text-ink-muted">
                      {order.sl ? fmtPrice(order.sl, prec) : "-"}
                    </td>
                    <td className="tabular text-ink-muted">
                      {order.tp ? fmtPrice(order.tp, prec) : "-"}
                    </td>
                    <td className="text-right text-ink-faint">-</td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingTrade({ kind: "pendingOrder", order })
                        }
                        className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
                        title="Edit pending entry, stop loss, and take profit"
                        aria-label={`Edit pending order ${order.ticket}`}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCopyTrade({ kind: "pendingOrder", order })
                        }
                        className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
                        title="Copy pending order"
                        aria-label={`Copy pending order ${order.ticket}`}
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void requestConfirm({
                            title: `Cancel pending order ${order.ticket}?`,
                            description:
                              "The cancellation will be sent to the broker account.",
                            confirmLabel: "Cancel order",
                            tone: "danger",
                          }).then((accepted) => {
                            if (!accepted) return;
                            cancelMt5Order({
                              clientOrderId: makeClientCommandId("exec_cancel"),
                              ticket: order.ticket,
                            });
                          });
                        }}
                        className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"
                        title="Cancel pending order"
                        aria-label={`Cancel pending order ${order.ticket}`}
                      >
                        <Ban size={12} />
                      </button>
                      </div>
                    </td>
                  </tr>
                );
              }
              const position = row.position;
              const prec = findMarketSymbol(catalog, position.symbol)?.pricePrecision ?? 2;
              return (
                <tr
                  key={`pos-${position.ticket}`}
                  className="border-b border-terminal-border/70 transition-colors hover:bg-terminal-panel-3 [&>td]:h-10 [&>td]:px-3 [&>td]:whitespace-nowrap"
                >
                  <td className="font-semibold text-ink">{position.symbol}</td>
                  <td>
                    <SidePill side={position.side} />
                  </td>
                  <td className="text-ink-muted">market</td>
                  <td className="tabular">{position.volume.toFixed(4)}</td>
                  <td className="tabular">{fmtPrice(position.openPrice, prec)}</td>
                  <td className="tabular">{fmtPrice(position.currentPrice, prec)}</td>
                  <td className="tabular text-ink-muted">
                    {position.sl ? fmtPrice(position.sl, prec) : "-"}
                  </td>
                  <td className="tabular text-ink-muted">
                    {position.tp ? fmtPrice(position.tp, prec) : "-"}
                  </td>
                  <td
                    className="tabular text-right"
                    style={{
                      color: position.profit >= 0 ? "var(--bull)" : "var(--bear)",
                    }}
                  >
                    {fmtMoney(position.profit)}
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTrade({ kind: "position", position })
                      }
                      className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
                      title="Edit stop loss and take profit"
                      aria-label={`Edit position ${position.ticket}`}
                    >
                      <Pencil size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCopyTrade({ kind: "position", position })}
                      className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-ring"
                      title="Copy position"
                      aria-label={`Copy position ${position.ticket}`}
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void requestConfirm({
                          title: `Close MT5 ticket ${position.ticket}?`,
                          description: "The live position will be closed at the broker.",
                          confirmLabel: "Close position",
                          tone: "danger",
                        }).then((accepted) => {
                          if (!accepted) return;
                          closeMt5Position({
                            clientOrderId: makeClientCommandId("exec_close"),
                            ticket: position.ticket,
                          });
                        });
                      }}
                      className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"
                      title="Close position"
                      aria-label={`Close position ${position.ticket}`}
                    >
                      <X size={12} />
                    </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dialog}
      {copyTrade && (
        <CopyTradeDialog
          trade={copyTrade}
          onClose={() => setCopyTrade(null)}
        />
      )}
      {editingTrade && (
        <Mt5OrderEditorDialog
          trade={editingTrade}
          onClose={() => setEditingTrade(null)}
        />
      )}
      </>
    );
  }

  if (replayTrading.active) {
    const replayPositions = replayTrading.positions.filter(
      (position) => Math.abs(position.netQuantity) > 1e-12,
    );
    const pending = replayTrading.orders.filter(
      (order) => order.status === "pending" || order.status === "partially_filled",
    );
    return (
      <>
      <div className="min-w-0 flex-1 overflow-auto bg-terminal-panel">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-terminal-panel text-ink-faint shadow-[inset_0_-1px_0_var(--border)]">
            <tr className="[&>th]:h-9 [&>th]:px-3 [&>th]:text-left [&>th]:text-[11px] [&>th]:font-medium [&>th]:whitespace-nowrap">
              <th>Symbol</th><th>Side</th><th>Type</th><th>Qty</th><th>Entry</th>
              <th>SL</th><th>TP</th><th className="text-right">P/L</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {replayPositions.length === 0 && pending.length === 0 && (
              <EmptyRow
                title="No replay positions"
                description="Orders and fills are isolated to this replay session."
              />
            )}
            {replayPositions.map((position) => {
              const side = position.netQuantity > 0 ? "long" : "short";
              const prec = findMarketSymbol(catalog, position.symbol)?.pricePrecision ?? 2;
              const entryOrder = [...replayTrading.orders].reverse().find(
                (order) => order.trackId === position.trackId && order.status === "filled" &&
                  ((position.netQuantity > 0 && order.side === "buy") ||
                    (position.netQuantity < 0 && order.side === "sell")),
              );
              const editBracket = () => {
                if (!entryOrder) return;
                void requestPrompt({
                  title: "Replay stop loss",
                  description: "Leave blank to remove the stop loss.",
                  label: "Stop loss",
                  defaultValue: position.stopLoss?.toString() ?? "",
                  placeholder: "Optional price",
                  confirmLabel: "Next",
                }).then((stopText) => {
                  if (stopText == null) return;
                  void requestPrompt({
                    title: "Replay take profit",
                    description: "Leave blank to remove the take profit.",
                    label: "Take profit",
                    defaultValue: position.takeProfit?.toString() ?? "",
                    placeholder: "Optional price",
                    confirmLabel: "Save bracket",
                  }).then((targetText) => {
                    if (targetText == null) return;
                    const stopLoss = stopText.trim() ? Number(stopText) : undefined;
                    const takeProfit = targetText.trim() ? Number(targetText) : undefined;
                    if ((stopLoss != null && (!Number.isFinite(stopLoss) || stopLoss <= 0)) ||
                      (takeProfit != null && (!Number.isFinite(takeProfit) || takeProfit <= 0))) return;
                    void replayTrading.updateBracket(entryOrder.id, stopLoss, takeProfit);
                  });
                });
              };
              return (
                <tr key={position.id} className="border-b border-terminal-border/70 transition-colors hover:bg-terminal-panel-3 [&>td]:h-10 [&>td]:px-3 [&>td]:whitespace-nowrap">
                  <td className="font-semibold text-ink">{position.symbol}</td>
                  <td><SidePill side={side} /></td>
                  <td className="text-ink-muted">market</td>
                  <td className="tabular">{Math.abs(position.netQuantity).toFixed(4)}</td>
                  <td className="tabular">{fmtPrice(position.averagePrice, prec)}</td>
                  <td className="tabular text-ink-muted">{position.stopLoss ? fmtPrice(position.stopLoss, prec) : "-"}</td>
                  <td className="tabular text-ink-muted">{position.takeProfit ? fmtPrice(position.takeProfit, prec) : "-"}</td>
                  <td className="tabular text-right" style={{ color: position.unrealizedPnl >= 0 ? "var(--bull)" : "var(--bear)" }}>{fmtMoney(position.unrealizedPnl)}</td>
                  <td><span className="rounded-sm bg-bull/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-bull">open</span></td>
                  <td className="text-right"><div className="flex items-center justify-end gap-1">
                    <button disabled={!entryOrder} onClick={editBracket} title="Edit replay bracket" className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink disabled:opacity-40"><Pencil size={11} /></button>
                    <button onClick={() => void replayTrading.close(position.id, 0.5)} className="inline-flex h-7 min-w-7 items-center justify-center rounded-sm px-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink">1/2</button>
                    <button onClick={() => void replayTrading.close(position.id)} className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"><X size={12} /></button>
                  </div></td>
                </tr>
              );
            })}
            {pending.map((order) => {
              const symbol = replayTrading.symbol ?? "Replay";
              const price = order.limitPrice ?? order.stopPrice ?? 0;
              const prec = findMarketSymbol(catalog, symbol)?.pricePrecision ?? 5;
              return (
                <tr key={order.id} className="border-b border-terminal-border/70 transition-colors hover:bg-terminal-panel-3 [&>td]:h-10 [&>td]:px-3 [&>td]:whitespace-nowrap">
                  <td className="font-semibold text-ink">{symbol}</td>
                  <td><SidePill side={order.side === "buy" ? "long" : "short"} /></td>
                  <td className="capitalize text-ink-muted">{order.orderType}</td>
                  <td className="tabular">{(order.quantity - order.filledQuantity).toFixed(4)}</td>
                  <td className="tabular">{fmtPrice(price, prec)}</td>
                  <td className="tabular text-ink-muted">{order.stopLoss ? fmtPrice(order.stopLoss, prec) : "-"}</td>
                  <td className="tabular text-ink-muted">{order.takeProfit ? fmtPrice(order.takeProfit, prec) : "-"}</td>
                  <td className="text-right text-ink-faint">-</td>
                  <td><span className="rounded-sm bg-choch/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-choch">pending</span></td>
                  <td className="text-right"><button onClick={() => void replayTrading.cancel(order.id)} className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"><Ban size={12} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dialog}
      </>
    );
  }

  return (
    <>
    <div className="min-w-0 flex-1 overflow-auto bg-terminal-panel">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-terminal-panel text-ink-faint shadow-[inset_0_-1px_0_var(--border)]">
          <tr className="[&>th]:h-9 [&>th]:px-3 [&>th]:text-left [&>th]:text-[11px] [&>th]:font-medium [&>th]:whitespace-nowrap">
            <th>Symbol</th>
            <th>Side</th>
            <th>Type</th>
            <th>Qty</th>
            <th>Entry</th>
            <th>SL</th>
            <th>TP</th>
            <th className="text-right">P/L</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {live.length === 0 && (
            <EmptyRow
              title="No open positions"
              description="Place an order from the ticket or use the hotkeys."
              hotkeys
            />
          )}
          {live.map((p) => {
            const prec = findMarketSymbol(catalog, p.symbol)?.pricePrecision ?? 2;
            const pnl = p.status === "open" ? p.unrealizedPnl : 0;
            return (
              <tr
                key={p.id}
                className="border-b border-terminal-border/70 transition-colors hover:bg-terminal-panel-3 [&>td]:h-10 [&>td]:px-3 [&>td]:whitespace-nowrap"
              >
                <td className="font-semibold text-ink">{p.symbol}</td>
                <td>
                  <SidePill side={p.side} />
                </td>
                <td className="capitalize text-ink-muted">{p.type}</td>
                <td className="tabular">{p.remaining.toFixed(4)}</td>
                <td className="tabular">{fmtPrice(p.entry, prec)}</td>
                <td className="tabular text-ink-muted">
                  {p.stopLoss ? fmtPrice(p.stopLoss, prec) : "-"}
                </td>
                <td className="tabular text-ink-muted">
                  {p.takeProfit ? fmtPrice(p.takeProfit, prec) : "-"}
                </td>
                <td
                  className="tabular text-right"
                  style={{ color: pnl >= 0 ? "var(--bull)" : "var(--bear)" }}
                >
                  {p.status === "open" ? fmtMoney(pnl) : "-"}
                </td>
                <td>
                  <span
                    className={cn(
                      "rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                      p.status === "open"
                        ? "bg-bull/15 text-bull"
                        : "bg-choch/15 text-choch",
                    )}
                  >
                    {p.status}
                  </span>
                </td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    {p.status === "open" && (
                      <>
                        <button
                          onClick={() =>
                            closePosition({ id: p.id, fraction: 0.5 })
                          }
                          className="inline-flex h-7 min-w-7 items-center justify-center rounded-sm px-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink"
                          title="Close 50%"
                        >
                          1/2
                        </button>
                        <button
                          onClick={() =>
                            closePosition({ id: p.id, fraction: 1 })
                          }
                          className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"
                          title="Close 100%"
                        >
                          <X size={12} />
                        </button>
                      </>
                    )}
                    {p.status === "pending" && (
                      <button
                        onClick={() => cancelPending(p.id)}
                        title="Cancel"
                        className="inline-flex size-7 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-bear/15 hover:text-bear"
                      >
                        <Ban size={12} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {live.some((p) => p.status === "pending") && (
        <div className="px-3 py-2 text-[11px] text-ink-faint">
          Pending orders fill as replay reveals price -{" "}
          {fmtDateTime(tradeTime)}
        </div>
      )}
    </div>
    {dialog}
    </>
  );
}

function SidePill({ side }: { side: "long" | "short" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase",
        side === "long" ? "bg-bull/15 text-bull" : "bg-bear/15 text-bear",
      )}
    >
      {side === "long" ? "Long" : "Short"}
    </span>
  );
}

function EmptyRow({
  title,
  description,
  hotkeys = false,
}: {
  title: string;
  description: string;
  hotkeys?: boolean;
}) {
  return (
    <tr>
      <td colSpan={10} className="px-6 py-16">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-terminal-panel-3 text-ink-faint">
            <Activity size={18} aria-hidden="true" />
          </span>
          <strong className="mt-1 text-[13px] font-semibold text-ink">
            {title}
          </strong>
          <span className="max-w-sm text-xs leading-5 text-ink-faint">
            {description}
          </span>
          {hotkeys && (
            <span className="mt-1 flex items-center gap-3 text-[11px] text-ink-faint">
              {[
                ["B", "Buy"],
                ["S", "Sell"],
              ].map(([key, label]) => (
                <span key={key} className="inline-flex items-center gap-1">
                  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[3px] border border-terminal-border-strong px-1 font-sans text-[11px] font-semibold text-ink-muted">
                    {key}
                  </kbd>
                  <span>{label}</span>
                </span>
              ))}
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}
