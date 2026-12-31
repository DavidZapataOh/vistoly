"use client";

import Link from "next/link";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="es-CO">
      <body style={{ margin: 0, background: "#F6F8F7", color: "#0F1C1D", fontFamily: "Onest, sans-serif" }}>
        <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 20px" }}>
          <p style={{ margin: 0, fontSize: 23, fontWeight: 650 }}>Vistoly</p>
          <h1 style={{ margin: "32px 0 0", fontSize: 32, lineHeight: 1.05, fontWeight: 500 }}>Algo salió mal</h1>
          <p style={{ margin: "16px 0 0", maxWidth: "36ch", fontSize: 16, lineHeight: 1.5, color: "#5B706F" }}>
            No pudimos abrir esta pantalla. Puedes volver al inicio o empezar el diagnóstico gratis.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 32 }}>
            <Link
              href="/"
              style={{
                display: "inline-flex",
                minHeight: 48,
                alignItems: "center",
                padding: "0 20px",
                borderRadius: 6,
                background: "#0B5351",
                color: "#F6F8F7",
                textDecoration: "none",
                fontWeight: 500,
              }}
            >
              Ir al inicio
            </Link>
            <Link
              href="/escaner"
              style={{
                display: "inline-flex",
                minHeight: 48,
                alignItems: "center",
                padding: "0 20px",
                borderRadius: 6,
                border: "1px solid #0B5351",
                color: "#0B5351",
                textDecoration: "none",
                fontWeight: 500,
              }}
            >
              Diagnóstico gratis
            </Link>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: 48,
                padding: "0 20px",
                borderRadius: 6,
                border: "1px solid #D5DEDC",
                background: "transparent",
                color: "#0F1C1D",
                fontSize: 16,
              }}
            >
              Reintentar
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
