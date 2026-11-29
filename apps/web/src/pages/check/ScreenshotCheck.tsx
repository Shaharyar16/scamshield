// /check?mode=screenshot: check a payment screenshot on this laptop only.
// Spec: docs/features/screenshot-check.md. Design: docs/design/06-screenshot.html.
// PRIVACY: the picture stays in memory (and an object URL) in this tab. No cloud path exists for images.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { SCREENSHOT_AREA_LABEL, checkScreenshot, screenshotStamp, type ScreenshotResult } from "@scamshield/core";
import { Button } from "../../components/Button";
import { ImageIcon, LaptopIcon, RetryIcon } from "../../components/Icons";
import { useOnline, useElapsed } from "../../hooks/useCheckSession";
import { useModelStatus } from "../../hooks/useModelStatus";
import { logCheck } from "../../lib/checkLog";
import { dragHasFile, fileProblem, imageFromDataTransfer, prepareImage, type FileProblem, type PreparedImage } from "../../lib/image";
import {
  DO_THIS_INSTEAD,
  SAFE_HEADING,
  announceResult,
  pinPlacement,
  runScreenshotCheck,
  screenshotHistoryRecord,
  screenshotLogEntry,
  type ImageModelStatus,
} from "../../lib/screenshotCheck";
import { formatLatency } from "../../lib/verdictLabels";
import "./screenshot.css";

const PROBLEM_COPY: Record<FileProblem | "paste_blocked" | "decode", string> = {
  wrong_type: "That file isn’t a PNG or JPEG picture. Try a screenshot from your phone.",
  too_large: "That picture is too big. Try a screenshot under 10 MB.",
  paste_blocked: "Your browser didn’t let us paste. Press Ctrl+V on this page, or choose the file instead.",
  decode: "We couldn’t open that picture. Try another screenshot.",
};

type Phase = "empty" | "preparing" | "checking" | "result" | "not-ready" | "error";

export interface ScreenshotCheckProps {
  /** A file dropped or pasted on the text view, to check right away. */
  initialFile?: File | null;
  /** "Type it instead" / "Check a message instead": back to text mode with the box focused. */
  onTypeInstead: () => void;
}

/** Dev only: `?simulate-image=unavailable|downloadable|downloading` forces a model state for screenshots/QA. */
function simulatedStatus(): ImageModelStatus | null {
  if (!import.meta.env.DEV) return null;
  const v = new URLSearchParams(location.search).get("simulate-image");
  return v === "unavailable" || v === "downloadable" || v === "downloading" ? v : null;
}

