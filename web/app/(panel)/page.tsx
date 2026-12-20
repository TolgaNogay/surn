import { DIconPackageOpen } from "@dokedu/icons/react";
import { EmptyPage } from "@/components/empty-page";
import { TwoFactorReminder } from "@/components/two-factor-reminder";

export default function OverviewPage() {
  return (
    <div className="flex flex-1 flex-col gap-4">
      <TwoFactorReminder />
      <EmptyPage icon={DIconPackageOpen} title="Henüz projen yok." text="Proje ekleme bir sonraki sürümde geliyor." />
    </div>
  );
}
