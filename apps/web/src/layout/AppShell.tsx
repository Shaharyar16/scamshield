import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { Outlet, ScrollRestoration, isRouteErrorResponse, useLocation, useRouteError } from "react-router";
import { Button } from "../components/Button";
import { ErrorState, Skeleton } from "../components/States";
import { initRemoteConfig } from "../lib/remoteConfig";
import { Footer } from "./Footer";
import { TopBar } from "./TopBar";
import { tNow, useI18n, type StringKey } from "../i18n";

const TITLES: Record<string, StringKey> = {
  "/": "title.home",
  "/check": "title.check",
  "/check/explain": "title.explain",
  "/history": "title.history",
  "/community": "title.community",
  "/privacy": "title.privacy",
  "/under-the-hood": "title.uth",
  "/practice": "title.practice",
  "/family": "title.family",
  "/judges": "title.judges",
  "/dev/components": "title.components",
};

function RouteLoading() {
  const { t } = useI18n();
  return (
    // At least a screen tall, so the footer starts below the fold and doesn't jump when the page arrives (QA2W-P2-19, CLS).
    <div className="page route-fallback" aria-busy="true">
      <div className="route-loading">
        <span className="vh" role="status">
          {t("shell.loadingPage")}
        </span>
        <Skeleton width="55%" height={40} />
        <Skeleton width="80%" />
        <Skeleton shape="block" width="100%" height={220} />
      </div>
    </div>
  );
}

/** Moves focus to <main> after client-side navigation, so keyboard and screen reader users start at the new page. */
function useFocusOnNavigate() {
  const { pathname } = useLocation();
  // Compare with the previous path (not a "first run" flag), so StrictMode's double effect run doesn't steal focus on load.
  const prev = useRef(pathname);
  const { lang } = useI18n();
  useEffect(() => {
    document.title = tNow(TITLES[pathname] ?? "title.notFound");
  }, [pathname, lang]);
  useEffect(() => {
    if (prev.current === pathname) return;
    prev.current = pathname;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [pathname]);
}

/** Remote Config starts after the first paint (checks use the built-in defaults until it activates). */
function useRemoteConfigStart() {
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(() => initRemoteConfig(), { timeout: 3000 });
    else setTimeout(() => initRemoteConfig(), 1500);
  }, []);
}

function Frame({ children }: { children: ReactNode }) {
  useRemoteConfigStart();
  const { t } = useI18n();
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          // Focus <main> without adding #main to the URL (the router would treat it as a navigation).
          e.preventDefault();
          const main = document.getElementById("main");
          main?.focus();
          main?.scrollIntoView();
        }}
      >
        {t("shell.skip")}
      </a>
      <TopBar />
      <main id="main" className="app-main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </>
  );
}

export function AppShell() {
  useFocusOnNavigate();
  return (
    <Frame>
      <Suspense fallback={<RouteLoading />}>
        <Outlet />
      </Suspense>
      <ScrollRestoration />
    </Frame>
  );
}

/** Root error boundary: a lazy chunk failed to load, or a page crashed. */
export function RouteError() {
  const err = useRouteError();
  const is404 = isRouteErrorResponse(err) && err.status === 404;
  const { t } = useI18n();
  if (import.meta.env.DEV && !is404) console.error(err);
  return (
    <Frame>
      <div className="page">
        <ErrorState
          title={is404 ? t("shell.err404Title") : t("shell.errTitle")}
          onRetry={is404 ? undefined : () => window.location.reload()}
          retryLabel={t("shell.reload")}
          actions={
            <Button to="/" variant="ghost" size="sm">
              {t("shell.goHome")}
            </Button>
          }
        >
          <p>{is404 ? t("shell.err404Body") : t("shell.errBody")}</p>
        </ErrorState>
      </div>
    </Frame>
  );
}
