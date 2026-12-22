// Public links are fixed when the static panel is built. An explicitly empty
// value hides an action; otherwise the official coffee profile is the default.
function supportURL(value: string | undefined, provider?: "coffee" | "github") {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (provider === "coffee" && !["buymeacoffee.com", "www.buymeacoffee.com"].includes(url.hostname)) return null;
    if (provider === "github" && (url.hostname !== "github.com" || !/^\/sponsors\/[^/]+\/?$/.test(url.pathname))) return null;
    if (provider === "coffee" && !/^\/[^/]+\/?$/.test(url.pathname)) return null;
    return url.toString();
  } catch { return null; }
}

export const supportLinks = {
  website: supportURL(process.env.NEXT_PUBLIC_SURN_SUPPORT_URL),
  coffee: supportURL(process.env.NEXT_PUBLIC_SURN_COFFEE_URL ?? "https://buymeacoffee.com/surndev", "coffee"),
  github: supportURL(process.env.NEXT_PUBLIC_SURN_SPONSORS_URL, "github"),
};
