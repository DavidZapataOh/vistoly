import type { Metadata } from "next";
import { InviteAcceptApp } from "@/components/app/invite-accept-app";

export const metadata: Metadata = {
  title: "Invitación al grupo · Vistoly",
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteAcceptApp token={token} />;
}
