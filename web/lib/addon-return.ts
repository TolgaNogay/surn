// Keep the login destination restricted to the same UI routes as the Go proxy.
export function addonReturnPath(raw: string): string {
  if (raw.length > 2048 || /[\\\r\n#]/.test(raw)) return "";
  const path = raw.split("?")[0];
  if (!/^\/api\/addons\/(dozzle|netdata)\/ui(?:\/|$)/.test(path)) return "";
  try {
    const decoded = decodeURIComponent(path);
    if (/[\\%\r\n]/.test(decoded) || decoded.split("/").some(part => part === "." || part === "..")) return "";
    return raw;
  } catch {
    return "";
  }
}
