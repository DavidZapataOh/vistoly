"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConsentSensitive } from "@/components/app/consent-sensitive";
import { PassportScanner } from "@/components/app/passport-scanner";
import { VkIcon } from "@/components/app/visual-kit";
import { Encaje } from "@/components/marketing/shared";
import COUNTRIES from "@/lib/geo/countries.json";
import { isCountryCode, type Td3Fields } from "@/lib/mrz/parse";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import type { CollectedFields } from "@/lib/mrz/collect";
import { createMrzReader, type MrzReader } from "@/lib/mrz/ocr";
import "@/app/(app)/pasaporte/pasaporte.css";

type Step = "consent" | "scan" | "review" | "manual" | "saved";

type PassportForm = {
  surnames: string;
  givenNames: string;
  passportNumber: string;
  nationality: string;
  birthDate: string;
  expiryDate: string;
  sex: string;
};

const EMPTY_FORM: PassportForm = {
  surnames: "",
  givenNames: "",
  passportNumber: "",
  nationality: "COL",
  birthDate: "",
  expiryDate: "",
  sex: "",
};

const MONTHS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

function displayNationality(value: string): string {
  if (value === "COL") return "Colombiana";
  return COUNTRIES.find(([code]) => code === value)?.[1] ?? value;
}

function displayDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const day = iso.slice(8, 10);
  const month = MONTHS[Number(iso.slice(5, 7)) - 1] ?? iso.slice(5, 7);
  return `${day} ${month} ${iso.slice(0, 4)}`;
}

function sexLabel(value: string): string {
  if (value === "F") return "Femenino";
  if (value === "M") return "Masculino";
  return value;
}

function fieldsFromMrz(fields: Td3Fields): PassportForm {
  return {
    surnames: fields.surnames,
    givenNames: fields.givenNames,
    passportNumber: fields.passportNumber,
    // A code that no country uses was misread, so the traveler picks it.
    nationality: isCountryCode(fields.nationality) ? fields.nationality : "",
    birthDate: fields.birthDate,
    expiryDate: fields.expiryDate,
    // The code may carry X or a blank; the DS-160 needs M or F, so the traveler picks it.
    sex: fields.sex === "X" ? "" : fields.sex,
  };
}

function CountrySelect({
  id,
  className,
  label,
  value,
  onChange,
}: {
  id?: string;
  className?: string;
  label?: string;
  value: string;
  onChange: (code: string) => void;
}) {
  return (
    <select id={id} className={className} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="" disabled>
        Elige un país
      </option>
      {COUNTRIES.map(([code, name]) => (
        <option key={code} value={code}>
          {name}
        </option>
      ))}
    </select>
  );
}

function canvasToJpeg(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/jpeg", 0.86);
}

