"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { IconRow, VkIcon } from "@/components/app/visual-kit";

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
      setLocalError("Marca la casilla para continuar con el escaneo.");
      return;
    }
    setLocalError(null);
    await onAuthorize();
  }

  return (
    <div className="pp-wrap-wide">
      <div className="page-head">
        <span className="vk-state-mark">
          <VkIcon name="shield" size={28} />
        </span>
        <h1 className="pp-title">Antes de leer tu pasaporte</h1>
      </div>

      <div className="pp-consent-grid">
        <div>
          <ul className="vk-icon-list">
            <IconRow icon="passport" title="Nombre, número y fechas" detail="Pasan al DS-160 tal como están en el pasaporte." />
            <IconRow icon="phone" title="La foto se lee aquí" detail="No se envía para leerla, salvo que tú lo pidas." />
            <IconRow icon="lock" title="Datos cifrados" detail="Solo los datos leídos, por un tiempo limitado." />
            <IconRow icon="shield" title="Tú decides" detail="Consultar, corregir o borrar. Ley 1581 de 2012." />
          </ul>
          <p className="pp-legal">
            <Link href="/privacidad">Política de privacidad</Link>
          </p>
        </div>

        <aside className="pp-panel pp-consent-box" aria-labelledby="consent-box-title">
          <h2 id="consent-box-title">Tu autorización</h2>
          <p>Es voluntaria. También puedes escribir los datos a mano.</p>

          <label className="pp-check-row" htmlFor={checkboxId}>
            <input
              id={checkboxId}
              name="datos_sensibles"
              type="checkbox"
              checked={accepted}
              onChange={(event) => {
                setAccepted(event.target.checked);
                if (event.target.checked) setLocalError(null);
              }}
            />
            <span className="pp-check-text">
              Autorizo a Vistoly a tratar los datos sensibles de mi pasaporte para preparar mi DS-160.
            </span>
          </label>

          <button
            type="button"
            className="pp-btn-primary"
            onClick={() => void authorize()}
            disabled={busy || !accepted}
          >
            Autorizo y escaneo mi pasaporte
          </button>
          <p className="pp-hint">
            {accepted
              ? "Tu autorización quedará registrada al continuar."
              : "Marca la casilla para continuar con el escaneo."}
          </p>

          {localError || error ? (
            <p className="pp-error" role="alert">
              {localError ?? error}
            </p>
          ) : null}

          <div className="pp-consent-alt">
            <p>¿Prefieres no usar la cámara?</p>
            <button type="button" className="pp-link-btn" onClick={onManualEntry} disabled={busy}>
              Escribir los datos a mano
            </button>
          </div>

          <p className="pp-legal">
            Esta autorización es distinta de la que aceptaste al crear tu cuenta. Guardamos la fecha,
            la versión del texto y tu decisión.
          </p>
        </aside>
      </div>
    </div>
  );
}
