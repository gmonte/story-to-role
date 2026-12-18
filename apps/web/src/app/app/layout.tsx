import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";

import { coverLetterFlag } from "@repo/api/tools/flags";
import { SidebarProvider } from "@repo/web/components/ui/sidebar";

import { AccountPreparing } from "~/domains/workspace/components/account-preparing";
import { AppSidebar } from "~/domains/workspace/components/app-sidebar";
import { FeaturesProvider } from "~/domains/workspace/components/features-provider";
import { caller } from "~/tools/trpc/server";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Each page checks the session itself (Clerk: resource-based auth).
  await auth.protect();
  // A fresh sign-up lands here before the Clerk webhook creates the local
  // user, so every page would fail with "User not found" for a moment.
  const { ready } = await caller.users.accountReady({});
  if (!ready) return <AccountPreparing />;

  // shadcn's sidebar remembers whether it was collapsed in this cookie.
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <FeaturesProvider features={{ coverLetter: await coverLetterFlag() }}>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar />
        {children}
      </SidebarProvider>
    </FeaturesProvider>
  );
}
