// Public links are fixed when the static panel is built. An explicitly empty
// value hides an action; otherwise the official GitHub Sponsors profile is the default.
function supportURL(value: string | undefined, provider?: "github") {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (provider === "github" && (url.hostname !== "github.com" || !/^\/sponsors\/[^/]+\/?$/.test(url.pathname))) return null;
    return url.toString();
  } catch { return null; }
}

export const supportLinks = {
  website: supportURL(process.env.NEXT_PUBLIC_SURN_SUPPORT_URL),
  github: supportURL(process.env.NEXT_PUBLIC_SURN_SPONSORS_URL ?? "https://github.com/sponsors/TolgaNogay", "github"),
  repo: "https://github.com/TolgaNogay/surn",
};
