import { backendLogout } from "@/services/auth/authClient";
import { signOutUser } from "@/services/auth/firebaseAuth";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import type { AuthUser } from "@/store/authStore";
import { flushChartSettings, flushDrawingSync, flushIndicatorSync } from "@/store/chartStore";
import { flushUISettings } from "@/store/uiStore";
import { flushSymbolNotes } from "@/store/symbolNotesStore";
import { flushChartTaskTabs } from "@/services/api/chartTaskTabsSyncRuntime";

export function authUserInitials(user: AuthUser | null): string {
  if (!user) return "?";
  const source = user.displayName || user.email || "?";
  const parts = source.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? parts.at(-1)?.[0] ?? "" : "";
  return `${first}${second}`.toUpperCase();
}

export async function signOutFromTerminal() {
  try {
    await Promise.all([
      flushChartSettings(),
      flushUISettings(),
      flushSymbolNotes(),
      flushChartTaskTabs(),
      flushDrawingSync(),
      flushIndicatorSync(),
    ]);
  } catch (error) {
    reportFrontendError(error, {
      title: "Chart preference sync failed",
      logPrefix: "Chart preference sync failed before sign-out",
    });
  }

  try {
    // Fail closed: do not present the browser as signed out while its HttpOnly
    // backend session may still authorize real execution. The user stays
    // visibly signed in and can retry once the backend is reachable.
    await backendLogout();
  } catch (error) {
    reportFrontendError(error, {
      title: "Backend sign-out failed",
      logPrefix: "Backend sign-out failed",
    });
    return;
  }

  try {
    await signOutUser();
  } catch (error) {
    reportFrontendError(error, {
      title: "Sign-out failed",
      logPrefix: "Firebase sign-out failed",
    });
  }
}
