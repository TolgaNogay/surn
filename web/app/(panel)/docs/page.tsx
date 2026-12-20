import type { ReactNode } from "react";
import { Code } from "@/components/auth-shell";

export default function DocsPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <Topic title="Şifremi unuttum">
        Sunucuda <Code>surn reset-password</Code> çalıştır ve yeni şifreni yaz. Açık oturumların hepsi kapanır.
      </Topic>
      <Topic title="Telefonum yanımda değil">
        Girişte &quot;Yedek kod kullan&quot;a bas ve kaydettiğin kodlardan birini yaz. Yedek kodların da yoksa sunucuda{" "}
        <Code>surn disable-2fa</Code> iki adımlı doğrulamayı kapatır.
      </Topic>
      <Topic title="Verilerim nerede duruyor?">
        Linux sunucuda <Code>/var/lib/surn</Code>, Mac&apos;te <Code>~/.surn</Code> klasöründe. Yedek alırken klasörün tamamını
        kopyala: <Code>secret.key</Code> olmadan şifreli bilgiler açılamaz.
      </Topic>
      <Topic title="Adresi ve klasörü değiştirmek">
        Paneli başlatırken <Code>SURN_ADDR</Code> dinlenecek adresi, <Code>SURN_DATA_DIR</Code> veri klasörünü belirler. Paneli
        internete HTTPS olmadan açma.
      </Topic>
    </div>
  );
}

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{children}</p>
    </section>
  );
}
