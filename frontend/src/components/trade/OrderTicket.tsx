"use client";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  priceAtom,
  equityAtom,
  placeOrderAtom,
  closeAllAtom,
  orderPrefillAtom,
} from "@/store/tradeStore";
import {
  closeAllMt5Atom,
  executionModeAtom,
  mt5AccountAtom,
  mt5RequireConfirmationAtom,
  mt5RiskSnapshotAtom,
  mt5StatusAtom,
  mt5SymbolInfoAtom,
  placeMt5OrderAtom,
} from "@/store/mt5Store";
import { useAtomValue, useSetAtom } from "jotai";
import { symbolAtom } from "@/store/chartStore";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import { useQuote } from "@/hooks/useQuote";
import { computeRisk } from "@/services/tradeEngine";
import { getDefaultMt5SymbolInfo } from "@/services/mt5/symbolMapping";
import {
  computeMt5PositionRiskMetrics,
  formatPositionVolume,
  normalizePositionVolume,
  type Mt5AccountBasis,
  type Mt5CommissionType,
  type Mt5PositionRiskMetrics,
} from "@/services/positionLotSizing";
import {
  formatTicketRatio,
  formatTicketSize,
  parseTicketNumber,
  ticketLotOverride,
  type TicketLotMode,
} from "./tradeTicketMath";
import {
  makeClientCommandId,
  normalizeOrderSide,
} from "@/services/execution/identifiers";
import { fmtMoney, fmtPrice } from "@/utils/format";
import { on } from "@/utils/bus";
import { cn } from "@/utils/cn";
import { AlertTriangle, Info, X } from "@/components/ui/icons";
import type { OrderPrefill, OrderType, Side } from "@/types";
import type { Mt5CloseAllRequest, Mt5OrderRequest } from "@/types/mt5";
import { LiveOrderConfirmDialog } from "./LiveOrderConfirmDialog";
import { useReplayTrading } from "@/store/replayTradingClientStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { selectedExecutionAccountAtom } from "@/store/executionRegistryStore";
import { getExecutionPropRisk } from "@/services/api/resources/executionApi";
import {
  defaultOrderRiskPercent,
  PROP_ACCOUNT_DEFAULT_RISK_PERCENT,
  STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT,
} from "@/services/execution/orderRiskDefaults";

const ORDER_TYPES: OrderType[] = ["market", "limit", "stop"];

interface TicketFields {
  symbol: string;
  type: OrderType;
  entry: string;
  sl: string;
  tp: string;
  riskUnit: "%" | "amount";
  risk: string;
}

function ticketOrder(fields: TicketFields, side: Side) {
  return {
    symbol: fields.symbol,
    side,
    type: fields.type,
    price: fields.type === "market" ? undefined : parseTicketNumber(fields.entry),
    stopLoss: parseTicketNumber(fields.sl),
    takeProfit: parseTicketNumber(fields.tp),
    riskPct: fields.riskUnit === "%" ? parseTicketNumber(fields.risk) ?? 1 : 1,
  };
}

