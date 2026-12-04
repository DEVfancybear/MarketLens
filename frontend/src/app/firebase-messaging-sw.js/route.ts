import { NextResponse } from "next/server";
import { firebaseWorkerContentSecurityPolicy } from "@/services/security/contentSecurityPolicy";

export const dynamic = "force-dynamic";

const FIREBASE_CDN_VERSION = "12.15.0";

function workerSource(): string {
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
    messagingSenderId:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
  };

  return `
importScripts("https://www.gstatic.com/firebasejs/${FIREBASE_CDN_VERSION}/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/${FIREBASE_CDN_VERSION}/firebase-messaging-compat.js");

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const firebaseConfig = ${JSON.stringify(config)};
const configured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.appId &&
  firebaseConfig.messagingSenderId
);

if (configured && self.firebase?.apps?.length === 0) {
  firebase.initializeApp(firebaseConfig);
}

if (configured && self.firebase?.messaging) {
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || payload.data?.title || "🚨 Cảnh báo giá";
    // One tag per alert event: the open tab's system notification and every
    // push copy of the same event collapse, while a new trigger of the same
    // recurring alert still alerts (renotify) instead of silently replacing.
    const tag = payload.data?.eventKey || payload.data?.alertId || "smc-alert";
    const options = {
      body: payload.notification?.body || payload.data?.body || "",
      icon: "/favicon.ico",
      tag,
      renotify: tag !== "smc-alert",
      requireInteraction: true,
      data: payload.data || {},
    };
    // The open tab's fan-out and the closed-browser worker can both push the
    // same event to this device: show it once, without a second sound.
    if (!payload.data || !payload.data.eventKey) {
      return self.registration.showNotification(title, options);
    }
    // A browser without getNotifications (or one that rejects it) must still
    // show the alert: a push without a notification is lost, and iOS revokes
    // the subscription after silent pushes.
    return Promise.resolve()
      .then(() => self.registration.getNotifications({ tag: tag }))
      .catch(() => [])
      .then((shown) => {
        if (shown && shown.length > 0) return undefined;
        return self.registration.showNotification(title, options);
      });
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const symbol = String(event.notification.data?.symbol || "").trim().toUpperCase();
  const targetUrl = symbol
    ? "/?symbol=" + encodeURIComponent(symbol) + "&source=alert"
    : "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (symbol && "postMessage" in client) {
          client.postMessage({ type: "OPEN_ALERT_SYMBOL", symbol });
        }
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    })
  );
});
`;
}

export function GET() {
  return new NextResponse(workerSource(), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Service-Worker-Allowed": "/",
      "Cache-Control": "no-store",
      "Content-Security-Policy": firebaseWorkerContentSecurityPolicy,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
