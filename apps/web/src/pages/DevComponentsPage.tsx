// Dev-only gallery (route /dev/components, registered only when import.meta.env.DEV).
// Renders every shared component in every state for screenshots and QA. All message text is invented.
import { useState, type ReactNode } from "react";
import type { CheckResult } from "@scamshield/core";
import {
  Button,
  CloudIcon,
  DownloadIcon,
  EmptyState,
  ErrorState,
  ImageIcon,
  InboxIcon,
  MessageWithFlags,
  Meter,
  ModelStatusChip,
  ModelStatusChipView,
  PageHeader,
  Skeleton,
  SkeletonSlip,
  SourceTag,
  Stamp,
  Toggle,
  VerdictSlip,
} from "../components";
import "./dev-components.css";

const S03 =
  "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.";

const scamResult: CheckResult = {
  verdict: "scam",
  confidence: 0.92,
  category: "account_blocked",
  redFlags: [
    { quote: "enter your 4-digit PIN", reason: "Asks for your PIN. Real wallets and banks never ask for it." },
    { quote: "BLOCKED in 2 hours", reason: "Rushes you with a 2-hour deadline so you act before thinking." },
    { quote: "wallet-verify-pk.top/update", reason: "The link isn’t your wallet’s real website." },
    { quote: "sent from 0309 0000671", reason: "Sent from an ordinary mobile number, not an official short code." },
  ],
  advice: "Don’t open the link or share your PIN.",
  language: "en",
  source: "on-device",
  latencyMs: 412,
  signals: ["link", "urgency", "credential_ask"],
  stage: 1,
};

const S04 =
  "Ammi, it’s me. My phone fell in water, this is my new number. I’m at the hospital, please send Rs 35,000 urgently. Don’t call, I can’t talk right now.";

const suspiciousResult: CheckResult = {
  verdict: "suspicious",
  confidence: 0.58,
  category: "family_emergency",
  redFlags: [
    { quote: "this is my new number", reason: "A new number is the usual start of this scam." },
    { quote: "Don’t call", reason: "Asking you not to call stops you from checking." },
    { quote: "send Rs 35,000 urgently", reason: "Asks for money in a hurry." },
  ],
  advice: "Call them on their old number before you send anything.",
  language: "en",
  source: "cloud",
  latencyMs: 1870,
  signals: ["money", "urgency", "new_number"],
  stage: 1,
  sentToCloud: "Ammi, it’s me. My phone fell in water, this is my new number. [PHONE_1] …",
};

const safeRules: CheckResult = {
  verdict: "safe",
  confidence: 0.97,
  category: "none",
  redFlags: [],
  advice: "This looks like an ordinary message.",
  language: "en",
  source: "rules",
  latencyMs: 2,
  signals: [],
  stage: 0,
};

const safeModel: CheckResult = { ...safeRules, source: "on-device", latencyMs: 640, stage: 1, advice: "Nothing here asks for money, codes or a link." };

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="gal-sec" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function Cell({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`gal-cell${wide ? " wide" : ""}`}>
      <div className="gal-stage">{children}</div>
      <div className="gal-lbl">{label}</div>
    </div>
  );
}

