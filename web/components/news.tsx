"use client";

import { useEffect } from "react";
import { markNewsRead, news } from "@/lib/news";

const day = new Intl.DateTimeFormat("tr", { dateStyle: "long", timeZone: "UTC" });

export function News() {
  useEffect(markNewsRead, []);
  return (
    <ol className="max-w-xl divide-y rounded-xl border bg-card px-5 sm:px-6">
      {news.map((item) => (
        <li key={item.id} className="space-y-1 py-4 text-sm">
          <time dateTime={item.date} className="text-xs text-muted-foreground">
            {day.format(new Date(item.date))}
          </time>
          <h2 className="font-semibold">{item.title}</h2>
          <p className="text-muted-foreground">{item.text}</p>
        </li>
      ))}
    </ol>
  );
}
