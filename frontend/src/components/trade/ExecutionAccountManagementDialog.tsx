"use client";

import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  Check,
  Clipboard,
  KeyRound,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "@/components/ui/icons";
import {
  PlatformContentDialog,
  usePlatformDialog,
} from "@/components/ui/PlatformDialog";
import { useI18n } from "@/hooks/useI18n";
import { EXECUTION_STATUS_TRANSLATION_KEYS } from "@/i18n/localization";
import {
  disconnectExecutionAccount,
  disconnectManagedMT5Account,
  getExecutionAccounts,
  reconnectManagedMT5Account,
  removeExecutionAccount,
  removeManagedMT5Account,
  type ExecutionPairingToken,
} from "@/services/api/resources/executionApi";
import {
  applyExecutionAccountsAtom,
  selectedExecutionAccountIdAtom,
} from "@/store/executionRegistryStore";
import { setExecutionModeAtom } from "@/store/mt5Store";
import { pushToastAtom } from "@/store/toastStore";
import type { ExecutionAccountSummary } from "@/types/execution";
import { withFinally } from "@/utils/async";
import { Mt5ManagedConnectionDialog } from "./Mt5ManagedConnectionDialog";
import { PropRiskGuardCard } from "./PropRiskGuardCard";

type BusyAction = "disconnect" | "reconnect" | "remove" | null;