export default function DevComponentsPage() {
  const [replay, setReplay] = useState(0);
  const [t1, setT1] = useState(false);
  const [t2, setT2] = useState(true);

  return (
    <div className="page gallery">
      <PageHeader
        title="Components"
        actions={
          <Button variant="ghost" size="sm" onClick={() => setReplay((r) => r + 1)}>
            Replay stamp animation
          </Button>
        }
      >
        Every shared component in every state. Dev builds only.
      </PageHeader>

      <Section id="g-stamp" title="Stamp">
        <div className="gal-grid lg">
          {(["scam", "check", "safe"] as const).map((v) => (
            <Cell key={`${v}-lg`} label={`${v} / lg`}>
              <Stamp variant={v} size="lg" label={v === "scam" ? "Very likely" : v === "check" ? "Looks edited" : "No warning signs"} />
            </Cell>
          ))}
        </div>
        <div className="gal-grid gal-gap-top">
          {(["scam", "check", "safe"] as const).map((v) => (
            <Cell key={`${v}-md`} label={`${v} / md, animate`}>
              <Stamp key={replay} variant={v} label={v === "scam" ? "Fake prize message" : v === "check" ? "Some warning signs" : "Quick check"} animate />
            </Cell>
          ))}
          {(["scam", "check", "safe"] as const).map((v) => (
            <Cell key={`${v}-sm`} label={`${v} / sm`}>
              <Stamp variant={v} size="sm" />
            </Cell>
          ))}
        </div>
      </Section>

      <Section id="g-src" title="SourceTag">
        <div className="gal-row">
          <SourceTag source="on-device" />
          <SourceTag source="cloud" />
          <SourceTag source="rules" />
          <SourceTag source="on-device" latencyMs={412} />
          <SourceTag source="cloud" latencyMs={1870} />
          <SourceTag source="rules" latencyMs={2} />
        </div>
      </Section>

      <Section id="g-model" title="Model status chip">
        <div className="gal-row">
          <ModelStatusChipView status="checking" progress={null} error={null} />
          <ModelStatusChipView status="available" progress={1} error={null} />
          <ModelStatusChipView status="downloading" progress={0.42} error={null} />
          <ModelStatusChipView status="downloading" progress={null} error={null} />
          <ModelStatusChipView status="downloading" progress={1} error={null} />
          <ModelStatusChipView status="downloadable" progress={null} error={null} onDownload={() => undefined} />
          <ModelStatusChipView status="unavailable" progress={null} error={null} />
        </div>
        <div className="gal-row gal-gap-top">
          <span className="gal-note">Live in this tab:</span>
          <ModelStatusChip />
        </div>
      </Section>

      <Section id="g-btn" title="Button">
        <div className="gal-row">
          <Button>Check this message</Button>
          <Button variant="ghost">Check another message</Button>
          <Button size="sm" icon={<CloudIcon />}>
            Explain in detail
          </Button>
          <Button variant="ghost" size="sm" icon={<ImageIcon />}>
            Check a screenshot
          </Button>
          <Button variant="text" size="sm">
            It&rsquo;s not a scam
          </Button>
          <Button disabled>Check this message</Button>
          <Button to="/check" variant="ghost" size="sm">
            Link to /check
          </Button>
          <Button variant="ghost" size="sm" icon={<DownloadIcon />} aria-disabled="true">
            Needs the internet
          </Button>
        </div>
      </Section>

      <Section id="g-toggle" title="Toggle">
        <div className="gal-toggles">
          <Toggle
            checked={t1}
            onChange={setT1}
            label="Ask me before getting a second opinion"
            description="Otherwise unsure messages are sent automatically, masked"
          />
          <Toggle
            checked={t2}
            onChange={setT2}
            label="Use the cloud while the on-device model downloads"
            description="Masked messages are checked in the cloud until Gemini Nano is ready"
          />
          <Toggle checked={false} onChange={() => undefined} label="Large text" description="Disabled state" disabled />
        </div>
        <div className="gal-row gal-gap-top">
          <Toggle bare checked onChange={() => undefined} label="Bare switch, on" />
          <Toggle bare checked={false} onChange={() => undefined} label="Bare switch, off" />
        </div>
      </Section>

      <Section id="g-meter" title="Meter">
        <div className="gal-meters">
          <Meter value={0.92} tone="red" />
          <Meter value={0.7} tone="amber" />
          <Meter value={0.4} tone="amber" />
          <Meter value={0.97} tone="green" />
        </div>
      </Section>

      <Section id="g-msg" title="MessageWithFlags">
        <div className="gal-two">
          <Cell label="3 flags found, 1 not in the text (listed last in the slip)" wide>
            <MessageWithFlags text={S03} redFlags={scamResult.redFlags} from="SMS from 0309 0000671, today at 9:14 AM" />
          </Cell>
          <Cell label="repeated + overlapping quotes, mixed case" wide>
            <MessageWithFlags
              text={"PAY NOW to unlock. Pay now or lose it.\nReply with the code."}
              redFlags={[
                { quote: "pay now", reason: "a" },
                { quote: "pay now", reason: "b" },
                { quote: "now to unlock", reason: "overlaps the first, has no other occurrence" },
                { quote: "the code", reason: "c" },
              ]}
            />
          </Cell>
        </div>
      </Section>

      <Section id="g-slip" title="VerdictSlip">
        <div className="gal-slips">
          <Cell label="scam, on-device" wide>
            <VerdictSlip
              result={scamResult}
              message={S03}
              whatToDo="Delete it. If you’re worried, open your wallet app yourself or call the helpline printed on your card."
              animateStamp
              key={`s${replay}`}
              actions={
                <>
                  <Button size="sm" icon={<CloudIcon />}>
                    Explain in detail
                  </Button>
                  <Button variant="ghost" size="sm">
                    Report this scam
                  </Button>
                  <Button variant="text" size="sm">
                    It&rsquo;s not a scam
                  </Button>
                </>
              }
              hint="“Explain in detail” asks Gemini in the cloud. Names and numbers are masked first."
            />
          </Cell>
          <Cell label="suspicious, cloud" wide>
            <VerdictSlip
              result={suspiciousResult}
              message={S04}
              actions={
                <Button size="sm" icon={<CloudIcon />}>
                  Explain in detail
                </Button>
              }
            />
          </Cell>
          <Cell label="safe, rules only" wide>
            <VerdictSlip
              result={safeRules}
              actions={
                <Button variant="ghost" size="sm">
                  Check another message
                </Button>
              }
            />
          </Cell>
          <Cell label="safe, on-device" wide>
            <VerdictSlip result={safeModel} />
          </Cell>
        </div>
      </Section>

      <Section id="g-states" title="EmptyState, ErrorState, Skeleton">
        <div className="gal-two">
          <Cell label="EmptyState" wide>
            <EmptyState
              icon={<InboxIcon />}
              title="No checks yet"
              actions={
                <Button to="/check" size="sm">
                  Check a message
                </Button>
              }
            >
              <p>Every message you check is listed here with its verdict and where it was checked.</p>
            </EmptyState>
          </Cell>
          <Cell label="ErrorState with retry" wide>
            <ErrorState
              title="We couldn’t finish this check"
              onRetry={() => undefined}
              actions={
                <Button variant="ghost" size="sm">
                  Show the quick check
                </Button>
              }
            >
              <p>Something went wrong on this laptop. Nothing was sent anywhere.</p>
            </ErrorState>
          </Cell>
          <Cell label="SkeletonSlip, on-device" wide>
            <SkeletonSlip status="Checking on this laptop with Gemini Nano…" tag={<SourceTag source="on-device" label="On this laptop" />} />
          </Cell>
          <Cell label="SkeletonSlip, masked cloud" wide>
            <SkeletonSlip
              status="Masking names and numbers, then checking with Gemini in the cloud…"
              tag={<SourceTag source="cloud" />}
            />
          </Cell>
          <Cell label="Skeleton shapes" wide>
            <div className="gal-skels">
              <Skeleton width="70%" />
              <Skeleton width="45%" />
              <Skeleton shape="pill" width={160} height={26} />
              <Skeleton shape="circle" width={44} height={44} />
              <Skeleton shape="block" width="100%" height={80} />
            </div>
          </Cell>
        </div>
      </Section>
    </div>
  );
}
