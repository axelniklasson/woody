import { afterEach, describe, expect, it } from "vitest";
import { setLang, t } from ".";
import { SV } from "./sv";
import { SV_HELP } from "./sv-help";
import { SV_SHELL } from "./sv-shell";
import { SV_VIEWS } from "./sv-views";

const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.ts", "!./*.ts"], { query: "?raw", import: "default", eager: true });

/** Every `t("…")` and `tk("…")` in the source, with the file it is in. */
function keysInSource(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const [file, code] of Object.entries(sources)) {
    for (const match of code.matchAll(/(?<![\w.])tk?\(\s*"((?:[^"\\]|\\.)*)"/g)) {
      keys.set(JSON.parse(`"${match[1]}"`) as string, file);
    }
  }
  return keys;
}

describe("translations", () => {
  afterEach(() => setLang("sv"));

  it("has Swedish for every text in the app", () => {
    const missing = [...keysInSource()].filter(([key]) => !(key in SV)).map(([key, file]) => `${file}: ${key}`);
    expect(missing).toEqual([]);
  });

  it("keeps the placeholders of the English text", () => {
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    const wrong = Object.entries(SV).filter(([en, sv]) => holes(en) !== holes(sv)).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  it("never translates one English text two ways", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const part of [SV_SHELL, SV_VIEWS, SV_HELP]) {
      for (const [en, sv] of Object.entries(part)) {
        if (seen.has(en) && seen.get(en) !== sv) clashes.push(`${en}: ${seen.get(en)} / ${sv}`);
        seen.set(en, sv);
      }
    }
    expect(clashes).toEqual([]);
  });

  it("has no Swedish left over for text that is gone", () => {
    const used = keysInSource();
    expect(Object.keys(SV).filter((key) => !used.has(key))).toEqual([]);
  });

  it("falls back to English and fills placeholders", () => {
    setLang("sv");
    expect(t("No such text {n}", { n: 3 })).toBe("No such text 3");
    setLang("en");
    expect(t("{n} parts overlap", { n: 2 })).toBe("2 parts overlap");
  });
});
