import { Suspense } from "react";
import { AppPage } from "@/components/app";

export default function Page() {
  return (
    // The address is only known in the browser.
    <Suspense>
      <AppPage />
    </Suspense>
  );
}
