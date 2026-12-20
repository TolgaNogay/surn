export type PasswordRule = "length" | "upper" | "lower" | "digit" | "special";

export const passwordRules: { rule: PasswordRule; label: string }[] = [
  { rule: "length", label: "12 karakter" },
  { rule: "upper", label: "büyük harf" },
  { rule: "lower", label: "küçük harf" },
  { rule: "digit", label: "rakam" },
  { rule: "special", label: "özel işaret" },
];

// Must agree with failedRules in internal/auth/validate.go.
// testdata/password_cases.json checks both.
export function failedRules(password: string): PasswordRule[] {
  const p = password.normalize("NFC");
  const met: Record<PasswordRule, boolean> = {
    length: [...p].length >= 12,
    upper: /\p{Lu}/u.test(p),
    lower: /\p{Ll}/u.test(p),
    digit: /\p{Nd}/u.test(p),
    special: /[^\p{L}\p{N}\p{M}\s]/u.test(p),
  };
  return passwordRules.map(({ rule }) => rule).filter((rule) => !met[rule]);
}

/** What the password still needs, such as "Eksik: rakam", or "" when it is fine. */
export function missingText(password: string): string {
  const failed = failedRules(password);
  const labels = passwordRules.filter(({ rule }) => failed.includes(rule)).map(({ label }) => label);
  return labels.length ? `Eksik: ${labels.join(", ")}` : "";
}
