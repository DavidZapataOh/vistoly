"use client";

import Link from "next/link";
import { useId, useState } from "react";
import "@/app/scanner.css";

export type ConsentSensitiveProps = {
  onAuthorize: () => void | Promise<void>;
  onManualEntry: () => void;
  busy?: boolean;
  error?: string | null;
};

export function ConsentSensitive({
  onAuthorize,
  onManualEntry,
  busy = false,
  error = null,
}: ConsentSensitiveProps) {
  const checkboxId = useId();
  const [accepted, setAccepted] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function authorize() {
    if (!accepted) {
      setLocalError("Marca la autorización de datos sensibles para escanear el pasaporte.");
      return;
    }
    setLocalError(null);
    await onAuthorize();
  }

  return (
    <section className="scan-shell">
      <div className="scan-wrap" style={{ maxWidth: 640, margin: "0 auto", padding: "32px 20px 56px" }}>
        <p className="scan-step-badge">Pasaporte · Ley 1581</p>
        <h1
          className="scan-cta-title"
          style={{ fontSize: 32, marginTop: 12, letterSpacing: "-0.03em" }}
        >
          Autorización aparte para tu pasaporte
        </h1>
        <p className="scan-cta-desc" style={{ fontSize: 16, marginTop: 12 }}>
          El número, las fechas y la imagen del pasaporte son datos sensibles. Los pedimos solo para
          completar tu DS-160 con los mismos valores que leerá el consulado. Esta autorización es
          distinta de la de tus respuestas del diagnóstico.
        </p>
        <ul className="scan-cta-list" style={{ marginTop: 20 }}>
          <li>Ciframos cada campo con una llave propia tuya. Sin esa llave el contenido no se puede leer.</li>
          <li>La imagen, si decides conservarla, queda en un depósito privado y con fecha de vencimiento.</li>
          <li>
            Si no autorizas, puedes escribir los datos a mano y seguir. Rechazar esta autorización no
            bloquea la compra.
          </li>
          <li>La tasa consular de USD 185 se paga aparte, directo a la Embajada. Vistoly no la cobra.</li>
        </ul>

        <div
          className="scan-duration-panel"
          style={{ marginTop: 8, display: "flex", gap: 12, alignItems: "flex-start" }}
        >
          <input
            id={checkboxId}
            name="datos_sensibles"
            type="checkbox"
            checked={accepted}
            onChange={(event) => {
              setAccepted(event.target.checked);
              if (event.target.checked) setLocalError(null);
            }}
            className="mt-1 size-5 shrink-0"
            style={{ width: 20, height: 20, marginTop: 4, accentColor: "#0B5351" }}
          />
          <label htmlFor={checkboxId} style={{ fontSize: 15, lineHeight: 1.45, color: "#0F1C1D" }}>
            Autorizo de manera previa, expresa e informada el tratamiento de los datos sensibles de
            mi pasaporte, según la{" "}
            <Link
              href="/privacidad"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#0B5351", fontWeight: 600 }}
            >
              Política de privacidad
            </Link>
            . Puedo revocar esta autorización cuando quiera.
          </label>
        </div>

        {localError || error ? (
          <p role="alert" style={{ marginTop: 12, color: "#9A5800", fontSize: 14 }}>
            {localError ?? error}
          </p>
        ) : null}

        <div className="scan-cta-stack" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="scan-btn-primary"
            onClick={() => void authorize()}
            disabled={busy || !accepted}
          >
            Autorizar y continuar
          </button>
          <button
            type="button"
            className="scan-btn-secondary"
            onClick={onManualEntry}
            disabled={busy}
          >
            Escribir los datos a mano
          </button>
        </div>
      </div>
    </section>
  );
}
