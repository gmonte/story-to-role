"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "@repo/intl/use-translation";
import { Button } from "@repo/web/components/ui/button";
import { Input } from "@repo/web/components/ui/input";
import { Label } from "@repo/web/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/web/components/ui/select";
import { toast } from "@repo/web/components/ui/sonner";

import { useTRPC } from "~/tools/trpc/client";

type Provider = "anthropic" | "google";

const providerNames: Record<Provider, string> = {
  anthropic: "Anthropic",
  google: "Gemini",
};

/**
 * Which provider StoryToRole's key runs on (ADR 0015): the default for
 * every user, and the one assigned to a user instead. A user's own key
 * always runs on its own provider. Only admins reach it.
 */
export function AiProviderSettings() {
  const t = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const settings = useQuery(trpc.aiSettings.get.queryOptions({}));
  const [email, setEmail] = useState("");
  const [provider, setProvider] = useState<Provider>("google");
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: trpc.aiSettings.pathKey() });
  const onError = (error: { message: string }) => toast.error(error.message);
  const setDefault = useMutation(
    trpc.aiSettings.setDefault.mutationOptions({ onSuccess: refresh, onError })
  );
  const assign = useMutation(
    trpc.aiSettings.assign.mutationOptions({
      onSuccess: async () => {
        setEmail("");
        await refresh();
      },
      onError,
    })
  );
  const unassign = useMutation(
    trpc.aiSettings.unassign.mutationOptions({ onSuccess: refresh, onError })
  );

  if (settings.error) {
    return (
      <p className="text-muted-foreground p-6 text-sm">
        {t.formatMessage({ defaultMessage: "This page is for admins only." })}
      </p>
    );
  }
  const data = settings.data;
  const available = (data?.available ?? []) as Provider[];
  const providerSelect = (
    id: string,
    value: Provider | undefined,
    onChange: (value: Provider) => void
  ) => (
    <Select
      value={value}
      onValueChange={(next) => onChange(next as Provider)}
      disabled={!data}
    >
      <SelectTrigger id={id} className="w-full sm:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {available.map((name) => (
          <SelectItem key={name} value={name}>
            {providerNames[name]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="w-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">
            {t.formatMessage({ defaultMessage: "AI providers" })}
          </h2>
          <p className="text-muted-foreground text-sm">
            {t.formatMessage({
              defaultMessage:
                "The provider StoryToRole’s key runs on when the user’s credits pay. A user’s own key always runs on its own provider. Only providers with a StoryToRole key in this environment can be chosen.",
            })}
          </p>
          <div className="bg-card flex flex-col gap-1.5 rounded-lg border p-4">
            <Label htmlFor="default-provider">
              {t.formatMessage({ defaultMessage: "Default provider" })}
            </Label>
            {providerSelect("default-provider", data?.defaultProvider, (next) =>
              setDefault.mutate({ provider: next })
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">
            {t.formatMessage({ defaultMessage: "Assigned providers" })}
          </h2>
          <form
            className="bg-card grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_auto_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              assign.mutate({ email, provider });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="assigned-email">
                {t.formatMessage({ defaultMessage: "User’s email" })}
              </Label>
              <Input
                id="assigned-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="assigned-provider">
                {t.formatMessage({ defaultMessage: "Provider" })}
              </Label>
              {providerSelect("assigned-provider", provider, setProvider)}
            </div>
            <Button type="submit" disabled={assign.isPending}>
              {t.formatMessage({ defaultMessage: "Assign" })}
            </Button>
          </form>
          <ul className="grid gap-2">
            {(data?.assignments ?? []).map((row) => (
              <li
                key={row.userId}
                className="bg-card flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
              >
                <span className="flex flex-col">
                  <span className="font-medium">
                    {row.fullName ? row.fullName : row.email}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {t.formatMessage(
                      { defaultMessage: "{email} · {provider}" },
                      {
                        email: row.email,
                        provider: providerNames[row.provider],
                      }
                    )}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={unassign.isPending}
                  onClick={() => unassign.mutate({ userId: row.userId })}
                >
                  {t.formatMessage({ defaultMessage: "Use the default" })}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
