import type { ReleaseDetails } from "@/lib/api";
import type { Translate } from "@/lib/text";

export const DEMO_RELEASE_ID = "7069e49436e6d70c302e332e302d64656d6f";
export const releasePath = (id: string) => `/settings/update/${id}`;

export function demoRelease(t: Translate): ReleaseDetails {
  return {
    id: DEMO_RELEASE_ID,
    version: "0.4.0-demo",
    title: "Surn 0.4.0",
    body: t("updates.demoNotes"),
    publishedAt: "",
    url: "",
    prerelease: false,
    canUpdate: true,
  };
}
