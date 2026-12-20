export type PasswordRule = "length" | "upper" | "lower" | "digit" | "special";

export const passwordRules: PasswordRule[] = ["length", "upper", "lower", "digit", "special"];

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
  return passwordRules.filter((rule) => !met[rule]);
}
