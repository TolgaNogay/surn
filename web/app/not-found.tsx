import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Sayfa bulunamadı</h1>
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          Panele dön
        </Link>
      </div>
    </main>
  );
}
