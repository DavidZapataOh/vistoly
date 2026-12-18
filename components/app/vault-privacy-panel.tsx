"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type VaultStatus = {
  sensitiveConsent: boolean;
  keepVault: boolean;
  documents: { kind: string; expiresAt: string | null }[];
};

const KIND_LABEL: Record<string, string> = {
  passport_fields: "Datos del pasaporte",
  mrz: "Líneas de códigos del pasaporte",
  passport_image: "Imagen cifrada del pasaporte",
  ais_credential: "Credencial de cita",
};

function formatDate(value: string | null): string {
  if (!value) return "Sin fecha de vencimiento";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin fecha de vencimiento";
  return date.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
}

export function VaultPrivacyPanel() {
  const router = useRouter();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [keepVault, setKeepVault] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/vault/status")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as VaultStatus;
        setStatus(data);
        setKeepVault(data.keepVault);
      })
      .catch(() => undefined);
  }, []);

  async function toggleKeep(next: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/vault/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepVault: next }),
      });
      if (!response.ok) {
        setMessage("No pudimos guardar esa preferencia.");
        return;
      }
      setKeepVault(next);
    } finally {
      setBusy(false);
    }
  }

  async function downloadExport() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/vault/export");
      if (!response.ok) {
        setMessage("No pudimos preparar la descarga.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "vistoly-datos.json";
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/vault/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setMessage(data.error ?? "No pudimos eliminar la cuenta.");
        return;
      }
      router.push("/");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 border-t border-linea pt-8" aria-labelledby="privacidad-cuenta">
      <h2 id="privacidad-cuenta" className="text-[24px] tracking-[-0.03em]">
        Privacidad y bóveda
      </h2>
      <p className="mt-2 max-w-[46ch] text-[16px] leading-relaxed text-tinta-2">
        Aquí ves qué guardamos, hasta cuándo, y puedes descargar o borrar tus datos cuando quieras.
      </p>

      <div className="mt-6 rounded-[20px] border border-linea bg-blanco p-5">
        <p className="text-[13px] font-medium uppercase tracking-[0.04em] text-tinta-3" style={{ fontFamily: "var(--font-mono)" }}>
          Documentos guardados
        </p>
        {status?.documents.length ? (
          <ul className="mt-3 space-y-3">
            {status.documents.map((doc, index) => (
              <li key={`${doc.kind}-${index}`} className="flex items-baseline justify-between gap-4 text-[15px]">
                <span>{KIND_LABEL[doc.kind] ?? doc.kind}</span>
                <span className="text-tinta-2" style={{ fontFamily: "var(--font-mono)", fontSize: 13 }}>
                  {formatDate(doc.expiresAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[15px] text-tinta-2">Todavía no hay documentos en tu bóveda.</p>
        )}
        <p className="mt-4 text-[14px] text-tinta-2">
          Autorización de datos sensibles: {status?.sensitiveConsent ? "vigente" : "no vigente"}.
        </p>
      </div>

      <label className="mt-5 flex items-start gap-3 text-[15px]">
        <input
          type="checkbox"
          checked={keepVault}
          disabled={busy}
          onChange={(event) => void toggleKeep(event.target.checked)}
          className="mt-1"
        />
        <span>Conservar la bóveda más allá de 180 días sin actividad.</span>
      </label>

      <button
        type="button"
        className="mt-6 inline-flex h-12 items-center rounded-full bg-petroleo px-5 text-[15px] font-semibold text-blanco"
        onClick={() => void downloadExport()}
        disabled={busy}
      >
        Descargar mis datos
      </button>

      <div className="mt-10 rounded-[20px] border border-linea bg-papel p-5">
        <h3 className="text-[20px] tracking-[-0.02em]">Eliminar mi cuenta</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-tinta-2">
          Al eliminar tu cuenta borramos la llave que descifra tu bóveda, quitamos las imágenes
          cifradas y dejamos ilegible el contenido. El registro de autorizaciones se conserva porque
          la ley pide esa prueba. Esta acción no se puede deshacer.
        </p>
        <label className="mt-4 block text-[14px] font-medium text-tinta-2" htmlFor="delete-confirm">
          Escribe ELIMINAR MI CUENTA para confirmar
        </label>
        <input
          id="delete-confirm"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          className="mt-2 w-full rounded-[14px] border border-linea px-3 py-3 text-[16px]"
          autoComplete="off"
        />
        <button
          type="button"
          className="mt-4 inline-flex h-12 items-center rounded-full border border-linea px-5 text-[15px] font-semibold text-riesgo"
          onClick={() => void deleteAccount()}
          disabled={busy || confirmation !== "ELIMINAR MI CUENTA"}
        >
          Eliminar mi cuenta
        </button>
      </div>

      {message ? (
        <p className="mt-4 text-[14px] text-alerta" role="alert">
          {message}
        </p>
      ) : null}
    </section>
  );
}
