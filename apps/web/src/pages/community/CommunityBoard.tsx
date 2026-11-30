import { useMemo, type ReactNode } from "react";
import { truncateMasked, type CommunityRow, type ReportLite, type UiLang } from "@scamshield/core";
import { translate, useI18n, type StringKey } from "../../i18n";
import { Button } from "../../components/Button";
import { ChartIcon, CheckIcon } from "../../components/Icons";
import { MaskedText } from "../../components/MaskedText";
import { EmptyState, ErrorState, Skeleton } from "../../components/States";
import {
  EXAMPLE_MAX,
  FILTERS,
  applyFilter,
  formatReportDate,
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

/** Copy keys (i18n/strings.ts). */
export const COMMUNITY_COPY = {
  title: "cm.title",
  titleRecent: "cm.titleRecent",
  sub: "cm.sub",
  recentHeading: "cm.recentHeading",
  recentNote: "cm.recentNote",
  empty: "cm.empty",
  emptyBody: "cm.emptyBody",
  offlineBanner: "cm.offlineBanner",
  offlineEmpty: "cm.offlineEmpty",
  error: "cm.error",
  off: "cm.off",
  reportTitle: "cm.reportTitle",
  reportBody: "cm.reportBody",
} as const satisfies Record<string, StringKey>;

/** Core's English trend line ("up 40%", "down from 3", …) in the UI language. */
function trendText(text: string, lang: UiLang): string {
  if (lang === "en") return text;
  if (text === "new this week") return translate(lang, "cm.trendNew");
  if (text === "same as last week") return translate(lang, "cm.trendSame");
  let m = /^(up|down) (\d+)%$/.exec(text);
  if (m) return translate(lang, m[1] === "up" ? "cm.trendUpPct" : "cm.trendDownPct", { p: m[2] });
  m = /^(up|down) from (\d+)$/.exec(text);
  if (m) return translate(lang, m[1] === "up" ? "cm.trendUpFrom" : "cm.trendDownFrom", { n: m[2] });
  return text;
}

type Filter = (typeof FILTERS)[number];
/** Filter chip label: brand names stay as they are, the rest come from i18n/strings.ts. */
function localFilterLabel(f: Filter, lang: UiLang): string {
  const key = `cm.f.${f.id}` as StringKey;
  return f.id === "all" || f.id === "email" || f.id === "roman_urdu" ? translate(lang, key) : f.label;
}
function localFilterName(f: Filter | undefined, lang: UiLang): string {
  if (!f) return "";
  return f.id === "email" || f.id === "roman_urdu" ? translate(lang, `cm.fe.${f.id}` as StringKey) : f.emptyName;
}

const reportsWord = (n: number, lang: UiLang) => (n === 1 ? translate(lang, "cm.report1") : translate(lang, "cm.reportN", { n }));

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

function seedNote(n: number, lang: UiLang): string {
  return n === 1 ? translate(lang, "cm.seed1") : translate(lang, "cm.seedN", { n });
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
  const { t, L, lang } = useI18n();
  return (
    <div className="cm-card">
      <h2 id="cm-where">{t("cm.where")}</h2>
      {sites.length ? (
        <ul className="cm-hb" aria-labelledby="cm-where">
          {sites.map((s) => (
            <li key={s.site}>
              <span>{L.siteLabel(s.site)}</span>
              <i aria-hidden="true" style={{ width: `${(s.count / top) * 100}%` }} />
              <b>{s.percent}%</b>
              <span className="vh">, {reportsWord(s.count, lang)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("cm.noCount")}</p>
      )}
    </div>
  );
}

function ReportCard() {
  const { t } = useI18n();
  return (
    <div className="cm-card">
      <h2>{t(COMMUNITY_COPY.reportTitle)}</h2>
      <p>{t(COMMUNITY_COPY.reportBody)}</p>
      <Button to="/check?report=1">{t("cm.reportButton")}</Button>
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
  const { t, L, lang } = useI18n();
  return (
    <table className="cm-table">
      <caption className="vh">{t("cm.caption")}</caption>
      <thead>
        <tr>
          <th scope="col">{t("cm.colScam")}</th>
          <th scope="col">{t("cm.colLooks")}</th>
          <th scope="col">{t("cm.colReports")}</th>
          <th scope="col">{t("cm.colWeek")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const label = L.communityLabel(r.category);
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
                <span className="n-unit">{r.thisWeek === 1 ? t("cm.unit1") : t("cm.unitN")}</span>
                <span className="n-sep" aria-hidden="true">
                  {lang === "ur" ? "، " : ", "}
                </span>
                <small className={trendClass(r.trend)}>{trendText(r.trendText, lang)}</small>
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
  const { t, L, lang } = useI18n();
  return (
    <table className="cm-table recent">
      <caption className="vh">{t("cm.captionRecent")}</caption>
      <thead>
        <tr>
          <th scope="col">{t("cm.colScam")}</th>
          <th scope="col">{t("cm.colLooks")}</th>
          <th scope="col">{t("cm.colWhere")}</th>
          <th scope="col">{t("cm.colShared")}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((r, i) => {
          const label = L.communityLabel(r.category);
          return (
            <tr key={`${r.createdAtMs}-${i}`}>
              <td className="cm-kind">
                <b>{label.title}</b>
                <span>{r.seed ? t("cm.seedRow") : label.subtitle}</span>
              </td>
              <td className="cm-ex">
                <Quote text={r.maskedText} />
              </td>
              <td className="cm-site">{L.siteLabel(r.site)}</td>
              <td className="cm-date">
                <time dateTime={new Date(r.createdAtMs).toISOString()}>{formatReportDate(r.createdAtMs, now, lang)}</time>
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
  const { t, lang } = useI18n();
  const filterName = localFilterName(FILTERS.find((f) => f.id === filter), lang);
  const filterOptions = useMemo(() => FILTERS.map((f) => ({ id: f.id, label: localFilterLabel(f, lang) })), [lang]);

  let body: ReactNode;
  let aside: ReactNode = <ReportCard />;
  const showFilters = status === "ready" && reports.length > 0;

  if (status === "off") {
    body = (
      <EmptyState icon={<ChartIcon />} title={t(COMMUNITY_COPY.off)} actions={<Button to="/check" size="sm">{t("nav.check")}</Button>} />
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
    body = (
      <ErrorState title={t(COMMUNITY_COPY.error)} onRetry={onRetry}>
        <p>{t("cm.blockedHint")}</p>
      </ErrorState>
    );
  } else if (status === "offline-empty") {
    body = (
      <EmptyState
        icon={<ChartIcon />}
        title={t("cm.offlineTitle")}
        actions={
          <Button to="/check" size="sm">
            {t("nav.check")}
          </Button>
        }
      >
        <p>{t(COMMUNITY_COPY.offlineEmpty)}</p>
      </EmptyState>
    );
  } else if (reports.length === 0) {
    body = (
      <EmptyState icon={<CheckIcon />} title={t(COMMUNITY_COPY.empty)} actions={<Button to="/check?report=1" size="sm">{t("cm.reportButton")}</Button>}>
        <p>{t(COMMUNITY_COPY.emptyBody)}</p>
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
            <h2>{t(COMMUNITY_COPY.recentHeading)}</h2>
            <p>{t(COMMUNITY_COPY.recentNote)}</p>
          </div>
        )}
        {win ? <WindowTable rows={win.rows.filter((r) => r.thisWeek > 0)} /> : <RecentTable items={recent!.items} now={now} />}
        {seedCount > 0 && <p className="cm-seed">{seedNote(seedCount, lang)}</p>}
      </>
    ) : (
      <EmptyState
        tone="plain"
        title={
          filter === "all"
            ? t("cm.noneThisWeek")
            : mode === "recent"
              ? t("cm.noRecentFrom", { name: filterName })
              : t("cm.noWeekFrom", { name: filterName })
        }
        actions={
          <Button variant="ghost" size="sm" onClick={() => onFilter("all")}>
            {t("cm.showAll")}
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
        <h1 id="cm-title">{isRecent ? t(COMMUNITY_COPY.titleRecent) : t(COMMUNITY_COPY.title)}</h1>
        <p className="sub">{t(COMMUNITY_COPY.sub)}</p>
        {offline && (
          <p className="cm-banner" role="status">
            {t(COMMUNITY_COPY.offlineBanner)}
          </p>
        )}
        {(showFilters || status === "loading") && (
          <ChipGroup
            className="cm-filters"
            label={t("cm.filterLabel")}
            options={filterOptions}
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
