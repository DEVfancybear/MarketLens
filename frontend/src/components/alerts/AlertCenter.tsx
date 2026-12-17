"use client";
/**
 * Alert Center — TradingView-style slide-over panel to create and manage price
 * alerts. Full-width on mobile, 360px on desktop. Sections: create form,
 * active, triggered, expired, log, then notification channels.
 *
 * Pure UI over `alertStore`; the engine (mounted in GlobalRuntime) does the
 * evaluation. Live prices come from `marketDataStore` (read-only).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, Trash2, X } from "@/components/ui/icons";
import { TvSelect } from "@/components/ui/TvSelect";
import { IconButton } from "@/components/ui/IconButton";
import { useAtomValue, useSetAtom } from "jotai";
import { alertCenterOpenAtom, setAlertCenterAtom } from "@/store/uiStore";
import {
  resolvedChartTimeZoneAtom,
  setSymbolAtom,
  symbolAtom,
} from "@/store/chartStore";
import { resolveAlertSymbol } from "@/services/alertSymbols";
import {
  getMarketDataState,
  marketCandleSeriesAtom,
  marketQuoteAtom,
  selectedTimeframeAtom,
} from "@/store/marketDataStore";
import { useReplayClientProjection } from "@/store/replayClientStore";
import {
  useAlertStore,
  CONDITION_LABEL,
  CONDITION_SYMBOL,
  type Alert,
  type AlertCondition,
} from "@/store/alertStore";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { symbolAliasCandidates } from "@/services/market-data/symbolAliases";
import { useMarketSymbol, useMarketSymbols } from "@/store/marketSymbolStore";
import {
  getBrowserPermission,
  NOTIFICATION_PERMISSION_BLOCKED_MESSAGE,
  requestBrowserPermission,
  type BrowserPermission,
} from "@/services/notifications/browser";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import {
  getExternalNotificationCapabilities,
  type ExternalNotificationCapabilities,
} from "@/services/notifications/external";
import { fmtPrice } from "@/utils/format";
import { fmtDateTime } from "@/utils/time";
import { cn } from "@/utils/cn";
import { targetAt } from "@/services/dynamicAlertTargets";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import { useI18n } from "@/hooks/useI18n";

const CONDITIONS: AlertCondition[] = ["above", "below", "crossUp", "crossDown"];

function alertTargetText(
  alert: Alert,
  timeZone: string,
  precision: number,
  quoteTimestamp: number | undefined,
): string {
  const target = alert.technicalTarget;
  if (!target || target.kind === "fixed-price") {
    return `${CONDITION_SYMBOL[alert.condition]} ${fmtPrice(alert.price, precision)}`;
  }
  if (target.kind === "time") return `Time · ${fmtDateTime(target.time, timeZone)}`;
  const timestamp = quoteTimestamp ?? Date.now();
  const projected = targetAt(target, timestamp);
  if (!projected.active) {
    return target.kind === "dynamic-line" ? "Dynamic line · inactive" : "Channel · inactive";
  }
  if (target.kind === "dynamic-line") {
    return `${CONDITION_SYMBOL[alert.condition]} Dynamic line · ${fmtPrice(projected.lower, precision)}`;
  }
  return `Channel · ${fmtPrice(projected.lower, precision)}–${fmtPrice(projected.upper, precision)}`;
}

/** An alert's target, following its symbol's quote (dynamic lines move with time). */
function AlertTargetText({ alert, timeZone }: { alert: Alert; timeZone: string }) {
  const precision = useMarketSymbol(alert.symbol)?.pricePrecision ?? 2;
  const quoteTimestamp = useAtomValue(marketQuoteAtom(alert.symbol))?.timestamp;
  return alertTargetText(alert, timeZone, precision, quoteTimestamp);
}

function useLivePrice(symbol: string): number | undefined {
  const timeframe = useAtomValue(selectedTimeframeAtom);
  const quote = useAtomValue(marketQuoteAtom(symbol));
  // Keep every atom hook unconditional: the quote normally arrives after the
  // first candle render, so returning before this subscription changes the
  // hook order exactly when the live feed becomes ready.
  const candles = useAtomValue(marketCandleSeriesAtom(symbol, timeframe));
  if (quote?.last != null && Number.isFinite(quote.last) && quote.last > 0) {
    return quote.last;
  }
  const close = candles.at(-1)?.close;
  return close != null && Number.isFinite(close) && close > 0
    ? close
    : undefined;
}

