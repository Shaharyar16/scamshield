// /history: past checks, kept only in this browser (docs/features/history.md).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../components/Button";
import { InboxIcon, LaptopIcon } from "../components/Icons";
import { EmptyState, Skeleton } from "../components/States";
import {
  deleteAll,
  deleteOne,
  filterChecks,
  historyAvailable,
  listChecks,
  subscribeHistory,
  type HistoryRecord,
} from "../lib/history";
import { ChipGroup } from "../components/ChipGroup";
import { DeleteAllDialog } from "./history/DeleteAllDialog";
import { HistoryRow } from "./history/HistoryRow";
import {
  SITE_OPTIONS,
  SOURCE_OPTIONS,
  VERDICT_OPTIONS,
  pick,
  type SiteFilter,
  type SourceFilter,
  type VerdictFilter,
} from "./history/format";
import "./history/history.css";

type Status = "loading" | "ready" | "unavailable";

const COPY = {
  title: "Your past checks",
  sub: "Saved only on this laptop. Nothing here is sent anywhere.",
  emptyTitle: "No checks yet",
  emptyBody: "Messages you check here, and warnings from the ScamShield extension, will show up here. They stay on this laptop.",
  filteredEmpty: "No checks match these filters.",
  unavailable: "History can’t be saved in this browser window. Checks still work, they just won’t be remembered.",
  deleted: "Your history was deleted.",
  deletedOne: "The check was deleted.",
} as const;

