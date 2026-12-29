import Image from "next/image";

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex h-9 w-auto max-w-32 items-center md:group-data-narrow/side:w-8">
      <Image src="/surn-logo.png" alt="Surn" width={256} height={81} unoptimized className={`h-auto max-h-8 w-full object-contain object-left ${light ? "brightness-0 invert" : "dark:brightness-0 dark:invert"}`} />
    </span>
  );
}
