// react-router 8.5 data router (createBrowserRouter + <RouterProvider> from "react-router/dom").
// API checked against node_modules/react-router/dist/production/*.d.ts (v8.5.3).
// Every page except the landing page is code-split with React.lazy; <AppShell> wraps <Outlet> in <Suspense>.
import { lazy } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { AppShell, RouteError } from "./layout/AppShell";
import LandingPage from "./pages/LandingPage";

const CheckPage = lazy(() => import("./pages/CheckPage"));
const ExplainPage = lazy(() => import("./pages/ExplainPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const CommunityPage = lazy(() => import("./pages/CommunityPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));
const UnderTheHoodPage = lazy(() => import("./pages/UnderTheHoodPage"));
const PracticePage = lazy(() => import("./pages/PracticePage"));
const FamilyPage = lazy(() => import("./pages/FamilyPage"));
const JudgesPage = lazy(() => import("./pages/JudgesPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));

const pages: RouteObject[] = [
  { index: true, element: <LandingPage /> },
  { path: "check", element: <CheckPage /> },
  { path: "check/explain", element: <ExplainPage /> },
  { path: "history", element: <HistoryPage /> },
  { path: "community", element: <CommunityPage /> },
  { path: "privacy", element: <PrivacyPage /> },
  { path: "under-the-hood", element: <UnderTheHoodPage /> },
  { path: "practice", element: <PracticePage /> },
  { path: "family", element: <FamilyPage /> },
  { path: "judges", element: <JudgesPage /> },
];

// Dev-only component gallery for screenshots and QA. The import sits behind the DEV check,
// so the gallery is not in the production bundle.
if (import.meta.env.DEV) {
  const DevComponentsPage = lazy(() => import("./pages/DevComponentsPage"));
  pages.push({ path: "dev/components", element: <DevComponentsPage /> });
}

pages.push({ path: "*", element: <NotFoundPage /> });

export const routes: RouteObject[] = [{ path: "/", element: <AppShell />, errorElement: <RouteError />, children: pages }];

export const router = createBrowserRouter(routes);
