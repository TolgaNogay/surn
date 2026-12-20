import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { languages, type Language } from "./languages";
import { problemText, translator, type Key } from "./text";

const codes = Object.keys(languages) as Language[];
const en = languages.en.texts;

it("has a file in lang/ for every language, and the other way round", () => {
  expect(readdirSync("lang").sort()).toEqual(codes.map((code) => `${code}.json`).sort());
});

describe.each(codes)("%s", (code) => {
  const texts = languages[code].texts as Record<string, string>;
  const parts = (text: string, pattern: RegExp) => [...new Set(text.match(pattern) ?? [])].sort();

  it("translates every text", () => {
    expect(Object.keys(texts).sort()).toEqual(Object.keys(en).sort());
    expect(Object.entries(texts).filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("keeps the values and commands of every text", () => {
    for (const [key, text] of Object.entries(en)) {
      for (const form of texts[key].split("|")) {
        expect([key, parts(form, /\{\w+\}/g)]).toEqual([key, parts(text, /\{\w+\}/g)]);
        expect([key, parts(form, /`[^`]+`/g)]).toEqual([key, parts(text, /`[^`]+`/g)]);
      }
    }
  });
});

it("fills in values as they are", () => {
  const t = translator("en");
  expect(t("projects.settingsOf", { project: "$& {name} | x" })).toBe("$& {name} | x: settings");
});

it("chooses the form that a number needs", () => {
  const count = (language: Language, n: number) => translator(language)("projects.resources", { count: n });
  expect([0, 1, 2].map((n) => count("en", n))).toEqual(["0 resources", "1 resource", "2 resources"]);
  expect([0, 1, 2].map((n) => count("fr", n))).toEqual(["0 ressource", "1 ressource", "2 ressources"]);
  expect([1, 2].map((n) => count("tr", n))).toEqual(["1 kaynak", "2 kaynak"]);
  expect([1, 2].map((n) => count("ko", n))).toEqual(["리소스 1개", "리소스 2개"]);
});

it("explains a code of the server, and has words for one it does not know", () => {
  const t = translator("tr");
  expect(problemText(t, { code: "name_taken" })).toBe("Bu ad zaten kullanılıyor.");
  expect(problemText(t, { code: "too_many_attempts", minutes: 15 })).toContain("15 dakika");
  expect(problemText(t, { code: "from_the_future" })).toBe("Beklenmeyen bir hata oluştu.");
});

it("has no text that nothing uses", () => {
  const files = ["app", "components", "lib"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /(?<!\.test)\.tsx?$/.test(f)).map((f) => `${dir}/${f}`),
  );
  const source = files.map((f) => readFileSync(f, "utf8")).join("\n");
  const unused = (Object.keys(en) as Key[]).filter(
    (key) => !/^(error|news|status)\./.test(key) && !/^password\.(length|upper|lower|digit|special)$/.test(key) && !source.includes(`"${key}"`),
  );
  expect(unused).toEqual([]);
});
