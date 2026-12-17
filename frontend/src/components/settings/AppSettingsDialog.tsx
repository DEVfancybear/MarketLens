"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAtom, useAtomValue } from "jotai";
import {
  Check,
  CheckCircle2,
  CircleAlert,
  Loader2,
  MessageCircle,
  Send,
  ShieldCheck,
  X,
} from "@/components/ui/icons";
import { authUserAtom, backendSessionAtom } from "@/store/authStore";
import { integrationSettingsOpenAtom } from "@/store/integrationSettingsStore";
import {
  getIntegrationSettings,
  saveIntegrationSettings,
  testIntegration,
  type IntegrationSettingsWrite,
} from "@/services/api/resources/integrationsApi";
import { errorMessage } from "@/services/api/errors";
import { withFinally } from "@/utils/async";
import {
  APP_SETTINGS_OVERLAY_STACK_CLASS,
  createEmptyIntegrationDraft,
  mergeLoadedIntegrationSettings,
  type IntegrationDraftField,
} from "./integrationSettingsDraft";

const fieldClassName = "tv-input w-full placeholder:text-ink-faint";

export function AppSettingsDialog() {
  const [open, setOpen] = useAtom(integrationSettingsOpenAtom);
  const backendSession = useAtomValue(backendSessionAtom);
  const userID = useAtomValue(authUserAtom)?.uid ?? null;
  const [draft, setDraft] = useState<IntegrationSettingsWrite>(
    createEmptyIntegrationDraft,
  );
  const [configured, setConfigured] = useState({
    telegram: false,
    discord: false,
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "error" | null>(
    null,
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dirtyFieldsRef = useRef(new Set<IntegrationDraftField>());
  const loadSequenceRef = useRef(0);
  const sessionIdentityRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    sessionIdentityRef.current = backendSession ? userID : null;
  });

  const updateDraft = (
    field: IntegrationDraftField,
    update: (current: IntegrationSettingsWrite) => IntegrationSettingsWrite,
  ) => {
    dirtyFieldsRef.current.add(field);
    setDraft(update);
  };

  useEffect(() => {
    if (!open || !backendSession) {
      if (open) setBusy(false);
      return;
    }
    const sequence = ++loadSequenceRef.current;
    let cancelled = false;
    dirtyFieldsRef.current.clear();
    setBusy(true);
    setMessage("");
    setMessageTone(null);
    getIntegrationSettings()
      .then((value) => {
        if (cancelled || sequence !== loadSequenceRef.current) return;
        setDraft((current) =>
          mergeLoadedIntegrationSettings(
            current,
            value,
            dirtyFieldsRef.current,
          ),
        );
        setConfigured({
          telegram: value.telegram.botTokenConfigured,
          discord: value.discord.webhookConfigured,
        });
      })
      .catch(() => {
        if (cancelled || sequence !== loadSequenceRef.current) return;
        setMessage("Unable to load integration settings.");
        setMessageTone("error");
      })
      .finally(() => {
        if (!cancelled && sequence === loadSequenceRef.current) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backendSession, open, userID]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog || dialog.contains(document.activeElement)) return;
      closeButtonRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute("hidden"));
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, setOpen]);

  if (!open) return null;

  const applySaved = (
    value: Awaited<ReturnType<typeof saveIntegrationSettings>>,
  ) => {
    dirtyFieldsRef.current.clear();
    setConfigured({
      telegram: value.telegram.botTokenConfigured,
      discord: value.discord.webhookConfigured,
    });
    setDraft((current) => ({
      ...current,
      telegram: {
        ...current.telegram,
        botToken: "",
        clearBotToken: false,
      },
      discord: {
        ...current.discord,
        webhookUrl: "",
        clearWebhook: false,
      },
    }));
  };

  const save = async () => {
    const operationIdentity = sessionIdentityRef.current;
    setBusy(true);
    setMessage("");
    setMessageTone(null);
    await withFinally(async () => {
      try {
        const value = await saveIntegrationSettings(draft);
        if (!operationIdentity) return;
        if (sessionIdentityRef.current !== operationIdentity) return;
        applySaved(value);
        setMessage("Settings saved.");
        setMessageTone("success");
      } catch (error) {
        setMessage(
          errorMessage(error, "Save failed. Check the fields and backend session."),
        );
        setMessageTone("error");
      }
    }, () => setBusy(false));
  };

  const test = async (channel: "telegram" | "discord") => {
    const operationIdentity = sessionIdentityRef.current;
    setBusy(true);
    setMessage("");
    setMessageTone(null);
    await withFinally(async () => {
      try {
        const value = await saveIntegrationSettings(draft);
        if (!operationIdentity) return;
        if (sessionIdentityRef.current !== operationIdentity) return;
        applySaved(value);
        await testIntegration(channel);
        if (sessionIdentityRef.current !== operationIdentity) return;
        setMessage(`${channel} settings saved and test sent.`);
        setMessageTone("success");
      } catch (error) {
        setMessage(errorMessage(error, `${channel} test failed.`));
        setMessageTone("error");
      }
    }, () => setBusy(false));
  };

  return (
    <div
      className={`platform-dialog-overlay fixed inset-0 ${APP_SETTINGS_OVERLAY_STACK_CLASS} flex items-stretch justify-center bg-(--scrim) sm:items-center sm:p-4`}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div
        ref={dialogRef}
        data-platform-dialog
        role="dialog"
        aria-modal="true"
        aria-labelledby="integration-settings-title"
        aria-describedby="integration-settings-description"
        aria-busy={busy}
        className="tv-dialog platform-dialog platform-dialog--fullscreen h-dvh w-full sm:h-auto sm:max-h-[min(90dvh,820px)] sm:max-w-[760px]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header
          data-dialog-header
          className="tv-dialog-header shrink-0 pt-[env(safe-area-inset-top)]!"
        >
          <div className="min-w-0 flex-1 py-3">
            <h2
              id="integration-settings-title"
              className="tv-dialog-title"
            >
              Connections & notifications
            </h2>
            <p
              id="integration-settings-description"
              className="mt-1 max-w-xl text-[14px] leading-5 text-ink-muted"
            >
              Connect execution and alert channels. Secrets are encrypted by the
              backend and never returned.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink focus-ring"
            aria-label="Close connection settings"
          >
            <X size={22} aria-hidden="true" />
          </button>
        </header>

        <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          {!backendSession ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
              <ShieldCheck size={32} className="text-ink-faint" aria-hidden="true" />
              <h3 className="mt-4 text-[16px] font-semibold text-ink">
                Sign in required
              </h3>
              <p className="mt-2 max-w-sm text-[14px] leading-5 text-ink-muted">
                Sign in and establish a backend session to manage private
                integrations.
              </p>
            </div>
          ) : (
            <fieldset
              disabled={busy}
              className="m-0 min-w-0 space-y-5 border-0 p-0"
            >
              <Section
                icon={<Send size={18} />}
                title="Telegram"
                note="Send trading alerts through a bot to a target chat."
                configured={configured.telegram}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Secret
                    label="Bot token"
                    configured={configured.telegram}
                    value={draft.telegram.botToken}
                    onChange={(value) =>
                      updateDraft("telegram.botToken", (current) => ({
                        ...current,
                        telegram: {
                          ...current.telegram,
                          botToken: value,
                          clearBotToken: false,
                        },
                      }))
                    }
                    onClear={() =>
                      updateDraft("telegram.botToken", (current) => ({
                        ...current,
                        telegram: {
                          ...current.telegram,
                          botToken: "",
                          clearBotToken: true,
                        },
                      }))
                    }
                    emptyPlaceholder="Example: 123456789:AA..."
                  />
                  <Input
                    label="Chat ID"
                    value={draft.telegram.chatId}
                    onChange={(value) =>
                      updateDraft("telegram.chatId", (current) => ({
                        ...current,
                        telegram: { ...current.telegram, chatId: value },
                      }))
                    }
                    placeholder="Example: 123456789"
                    autoComplete="off"
                  />
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Toggle
                    label="Enable Telegram alerts"
                    checked={draft.telegram.enabled}
                    onChange={(value) =>
                      updateDraft("telegram.enabled", (current) => ({
                        ...current,
                        telegram: { ...current.telegram, enabled: value },
                      }))
                    }
                  />
                  <TestButton
                    disabled={
                      busy ||
                      !(configured.telegram || draft.telegram.botToken.trim()) ||
                      !draft.telegram.chatId.trim()
                    }
                    onClick={() => void test("telegram")}
                  />
                </div>
              </Section>

              <Section
                icon={<MessageCircle size={18} />}
                title="Discord"
                note="Deliver alerts to a Discord channel through an incoming webhook."
                configured={configured.discord}
              >
                <Secret
                  label="Webhook URL"
                  configured={configured.discord}
                  value={draft.discord.webhookUrl}
                  onChange={(value) =>
                    updateDraft("discord.webhookUrl", (current) => ({
                      ...current,
                      discord: {
                        ...current.discord,
                        webhookUrl: value,
                        clearWebhook: false,
                      },
                    }))
                  }
                  onClear={() =>
                    updateDraft("discord.webhookUrl", (current) => ({
                      ...current,
                      discord: {
                        ...current.discord,
                        webhookUrl: "",
                        clearWebhook: true,
                      },
                    }))
                  }
                />
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Toggle
                    label="Enable Discord alerts"
                    checked={draft.discord.enabled}
                    onChange={(value) =>
                      updateDraft("discord.enabled", (current) => ({
                        ...current,
                        discord: { ...current.discord, enabled: value },
                      }))
                    }
                  />
                  <TestButton
                    disabled={
                      busy ||
                      !(configured.discord || draft.discord.webhookUrl.trim())
                    }
                    onClick={() => void test("discord")}
                  />
                </div>
              </Section>
            </fieldset>
          )}
        </div>

        <footer
          data-dialog-footer
          className="tv-dialog-footer flex-col items-stretch! pt-3! pb-[max(0.75rem,env(safe-area-inset-bottom))]! sm:flex-row sm:items-center! sm:py-0!"
        >
          <div
            className={`flex min-h-5 items-start gap-2 text-[14px] leading-5 ${
              messageTone === "error"
                ? "text-bear"
                : messageTone === "success"
                  ? "text-bull"
                  : "text-ink-muted"
            }`}
            role={messageTone === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            {messageTone === "success" && (
              <CheckCircle2 className="mt-0.5 shrink-0" size={15} aria-hidden="true" />
            )}
            {messageTone === "error" && (
              <CircleAlert className="mt-0.5 shrink-0" size={15} aria-hidden="true" />
            )}
            <span>{message}</span>
          </div>
          <button
            type="button"
            disabled={busy || !backendSession}
            onClick={() => void save()}
            className="tv-button tv-button-primary w-full shrink-0 focus-ring sm:w-auto"
          >
            {busy ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            Save settings
          </button>
        </footer>
      </div>
    </div>
  );
}

function Section({
  icon,
  title,
  note,
  configured,
  verified = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  configured: boolean;
  verified?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-(--menu-separator) pb-5 last:border-b-0 last:pb-0">
      <div className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center text-ink-muted">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
            {configured && (
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-terminal-hover px-1.5 py-0.5 text-[12px] text-ink-muted">
                <Check size={12} aria-hidden="true" />
                Configured
              </span>
            )}
            {verified && (
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-bull/10 px-1.5 py-0.5 text-[12px] text-bull">
                <ShieldCheck size={12} aria-hidden="true" />
                Verified
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] leading-4 text-ink-faint">{note}</p>
        </div>
      </div>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] text-ink-muted">
        {label}
      </label>
      <input
        id={id}
        className={fieldClassName}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Secret({
  label,
  configured,
  value,
  onChange,
  onClear,
  emptyPlaceholder = "Not configured",
}: {
  label: string;
  configured: boolean;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  emptyPlaceholder?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] text-ink-muted">
        {label}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="new-password"
        aria-describedby={configured ? hintId : undefined}
        className={fieldClassName}
        value={value}
        placeholder={configured ? "Configured — enter to replace" : emptyPlaceholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {configured && (
        <div
          id={hintId}
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] leading-5"
        >
          <span className="inline-flex items-center gap-1.5 text-bull">
            <CheckCircle2 size={14} aria-hidden="true" />
            A secret is stored securely
          </span>
          <button
            type="button"
            onClick={onClear}
            className="h-8 rounded-[6px] px-2 text-[14px] text-bear hover:bg-terminal-hover focus-ring"
          >
            Clear saved secret
          </button>
        </div>
      )}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-9 items-center gap-3 rounded-[6px] text-left text-[14px] text-ink focus-ring"
    >
      <span
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked
            ? "border-brand bg-brand"
            : "border-terminal-border-strong bg-terminal-bg"
        }`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-0.5 h-[18px] w-[18px] rounded-full bg-(--accent-contrast) shadow-xs transition-transform ${
            checked ? "translate-x-[20px]" : "translate-x-0.5"
          }`}
        />
      </span>
      <span>{label}</span>
    </button>
  );
}

function TestButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="tv-button w-full focus-ring sm:w-auto"
    >
      <Send size={15} aria-hidden="true" />
      Save & send test
    </button>
  );
}
