"use client";

import { useId, useState } from "react";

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
        <h1 className="pp-title">Antes de leer tu pasaporte</h1>
        <p className="pp-subtitle">
          Tu pasaporte tiene datos sensibles. Por eso te pedimos una autorización aparte antes de
          escanearlo.
        </p>
      </div>

      <div className="pp-consent-grid">
        <div>
          <ul className="pp-reason-list">
            <li>
              <span className="pp-reason-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                  <path d="M14 2v6h6" />
                  <path d="M8 13h8" />
                  <path d="M8 17h5" />
                </svg>
              </span>
              <div>
                <p className="pp-reason-title">Para llenar tu DS-160 sin errores de digitación</p>
                <p className="pp-reason-text">
                  Leemos tu nombre, número, nacionalidad, fechas y sexo tal como aparecen en el
                  pasaporte, y los pasamos a tu expediente.
                </p>
              </div>
            </li>
            <li>
              <span className="pp-reason-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="14" height="20" x="5" y="2" rx="2" />
                  <path d="M12 18h.01" />
                </svg>
              </span>
              <div>
                <p className="pp-reason-title">La foto se lee en tu teléfono</p>
                <p className="pp-reason-text">
                  El escaneo ocurre en tu dispositivo. La foto no se envía a ningún servidor para
                  leerla y no la guardamos, salvo que tú lo pidas.
                </p>
              </div>
            </li>
            <li>
              <span className="pp-reason-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <div>
                <p className="pp-reason-title">Tus datos quedan cifrados</p>
                <p className="pp-reason-text">
                  Guardamos solo los datos leídos, cifrados con una llave propia de tu expediente y
                  por un tiempo limitado.
                </p>
              </div>
            </li>
            <li>
              <span className="pp-reason-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </span>
              <div>
                <p className="pp-reason-title">Tú decides sobre tus datos</p>
                <p className="pp-reason-text">
                  Puedes consultarlos, corregirlos, descargarlos o borrarlos cuando quieras desde tu
                  cuenta, como indica la Ley 1581 de 2012.
                </p>
              </div>
            </li>
          </ul>
        </div>

        <aside className="pp-panel pp-consent-box" aria-labelledby="consent-box-title">
          <h2 id="consent-box-title">Tu autorización</h2>
          <p>Es voluntaria. Si prefieres no escanear, puedes escribir los datos a mano y seguir con tu solicitud.</p>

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
