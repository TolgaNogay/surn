/** A username made from the first name, or "" when it would not be a valid one. */
export function suggestUsername(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  const ascii = first
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .normalize("NFD")
    .replace(/[^a-z0-9_-]/g, "");
  return /^[a-z][a-z0-9_-]{2,31}$/.test(ascii) ? ascii : "";
}
