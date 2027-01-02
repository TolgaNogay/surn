import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { analyticsLogo, type AnalyticsKind } from "./analytics-icon";

it.each<[AnalyticsKind, string, string | null]>([
  ["browser", "Chrome", "/logos/chrome.svg"],
  ["browser", "Edge", "/logos/edge.svg"],
  ["browser", "Safari", "/logos/safari.svg"],
  ["browser", "Firefox", "/logos/firefox.svg"],
  ["browser", "Webview", null],
  ["os", "Windows", "/logos/windows.svg"],
  ["os", "Android", "/logos/android.svg"],
  ["os", "iOS", "/logos/apple.svg"],
  ["os", "macOS", "/logos/apple.svg"],
  ["os", "Linux", "/logos/linux.svg"],
  ["bot", "Googlebot", "/logos/google.svg"],
  ["bot", "GPTBot", "/logos/openai.svg"],
  ["bot", "ClaudeBot", "/logos/claude.svg"],
  ["bot", "misc crawler", null],
  ["referrer", "surn.dev", "/icon.svg"],
  ["referrer", "https://www.google.com.tr/search?q=a", "/logos/google.svg"],
  ["referrer", "notgoogle.com", null],
  ["referrer", "Direct", null],
])("picks the logo for %s %s", (kind, name, logo) => {
  expect(analyticsLogo(kind, name)).toBe(logo);
  if (logo?.startsWith("/logos/")) expect(existsSync(`public${logo}`)).toBe(true);
});
