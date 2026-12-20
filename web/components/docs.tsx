"use client";

import { RichText } from "@/components/rich-text";
import { useText } from "@/lib/language";

const topics = [
  ["docs.deploy.title", "docs.deploy.text"],
  ["docs.password.title", "docs.password.text"],
  ["docs.phone.title", "docs.phone.text"],
  ["docs.data.title", "docs.data.text"],
  ["docs.address.title", "docs.address.text"],
  ["docs.https.title", "docs.https.text"],
] as const;

export function Docs() {
  const t = useText();
  return (
    <div className="max-w-2xl space-y-4">
      {topics.map(([title, text]) => (
        <section key={title} className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">{t(title)}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            <RichText text={t(text)} />
          </p>
        </section>
      ))}
    </div>
  );
}
