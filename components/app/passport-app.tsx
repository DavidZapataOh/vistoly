"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConsentSensitive } from "@/components/app/consent-sensitive";
import { Encaje } from "@/components/marketing/shared";
import type { Td3Fields } from "@/lib/mrz/parse";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { canvasFromFile, canvasFromVideo, recognizeMrzFromCanvas } from "@/lib/mrz/ocr";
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
  nationality: "Colombiana",
  birthDate: "",
  expiryDate: "",
  sex: "",
};

const MONTHS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

function displayNationality(value: string): string {
  if (value.toUpperCase() === "COL") return "Colombiana";
  return value;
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
  if (value === "X") return "X";
  return value;
}

function fieldsFromMrz(fields: Td3Fields): PassportForm {
  return {
    surnames: fields.surnames,
    givenNames: fields.givenNames,
    passportNumber: fields.passportNumber,
    nationality: displayNationality(fields.nationality),
    birthDate: fields.birthDate,
    expiryDate: fields.expiryDate,
    sex: fields.sex,
  };
}

function canvasToJpeg(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/jpeg", 0.86);
}

export function PassportApp() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [step, setStep] = useState<Step>("consent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState("Cámara lista");
  const [retry, setRetry] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [form, setForm] = useState<PassportForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<keyof PassportForm | null>(null);
  const [checksPassed, setChecksPassed] = useState(false);
  const [keepImage, setKeepImage] = useState(false);
  const [source, setSource] = useState<"mrz" | "manual" | "vision">("mrz");
  const [mrzText, setMrzText] = useState<string | undefined>();
  const [visionAvailable, setVisionAvailable] = useState(false);
  const [consented, setConsented] = useState(false);

  const badge = useMemo(() => {
    if (step === "consent") return "Pasaporte · Paso 1 de 3";
    if (step === "scan") return "Pasaporte · Paso 2 de 3";
    if (step === "review") return "Pasaporte · Paso 3 de 3";
    if (step === "manual") return "Pasaporte · Datos a mano";
    return "Pasaporte";
  }, [step]);

  const progress = step === "consent" ? 10 : step === "scan" ? 20 : step === "manual" ? 25 : 30;

  useEffect(() => {
    void fetch("/api/vault/passport/vision")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { available?: boolean };
        setVisionAvailable(data.available === true);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (step !== "scan") {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      return;
    }

    let cancelled = false;
    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraMode("Sin cámara");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraMode("Cámara lista");
      } catch {
        setCameraMode("Sin cámara");
      }
    }
    void startCamera();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [step]);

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

  async function readCanvas(canvas: HTMLCanvasElement) {
    setBusy(true);
    setError(null);
    setRetry(false);
    lastCanvasRef.current = canvas;
    setPreviewUrl(canvasToJpeg(canvas));
    try {
      const result = await recognizeMrzFromCanvas(canvas);
      if (!result.ok || !result.fields) {
        setRetry(true);
        setCameraMode("Revisa la foto");
        return;
      }
      setForm(fieldsFromMrz(result.fields));
      setChecksPassed(true);
      setSource("mrz");
      setMrzText(result.lines?.join("\n"));
      setStep("review");
    } catch {
      setRetry(true);
    } finally {
      setBusy(false);
    }
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setError("No hay imagen de cámara. Sube una foto de la galería o escribe los datos a mano.");
      return;
    }
    await readCanvas(canvasFromVideo(video));
  }

  async function onGallery(file: File | undefined) {
    if (!file) return;
    const canvas = await canvasFromFile(file);
    await readCanvas(canvas);
  }

  async function runVisionFallback() {
    const canvas = lastCanvasRef.current;
    if (!canvas) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackAccepted: true,
          imageBase64: canvasToJpeg(canvas),
          imageMimeType: "image/jpeg",
        }),
      });
      if (response.status === 503) {
        setVisionAvailable(false);
        setError("El respaldo de visión no está disponible. Toma otra foto o escribe los datos a mano.");
        return;
      }
      if (await redirectIfPersonalConsentRequired(response, "/pasaporte")) return;
      const data = (await response.json()) as { ok?: boolean; fields?: Td3Fields };
      if (!response.ok || !data.ok || !data.fields) {
        setError("No pudimos leer el pasaporte. Toma otra foto o escribe los datos a mano.");
        return;
      }
      setForm(fieldsFromMrz(data.fields));
      setChecksPassed(true);
      setSource("vision");
      setStep("review");
    } finally {
      setBusy(false);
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
        mrz: mrzText,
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
    { key: "nationality", label: "Nacionalidad", display: form.nationality },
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
        <div className="pp-wrap-wide">
          <h1 className="pp-title">Encuadra las dos líneas de abajo</h1>
          <p className="pp-subtitle">
            Abre tu pasaporte en la página de la foto y alinea la franja de códigos dentro del marco.
          </p>
          <div className="pp-capture-grid">
            <div className="pp-camera">
              <div className="pp-camera-top">
                <span className="pp-privacy-badge">La foto se queda en tu teléfono</span>
                <span className="pp-camera-mode">{busy ? "Leyendo" : cameraMode}</span>
              </div>
              <div className="pp-viewfinder" aria-label="Marco de la cámara con la franja de códigos del pasaporte resaltada">
                <span className="pp-corner tl" />
                <span className="pp-corner tr" />
                <span className="pp-corner bl" />
                <span className="pp-corner br" />
                {previewUrl && retry ? (
                  // Local preview only; the image never leaves the device on this path.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewUrl} alt="Foto del pasaporte para revisar" />
                ) : (
                  <video ref={videoRef} playsInline muted autoPlay />
                )}
                <span className="pp-mrz-guide" aria-hidden="true" />
              </div>
              <p className="pp-camera-hint">
                Mantén el pasaporte quieto, plano y paralelo al teléfono. La franja resaltada son las dos líneas de códigos.
              </p>
              <div className="pp-camera-controls">
                <button type="button" className="pp-cam-side" onClick={() => fileRef.current?.click()}>
                  Subir de la galería
                </button>
                <button
                  type="button"
                  className="pp-shutter"
                  aria-label="Tomar foto del pasaporte"
                  onClick={() => void capturePhoto()}
                  disabled={busy}
                />
                <button type="button" className="pp-cam-side" onClick={() => setStep("manual")}>
                  Escribir a mano
                </button>
              </div>
              <input
                ref={fileRef}
                className="pp-hidden-file"
                type="file"
                accept="image/*"
                onChange={(event) => void onGallery(event.target.files?.[0])}
              />
              {retry ? (
                <div className="pp-quality" role="status">
                  <h2>¿Se ve todo claro?</h2>
                  <p>Revisa que las dos líneas de abajo se lean completas, sin reflejos ni partes borrosas.</p>
                  <div className="pp-quality-actions">
                    <button
                      type="button"
                      className="pp-btn-secondary"
                      onClick={() => {
                        setRetry(false);
                        setPreviewUrl(null);
                        setCameraMode("Cámara lista");
                      }}
                    >
                      Tomar otra foto
                    </button>
                    <button type="button" className="pp-btn-primary" onClick={() => setStep("manual")}>
                      Escribir los datos a mano
                    </button>
                  </div>
                  {visionAvailable ? (
                    <p className="pp-note">
                      Si la foto se ve bien y aun así no se lee, puedes aceptar un respaldo que envía la imagen una sola vez.{" "}
                      <button type="button" className="pp-link-btn" onClick={() => void runVisionFallback()}>
                        Usar respaldo de visión
                      </button>
                    </p>
                  ) : null}
                </div>
              ) : null}
              {error ? (
                <p className="pp-error" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <aside className="pp-panel pp-tips">
              <h2>Para que la lectura salga bien</h2>
              <ul>
                {[
                  "Usa luz pareja, de día si puedes, y evita el flash: el reflejo tapa los códigos.",
                  "Pon el pasaporte abierto y plano sobre una mesa lisa.",
                  "Sostén el teléfono paralelo a la página, desde arriba.",
                  "Deja ver la página completa, con las cuatro esquinas y las dos líneas de abajo.",
                  "No tapes nada con los dedos ni con la funda del pasaporte.",
                ].map((tip) => (
                  <li key={tip}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
              <div className="pp-tips-foot">
                <p>¿No tienes cámara o prefieres digitar?</p>
                <button type="button" className="pp-link-btn" onClick={() => setStep("manual")}>
                  Escribir los datos a mano
                </button>
              </div>
            </aside>
          </div>
        </div>
      ) : null}

      {step === "review" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">¿Leímos bien tu pasaporte?</h1>
          <p className="pp-subtitle">Compara cada dato con tu pasaporte. Si algo no coincide, corrígelo aquí mismo.</p>
          <div className="pp-panel">
            {reviewRows.map((row) => (
              <div className="pp-row" key={row.key}>
                <span className="pp-row-label">{row.label}</span>
                {editing === row.key ? (
                  <input
                    className={`pp-row-input${row.mono ? " mono" : ""}`}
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
                  ✎
                </button>
              </div>
            ))}
          </div>
          <div className={`pp-verify${checksPassed ? "" : " warn"}`}>
            <div>
              <strong>{checksPassed ? "Dígitos de control verificados" : "Revisa los datos antes de continuar"}</strong>
              <span>
                {checksPassed
                  ? "Las dos líneas de códigos coinciden entre sí, así que la lectura es consistente."
                  : "Corrige cualquier dato que no coincida con tu pasaporte."}
              </span>
            </div>
          </div>
          <p className="pp-note">Usaremos tu nombre exactamente como aparece en el pasaporte, porque así debe ir en el DS-160.</p>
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
            <button type="button" className="pp-btn-primary" disabled={busy} onClick={() => void savePassport(source)}>
              Sí, está bien
            </button>
          </div>
          <p className="pp-privacy-note">Estos datos se guardan cifrados en tu expediente. Puedes corregirlos después.</p>
        </div>
      ) : null}

      {step === "manual" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">Escribe los datos de tu pasaporte</h1>
          <p className="pp-subtitle">
            Cópialos tal como aparecen en la página de la foto. No necesitas autorizar el escaneo para seguir.
          </p>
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
              <input
                id="m-nacionalidad"
                value={form.nationality}
                onChange={(event) => setForm((current) => ({ ...current, nationality: event.target.value }))}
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
            Tus datos se guardan cifrados. Escribirlos a mano no cambia el precio ni bloquea tu solicitud.
          </p>
        </div>
      ) : null}

      {step === "saved" ? (
        <div className="pp-wrap">
          <h1 className="pp-title">Pasaporte guardado</h1>
          <p className="pp-subtitle">Los datos quedaron cifrados en tu expediente. Puedes revisarlos o borrarlos desde tu cuenta.</p>
          <div className="pp-actions">
            <Link href="/cuenta" className="pp-btn-primary">
              Ir a mi cuenta
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
