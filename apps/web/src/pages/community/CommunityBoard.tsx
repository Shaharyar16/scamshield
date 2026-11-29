import { useMemo, type ReactNode } from "react";
import { COMMUNITY_LABEL, SITE_LABEL, truncateMasked, type CommunityRow, type ReportLite } from "@scamshield/core";
import { Button } from "../../components/Button";
import { ChartIcon, CheckIcon } from "../../components/Icons";
import { MaskedText } from "../../components/MaskedText";
import { EmptyState, ErrorState, Skeleton } from "../../components/States";
import {
  EXAMPLE_MAX,
  FILTERS,
  applyFilter,
  formatReportDate,
  reportsWord,
  summarizeRecent,
  summarizeWindow,
  type BoardMode,
  type CommunityFilter,
} from "../../lib/community";
import type { FeedStatus } from "./useCommunityReports";
import { ChipGroup } from "../../components/ChipGroup";
import { Sparkline } from "./Sparkline";
import "./community.css";

/** "ur" when Arabic-script letters are more than half the letters, so screen readers pick an Urdu voice (QA6-P1-05). */
function urduLang(text: string): "ur" | undefined {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const arabic = text.match(/\p{Script=Arabic}/gu)?.length ?? 0;
  return letters > 0 && arabic * 2 > letters ? "ur" : undefined;
}

export const COMMUNITY_COPY = {
  title: "Scams going around this week",
  titleRecent: "Scams people have reported",
  sub: "Shared by ScamShield users with names, numbers and accounts masked. Show this to your parents.",
  recentHeading: "Most recent reports",
  recentNote: "Only a few reports arrived in the last two weeks, so these are the latest ones, with the day each was shared.",
  empty: "No scams reported in the last two weeks",
  emptyBody: "That’s good news, but stay careful.",
  offlineBanner: "You’re offline. Showing the reports we loaded earlier.",
  offlineEmpty: "The scams board needs the internet. Checking messages still works on this laptop.",
  error: "We couldn’t load the scams board. Try again in a minute.",
  off: "The scams board is turned off for now. Checking messages still works.",
  reportTitle: "Got one we haven’t seen?",
  reportBody: "Share it and ScamShield hides names, numbers and accounts on your laptop first. Your own name and number are never included.",
} as const;

export interface CommunityBoardProps {
  status: FeedStatus | "off";
  mode: BoardMode;
  reports: readonly ReportLite[];
  offline: boolean;
  now: number;
  filter: CommunityFilter;
  onFilter: (f: CommunityFilter) => void;
  onRetry?: () => void;
  /** Minutes ahead of UTC; defaults to the viewer's clock. */
  tz?: number;
}

function seedNote(n: number): string {
  return n === 1
    ? "Includes 1 example report added by the ScamShield team to show how the board works."
    : `Includes ${n} example reports added by the ScamShield team to show how the board works.`;
}

function example(text: string): string {
  return truncateMasked(text, EXAMPLE_MAX).text;
}

function trendClass(t: CommunityRow["trend"]): string {
  return t === "up" || t === "new" ? "t-up" : t === "down" ? "t-down" : "t-same";
}

