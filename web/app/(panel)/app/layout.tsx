import { Suspense } from "react";
import { AppFrame } from "@/components/app";

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    // The address is only known in the browser.
    <Suspense>
      <AppFrame>{children}</AppFrame>
    </Suspense>
  );
}