export function ScreenshotCheck({ initialFile, onTypeInstead }: ScreenshotCheckProps) {
  const inputId = useId();
  const online = useOnline();
  const model = useModelStatus();
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [phase, setPhase] = useState<Phase>("empty");
  const [problem, setProblem] = useState<keyof typeof PROBLEM_COPY | null>(null);
  const [result, setResult] = useState<ScreenshotResult | null>(null);
  const [notReady, setNotReady] = useState<Exclude<ImageModelStatus, "available">>("unavailable");
  const [waiting, setWaiting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [startedAt, setStartedAt] = useState<number | undefined>();
  const runId = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const elapsed = useElapsed(startedAt, phase === "checking");

  // Free the picture when it's replaced or the page closes.
  useEffect(() => () => void (image && URL.revokeObjectURL(image.objectUrl)), [image]);

  const run = useCallback(async (img: PreparedImage) => {
    const id = ++runId.current;
    setPhase("checking");
    setResult(null);
    setWaiting(false);
    setStartedAt(Date.now());
    const fb = await import("../../lib/firebase");
    const forced = simulatedStatus();
    const out = await runScreenshotCheck(img, {
      imageStatus: forced ? async () => forced : fb.onDeviceImageStatus,
      check: (i) => checkScreenshot({ mimeType: i.mimeType, base64: i.base64 }, fb.adapters),
    });
    if (id !== runId.current) return;
    if (out.kind === "result") {
      setResult(out.result);
      setPhase("result");
      logCheck(screenshotLogEntry(out.result, "available"));
      void import("../../lib/history")
        .then((h) => h.saveCheck(screenshotHistoryRecord(out.result)))
        .catch((e) => console.warn("Could not save to history", e));
      requestAnimationFrame(() => headingRef.current?.focus());
    } else if (out.kind === "not-ready") {
      setNotReady(out.status);
      setPhase("not-ready");
    } else {
      console.warn("Screenshot check failed", out.message);
      setPhase("error");
    }
  }, []);

  const load = useCallback(
    async (file: File | null) => {
      if (!file) return;
      const p = fileProblem(file);
      if (p) {
        setProblem(p);
        return;
      }
      setProblem(null);
      setPhase("preparing");
      try {
        const img = await prepareImage(file);
        setImage(img);
        void run(img);
      } catch {
        setPhase("empty");
        setProblem("decode");
      }
    },
    [run],
  );

  // A file handed over from the text view.
  const took = useRef<File | null>(null);
  useEffect(() => {
    if (initialFile && took.current !== initialFile) {
      took.current = initialFile;
      void load(initialFile);
    }
  }, [initialFile, load]);

  // Ctrl+V / Cmd+V of an image anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = imageFromDataTransfer(e.clipboardData);
      if (!f) return;
      e.preventDefault();
      void load(f);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [load]);

  // "Check when it's ready": runs as soon as Gemini Nano reports available.
  useEffect(() => {
    if (waiting && image && model.status === "available") void run(image);
  }, [waiting, image, model.status, run]);

  function reset() {
    runId.current++;
    setImage(null);
    setResult(null);
    setProblem(null);
    setWaiting(false);
    setPhase("empty");
  }

  const dragProps = {
    onDragEnter: (e: DragEvent) => {
      if (dragHasFile(e.dataTransfer)) setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!dragHasFile(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void load(imageFromDataTransfer(e.dataTransfer));
    },
  };

  const stamp = result ? screenshotStamp(result) : null;
  const boxed = result?.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.box) ?? [];
  const railed = result?.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => !x.f.box) ?? [];

  return (
    <div className="shot-page" {...dragProps}>
      <div className="shot-side">
        <h1>Check a payment screenshot</h1>
        <p className="sub">
          Someone sent you proof of payment before you hand over a phone? Drop the screenshot here. It&rsquo;s checked on this
          laptop and never uploaded.
        </p>
        {!online && <p className="shot-note">You&rsquo;re offline. Screenshot checks still work on this laptop.</p>}
        {problem && (
          <p className="shot-problem" role="alert">
            {PROBLEM_COPY[problem]}
          </p>
        )}

        <div className="shot-result" aria-live="polite" aria-busy={phase === "checking" || phase === "preparing"}>
          {phase === "empty" && (
            <div className="shot-acts">
              <Button variant="ghost" size="sm" onClick={onTypeInstead}>
                Check a message instead
              </Button>
            </div>
          )}

          {(phase === "preparing" || phase === "checking") && (
            <div className="shot-loading">
              <p className="loading-line" role="status">
                <span className="chip-prog indet" aria-hidden="true">
                  <i />
                </span>
                <span>
                  {phase === "preparing" ? "Reading the picture on this laptop…" : "Looking for signs of editing…"}
                  {phase === "checking" && elapsed >= 3 && <b className="elapsed"> {elapsed} s</b>}
                </span>
              </p>
              <ul className="find skel-list" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <b />
                    <span className="skel" />
                  </li>
                ))}
              </ul>
              <span className="tag local pending">
                <LaptopIcon />
                Checked on this laptop
              </span>
              {phase === "checking" && elapsed >= 60 && (
                <div className="shot-slow">
                  <p>Gemini Nano is taking longer than usual on this laptop. You can keep waiting, or type what the screenshot says.</p>
                  <Button variant="ghost" size="sm" onClick={onTypeInstead}>
                    Type it instead
                  </Button>
                </div>
              )}
            </div>
          )}

          {phase === "result" && result && stamp && (
            <>
              <p className="vh">{announceResult(stamp.small, result.findings.length)}</p>
              <div className="verdict">
                <span className="stamp amber lands" role="img" aria-label={`Verdict: Check first. ${stamp.small}`}>
                  <span className="big" aria-hidden="true">
                    Check first
                  </span>
                  <span className="small" aria-hidden="true">
                    {stamp.small}
                  </span>
                </span>
                <h2 ref={headingRef} tabIndex={-1}>
                  {result.verdict === "safe" ? SAFE_HEADING : result.advice}
                </h2>
              </div>
              {result.findings.length > 0 && (
                <ol className="find">
                  {result.findings.map((f, i) => (
                    <li key={i}>
                      <b aria-hidden="true">{i + 1}</b>
                      <span>
                        <span className="vh">{i + 1}. </span>
                        {f.finding}
                        {f.why && <small>{f.why}</small>}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <Advice />
              <p className="where">
                <LaptopIcon stroke="#1E7A4C" />
                Image checked on this laptop by Gemini Nano in {formatLatency(result.latencyMs)}. It never left your device.
              </p>
              <div className="shot-acts">
                <Button variant="ghost" size="sm" onClick={reset}>
                  Check another screenshot
                </Button>
                <Button variant="text" size="sm" onClick={onTypeInstead}>
                  Check a message instead
                </Button>
              </div>
            </>
          )}

          {phase === "not-ready" && (
            <NotReady
              status={notReady}
              progress={model.progress}
              waiting={waiting}
              downloading={model.status === "downloading"}
              onDownload={() => {
                setWaiting(true);
                void model.startDownload();
              }}
              onWait={() => setWaiting(true)}
              onTypeInstead={onTypeInstead}
              onAnother={reset}
            />
          )}

          {phase === "error" && (
            <div className="shot-error">
              <p>We couldn&rsquo;t read this screenshot. Try a clearer screenshot, or type what it says instead.</p>
              <div className="shot-acts">
                <Button size="sm" icon={<RetryIcon />} onClick={() => image && void run(image)}>
                  Try again
                </Button>
                <Button variant="ghost" size="sm" onClick={onTypeInstead}>
                  Type it instead
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className={`shot-stage${dragging ? " dragging" : ""}`}>
        {image ? (
          <Frame image={image}>
            {boxed.map(({ f, n }) => {
              const p = pinPlacement(f.box!);
              return (
                <span key={n} aria-hidden="true">
                  <span className="ring" style={p.ring} />
                  <span className="pin" style={p.pin}>
                    {n}
                  </span>
                </span>
              );
            })}
          </Frame>
        ) : (
          <label className="shot-drop" htmlFor={inputId}>
            <ImageIcon />
            <span className="shot-drop-title">Drop a screenshot here</span>
            <span className="btn ghost sm" aria-hidden="true">
              Choose a screenshot
            </span>
            <span className="shot-drop-hint">PNG or JPEG, up to 10 MB. You can also paste it with Ctrl+V.</span>
            <input
              id={inputId}
              className="vh"
              type="file"
              accept="image/png,image/jpeg"
              aria-label="Choose a screenshot"
              onChange={(e) => {
                void load(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {railed.length > 0 && (
          <ol className="pin-rail" aria-hidden="true">
            {railed.map(({ f, n }) => (
              <li key={n}>
                <span className="pin">{n}</span>
                <span className="pin-lbl">{SCREENSHOT_AREA_LABEL[f.area]}</span>
              </li>
            ))}
          </ol>
        )}
        {dragging && (
          <div className="shot-dragging" aria-hidden="true">
            Let go to check this screenshot
          </div>
        )}
      </div>

    </div>
  );
}

function Advice() {
  return (
    <div className="advice">
      <b>Do this instead:</b> {DO_THIS_INSTEAD}
    </div>
  );
}

/** The chosen picture, fitted inside the stage with its aspect ratio, so pins in % line up with it. */
function Frame({ image, children }: { image: PreparedImage; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const fit = () => {
      const pad = 48;
      const maxW = Math.max(40, host.clientWidth - pad);
      const maxH = Math.max(40, host.clientHeight - pad);
      const s = Math.min(maxW / image.width, maxH / image.height, 2);
      setSize({ w: Math.round(image.width * s), h: Math.round(image.height * s) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    return () => ro.disconnect();
  }, [image]);
  return (
    <div ref={ref} className="shot-frame" style={size ? { width: size.w, height: size.h } : { visibility: "hidden" }}>
      <img src={image.objectUrl} alt="The screenshot you chose" />
      {children}
    </div>
  );
}

function NotReady({
  status,
  progress,
  waiting,
  downloading,
  onDownload,
  onWait,
  onTypeInstead,
  onAnother,
}: {
  status: Exclude<ImageModelStatus, "available">;
  progress: number | null;
  waiting: boolean;
  downloading: boolean;
  onDownload: () => void;
  onWait: () => void;
  onTypeInstead: () => void;
  onAnother: () => void;
}) {
  if (status === "unavailable") {
    return (
      <div className="shot-state">
        <h2>This laptop can&rsquo;t check screenshots privately</h2>
        <p>
          Screenshots can show names, amounts and account numbers, so ScamShield never sends them to the cloud. You can type what
          the screenshot says instead, and we&rsquo;ll check that.
        </p>
        <div className="shot-acts">
          <Button size="sm" onClick={onTypeInstead}>
            Type it instead
          </Button>
          <Button variant="ghost" size="sm" onClick={onAnother}>
            Choose another screenshot
          </Button>
        </div>
        <Advice />
      </div>
    );
  }
  const pct = progress === null ? null : Math.round(progress * 100);
  if (status === "downloading" || downloading) {
    return (
      <div className="shot-state">
        <p className="shot-state-lead">
          Gemini Nano is still downloading{pct !== null ? ` (${pct}%)` : ""}. Screenshots are only checked on this laptop, so
          we&rsquo;ll check this one as soon as it&rsquo;s ready.
        </p>
        <div className="shot-acts">
          <Button size="sm" onClick={onWait} disabled={waiting} aria-pressed={waiting}>
            {waiting ? "We’ll check it when it’s ready" : "Check when it’s ready"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onTypeInstead}>
            Type what it says instead
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="shot-state">
      <p className="shot-state-lead">Gemini Nano needs a one-time download before screenshots can be checked on this laptop.</p>
      <div className="shot-acts">
        <Button size="sm" onClick={onDownload}>
          Download Gemini Nano
        </Button>
        <Button variant="ghost" size="sm" onClick={onTypeInstead}>
          Type what it says instead
        </Button>
      </div>
    </div>
  );
}
