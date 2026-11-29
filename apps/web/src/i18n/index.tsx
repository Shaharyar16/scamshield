// i18n hooks (Phase 9.1). Strings live in ./strings.ts (one file, en + ur). Fixed verdict texts (stamps, categories,
// next steps, warning signs, latency, mask chips, community labels, family headline) come from core `labelsFor(lang)`.
// Model outputs (Nano / cloud reasons, explanations) are shown as returned, never translated.
import { Fragment, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { labelsFor, type UiLabels, type UiLang } from "@scamshield/core";
import type { StringKey } from "./strings";
import { getLang, setLang, subscribeLang } from "./lang";
import { translate, type Vars } from "./translate";

export type { StringKey } from "./strings";
export { translate, type Vars } from "./translate";

const SLOT = /\{(\w+)\}/g;

/** Like translate, but slots can be React nodes (links, <code>, <bdi>). Returns a fragment list. */
export function translateRich(lang: UiLang, key: StringKey, slots: Record<string, ReactNode>): ReactNode {
  const s = translate(lang, key);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of s.matchAll(SLOT)) {
    const i = m.index ?? 0;
    if (i > last) out.push(s.slice(last, i));
    out.push(m[1] in slots ? <Fragment key={`${m[1]}-${i}`}>{slots[m[1]]}</Fragment> : m[0]);
    last = i + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return <>{out}</>;
}

export type TFn = (key: StringKey, vars?: Vars) => string;
export type TxFn = (key: StringKey, slots: Record<string, ReactNode>) => ReactNode;

export interface I18n {
  lang: UiLang;
  /** Plain string. */
  t: TFn;
  /** String with React nodes in its `{slots}`. */
  tx: TxFn;
  /** Core fixed texts for this language. */
  L: UiLabels;
  dir: "ltr" | "rtl";
  setLang: (lang: UiLang) => void;
}

/** The current UI language (re-renders on change, also across tabs). */
export function useLang(): UiLang {
  return useSyncExternalStore(subscribeLang, getLang, getLang);
}

export function i18nFor(lang: UiLang): I18n {
  return {
    lang,
    t: (key, vars) => translate(lang, key, vars),
    tx: (key, slots) => translateRich(lang, key, slots),
    L: labelsFor(lang),
    dir: lang === "ur" ? "rtl" : "ltr",
    setLang,
  };
}

const CACHE: Partial<Record<UiLang, I18n>> = {};

export function useI18n(): I18n {
  const lang = useLang();
  return useMemo(() => (CACHE[lang] ??= i18nFor(lang)), [lang]);
}

/** Shorthand: just the `t` function. */
export function useT(): TFn {
  return useI18n().t;
}

/** Outside React (e.g. document.title in an effect, error text built in lib code). */
export function tNow(key: StringKey, vars?: Vars): string {
  return translate(getLang(), key, vars);
}

/** Wraps Latin-script values that must stay left-to-right inside Urdu text (numbers, links, masked chips, code). */
export function Ltr({ children }: { children: ReactNode }) {
  return <bdi dir="ltr">{children}</bdi>;
}
