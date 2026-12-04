"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "@repo/intl/use-translation";
import { toast } from "@repo/web/components/ui/sonner";

import { useTRPC } from "~/tools/trpc/client";

/**
 * Checks the user's key again (its credit renewed, say), from Plan and
 * credits or the credit meter's warning, and says how it went.
 */
export function useRecheckKey() {
  const t = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.aiKeys.recheck.mutationOptions({
      onSuccess: async ({ status }) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.aiKeys.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.credits.pathKey() }),
        ]);
        if (status === "active") {
          toast.success(t.formatMessage({ defaultMessage: "Your key works." }));
        } else {
          toast.warning(
            t.formatMessage({ defaultMessage: "Your key still doesn’t work." })
          );
        }
      },
      onError: (error) => toast.error(error.message),
    })
  );
}
