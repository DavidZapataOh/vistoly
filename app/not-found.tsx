import Link from "next/link";
import { VkIcon } from "@/components/app/visual-kit";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center px-5">
      <span className="vk-state-mark">
        <VkIcon name="search" size={28} />
      </span>
      <h1 className="mt-4 text-[32px] leading-[1.05] tracking-[-0.03em]">No encontramos esta página</h1>
      <p className="mt-3 text-[16px] text-tinta-2">Puedes volver al inicio o al diagnóstico.</p>
      <div className="mt-6 flex flex-col gap-3">
        <Link
          href="/"
          className="inline-flex min-h-[52px] items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel"
        >
          Ir al inicio
        </Link>
        <Link href="/escaner" className="inline-flex min-h-[48px] items-center justify-center text-[15px] font-medium text-petroleo underline">
          Ir al diagnóstico
        </Link>
      </div>
    </main>
  );
}
