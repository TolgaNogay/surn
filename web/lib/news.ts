"use client";

import { store, useStored } from "@/lib/stored";

/** Newest first, with its title and text in lang/. The browser remembers the last item it showed. */
export const news = [
  { id: 21, date: "2026-12-30" },
  { id: 22, date: "2026-12-29" },
  { id: 23, date: "2026-12-29" },
  { id: 24, date: "2026-12-29" },
  { id: 25, date: "2026-12-29" },
  { id: 20, date: "2026-12-27" },
  { id: 19, date: "2026-12-27" },
  { id: 18, date: "2026-12-24" },
  { id: 17, date: "2026-12-24" },
  { id: 16, date: "2026-12-24" },
  { id: 15, date: "2026-12-24" },
  { id: 14, date: "2026-12-24" },
  { id: 13, date: "2026-12-24" },
  { id: 12, date: "2026-12-23" },
  { id: 11, date: "2026-12-22" },
  { id: 10, date: "2026-12-21" },
  { id: 9, date: "2026-12-21" },
  { id: 8, date: "2026-12-20" },
  { id: 7, date: "2026-12-20" },
  { id: 6, date: "2026-12-20" },
  { id: 5, date: "2026-12-20" },
  { id: 4, date: "2026-12-20" },
  { id: 3, date: "2026-12-20" },
  { id: 2, date: "2026-12-20" },
  { id: 1, date: "2026-12-20" },
] as const;

const KEY = "news-seen";

export const markNewsRead = () => store(KEY, String(news[0].id));

export function useUnreadNews(): number {
  const [seen] = useStored(KEY);
  const seenIndex = news.findIndex((item) => item.id === Number(seen));
  return seenIndex < 0 ? news.length : seenIndex;
}
