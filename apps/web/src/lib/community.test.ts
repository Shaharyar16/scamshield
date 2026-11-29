import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { reportLiteFrom, type ReportLite } from "@scamshield/core";
import fixtures from "../../../../packages/core/test/fixtures/messages.json";
import { CommunityBoard, type CommunityBoardProps } from "../pages/community/CommunityBoard";
import { DAY_MS, applyFilter, boardMode, formatReportDate, sparkLabel, summarizeRecent, summarizeWindow } from "./community";

// The 12 seeds from community-board.md §4 (masked, invented).
const SEEDS: Array<[number, ReportLite["category"], ReportLite["site"], ReportLite["language"], string]> = [
  [0, "fake_prize", "whatsapp", "roman_urdu", "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. Inaam lene ke liye CNIC number aur 6-digit code reply karein. [link: bisp-inaam.site/…]"],
  [1, "fake_prize", "sms", "en", "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC and the code we just sent to [PHONE_1] before 6 PM."],
  [3, "fake_prize", "whatsapp", "en", "Ehsaas program: Rs 25,000 has been approved for your family. Send your CNIC and the code you receive to [PHONE_1] today."],
  [0, "account_blocked", "sms", "en", "Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…] and enter your 4-digit PIN."],
  [2, "account_blocked", "whatsapp", "roman_urdu", "Aap ka wallet account band ho jayega. Verification ke liye 4-digit PIN aur CNIC is number par bhejein: [PHONE_1]"],
  [1, "family_emergency", "whatsapp", "en", "Ammi, it's me [PERSON_1]. My phone fell in water, this is my new number [PHONE_1]. Please send Rs 35,000 to [ACCOUNT_1] urgently. Don't call."],
  [4, "courier_fee", "sms", "en", "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it: [link: parcel-release-pk.online/…]"],
  [5, "fake_job", "whatsapp", "roman_urdu", "Part time job! Ghar baith kar Rs 2000 daily kamayein. Sirf joining fee Rs 700 jama karwa dein aur aaj hi shuru karein."],
  [9, "fake_prize", "whatsapp", "en", "Customer care: You are the lucky winner of a new phone. Pay delivery charges Rs 2,500 and share the OTP sent to your number."],
  [8, "family_emergency", "whatsapp", "roman_urdu", "Abbu main [PERSON_1], mera naya number hai ye. Accident ho gaya hai, foran Rs 40,000 bhej dein [PHONE_1]. Call mat karo."],
  [11, "family_emergency", "gmail", "en", "Hi Mama, this is [PERSON_1] from a friend's phone. I need Rs 15,000 urgently for my fees, can you transfer to [IBAN_1]? Will explain later."],
  [12, "investment", "web", "en", "Invest Rs 10,000 today and get guaranteed profit of 5% daily. Double your money in 20 days. Only 3 slots left."],
];
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
const seeds: ReportLite[] = SEEDS.map(([daysAgo, category, site, language, maskedText]) => ({
  category,
  site,
  language,
  maskedText,
  createdAtMs: NOW - daysAgo * DAY_MS - 3_600_000,
  seed: true,
}));

function render(props: Partial<CommunityBoardProps>): string {
  const all: CommunityBoardProps = {
    status: "ready",
    mode: "window",
    reports: seeds,
    offline: false,
    now: NOW,
    filter: "all",
    onFilter: () => {},
    tz: 0,
    ...props,
  };
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CommunityBoard, all)));
}

