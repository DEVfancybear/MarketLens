'use client';
/**
 * AlertEditDialog (Phase 2.1) — modal to edit an existing alert (opened from the
 * alert right-click menu "Edit Alert"). Edits condition / target price / message /
 * recurring / enabled / per-alert sound/browser/push/external flags via `updateAlert`.
 * Driven by `alertStore.editingAlertId`.
 */
import { useEffect, useEffectEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from '@/components/ui/icons';
import {
  useAlertStore,
  CONDITION_LABEL,
  CONDITION_SYMBOL,
  MAX_ALERT_NOTE_LENGTH,
  type AlertCondition,
} from '@/store/alertStore';
import { findMarketSymbol } from '@/services/market-data/symbols';
import { useMarketSymbols } from '@/store/marketSymbolStore';
import { symbolAliasCandidates } from '@/services/market-data/symbolAliases';
import { reportFrontendError } from '@/services/feedback/errorReporter';
import { useDraggableDialog } from '@/hooks/useDraggableDialog';
import { cn } from '@/utils/cn';

const CONDITIONS: AlertCondition[] = ['above', 'below', 'crossUp', 'crossDown'];

function Chk({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2.5 text-left text-[14px] text-ink"
      aria-pressed={on}
    >
      <span
        className={cn(
          'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border',
          on ? 'border-brand bg-brand text-white' : 'border-terminal-border-strong',
        )}
      >
        {on && <Check size={13} strokeWidth={2.5} />}
      </span>
      <span>{label}</span>
    </button>
  );
}

export function AlertEditDialog() {
  const catalog = useMarketSymbols();
  const editingId = useAlertStore((s) => s.editingAlertId);
  const alert = useAlertStore((s) => s.alerts.find((a) => a.id === s.editingAlertId));
  const editAlert = useAlertStore((s) => s.editAlert);
  const updateAlert = useAlertStore((s) => s.updateAlert);
  const deleteAlert = useAlertStore((s) => s.deleteAlert);

  const [condition, setCondition] = useState<AlertCondition>('above');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [recurring, setRecurring] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [sound, setSound] = useState(true);
  const [browser, setBrowser] = useState(false);
  const [push, setPush] = useState(false);
  const [telegram, setTelegram] = useState(false);
  const [discord, setDiscord] = useState(false);
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog();

  // Load the alert into the form whenever the edit target changes (not on
  // every update of the same alert, which would drop the user's edits).
  const loadAlertForm = useEffectEvent(() => {
    if (!alert) return;
    setCondition(alert.condition);
    setPrice(String(alert.price));
    setNote(alert.note ?? '');
    setRecurring(alert.recurring);
    setEnabled(alert.enabled);
    setSound(alert.sound);
    setBrowser(alert.browser);
    setPush(alert.push);
    setTelegram(alert.telegram);
    setDiscord(alert.discord);
  });
  const alertId = alert?.id;
  useEffect(() => {
    loadAlertForm();
  }, [alertId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editingId) editAlert(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingId, editAlert]);

  if (typeof document === 'undefined' || !editingId || !alert) return null;

  const prec =
    symbolAliasCandidates(alert.symbol)
      .map((candidate) => findMarketSymbol(catalog, candidate)?.pricePrecision)
      .find((value): value is number => value !== undefined) ?? 2;
  const geometryLocked = Boolean(
    alert.technicalTarget && alert.technicalTarget.kind !== "fixed-price",
  );
  const close = () => editAlert(null);

  const save = () => {
    const target = Number(price);
    if (!Number.isFinite(target) || target <= 0) {
      reportFrontendError(new Error("Enter a target price greater than zero."), {
        title: "Alert not updated",
        logPrefix: "Alert edit form has invalid target price",
      });
      return;
    }
    // Built before `try`: the React Compiler cannot lower conditionals inside it.
    const changes = {
      condition,
      price: target,
      note: note.trim() || undefined,
      recurring,
      enabled,
      sound,
      browser,
      push,
      telegram,
      discord,
      ...(alert.technicalTarget?.kind === "fixed-price"
        ? { technicalTarget: { version: 1 as const, kind: "fixed-price" as const, price: target } }
        : {}),
    };
    try {
      updateAlert(alert.id, changes);
    } catch (error) {
      reportFrontendError(error, {
        title: "Alert not updated",
        logPrefix: "Alert edit form validation failed",
      });
      return;
    }
    close();
  };

  return createPortal(
    <div data-chart-ui className="platform-dialog-overlay fixed inset-0 z-1300 flex items-end justify-center bg-(--scrim) p-3 sm:items-center" onClick={close}>
      <div
        ref={dialogRef}
        style={dialogStyle}
        className="tv-dialog platform-dialog w-full max-w-[440px]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Edit alert"
      >
        <div
          data-dialog-header
          {...dragHandleProps}
          className={cn(
            "tv-dialog-header shrink-0",
            dragHandleClassName,
          )}
        >
          <span className="tv-dialog-title min-w-0 truncate">Edit alert · {alert.symbol}</span>
          <button type="button" onClick={close} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink" aria-label="Close">
            <X size={22} strokeWidth={1.7} />
          </button>
        </div>

        <div data-dialog-body className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-1">
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] text-ink-muted">Condition</span>
            <div className="grid grid-cols-2 gap-2">
              {CONDITIONS.map((c) => (
                <button
                  key={c}
                  onClick={() => setCondition(c)}
                  disabled={alert.technicalTarget?.kind === "dynamic-channel" || alert.technicalTarget?.kind === "time"}
                  className={cn(
                    'tv-button justify-start gap-1.5 px-2.5',
                    condition === c && 'border-terminal-border-strong bg-terminal-hover text-ink',
                  )}
                >
                  <span>{CONDITION_SYMBOL[c]}</span>
                  {CONDITION_LABEL[c]}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] text-ink-muted">{geometryLocked ? "Creation-time geometry preview" : `Target price (precision ${prec})`}</span>
            <input
              type="number"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              disabled={geometryLocked}
              className="tv-input w-full"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] text-ink-muted">Message (optional)</span>
            <input
              value={note}
              onChange={(e) =>
                setNote(
                  [...e.target.value]
                    .slice(0, MAX_ALERT_NOTE_LENGTH)
                    .join(""),
                )
              }
              placeholder="Shown in the notification"
              className="tv-input w-full placeholder:text-ink-faint"
            />
          </label>

          <div className="grid grid-cols-2 gap-x-4">
            <Chk on={enabled} onClick={() => setEnabled((v) => !v)} label={enabled ? 'Enabled' : 'Disabled'} />
            {/* A time is reached once: a time alert is always "Only once". */}
            {alert.technicalTarget?.kind !== "time" && (
              <Chk on={recurring} onClick={() => setRecurring((v) => !v)} label={recurring ? 'Every time' : 'Only once'} />
            )}
            <Chk on={sound} onClick={() => setSound((v) => !v)} label="Sound" />
            <Chk on={browser} onClick={() => setBrowser((v) => !v)} label="Browser" />
            <Chk on={push} onClick={() => setPush((v) => !v)} label="Push" />
            <Chk on={telegram} onClick={() => setTelegram((v) => !v)} label="Telegram" />
            <Chk on={discord} onClick={() => setDiscord((v) => !v)} label="Discord" />
          </div>
        </div>

        <div data-dialog-footer className="tv-dialog-footer">
          <button
            onClick={() => { deleteAlert(alert.id); close(); }}
            className="tv-button text-bear hover:border-bear"
          >
            Delete
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={close} className="tv-button tv-button-secondary">Cancel</button>
            <button type="button" onClick={save} className="tv-button tv-button-primary">Save</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
