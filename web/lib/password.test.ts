import { describe, expect, it } from "vitest";
import cases from "../../testdata/password_cases.json";
import { failedRules } from "./password";

describe("failedRules", () => {
  it.each(cases)("matches the shared case $password", ({ password, failed }) => {
    expect(failedRules(password)).toEqual(failed);
  });

  it("counts the two Unicode forms of a letter the same", () => {
    expect(failedRules("S\u0327s\u0327g\u03061!S\u0327s\u0327g\u03061!c\u0327")).toEqual(["length"]);
  });
});
