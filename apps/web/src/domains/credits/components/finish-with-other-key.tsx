"use client";

import { useTranslation } from "@repo/intl/use-translation";
import { Button } from "@repo/web/components/ui/button";

import { useCredits } from "../hooks/use-credits";
import { useFinishWithOtherKey } from "../hooks/use-finish-with-other-key";

const providerNames = { anthropic: "Anthropic", google: "Gemini" } as const;

/**
 * “Finish with the other key” (ADR 0015), beside “Finish with credits”:
 * when the active key stopped and another saved key works.
 */
export function FinishWithOtherKey() {
  const t = useTranslation();
  const credits = useCredits();
  const finish = useFinishWithOtherKey();
  const key = credits.data?.key;
  if (!key || key.status === "active" || !key.otherKey) return null;
  const provider = providerNames[key.otherKey.provider];

  return (
    <section className="bg-card flex flex-col gap-2 rounded-lg border p-4">
      <h2 className="font-medium">
        {t.formatMessage({ defaultMessage: "Finish with the other key" })}
      </h2>
      <p className="text-muted-foreground">
        {t.formatMessage(
          {
            defaultMessage:
              "Your active key stopped working. Your {provider} key works: make it the active one and start the task again. Nothing switches by itself.",
          },
          { provider }
        )}
      </p>
      <Button
        className="self-start"
        disabled={finish.isPending}
        onClick={() => finish.mutate({ provider: key.otherKey!.provider })}
      >
        {t.formatMessage(
          { defaultMessage: "Use my {provider} key" },
          { provider }
        )}
      </Button>
    </section>
  );
}
