import { Soon } from "@/components/soon";
import { pages } from "@/lib/menu";

export const dynamicParams = false;

/** One address for every menu page that is not built yet. */
export function generateStaticParams() {
  return pages.filter((page) => page.soon).map((page) => ({ slug: page.href.slice(1).split("/") }));
}

export default async function SoonPage({ params }: { params: Promise<{ slug: string[] }> }) {
  return <Soon path={`/${(await params).slug.join("/")}`} />;
}
