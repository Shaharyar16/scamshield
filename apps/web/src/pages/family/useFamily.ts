// Live family state for /family: auth user, the caller's family (if any) and, for the guardian, its alerts.
import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { isGoogleUser, watchAlerts, watchAuth, watchMyFamily, type FamilyAlert, type FamilyDoc } from "../../lib/family";
import { familyView, type FamilyView } from "../../lib/familyDocs";

export interface FamilyState {
  view: FamilyView;
  user: User | null;
  familyId: string | null;
  family: FamilyDoc | null;
  alerts: FamilyAlert[];
  alertsLoaded: boolean;
  /** Ids of alerts that arrived while the page was open (for the highlight + live region). */
  freshIds: Set<string>;
  offline: boolean;
  /** Still loading after STUCK_MS while online: Firestore (or sign-in) is blocked, usually by an ad blocker. */
  blocked: boolean;
  retry: () => void;
}

/** An ad blocker that blocks Firestore never errors (the SDK keeps retrying), so a timer ends the wait. */
const STUCK_MS = 12_000;

export function useFamily(): FamilyState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [fam, setFam] = useState<{ id: string; family: FamilyDoc } | null>(null);
  const [familyLoaded, setFamilyLoaded] = useState(false);
  const [alerts, setAlerts] = useState<FamilyAlert[]>([]);
  const [alertsLoaded, setAlertsLoaded] = useState(false);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [fromCache, setFromCache] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  useEffect(
    () =>
      watchAuth((u) => {
        setUser(u);
        setAuthReady(!!u);
      }),
    [],
  );

  const uid = user?.uid ?? null;
  useEffect(() => {
    setFam(null);
    setFamilyLoaded(false);
    setError(false);
    if (!uid) return;
    return watchMyFamily(
      uid,
      (f, cache) => {
        setFam(f);
        setFromCache(cache);
        // A cached empty answer right after sign-in isn't the truth yet; wait for the server unless offline.
        if (!cache || f || !navigator.onLine) setFamilyLoaded(true);
      },
      (e) => {
        console.warn("Family: could not load", (e as { code?: string }).code ?? e);
        setError(true);
      },
    );
  }, [uid, attempt]);

  const familyId = fam?.id ?? null;
  const isOwner = !!fam && fam.family.ownerUid === uid;
  useEffect(() => {
    setAlerts([]);
    setAlertsLoaded(false);
    seen.current = null;
    if (!familyId || !isOwner) return;
    return watchAlerts(
      familyId,
      (list, cache) => {
        if (seen.current) {
          const fresh = list.filter((a) => !seen.current!.has(a.id)).map((a) => a.id);
          if (fresh.length) setFreshIds((prev) => new Set([...prev, ...fresh]));
        }
        if (!cache || seen.current) seen.current = new Set(list.map((a) => a.id));
        setAlerts(list);
        setAlertsLoaded(true);
      },
      (e) => {
        console.warn("Family: alerts failed", (e as { code?: string }).code ?? e);
        setError(true);
      },
    );
  }, [familyId, isOwner, attempt]);

  const rawView = familyView({ authReady, isGoogle: isGoogleUser(user), uid, family: fam?.family ?? null, familyLoaded, error });
  const [stuck, setStuck] = useState(false);
  const loading = rawView === "loading";
  useEffect(() => {
    setStuck(false);
    if (!loading) return;
    const timer = window.setTimeout(() => setStuck(navigator.onLine !== false), STUCK_MS);
    return () => window.clearTimeout(timer);
  }, [loading, attempt]);
  const blocked = stuck && loading;
  const view: FamilyView = blocked ? "error" : rawView;
  return {
    view,
    user,
    familyId,
    family: fam?.family ?? null,
    alerts,
    alertsLoaded,
    freshIds,
    offline: !online || (fromCache && familyLoaded && !!fam),
    blocked,
    retry: () => setAttempt((n) => n + 1),
  };
}
