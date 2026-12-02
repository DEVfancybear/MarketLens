"use client";
import type { Mt5CloseAllRequest, Mt5OrderRequest } from "@/types/mt5";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { fmtPrice } from "@/utils/format";
import { X } from "@/components/ui/icons";

type ConfirmPayload =
  | { kind: "order"; order: Mt5OrderRequest }
  | { kind: "closeAll"; request: Mt5CloseAllRequest };

export function LiveOrderConfirmDialog({
  payload,
  precision,
  onCancel,
  onConfirm,
}: {
  payload: ConfirmPayload | null;
  precision: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog();

  if (!payload) return null;

  const isOrder = payload.kind === "order";
  const title = isOrder ? "Confirm MT5 order" : "Confirm MT5 close all";

  return (
    <div className="platform-dialog-overlay fixed inset-0 z-1200 flex items-end justify-center bg-(--scrim) p-3 sm:items-center" data-chart-ui>
      <div
        ref={dialogRef}
        style={dialogStyle}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="live-order-confirm-title"
        className="tv-dialog platform-dialog w-full max-w-[420px]"
      >
        <div
          data-dialog-header
          {...dragHandleProps}
          className={`tv-dialog-header shrink-0 ${dragHandleClassName}`}
        >
          <div id="live-order-confirm-title" className="tv-dialog-title min-w-0 truncate">{title}</div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink"
            aria-label="Cancel live order"
          >
            <X size={22} strokeWidth={1.7} />
          </button>
        </div>
        <div data-dialog-body className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-1 text-[14px] leading-6 text-ink-muted">
          {isOrder ? (
            <OrderSummary order={payload.order} precision={precision} />
          ) : (
            <div>
              This will send a live close-all command
              {payload.request.chartSymbol ? ` for ${payload.request.chartSymbol}` : ""}.
            </div>
          )}
          <div className="rounded-[6px] bg-bear/10 px-3 py-2.5 text-[14px] leading-5 text-bear">
            The broker account is authoritative. The app waits for signed EA execution events
            before updating live positions.
          </div>
        </div>
        <div data-dialog-footer className="tv-dialog-footer justify-end pb-[env(safe-area-inset-bottom)]">
          <button
            type="button"
            onClick={onCancel}
            className="tv-button tv-button-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="tv-button border-bear bg-bear text-white hover:opacity-90"
          >
            Send live command
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderSummary({
  order,
  precision,
}: {
  order: Mt5OrderRequest;
  precision: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
      <Summary label="Symbol" value={`${order.chartSymbol} -> ${order.brokerSymbol}`} />
      <Summary label="Side" value={order.side.toUpperCase()} />
      <Summary label="Type" value={order.type} />
      <Summary label="Volume" value={order.volume.toFixed(4)} />
      <Summary
        label="Entry"
        value={order.price != null ? fmtPrice(order.price, precision) : "market"}
      />
      <Summary label="SL" value={order.sl != null ? fmtPrice(order.sl, precision) : "-"} />
      <Summary label="TP" value={order.tp != null ? fmtPrice(order.tp, precision) : "-"} />
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 justify-between gap-2">
      <span className="text-ink-muted">{label}</span>
      <span className="truncate text-right text-ink">{value}</span>
    </div>
  );
}
