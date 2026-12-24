import { cn } from "@/lib/utils";

/** Shared loading placeholder for content whose final shape is already known. */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden="true" className={cn("motion-safe:animate-pulse rounded-lg bg-muted", className)} {...props} />;
}
