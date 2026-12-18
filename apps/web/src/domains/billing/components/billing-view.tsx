"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarSync, Coins, ExternalLink, ReceiptText } from "lucide-react";
import Link from "next/link";

import { billingCatalog } from "@repo/api/domains/billing/billing-catalog";
import {
  type CheckoutProduct,
  type Currency,
  isLiveSubscription,
} from "@repo/api/domains/billing/schemas/billing";
import { creditSettings } from "@repo/api/domains/credits/credit-pricing";
import { useTranslation } from "@repo/intl/use-translation";
import { Badge } from "@repo/web/components/ui/badge";
import { Button } from "@repo/web/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@repo/web/components/ui/dialog";
import { Skeleton } from "@repo/web/components/ui/skeleton";
import { toast } from "@repo/web/components/ui/sonner";
import { cn } from "@repo/web/lib/utils";

import { FinishWithCredits } from "~/domains/credits/components/finish-with-credits";
import { FinishWithOtherKey } from "~/domains/credits/components/finish-with-other-key";
import { useCredits } from "~/domains/credits/hooks/use-credits";
import { useTRPC } from "~/tools/trpc/client";

import { CurrencySwitcher } from "./currency-switcher";
import { OwnKeyOffer } from "./own-key-offer";
import { OwnKeySection } from "./own-key-section";

/**
 * Plan and credits (billing spec): the credit and own-key subscriptions
 * and credit packs through Stripe Checkout, the switches between plans
 * ("Switching plans"), the Customer Portal for card, invoices and
 * cancelling, and what the credits buy. Prices show in reais for the
 * Brazilian interface and in dollars otherwise; Checkout charges by the
 * customer's country.
 */
/**
 * `currency` is the one the user chose for prices (billing spec,
 * "Currencies"), read from its cookie by the page.
 */
