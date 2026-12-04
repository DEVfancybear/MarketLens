/**
 * Browser (system) notifications via the Notification API. SSR- and
 * failure-safe; never throws. Permission is requested explicitly from the Alert
 * Center, never implicitly.
 */
export type BrowserPermission = NotificationPermission | 'unsupported';

export const NOTIFICATION_PERMISSION_BLOCKED_MESSAGE =
  "Notifications are blocked for this site. Open the tune/lock icon next to the address, set Notifications to Allow in Site settings, then reload.";

export function browserNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserPermission(): BrowserPermission {
  if (!browserNotificationsSupported()) return 'unsupported';
  return Notification.permission;
}

/** Ask the user to allow system notifications. Returns the resulting state. */
export async function requestBrowserPermission(): Promise<BrowserPermission> {
  if (!browserNotificationsSupported()) return 'unsupported';
  // Chromium blocks the prompt after repeated dismissals. Calling the API
  // again only produces a console warning; the user must change Site settings.
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface BrowserNotificationOptions {
  /**
   * One tag per alert event. A shared tag made every new alert silently
   * replace the previous one; the same tag as the FCM push lets the service
   * worker collapse the two copies of one event.
   */
  tag?: string;
  data?: Record<string, string>;
}

function showPageNotification(
  title: string,
  body: string,
  options: BrowserNotificationOptions,
): void {
  try {
    const n = new Notification(title, {
      body,
      tag: options.tag ?? 'smc-alert',
      icon: '/favicon.ico',
      data: options.data,
    });
    // Focus the tab when the user clicks the notification.
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        /* ignore */
      }
    };
  } catch {
    /* ignore */
  }
}

/**
 * Show a system notification if (and only if) permission has been granted.
 * Prefers the registered service worker: Chrome on Android throws
 * "Illegal constructor" for `new Notification()`, which used to be swallowed
 * so mobile users never saw a browser alert.
 */
export function showBrowserNotification(
  title: string,
  body: string,
  options: BrowserNotificationOptions = {},
): void {
  if (!browserNotificationsSupported() || Notification.permission !== 'granted') return;
  const serviceWorker =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined;
  if (!serviceWorker) {
    showPageNotification(title, body, options);
    return;
  }
  void serviceWorker
    .getRegistration()
    .then(async (registration) => {
      if (!registration) {
        showPageNotification(title, body, options);
        return;
      }
      await registration.showNotification(title, {
        body,
        tag: options.tag ?? 'smc-alert',
        icon: '/favicon.ico',
        data: options.data ?? {},
        // A new event with a reused tag must still alert the user.
        renotify: Boolean(options.tag),
        requireInteraction: true,
      } as NotificationOptions);
    })
    .catch(() => showPageNotification(title, body, options));
}
