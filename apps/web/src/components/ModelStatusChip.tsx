import { useEffect, useRef, useState } from "react";
import type { ModelStatusState } from "../hooks/useModelStatus";
import { useModelStatus } from "../hooks/useModelStatus";
import { Button } from "./Button";
import { DownloadIcon, LaptopIcon } from "./Icons";
import { Skeleton } from "./States";

export const MODEL_COPY = {
  available: "Gemini Nano ready",
  downloading: "Gemini Nano downloading",
  unpacking: "Gemini Nano almost ready",
  downloadable: "Get Gemini Nano",
  unavailable: "Gemini Nano not on this laptop",
} as const;

const TITLES = {
  available: "Gemini Nano is ready. Messages are checked on this laptop and nothing is sent.",
  downloading: "Chrome is downloading Gemini Nano. Until it finishes, checks use the cloud with numbers and recognised names masked.",
  downloadable: "Download Gemini Nano once so messages can be checked on this laptop, even offline.",
  unavailable: "This browser can’t run Gemini Nano. Checks use Gemini in the cloud with numbers and recognised names masked first.",
} as const;

export interface ModelStatusChipViewProps extends ModelStatusState {
  onDownload?: () => void;
}

/** Presentational chip (used by the gallery to show every state). */
export function ModelStatusChipView({ status, progress, error, onDownload }: ModelStatusChipViewProps) {
  if (status === "checking") return <Skeleton shape="pill" width={196} height={26} className="model-chip-skel" />;

  if (status === "available") {
    return (
      <span className="tag local model-chip" title={TITLES.available}>
        <LaptopIcon />
        {MODEL_COPY.available}
      </span>
    );
  }

  if (status === "downloading") {
    const pct = progress === null ? null : Math.round(progress * 100);
    const unpacking = pct === 100;
    const text = unpacking ? MODEL_COPY.unpacking : pct === null ? MODEL_COPY.downloading : `${MODEL_COPY.downloading} ${pct}%`;
    return (
      <span className="tag neutral model-chip" title={TITLES.downloading}>
        <span
          className={`chip-prog${pct === null || unpacking ? " indet" : ""}`}
          role="progressbar"
          aria-label="Gemini Nano download"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct === null || unpacking ? undefined : pct}
        >
          <i style={pct === null || unpacking ? undefined : { width: `${pct}%` }} />
        </span>
        {text}
      </span>
    );
  }

  if (status === "downloadable") {
    return (
      <span className="model-chip-wrap">
        <Button variant="ghost" size="sm" icon={<DownloadIcon />} onClick={onDownload} title={TITLES.downloadable}>
          {MODEL_COPY.downloadable}
        </Button>
        {error && (
          <span className="chip-error" role="alert">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="tag neutral model-chip" title={TITLES.unavailable}>
      <LaptopIcon />
      {MODEL_COPY.unavailable}
    </span>
  );
}

const ANNOUNCE: Partial<Record<ModelStatusState["status"], string>> = {
  downloading: "Gemini Nano is downloading.",
  available: "Gemini Nano is ready. Messages are now checked on this laptop.",
};

/**
 * Live chip for the top bar. When the download button is replaced by the progress chip, focus moves to
 * the chip (instead of falling to <body>) and status changes are announced in a polite live region.
 */
export function ModelStatusChip() {
  const m = useModelStatus();
  const host = useRef<HTMLSpanElement>(null);
  const pendingFocus = useRef(false);
  const [announce, setAnnounce] = useState("");
  const prevStatus = useRef(m.status);

  useEffect(() => {
    if (prevStatus.current === m.status) return;
    const was = prevStatus.current;
    prevStatus.current = m.status;
    if (was !== "checking") setAnnounce(ANNOUNCE[m.status] ?? "");
    if (pendingFocus.current && m.status !== "downloadable") {
      pendingFocus.current = false;
      host.current?.focus();
    }
  }, [m.status]);

  return (
    <span className="model-chip-host" ref={host} tabIndex={-1}>
      <ModelStatusChipView
        status={m.status}
        progress={m.progress}
        error={m.error}
        onDownload={() => {
          pendingFocus.current = true;
          void m.startDownload();
        }}
      />
      <span className="vh" role="status">
        {announce}
      </span>
    </span>
  );
}
