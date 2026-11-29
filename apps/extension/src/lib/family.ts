// Family circle state + alert throttling (family-circle.md section 4). Pure, unit-tested; storage is in the SW.

import type { FamilyAlertFields } from "@scamshield/core";

export const FAMILY_KEY = "family";
export const ALERT_LOG_KEY = "familyAlertLog";
export const ALERT_QUEUE_KEY = "familyAlertQueue";

export interface FamilyState {
  familyId: string;
  familyName: string;
  deviceLabel: string;
  joinedAt: number;
  alertsEnabled: boolean;
}

export function familyFrom(stored: unknown): FamilyState | null {
  if (typeof stored !== "object" || stored === null) return null;
  const f = stored as Partial<FamilyState>;
  if (typeof f.familyId !== "string" || !f.familyId || typeof f.deviceLabel !== "string") return null;
  return {
    familyId: f.familyId, familyName: typeof f.familyName === "string" ? f.familyName : "", deviceLabel: f.deviceLabel,
    joinedAt: typeof f.joinedAt === "number" ? f.joinedAt : 0, alertsEnabled: f.alertsEnabled !== false,
  };
}

/** One sent alert: message id (already a hash / Gmail id, never text), category, time. */
export interface AlertLogEntry {
  id: string;
  category: string;
  at: number;
}

const TEN_MIN = 10 * 60_000;
const DAY = 24 * 60 * 60_000;
export const MAX_ALERTS_PER_DAY = 20;
export const MAX_QUEUE = 20;

export function pruneLog(log: AlertLogEntry[], now: number): AlertLogEntry[] {
  return log.filter((e) => now - e.at < DAY);
}

/** Max 1 alert per category per 10 minutes, 20 per day per device, and never twice for the same message. */
export function mayAlert(log: AlertLogEntry[], id: string, category: string, now: number): boolean {
  const recent = pruneLog(log, now);
  if (recent.length >= MAX_ALERTS_PER_DAY) return false;
  if (recent.some((e) => e.id === id)) return false;
  return !recent.some((e) => e.category === category && now - e.at < TEN_MIN);
}

/** Masked alerts waiting for the network. */
export interface QueuedAlert {
  familyId: string;
  alert: FamilyAlertFields;
  caughtAt: number;
}

/** Drops alerts older than 24 h (the rules reject them) and keeps the newest 20. */
export function pruneQueue(q: QueuedAlert[], now: number): QueuedAlert[] {
  return q.filter((a) => now - a.caughtAt < DAY - 60_000).slice(-MAX_QUEUE);
}
