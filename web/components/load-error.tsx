import { FormError } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { useText } from "@/lib/language";
import type { Problem } from "@/lib/text";

export function LoadError({ problem, onRetry }: { problem: Problem; onRetry: () => void }) {
  const t = useText();
  return (
    <div className="max-w-xl space-y-3">
      <FormError problem={problem} />
      <Button variant="secondary" size="lg" onClick={onRetry}>
        {t("action.retry")}
      </Button>
    </div>
  );
}
