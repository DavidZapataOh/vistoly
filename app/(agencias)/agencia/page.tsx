import type { Metadata } from "next";
import { AgencyPortal } from "@/components/agencias/agency-portal";
import { Logo } from "@/components/marketing/shared";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Portal de agencias · Vistoly",
};

export default function AgenciaPage() {
  return (
    <>
      <header className="border-b border-linea bg-papel">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between px-5">
          <Logo />
          <Link href="/expediente" className="inline-flex min-h-[48px] items-center text-[14px] font-medium text-petroleo underline underline-offset-4">
            Expediente
          </Link>
        </div>
      </header>
      <AgencyPortal />
    </>
  );
}
