"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "~/tools/trpc/client";

/** An opening, polled while its analysis runs. */
export function useOpening(openingId: string) {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.openings.byId.queryOptions({ openingId }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? 2000 : false,
  });
}

/**
 * Refreshes every view of the openings: their own queries and the tracker's
 * board, which the sidebar's status groups and the Openings page read.
 */
export function useRefreshOpenings() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.openings.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.tracker.pathKey() }),
    ]);
  };
}
