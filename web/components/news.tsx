"use client";

import { useEffect } from "react";
import { useLanguage, useText } from "@/lib/language";
import { markNewsRead, news } from "@/lib/news";

export function News() {
  const t = useText();
  const { language } = useLanguage();
  const day = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  useEffect(markNewsRead, []);
  return (
    <ol className="max-w-xl divide-y rounded-xl border bg-card px-5 sm:px-6">
      {news.map((item) => (
        <li key={item.id} className="space-y-1 py-4 text-sm">
          <time dateTime={item.date} className="text-xs text-muted-foreground">
            {day.format(new Date(item.date))}
          </time>
          <h2 className="font-semibold">{t(`news.${item.id}.title`)}</h2>
          <p className="text-muted-foreground">{t(`news.${item.id}.text`)}</p>
        </li>
      ))}
    </ol>
  );
}
