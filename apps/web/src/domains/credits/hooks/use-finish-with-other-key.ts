"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "@repo/intl/use-translation";
import { toast } from "@repo/web/components/ui/sonner";

import { useTRPC } from "~/tools/trpc/client";

/**
 * “Finish with the other key” (ADR 0015): makes the user's other working
 * key the active one; the stopped task is started again by the user.
 * Never switches by itself.
 */
export function useFinishWithOtherKey() {
  const t = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.aiKeys.activate.mutationOptions({
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.aiKeys.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.credits.pathKey() }),
        ]);
        toast.success(
          t.formatMessage({
            defaultMessage:
              "Done: your other key is active now. Start the task again to finish.",
          })
        );
      },
      onError: (error) => toast.error(error.message),
    })
  );
}
