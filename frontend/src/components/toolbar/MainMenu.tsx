"use client";

import { useAtomValue, useSetAtom } from "jotai";
import { Check, KeyRound, LogOut, Menu, Moon } from "@/components/ui/icons";
import { Dropdown, MenuItem } from "@/components/ui/Dropdown";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { useGoogleSignIn } from "@/components/auth/SignInButton";
import { authErrorAtom, authStatusAtom, authUserAtom } from "@/store/authStore";
import { themeAtom, toggleThemeAtom } from "@/store/uiStore";
import { appLanguageAtom, setAppLanguageAtom } from "@/store/localeStore";
import { APP_LANGUAGE_LABELS, type AppLanguage } from "@/i18n/localization";
import { authUserInitials, signOutFromTerminal } from "@/services/auth/terminalAccount";
import { openTradeSecuritySettings } from "@/services/security/tradePassword";
import { useConnectionMeta } from "@/hooks/useConnectionStatus";
import { useI18n } from "@/hooks/useI18n";

/**
 * TradingView top-left main menu: the corner button above the drawing toolbar
 * (avatar when signed in, hamburger otherwise). Holds account actions, the
 * dark theme switch, language and the market-data connection status — the
 * controls TradingView keeps out of the chart header.
 */
export function MainMenu() {
  const { t } = useI18n();
  const status = useAtomValue(authStatusAtom);
  const user = useAtomValue(authUserAtom);
  const authError = useAtomValue(authErrorAtom);
  const theme = useAtomValue(themeAtom);
  const toggleTheme = useSetAtom(toggleThemeAtom);
  const language = useAtomValue(appLanguageAtom);
  const setLanguage = useSetAtom(setAppLanguageAtom);
  const connection = useConnectionMeta();
  const signingIn = status === "authenticating";
  const signIn = useGoogleSignIn(signingIn);
  const signedIn = status === "authed" && user;

  const avatar = signedIn ? (
    <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-terminal-input text-[11px] font-semibold text-ink">
      {user.photoUrl ? (
        <img src={user.photoUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        authUserInitials(user)
      )}
    </span>
  ) : null;

  return (
    <Dropdown
      width={260}
      trigger={(open) => (
        <button
          type="button"
          aria-label="Main menu"
          aria-haspopup="menu"
          aria-expanded={open}
          title={signedIn ? (user.email ?? user.displayName ?? "Account") : "Main menu"}
          className="relative flex h-[34px] w-[34px] items-center justify-center rounded-[4px] text-ink transition-colors hover:bg-terminal-hover focus-ring"
        >
          {avatar ?? <Menu size={22} strokeWidth={1.5} />}
          {connection.status !== "connected" && (
            <span
              aria-hidden="true"
              className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full ring-2 ring-terminal-panel"
              style={{ backgroundColor: connection.color }}
            />
          )}
        </button>
      )}
    >
      {(close) => (
        <div role="menu" aria-label="Main menu">
          {signedIn ? (
            <>
              <div className="flex items-center gap-3 px-3 py-2">
                {avatar}
                <div className="min-w-0">
                  <div className="truncate text-[14px] text-ink">{user.displayName ?? "Signed in"}</div>
                  {user.email && <div className="truncate text-[12px] text-ink-faint">{user.email}</div>}
                </div>
              </div>
              <MenuItem role="menuitem" onClick={() => { close(); openTradeSecuritySettings(); }}>
                <span className="tv-menu-icon"><KeyRound size={18} strokeWidth={1.5} /></span>
                Trade security
              </MenuItem>
              <MenuItem role="menuitem" onClick={() => { close(); void signOutFromTerminal(); }}>
                <span className="tv-menu-icon"><LogOut size={18} strokeWidth={1.5} /></span>
                Sign out
              </MenuItem>
            </>
          ) : (
            <MenuItem
              role="menuitem"
              disabled={signingIn || status === "loading"}
              onClick={() => { close(); void signIn(); }}
            >
              <span className="tv-menu-icon"><GoogleIcon size={16} /></span>
              <span className={authError ? "text-bear" : undefined} title={authError ?? undefined}>
                {signingIn ? "Signing in..." : "Sign in"}
              </span>
            </MenuItem>
          )}
          <div className="tv-menu-separator" role="separator" />
          <MenuItem
            role="menuitemcheckbox"
            aria-checked={theme === "dark"}
            onClick={() => toggleTheme()}
          >
            <span className="tv-menu-icon"><Moon size={18} strokeWidth={1.5} /></span>
            {t("toolbar.theme.dark")}
            <span
              aria-hidden="true"
              className={`ml-auto flex h-[18px] w-8 items-center rounded-full p-0.5 transition-colors ${theme === "dark" ? "bg-brand" : "bg-terminal-input"}`}
            >
              <span className={`h-3.5 w-3.5 rounded-full bg-white transition-transform ${theme === "dark" ? "translate-x-3.5" : ""}`} />
            </span>
          </MenuItem>
          <div className="tv-menu-section">{t("language.label")}</div>
          {(Object.keys(APP_LANGUAGE_LABELS) as AppLanguage[]).map((option) => (
            <MenuItem
              key={option}
              role="menuitemradio"
              aria-checked={language === option}
              active={language === option}
              onClick={() => { setLanguage(option); close(); }}
            >
              <span className="tv-menu-icon">
                {language === option && <Check size={16} strokeWidth={2} />}
              </span>
              {APP_LANGUAGE_LABELS[option]}
            </MenuItem>
          ))}
          <div className="tv-menu-separator" role="separator" />
          <div className="flex items-center gap-3 px-3 py-1.5 text-[12px] text-ink-faint">
            <span className="flex w-7 justify-center">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: connection.color }} />
            </span>
            Market data: {connection.label}
          </div>
        </div>
      )}
    </Dropdown>
  );
}
