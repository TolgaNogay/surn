import { EmptyPage } from "@/components/empty-page";
import { findPage, pages } from "@/lib/menu";

export const dynamicParams = false;

/** One address for every menu page that is not built yet. */
export function generateStaticParams() {
  return pages.filter((page) => page.soon).map((page) => ({ slug: page.href.slice(1).split("/") }));
}

export default async function SoonPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const page = findPage(`/${(await params).slug.join("/")}`)!; // dynamicParams allows no other address
  return <EmptyPage icon={page.icon} title="Bu bölüm henüz hazır değil." text={page.soon ?? ""} />;
}
