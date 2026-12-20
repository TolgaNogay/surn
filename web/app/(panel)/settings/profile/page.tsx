"use client";

import { useUser } from "@/components/session-gate";

export default function ProfilePage() {
  const user = useUser();
  const rows = [
    ["Ad soyad", user.fullName],
    ["Kullanıcı adı", user.username],
    ["E-posta", user.email],
  ];
  return (
    <dl className="max-w-xl divide-y rounded-xl border bg-card px-5 sm:px-6">
      {rows.map(([name, value]) => (
        <div key={name} className="flex flex-wrap justify-between gap-x-4 py-4 text-sm">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="min-w-0 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
