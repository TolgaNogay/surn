import { expect, it } from "vitest";
import { formatDeveloperDotenv, parseDeveloperDotenv, parseDotenv } from "./dotenv";

it("reads a .env file", () => {
  const text = [
    "# comment", "", "A=1", "export B = two words  ", "URL=postgres://u:p=x@h/db?a=b#c", "C=x # note", "EMPTY=",
    `D="a # b\\n\\"c\\""`, "E='raw \\n # x'", `KEY="-----BEGIN`, "line=2", `-----END"`, "LAST=ş",
  ].join("\r\n");
  expect(parseDotenv(text)).toEqual({
    variables: [
      ["A", "1"], ["B", "two words"], ["URL", "postgres://u:p=x@h/db?a=b#c"], ["C", "x"], ["EMPTY", ""],
      ["D", 'a # b\n"c"'], ["E", "raw \\n # x"], ["KEY", "-----BEGIN\nline=2\n-----END"], ["LAST", "ş"],
    ].map(([name, value]) => ({ name, value })),
  });
});

it.each([
  ["A=1\nnonsense", 2],
  ["1A=x", 1],
  ['A=1\n\nB="never closed\nC=2', 3],
])("says which line of %j is wrong", (text, badLine) => {
  expect(parseDotenv(text)).toMatchObject({ badLine });
});

it("roundtrips developer directives and flags", () => {
  const input = [
    { name: "PLAIN", value: "abc", buildtime: false, runtime: true, literal: false },
    { name: "BUILD_KEY", value: "line 1\nline 2", buildtime: true, runtime: false, literal: true },
  ];
  const formatted = formatDeveloperDotenv(input);
  expect(formatted).toBe('PLAIN=abc\n# surn: buildtime=true runtime=false literal=true\nBUILD_KEY="line 1\\nline 2"');
  expect(parseDeveloperDotenv(formatted)).toEqual({ variables: input });
});
