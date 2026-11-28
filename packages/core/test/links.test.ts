import { analyzeLink, linkPrompt, mergeModelRisk, canAskCloudAboutDomain, linkReasonText, registrableDomain, type LinkReason } from "../src/links.ts";
import { SHORTENERS, SUSPICIOUS_TLDS } from "../src/heuristics.ts";
import { assert, eq, test } from "./harness.ts";

const ids = (href: string, text?: string) => analyzeLink(href, text).reasons.map((r) => r.id);

test("links: the spec table classifies exactly", () => {
  const cases: [string, string | undefined, string, LinkReason[]][] = [
    ["bit.ly/3x0000", undefined, "check", ["shortener"]],
    ["wallet-verify-pk.top/update", undefined, "high", ["odd_tld", "scam_words"]],
    ["http://192.168.0.10/login", undefined, "high", ["ip_host"]],
    ["xn--jzzcash-0ya.com", undefined, "high", ["punycode"]],
    ["jazzcash-bonus.site", undefined, "high", ["lookalike_brand", "odd_tld"]],
    ["g00gle.com", undefined, "check", ["digit_swap"]],
    ["https://user@evil.example", undefined, "high", ["at_sign"]],
    ["jazz-pay.xyz", "jazzcash.com.pk", "high", ["text_mismatch"]],
    ["https://www.google.com/maps", undefined, "low", []],
    ["https://web.whatsapp.com", undefined, "low", []],
    ["javascript:alert(1)", undefined, "high", ["bad_url"]],
  ];
  for (const [href, text, risk, must] of cases) {
    const r = analyzeLink(href, text);
    eq(r.risk, risk, `${href} risk (score ${r.score}, ${ids(href, text).join(",")})`);
    for (const m of must) assert(ids(href, text).includes(m), `${href} should have ${m}: ${ids(href, text).join(",")}`);
    if (!must.length) eq(r.reasons.length, 0, `${href} has no reasons`);
  }
  eq(analyzeLink("g00gle.com").score, 0.45, "digit_swap weight");
});

test("links: official-looking brand domains don't raise lookalike_brand", () => {
  for (const d of ["https://bisp.gov.pk", "https://www.jazzcash.com.pk", "https://easypaisa.com.pk/help", "https://www.hbl.com", "https://daraz.pk"]) {
    assert(!ids(d).includes("lookalike_brand"), `${d}: ${ids(d).join(",")}`);
    eq(analyzeLink(d).risk, "low", d);
  }
  for (const d of ["bisp-inaam.site", "hbl-secure-login.xyz", "mybisp-payment.com", "easypaisa-update.click", "tcs-delivery-pk.online"]) {
    assert(ids(d).includes("lookalike_brand"), `${d} should be a lookalike: ${ids(d).join(",")}`);
  }
  assert(!ids("dubliner.com").includes("lookalike_brand"), "short tokens need a whole part (ubl in dubliner)");
  eq(registrableDomain("a.b.bisp.gov.pk"), "bisp.gov.pk", "2-level suffix");
});

test("links: other reasons", () => {
  assert(ids("https://free-app.example/app.apk").includes("app_download"), "apk");
  assert(ids("https://a.b.c.example.com").includes("many_subdomains"), "subdomains");
  assert(!ids("https://www.bisp.gov.pk").includes("many_subdomains"), "www doesn't count");
  assert(ids("https://example.com:8081/x").includes("odd_port"), "port");
  assert(ids("http://example.com").includes("no_https"), "http");
  assert(ids("https://jаzzcash.com").includes("mixed_script"), "Cyrillic а mixed with Latin");
  for (const bad of ["data:text/html,hi", "ftp://x.com", "not a url", "https://", "localhost:8080"]) eq(analyzeLink(bad).risk, "high", `bad url ${bad}`);
  eq(analyzeLink("javascript:alert(1)").domain, "", "no domain for bad urls");
});

test("links: shares SHORTENERS and SUSPICIOUS_TLDS with heuristics", () => {
  for (const s of SHORTENERS) assert(ids(`https://${s}/x`).includes("shortener"), s);
  for (const t of SUSPICIOUS_TLDS) assert(ids(`https://example${t}`).includes("odd_tld"), t);
});

test("links: the model may raise risk but never lower it", () => {
  const high = analyzeLink("wallet-verify-pk.top");
  eq(mergeModelRisk(high, { risk: "low", reason: "Looks fine." }).risk, "high", "never lowered");
  const low = analyzeLink("https://example.com");
  const raised = mergeModelRisk(low, { risk: "check", reason: "Unknown site." });
  eq(raised.risk, "check", "raised");
  eq(raised.source, "on-device", "source");
  eq(raised.modelReason, "Unknown site.", "reason kept");
  eq(mergeModelRisk(low, { risk: "banana", reason: "" }).risk, "low", "junk risk ignored");
});

test("links privacy: only the domain reaches the prompt and the cloud gate", () => {
  const url = "https://bisp-inaam.site/claim?cnic=3520200000001&phone=03110000482&name=Bilal";
  const r = analyzeLink(url);
  eq(r.domain, "bisp-inaam.site", "domain only");
  const p = linkPrompt(r.domain, r.reasons.map((x) => x.id));
  for (const s of ["3520200000001", "03110000482", "Bilal", "claim", "cnic"]) assert(!p.includes(s), `prompt leaked ${s}`);
  assert(!JSON.stringify(r).includes("0000"), "LinkCheck holds no path or query");
  assert(canAskCloudAboutDomain("bisp-inaam.site"), "plain domain can be asked about");
  assert(!canAskCloudAboutDomain("pay-03110000482.top"), "7+ digits never sent");
  assert(!canAskCloudAboutDomain(""), "empty");
});

test("links: reason copy fills details", () => {
  eq(linkReasonText({ id: "odd_tld", detail: ".top" }), "The address ends in “.top”, an ending often seen in scam links.", "odd_tld");
  eq(linkReasonText({ id: "lookalike_brand", detail: "jazzcash" }), "It uses the name “jazzcash” with extra words. Scam sites copy real names like this.", "brand");
});