/** "Where they arrive" horizontal bars. Bars are decoration; the label and percent carry the meaning. */
function WhereTheyArrive({ sites }: { sites: { site: ReportLite["site"]; count: number; percent: number }[] }) {
  const top = Math.max(1, ...sites.map((s) => s.count));
  return (
    <div className="cm-card">
      <h2 id="cm-where">Where they arrive</h2>
      {sites.length ? (
        <ul className="cm-hb" aria-labelledby="cm-where">
          {sites.map((s) => (
            <li key={s.site}>
              <span>{SITE_LABEL[s.site]}</span>
              <i aria-hidden="true" style={{ width: `${(s.count / top) * 100}%` }} />
              <b>{s.percent}%</b>
              <span className="vh">, {reportsWord(s.count)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No reports to count yet.</p>
      )}
    </div>
  );
}

function ReportCard() {
  return (
    <div className="cm-card">
      <h2>{COMMUNITY_COPY.reportTitle}</h2>
      <p>{COMMUNITY_COPY.reportBody}</p>
      <Button to="/check?report=1">Report a scam</Button>
    </div>
  );
}

/** The masked example in quotes. `<bdi dir="auto">` isolates Urdu-script text with its quotes inside, so the quote
 * marks and placeholder chips land on the right sides in a left-to-right table (QA3-P2-11). */
function Quote({ text }: { text: string }) {
  return (
    <bdi dir="auto" lang={urduLang(text)} className="cm-quote">
      &ldquo;
      <MaskedText text={example(text)} />
      &rdquo;
    </bdi>
  );
}

function WindowTable({ rows }: { rows: CommunityRow[] }) {
  return (
    <table className="cm-table">
      <caption className="vh">Scams reported in the last 7 days</caption>
      <thead>
        <tr>
          <th scope="col">Scam</th>
          <th scope="col">What it looks like</th>
          <th scope="col">Reports</th>
          <th scope="col">This week</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const label = COMMUNITY_LABEL[r.category];
          return (
            <tr key={r.category}>
              <td className="cm-kind">
                <b>{label.title}</b>
                <span>{label.subtitle}</span>
              </td>
              <td className="cm-ex">
                <Quote text={r.example} />
              </td>
              <td className="cm-n">
                {r.thisWeek}
                <span className="n-unit">{r.thisWeek === 1 ? " report" : " reports"}</span>
                <span className="n-sep" aria-hidden="true">
                  ,{" "}
                </span>
                <small className={trendClass(r.trend)}>{r.trendText}</small>
              </td>
              <td className="cm-sp">
                <Sparkline daily={r.daily} trend={r.trend} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function RecentTable({ items, now }: { items: ReportLite[]; now: number }) {
  return (
    <table className="cm-table recent">
      <caption className="vh">The most recent reports, newest first</caption>
      <thead>
        <tr>
          <th scope="col">Scam</th>
          <th scope="col">What it looks like</th>
          <th scope="col">Where</th>
          <th scope="col">Shared</th>
        </tr>
      </thead>
      <tbody>
        {items.map((r, i) => {
          const label = COMMUNITY_LABEL[r.category];
          return (
            <tr key={`${r.createdAtMs}-${i}`}>
              <td className="cm-kind">
                <b>{label.title}</b>
                <span>{r.seed ? "Example report from the ScamShield team" : label.subtitle}</span>
              </td>
              <td className="cm-ex">
                <Quote text={r.maskedText} />
              </td>
              <td className="cm-site">{SITE_LABEL[r.site]}</td>
              <td className="cm-date">
                <time dateTime={new Date(r.createdAtMs).toISOString()}>{formatReportDate(r.createdAtMs, now)}</time>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TableSkeleton() {
  return (
    <div className="cm-skel" aria-hidden="true">
      <div className="cm-skel-head">
        <Skeleton width="12%" height={12} />
        <Skeleton width="22%" height={12} />
        <Skeleton width="10%" height={12} />
        <Skeleton width="10%" height={12} />
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div className="cm-skel-row" key={i}>
          <div>
            <Skeleton width="80%" height={16} />
            <Skeleton width="60%" height={11} />
          </div>
          <div>
            <Skeleton width="100%" />
            <Skeleton width="72%" />
          </div>
          <div>
            <Skeleton width={34} height={20} />
            <Skeleton width={56} height={10} />
          </div>
          <Skeleton shape="block" width={96} height={26} />
        </div>
      ))}
    </div>
  );
}

function AsideSkeleton() {
  return (
    <div className="cm-card" aria-hidden="true">
      <Skeleton width="60%" height={18} />
      <div className="cm-hb-skel">
        {[100, 45, 20, 10].map((w) => (
          <div key={w}>
            <Skeleton width={80} height={11} />
            <Skeleton shape="pill" width={`${w}%`} height={10} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The whole /community page body: header, filters, table or state, and the aside. */
export function CommunityBoard({ status, mode, reports, offline, now, filter, onFilter, onRetry, tz }: CommunityBoardProps) {
  const filtered = useMemo(() => applyFilter(reports, filter), [reports, filter]);
  const win = useMemo(() => (mode === "window" ? summarizeWindow(filtered, now, tz) : null), [mode, filtered, now, tz]);
  const recent = useMemo(() => (mode === "recent" ? summarizeRecent(filtered) : null), [mode, filtered]);
  const isRecent = status === "ready" && mode === "recent" && reports.length > 0;
  const filterName = FILTERS.find((f) => f.id === filter)?.emptyName ?? "";

  let body: ReactNode;
  let aside: ReactNode = <ReportCard />;
  const showFilters = status === "ready" && reports.length > 0;

  if (status === "off") {
    body = (
      <EmptyState icon={<ChartIcon />} title={COMMUNITY_COPY.off} actions={<Button to="/check" size="sm">Check a message</Button>} />
    );
    aside = null;
  } else if (status === "loading") {
    body = <TableSkeleton />;
    aside = (
      <>
        <AsideSkeleton />
        <ReportCard />
      </>
    );
  } else if (status === "error") {
    body = <ErrorState title={COMMUNITY_COPY.error} onRetry={onRetry} />;
  } else if (status === "offline-empty") {
    body = (
      <EmptyState
        icon={<ChartIcon />}
        title="You’re offline"
        actions={
          <Button to="/check" size="sm">
            Check a message
          </Button>
        }
      >
        <p>{COMMUNITY_COPY.offlineEmpty}</p>
      </EmptyState>
    );
  } else if (reports.length === 0) {
    body = (
      <EmptyState icon={<CheckIcon />} title={COMMUNITY_COPY.empty} actions={<Button to="/check?report=1" size="sm">Report a scam</Button>}>
        <p>{COMMUNITY_COPY.emptyBody}</p>
      </EmptyState>
    );
  } else {
    const count = win ? win.rows.length : recent!.items.length;
    const seedCount = win ? win.seedCount : recent!.seedCount;
    const hasThisWindow = win ? win.rows.some((r) => r.thisWeek > 0) : count > 0;
    body = hasThisWindow ? (
      <>
        {isRecent && (
          <div className="cm-recent-head">
            <h2>{COMMUNITY_COPY.recentHeading}</h2>
            <p>{COMMUNITY_COPY.recentNote}</p>
          </div>
        )}
        {win ? <WindowTable rows={win.rows.filter((r) => r.thisWeek > 0)} /> : <RecentTable items={recent!.items} now={now} />}
        {seedCount > 0 && <p className="cm-seed">{seedNote(seedCount)}</p>}
      </>
    ) : (
      <EmptyState
        tone="plain"
        title={
          filter === "all"
            ? "No scams reported this week. That’s good news, but stay careful."
            : mode === "recent"
              ? `No recent reports from ${filterName}.`
              : `No reports from ${filterName} this week.`
        }
        actions={
          <Button variant="ghost" size="sm" onClick={() => onFilter("all")}>
            Show all
          </Button>
        }
      />
    );
    aside = (
      <>
        <WhereTheyArrive sites={(win ?? recent)!.sites} />
        <ReportCard />
      </>
    );
  }

  return (
    <div className="page cm">
      <section className="cm-main" aria-busy={status === "loading" ? true : undefined} aria-labelledby="cm-title">
        <h1 id="cm-title">{isRecent ? COMMUNITY_COPY.titleRecent : COMMUNITY_COPY.title}</h1>
        <p className="sub">{COMMUNITY_COPY.sub}</p>
        {offline && (
          <p className="cm-banner" role="status">
            {COMMUNITY_COPY.offlineBanner}
          </p>
        )}
        {(showFilters || status === "loading") && (
          <ChipGroup
            className="cm-filters"
            label="Show reports from"
            options={FILTERS}
            value={filter}
            onChange={onFilter}
          />
        )}
        {body}
      </section>
      {aside && <aside className="cm-aside">{aside}</aside>}
    </div>
  );
}
