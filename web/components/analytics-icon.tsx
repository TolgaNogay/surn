import { DIconBot, DIconExternalLink, DIconLaptop, DIconLink, DIconNetwork, DIconOpenInBrowser, DIconSmartphone, DIconSparkle, DIconTablet } from "@dokedu/icons/react";
import { cn } from "@/lib/utils";

export type AnalyticsKind = "device" | "http" | "referrer" | "browser" | "os" | "bot" | "host" | "application" | "ip" | "cache";

const LOGOS: Partial<Record<AnalyticsKind, [RegExp, string][]>> = {
  browser: [
    [/edge/, "edge"], [/opera/, "opera"], [/brave/, "brave"], [/firefox/, "firefox"], [/chrome|chromium/, "chrome"], [/safari/, "safari"],
  ],
  os: [
    [/windows/, "windows"], [/android/, "android"], [/^(ios|ipados|macos|mac os)/, "apple"], [/linux/, "linux"],
  ],
  bot: [
    [/google/, "google"], [/bing/, "bing"], [/gptbot|chatgpt|oai-|openai/, "openai"], [/claude|anthropic/, "claude"], [/perplexity/, "perplexity"], [/applebot/, "apple"],
  ],
  referrer: [
    [/(^|\.)surn\.dev$/, "surn"], [/(^|\.)google\.[a-z.]+$/, "google"], [/(^|\.)bing\.com$/, "bing"], [/(^|\.)(chatgpt|openai)\.com$/, "openai"], [/(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/, "claude"], [/(^|\.)perplexity\.ai$/, "perplexity"],
  ],
};

/** Referrers arrive as a bare host or as a full Referer URL. */
function hostname(value: string) {
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).hostname;
  } catch {
    return value;
  }
}

export function analyticsLogo(kind: AnalyticsKind, name: string) {
  const key = kind === "referrer" ? hostname(name.toLowerCase()) : name.toLowerCase();
  const logo = LOGOS[kind]?.find(([pattern]) => pattern.test(key))?.[1];
  if (!logo) return null;
  return logo === "surn" ? "/icon.svg" : `/logos/${logo}.svg`;
}

const FALLBACKS = {
  device: DIconLaptop, http: DIconNetwork, referrer: DIconExternalLink, browser: DIconOpenInBrowser, os: DIconLaptop,
  bot: DIconBot, host: DIconNetwork, application: DIconSparkle, ip: DIconLink, cache: DIconSparkle,
};

export function AnalyticsIcon({ kind, name }: { kind: AnalyticsKind; name: string }) {
  const src = analyticsLogo(kind, name);
  if (src) {
    const mono = src === "/logos/apple.svg" || src === "/logos/openai.svg";
    return (
      <span className="grid size-7 shrink-0 place-items-center rounded-lg border bg-background">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" width={16} height={16} className={cn("size-4 object-contain", mono && "dark:invert")} />
      </span>
    );
  }
  const Icon = kind === "device" && name === "Mobile" ? DIconSmartphone : kind === "device" && name === "Tablet" ? DIconTablet : FALLBACKS[kind];
  return <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>;
}
