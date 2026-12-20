import { FormError } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="max-w-xl space-y-3">
      <FormError message={message} />
      <Button variant="secondary" size="lg" onClick={onRetry}>
        Tekrar dene
      </Button>
    </div>
  );
}