export function BillingView({ currency }: { currency: Currency }) {
  const t = useTranslation();
  const trpc = useTRPC();
  const credits = useCredits();
  const status = useQuery(trpc.billing.status.queryOptions({}));
  const onError = (error: { message: string }) => toast.error(error.message);
  const redirect = ({ url }: { url: string }) => {
    window.location.assign(url);
  };
  const checkout = useMutation(
    trpc.billing.startCheckout.mutationOptions({ onSuccess: redirect, onError })
  );
  const portal = useMutation(
    trpc.billing.portal.mutationOptions({ onSuccess: redirect, onError })
  );
  const changeInterval = useMutation(
    trpc.billing.changeInterval.mutationOptions({
      onSuccess: redirect,
      onError,
    })
  );
  const queryClient = useQueryClient();
  const switchToCredits = useMutation(
    trpc.billing.switchToCredits.mutationOptions({
      onSuccess: async ({ applied }) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.billing.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.credits.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.aiKeys.pathKey() }),
        ]);
        if (applied) {
          toast.success(
            t.formatMessage({
              defaultMessage: "You’re on the credit subscription now.",
            })
          );
        } else {
          toast.error(
            t.formatMessage({
              defaultMessage:
                "The payment didn’t go through, so your plan stays as it was. Update your card in Manage payments and try again.",
            })
          );
        }
      },
      onError,
    })
  );

  const price = (product: CheckoutProduct) =>
    t.formatNumber(billingCatalog.prices[product][currency] / 100, {
      style: "currency",
      currency: currency.toUpperCase(),
    });
  const subscription = status.data?.subscription;
  const subscribed = !!subscription && isLiveSubscription(subscription.status);
  const live = subscribed ? subscription : null;
  // A courtesy grant already is a subscription without payment (billing
  // spec, "Courtesy plan"): none is offered while it lasts; packs are.
  const onCourtesy = credits.data?.plan === "courtesy";
  const plan = live?.plan ?? null;
  const annual = subscription?.interval === "year";
  const busy =
    checkout.isPending ||
    portal.isPending ||
    changeInterval.isPending ||
    switchToCredits.isPending;
  const buy = (product: CheckoutProduct) =>
    checkout.mutate({ product, currency });
  const date = (value: Date) => t.formatDate(value, { dateStyle: "medium" });
  const carryoverEndsAt = status.data?.carryoverEndsAt;

  // Until the plan and the balance are known, the page keeps its shape:
  // which offers show depends on them.
  if (status.isPending || !credits.data) {
    return (
      <div className="w-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6 text-sm">
          <h1 className="text-[28px] leading-tight font-semibold">
            {t.formatMessage({ defaultMessage: "Plan and credits" })}
          </h1>
          <BillingSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[28px] leading-tight font-semibold">
            {t.formatMessage({ defaultMessage: "Plan and credits" })}
          </h1>
          <CurrencySwitcher currency={currency} />
        </div>
        <section className="bg-card flex flex-col gap-2 rounded-lg border p-5">
          <div className="flex items-center gap-2">
            <h2 className="text-muted-foreground font-sans text-[11.5px] font-semibold tracking-[0.07em] uppercase">
              {t.formatMessage({ defaultMessage: "Your plan" })}
            </h2>
            {credits.data && (
              <Badge variant="secondary">
                {
                  {
                    free: t.formatMessage({ defaultMessage: "Free" }),
                    subscription: t.formatMessage({
                      defaultMessage: "Credit subscription",
                    }),
                    own_key: t.formatMessage({
                      defaultMessage: "Own-key subscription",
                    }),
                    courtesy: t.formatMessage({ defaultMessage: "Courtesy" }),
                  }[credits.data.plan]
                }
              </Badge>
            )}
          </div>
          {credits.data && (
            <p className="flex items-baseline gap-2">
              <Coins className="text-brand-accent size-5 self-center" />
              <span className="font-display text-4xl leading-none font-semibold tabular-nums">
                {t.formatNumber(credits.data.available)}
              </span>
              <span className="text-base">
                {t.formatMessage(
                  {
                    defaultMessage:
                      "{credits, plural, one {credit} other {credits}}",
                  },
                  { credits: credits.data.available }
                )}
              </span>
            </p>
          )}
          {subscription && subscribed && (
            <p className="text-muted-foreground">
              {subscription.status === "past_due"
                ? plan === "own_key"
                  ? t.formatMessage({
                      defaultMessage:
                        "Your last payment failed. Update your card to keep your subscription.",
                    })
                  : t.formatMessage({
                      defaultMessage:
                        "Your last payment failed. Update your card to keep receiving monthly credits.",
                    })
                : subscription.cancelAtPeriodEnd
                  ? plan === "own_key"
                    ? t.formatMessage(
                        {
                          defaultMessage:
                            "Cancelled: it ends on {date}, and your key keeps working until then. You can remove your key now.",
                        },
                        { date: date(subscription.currentPeriodEnd) }
                      )
                    : t.formatMessage(
                        {
                          defaultMessage:
                            "Cancelled: it ends on {date}, and you keep this month’s credits until then.",
                        },
                        { date: date(subscription.currentPeriodEnd) }
                      )
                  : subscription.scheduledInterval === "month"
                    ? t.formatMessage(
                        {
                          defaultMessage:
                            "Billed yearly until {date}, then monthly from that day.",
                        },
                        { date: date(subscription.currentPeriodEnd) }
                      )
                    : annual
                      ? t.formatMessage(
                          {
                            defaultMessage: "Billed yearly. Renews on {date}.",
                          },
                          { date: date(subscription.currentPeriodEnd) }
                        )
                      : t.formatMessage(
                          {
                            defaultMessage: "Billed monthly. Renews on {date}.",
                          },
                          { date: date(subscription.currentPeriodEnd) }
                        )}
            </p>
          )}
          {plan === "own_key" && carryoverEndsAt && (
            <p className="text-muted-foreground">
              {t.formatMessage(
                {
                  defaultMessage:
                    "Your previous credit subscription was already paid until {date}: its monthly credits keep coming until then, and they’re spent before your key.",
                },
                { date: date(carryoverEndsAt) }
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {subscribed &&
              !subscription.cancelAtPeriodEnd &&
              !subscription.scheduledInterval && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => changeInterval.mutate({})}
                >
                  <CalendarSync />
                  {annual
                    ? t.formatMessage({
                        defaultMessage: "Switch to monthly billing",
                      })
                    : t.formatMessage({
                        defaultMessage: "Switch to annual billing",
                      })}
                </Button>
              )}
            {status.data?.hasCustomer && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => portal.mutate({})}
              >
                <ExternalLink />
                {t.formatMessage({
                  defaultMessage: "Manage payments and cancel",
                })}
              </Button>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/billing/usage">
                <ReceiptText />
                {t.formatMessage({ defaultMessage: "Usage statement" })}
              </Link>
            </Button>
          </div>
        </section>

        <FinishWithOtherKey />
        <FinishWithCredits />

        {(plan === "own_key" || credits.data?.plan === "courtesy") && (
          <OwnKeySection
            canRemove={
              plan === "own_key" ? !!subscription?.cancelAtPeriodEnd : true
            }
          />
        )}

        {!subscribed && !onCourtesy && (
          <OwnKeyOffer
            title={t.formatMessage({ defaultMessage: "Own-key subscription" })}
            description={t.formatMessage(
              {
                defaultMessage:
                  "Your own key (Anthropic or Gemini) pays for the AI, and the subscription pays for the platform. It keeps the {credits, number} monthly credits for fit checks, for when your key can’t pay.",
              },
              { credits: creditSettings.monthlyFreeCredits }
            )}
            price={price}
            currency={currency}
          />
        )}

        {!subscribed && !onCourtesy && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">
              {t.formatMessage({ defaultMessage: "Credit subscription" })}
            </h2>
            <p className="text-muted-foreground">
              {t.formatMessage(
                {
                  defaultMessage:
                    "{credits, number} credits every month for applying regularly: the full career interview, fit checks, resumes and cover letters. Monthly credits don’t roll over.",
                },
                { credits: creditSettings.subscriptionMonthlyCredits }
              )}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Offer
                title={t.formatMessage({ defaultMessage: "Monthly" })}
                amount={price("subscription_monthly")}
                period={t.formatMessage({ defaultMessage: "a month" })}
                action={t.formatMessage({ defaultMessage: "Subscribe" })}
                disabled={busy}
                onClick={() => buy("subscription_monthly")}
              />
              <Offer
                title={t.formatMessage({ defaultMessage: "Annual" })}
                amount={t.formatNumber(
                  billingCatalog.prices.subscription_annual[currency] / 1200,
                  { style: "currency", currency: currency.toUpperCase() }
                )}
                period={t.formatMessage({ defaultMessage: "a month" })}
                note={t.formatMessage(
                  { defaultMessage: "Billed {price} a year" },
                  { price: price("subscription_annual") }
                )}
                badge={t.formatMessage({ defaultMessage: "2 months free" })}
                action={t.formatMessage({ defaultMessage: "Subscribe" })}
                disabled={busy}
                onClick={() => buy("subscription_annual")}
              />
            </div>
          </section>
        )}

        {live?.plan === "credits" && !live.cancelAtPeriodEnd && (
          <OwnKeyOffer
            title={t.formatMessage({
              defaultMessage: "Switch to the own-key subscription",
            })}
            description={
              annual
                ? t.formatMessage(
                    {
                      defaultMessage:
                        "Your own key (Anthropic or Gemini) pays for the AI from now on. Nothing is refunded and nothing is lost: your year was paid until {date}, so this month’s credits stay and each month left still brings {credits, number} credits until then, spent before your key.",
                    },
                    {
                      date: date(live.currentPeriodEnd),
                      credits: creditSettings.subscriptionMonthlyCredits,
                    }
                  )
                : t.formatMessage(
                    {
                      defaultMessage:
                        "Your own key (Anthropic or Gemini) pays for the AI from now on. Nothing is refunded and nothing is lost: this month’s credits stay until {date}, spent before your key.",
                    },
                    { date: date(live.currentPeriodEnd) }
                  )
            }
            price={price}
            currency={currency}
          />
        )}

        {live?.plan === "own_key" && !live.cancelAtPeriodEnd && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">
              {t.formatMessage({
                defaultMessage: "Switch to the credit subscription",
              })}
            </h2>
            <p className="text-muted-foreground">
              {t.formatMessage(
                {
                  defaultMessage:
                    "{credits, number} credits every month instead of your key, for {price}. It starts today: what’s left of your current period is discounted on the first invoice, and your key is deleted.",
                },
                {
                  credits: creditSettings.subscriptionMonthlyCredits,
                  price: annual
                    ? t.formatMessage(
                        { defaultMessage: "{price} a year" },
                        { price: price("subscription_annual") }
                      )
                    : t.formatMessage(
                        { defaultMessage: "{price} a month" },
                        { price: price("subscription_monthly") }
                      ),
                }
              )}
            </p>
            <Dialog>
              <DialogTrigger asChild>
                <Button className="self-start" disabled={busy}>
                  {t.formatMessage({ defaultMessage: "Switch to credits" })}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {t.formatMessage({
                      defaultMessage: "Switch to the credit subscription?",
                    })}
                  </DialogTitle>
                  <DialogDescription>
                    {t.formatMessage({
                      defaultMessage:
                        "Your card is charged now, minus what’s left of your current period. Your key is deleted, and the month’s credits arrive once the payment goes through.",
                    })}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">
                      {t.formatMessage({ defaultMessage: "Keep my key" })}
                    </Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button
                      disabled={busy}
                      onClick={() => switchToCredits.mutate({})}
                    >
                      {t.formatMessage({ defaultMessage: "Switch and pay" })}
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">
            {t.formatMessage({ defaultMessage: "Credit pack" })}
          </h2>
          <p className="text-muted-foreground">
            {t.formatMessage(
              {
                defaultMessage:
                  "{credits, number} credits with no subscription, valid for {months, number} months. Pack credits cost more than the subscription’s.",
              },
              {
                credits: creditSettings.packCredits,
                months: creditSettings.packValidityMonths,
              }
            )}
          </p>
          <Offer
            title={t.formatMessage(
              { defaultMessage: "{credits, number} credits" },
              { credits: creditSettings.packCredits }
            )}
            amount={price("pack")}
            period={t.formatMessage({ defaultMessage: "once" })}
            action={t.formatMessage({ defaultMessage: "Buy" })}
            disabled={busy}
            onClick={() => buy("pack")}
          />
        </section>
      </div>
    </div>
  );
}

/** The page's sections in outline: the plan card, two offers, the pack. */
function BillingSkeleton() {
  return (
    <>
      <section className="bg-card flex flex-col gap-3 rounded-lg border p-5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-8 w-36" />
      </section>
      <section className="flex flex-col gap-2">
        <Skeleton className="h-6 w-52" />
        <Skeleton className="h-4 w-full" />
        <div className="grid gap-2 sm:grid-cols-2">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="bg-card flex flex-col gap-3 rounded-lg border p-5"
            >
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </section>
    </>
  );
}

/**
 * One offer: its price set large and the button under it. The recommended
 * one wears the brand's orange (ADR 0012) and its badge.
 */
function Offer({
  title,
  amount,
  period,
  note,
  badge,
  action,
  disabled,
  onClick,
}: {
  title: string;
  amount: string;
  period: string;
  // Under the amount: how it is billed.
  note?: string;
  badge?: string;
  action: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <div
      className={cn(
        "bg-card flex flex-col gap-3 rounded-lg border p-5",
        badge && "border-brand-accent"
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-medium">{title}</span>
        {badge && (
          <span className="bg-brand-accent-soft text-brand-accent-text rounded-sm px-2 py-0.5 text-xs font-semibold">
            {badge}
          </span>
        )}
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="font-display text-3xl leading-none font-semibold tabular-nums">
          {amount}
        </span>
        <span className="text-muted-foreground whitespace-nowrap">
          {period}
        </span>
      </span>
      {note && <span className="-mt-1.5 text-sm font-medium">{note}</span>}
      <Button className="w-full" disabled={disabled} onClick={onClick}>
        {action}
      </Button>
    </div>
  );
}
