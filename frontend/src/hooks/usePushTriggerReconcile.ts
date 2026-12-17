"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { getDefaultStore, useAtomValue, useSetAtom } from "jotai";
import {
  alertsAtom,
  expireAlertAtom,
  settingsAtom,
  triggerAlertAtom,
  type Alert,
} from "@/store/alertStore";
import { deliverAlert } from "@/services/notifications/notify";
import { workspaceReadyAtom } from "@/store/authStore";
import { pushRegistrationAtom } from "@/store/notificationStore";
import { fetchPushAlertStatus } from "@/services/notifications/push";
import { useExternalSyncToken } from "@/hooks/useExternalSyncToken";
import { sanitizeTechnicalAlertEvidence } from "@/services/dynamicAlertTargets";
import { alertSymbolsEqual } from "@/services/alertSymbols";
import { marketSymbolsAtom } from "@/store/marketSymbolStore";

const POLL_INTERVAL_MS = 60_000;
/** Worker triggers newer than this still pop up in the open tab. */
const RECONCILE_NOTIFY_WINDOW_MS = 10 * 60_000;

/** Applies closed-browser triggers only after workspace bootstrap has settled. */
export function usePushTriggerReconcile() {
  const alerts = useAtomValue(alertsAtom);
  const alertsRef = useRef<Alert[]>(alerts);
  useLayoutEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);
  const workspaceReady = useAtomValue(workspaceReadyAtom);
  const registration = useAtomValue(pushRegistrationAtom);
  const externalSyncToken = useExternalSyncToken();
  const marketSymbols = useAtomValue(marketSymbolsAtom);
  const triggerAlert = useSetAtom(triggerAlertAtom);
  const expireAlert = useSetAtom(expireAlertAtom);
  const token = registration?.token ?? externalSyncToken;
  const activeSnapshotKey = alerts
    .map((alert) =>
      [
        alert.id,
        alert.symbol,
        alert.condition,
        alert.price,
        alert.recurring,
        alert.armingRevision,
      ].join(":"),
    )
    .sort()
    .join("|");

  useEffect(() => {
    if (!token || !workspaceReady) return;

    const reconcile = async () => {
      const status = await fetchPushAlertStatus(token);
      for (const trigger of status.triggers) {
        const alert = alertsRef.current.find((item) => item.id === trigger.alertId);
        if (!alert) continue;
        if (
          !alertSymbolsEqual(alert.symbol, trigger.symbol, marketSymbols) ||
          alert.condition !== trigger.condition ||
          alert.price !== trigger.price ||
          alert.recurring !== trigger.recurring ||
          (trigger.armingRevision !== undefined &&
            alert.armingRevision !== trigger.armingRevision)
        ) {
          continue;
        }
        const knownTriggeredAt = alert.triggeredAt ? alert.triggeredAt * 1000 : 0;
        if (trigger.triggeredAt <= knownTriggeredAt) continue;
        void Promise.resolve(
          triggerAlert(
            alert.id,
            trigger.triggerPrice,
            trigger.triggeredAt,
            trigger.targetPrice,
            sanitizeTechnicalAlertEvidence(trigger.evidence),
          ),
        ).then((outcome) => {
          // The worker committed this event (and pushed it). The open tab
          // still owes the user its popup and sound for a recent trigger;
          // older ones only converge the lists, like TradingView's log.
          if (outcome.status !== "committed") return;
          if (Math.abs(Date.now() - trigger.triggeredAt) > RECONCILE_NOTIFY_WINDOW_MS) return;
          deliverAlert(
            outcome.value,
            trigger.triggerPrice,
            getDefaultStore().get(settingsAtom),
            { remoteChannels: false },
          );
        });
      }
      for (const expiration of status.expirations) {
        const alert = alertsRef.current.find((item) => item.id === expiration.alertId);
        if (
          !alert ||
          !alertSymbolsEqual(
            alert.symbol,
            expiration.symbol,
            marketSymbols,
          ) ||
          alert.armingRevision !== expiration.armingRevision
        ) {
          continue;
        }
        expireAlert(alert.id, expiration.expiredAt);
      }
    };

    void reconcile();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reconcile();
    };
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(reconcile, POLL_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [
    activeSnapshotKey,
    expireAlert,
    marketSymbols,
    token,
    triggerAlert,
    workspaceReady,
  ]);
}
