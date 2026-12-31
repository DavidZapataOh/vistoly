"use client";

import { StatusPage } from "@/components/app/status-page";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <>
      <StatusPage title="Algo salió mal" detail="No pudimos abrir esta pantalla. Puedes volver al inicio o empezar el diagnóstico gratis." />
      <div className="mx-auto -mt-4 w-full max-w-[720px] px-5 pb-12">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-linea px-5 text-[16px] font-medium text-tinta"
        >
          Reintentar
        </button>
      </div>
    </>
  );
}
