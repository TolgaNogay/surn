"use client";

import { store, useStored } from "@/lib/stored";

/** Newest first. Ids count up, so the browser only has to remember the last one it showed. */
export const news = [
  { id: 5, date: "2026-12-20", title: "Projeler", text: "Proje ve ortam oluşturup repolarını ekleyebilirsin. Yayınlama sırada." },
  { id: 4, date: "2026-12-20", title: "Yeni menü", text: "Bütün bölümler solda. ⌘K ile sayfa arayabilir, menüyü daraltabilirsin." },
  { id: 3, date: "2026-12-20", title: "İki adımlı doğrulama", text: "Girişte telefonundaki kodu da sorabilirsin. Ayarlar altındaki Güvenlik sayfasından açılır." },
  { id: 2, date: "2026-12-20", title: "Yeni adımız Surn", text: "Panelin adı ve logosu değişti." },
  { id: 1, date: "2026-12-20", title: "Koyu ve açık mod", text: "Panel bilgisayarının temasına uyar, istersen kendin seçersin." },
];

const KEY = "news-seen";

export const markNewsRead = () => store(KEY, String(news[0].id));

export function useUnreadNews(): number {
  const [seen] = useStored(KEY);
  return news.filter((item) => item.id > Number(seen)).length;
}
