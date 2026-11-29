import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { Outlet, ScrollRestoration, isRouteErrorResponse, useLocation, useRouteError } from "react-router";
import { Button } from "../components/Button";
import { ErrorState, Skeleton } from "../components/States";
import { initRemoteConfig } from "../lib/remoteConfig";
import { Footer } from "./Footer";
import { TopBar } from "./TopBar";

const TITLES: Record<string, string> = {
  "/": "ScamShield: know it’s a scam before you reply",
  "/check": "Check a message · ScamShield",
  "/check/explain": "Second opinion · ScamShield",
  "/history": "History · ScamShield",
  "/community": "Scams this week · ScamShield",
  "/privacy": "Privacy · ScamShield",
  "/under-the-hood": "Under the hood · ScamShield",
  "/practice": "Spot the scam · ScamShield",
  "/family": "Family circle · ScamShield",
  "/judges": "For judges · ScamShield",
  "/dev/components": "Components · ScamShield",
};

function RouteLoading() {
  return (
    // At least a screen tall, so the footer starts below the fold and doesn't jump when the page arrives (QA2W-P2-19, CLS).
    <div className="page route-fallback" aria-busy="true">
      <div className="route-loading">
        <span className="vh" role="status">
          Loading the page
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
  useEffect(() => {
    document.title = TITLES[pathname] ?? "Page not found · ScamShield";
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
        Skip to content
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
  if (import.meta.env.DEV && !is404) console.error(err);
  return (
    <Frame>
      <div className="page">
        <ErrorState
          title={is404 ? "We couldn’t find that page" : "This page didn’t load"}
          onRetry={is404 ? undefined : () => window.location.reload()}
          retryLabel="Reload the page"
          actions={
            <Button to="/" variant="ghost" size="sm">
              Go to the home page
            </Button>
          }
        >
          <p>
            {is404
              ? "The link may be old or mistyped."
              : "Something went wrong while opening this page. Nothing you pasted was sent anywhere."}
          </p>
        </ErrorState>
      </div>
    </Frame>
  );
}
