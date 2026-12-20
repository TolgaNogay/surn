import { AppSection } from "@/components/app-sections";
import { appSections } from "@/lib/app-menu";

export const dynamicParams = false;

export function generateStaticParams() {
  return appSections.filter((section) => section.slug).map(({ slug }) => ({ slug }));
}

export default async function SectionPage({ params }: { params: Promise<{ slug: string }> }) {
  return <AppSection slug={(await params).slug} />;
}
