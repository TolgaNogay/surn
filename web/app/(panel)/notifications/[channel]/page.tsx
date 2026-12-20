import { Notifications } from "@/components/notifications";
import { channels, type Channel } from "@/lib/notifications";

export const dynamicParams = false;

export function generateStaticParams() {
  return channels.map(channel => ({ channel }));
}

export default async function Page({ params }: { params: Promise<{channel: Channel}> }) {
  const { channel } = await params;
  return <Notifications key={channel} channel={channel} />;
}
