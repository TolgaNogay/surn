import {
  DIconActivity,
  DIconBell,
  DIconBook,
  DIconGrid,
  DIconHeart,
  DIconHome,
  DIconKey,
  DIconMessageCircle,
  DIconPaintbrush,
  DIconPlug,
  DIconServer,
  DIconSettings,
  DIconSparkles,
  DIconTag,
  DIconTerminal,
  DIconUser,
  DIconUsers,
  DIconVariable,
  type Icon,
} from "@dokedu/icons/react";

/** soon marks a page that is not built yet, and says what it will be for. */
type Leaf = { title: string; href: string; soon?: string };
export type MenuItem = { title: string; icon: Icon } & ({ href: string; soon?: string } | { pages: Leaf[] });
export type MenuGroup = { title?: string; items: MenuItem[] };

export const menu: MenuGroup[] = [
  {
    items: [
      { title: "Genel bakış", icon: DIconHome, href: "/" },
      { title: "Projeler", icon: DIconGrid, href: "/projects", soon: "Repo bağlayıp tek tıkla yayınlayacağın yer." },
      {
        title: "İzleme",
        icon: DIconActivity,
        pages: [
          { title: "Kaynaklar", href: "/monitoring/resources", soon: "Uygulamaların işlemci, bellek ve disk kullanımı." },
          { title: "Loglar", href: "/monitoring/logs", soon: "Uygulamalarının canlı logları tek ekranda." },
        ],
      },
      { title: "Terminal", icon: DIconTerminal, href: "/terminal", soon: "Uygulamalarının içinde tarayıcıdan komut çalıştırma." },
    ],
  },
  {
    title: "Altyapı",
    items: [
      { title: "Sunucular", icon: DIconServer, href: "/servers", soon: "Sunucunun durumu ve yeni sunucu ekleme." },
      {
        title: "Entegrasyonlar",
        icon: DIconPlug,
        pages: [
          { title: "GitHub", href: "/integrations/github", soon: "Repolarını bağla, her push kendiliğinden yayına çıksın." },
          { title: "Yedek deposu", href: "/integrations/storage", soon: "Veritabanı yedeklerinin gideceği S3 uyumlu depo." },
        ],
      },
      {
        title: "Ortak değişkenler",
        icon: DIconVariable,
        pages: [
          { title: "Genel", href: "/variables/global", soon: "Bütün projelerde kullanılacak ortam değişkenleri." },
          { title: "Projeye özel", href: "/variables/project", soon: "Bir projenin bütün uygulamalarında geçerli değişkenler." },
        ],
      },
    ],
  },
  {
    title: "Yönetim",
    items: [
      {
        title: "Ekip",
        icon: DIconUsers,
        pages: [
          { title: "Üyeler", href: "/team/members", soon: "Panele girebilen kişiler ve yetkileri." },
          { title: "Davetler", href: "/team/invites", soon: "Ekibine link ile yeni kişi ekleme." },
        ],
      },
      {
        title: "Bildirimler",
        icon: DIconBell,
        pages: [
          { title: "E-posta", href: "/notifications/email", soon: "Yayın bitince veya hata olunca e-posta." },
          { title: "Telegram", href: "/notifications/telegram", soon: "Yayın bitince veya hata olunca Telegram mesajı." },
          { title: "Discord", href: "/notifications/discord", soon: "Yayın bitince veya hata olunca Discord mesajı." },
        ],
      },
      {
        title: "Anahtarlar",
        icon: DIconKey,
        pages: [
          { title: "SSH anahtarları", href: "/keys/ssh", soon: "Özel repolara ve sunuculara bağlanmak için anahtarlar." },
          { title: "API anahtarları", href: "/keys/api", soon: "Surn'ü kendi scriptlerinden kullanmak için anahtarlar." },
        ],
      },
      { title: "Etiketler", icon: DIconTag, href: "/tags", soon: "Uygulamaları etiketleyip topluca yönetme." },
      {
        title: "Ayarlar",
        icon: DIconSettings,
        pages: [
          { title: "Profil", href: "/settings/profile" },
          { title: "Görünüm", href: "/settings/appearance" },
          { title: "Güvenlik", href: "/settings/security" },
        ],
      },
    ],
  },
];

export type Page = Leaf & { icon: Icon; parent?: string };

const aboutPages: Page[] = [
  { title: "Yenilikler", icon: DIconSparkles, href: "/news" },
  { title: "Dokümantasyon", icon: DIconBook, href: "/docs" },
  { title: "Geri bildirim", icon: DIconMessageCircle, href: "/feedback", soon: "Hata bildirip öneri yazacağın yer." },
  { title: "Destek ol", icon: DIconHeart, href: "/sponsor", soon: "Surn'ün gelişmesine destek olabileceğin yer." },
];

/** The menu behind the account button, in groups. */
export const accountMenu: Page[][] = [
  [
    { title: "Profil", icon: DIconUser, href: "/settings/profile" },
    { title: "Görünüm", icon: DIconPaintbrush, href: "/settings/appearance" },
  ],
  aboutPages,
];

export const pages: Page[] = menu
  .flatMap((group) =>
    group.items.flatMap((item): Page[] =>
      "pages" in item ? item.pages.map((page) => ({ ...page, icon: item.icon, parent: item.title })) : [item],
    ),
  )
  .concat(aboutPages);

export const findPage = (path: string) => pages.find((page) => page.href === path);

/** "GÜVENLİK", "güvenlik" and "guvenlik" all become the same text. */
const fold = (text: string) =>
  text.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

export function searchPages(query: string): Page[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return pages.filter((page) => {
    const text = fold(`${page.parent ?? ""} ${page.title}`);
    return words.every((word) => text.includes(word));
  });
}
