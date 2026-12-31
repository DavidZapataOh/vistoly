import type { Metadata } from "next";
import { InviteAcceptApp } from "@/components/app/invite-accept-app";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Invitación al grupo · Vistoly",
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await redirectUnlessPermanentAccount(`/grupo/invitacion/${token}`);
  return <InviteAcceptApp token={token} />;
}
