import { auth } from "@clerk/nextjs/server";

import { getTranslation } from "@repo/intl/get-translation";

import { AdminView } from "~/domains/credits/components/admin-view";
import { AiProviderSettings } from "~/domains/credits/components/ai-provider-settings";
import { WorkspacePage } from "~/domains/workspace/components/workspace-page";
import { getLocaleFromNextCookies } from "~/tools/intl/utils/get-locale-from-next-cookies";

export default async function AdminProvidersPage() {
  await auth.protect();
  const t = await getTranslation(await getLocaleFromNextCookies());

  return (
    <WorkspacePage
      title={t.formatMessage({ defaultMessage: "Admin" })}
      chat={
        <AdminView>
          <AiProviderSettings />
        </AdminView>
      }
    />
  );
}
