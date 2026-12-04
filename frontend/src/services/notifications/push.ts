import { deleteToken, getToken } from "firebase/messaging";
import type { Alert } from "@/store/alertStore";
import type { PushPermission, PushRegistration } from "@/store/notificationStore";
import type {
  PushAlertReconcileStatus,
} from "@/types/pushAlerts";
import {
  getFirebaseConfigStatus,
  getFirebaseMessaging,
  getFirebaseVapidKey,
} from "@/services/firebase/client";
import {
  deletePushToken as deleteBackendPushToken,
  registerPushToken as registerBackendPushToken,
} from "@/services/api/resources/alertsApi";
import { currentIdToken } from "@/services/auth/firebaseAuth";
import { NOTIFICATION_PERMISSION_BLOCKED_MESSAGE } from "./browser";
import { isIosDevice } from "@/services/auth/browserAuthPolicy";
import { isStandaloneDisplay } from "@/services/platform/displayMode";

/** iOS delivers web push only to a site opened from the Home Screen (iOS 16.4+). */
export const IOS_HOME_SCREEN_PUSH_MESSAGE =
  "On iPhone and iPad, push works only in the installed app: tap Share, choose Add to Home Screen, open MarketLens from the Home Screen icon and turn push on there.";
import { PushAlertSyncQueue } from "./pushAlertSyncQueue";
import { buildPushAlertSnapshot } from "./pushAlertSnapshot";
import {
  postAuthenticatedPushJson,
  pushRequestErrorMessage,
  type PushPostResult,
} from "./pushRequest";

export interface PushCapability {
  supported: boolean;
  configured: boolean;
  permission: PushPermission;
  error?: string;
}

export interface PushSendPayload {
  /** This browser's own FCM token when it has push enabled; optional. */
  token?: string;
  title: string;
  body: string;
  alert: Alert;
  triggerPrice: number;
  targetPrice: number;
  /** Notification dedupe key; the service worker uses it as the tag. */
  eventKey: string;
}

async function postJson(
  url: string,
  body: unknown,
  init?: Pick<RequestInit, "keepalive"> & {
    timeoutMs?: number;
    retries?: number;
    retryDelayMs?: number;
  },
): Promise<PushPostResult> {
  try {
    const idToken = await currentIdToken();
    if (!idToken) {
      return { ok: false, error: "Sign in is required for remote push notifications." };
    }
    return postAuthenticatedPushJson(url, body, {
      idToken,
      keepalive: init?.keepalive,
      timeoutMs: init?.timeoutMs,
      retries: init?.retries,
      retryDelayMs: init?.retryDelayMs,
    });
  } catch (error) {
    return {
      ok: false,
      error: pushRequestErrorMessage(error),
    };
  }
}

function notificationPermission(): PushPermission {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

const FIREBASE_ENV_LABEL: Record<string, string> = {
  apiKey: "NEXT_PUBLIC_FIREBASE_API_KEY",
  authDomain: "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  projectId: "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  appId: "NEXT_PUBLIC_FIREBASE_APP_ID",
  messagingSenderId: "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
};

const pushAlertSyncQueue = new PushAlertSyncQueue();

function waitForServiceWorkerActive(
  registration: ServiceWorkerRegistration,
): Promise<ServiceWorkerRegistration> {
  if (registration.active) return Promise.resolve(registration);

  const pendingWorker = registration.installing ?? registration.waiting;
  if (!pendingWorker) {
    return navigator.serviceWorker.ready.then(() => registration);
  }

  return new Promise((resolve, reject) => {
    const worker = pendingWorker;
    const timeout = window.setTimeout(() => {
      worker.removeEventListener("statechange", onStateChange);
      reject(new Error("Service worker did not become active in time."));
    }, 10_000);

    function onStateChange() {
      if (worker.state !== "activated") return;
      window.clearTimeout(timeout);
      worker.removeEventListener("statechange", onStateChange);
      resolve(registration);
    }

    worker.addEventListener("statechange", onStateChange);
  });
}

export async function getPushCapability(): Promise<PushCapability> {
  if (
    typeof window !== "undefined" &&
    isIosDevice(window.navigator.userAgent, window.navigator.maxTouchPoints) &&
    !isStandaloneDisplay()
  ) {
    return {
      supported: false,
      configured: false,
      permission: "unsupported",
      error: IOS_HOME_SCREEN_PUSH_MESSAGE,
    };
  }
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator)
  ) {
    return {
      supported: false,
      configured: false,
      permission: "unsupported",
      error: "Push notifications are not supported in this browser.",
    };
  }

  const config = getFirebaseConfigStatus();
  const vapidKey = getFirebaseVapidKey();
  if (!config.configured || !vapidKey) {
    return {
      supported: true,
      configured: false,
      permission: notificationPermission(),
      error: [
        ...config.missing.map((key) => FIREBASE_ENV_LABEL[key] ?? key),
        !vapidKey ? "NEXT_PUBLIC_FIREBASE_VAPID_KEY" : "",
      ]
        .filter(Boolean)
        .join(", "),
    };
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) {
    return {
      supported: false,
      configured: true,
      permission: notificationPermission(),
      error: "Firebase Messaging is not supported in this browser.",
    };
  }

  const permission = notificationPermission();
  return {
    supported: true,
    configured: true,
    permission,
    error:
      permission === "denied"
        ? NOTIFICATION_PERMISSION_BLOCKED_MESSAGE
        : undefined,
  };
}