function formatRiskPercent(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

/** Order ticket: type, entry/SL/TP, risk%, with live position sizing. */
export function OrderTicket({
  variant = "desktop",
}: {
  variant?: "desktop" | "mobile" | "workspace";
}) {
  const symbol = useAtomValue(symbolAtom);
  const price = useAtomValue(priceAtom);
  const equity = useAtomValue(equityAtom);
  const orderPrefill = useAtomValue(orderPrefillAtom);
  const place = useSetAtom(placeOrderAtom);
  const closeAll = useSetAtom(closeAllAtom);
  const executionMode = useAtomValue(executionModeAtom);
  const mt5Status = useAtomValue(mt5StatusAtom);
  const mt5SymbolInfo = useAtomValue(mt5SymbolInfoAtom);
  const mt5Account = useAtomValue(mt5AccountAtom);
  const mt5RiskSnapshot = useAtomValue(mt5RiskSnapshotAtom);
  const selectedExecutionAccount = useAtomValue(selectedExecutionAccountAtom);
  const requireMt5Confirmation = useAtomValue(mt5RequireConfirmationAtom);
  const placeMt5 = useSetAtom(placeMt5OrderAtom);
  const closeAllMt5 = useSetAtom(closeAllMt5Atom);
  const replayTrading = useReplayTrading();
  const isolatedReplay = Boolean(useReplayClientProjection().snapshot);
  const replayMode = replayTrading.active && executionMode === "simulator";
  const replayPreparing = isolatedReplay && !replayMode;
  const simulatorPrice = replayMode ? replayTrading.price : price;
  const simulatorEquity = replayMode
    ? replayTrading.account?.equity ?? equity
    : equity;
  const quote = useQuote(symbol);
  const initialDefaultRisk =
    executionMode === "mt5"
      ? PROP_ACCOUNT_DEFAULT_RISK_PERCENT
      : STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT;

  const marketSymbol = useMarketSymbol(symbol);
  const prec = marketSymbol?.pricePrecision ?? 2;
  const [type, setType] = useState<OrderType>("market");
  const [entry, setEntry] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [risk, setRisk] = useState(() => formatRiskPercent(initialDefaultRisk));
  const riskSourceRef = useRef<"default" | "explicit">("default");
  const activeDefaultRiskRef = useRef(initialDefaultRisk);
  // Same value for render (the risk placeholder); the ref serves the handlers.
  const [activeDefaultRisk, setActiveDefaultRisk] = useState(initialDefaultRisk);
  const [riskUnit, setRiskUnit] = useState<"%" | "amount">("%");
  const [accountBasis, setAccountBasis] = useState<Mt5AccountBasis>("equity");
  const [commission, setCommission] = useState("");
  const [commissionType, setCommissionType] =
    useState<Mt5CommissionType>("currency");
  const [plannedSide, setPlannedSide] = useState<Side | null>(null);
  const [sourceDrawingId, setSourceDrawingId] = useState<string | null>(null);
  const [mt5Lot, setMt5Lot] = useState("");
  const [mt5LotMode, setMt5LotMode] = useState<TicketLotMode>("auto");
  const [pendingLive, setPendingLive] = useState<
    | { kind: "order"; order: Mt5OrderRequest }
    | { kind: "closeAll"; request: Mt5CloseAllRequest }
    | null
  >(null);

  const buildOrder = (side: Side) =>
    ticketOrder({ symbol, type, entry, sl, tp, riskUnit, risk }, side);

  const simulatorMetrics = useMemo(
    () =>
      computeRisk(
        ticketOrder({ symbol, type, entry, sl, tp, riskUnit, risk }, "long"),
        simulatorPrice,
        simulatorEquity,
      ),
    [symbol, type, entry, sl, tp, riskUnit, risk, simulatorPrice, simulatorEquity],
  );
  const activeSymbolInfo = mt5SymbolInfo[symbol];
  const sizingSymbolInfo = useMemo(
    () => {
      if (activeSymbolInfo) return activeSymbolInfo;
      const fallback = getDefaultMt5SymbolInfo(symbol);
      const marketTickSize = marketSymbol?.tickSize;
      return marketTickSize ? { ...fallback, tickSize: marketTickSize } : fallback;
    },
    [activeSymbolInfo, marketSymbol, symbol],
  );
  const mt5SizingBase = useMemo(
    () => ({
      stopPrice: parseTicketNumber(sl),
      targetPrice: parseTicketNumber(tp),
      riskValue: parseTicketNumber(risk) ?? 1,
      riskUnit,
      accountBasis,
      existingRiskMoney: mt5RiskSnapshot?.openRiskAtStops,
      balance: mt5Account?.balance,
      equity: mt5Account?.equity ?? equity,
      freeMargin: mt5Account?.freeMargin,
      leverage: mt5Account?.leverage,
      accountCurrency: mt5Account?.currency,
      commission: parseTicketNumber(commission),
      commissionType,
      bidPrice: quote?.bid,
      askPrice: quote?.ask,
      symbolInfo: sizingSymbolInfo,
      volumeOverride: ticketLotOverride(mt5LotMode, mt5Lot),
    }),
    [
      accountBasis,
      commission,
      commissionType,
      equity,
      mt5Account?.balance,
      mt5Account?.currency,
      mt5Account?.equity,
      mt5Account?.freeMargin,
      mt5Account?.leverage,
      mt5Lot,
      mt5LotMode,
      mt5RiskSnapshot?.openRiskAtStops,
      quote?.ask,
      quote?.bid,
      risk,
      riskUnit,
      sl,
      sizingSymbolInfo,
      tp,
    ],
  );
  const calculateMt5MetricsForSide = useCallback((side: Side): Mt5PositionRiskMetrics => {
    const marketEntry =
      side === "short" ? quote?.bid ?? price : quote?.ask ?? price;
    return computeMt5PositionRiskMetrics({
      ...mt5SizingBase,
      entryPrice:
        type === "market" ? marketEntry : parseTicketNumber(entry),
      side,
    });
  }, [entry, mt5SizingBase, price, quote?.ask, quote?.bid, type]);
  const metrics = useMemo(() => {
    if (executionMode !== "mt5") return simulatorMetrics;
    return calculateMt5MetricsForSide(plannedSide ?? "long");
  }, [
    executionMode,
    plannedSide,
    simulatorMetrics,
    calculateMt5MetricsForSide,
  ]);

  const buildMt5Order = (side: Side): Mt5OrderRequest => {
    const info = mt5SymbolInfo[symbol] ?? sizingSymbolInfo;
    const sideMetrics = calculateMt5MetricsForSide(side);
    const volume = normalizePositionVolume(sideMetrics.positionSize, info);
    return {
      clientOrderId: makeClientCommandId(),
      chartSymbol: symbol,
      brokerSymbol: info?.brokerSymbol ?? symbol,
      side: normalizeOrderSide(side),
      type,
      volume,
      price: type === "market" ? undefined : parseTicketNumber(entry),
      marketPrice:
        type === "market"
          ? side === "short"
            ? quote?.bid ?? price
            : quote?.ask ?? price
          : undefined,
      sl: parseTicketNumber(sl),
      tp: parseTicketNumber(tp),
      comment: "SMC terminal",
      ...(sourceDrawingId ? { drawingId: sourceDrawingId } : {}),
    };
  };

  const submit = (side: Side) => {
    if (replayPreparing) return;
    if (type !== "market" && !parseTicketNumber(entry)) return;
    if (executionMode === "mt5") {
      const order = buildMt5Order(side);
      if (mt5Status !== "connected" || !mt5SymbolInfo[symbol]) {
        placeMt5(order);
        return;
      }
      if (requireMt5Confirmation) setPendingLive({ kind: "order", order });
      else placeMt5(order);
      return;
    }
    if (replayMode) {
      void replayTrading.place(buildOrder(side), metrics.positionSize);
      return;
    }
    place(buildOrder(side));
  };

  const requestCloseAll = () => {
    if (replayPreparing) return;
    if (executionMode === "mt5") {
      const info = mt5SymbolInfo[symbol];
      const request: Mt5CloseAllRequest = {
        clientOrderId: makeClientCommandId("exec_close_all"),
        chartSymbol: symbol,
        brokerSymbol: info?.brokerSymbol ?? symbol,
      };
      if (mt5Status !== "connected") {
        closeAllMt5(request);
        return;
      }
      if (requireMt5Confirmation) setPendingLive({ kind: "closeAll", request });
      else closeAllMt5(request);
      return;
    }
    if (replayMode) void replayTrading.closeAll();
    else closeAll();
  };

  // Quick-trade hotkeys (B / S / X) use the current ticket settings.
  const onTradeHotkey = useEffectEvent((action: "buy" | "sell" | "close") => {
    if (action === "close") requestCloseAll();
    else submit(action === "buy" ? "long" : "short");
  });
  useEffect(() => {
    const offB = on("trade:buy", () => onTradeHotkey("buy"));
    const offS = on("trade:sell", () => onTradeHotkey("sell"));
    const offX = on("trade:close", () => onTradeHotkey("close"));
    return () => {
      offB();
      offS();
      offX();
    };
  }, []);

  const confirmLive = () => {
    if (!pendingLive) return;
    if (pendingLive.kind === "order") placeMt5(pendingLive.order);
    else closeAllMt5(pendingLive.request);
    setPendingLive(null);
  };
  const formatTicketNumber = useMemo(
    () => (value: number) => fmtPrice(value, prec),
    [prec],
  );
  useEffect(() => {
    let active = true;
    const accountId =
      executionMode === "mt5"
        ? selectedExecutionAccount?.id ?? mt5Account?.accountId
        : undefined;
    const failSafeDefault =
      executionMode === "mt5"
        ? PROP_ACCOUNT_DEFAULT_RISK_PERCENT
        : STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT;

    riskSourceRef.current = "default";
    activeDefaultRiskRef.current = failSafeDefault;
    setActiveDefaultRisk(failSafeDefault);
    setRiskUnit("%");
    setRisk(formatRiskPercent(failSafeDefault));
    if (!accountId) {
      return () => {
        active = false;
      };
    }

    const refreshAccountDefault = () => {
      void getExecutionPropRisk(accountId)
        .then((guard) => {
          if (!active) return;
          const nextDefault = defaultOrderRiskPercent(Boolean(guard.assignment));
          activeDefaultRiskRef.current = nextDefault;
          setActiveDefaultRisk(nextDefault);
          if (riskSourceRef.current === "default") {
            setRisk(formatRiskPercent(nextDefault));
          }
        })
        .catch(() => {
          // Unknown classification remains on the conservative 0.1% default.
        });
    };
    refreshAccountDefault();
    const timer = window.setInterval(refreshAccountDefault, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [executionMode, mt5Account?.accountId, selectedExecutionAccount?.id]);

  const applyPrefill = (prefill: OrderPrefill) => {
    setPlannedSide(prefill.side ?? null);
    setSourceDrawingId(
      prefill.source === "position-drawing" ? prefill.drawingId ?? null : null,
    );
    if (prefill.type) setType(prefill.type);
    if (prefill.price != null) setEntry(formatTicketNumber(prefill.price));
    if (prefill.stopLoss != null) setSl(formatTicketNumber(prefill.stopLoss));
    if (prefill.takeProfit != null) setTp(formatTicketNumber(prefill.takeProfit));
    if (prefill.riskPct != null) {
      setRiskUnit("%");
      riskSourceRef.current = prefill.riskPctIsDefault
        ? "default"
        : "explicit";
      setRisk(
        formatRiskPercent(
          prefill.riskPctIsDefault
            ? activeDefaultRiskRef.current
            : prefill.riskPct,
        ),
      );
    }
    if (prefill.quantity != null && Number.isFinite(prefill.quantity)) {
      setMt5LotMode("manual");
      setMt5Lot(formatPositionVolume(prefill.quantity, sizingSymbolInfo));
    } else if (prefill.source === "position-drawing") {
      setMt5LotMode("auto");
      setMt5Lot("");
    }
  };
  const sizeTitle =
    executionMode === "mt5"
      ? [
          `MT5 max lot: ${sizingSymbolInfo.maxLot}`,
          sizingSymbolInfo.brokerMaxLot != null ? `broker max: ${sizingSymbolInfo.brokerMaxLot}` : undefined,
          "Risk = stop loss + round-trip commission",
          "Volume is floored to the broker lot step",
        ]
          .filter(Boolean)
          .join(" | ")
      : undefined;
  const sizingWarnings =
    executionMode === "mt5" && "warnings" in metrics
      ? (metrics as Mt5PositionRiskMetrics).warnings
      : [];

  // Pre-fill the ticket from persistent atoms. This path also works when the
  // Trade tab was not mounted yet; the producer can switch to the Trade tab
  // after setting the atom and the newly mounted ticket still receives data.
  const onPrefill = useEffectEvent((prefill: OrderPrefill) => applyPrefill(prefill));
  const prefillVersion = orderPrefill?.version;
  const prefillFromAtom = useEffectEvent(() => {
    if (orderPrefill) applyPrefill(orderPrefill);
  });
  useEffect(() => {
    prefillFromAtom();
  }, [prefillVersion]);

  // Backward-compatible event-bus prefill for older chart/menu callers.
  useEffect(() => {
    const off = on("trade:prefill", (detail) => {
      onPrefill(detail as OrderPrefill);
    });
    return off;
  }, []);

  const liveMode = executionMode === "mt5";
  // The simulator price follows the chart feed; before the chart has painted
  // (Trade workspace opened first) the shared quote is the only live price.
  const displayPrice =
    simulatorPrice > 0 || replayMode ? simulatorPrice : quote?.last ?? 0;
  const hasPrice = displayPrice > 0;
  const bidPrice = replayMode ? displayPrice : quote?.bid ?? displayPrice;
  const askPrice = replayMode ? displayPrice : quote?.ask ?? displayPrice;
  const spread =
    !replayMode && quote?.bid != null && quote?.ask != null
      ? Math.max(0, quote.ask - quote.bid)
      : null;
  const changePct = replayMode ? undefined : quote?.changePct;
  const modeLabel = liveMode ? "Live" : replayMode ? "Replay" : "Paper";
  const setRiskExplicit = (value: string) => {
    riskSourceRef.current = "explicit";
    setRisk(value);
  };

  return (
    <div
      data-order-ticket={variant}
      className={cn(
        "flex shrink-0 flex-col bg-terminal-panel text-ink",
        variant === "desktop"
          ? "w-[272px] border-r border-terminal-border"
          : variant === "workspace"
            ? "h-full w-full overflow-y-auto"
            : "mobile-order-ticket w-full",
      )}
    >
      <header className="flex items-start justify-between gap-3 border-b border-terminal-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">{symbol}</span>
            {plannedSide && (
              <span
                className={cn(
                  "shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                  plannedSide === "long"
                    ? "bg-bull/15 text-bull"
                    : "bg-bear/15 text-bear",
                )}
              >
                {plannedSide}
              </span>
            )}
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-ink-faint">
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
                liveMode
                  ? "bg-bear/15 text-bear"
                  : replayMode
                    ? "bg-choch/15 text-choch"
                    : "bg-brand/15 text-brand",
              )}
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-current"
              />
              {modeLabel}
            </span>
            {marketSymbol && (
              <span className="truncate">
                {marketSymbol.name} · {marketSymbol.exchange}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="tabular text-base font-semibold leading-5">
            {hasPrice ? fmtPrice(displayPrice, prec) : "—"}
          </div>
          {changePct != null && Number.isFinite(changePct) && (
            <div
              className={cn(
                "tabular mt-0.5 text-[11px] font-medium",
                changePct >= 0 ? "text-bull" : "text-bear",
              )}
            >
              {changePct >= 0 ? "+" : ""}
              {changePct.toFixed(2)}%
            </div>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-4 p-4">
        <div
          role="tablist"
          aria-label="Order type"
          className="grid grid-cols-3 gap-1 rounded-md bg-terminal-panel-3 p-1"
        >
          {ORDER_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={type === t}
              onClick={() => setType(t)}
              className={cn(
                "h-8 rounded-sm text-xs font-medium capitalize transition-colors focus-ring",
                type === t
                  ? "bg-terminal-hover text-ink shadow-[0_1px_2px_rgb(0_0_0/0.35)]"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {type !== "market" && (
            <TradeInput
              label="Entry price"
              value={entry}
              onChange={setEntry}
              placeholder={hasPrice ? fmtPrice(displayPrice, prec) : undefined}
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <TradeInput
              label="Stop loss"
              value={sl}
              onChange={setSl}
              placeholder="—"
              tone="bear"
            />
            <TradeInput
              label="Take profit"
              value={tp}
              onChange={setTp}
              placeholder="—"
              tone="bull"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-faint">
                {riskUnit === "%" ? "Risk %" : "Risk amount"}
              </span>
              {liveMode && (
                <SegmentedControl
                  label="Risk basis"
                  value={riskUnit}
                  onChange={(value) => {
                    riskSourceRef.current = "explicit";
                    setRiskUnit(value as "%" | "amount");
                  }}
                  options={[
                    { value: "%", label: "%" },
                    { value: "amount", label: "Money" },
                  ]}
                />
              )}
            </div>
            <TradeInput
              label={riskUnit === "%" ? "Risk %" : "Risk amount"}
              hideLabel
              value={risk}
              onChange={setRiskExplicit}
              suffix={riskUnit === "%" ? "%" : mt5Account?.currency ?? "USD"}
              placeholder={
                riskUnit === "%"
                  ? formatRiskPercent(activeDefaultRisk)
                  : "100"
              }
            />
            {riskUnit === "%" && (
              <div
                className="grid grid-cols-4 gap-1"
                role="group"
                aria-label="Risk presets"
              >
                {RISK_PRESETS.map((preset) => {
                  const active = parseTicketNumber(risk) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRiskExplicit(formatRiskPercent(preset))}
                      className={cn(
                        "tabular h-7 rounded-sm border text-[11px] font-medium transition-colors focus-ring",
                        active
                          ? "border-brand/60 bg-brand/15 text-brand"
                          : "border-terminal-border text-ink-muted hover:border-terminal-border-strong hover:text-ink",
                      )}
                    >
                      {formatRiskPercent(preset)}%
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {liveMode && (
          <section
            aria-label="Position sizing"
            className="flex flex-col gap-3 border-t border-terminal-border pt-4"
          >
            <div className="grid grid-cols-2 gap-2">
              <InlineSelect
                label="Account basis"
                value={accountBasis}
                onChange={(value) => setAccountBasis(value as Mt5AccountBasis)}
                options={[
                  { value: "equity", label: "Equity" },
                  { value: "balance", label: "Balance" },
                  { value: "balanceMinusRisk", label: "Balance − risk" },
                ]}
              />
              <TradeInput
                label="Commission / lot"
                value={commission}
                onChange={setCommission}
                placeholder="0"
                suffix={
                  <select
                    aria-label="Commission type"
                    value={commissionType}
                    onChange={(event) =>
                      setCommissionType(event.target.value as Mt5CommissionType)
                    }
                    className="h-6 max-w-16 rounded-sm bg-transparent text-[11px] text-ink-muted outline-hidden hover:text-ink focus-visible:ring-2 focus-visible:ring-brand/40"
                  >
                    <option value="currency">
                      {mt5Account?.currency ?? "Account currency"}
                    </option>
                    <option value="percent">Percent</option>
                  </select>
                }
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink-faint">
                  {mt5LotMode === "auto" ? "Calculated lot" : "Manual lot"}
                </span>
                <SegmentedControl
                  label="Lot mode"
                  value={mt5LotMode}
                  onChange={(value) => {
                    const mode = value as TicketLotMode;
                    if (mode === "manual" && !mt5Lot) {
                      setMt5Lot(
                        formatPositionVolume(
                          metrics.positionSize,
                          sizingSymbolInfo,
                        ),
                      );
                    }
                    setMt5LotMode(mode);
                  }}
                  options={[
                    { value: "auto", label: "Auto" },
                    { value: "manual", label: "Manual" },
                  ]}
                />
              </div>
              <TradeInput
                label={mt5LotMode === "auto" ? "Calculated lot" : "Manual lot"}
                hideLabel
                value={
                  mt5LotMode === "auto"
                    ? formatPositionVolume(metrics.positionSize, sizingSymbolInfo)
                    : mt5Lot
                }
                onChange={setMt5Lot}
                placeholder="0"
                readOnly={mt5LotMode === "auto"}
                suffix="lot"
              />
            </div>
          </section>
        )}

        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-terminal-border bg-terminal-border">
          <Metric
            label="Size"
            value={formatTicketSize(metrics.positionSize)}
            title={sizeTitle}
          />
          <Metric
            label="R:R"
            value={formatTicketRatio(metrics.riskReward)}
          />
          <Metric
            label="Risk"
            value={fmtMoney(metrics.riskAmount)}
            tone="bear"
          />
          <Metric
            label="Reward"
            value={fmtMoney(metrics.rewardAmount)}
            tone="bull"
          />
        </dl>
        {sizingWarnings.length > 0 && (
          <div
            role="status"
            className="flex gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-4 text-amber-200"
          >
            <AlertTriangle
              size={13}
              aria-hidden="true"
              className="mt-px shrink-0"
            />
            {formatSizingWarning(sizingWarnings[0])}
          </div>
        )}
        {liveMode && mt5LotMode === "manual" && (
          <div
            role="status"
            className="flex gap-2 rounded-md border border-brand/25 bg-brand/10 px-3 py-2 text-[11px] leading-4 text-ink-muted"
          >
            <Info size={13} aria-hidden="true" className="mt-px shrink-0 text-brand" />
            Manual lot overrides Risk %. The actual money risk is shown above.
          </div>
        )}

        <div className="relative grid grid-cols-2 gap-2">
          <SideButton
            side="short"
            price={hasPrice ? fmtPrice(bidPrice, prec) : "—"}
            planned={plannedSide === "short"}
            disabled={replayPreparing}
            onClick={() => submit("short")}
          />
          <SideButton
            side="long"
            price={hasPrice ? fmtPrice(askPrice, prec) : "—"}
            planned={plannedSide === "long"}
            disabled={replayPreparing}
            onClick={() => submit("long")}
          />
          {spread != null && (
            <span
              className="tabular pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-sm border border-terminal-border bg-terminal-panel px-1.5 text-[10px] leading-4 text-ink-muted"
              title="Spread"
            >
              {fmtPrice(spread, prec)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={requestCloseAll}
          disabled={replayPreparing}
          className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-terminal-border text-xs font-medium text-ink-muted transition-colors hover:border-bear/50 hover:bg-bear/10 hover:text-bear disabled:opacity-45 focus-ring"
        >
          <X size={13} aria-hidden="true" />
          Close All
        </button>
        {variant !== "mobile" && (
          <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-ink-faint">
            <HotkeyHint keyName="B">Buy</HotkeyHint>
            <HotkeyHint keyName="S">Sell</HotkeyHint>
            <HotkeyHint keyName="X">Close All</HotkeyHint>
          </p>
        )}
      </div>
      <LiveOrderConfirmDialog
        payload={pendingLive}
        precision={prec}
        onCancel={() => setPendingLive(null)}
        onConfirm={confirmLive}
      />
    </div>
  );
}

const RISK_PRESETS = [0.25, 0.5, 1, 2] as const;

function SideButton({
  side,
  price,
  planned,
  disabled,
  onClick,
}: {
  side: Side;
  price: string;
  planned: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const buy = side === "long";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-14 flex-col items-center justify-center gap-0.5 rounded-md text-white transition-[filter,opacity] hover:brightness-110 active:brightness-95 disabled:opacity-45 focus-ring",
        buy ? "bg-bull" : "bg-bear",
        planned &&
          (buy
            ? "ring-2 ring-bull/45 ring-offset-2 ring-offset-terminal-panel"
            : "ring-2 ring-bear/45 ring-offset-2 ring-offset-terminal-panel"),
      )}
    >
      <span className="text-sm font-semibold leading-4">
        {buy ? "Buy" : "Sell"}
      </span>
      <span className="tabular text-[11px] leading-4 opacity-85">{price}</span>
    </button>
  );
}

function HotkeyHint({
  keyName,
  children,
}: {
  keyName: string;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] border border-terminal-border-strong px-1 font-sans text-[10px] font-semibold text-ink-muted">
        {keyName}
      </kbd>
      <span>{children}</span>
    </span>
  );
}

function SegmentedControl({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-sm bg-terminal-panel-3 p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-5 rounded-[3px] px-2 text-[10px] font-semibold transition-colors focus-ring",
            value === option.value
              ? "bg-terminal-hover text-ink"
              : "text-ink-faint hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function TradeInput({
  label,
  value,
  onChange,
  placeholder,
  readOnly = false,
  hideLabel = false,
  suffix,
  tone,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  suffix?: React.ReactNode;
  tone?: "bull" | "bear";
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span
        className={cn(
          "flex items-center gap-1.5 text-[11px] font-medium text-ink-faint",
          hideLabel && "sr-only",
        )}
      >
        {tone && (
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              tone === "bull" ? "bg-bull" : "bg-bear",
            )}
          />
        )}
        {label}
      </span>
      <span
        className={cn(
          "flex h-9 min-w-0 items-center rounded-md border border-terminal-border-strong bg-terminal-bg transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15",
          readOnly && "border-terminal-border bg-terminal-panel-2",
        )}
      >
        <input
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          readOnly={readOnly}
          className="tabular h-full min-w-0 flex-1 bg-transparent px-2.5 text-[13px] text-ink outline-hidden placeholder:text-ink-faint read-only:cursor-default read-only:text-ink-muted"
        />
        {suffix != null && (
          <span className="shrink-0 pr-2.5 text-[11px] text-ink-faint">
            {suffix}
          </span>
        )}
      </span>
    </label>
  );
}

function InlineSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[11px] font-medium text-ink-faint">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full min-w-0 rounded-md border border-terminal-border-strong bg-terminal-bg px-2 text-[13px] text-ink outline-hidden transition-colors focus:border-brand focus:ring-2 focus:ring-brand/15"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function formatSizingWarning(code: string): string {
  switch (code) {
    case "STOP_LOSS_REQUIRED":
      return "Add a stop loss to calculate a risk-safe lot size.";
    case "STOP_LOSS_WRONG_SIDE":
      return "Stop loss is on the wrong side of the entry for this direction.";
    case "STOP_LOSS_TOO_CLOSE":
      return "Stop loss is inside the broker minimum stop distance.";
    case "TAKE_PROFIT_WRONG_SIDE":
      return "Take profit is on the wrong side of the entry.";
    case "TAKE_PROFIT_TOO_CLOSE":
      return "Take profit is inside the broker minimum stop distance.";
    case "MIN_VOLUME_INCREASED_RISK":
      return "Broker minimum lot is above the requested risk; actual risk is higher.";
    case "MARGIN_VOLUME_CAPPED":
      return "Lot size is capped by available margin.";
    case "MAX_VOLUME_CAPPED":
      return "Lot size is capped by the broker maximum.";
    case "TICK_VALUE_UNAVAILABLE":
      return "Tick value is unavailable; verify the MT5 symbol specification.";
    case "PERCENT_COMMISSION_NEEDS_CONTRACT_SIZE":
      return "Percent commission needs contract-size metadata from MT5.";
    case "STOP_DISTANCE_UNAVAILABLE":
      return "Enter a valid stop loss and verify the symbol tick value.";
    default:
      return "Review the symbol and risk inputs before sending the order.";
  }
}

function Metric({
  label,
  value,
  tone,
  title,
}: {
  label: string;
  value: string;
  tone?: "bull" | "bear";
  title?: string;
}) {
  return (
    <div className="flex flex-col gap-1 bg-terminal-panel-2 px-3 py-2" title={title}>
      <dt className="text-[11px] text-ink-faint">{label}</dt>
      <dd
        className={cn(
          "tabular text-[13px] font-semibold text-ink",
          tone === "bull" && "text-bull",
          tone === "bear" && "text-bear",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
