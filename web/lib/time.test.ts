import { expect, it } from "vitest";
import { timeAgo } from "./time";

it.each([
  [5, "şimdi"], [90, "1 dakika önce"], [3 * 3600, "3 saat önce"], [86_400, "dün"], [10 * 86_400, "geçen hafta"], [70 * 86_400, "2 ay önce"], [-20, "şimdi"],
])("tells that %d seconds ago was %s", (seconds, text) => {
  expect(timeAgo(1_790_000_000 - seconds, 1_790_000_000, "tr")).toBe(text);
});
