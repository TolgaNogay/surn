import { Suspense } from "react";
import { ProjectSettings } from "@/components/project-settings";

export default function ProjectSettingsPage() {
  return (
    <Suspense>
      <ProjectSettings />
    </Suspense>
  );
}