export function PassportApp() {
  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const readerRef = useRef<Promise<MrzReader> | null>(null);

  const [step, setStep] = useState<Step>("consent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PassportForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<keyof PassportForm | null>(null);
  const [checksPassed, setChecksPassed] = useState(false);
  const [keepImage, setKeepImage] = useState(false);
  const [source, setSource] = useState<"mrz" | "manual" | "vision">("mrz");
  const [visionAvailable, setVisionAvailable] = useState(false);
  const [consented, setConsented] = useState(false);

  const getReader = useCallback(() => {
    readerRef.current ??= createMrzReader().catch((error: unknown) => {
      readerRef.current = null;
      throw error;
    });
    return readerRef.current;
  }, []);

  // The reader weighs 3 MB. It loads while the traveler reads this screen, and only the program is downloaded here.
  useEffect(() => {
    void getReader().catch(() => undefined);
    return () => {
      const reader = readerRef.current;
      readerRef.current = null;
      void reader?.then((ready) => ready.close()).catch(() => undefined);
    };
  }, [getReader]);

  const badge = useMemo(() => {
    if (step === "consent") return "Pasaporte · Paso 1 de 3";
    if (step === "scan") return "Pasaporte · Paso 2 de 3";
    if (step === "review") return "Pasaporte · Paso 3 de 3";
    if (step === "manual") return "Pasaporte · Datos a mano";
    return "Pasaporte";
  }, [step]);

  const progress = step === "consent" ? 33 : step === "scan" || step === "manual" ? 66 : 100;

  useEffect(() => {
    void fetch("/api/vault/passport/vision")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { available?: boolean };
        setVisionAvailable(data.available === true);
      })
      .catch(() => undefined);
  }, []);

  async function authorize() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "datos_sensibles", granted: true, channel: "web" }),
      });
      if (response.status === 401 || response.status === 503) {
        // Explicit checkbox opt-in still unlocks the local scan. Persistence
        // happens later, after the traveler has a session and current consent.
        setConsented(true);
        setStep("scan");
        return;
      }
      if (!response.ok) {
        setError("No pudimos registrar tu autorización. Inténtalo de nuevo.");
        return;
      }
      setConsented(true);
      setStep("scan");
    } finally {
      setBusy(false);
    }
  }

  const onScanned = useCallback((fields: CollectedFields, page: HTMLCanvasElement) => {
    lastCanvasRef.current = page;
    setForm(fieldsFromMrz(fields));
    setChecksPassed(true);
    setSource("mrz");
    setError(null);
    setStep("review");
  }, []);

  async function runVisionFallback(page: HTMLCanvasElement): Promise<string | null> {
    try {
      const response = await fetch("/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackAccepted: true,
          imageBase64: canvasToJpeg(page),
          imageMimeType: "image/jpeg",
        }),
      });
      if (response.status === 503) {
        setVisionAvailable(false);
        return "La inteligencia artificial no está disponible ahora. Toma otra foto o escribe los datos a mano.";
      }
      if (await redirectIfPersonalConsentRequired(response, "/pasaporte")) return null;
      const data = (await response.json()) as { ok?: boolean; fields?: Td3Fields };
      if (!response.ok || !data.ok || !data.fields) {
        return "Tampoco se pudo leer. Toma otra foto o escribe los datos a mano.";
      }
      lastCanvasRef.current = page;
      setForm(fieldsFromMrz(data.fields));
      setChecksPassed(true);
      setSource("vision");
      setStep("review");
      return null;
    } catch {
      return "No pudimos enviar la foto. Revisa tu conexión e inténtalo de nuevo.";
    }
  }

  async function savePassport(nextSource: "mrz" | "manual" | "vision") {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        source: nextSource,
        fields: {
          surnames: form.surnames.trim(),
          givenNames: form.givenNames.trim(),
          passportNumber: form.passportNumber.trim(),
          nationality: form.nationality.trim(),
          birthDate: form.birthDate,
          expiryDate: form.expiryDate,
          sex: form.sex === "Femenino" ? "F" : form.sex === "Masculino" ? "M" : form.sex,
        },
        checksPassed: nextSource === "manual" ? false : checksPassed,
        keepImage: keepImage && Boolean(lastCanvasRef.current),
      };
      if (keepImage && lastCanvasRef.current) {
        payload.imageBase64 = canvasToJpeg(lastCanvasRef.current);
        payload.imageMimeType = "image/jpeg";
      }
      const response = await fetch("/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        setError("Crea tu cuenta para guardar el pasaporte cifrado. Los datos siguen en esta pantalla.");
        return;
      }
      if (await redirectIfPersonalConsentRequired(response, "/pasaporte")) return;
      if (response.status === 403) {
        const data = (await response.json()) as { error?: string };
        setError(data.error ?? "Necesitas autorizar los datos sensibles para guardar.");
        return;
      }
      if (!response.ok) {
        setError("No pudimos guardar el pasaporte. Revisa los datos e inténtalo de nuevo.");
        return;
      }
      setStep("saved");
    } finally {
      setBusy(false);
    }
  }

  const reviewRows: { key: keyof PassportForm; label: string; mono?: boolean; display: string }[] = [
    { key: "surnames", label: "Apellidos", display: form.surnames },
    { key: "givenNames", label: "Nombres", display: form.givenNames },
    { key: "passportNumber", label: "Número de pasaporte", mono: true, display: form.passportNumber },
    { key: "nationality", label: "Nacionalidad", display: displayNationality(form.nationality) },
    { key: "birthDate", label: "Fecha de nacimiento", mono: true, display: displayDate(form.birthDate) },
    { key: "sex", label: "Sexo", display: sexLabel(form.sex) },
    { key: "expiryDate", label: "Fecha de vencimiento", mono: true, display: displayDate(form.expiryDate) },
  ];

  return (
    <div className="pp-shell">
      <header className="pp-topbar">
        <div className="pp-topbar-inner">
          <Link href="/" className="pp-brand" aria-label="Vistoly inicio">
            <Encaje size={28} />
            <span className="pp-brand-name">Vistoly</span>
          </Link>
          <div className="pp-topbar-meta">
            <span className="pp-step-badge">{badge}</span>
            <Link href="/cuenta" className="pp-exit">
              Salir
            </Link>
          </div>
        </div>
        <div className="pp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      </header>

      {step === "consent" ? (
        <ConsentSensitive onAuthorize={authorize} onManualEntry={() => setStep("manual")} busy={busy} error={error} />
      ) : null}

      {step === "scan" ? (
        <PassportScanner
          getReader={getReader}
          onRead={onScanned}
          onManual={() => setStep("manual")}
          onVision={visionAvailable ? runVisionFallback : undefined}
        />
      ) : null}

      {step === "review" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">¿Leímos bien tu pasaporte?</h1>
          <div className="pp-panel">
            {reviewRows.map((row) => (
              <div className="pp-row" key={row.key}>
                <span className="pp-row-label">{row.label}</span>
                {row.key === "sex" && (editing === "sex" || !form.sex) ? (
                  <select
                    className="pp-row-input"
                    aria-label="Sexo"
                    value={form.sex}
                    onChange={(event) => {
                      setForm((current) => ({ ...current, sex: event.target.value }));
                      setEditing(null);
                    }}
                  >
                    <option value="" disabled>
                      Elige una opción
                    </option>
                    <option value="F">Femenino</option>
                    <option value="M">Masculino</option>
                  </select>
                ) : row.key === "nationality" && (editing === "nationality" || !form.nationality) ? (
                  <CountrySelect
                    className="pp-row-input"
                    label="Nacionalidad"
                    value={form.nationality}
                    onChange={(nationality) => {
                      setForm((current) => ({ ...current, nationality }));
                      setEditing(null);
                    }}
                  />
                ) : editing === row.key ? (
                  <input
                    className={`pp-row-input${row.mono ? " mono" : ""}`}
                    type={row.key === "birthDate" || row.key === "expiryDate" ? "date" : "text"}
                    aria-label={row.label}
                    value={form[row.key]}
                    onChange={(event) => setForm((current) => ({ ...current, [row.key]: event.target.value }))}
                    onBlur={() => setEditing(null)}
                    autoFocus
                  />
                ) : (
                  <span className={`pp-row-value${row.mono ? " mono" : ""}`}>{row.display}</span>
                )}
                <button
                  type="button"
                  className="pp-row-edit"
                  aria-label={`Editar ${row.label}`}
                  onClick={() => setEditing(row.key)}
                >
                  <VkIcon name="edit" size={20} />
                </button>
              </div>
            ))}
          </div>
          <div className={`pp-verify${checksPassed ? "" : " warn"}`}>
            <VkIcon name={checksPassed ? "check" : "alert"} size={22} />
            <div>
              <strong>{checksPassed ? "Número y fechas verificados" : "Revisa los datos antes de continuar"}</strong>
              <span>{checksPassed ? "Confirma que tu nombre esté igual que en el pasaporte." : "Corrige lo que no coincida."}</span>
            </div>
          </div>
          <label className="pp-check-row pp-keep">
            <input
              type="checkbox"
              checked={keepImage}
              onChange={(event) => setKeepImage(event.target.checked)}
            />
            <span className="pp-check-text">
              Guardar una copia cifrada de la imagen para reutilizarla.
            </span>
          </label>
          {error ? (
            <p className="pp-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="pp-actions">
            <button type="button" className="pp-btn-secondary" onClick={() => setStep("scan")}>
              Volver a escanear
            </button>
            <button type="button" className="pp-btn-primary" disabled={busy || !form.sex || !form.nationality} onClick={() => void savePassport(source)}>
              Sí, está bien
            </button>
          </div>
          <p className="pp-privacy-note">Se guardan cifrados.</p>
        </div>
      ) : null}

      {step === "manual" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">Escribe los datos de tu pasaporte</h1>
          <p className="pp-subtitle">Cópialos de la página de la foto.</p>
          <form
            className="pp-panel pp-form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              void savePassport("manual");
            }}
          >
            <div className="pp-field">
              <label htmlFor="m-apellidos">Apellidos</label>
              <input
                id="m-apellidos"
                autoComplete="family-name"
                value={form.surnames}
                onChange={(event) => setForm((current) => ({ ...current, surnames: event.target.value }))}
              />
            </div>
            <div className="pp-field">
              <label htmlFor="m-nombres">Nombres</label>
              <input
                id="m-nombres"
                autoComplete="given-name"
                value={form.givenNames}
                onChange={(event) => setForm((current) => ({ ...current, givenNames: event.target.value }))}
              />
            </div>
            <div className="pp-field">
              <label htmlFor="m-numero">Número de pasaporte</label>
              <input
                id="m-numero"
                className="mono"
                value={form.passportNumber}
                onChange={(event) => setForm((current) => ({ ...current, passportNumber: event.target.value }))}
              />
            </div>
            <div className="pp-field">
              <label htmlFor="m-nacionalidad">Nacionalidad</label>
              <CountrySelect
                id="m-nacionalidad"
                value={form.nationality}
                onChange={(nationality) => setForm((current) => ({ ...current, nationality }))}
              />
            </div>
            <div className="pp-field">
              <label htmlFor="m-nacimiento">Fecha de nacimiento</label>
              <input
                id="m-nacimiento"
                className="mono"
                type="date"
                value={form.birthDate}
                onChange={(event) => setForm((current) => ({ ...current, birthDate: event.target.value }))}
              />
            </div>
            <div className="pp-field">
              <label htmlFor="m-vencimiento">Fecha de vencimiento</label>
              <input
                id="m-vencimiento"
                className="mono"
                type="date"
                value={form.expiryDate}
                onChange={(event) => setForm((current) => ({ ...current, expiryDate: event.target.value }))}
              />
            </div>
            <div className="pp-actions" style={{ gridColumn: "1 / -1", marginTop: 8 }}>
              <button type="button" className="pp-btn-secondary" onClick={() => setStep(consented ? "scan" : "consent")}>
                Volver
              </button>
              <button type="submit" className="pp-btn-primary" disabled={busy}>
                Guardar y continuar
              </button>
            </div>
          </form>
          {error ? (
            <p className="pp-error" role="alert">
              {error}
            </p>
          ) : null}
          <p className="pp-privacy-note">
            Se guardan cifrados. Escribirlos a mano no cambia el precio.
          </p>
        </div>
      ) : null}

      {step === "saved" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">Pasaporte guardado</h1>
          <p className="pp-subtitle">Quedó cifrado en tu expediente.</p>
          <div className="pp-actions">
            <Link href="/expediente/pasaporte-personal" className="pp-btn-primary">
              Seguir con mi expediente
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
