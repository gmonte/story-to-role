"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, KeyRound } from "lucide-react";

import { useTranslation } from "@repo/intl/use-translation";
import { Badge } from "@repo/web/components/ui/badge";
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
import { cn } from "@repo/web/lib/utils";

import { useTRPC } from "~/tools/trpc/client";

type Provider = "anthropic" | "google";

const providerNames: Record<Provider, string> = {
  anthropic: "Anthropic",
  google: "Gemini",
};

const placeholders: Record<Provider, string> = {
  anthropic: "sk-ant-…",
  google: "AIza… / AQ.…",
};

/**
 * The user's own keys on the own-key subscription or the courtesy plan
 * (billing spec, "Plans and AI funding"; ADR 0015): one per certified
 * provider, one of them active, the one their AI calls run on. Each is
 * saved only once a minimal call proves it works and never shown again but
 * for its last characters. A key can be replaced at any time and removed
 * while another stays; the last one once the own-key subscription is
 * cancelled.
 */
export function OwnKeySection({ canRemove }: { canRemove: boolean }) {
  const t = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const keys = useQuery(trpc.aiKeys.list.queryOptions({}));
  const [provider, setProvider] = useState<Provider>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.aiKeys.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.credits.pathKey() }),
    ]);
  const keyError = (error: {
    message: string;
    data?: { aiKey?: string | null } | null;
  }) =>
    toast.error(
      error.data?.aiKey === "refused"
        ? t.formatMessage(
            {
              defaultMessage:
                "{provider} refused this key. Check it and try again.",
            },
            { provider: providerNames[provider] }
          )
        : error.message
    );
  const save = useMutation(
    trpc.aiKeys.save.mutationOptions({
      onSuccess: async ({ status, maximumAvailable }) => {
        setApiKey("");
        await refresh();
        if (status === "out_of_credit") {
          toast.warning(
            t.formatMessage({
              defaultMessage:
                "Saved, but this key has no credit left. Add credit with its provider, or check it again once it renews.",
            })
          );
        } else if (!maximumAvailable) {
          toast.warning(
            t.formatMessage({
              defaultMessage:
                "Saved. This key can’t use the maximum writing level: its plan doesn’t include that model (Gemini’s free tier has no Gemini 4 Carbon).",
            })
          );
        } else {
          toast.success(t.formatMessage({ defaultMessage: "Key saved." }));
        }
      },
      onError: keyError,
    })
  );
  const recheck = useMutation(
    trpc.aiKeys.recheck.mutationOptions({
      onSuccess: async ({ status }) => {
        await refresh();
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
  const activate = useMutation(
    trpc.aiKeys.activate.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(error.message),
    })
  );
  const remove = useMutation(
    trpc.aiKeys.remove.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(error.message),
    })
  );
  const saved = keys.data ?? [];
  const replacing = saved.some((key) => key.provider === provider);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">
          {t.formatMessage({ defaultMessage: "Your own API keys" })}
        </h2>
        {(Object.keys(providerNames) as Provider[]).map((name) => (
          <Badge key={name} variant="outline" className="gap-1">
            <BadgeCheck className="size-3.5" />
            {t.formatMessage(
              { defaultMessage: "{provider} · certified" },
              { provider: providerNames[name] }
            )}
          </Badge>
        ))}
      </div>
      <p className="text-muted-foreground">
        {t.formatMessage({
          defaultMessage:
            "Your AI calls are paid by your own key, from Anthropic or Google (Gemini). With a key from each, you choose which one is active. A key from a Console organization linked to Claude Max or Team uses that plan’s monthly API credits. StoryToRole picks the model for each step; company research always runs on Anthropic.",
        })}
      </p>

      <div className="bg-card flex flex-col gap-3 rounded-lg border p-4">
        {saved.map((key) => (
          <div
            key={key.provider}
            className="flex flex-col gap-2 border-b pb-3 last:border-b-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium">
                <KeyRound className="size-4" />
                {t.formatMessage(
                  {
                    defaultMessage: "{provider} key ending in {characters}",
                  },
                  {
                    provider: providerNames[key.provider],
                    characters: key.lastCharacters,
                  }
                )}
                {key.active && saved.length > 1 && (
                  <Badge>{t.formatMessage({ defaultMessage: "Active" })}</Badge>
                )}
              </span>
              <div className="flex gap-2">
                {!key.active && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={activate.isPending}
                    onClick={() => activate.mutate({ provider: key.provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Use this key" })}
                  </Button>
                )}
                {key.status !== "active" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={recheck.isPending}
                    onClick={() => recheck.mutate({ provider: key.provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Check again" })}
                  </Button>
                )}
                {(canRemove || saved.length > 1) && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ provider: key.provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Remove key" })}
                  </Button>
                )}
              </div>
            </div>
            {key.status !== "active" && (
              <p className="border-warning-border bg-warning-soft rounded-md border p-2.5 text-xs">
                {key.status === "out_of_credit"
                  ? t.formatMessage({
                      defaultMessage:
                        "This key ran out of credit, so the task that used it stopped and nothing was charged. If it renews (Claude Max or Team monthly, Gemini’s free tier daily), it works again then; check it again, or finish with credits.",
                    })
                  : t.formatMessage(
                      {
                        defaultMessage:
                          "{provider} refused this key, so the task that used it stopped and nothing was charged. Save a new key, or finish with credits.",
                      },
                      { provider: providerNames[key.provider] }
                    )}
              </p>
            )}
            {key.status === "active" && !key.maximumAvailable && (
              <p className="text-muted-foreground text-xs">
                {t.formatMessage({
                  defaultMessage:
                    "The maximum writing level is off for this key: its plan doesn’t include that model.",
                })}
              </p>
            )}
          </div>
        ))}
        <form
          className={cn(
            "flex flex-col gap-2 sm:flex-row sm:items-end",
            saved.length > 0 && "border-t pt-3"
          )}
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ provider, apiKey });
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="own-api-key-provider">
              {t.formatMessage({ defaultMessage: "Provider" })}
            </Label>
            <Select
              value={provider}
              onValueChange={(value) => setProvider(value as Provider)}
            >
              <SelectTrigger id="own-api-key-provider" className="sm:w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="anthropic">
                  {providerNames.anthropic}
                </SelectItem>
                <SelectItem value="google">{providerNames.google}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="own-api-key">
              {replacing
                ? t.formatMessage(
                    { defaultMessage: "Replace your {provider} key" },
                    { provider: providerNames[provider] }
                  )
                : t.formatMessage(
                    { defaultMessage: "{provider} API key" },
                    { provider: providerNames[provider] }
                  )}
            </Label>
            <Input
              id="own-api-key"
              type="password"
              autoComplete="off"
              placeholder={placeholders[provider]}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={save.isPending || apiKey.length < 20}>
            {t.formatMessage({ defaultMessage: "Check and save" })}
          </Button>
        </form>
        {provider === "google" && (
          <p className="border-warning-border bg-warning-soft rounded-md border p-2.5 text-xs">
            {t.formatMessage({
              defaultMessage:
                "On Gemini’s free tier, Google may use what it receives, your career content included, to improve its products, and its limits are too small for regular use. Turning on billing (prepaid credits) in the key’s project avoids both.",
            })}
          </p>
        )}
        {saved.length > 0 && !canRemove && (
          <p className="text-muted-foreground text-xs">
            {t.formatMessage({
              defaultMessage:
                "You can replace a key at any time and remove one while another stays. To remove the last one, cancel the own-key subscription first (Manage payments and cancel).",
            })}
          </p>
        )}
      </div>
    </section>
  );
}
