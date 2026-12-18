"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck } from "lucide-react";

import { useTranslation } from "@repo/intl/use-translation";
import { Badge } from "@repo/web/components/ui/badge";
import { Button } from "@repo/web/components/ui/button";
import { Input } from "@repo/web/components/ui/input";
import { Label } from "@repo/web/components/ui/label";
import { toast } from "@repo/web/components/ui/sonner";
import { cn } from "@repo/web/lib/utils";

import { useTRPC } from "~/tools/trpc/client";

type Provider = "anthropic" | "google";

const providers: Provider[] = ["anthropic", "google"];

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
 * provider, each saved on its own, one of them active, the one their AI
 * calls run on. A key is saved only once a minimal call proves it works
 * and never shown again but for its last characters. It can be replaced at
 * any time and removed while another stays; the last one once the own-key
 * subscription is cancelled.
 */
export function OwnKeySection({ canRemove }: { canRemove: boolean }) {
  const t = useTranslation();
  const trpc = useTRPC();
  const keys = useQuery(trpc.aiKeys.list.queryOptions({}));
  const saved = keys.data ?? [];

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">
        {t.formatMessage({ defaultMessage: "Your own API keys" })}
      </h2>
      <p className="text-muted-foreground">
        {t.formatMessage({
          defaultMessage:
            "Your AI calls are paid by your own keys. Save one from Anthropic, one from Google (Gemini) or both; with both, you choose which one is active. A key from a Console organization linked to Claude Max or Team uses that plan’s monthly API credits. StoryToRole picks the model for each step; company research always runs on Anthropic.",
        })}
      </p>

      <div className="flex flex-col gap-3">
        {providers.map((provider) => (
          <ProviderKeyCard
            key={provider}
            provider={provider}
            saved={saved.find((key) => key.provider === provider) ?? null}
            both={saved.length > 1}
            canRemove={canRemove || saved.length > 1}
          />
        ))}
      </div>
      {saved.length > 0 && !canRemove && (
        <p className="text-muted-foreground text-xs">
          {t.formatMessage({
            defaultMessage:
              "You can replace a key at any time and remove one while another stays. To remove the last one, cancel the own-key subscription first (Manage payments and cancel).",
          })}
        </p>
      )}
    </section>
  );
}

type SavedKey = {
  provider: Provider;
  keyPrefix: string;
  lastCharacters: string;
  status: "active" | "out_of_credit" | "refused";
  active: boolean;
  maximumAvailable: boolean;
};

/** One provider's key: saved or not, with its own form and actions. */
function ProviderKeyCard({
  provider,
  saved,
  both,
  canRemove,
}: {
  provider: Provider;
  saved: SavedKey | null;
  // The user has keys from both providers: the active one is marked.
  both: boolean;
  canRemove: boolean;
}) {
  const t = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [apiKey, setApiKey] = useState("");
  // A saved key shows masked; Replace opens the field for a new one.
  const [replacing, setReplacing] = useState(false);
  const editing = !saved || replacing;
  const name = providerNames[provider];
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.aiKeys.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.credits.pathKey() }),
    ]);
  const save = useMutation(
    trpc.aiKeys.save.mutationOptions({
      onSuccess: async ({ status, maximumAvailable }) => {
        setApiKey("");
        setReplacing(false);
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
      onError: (error) =>
        toast.error(
          error.data?.aiKey === "refused"
            ? t.formatMessage(
                {
                  defaultMessage:
                    "{provider} refused this key. Check it and try again.",
                },
                { provider: name }
              )
            : error.message
        ),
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
  const inputId = `own-api-key-${provider}`;

  return (
    <div
      className={cn(
        "bg-card flex flex-col gap-3 rounded-lg border p-4",
        saved?.active && both && "border-primary"
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        <Badge variant="outline" className="gap-1">
          <BadgeCheck className="size-3.5" />
          {t.formatMessage({ defaultMessage: "certified" })}
        </Badge>
        {saved?.active && both && (
          <Badge>{t.formatMessage({ defaultMessage: "Active" })}</Badge>
        )}
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ provider, apiKey });
        }}
      >
        <Label htmlFor={inputId}>
          {t.formatMessage(
            { defaultMessage: "{provider} API key" },
            { provider: name }
          )}
        </Label>
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <Input
              id={inputId}
              className="min-w-48 flex-1"
              type="password"
              autoComplete="off"
              autoFocus={replacing}
              placeholder={placeholders[provider]}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          ) : (
            <Input
              id={inputId}
              className="min-w-48 flex-1 font-mono"
              readOnly
              value={`${saved?.keyPrefix ?? ""}••••••••${saved?.lastCharacters ?? ""}`}
            />
          )}
          {editing ? (
            <>
              <Button
                type="submit"
                disabled={save.isPending || apiKey.trim().length < 20}
              >
                {t.formatMessage({ defaultMessage: "Check and save" })}
              </Button>
              {replacing && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setApiKey("");
                    setReplacing(false);
                  }}
                >
                  {t.formatMessage({ defaultMessage: "Cancel" })}
                </Button>
              )}
            </>
          ) : (
            saved && (
              <>
                {!saved.active && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={activate.isPending}
                    onClick={() => activate.mutate({ provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Use this key" })}
                  </Button>
                )}
                {saved.status !== "active" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={recheck.isPending}
                    onClick={() => recheck.mutate({ provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Check again" })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReplacing(true)}
                >
                  {t.formatMessage({ defaultMessage: "Replace" })}
                </Button>
                {canRemove && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ provider })}
                  >
                    {t.formatMessage({ defaultMessage: "Remove key" })}
                  </Button>
                )}
              </>
            )
          )}
        </div>
        {saved && saved.status !== "active" && (
          <p className="border-warning-border bg-warning-soft rounded-md border p-2.5 text-xs">
            {saved.status === "out_of_credit"
              ? t.formatMessage({
                  defaultMessage:
                    "This key ran out of credit, so the task that used it stopped and nothing was charged. If it renews (Claude Max or Team monthly, Gemini’s free tier daily), it works again then; check it again, or finish with credits.",
                })
              : t.formatMessage(
                  {
                    defaultMessage:
                      "{provider} refused this key, so the task that used it stopped and nothing was charged. Save a new key, or finish with credits.",
                  },
                  { provider: name }
                )}
          </p>
        )}
        {saved?.status === "active" && !saved.maximumAvailable && (
          <p className="text-muted-foreground text-xs">
            {t.formatMessage({
              defaultMessage:
                "The maximum writing level is off for this key: its plan doesn’t include that model.",
            })}
          </p>
        )}
        {provider === "google" && !saved && (
          <p className="text-muted-foreground text-xs">
            {t.formatMessage({
              defaultMessage:
                "On Gemini’s free tier, Google may use what it receives, your career content included, to improve its products, and its limits are too small for regular use. Turning on billing (prepaid credits) in the key’s project avoids both.",
            })}
          </p>
        )}
      </form>
    </div>
  );
}