export function ExecutionAccountManagementDialog({
  account,
  pairing,
  pairingFailed,
  pairingLoading,
  onClose,
  onGeneratePairingToken,
}: {
  account: ExecutionAccountSummary | null;
  pairing: ExecutionPairingToken | null;
  pairingFailed: boolean;
  pairingLoading: boolean;
  onClose: () => void;
  onGeneratePairingToken: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [showCredentials, setShowCredentials] = useState(false);
  const selectedAccountId = useAtomValue(selectedExecutionAccountIdAtom);
  const applyAccounts = useSetAtom(applyExecutionAccountsAtom);
  const setMode = useSetAtom(setExecutionModeAtom);
  const pushToast = useSetAtom(pushToastAtom);
  const { requestConfirm, dialog } = usePlatformDialog();
  const { locale, t } = useI18n();
  if (!account) return null;

  const managed = account.connectorKind === "windows_vm";
  const busy = busyAction !== null;
  const canReconnectStored =
    managed &&
    account.persistence === "managed" &&
    ["disconnected", "degraded", "blocked", "credentials_required"].includes(
      account.status,
    );

  const revision = () => {
    if (!account.connectionRevision) {
      throw new Error("missing managed connector revision");
    }
    return account.connectionRevision;
  };

  const refreshAccounts = async () => {
    const next = await getExecutionAccounts();
    applyAccounts(next);
    return next;
  };

  const disconnect = async () => {
    const confirmed = await requestConfirm({
      title: managed
        ? t("execution.manage.disconnectManaged.title")
        : t("execution.manage.disconnectEa.title"),
      description: managed
        ? t("execution.manage.disconnectManaged.description")
        : t("execution.manage.disconnectEa.description"),
      confirmLabel: t("execution.manage.disconnect.confirm"),
      cancelLabel: t("execution.manage.disconnect.cancel"),
    });
    if (!confirmed) return;
    setBusyAction("disconnect");
    const successMessageKey =
      managed && account.persistence === "managed"
        ? "execution.manage.disconnect.managedMessage"
        : managed
          ? "execution.manage.disconnect.sessionMessage"
          : "execution.manage.disconnect.eaMessage";
    await withFinally(async () => {
      try {
        if (managed) {
          await disconnectManagedMT5Account(account.id, revision());
        } else {
          await disconnectExecutionAccount(account.id);
        }
        await refreshAccounts();
        onClose();
        pushToast({
          title: t("execution.manage.disconnect.successTitle"),
          message: t(successMessageKey),
          variant: "success",
        });
      } catch {
        pushToast({
          title: t("execution.manage.disconnect.errorTitle"),
          message: t("execution.manage.disconnect.errorMessage"),
          variant: "error",
        });
      }
    }, () => setBusyAction(null));
  };

  const reconnectStored = async () => {
    setBusyAction("reconnect");
    await withFinally(async () => {
      try {
        await reconnectManagedMT5Account(account.id, {
          expectedRevision: revision(),
        });
        await refreshAccounts();
        onClose();
        pushToast({
          title: t("execution.manage.reconnect.successTitle"),
          message: t("execution.manage.reconnect.successMessage"),
          variant: "success",
        });
      } catch {
        pushToast({
          title: t("execution.manage.reconnect.errorTitle"),
          message: t("execution.manage.reconnect.errorMessage"),
          variant: "error",
        });
      }
    }, () => setBusyAction(null));
  };

  const remove = async () => {
    const confirmed = await requestConfirm({
      title: t("execution.manage.remove.title"),
      description: t("execution.manage.remove.description", {
        account: account.label,
      }),
      confirmLabel: t("execution.manage.remove.confirm"),
      cancelLabel: t("execution.manage.remove.cancel"),
      tone: "danger",
    });
    if (!confirmed) return;
    setBusyAction("remove");
    await withFinally(async () => {
      try {
        if (managed) {
          await removeManagedMT5Account(account.id, revision());
        } else {
          await removeExecutionAccount(account.id);
        }
        const next = await refreshAccounts();
        const stillStopping = next.some((item) => item.id === account.id);
        if (stillStopping) {
          onClose();
          pushToast({
            title: t("execution.manage.remove.stoppingTitle"),
            message: t("execution.manage.remove.stoppingMessage"),
            variant: "info",
          });
          return;
        }
        if (selectedAccountId === account.id) setMode("simulator");
        onClose();
        pushToast({
          title: t("execution.manage.remove.successTitle"),
          message: t("execution.manage.remove.successMessage"),
          variant: "success",
        });
      } catch {
        pushToast({
          title: t("execution.manage.remove.errorTitle"),
          message: t("execution.manage.remove.errorMessage"),
          variant: "error",
        });
      }
    }, () => setBusyAction(null));
  };

  return (
    <>
      <PlatformContentDialog
        open={!showCredentials}
        onClose={busy ? () => undefined : onClose}
        title={t("execution.manage.title")}
        description={`${account.label} · ${account.server ?? account.externalAccountRef}`}
        closeLabel={t("execution.manage.closeLabel")}
        footer={
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="tv-button tv-button-secondary focus-ring"
          >
            {t("execution.manage.close")}
          </button>
        }
      >
        <div className="space-y-4">
          {managed ? (
            <section className="rounded-[6px] border border-(--menu-separator) p-3">
              <div className="flex items-start gap-3">
                <ShieldCheck
                  size={18}
                  className="mt-px shrink-0 text-bull"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <strong className="block text-sm font-semibold text-ink">
                    {t("execution.manage.managedTitle")}
                  </strong>
                  <p className="mt-1 text-xs leading-[18px] text-ink-faint">
                    {t("execution.manage.managedSummary", {
                      status: t(
                        EXECUTION_STATUS_TRANSLATION_KEYS[account.status],
                      ),
                      persistence:
                        account.persistence === "session"
                          ? t("execution.manage.persistence.session")
                          : t("execution.manage.persistence.managed"),
                    })}
                  </p>
                </div>
              </div>
            </section>
          ) : (
            <PairingSection
              pairing={pairing}
              pairingFailed={pairingFailed}
              pairingLoading={pairingLoading}
              locale={locale}
              t={t}
              busy={busy}
              copied={copied}
              setCopied={setCopied}
              onGeneratePairingToken={onGeneratePairingToken}
            />
          )}

          <PropRiskGuardCard account={account} />

          {managed && (
            <section className="grid gap-2 sm:grid-cols-2">
              {canReconnectStored && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void reconnectStored()}
                  className="tv-button h-auto min-h-[34px] justify-start py-1.5 text-left focus-ring"
                >
                  {busyAction === "reconnect" ? (
                    <LoaderCircle size={18} className="shrink-0 animate-spin" />
                  ) : (
                    <RefreshCw size={18} className="shrink-0" />
                  )}
                  {t("execution.manage.action.reconnectStored")}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCredentials(true)}
                className="tv-button h-auto min-h-[34px] justify-start py-1.5 text-left focus-ring"
              >
                <KeyRound size={18} className="shrink-0" />
                {t("execution.manage.action.rotate")}
              </button>
            </section>
          )}

          <section className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy || managed && account.status === "disconnected"}
              onClick={() => void disconnect()}
              className="tv-button h-auto min-h-[34px] justify-start py-1.5 text-left focus-ring"
            >
              {busyAction === "disconnect" ? (
                <LoaderCircle size={18} className="shrink-0 animate-spin" />
              ) : (
                <LogOut size={18} className="shrink-0" />
              )}
              {managed
                ? t("execution.manage.action.disconnectTerminal")
                : t("execution.manage.action.disconnectEa")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="tv-button tv-button-primary h-auto min-h-[34px] justify-start py-1.5 text-left focus-ring"
            >
              {busyAction === "remove" ? (
                <LoaderCircle size={18} className="shrink-0 animate-spin" />
              ) : (
                <Trash2 size={18} className="shrink-0" />
              )}
              {t("execution.manage.action.remove")}
            </button>
          </section>
          <p className="text-xs leading-[18px] text-ink-faint">
            {t("execution.manage.safety")}
          </p>
        </div>
      </PlatformContentDialog>
      <Mt5ManagedConnectionDialog
        open={showCredentials}
        account={account}
        onClose={() => {
          setShowCredentials(false);
          onClose();
        }}
      />
      {dialog}
    </>
  );
}

