"use client";

import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";
import { BadgeCheck } from "lucide-react";

import { billingCatalog } from "@repo/api/domains/billing/billing-catalog";
import type {
  CheckoutProduct,
  Currency,
} from "@repo/api/domains/billing/schemas/billing";
import { useTranslation } from "@repo/intl/use-translation";
import { Badge } from "@repo/web/components/ui/badge";
import { Button } from "@repo/web/components/ui/button";
import { Input } from "@repo/web/components/ui/input";
import { Label } from "@repo/web/components/ui/label";
import { toast } from "@repo/web/components/ui/sonner";

import { useTRPC } from "~/tools/trpc/client";

const providerNames = { anthropic: "Anthropic", google: "Gemini" } as const;

/** The provider a pasted key belongs to, by its format. */
const providerOfKey = (apiKey: string) =>
  apiKey.trim().startsWith("sk-ant-") ? "anthropic" : "google";

/**
 * The own-key subscription's offer (billing spec, "Plans and AI funding"):
 * the key comes first, checked before Checkout opens, then monthly or
 * annual. A key already saved (on the courtesy plan, say) is used as it
 * is; otherwise an Anthropic or Gemini key is pasted, its provider read
 * from its format. From the credit subscription it is the switch.
 */
export function OwnKeyOffer({
  title,
  description,
  price,
  currency,
}: {
  title: string;
  description: string;
  price: (product: CheckoutProduct) => string;
  currency: Currency;
}) {
  const t = useTranslation();
  const trpc = useTRPC();
  const [apiKey, setApiKey] = useState("");
  const keys = useQuery(trpc.aiKeys.list.queryOptions({}));
  const saved = keys.data?.find(
    (key) => key.active && key.status !== "refused"
  );
  const provider = providerOfKey(apiKey);
  const checkout = useMutation(
    trpc.billing.startCheckout.mutationOptions({
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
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
        ),
    })
  );
  const ready =
    (saved !== undefined || apiKey.trim().length >= 20) && !checkout.isPending;
  const subscribe = (product: CheckoutProduct) =>
    checkout.mutate(
      saved
        ? { product, currency }
        : { product, apiKey: apiKey.trim(), provider, currency }
    );

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {/* With keys saved, their section above already says which. */}
        {!saved &&
          Object.values(providerNames).map((name) => (
            <Badge key={name} variant="outline" className="gap-1">
              <BadgeCheck className="size-3.5" />
              {t.formatMessage(
                { defaultMessage: "{provider} · certified" },
                { provider: name }
              )}
            </Badge>
          ))}
      </div>
      <p className="text-muted-foreground">
        {saved
          ? t.formatMessage({
              defaultMessage:
                "The subscription pays for the platform and keeps your keys above paying for the AI, beyond your current plan.",
            })
          : description}
      </p>
      <div className="bg-card flex flex-col gap-3 rounded-lg border p-4">
        {!saved && (
          <div className="grid gap-1.5">
            <Label htmlFor="own-key-offer">
              {t.formatMessage({
                defaultMessage: "Your Anthropic or Gemini API key",
              })}
            </Label>
            <Input
              id="own-key-offer"
              type="password"
              autoComplete="off"
              placeholder="sk-ant-… / AIza… / AQ.…"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <span className="text-muted-foreground text-xs">
              {t.formatMessage({
                defaultMessage:
                  "We check the key with its provider before payment. A key from a Console organization linked to Claude Max or Team uses that plan’s monthly API credits. You can add a key from the other provider afterwards.",
              })}
            </span>
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            className="h-auto flex-1 flex-col gap-0.5 py-2"
            disabled={!ready}
            onClick={() => subscribe("own_key_annual")}
          >
            <span className="font-semibold whitespace-nowrap">
              {t.formatMessage(
                { defaultMessage: "{price} a month" },
                {
                  price: t.formatNumber(
                    billingCatalog.prices.own_key_annual[currency] / 1200,
                    { style: "currency", currency: currency.toUpperCase() }
                  ),
                }
              )}
            </span>
            <span className="text-xs font-normal">
              {[
                t.formatMessage(
                  { defaultMessage: "Annual plan, billed {price} a year" },
                  { price: price("own_key_annual") }
                ),
                t.formatMessage({ defaultMessage: "2 months free" }),
              ].join(" · ")}
            </span>
          </Button>
          <Button
            className="h-auto flex-1 flex-col gap-0.5 py-2"
            variant="outline"
            disabled={!ready}
            onClick={() => subscribe("own_key_monthly")}
          >
            <span className="font-semibold whitespace-nowrap">
              {t.formatMessage(
                { defaultMessage: "{price} a month" },
                { price: price("own_key_monthly") }
              )}
            </span>
            <span className="text-xs font-normal">
              {t.formatMessage({ defaultMessage: "Monthly plan" })}
            </span>
          </Button>
        </div>
      </div>
    </section>
  );
}
