import { useEffect, useRef, useState } from "react";
import type { ModelStatusState } from "../hooks/useModelStatus";
import { useModelStatus } from "../hooks/useModelStatus";
import { Button } from "./Button";
import { DownloadIcon, LaptopIcon } from "./Icons";
import { Skeleton } from "./States";
import { useT, type StringKey } from "../i18n";

/** Chip labels (keys in i18n/strings.ts). */
export const MODEL_COPY = {
  available: "model.available",
  downloading: "model.downloading",
  unpacking: "model.unpacking",
  downloadable: "model.downloadable",
  unavailable: "model.unavailable",
} as const satisfies Record<string, StringKey>;

const TITLES = {
  available: "model.titleAvailable",
  downloading: "model.titleDownloading",
  downloadable: "model.titleDownloadable",
  unavailable: "model.titleUnavailable",
} as const satisfies Record<string, StringKey>;

export interface ModelStatusChipViewProps extends ModelStatusState {
  onDownload?: () => void;
}

/** Presentational chip (used by the gallery to show every state). */
export function ModelStatusChipView({ status, progress, error, onDownload }: ModelStatusChipViewProps) {
  const t = useT();
  if (status === "checking") return <Skeleton shape="pill" width={196} height={26} className="model-chip-skel" />;

  if (status === "available") {
    return (
      <span className="tag local model-chip" title={t(TITLES.available)}>
        <LaptopIcon />
        {t(MODEL_COPY.available)}
      </span>
    );
  }

  if (status === "downloading") {
    const pct = progress === null ? null : Math.round(progress * 100);
    const unpacking = pct === 100;
    const text = unpacking ? t(MODEL_COPY.unpacking) : pct === null ? t(MODEL_COPY.downloading) : t("model.downloadingPct", { pct });
    return (
      <span className="tag neutral model-chip" title={t(TITLES.downloading)}>
        <span
          className={`chip-prog${pct === null || unpacking ? " indet" : ""}`}
          role="progressbar"
          aria-label={t("model.progressLabel")}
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
        <Button variant="ghost" size="sm" icon={<DownloadIcon />} onClick={onDownload} title={t(TITLES.downloadable)}>
          {t(MODEL_COPY.downloadable)}
        </Button>
        {error && (
          <span className="chip-error" role="alert">
            {t(error as StringKey)}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="tag neutral model-chip" title={t(TITLES.unavailable)}>
      <LaptopIcon />
      {t(MODEL_COPY.unavailable)}
    </span>
  );
}

const ANNOUNCE: Partial<Record<ModelStatusState["status"], StringKey>> = {
  downloading: "model.announceDownloading",
  available: "model.announceAvailable",
};

/**
 * Live chip for the top bar. When the download button is replaced by the progress chip, focus moves to
 * the chip (instead of falling to <body>) and status changes are announced in a polite live region.
 */
export function ModelStatusChip() {
  const m = useModelStatus();
  const t = useT();
  const host = useRef<HTMLSpanElement>(null);
  const pendingFocus = useRef(false);
  const [announce, setAnnounce] = useState("");
  const prevStatus = useRef(m.status);

  useEffect(() => {
    if (prevStatus.current === m.status) return;
    const was = prevStatus.current;
    prevStatus.current = m.status;
    const key = ANNOUNCE[m.status];
    if (was !== "checking") setAnnounce(key ? t(key) : "");
    if (pendingFocus.current && m.status !== "downloadable") {
      pendingFocus.current = false;
      host.current?.focus();
    }
  }, [m.status, t]);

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
