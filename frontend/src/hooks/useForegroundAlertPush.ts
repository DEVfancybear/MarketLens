"use client";

import { useEffect } from "react";
import { getDefaultStore, useAtomValue } from "jotai";
import { onMessage } from "firebase/messaging";
import { pushRegistrationAtom } from "@/store/notificationStore";
import { settingsAtom } from "@/store/alertStore";
import { getFirebaseMessaging } from "@/services/firebase/client";
import { presentAlertLocally } from "@/services/notifications/notify";
import { alertNotificationKey } from "@/services/notifications/alertNotificationDedupe";

/**
 * Firebase hands a push to the page instead of the service worker whenever a
 * window of this origin is visible, and the service worker then shows
 * nothing. Without this handler a trigger committed by the server worker (or
 * by another device) was silent in the very tab the user was looking at.
 */
export function useForegroundAlertPush(): void {
  const registration = useAtomValue(pushRegistrationAtom);
  const token = registration?.token;

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void getFirebaseMessaging()
      .then((messaging) => {
        if (!messaging || cancelled) return;
        unsubscribe = onMessage(messaging, (payload) => {
          const data = payload.data ?? {};
          const title = payload.notification?.title || data.title;
          const body = payload.notification?.body || data.body;
          if (!title || !body) return;
          const alertId = data.alertId ?? "push";
          const triggeredAtMs = Number(data.triggeredAt);
          const key =
            data.eventKey?.trim() ||
            alertNotificationKey({
              alertId,
              triggeredAtMs: Number.isFinite(triggeredAtMs) ? triggeredAtMs : undefined,
            });
          const settings = getDefaultStore().get(settingsAtom);
          presentAlertLocally({
            key,
            title,
            body,
            toast: settings.toast,
            sound: settings.sound,
            // The page is visible, so the popup is enough.
            browser: false,
          });
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [token]);
}
