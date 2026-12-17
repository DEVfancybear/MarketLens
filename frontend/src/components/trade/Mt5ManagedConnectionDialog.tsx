"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useSetAtom } from "jotai";
import { KeyRound, LoaderCircle, ServerCog, ShieldCheck } from "@/components/ui/icons";
import { PlatformContentDialog } from "@/components/ui/PlatformDialog";
import { useI18n } from "@/hooks/useI18n";
import {
  connectManagedMT5Account,
  getExecutionAccounts,
  reconnectManagedMT5Account,
} from "@/services/api/resources/executionApi";
import { userFacingErrorMessage } from "@/services/feedback/errorReporter";
import { applyExecutionAccountsAtom } from "@/store/executionRegistryStore";
import { pushToastAtom } from "@/store/toastStore";
import type { ExecutionAccountSummary } from "@/types/execution";
import { withFinally } from "@/utils/async";

export function Mt5ManagedConnectionDialog({
  open,
  account = null,
  onClose,
}: {
  open: boolean;
  account?: ExecutionAccountSummary | null;
  onClose: () => void;
}) {
  const formId = useId();
  const connectRequestId = useRef("");
  const [label, setLabel] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState("");
  const [persistence, setPersistence] = useState<"session" | "managed">(
    "managed",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const applyAccounts = useSetAtom(applyExecutionAccountsAtom);
  const pushToast = useSetAtom(pushToastAtom);
  const { t } = useI18n();
  const rotating = account?.connectorKind === "windows_vm";

  useEffect(() => {
    if (!open) return;
    setLabel(account?.label ?? "");
    setLogin("");
    setPassword("");
    setServer(account?.server ?? "");
    setPersistence(account?.persistence ?? "managed");
    connectRequestId.current = crypto.randomUUID();
    setError("");
  }, [account, open]);

  if (!open) return null;

  const close = () => {
    if (busy) return;
    setPassword("");
    setLogin("");
    setError("");
    connectRequestId.current = "";
    onClose();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const connect = async () => {
      if (rotating && account?.connectionRevision) {
        await reconnectManagedMT5Account(account.id, {
          expectedRevision: account.connectionRevision,
          login: login.trim(),
          password,
          server: server.trim(),
        });
      } else {
        await connectManagedMT5Account({
          requestId: connectRequestId.current || crypto.randomUUID(),
          platform: "mt5",
          login: login.trim(),
          password,
          server: server.trim(),
          label: label.trim(),
          persistence,
        });
      }
      setPassword("");
      setLogin("");
      connectRequestId.current = "";
      applyAccounts(await getExecutionAccounts());
      pushToast({
        title: rotating
          ? t("execution.managed.toast.rotateTitle")
          : t("execution.managed.toast.connectTitle"),
        message: t("execution.managed.toast.message"),
        variant: "success",
      });
      onClose();
    };
    await withFinally(async () => {
      try {
        await connect();
      } catch (cause) {
        setPassword("");
        setError(
          userFacingErrorMessage(
            cause,
            t("execution.managed.error"),
          ),
        );
      }
    }, () => setBusy(false));
  };

  return (
    <PlatformContentDialog
      open
      onClose={close}
      title={
        rotating
          ? t("execution.managed.dialog.rotateTitle")
          : t("execution.managed.dialog.connectTitle")
      }
      description={
        rotating
          ? t("execution.managed.dialog.rotateDescription", {
              account: account.label,
            })
          : t("execution.managed.dialog.connectDescription")
      }
      closeLabel={t("execution.managed.dialog.close")}
      footer={
        <div className="flex w-full justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="tv-button tv-button-secondary focus-ring"
          >
            {t("execution.managed.dialog.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className="tv-button tv-button-primary focus-ring"
          >
            {busy ? (
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            ) : (
              <ServerCog size={18} aria-hidden="true" />
            )}
            {busy
              ? t("execution.managed.dialog.submitting")
              : rotating
                ? t("execution.managed.dialog.submitRotate")
                : t("execution.managed.dialog.submitConnect")}
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <div className="rounded-[6px] bg-terminal-hover p-3 text-xs leading-[18px] text-ink-muted">
          <div className="flex items-start gap-3">
            <ShieldCheck size={18} className="shrink-0 text-bull" aria-hidden="true" />
            <p>
              {t("execution.managed.security")}
            </p>
          </div>
        </div>

        {!rotating && (
          <Field
            label={t("execution.managed.field.label")}
            htmlFor={`${formId}-label`}
            requiredText={t("execution.managed.field.required")}
          >
            <input
              id={`${formId}-label`}
              required
              maxLength={80}
              autoComplete="off"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Primary demo"
              className="tv-input mt-1.5 block w-full placeholder:text-ink-faint"
            />
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("execution.managed.field.login")}
            htmlFor={`${formId}-login`}
            requiredText={t("execution.managed.field.required")}
          >
            <input
              id={`${formId}-login`}
              required
              inputMode="numeric"
              pattern="[0-9]+"
              maxLength={32}
              autoComplete="off"
              value={login}
              onChange={(event) => setLogin(event.target.value.replace(/\D/g, ""))}
              placeholder="12345678"
              className="tv-input mt-1.5 block w-full placeholder:text-ink-faint"
            />
          </Field>
          <Field
            label={t("execution.managed.field.password")}
            htmlFor={`${formId}-password`}
            requiredText={t("execution.managed.field.required")}
          >
            <div className="relative mt-1.5">
              <KeyRound
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                aria-hidden="true"
              />
              <input
                id={`${formId}-password`}
                type="password"
                required
                maxLength={256}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="tv-input block w-full pl-9"
              />
            </div>
          </Field>
        </div>

        <Field
          label={t("execution.managed.field.server")}
          htmlFor={`${formId}-server`}
          requiredText={t("execution.managed.field.required")}
        >
          <input
            id={`${formId}-server`}
            required
            maxLength={128}
            autoComplete="off"
            value={server}
            onChange={(event) => setServer(event.target.value)}
            placeholder="Broker-MT5-Demo"
            aria-describedby={`${formId}-server-help`}
            className="tv-input mt-1.5 block w-full placeholder:text-ink-faint"
          />
          <span id={`${formId}-server-help`} className="mt-1.5 block text-xs leading-4 text-ink-faint">
            {t("execution.managed.field.serverHelp")}
          </span>
        </Field>

        {!rotating && (
          <fieldset>
            <legend className="text-sm font-semibold text-ink">
              {t("execution.managed.persistence.legend")}
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <PersistenceOption
                checked={persistence === "managed"}
                onChange={() => setPersistence("managed")}
                value="managed"
                title={t("execution.managed.persistence.managedTitle")}
                description={t(
                  "execution.managed.persistence.managedDescription",
                )}
              />
              <PersistenceOption
                checked={persistence === "session"}
                onChange={() => setPersistence("session")}
                value="session"
                title={t("execution.managed.persistence.sessionTitle")}
                description={t(
                  "execution.managed.persistence.sessionDescription",
                )}
              />
            </div>
          </fieldset>
        )}

        <div
          aria-live="assertive"
          className={
            error
              ? "text-[13px] leading-5 text-bear"
              : "sr-only"
          }
        >
          {error}
        </div>
      </form>
    </PlatformContentDialog>
  );
}

function Field({
  label,
  htmlFor,
  requiredText,
  children,
}: {
  label: string;
  htmlFor: string;
  requiredText: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-sm text-ink-muted">
      {label}
      <span className="sr-only"> ({requiredText})</span>
      {children}
    </label>
  );
}

function PersistenceOption({
  checked,
  onChange,
  value,
  title,
  description,
}: {
  checked: boolean;
  onChange: () => void;
  value: "session" | "managed";
  title: string;
  description: string;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-[6px] border border-(--menu-separator) p-3 transition-colors focus-within:border-(--accent) ${
        checked ? "bg-terminal-hover" : "hover:bg-terminal-hover"
      }`}
    >
      <input
        type="radio"
        name="mt5-persistence"
        value={value}
        checked={checked}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 shrink-0 accent-(--accent)"
      />
      <span className="min-w-0">
        <strong className="block text-sm font-normal text-ink">{title}</strong>
        <span className="mt-1 block text-xs leading-4 text-ink-faint">{description}</span>
      </span>
    </label>
  );
}
