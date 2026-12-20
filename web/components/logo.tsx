export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-base font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <path
          d="M21.6 11.4C20.8 9.3 18.7 8 16 8c-3.2 0-5.5 1.600-5.5 4 0 5.3 11.3 2.7 11.3 8 0 2.500-2.5 4-5.8 4-2.9 0-5.100-1.300-5.900-3.500"
          className="stroke-primary-foreground"
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="md:group-data-narrow/side:sr-only">Surn</span>
    </span>
  );
}