describe("community helpers", () => {
  it("aggregates the 12 seeds as the spec says", () => {
    const s = summarizeWindow(seeds, NOW, 0);
    expect(s.rows.map((r) => [r.category, r.thisWeek, r.lastWeek, r.trendText])).toEqual([
      ["fake_prize", 3, 1, "up from 1"],
      ["account_blocked", 2, 0, "new this week"],
      ["family_emergency", 1, 2, "down from 2"],
      ["courier_fee", 1, 0, "new this week"],
      ["fake_job", 1, 0, "new this week"],
      ["investment", 0, 1, "down from 1"],
    ]);
    expect(s.sites.map((x) => [x.site, x.percent])).toEqual([
      ["whatsapp", 59],
      ["sms", 25],
      ["gmail", 8],
      ["web", 8],
    ]);
    expect(s.sites.reduce((a, b) => a + b.percent, 0)).toBe(100);
  });

  it("filters in memory", () => {
    expect(applyFilter(seeds, "roman_urdu")).toHaveLength(4);
    expect(applyFilter(seeds, "email").every((r) => r.site === "gmail")).toBe(true);
    expect(applyFilter(seeds, "whatsapp")).toHaveLength(7);
    expect(applyFilter(seeds, "all")).toHaveLength(12);
  });

  it("falls back to recent reports when the window is thin", () => {
    expect(boardMode(4)).toBe("recent");
    expect(boardMode(5)).toBe("window");
    const r = summarizeRecent(seeds.slice(0, 3));
    expect(r.items[0].createdAtMs).toBeGreaterThanOrEqual(r.items[1].createdAtMs);
    expect(r.sites.reduce((a, b) => a + b.percent, 0)).toBe(100);
  });

  it("formats dates and labels", () => {
    expect(formatReportDate(NOW - 1000, NOW)).toBe("Today");
    expect(formatReportDate(NOW - DAY_MS, NOW)).toBe("Yesterday");
    expect(formatReportDate(Date.UTC(2026, 10, 12, 12), NOW)).toBe("12 Nov");
    expect(formatReportDate(Date.UTC(2025, 10, 12, 12), NOW)).toBe("12 Nov 2025");
    expect(sparkLabel([0, 1, 0, 2, 0, 0, 1])).toBe("Reports per day this week: 0, 1, 0, 2, 0, 0, 1");
  });
});

describe("community board render", () => {
  it("shows the five rows with reports this week, sparkline labels, mask chips and the seed footnote", () => {
    const html = render({});
    expect(html).toContain("Scams going around this week");
    // investment has 0 this week (1 last week): hidden from a "this week" board (QA1-P2-17).
    expect((html.match(/<td class="cm-kind">/g) ?? []).length).toBe(5);
    expect(html).not.toContain("Too-good investment");
    expect(html.indexOf("Fake prize draw")).toBeLessThan(html.indexOf("Account blocked"));
    expect((html.match(/aria-label="Reports per day this week: [\d, ]+"/g) ?? []).length).toBe(5);
    expect(html).toContain('<span class="mask"');
    expect(html).toContain("Includes 12 example reports added by the ScamShield team");
    expect(html).toContain("<b>59%</b>");
    expect(html).toContain("Scams reported in the last 7 days");
    expect(html).toContain('role="radiogroup"');
    // Snippets are bidi-isolated; the Urdu-script seed is marked as Urdu, English ones are not (QA6-P1-05).
    const recent = render({ mode: "recent", reports: [{ ...seeds[0], maskedText: "آپ کا اکاؤنٹ بند ہو جائے گا [PHONE_1]" }, seeds[1]] });
    expect(recent).toContain('<bdi dir="auto" lang="ur" class="cm-quote">');
    expect(recent).toContain('<bdi dir="auto" class="cm-quote">');
  });

  it("filter with no matches shows the filter-empty copy", () => {
    const html = render({ reports: seeds.filter((r) => r.site !== "sms"), filter: "sms" });
    expect(html).toContain("No reports from SMS this week.");
    expect(html).toContain("Show all");
  });

  it("recent mode has an honest heading and dates", () => {
    const html = render({ mode: "recent", reports: seeds.slice(0, 3) });
    expect(html).toContain("Scams people have reported");
    expect(html).toContain("Most recent reports");
    expect(html).toContain("Today");
    expect(html).not.toContain("Scams going around this week");
  });

  it("states use the exact copy", () => {
    expect(render({ status: "error" })).toContain("We couldn’t load the scams board. Try again in a minute.");
    expect(render({ status: "offline-empty" })).toContain("The scams board needs the internet. Checking messages still works on this laptop.");
    expect(render({ offline: true })).toContain("You’re offline. Showing the reports we loaded earlier.");
    expect(render({ reports: [] })).toContain("No scams reported in the last two weeks");
    expect(render({ status: "loading" })).toContain('aria-busy="true"');
    expect(render({ status: "off" })).toContain("The scams board is turned off for now.");
  });

  it("never renders the reporter uid or any fixture PII", () => {
    const live = reportLiteFrom(
      { category: "fake_prize", maskedText: "You won! Send your CNIC to [PHONE_1] now.", site: "whatsapp", language: "en", uid: "uid-SECRET-123" },
      NOW - 60_000,
    );
    expect(live).not.toBeNull();
    const html = render({ reports: [...seeds, live!] }) + render({ mode: "recent", reports: [live!, ...seeds] });
    expect(html).not.toContain("uid-SECRET-123");
    const norm = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();
    const flat = norm(html);
    for (const f of fixtures as Array<{ pii?: string[] }>)
      for (const p of f.pii ?? []) if (p.length >= 4 && !/^[A-Za-z]+$/.test(p)) expect(flat).not.toContain(norm(p));
  });
});
