/**
 * Alert notification dispatcher.
 *
 * All human-readable alert channels use the same Vietnamese message and the
 * same event timestamp rendered in the chart's selected time zone.
 * Host/platform receipt timestamps remain metadata and are not used as the
 * alert time.
 */
import { getDefaultStore } from "jotai";
import { pushToastAtom } from "@/store/toastStore";
import { logAtom } from "@/store/uiStore";
import { pushRegistrationAtom } from "@/store/notificationStore";
import { playAlertSound } from "./sound";
import { showBrowserNotification } from "./browser";
import { sendAlertPush } from "./push";
import { sendExternalAlert } from "./external";
import { type Alert, type AlertSettings } from "@/store/alertStore";
import { resolvedChartTimeZoneAtom } from "@/store/chartStore";
import {
  formatAlertNotificationMessage,
  formatAlertPushMessage,
  type AlertNotificationMessage,
} from "./alertMessage";
import {
  alertNotificationKey,
  claimAlertNotification,
} from "./alertNotificationDedupe";

/** How long an alert popup stays on screen before it closes by itself. */
export const ALERT_TOAST_DURATION_MS = 20_000;

function alertTriggeredAtMs(alert: Alert): number {
  return alert.triggeredAt !== undefined
    ? alert.triggeredAt * 1000
    : Date.now();
}

function alertMessageInput(
  alert: Alert,
  triggerPrice: number,
  triggeredAtMs: number,
  timeZone: string,
): AlertNotificationMessage {
  return {
    symbol: alert.symbol,
    condition: alert.condition,
    technicalTarget: alert.technicalTarget,
    targetPrice: alert.evaluatedTargetPrice ?? alert.price,
    triggerPrice,
    triggeredAt: triggeredAtMs,
    timeZone,
    note: alert.note,
    source: "browser-open",
  };
}

export function formatAlertNotification(
  alert: Alert,
  triggerPrice: number,
  triggeredAtMs = alertTriggeredAtMs(alert),
  timeZone = "UTC",
): { title: string; body: string } {
  return formatAlertNotificationMessage(
    alertMessageInput(alert, triggerPrice, triggeredAtMs, timeZone),
  );
}

export interface DeliverAlertOptions {
  /**
   * False when another evaluator (the server worker or another tab) already
   * committed the event: that evaluator owns push/Telegram/Discord, this tab
   * only shows its own popup, sound and system notification.
   */
  remoteChannels?: boolean;
}

/** Popup, sound and system notification for one event, once per browser. */
export function presentAlertLocally({
  key,
  title,
  body,
  sound,
  browser,
  toast,
  data,
  notificationBody,
}: {
  key: string;
  title: string;
  body: string;
  /** Shorter body for the system notification (lock screen shows ~2 lines). */
  notificationBody?: string;
  sound: boolean;
  browser: boolean;
  toast: boolean;
  data?: Record<string, string>;
}): boolean {
  if (!claimAlertNotification(key)) return false;
  getDefaultStore().set(logAtom, "info", `Đã kích hoạt cảnh báo: ${body}`);
  if (toast) {
    // Sticky popups piled up (up to five) until closed one by one; 8 s was
    // easy to miss. The Logs panel keeps every trigger after the popup goes.
    getDefaultStore().set(pushToastAtom, {
      title,
      message: body,
      variant: "alert",
      duration: ALERT_TOAST_DURATION_MS,
    });
  }
  if (sound) playAlertSound();
  // System notification (service worker first, so it also works on Android).
  if (browser) {
    showBrowserNotification(title, notificationBody ?? body, { tag: key, data });
  }
  return true;
}

/** Deliver one accepted trigger across all enabled local and remote channels. */
export function deliverAlert(
  alert: Alert,
  triggerPrice: number,
  settings: AlertSettings,
  options: DeliverAlertOptions = {},
): void {
  const remoteChannels = options.remoteChannels ?? true;
  const triggeredAtMs = alertTriggeredAtMs(alert);
  const timeZone = getDefaultStore().get(resolvedChartTimeZoneAtom);
  const { title, body } = formatAlertNotification(
    alert,
    triggerPrice,
    triggeredAtMs,
    timeZone,
  );
  const pushMessage = formatAlertPushMessage(
    alertMessageInput(alert, triggerPrice, triggeredAtMs, timeZone),
  );
  const targetPrice = alert.evaluatedTargetPrice ?? alert.price;
  const key = alertNotificationKey({
    eventId: alert.triggerEventId,
    alertId: alert.id,
    triggeredAtMs,
  });

  const presented = presentAlertLocally({
    key,
    title,
    body,
    toast: settings.toast,
    sound: alert.sound && settings.sound,
    browser: alert.browser && settings.browser,
    data: { alertId: alert.id, symbol: alert.symbol },
    notificationBody: pushMessage.body,
  });
  // A second copy of an already presented event (another tab committed and
  // notified) must not fan out push or chat messages again either.
  if (!presented || !remoteChannels) return;

  if (alert.push) {
    // The server fans the push out to every device of this user that has
    // push enabled (phone included), keyed by the signed-in user, so this tab
    // needs no push permission itself. Without it a one-time alert fired by an
    // open desktop tab never reached the phone: the closed-browser worker
    // only evaluates alerts that are still active.
    const registration = getDefaultStore().get(pushRegistrationAtom);
    const ownToken = settings.push ? registration?.token : undefined;
    void sendAlertPush({
      ...(ownToken ? { token: ownToken } : {}),
      title: pushMessage.title,
      body: pushMessage.body,
      alert,
      triggerPrice,
      targetPrice,
      eventKey: key,
    }).then((result) => {
      if (!result.ok) {
        getDefaultStore().set(
          logAtom,
          "warn",
          `Gửi thông báo đẩy thất bại: ${result.error}`,
        );
      }
    });
  }

  if ((alert.telegram && settings.telegram) || (alert.discord && settings.discord)) {
    void sendExternalAlert({
      alert,
      triggerPrice,
      targetPrice,
      triggeredAt: triggeredAtMs,
      timeZone,
      channels: {
        telegram: alert.telegram && settings.telegram,
        discord: alert.discord && settings.discord,
      },
    }).then((result) => {
      if (!result.ok) {
        getDefaultStore().set(
          logAtom,
          "warn",
          `Gửi thông báo Telegram/Discord thất bại: ${result.error}`,
        );
      }
    });
  }
}