function PairingSection({
  pairing,
  pairingFailed,
  pairingLoading,
  locale,
  t,
  busy,
  copied,
  setCopied,
  onGeneratePairingToken,
}: {
  pairing: ExecutionPairingToken | null;
  pairingFailed: boolean;
  pairingLoading: boolean;
  locale: string;
  t: ReturnType<typeof useI18n>["t"];
  busy: boolean;
  copied: boolean;
  setCopied: (copied: boolean) => void;
  onGeneratePairingToken: () => Promise<void>;
}) {
  return (
    <section className="rounded-[6px] border border-(--menu-separator) p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <strong className="block text-sm font-semibold text-ink">
            {t("execution.manage.pairing.title")}
          </strong>
          <p className="mt-1 text-xs leading-[18px] text-ink-faint">
            {t("execution.manage.pairing.description")}
          </p>
        </div>
        <button
          type="button"
          disabled={pairingLoading || busy}
          onClick={() => {
            setCopied(false);
            void onGeneratePairingToken();
          }}
          className="tv-button tv-button-primary shrink-0 focus-ring"
        >
          {pairingLoading ? (
            <LoaderCircle size={18} className="animate-spin" />
          ) : (
            <KeyRound size={18} />
          )}
          {t("execution.manage.pairing.generate")}
        </button>
      </div>
      {pairing && (
        <div className="mt-3 rounded-[6px] bg-terminal-hover p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-muted">
              {t("execution.manage.pairing.expires", {
                time: new Date(pairing.expiresAtMs).toLocaleTimeString(locale, {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              })}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(pairing.token)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
              className="tv-button h-[28px] px-2 focus-ring"
            >
              {copied ? <Check size={16} /> : <Clipboard size={16} />}
              {copied
                ? t("execution.manage.pairing.copied")
                : t("execution.manage.pairing.copy")}
            </button>
          </div>
          <code className="mt-2 block break-all rounded-[6px] border border-(--menu-separator) bg-terminal-bg px-2.5 py-2 font-mono text-[13px] text-ink">
            {pairing.token}
          </code>
        </div>
      )}
      {pairingFailed && (
        <p className="mt-2 text-[13px] text-bear">
          {t("execution.manage.pairing.error")}
        </p>
      )}
    </section>
  );
}
