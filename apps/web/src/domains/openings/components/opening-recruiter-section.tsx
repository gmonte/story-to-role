"use client";

import { useState } from "react";

import { useMutation } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";

import type { OpeningDetail } from "@repo/api/domains/openings/schemas/opening-view";
import { useTranslation } from "@repo/intl/use-translation";
import { Input } from "@repo/web/components/ui/input";
import { toast } from "@repo/web/components/ui/sonner";

import {
  EditActions,
  Empty,
  GearButton,
  Section,
} from "~/domains/applications/components/application-section";
import { useTRPC } from "~/tools/trpc/client";

import { useRefreshOpenings } from "../hooks/use-opening";

/**
 * The recruiter the user talks to, a section of the application column: a
 * name, a profile link or both.
 */
export function OpeningRecruiterSection({
  openingId,
  opening,
}: {
  openingId: string;
  opening: OpeningDetail;
}) {
  const t = useTranslation();
  const trpc = useTRPC();
  const refresh = useRefreshOpenings();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const save = useMutation(
    trpc.openings.updateRecruiter.mutationOptions({
      onSuccess: async () => {
        await refresh();
        setEditing(false);
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const { recruiterName, recruiterUrl } = opening;

  return (
    <Section
      label={t.formatMessage({ defaultMessage: "Recruiter" })}
      action={
        !editing && (
          <GearButton
            label={t.formatMessage({ defaultMessage: "Edit the recruiter" })}
            onClick={() => {
              setName(recruiterName ?? "");
              setLink(recruiterUrl ?? "");
              setEditing(true);
            }}
          />
        )
      }
    >
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({
              openingId,
              recruiterName: name.trim() || null,
              recruiterUrl: link.trim() || null,
            });
          }}
        >
          <Input
            autoFocus
            value={name}
            maxLength={200}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.formatMessage({ defaultMessage: "Name" })}
            aria-label={t.formatMessage({
              defaultMessage: "The recruiter's name",
            })}
            className="h-8 text-sm"
          />
          <Input
            type="url"
            value={link}
            maxLength={2000}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://"
            aria-label={t.formatMessage({
              defaultMessage: "Link to the recruiter's profile",
            })}
            className="h-8 text-sm"
          />
          <EditActions
            pending={save.isPending}
            onCancel={() => setEditing(false)}
          />
        </form>
      ) : recruiterUrl ? (
        <a
          href={recruiterUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="hover:text-foreground inline-flex min-w-0 items-center gap-1 text-sm underline-offset-4 hover:underline"
        >
          <ExternalLink className="size-3.5 shrink-0" />
          <span className="truncate">
            {recruiterName ?? hostOf(recruiterUrl)}
          </span>
        </a>
      ) : recruiterName ? (
        <span className="truncate text-sm">{recruiterName}</span>
      ) : (
        <Empty>{t.formatMessage({ defaultMessage: "None yet" })}</Empty>
      )}
    </Section>
  );
}

/** “linkedin.com” for a link, or the link when it can't be read. */
function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