function RowsSkeleton() {
  return (
    <ul className="hlist" aria-busy="true" aria-label="Loading your past checks">
      {[0, 1, 2].map((i) => (
        <li className="hrow-item" key={i}>
          <div className="hrow skel-row" aria-hidden="true">
            <Skeleton shape="block" width={78} height={30} />
            <span className="hrow-body">
              <Skeleton width="38%" height={16} />
              <Skeleton width="86%" />
            </span>
            <span className="hrow-meta">
              <Skeleton width={90} height={12} />
              <Skeleton shape="pill" width={150} height={26} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status>("loading");
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  /** Phones only (CSS): whether the chip filter groups are unfolded. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const deleteAllRef = useRef<HTMLButtonElement>(null);
  const countRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Where focus goes once the dialog has closed: the trigger, or the title after everything was deleted. */
  const focusAfterDialog = useRef<"trigger" | "title">("trigger");

  const verdict = pick<VerdictFilter>(params.get("verdict"), VERDICT_OPTIONS, "all");
  const source = pick<SourceFilter>(params.get("source"), SOURCE_OPTIONS, "any");
  const site = pick<SiteFilter>(params.get("site"), SITE_OPTIONS, "anywhere");
  const q = params.get("q") ?? "";

  const setParam = useCallback(
    (key: string, value: string, fallback: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!value || value === fallback) next.delete(key);
          else next.set(key, value);
          return next;
        },
        // Typing in the search box shouldn't add a history entry per key.
        { replace: key === "q" },
      );
    },
    [setParams],
  );

  const clearFilters = () => {
    setParams(new URLSearchParams(), { replace: false });
    searchRef.current?.focus();
  };

  const load = useCallback(async () => {
    if (!(await historyAvailable())) {
      setStatus("unavailable");
      return;
    }
    try {
      setRecords(await listChecks());
      setNow(Date.now());
      setStatus("ready");
    } catch (e) {
      console.warn("History could not be read", e);
      setStatus("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
    return subscribeHistory(() => void load());
  }, [load]);

  // Dev only: /history?demo=1 adds invented sample checks (masked like real ones) when the list is empty.
  useEffect(() => {
    if (!import.meta.env.DEV || params.get("demo") !== "1" || status !== "ready") return;
    const drop = () =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("demo");
          return next;
        },
        { replace: true },
      );
    if (records.length) return drop();
    void import("./history/demoData").then(async (m) => {
      await m.seedDemoHistory();
      drop();
    });
  }, [params, status, records.length, setParams]);

  // /history?confirm=delete-all (from "Delete my history" on /privacy) opens the delete-all dialog.
  useEffect(() => {
    if (params.get("confirm") !== "delete-all" || status === "loading") return;
    if (status === "ready" && records.length > 0) setConfirming(true);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("confirm");
        return next;
      },
      { replace: true },
    );
  }, [params, status, records.length, setParams]);

  const shown = useMemo(
    () => filterChecks(records, { verdict, source, site, q }),
    [records, verdict, source, site, q],
  );
  const activeFilters = Number(verdict !== "all") + Number(source !== "any") + Number(site !== "anywhere");
  const chipFiltered = activeFilters > 0;

  async function confirmDeleteAll() {
    await deleteAll();
    setConfirming(false);
    setOpenId(null);
    setAnnounce(COPY.deleted);
    // The list and its buttons are gone: focus goes to the page title once the dialog has closed.
    focusAfterDialog.current = "title";
  }

  async function removeOne(id: string) {
    await deleteOne(id);
    setOpenId(null);
    setAnnounce(COPY.deletedOne);
    countRef.current?.focus();
  }

  let content;
  if (status === "loading") {
    content = <RowsSkeleton />;
  } else if (status === "unavailable") {
    content = (
      <EmptyState icon={<InboxIcon />} title="History is off in this window">
        <p>{COPY.unavailable}</p>
      </EmptyState>
    );
  } else if (records.length === 0) {
    content = (
      <EmptyState
        icon={<InboxIcon />}
        title={COPY.emptyTitle}
        actions={
          <Button to="/check" size="sm">
            Check a message
          </Button>
        }
      >
        <p>{COPY.emptyBody}</p>
      </EmptyState>
    );
  } else {
    content = (
      <>
        <div className="hfilters">
          {/* Phones: the chip groups fold away behind one button so the first screen shows checks (QA2W-P2-16).
              The button is hidden by CSS on wider screens, where the groups are always shown. */}
          <Button
            variant="ghost"
            size="sm"
            className="hfilter-toggle"
            aria-expanded={filtersOpen}
            aria-controls="hist-filter-groups"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? "Hide filters" : activeFilters ? `Show filters (${activeFilters} on)` : "Show filters"}
          </Button>
          <div className="hfilter-groups" id="hist-filter-groups" data-open={filtersOpen || undefined}>
            <ChipGroup label="Verdict" showLabel options={VERDICT_OPTIONS} value={verdict} onChange={(v) => setParam("verdict", v, "all")} />
            <ChipGroup label="Where checked" showLabel options={SOURCE_OPTIONS} value={source} onChange={(v) => setParam("source", v, "any")} />
            <ChipGroup label="Site" showLabel options={SITE_OPTIONS} value={site} onChange={(v) => setParam("site", v, "anywhere")} />
          </div>
          <div className="hsearch">
            <label htmlFor="hist-q">Search your checks</label>
            <input
              ref={searchRef}
              id="hist-q"
              type="search"
              placeholder="Search"
              autoComplete="off"
              value={q}
              onChange={(e) => setParam("q", e.target.value, "")}
            />
          </div>
        </div>

        <div className="hlist-head">
          <p className="hcount" ref={countRef} tabIndex={-1} aria-live="polite">
            {shown.length === 1 ? "1 check" : `${shown.length} checks`}
            {shown.length !== records.length && <span className="hcount-of"> of {records.length}</span>}
          </p>
          <Button
            ref={deleteAllRef}
            variant="ghost"
            size="sm"
            disabled={records.length === 0}
            onClick={() => setConfirming(true)}
          >
            Delete all checks
          </Button>
        </div>

        {shown.length ? (
          <ul className="hlist">
            {shown.map((r) => (
              <HistoryRow
                key={r.id}
                record={r}
                now={now}
                open={openId === r.id}
                onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                onDelete={() => void removeOne(r.id)}
              />
            ))}
          </ul>
        ) : q.trim() ? (
          <EmptyState
            tone="plain"
            title={`Nothing matches “${q.trim()}”.`}
            actions={
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          >
            <p>Names and numbers are hidden in your history, so try a word from the message instead.</p>
          </EmptyState>
        ) : (
          <EmptyState
            tone="plain"
            title={COPY.filteredEmpty}
            actions={
              chipFiltered && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              )
            }
          />
        )}
      </>
    );
  }

  return (
    <div className="page hist">
      <header className="hist-head">
        <h1 ref={titleRef} tabIndex={-1}>
          {COPY.title}
        </h1>
        <p className="sub where hist-where">
          <LaptopIcon />
          {COPY.sub}
        </p>
      </header>
      {content}
      <p className="vh hist-announce" role="status" aria-live="polite">
        {announce}
      </p>
      <DeleteAllDialog
        open={confirming}
        count={records.length}
        onConfirm={() => void confirmDeleteAll()}
        onClose={() => setConfirming(false)}
        onClosed={() => {
          if (focusAfterDialog.current === "title") titleRef.current?.focus();
          else deleteAllRef.current?.focus();
          focusAfterDialog.current = "trigger";
        }}
      />
    </div>
  );
}