/** TradingView-style checkbox row used by the notification settings. */
function CheckRow({
  on,
  onClick,
  label,
  status,
  disabled = false,
  title,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  status?: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="flex h-8 w-full items-center gap-2.5 text-left text-[14px] text-ink disabled:cursor-default disabled:opacity-40"
    >
      <span
        className={cn(
          "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border",
          on ? "border-brand bg-brand text-white" : "border-terminal-border-strong",
        )}
      >
        {on && <Check size={13} strokeWidth={2.5} />}
      </span>
      <span>{label}</span>
      {status && <span className="ml-auto text-[12px] text-ink-faint">{status}</span>}
    </button>
  );
}
export function AlertCenter() {
  const open = useAtomValue(alertCenterOpenAtom);
  const setOpen = useSetAtom(setAlertCenterAtom);
  const replayActive = Boolean(useReplayClientProjection().snapshot);

  const chartSymbol = useAtomValue(symbolAtom);
  const setChartSymbol = useSetAtom(setSymbolAtom);
  const alerts = useAlertStore((s) => s.alerts);
  const triggered = useAlertStore((s) => s.triggeredAlerts);
  const expired = useAlertStore((s) => s.expiredAlerts);
  const history = useAlertStore((s) => s.history);
  // Log rows carry no target: time alerts (Vertical line) are found by id so
  // the row reads "Time" instead of a crossing arrow and level.
  const timeAlertIds = useMemo(
    () => new Set([...alerts, ...triggered, ...expired]
      .filter((alert) => alert.technicalTarget?.kind === "time")
      .map((alert) => alert.id)),
    [alerts, triggered, expired],
  );
  const settings = useAlertStore((s) => s.settings);
  const createAlert = useAlertStore((s) => s.createAlert);
  const updateAlert = useAlertStore((s) => s.updateAlert);
  const deleteAlert = useAlertStore((s) => s.deleteAlert);
  const clearAlerts = useAlertStore((s) => s.clear);
  const resetAlert = useAlertStore((s) => s.resetAlert);
  const clearHistory = useAlertStore((s) => s.clearHistory);
  const clearTriggered = useAlertStore((s) => s.clearTriggered);
  const clearExpired = useAlertStore((s) => s.clearExpired);
  const setSettings = useAlertStore((s) => s.setSettings);
  const push = usePushNotifications();
  const { refresh: refreshPush } = push;
  const marketSymbols = useMarketSymbols();
  const { requestConfirm, dialog } = usePlatformDialog();
  const { t } = useI18n();

  // ---- create form ----
  const [symbol, setSymbol] = useState(chartSymbol);
  const [condition, setCondition] = useState<AlertCondition>("crossUp");
  const [price, setPrice] = useState("");
  const priceEditedRef = useRef(false);
  const priceFilledRef = useRef(false);
  const priceSymbolRef = useRef<string | null>(null);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  const [recurring, setRecurring] = useState(false);
  const [perm, setPerm] = useState<BrowserPermission>("unsupported");
  const [externalCaps, setExternalCaps] =
    useState<ExternalNotificationCapabilities | null>(null);
  const [externalError, setExternalError] = useState<string | null>(null);

  const quoteSymbol = resolveAlertSymbol(symbol, marketSymbols) ?? symbol;
  const livePrice = useLivePrice(quoteSymbol);
  const prec =
    symbolAliasCandidates(symbol)
      .map((candidate) => findMarketSymbol(marketSymbols, candidate)?.pricePrecision)
      .find((value): value is number => value !== undefined) ?? 2;

  // Sync the form symbol with the chart's symbol while the drawer is closed.
  useEffect(() => {
    if (!open) setSymbol(chartSymbol);
  }, [chartSymbol, open]);

  // A symbol that is neither charted nor watch-listed has no quote until an
  // alert exists for it, so the form showed no price. Hold a ticker
  // subscription for the selected symbol while the form is open
  // (marketDataStore reference-counts it with the chart/engine).
  useEffect(() => {
    if (!open || !quoteSymbol) return;
    const market = getMarketDataState();
    market.subscribe({ symbol: quoteSymbol, channels: ["ticker"] });
    return () => market.unsubscribe(quoteSymbol);
  }, [open, quoteSymbol]);

  // Fill the target once per symbol/open context with the first known price,
  // like TradingView's create-alert dialog. It used to follow every tick until
  // the first keystroke, so a tick between focus and typing reset the caret
  // and mangled the typed value ("3716.9" became "3716.64637169").
  useEffect(() => {
    if (!open) {
      priceSymbolRef.current = null;
      return;
    }
    const normalizedSymbol = symbol.trim().toUpperCase();
    if (priceSymbolRef.current !== normalizedSymbol) {
      priceSymbolRef.current = normalizedSymbol;
      priceEditedRef.current = false;
      priceFilledRef.current = livePrice != null;
      setPrice(livePrice == null ? "" : livePrice.toFixed(prec));
      return;
    }
    if (!priceEditedRef.current && !priceFilledRef.current && livePrice != null) {
      priceFilledRef.current = true;
      setPrice(livePrice.toFixed(prec));
    }
  }, [livePrice, open, prec, symbol]);

  useEffect(() => {
    if (open) setPerm(getBrowserPermission());
  }, [open]);

  useEffect(() => {
    if (open) void refreshPush();
  }, [open, refreshPush]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getExternalNotificationCapabilities()
      .then((caps) => {
        if (cancelled) return;
        setExternalCaps(caps);
        setExternalError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setExternalCaps(null);
        setExternalError(
          error instanceof Error
            ? error.message
            : "External notification setup check failed.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const sortedSymbols = useMemo(
    () => marketSymbols.map((s) => s.id),
    [marketSymbols],
  );

  const submit = () => {
    if (replayActive) return;
    const target = Number(price);
    if (!symbol.trim()) {
      reportFrontendError(new Error("Choose a market symbol first."), {
        title: "Alert not created",
        logPrefix: "Alert form has no symbol",
      });
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      reportFrontendError(new Error("Enter a target price greater than zero."), {
        title: "Alert not created",
        logPrefix: "Alert form has invalid target price",
      });
      return;
    }
    try {
      createAlert({ symbol, condition, price: target, recurring });
    } catch (error) {
      reportFrontendError(error, {
        title: "Alert not created",
        logPrefix: "Alert form validation failed",
      });
    }
  };

  const enableBrowser = async () => {
    const next = settings.browser;
    if (!next) {
      if (perm === "denied") return;
      const result = await requestBrowserPermission();
      setPerm(result);
      setSettings({ browser: result === "granted" });
    } else {
      setSettings({ browser: false });
    }
  };

  const enablePushForActiveAlerts = () => {
    for (const alert of alerts) {
      if (!alert.push) updateAlert(alert.id, { push: true });
    }
  };

  const enableExternalForActiveAlerts = (
    channel: "telegram" | "discord",
  ) => {
    for (const alert of alerts) {
      if (!alert[channel]) updateAlert(alert.id, { [channel]: true });
    }
  };

  const togglePush = async () => {
    if (settings.push) {
      await push.disable();
      setSettings({ push: false });
      return;
    }

    if (push.registration) {
      setSettings({ push: true });
      enablePushForActiveAlerts();
      return;
    }

    try {
      await push.enable();
      setSettings({ push: true });
      enablePushForActiveAlerts();
    } catch {
      setSettings({ push: false });
    }
  };

  const clearAllActiveAlerts = () => {
    const count = alerts.length;
    if (!count) return;
    void requestConfirm({
      title: t("alerts.clearConfirm", { count }),
      description: t("alerts.clearWarning"),
      confirmLabel: t("alerts.deleteAll"),
      tone: "danger",
    }).then((accepted) => {
      if (accepted) clearAlerts();
    });
  };


  if (!open) return null;

  const precisionOf = (id: string) => findMarketSymbol(marketSymbols, id)?.pricePrecision ?? 2;
  const pushStatus =
    push.status === "registering"
      ? "Registering…"
      : push.status === "unsupported"
        ? "Unsupported"
        : push.status === "unconfigured"
          ? "Not configured"
          : push.status === "denied"
            ? "Blocked"
            : undefined;
  const notices = [
    push.error && push.status !== "unconfigured" ? push.error : null,
    perm === "denied" && push.error !== NOTIFICATION_PERMISSION_BLOCKED_MESSAGE
      ? NOTIFICATION_PERMISSION_BLOCKED_MESSAGE
      : null,
  ].filter((notice): notice is string => Boolean(notice));

  return (
    <>
      {/* Backdrop (mobile) */}
      <div
        className="fixed inset-0 z-900 bg-(--scrim) sm:bg-transparent"
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        data-chart-ui
        className="platform-drawer fixed right-0 top-0 z-901 flex h-full w-full flex-col border-l border-(--menu-separator) bg-terminal-panel shadow-floating sm:w-[360px]"
        role="dialog"
        aria-modal="true"
        aria-label="Alert Center"
      >
        <div className="flex h-[50px] shrink-0 items-center gap-2 pl-4 pr-2">
          <span className="text-[16px] font-semibold text-ink">Alerts</span>
          {alerts.length > 0 && (
            <span className="text-[14px] text-ink-faint">{alerts.length}</span>
          )}
          <IconButton label="Close" className="ml-auto" onClick={() => setOpen(false)}>
            <X size={18} />
          </IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {/* Create form */}
          <div className="space-y-2 px-4 pb-4 pt-1">
            <div className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-[14px] text-ink-muted">
              <span>Symbol</span>
              <TvSelect
                aria-label="Symbol"
                value={symbol}
                options={sortedSymbols.map((id) => ({ value: id, label: id }))}
                onChange={setSymbol}
                className="w-full"
              />
              <span>Condition</span>
              <TvSelect<AlertCondition>
                aria-label="Condition"
                value={condition}
                options={CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABEL[c] }))}
                onChange={setCondition}
                className="w-full"
              />
              <span>Value</span>
              <input
                aria-label="Target price"
                type="number"
                inputMode="decimal"
                value={price}
                onChange={(e) => {
                  priceEditedRef.current = true;
                  setPrice(e.target.value);
                }}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                className="tv-input"
              />
              <span>Trigger</span>
              <TvSelect
                aria-label="Trigger"
                value={recurring ? "every" : "once"}
                options={[
                  { value: "once", label: "Only once" },
                  { value: "every", label: "Every time" },
                ]}
                onChange={(next) => setRecurring(next === "every")}
                className="w-full"
              />
            </div>
            {livePrice != null && (
              <div className="pl-[96px] text-[12px] text-ink-faint">
                Last price {fmtPrice(livePrice, prec)}
              </div>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={replayActive}
              title={replayActive ? "Alert creation is disabled during Replay" : undefined}
              className="tv-button tv-button-primary w-full"
            >
              {replayActive ? "Disabled in Replay" : "Create alert"}
            </button>
          </div>

          <Section
            title="Active"
            count={alerts.length}
            onClear={alerts.length > 0 ? clearAllActiveAlerts : undefined}
            clearLabel={t("alerts.clearAll")}
          >
            {alerts.length === 0 && <Empty>No active alerts</Empty>}
            {alerts.map((a) => (
              <AlertRow
                key={a.id}
                symbol={a.symbol}
                detail={<AlertTargetText alert={a} timeZone={timeZone} />}
                onOpen={() => {
                  setChartSymbol(a.symbol);
                  setOpen(false);
                }}
                tags={
                  <>
                    {a.recurring && <Tag>Every time</Tag>}
                    {a.source?.kind === "drawing" && (
                      <Tag title={`${a.source.drawingTool}: ${a.source.targetLabel}`}>
                        Drawing · {a.source.targetLabel}
                      </Tag>
                    )}
                  </>
                }
              >
                <RowAction label="Delete alert" onClick={() => deleteAlert(a.id)}>
                  <Trash2 size={16} />
                </RowAction>
              </AlertRow>
            ))}
          </Section>

          {triggered.length > 0 && (
            <Section title="Triggered" count={triggered.length} onClear={clearTriggered}>
              {triggered.map((a) => (
                <AlertRow
                  key={a.id}
                  symbol={a.symbol}
                  detail={
                    <>
                      <AlertTargetText alert={a} timeZone={timeZone} />
                      {a.triggerPrice != null && (
                        <span className="text-ink"> @ {fmtPrice(a.triggerPrice, precisionOf(a.symbol))}</span>
                      )}
                    </>
                  }
                >
                  <RowAction label="Re-arm alert" onClick={() => resetAlert(a.id)}>
                    <RotateCcw size={16} />
                  </RowAction>
                  <RowAction label="Delete alert" onClick={() => deleteAlert(a.id)}>
                    <Trash2 size={16} />
                  </RowAction>
                </AlertRow>
              ))}
            </Section>
          )}

          {expired.length > 0 && (
            <Section title="Expired" count={expired.length} onClear={clearExpired}>
              {expired.map((a) => (
                <AlertRow
                  key={a.id}
                  symbol={a.symbol}
                  detail={
                    a.source?.kind === "drawing"
                      ? `${a.source.targetLabel} · expired`
                      : "Technical target · expired"
                  }
                  tags={a.expiredAt != null ? <Tag>{fmtDateTime(a.expiredAt, timeZone)}</Tag> : null}
                >
                  <RowAction label="Delete expired alert" onClick={() => deleteAlert(a.id)}>
                    <Trash2 size={16} />
                  </RowAction>
                </AlertRow>
              ))}
            </Section>
          )}

          {history.length > 0 && (
            <Section title="Log" count={history.length} onClear={clearHistory}>
              {history.map((h) => (
                <div key={h.id} className="flex h-8 items-center gap-2 px-4 text-[13px]">
                  <span className="font-semibold text-ink">{h.symbol}</span>
                  <span className="text-ink-muted">
                    {timeAlertIds.has(h.alertId)
                      ? "Time"
                      : `${CONDITION_SYMBOL[h.condition]} ${fmtPrice(h.targetPrice, precisionOf(h.symbol))}`}
                  </span>
                  <span className="text-ink">@ {fmtPrice(h.triggerPrice, precisionOf(h.symbol))}</span>
                  <span className="ml-auto text-[12px] text-ink-faint">{fmtDateTime(h.triggerTime, timeZone)}</span>
                </div>
              ))}
            </Section>
          )}

          {/* Notification channels */}
          <Section title="Notifications">
            <div className="px-4 pb-3">
              <CheckRow
                on={settings.toast}
                onClick={() => setSettings({ toast: !settings.toast })}
                label="Show popup"
              />
              <CheckRow
                on={settings.sound}
                onClick={() => setSettings({ sound: !settings.sound })}
                label="Play sound"
              />
              <CheckRow
                on={settings.browser && perm === "granted"}
                onClick={enableBrowser}
                disabled={perm === "unsupported" || perm === "denied"}
                label="Browser notification"
                status={perm === "unsupported" ? "Unsupported" : perm === "denied" ? "Blocked" : undefined}
              />
              <CheckRow
                on={settings.push && push.status === "enabled"}
                onClick={togglePush}
                disabled={
                  push.status === "registering" ||
                  push.status === "unsupported" ||
                  push.status === "denied" ||
                  push.status === "unconfigured"
                }
                label="Push notification"
                status={pushStatus}
                title={push.status === "unconfigured" ? push.error ?? undefined : undefined}
              />
              <CheckRow
                on={settings.telegram && Boolean(externalCaps?.telegram.enabled)}
                onClick={() => {
                  const next = !settings.telegram;
                  setSettings({ telegram: next });
                  if (next) enableExternalForActiveAlerts("telegram");
                }}
                disabled={!externalCaps?.telegram.enabled}
                label="Telegram"
                status={externalCaps?.telegram.configured ? undefined : "Not configured"}
                title={externalError ?? undefined}
              />
              <CheckRow
                on={settings.discord && Boolean(externalCaps?.discord.enabled)}
                onClick={() => {
                  const next = !settings.discord;
                  setSettings({ discord: next });
                  if (next) enableExternalForActiveAlerts("discord");
                }}
                disabled={!externalCaps?.discord.enabled}
                label="Discord"
                status={externalCaps?.discord.configured ? undefined : "Not configured"}
                title={externalError ?? undefined}
              />
              {notices.map((notice) => (
                <div key={notice} className="pt-1 text-[12px] leading-4 text-ink-faint">
                  {notice}
                </div>
              ))}
            </div>
          </Section>
        </div>
      </aside>
      {dialog}
    </>
  );
}

function Section({
  title,
  count,
  children,
  onClear,
  clearLabel = "Clear",
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
  onClear?: () => void;
  clearLabel?: string;
}) {
  return (
    <section className="border-t border-(--menu-separator)">
      <div className="flex h-10 items-center gap-1.5 px-4">
        <span className="text-[14px] font-semibold text-ink">{title}</span>
        {count !== undefined && <span className="text-[14px] text-ink-faint">{count}</span>}
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="ml-auto rounded-[4px] px-1.5 py-0.5 text-[13px] text-ink-muted hover:bg-terminal-hover hover:text-ink"
          >
            {clearLabel}
          </button>
        )}
      </div>
      <div className="pb-2">{children}</div>
    </section>
  );
}

function AlertRow({
  symbol,
  detail,
  tags,
  onOpen,
  children,
}: {
  symbol: string;
  detail: React.ReactNode;
  tags?: React.ReactNode;
  onOpen?: () => void;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <span className="text-[14px] font-semibold text-ink">{symbol}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-muted">
        <span className="truncate">{detail}</span>
        {tags}
      </span>
    </>
  );
  return (
    <div className="group flex min-h-[48px] items-center gap-2 px-4 py-1 hover:bg-(--menu-hover)">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 flex-col items-start text-left outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50"
          aria-label={`Open ${symbol} chart`}
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col items-start">{body}</div>
      )}
      <div className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {children}
      </div>
    </div>
  );
}

function RowAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <IconButton label={label} size="sm" onClick={onClick}>
      {children}
    </IconButton>
  );
}

function Tag({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="max-w-32 shrink-0 truncate rounded-[4px] bg-terminal-hover px-1.5 text-[11px] leading-[18px] text-ink-muted"
    >
      {children}
    </span>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-6 text-center text-[14px] text-ink-faint">{children}</div>;
}
