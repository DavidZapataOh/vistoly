import Link from "next/link";
import { Encaje } from "@/components/marketing/shared";

export function StatusPage({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <main className="min-h-dvh bg-papel text-tinta">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center px-5">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Vistoly, inicio">
            <Encaje size={28} />
            <span className="display text-[23px] tracking-[-0.02em]">Vistoly</span>
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[720px] px-5 py-12">
        <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">{title}</h1>
        <p className="mt-4 max-w-[36ch] text-[16px] leading-relaxed text-tinta-2">{detail}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/"
            className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-petroleo px-5 text-[16px] font-medium text-papel"
          >
            Ir al inicio
          </Link>
          <Link
            href="/escaner"
            className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-petroleo px-5 text-[16px] font-medium text-petroleo"
          >
            Diagnóstico gratis
          </Link>
        </div>
      </div>
    </main>
  );
}
