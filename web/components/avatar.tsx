import type { User } from "@/lib/api";

const initials = (name: string) => {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => [...(w ?? "")][0] ?? "").join("").toLocaleUpperCase("tr");
};

/** The profile photo, or the initials without one. The name is always written next to it. */
export function Avatar({ user, className }: { user: User; className: string }) {
  if (user.avatar) {
    // eslint-disable-next-line @next/next/no-img-element -- a static export has no image server
    return <img src={user.avatar} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  }
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-primary font-semibold text-primary-foreground ${className}`}>
      {initials(user.fullName)}
    </span>
  );
}
