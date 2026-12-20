import { expect, it } from "vitest";
import { suggestUsername } from "./username";

it.each([
  ["Ada Lovelace", "ada"],
  ["  Şükrü Çağlı", "sukru"],
  ["IŞIK Ilgaz", "isik"],
  ["İpek", "ipek"],
  ["André", "andre"],
  ["Al", ""],
  ["", ""],
])("suggests a username for %j", (name, want) => {
  expect(suggestUsername(name)).toBe(want);
});
