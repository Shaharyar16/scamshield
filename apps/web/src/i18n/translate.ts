// Pure string lookup (no React), for lib code. Hooks live in ./index.tsx.
import type { UiLang } from "@scamshield/core";
import { STRINGS, type StringKey } from "./strings";

export type Vars = Record<string, string | number>;
const SLOT = /\{(\w+)\}/g;

/** One string in a language, with `{name}` slots filled. Falls back to English for a missing key. */
export function translate(lang: UiLang, key: StringKey, vars?: Vars): string {
  const table = STRINGS[lang] as Record<string, string>;
  const s = table[key] ?? (STRINGS.en as Record<string, string>)[key] ?? key;
  return vars ? s.replace(SLOT, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
