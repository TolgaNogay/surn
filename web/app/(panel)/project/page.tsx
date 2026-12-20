import { Suspense } from "react";
import { EnvironmentPage } from "@/components/environment";

export default function ProjectPage() {
  return (
    // The address is only known in the browser.
    <Suspense>
      <EnvironmentPage />
    </Suspense>
  );
}
