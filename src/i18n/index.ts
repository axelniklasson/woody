import { SV } from "./sv";

export type Lang = "sv" | "en";

export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: "sv", label: "Svenska", short: "SV" },
  { id: "en", label: "English", short: "EN" },
];

export const DEFAULT_LANG: Lang = "sv";

let lang: Lang = DEFAULT_LANG;

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang): void {
  lang = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
}

/**
 * Translate. The English text is the key, so the code reads naturally and a
 * missing translation falls back to English. `{name}` placeholders are filled
 * from `params`. The first argument must be a plain string literal: a test
 * scans the source for these calls and fails on any key Swedish does not have.
 *
 * The language is module state, not a hook. `App` reads the language from the store, so a
 * switch re-renders the whole tree in place; see `useLang` for text cached in `useMemo`.
 */
export function t(text: string, params?: Record<string, string | number>): string {
  const template = lang === "sv" ? (SV[text] ?? text) : text;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match));
}

/**
 * Marks text for translation without translating it yet. For tables built when
 * a module loads (command titles, fastener names): wrap the text in `tk` there,
 * and pass the stored value to `t` where it is shown.
 */
export function tk(text: string): string {
  return text;
}