export async function registerPushToken(
  syncBackend = false,
): Promise<PushRegistration> {
  const capability = await getPushCapability();
  if (!capability.supported) {
    throw new Error(capability.error ?? "Push notifications are unsupported.");
  }
  if (!capability.configured) {
    throw new Error(capability.error ?? "Firebase push is not configured.");
  }

  let permission = notificationPermission();
  if (permission === "denied") {
    throw new Error(NOTIFICATION_PERMISSION_BLOCKED_MESSAGE);
  }
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) {
    throw new Error("Firebase Messaging is unavailable.");
  }

  const registration = await navigator.serviceWorker.register(
    "/firebase-messaging-sw.js",
  );
  await registration.update().catch(() => undefined);
  const activeRegistration = await waitForServiceWorkerActive(registration);
  const token = await getToken(messaging, {
    vapidKey: getFirebaseVapidKey(),
    serviceWorkerRegistration: activeRegistration,
  });

  if (!token) {
    throw new Error("Firebase did not return a push token.");
  }

  const now = Date.now();
  const registered = await postJson(
    "/api/push/register",
    { token },
    {
      // Registration is idempotent. One retry covers a backend cold start or
      // an auth/network abort without duplicating notification sends.
      retries: 1,
      retryDelayMs: 250,
    },
  );
  if (!registered.ok) {
    throw new Error(`Push token server registration failed: ${registered.error}`);
  }
  if (syncBackend) {
    await registerBackendPushToken({
      fcmToken: token,
      platform: "web",
      permission,
    });
  }

  return {
    token,
    permission,
    createdAt: now,
    updatedAt: now,
  };
}

export async function unregisterPushToken(): Promise<void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return;
  try {
    await deleteToken(messaging);
  } catch {
    /* Token may already be gone or unavailable. Local state is still cleared. */
  }
}

export async function unregisterServerPushToken(
  token: string,
  syncBackend = false,
): Promise<void> {
  if (syncBackend) {
    await deleteBackendPushToken(token).catch(() => undefined);
  }
  await postJson("/api/push/unregister", { token });
}

export async function syncServerPushAlerts({
  token,
  deliveryToken,
  notificationTimeZone,
  settingsPush,
  settingsTelegram,
  settingsDiscord,
  alerts,
}: {
  token: string;
  deliveryToken?: string;
  notificationTimeZone?: string;
  settingsPush: boolean;
  settingsTelegram?: boolean;
  settingsDiscord?: boolean;
  alerts: Alert[];
}, init?: Pick<RequestInit, "keepalive">): Promise<{ ok: true } | { ok: false; error: string }> {
  const snapshot = buildPushAlertSnapshot(alerts);
  if (!snapshot.ok) return snapshot;
  return pushAlertSyncQueue.enqueue(token, () =>
    postJson(
      "/api/push/alerts/sync",
      {
        token,
        deliveryToken,
        notificationTimeZone,
        settingsPush,
        settingsTelegram,
        settingsDiscord,
        alerts: snapshot.alerts,
      },
      init,
    ),
  );
}

export async function fetchPushAlertStatus(
  token: string,
): Promise<PushAlertReconcileStatus> {
  try {
    const idToken = await currentIdToken();
    if (!idToken) return { triggers: [], expirations: [] };
    const res = await fetch("/api/push/alerts/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) return { triggers: [], expirations: [] };
    const body = (await res.json()) as Partial<PushAlertReconcileStatus>;
    return {
      triggers: body.triggers ?? [],
      expirations: body.expirations ?? [],
    };
  } catch {
    return { triggers: [], expirations: [] };
  }
}

export async function sendAlertPush(
  payload: PushSendPayload,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return postJson("/api/push/send", {
    ...(payload.token ? { token: payload.token } : {}),
    // Deliver to every push-enabled device of this user, not only this one.
    fanOut: true,
    title: payload.title,
    body: payload.body,
    data: {
      eventKey: payload.eventKey,
      alertId: payload.alert.id,
      symbol: payload.alert.symbol,
      condition: payload.alert.condition,
      targetPrice: String(payload.targetPrice),
      triggerPrice: String(payload.triggerPrice),
      source: "browser",
    },
  });
}
