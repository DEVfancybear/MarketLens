"use client";

import { useMemo, useState } from "react";
import { useSetAtom } from "jotai";
import { AlertTriangle, ArrowLeft, X } from "@/components/ui/icons";
import { modifyMt5OrderAtom } from "@/store/mt5Store";
import { makeClientCommandId } from "@/services/execution/identifiers";
import { getMarketSymbol } from "@/services/market-data/symbols";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { fmtPrice } from "@/utils/format";
import type {
  Mt5ModifyRequest,
  Mt5PendingOrder,
  Mt5Position,
} from "@/types/mt5";

export type EditableMt5Trade =
  | { kind: "position"; position: Mt5Position }
  | { kind: "pendingOrder"; order: Mt5PendingOrder };

interface EditorValues {
  entry?: number;
  sl: number;
  tp: number;
}

export function Mt5OrderEditorDialog({
  trade,
  onClose,
}: {
  trade: EditableMt5Trade;
  onClose: () => void;
}) {
  const modify = useSetAtom(modifyMt5OrderAtom);
  const isPending = trade.kind === "pendingOrder";
  const item = isPending ? trade.order : trade.position;
  const precision = getMarketSymbol(item.symbol)?.pricePrecision ?? 2;
  const initialEntry = isPending ? trade.order.price : trade.position.openPrice;
  const [entry, setEntry] = useState(fmtPrice(initialEntry, precision));
  const [sl, setSl] = useState(
    item.sl != null ? fmtPrice(item.sl, precision) : "",
  );
  const [tp, setTp] = useState(
    item.tp != null ? fmtPrice(item.tp, precision) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<EditorValues | null>(null);
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog();

  const title = isPending ? "Edit pending MT5 order" : "Edit MT5 protection";
  const side = isPending ? trade.order.side : trade.position.side;
  const summary = useMemo(
    () => `${item.symbol} · ${side.toUpperCase()} · #${item.ticket}`,
    [item.symbol, item.ticket, side],
  );

  const validate = (): EditorValues | null => {
    const parsedEntry = Number(entry);
    const parsedSl = sl.trim() === "" ? 0 : Number(sl);
    const parsedTp = tp.trim() === "" ? 0 : Number(tp);
    if (isPending && (!Number.isFinite(parsedEntry) || parsedEntry <= 0)) {
      setError("Pending entry must be a positive price.");
      return null;
    }
    if (
      !Number.isFinite(parsedSl) ||
      parsedSl < 0 ||
      !Number.isFinite(parsedTp) ||
      parsedTp < 0
    ) {
      setError("SL and TP must be positive prices, or blank to remove.");
      return null;
    }
    const reference = isPending ? parsedEntry : trade.position.currentPrice;
    const isLong = side === "buy" || side === "long";
    if (
      (parsedSl > 0 && (isLong ? parsedSl >= reference : parsedSl <= reference)) ||
      (parsedTp > 0 && (isLong ? parsedTp <= reference : parsedTp >= reference))
    ) {
      setError(
        `For ${isLong ? "long/buy" : "short/sell"}, SL and TP must stay on opposite sides of ${isPending ? "entry" : "current price"}.`,
      );
      return null;
    }
    setError(null);
    return {
      ...(isPending ? { entry: parsedEntry } : {}),
      sl: parsedSl,
      tp: parsedTp,
    };
  };

  const openReview = () => {
    const values = validate();
    if (values) setReview(values);
  };
  const submit = () => {
    if (!review) return;
    const request: Mt5ModifyRequest = {
      clientOrderId: makeClientCommandId("exec_modify"),
      ticket: item.ticket,
      target: isPending ? "pendingOrder" : "position",
      ...(review.entry != null ? { price: review.entry } : {}),
      sl: review.sl,
      tp: review.tp,
    };
    if (modify(request)) onClose();
  };

  return (
    <div
      className="platform-dialog-overlay fixed inset-0 z-1200 flex items-end justify-center bg-(--scrim) p-3 sm:items-center"
      data-chart-ui
    >
      <div
        ref={dialogRef}
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mt5-order-editor-title"
        className="tv-dialog platform-dialog w-full max-w-[440px]"
      >
        <div
          data-dialog-header
          {...dragHandleProps}
          className={`tv-dialog-header shrink-0 ${dragHandleClassName}`}
        >
          <div className="min-w-0 py-3">
            <div
              id="mt5-order-editor-title"
              className="tv-dialog-title truncate"
            >
              {review ? "Review MT5 modification" : title}
            </div>
            <div className="truncate text-[12px] text-ink-faint">{summary}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink"
            aria-label="Close MT5 order editor"
          >
            <X size={22} strokeWidth={1.7} />
          </button>
        </div>

        {review ? (
          <div data-dialog-body className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-1">
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[14px]">
              <Summary label="Entry" value={isPending ? fmtPrice(review.entry ?? 0, precision) : "Filled · unchanged"} />
              <Summary label="SL" value={review.sl > 0 ? fmtPrice(review.sl, precision) : "Remove"} />
              <Summary label="TP" value={review.tp > 0 ? fmtPrice(review.tp, precision) : "Remove"} />
              <Summary label="Ticket" value={`#${item.ticket}`} />
            </div>
            <div className="flex gap-2 rounded-[6px] bg-amber-400/10 px-3 py-2.5 text-[14px] leading-5 text-amber-300">
              <AlertTriangle className="mt-0.5 shrink-0" size={16} />
              This sends a live broker command. The chart updates only after the
              signed MT5 snapshot confirms the change.
            </div>
          </div>
        ) : (
          <div data-dialog-body className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-1">
            <PriceField
              label="Entry"
              value={entry}
              onChange={setEntry}
              disabled={!isPending}
              hint={
                isPending
                  ? "Pending entry can be modified in place."
                  : "A filled position entry is broker-immutable."
              }
            />
            <PriceField
              label="Stop loss"
              value={sl}
              onChange={setSl}
              placeholder="Blank removes SL"
            />
            <PriceField
              label="Take profit"
              value={tp}
              onChange={setTp}
              placeholder="Blank removes TP"
            />
            {error && (
              <div role="alert" className="rounded-[6px] bg-bear/10 px-3 py-2 text-[14px] text-bear">
                {error}
              </div>
            )}
          </div>
        )}

        <div
          data-dialog-footer
          className="tv-dialog-footer justify-end pb-[env(safe-area-inset-bottom)]"
        >
          {review ? (
            <button
              type="button"
              onClick={() => setReview(null)}
              className="tv-button tv-button-secondary"
            >
              <ArrowLeft size={16} />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="tv-button tv-button-secondary"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={review ? submit : openReview}
            className="tv-button tv-button-primary"
          >
            {review ? "Send live modification" : "Review changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PriceField({
  label,
  value,
  onChange,
  disabled = false,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[14px] text-ink-muted">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        className="tv-input w-full tabular-nums placeholder:text-ink-faint disabled:cursor-not-allowed"
      />
      {hint && <span className="mt-1 block text-[12px] leading-4 text-ink-faint">{hint}</span>}
    </label>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 justify-between gap-2">
      <span className="text-ink-muted">{label}</span>
      <strong className="truncate text-right font-normal text-ink">{value}</strong>
    </div>
  );
}
