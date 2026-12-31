"use client";

import { useEffect, useMemo, useState } from "react";
import { Disclosure } from "@/components/app/disclosure";
import { ScannerHeader } from "@/components/app/scanner-header";
import { formatCop } from "@/components/app/expediente-shell";
import { StepRail, VkIcon, formatSpanishDate } from "@/components/app/visual-kit";
import { RADAR_MANDATE_TEXT } from "@/lib/ais-radar/mandate-copy";
import type { RadarSafeSubscription, RadarTimelineEvent } from "@/lib/ais-radar/types";
import "@/app/scanner.css";
import "@/app/radar.css";

type RadarState = {
  groupId: string | null;
  radarPaidAt: string | null;
  subscription: RadarSafeSubscription | null;
  events: RadarTimelineEvent[];
  previousAppointmentDate?: string | null;
  pendingPayment?: { amountCop: number } | null;
  mandateActive: boolean;
  hasWhatsAppPhone?: boolean;
};

const EVENT_LABELS: Record<string, string> = {
  mandate_granted: "Mandato registrado",
  check_ok: "Revisión completada",
  check_empty: "Sin cupos en el rango",
  slot_found: "Cupo encontrado",
  confirmation_sent: "Aviso de confirmación enviado",
  confirmation_accepted: "Confirmaste el cupo",
  confirmation_declined: "Mantuviste la cita actual",
  reschedule_verified: "Cita verificada en AIS",
  reschedule_failed: "El cupo ya no estaba disponible",
  soft_ban_cooldown: "Pausa de una hora por respuestas vacías",
  circuit_breaker_engaged: "Ritmo reducido por protección de la flota",
  parser_error: "La lectura de AIS se detuvo",
  paused: "Radar en pausa",
  revoked: "Mandato revocado y credenciales borradas",
  charge_created: "Cobro único del radar creado",
  charge_skipped_already_paid: "Este grupo ya había pagado el radar",
};

function isoToColombian(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function colombianToIso(value: string): string | null {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function daysBetween(earlier: string, later: string): number {
  return Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86_400_000);
}

const WATCHING = new Set(["active", "paused", "cooldown", "error"]);

function currentRadarStep(status: string | undefined): "ais" | "watch" | "alert" {
  if (!status || status === "revoked") return "ais";
  return WATCHING.has(status) ? "watch" : "alert";
}

function publicRadarError(message: string): string {
  if (/supabase no está configurado/i.test(message)) return "No se pudo leer el radar.";
  return message;
}

function formatWhen(value: string | null): string {
  if (!value) return "Aún no hay revisión";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function RadarApp() {
  const [state, setState] = useState<RadarState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mandateAccepted, setMandateAccepted] = useState(false);
  const [aisEmail, setAisEmail] = useState("");
  const [aisPassword, setAisPassword] = useState("");
  const [scheduleId, setScheduleId] = useState("");
  const [currentAppointmentDate, setCurrentAppointmentDate] = useState("");
  const [targetMinDate, setTargetMinDate] = useState("");
  const [targetMaxDate, setTargetMaxDate] = useState("");
  const [needsAsc, setNeedsAsc] = useState(true);
  const [mode, setMode] = useState<"alert_only" | "auto_confirm">("alert_only");
  const [whatsappPhone, setWhatsappPhone] = useState("");

  function applyState(payload: RadarState) {
    setState(payload);
    if (payload.subscription) {
      setCurrentAppointmentDate(isoToColombian(payload.subscription.currentAppointmentDate));
      setTargetMinDate(isoToColombian(payload.subscription.targetMinDate));
      setTargetMaxDate(isoToColombian(payload.subscription.targetMaxDate));
      setNeedsAsc(payload.subscription.needsAsc);
      setMode(payload.subscription.mode);
      setScheduleId(payload.subscription.scheduleId);
    }
  }

  async function load() {
    const response = await fetch("/api/radar");
    const payload = (await response.json()) as RadarState & { error?: string };
    if (!response.ok) {
      setError(publicRadarError(payload.error ?? "No se pudo leer el radar."));
      return;
    }
    applyState(payload);
  }

  useEffect(() => {
    let cancelled = false;
    async function readRadar() {
      const response = await fetch("/api/radar");
      const payload = (await response.json()) as RadarState & { error?: string };
      if (cancelled) return;
      if (!response.ok) {
        setError(publicRadarError(payload.error ?? "No se pudo leer el radar."));
        return;
      }
      setState(payload);
      if (payload.subscription) {
        setCurrentAppointmentDate(isoToColombian(payload.subscription.currentAppointmentDate));
        setTargetMinDate(isoToColombian(payload.subscription.targetMinDate));
        setTargetMaxDate(isoToColombian(payload.subscription.targetMaxDate));
        setNeedsAsc(payload.subscription.needsAsc);
        setMode(payload.subscription.mode);
        setScheduleId(payload.subscription.scheduleId);
      }
    }
    void readRadar();
    return () => {
      cancelled = true;
    };
  }, []);

  const pending = state?.subscription?.pendingSlotDate;
  const verified = state?.subscription?.lastVerifiedDate;
  // While a slot waits for confirmation the current appointment is the "before".
  // After a verified change it already holds the new date, so the server sends the earlier one.
  const before = pending ? state?.subscription?.currentAppointmentDate : state?.previousAppointmentDate;
  const after = pending ?? verified;
  const daysEarlier = before && after ? daysBetween(after, before) : 0;
  const pendingPayment = state?.pendingPayment ?? null;

  const statusLabel = useMemo(() => {
    const status = state?.subscription?.status;
    if (!status) return "Sin activar";
    const labels: Record<string, string> = {
      active: "Vigilando",
      paused: "En pausa",
      cooldown: "En pausa temporal",
      awaiting_confirmation: "Esperando tu confirmación",
      rescheduled: "Cita reprogramada",
      revoked: "Revocado",
      error: "Detenido",
    };
    return labels[status] ?? status;
  }, [state?.subscription?.status]);

  async function activate() {
    const currentIso = colombianToIso(currentAppointmentDate);
    const minIso = colombianToIso(targetMinDate);
    const maxIso = colombianToIso(targetMaxDate);
    if (!currentAppointmentDate.trim() || !targetMinDate.trim() || !targetMaxDate.trim() || !scheduleId.trim() || !aisEmail.trim() || !aisPassword) {
      setError("Completa la cita, el rango, el número de programación y las credenciales de AIS.");
      return;
    }
    if (!currentIso || !minIso || !maxIso) {
      setError("Usa fechas con el formato dd/mm/aaaa.");
      return;
    }
    if (minIso > maxIso) {
      setError("La fecha Desde no puede ser posterior a Hasta.");
      return;
    }
    if (!mandateAccepted) {
      setError("Marca el mandato para activar el radar.");
      return;
    }
    setBusy(true);
    setError(null);
    const response = await fetch("/api/radar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mandateAccepted,
        aisEmail,
        aisPassword,
        scheduleId,
        currentAppointmentDate: currentIso,
        targetMinDate: minIso,
        targetMaxDate: maxIso,
        needsAsc,
        mode,
        whatsappPhone,
      }),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(publicRadarError(payload.error ?? "No se pudo activar el radar."));
      return;
    }
    setAisPassword("");
    await load();
  }

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/radar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "No se pudo actualizar el radar.");
      return;
    }
    await load();
  }

  async function revoke() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/radar", { method: "DELETE" });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "No se pudo revocar el mandato.");
      return;
    }
    await load();
  }

  async function confirm(action: "confirm_slot" | "keep_current") {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/radar/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "No se pudo confirmar el cupo.");
      return;
    }
    await load();
  }

  async function openPayment() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/radar/payment", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as { checkoutUrl?: string; error?: string } | null;
      if (!response.ok || !payload?.checkoutUrl) {
        setError(payload?.error ?? "No pudimos abrir el pago. Inténtalo de nuevo.");
        return;
      }
      window.location.assign(payload.checkoutUrl);
    } catch {
      setError("No pudimos abrir el pago. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="radar-shell">
      <ScannerHeader badge="Radar de citas" actionLabel="Ir al expediente" actionHref="/expediente" />
      <div className="radar-wrap">
        <h1 className="radar-title">Vigila un cupo más cercano</h1>
        <StepRail
          current={currentRadarStep(state?.subscription?.status)}
          steps={[
            { id: "ais", label: "Conectas tu cuenta AIS", icon: "account" },
            { id: "watch", label: "Vigilamos cupos", icon: "calendar" },
            { id: "alert", label: "Te avisamos o reprogramamos", icon: "chat" },
          ]}
        />
        <div className="vk-calendar">
          <div className="vk-calendar-day">
            <VkIcon name="calendar" size={16} />
            <strong>{colombianToIso(currentAppointmentDate)?.slice(8, 10) ?? "—"}</strong>
            <span>Cita</span>
          </div>
          <div>
            <p className="vk-calendar-date">
              {colombianToIso(currentAppointmentDate)
                ? formatSpanishDate(colombianToIso(currentAppointmentDate)!)
                : "Aún no hay cita cargada"}
            </p>
            <p className="vk-calendar-meta">{statusLabel}</p>
          </div>
        </div>

        <p className="radar-note">Servicio independiente de la Embajada y de AIS.</p>
        <Disclosure summary="Qué no incluye este servicio">
          Vistoly no está afiliado a la Embajada de Estados Unidos, al Departamento de Estado ni a AIS.
          Nadie puede garantizar una visa ni una fecha de cita. La tasa consular USD 185 se paga aparte,
          directo a la Embajada. GLEMO S.A.S., NIT 902.091.972-5, Medellín, Antioquia, Colombia.
        </Disclosure>

        {state?.subscription ? (
          <p className="radar-status">
            Última revisión · {formatWhen(state.subscription.lastCheckedAt)}
          </p>
        ) : null}

        {after || pendingPayment ? (
          <section className="radar-card">
            {after ? (
              <>
                <h2>{daysEarlier > 0 ? `${daysEarlier} ${daysEarlier === 1 ? "día" : "días"} antes` : "Tu nueva cita"}</h2>
                <div className="radar-diff">
                  {before ? (
                    <div>
                      <span>{pending ? "Cita actual" : "Cita anterior"}</span>
                      <strong>{formatSpanishDate(before)}</strong>
                    </div>
                  ) : null}
                  <div className="after">
                    <span>{pending ? "Cupo encontrado" : "Cita verificada"}</span>
                    <strong>{formatSpanishDate(after)}</strong>
                  </div>
                </div>
              </>
            ) : null}
            {pendingPayment ? (
              <div className="radar-pay">
                <p>
                  <span>Pago único del grupo</span>
                  <strong>{formatCop(pendingPayment.amountCop)}</strong>
                </p>
                <button type="button" className="radar-btn" disabled={busy} onClick={() => void openPayment()}>
                  Pagar {formatCop(pendingPayment.amountCop)}
                </button>
                {error ? <p className="radar-error" role="alert">{error}</p> : null}
              </div>
            ) : verified && !pending && state?.radarPaidAt ? (
              <p className="radar-paid">
                <VkIcon name="check" size={16} />
                Radar pagado
              </p>
            ) : null}
            {state?.subscription?.status === "awaiting_confirmation" ? (
              <div className="radar-actions">
                <button type="button" className="radar-btn" disabled={busy} onClick={() => void confirm("confirm_slot")}>
                  Confirmar cita
                </button>
                <button
                  type="button"
                  className="radar-btn-secondary"
                  disabled={busy}
                  onClick={() => void confirm("keep_current")}
                >
                  Mantener actual
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="radar-card">
          <h2>Tu cita y el rango</h2>
          <div className="radar-grid two">
            <label>
              <span className="radar-label">Fecha actual de la cita</span>
              <input
                className="radar-input"
                lang="es-CO"
                inputMode="numeric"
                placeholder="dd/mm/aaaa"
                autoComplete="off"
                value={currentAppointmentDate}
                onChange={(event) => setCurrentAppointmentDate(event.target.value)}
              />
            </label>
            <label>
              <span className="radar-label">Número de programación AIS</span>
              <input
                className="radar-input"
                value={scheduleId}
                onChange={(event) => setScheduleId(event.target.value)}
                autoComplete="off"
              />
            </label>
            <label>
              <span className="radar-label">Desde</span>
              <input
                className="radar-input"
                lang="es-CO"
                inputMode="numeric"
                placeholder="dd/mm/aaaa"
                autoComplete="off"
                value={targetMinDate}
                onChange={(event) => setTargetMinDate(event.target.value)}
              />
            </label>
            <label>
              <span className="radar-label">Hasta</span>
              <input
                className="radar-input"
                lang="es-CO"
                inputMode="numeric"
                placeholder="dd/mm/aaaa"
                autoComplete="off"
                value={targetMaxDate}
                onChange={(event) => setTargetMaxDate(event.target.value)}
              />
            </label>
          </div>

          <p className="radar-label" style={{ marginTop: 16 }}>
            Sedes en Bogotá
          </p>
          <div className="radar-choice">
            <button type="button" aria-pressed={true} disabled>
              Embajada de EE. UU. en Bogotá
            </button>
            <button type="button" aria-pressed={needsAsc} onClick={() => setNeedsAsc((value) => !value)}>
              CAS Bogotá
            </button>
          </div>

          <p className="radar-label" style={{ marginTop: 16 }}>
            Qué hacer si aparece un cupo
          </p>
          <div className="radar-choice">
            <button type="button" aria-pressed={mode === "alert_only"} onClick={() => setMode("alert_only")}>
              Solo avisarme
            </button>
            <button type="button" aria-pressed={mode === "auto_confirm"} onClick={() => setMode("auto_confirm")}>
              Reprogramar con confirmación
            </button>
          </div>
        </section>

        {!state?.subscription || state.subscription.status === "revoked" ? (
          <form
            className="radar-card"
            onSubmit={(event) => {
              event.preventDefault();
              void activate();
            }}
          >
            <h2>Credenciales AIS</h2>
            <p className="radar-note">
              <VkIcon name="lock" size={16} /> Se cifran.
            </p>
            <div className="radar-grid">
              <label>
                <span className="radar-label">Correo de AIS</span>
                <input
                  className="radar-input"
                  type="email"
                  value={aisEmail}
                  onChange={(event) => setAisEmail(event.target.value)}
                  autoComplete="off"
                />
              </label>
              <label>
                <span className="radar-label">Contraseña de AIS</span>
                <input
                  className="radar-input"
                  type="password"
                  value={aisPassword}
                  onChange={(event) => setAisPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </label>
            </div>
            <label style={{ display: "block", marginTop: 16 }}>
              <span className="radar-label">WhatsApp (opcional)</span>
              <input
                className="radar-input"
                type="tel"
                inputMode="tel"
                placeholder="+57 300 123 4567"
                value={whatsappPhone}
                onChange={(event) => setWhatsappPhone(event.target.value)}
                autoComplete="tel"
              />
            </label>
            <label className="radar-check" style={{ marginTop: 16 }}>
              <input
                type="checkbox"
                checked={mandateAccepted}
                onChange={(event) => setMandateAccepted(event.target.checked)}
              />
              <span>
                Autorizas la vigilancia de tu cuenta AIS. COP 100.000 solo después de verificar un cupo
                anterior. Puedes revocar cuando quieras.
              </span>
            </label>
            <Disclosure summary="Leer mandato completo">{RADAR_MANDATE_TEXT}</Disclosure>
            <div className="radar-actions">
              <button type="submit" className="radar-btn" disabled={busy}>
                Activar radar
              </button>
            </div>
          </form>
        ) : (
          <section className="radar-card">
            <h2>Control del radar</h2>
            <p className="radar-note">
              Puedes pausar la vigilancia o revocar el mandato. Revocar borra el correo, la contraseña y
              la cookie de sesión de AIS.
            </p>
            <label style={{ display: "block", marginBottom: 16 }}>
              <span className="radar-label">WhatsApp (opcional)</span>
              <input
                className="radar-input"
                type="tel"
                inputMode="tel"
                placeholder="+57 300 123 4567"
                value={whatsappPhone}
                onChange={(event) => setWhatsappPhone(event.target.value)}
                autoComplete="tel"
              />
            </label>
            <p className="radar-note">
              {state.hasWhatsAppPhone
                ? "Ya hay un número cifrado en tu cuenta. Escribe uno nuevo solo si quieres reemplazarlo."
                : "Guarda un celular colombiano para recibir el aviso del cupo por WhatsApp."}
            </p>
            <div className="radar-actions">
              {state.subscription.status === "paused" ? (
                <button type="button" className="radar-btn" disabled={busy} onClick={() => void patch({ action: "resume" })}>
                  Reanudar
                </button>
              ) : state.subscription.status === "error" ? (
                <button type="button" className="radar-btn" disabled={busy} onClick={() => void patch({ action: "retry" })}>
                  Reintentar
                </button>
              ) : (
                <button type="button" className="radar-btn-secondary" disabled={busy} onClick={() => void patch({ action: "pause" })}>
                  Pausar
                </button>
              )}
              <button
                type="button"
                className="radar-btn-secondary"
                disabled={busy}
                onClick={() => {
                  const minIso = colombianToIso(targetMinDate);
                  const maxIso = colombianToIso(targetMaxDate);
                  if (!minIso || !maxIso) {
                    setError("Usa fechas con el formato dd/mm/aaaa.");
                    return;
                  }
                  if (minIso > maxIso) {
                    setError("La fecha Desde no puede ser posterior a Hasta.");
                    return;
                  }
                  void patch({ targetMinDate: minIso, targetMaxDate: maxIso, mode, needsAsc, whatsappPhone });
                }}
              >
                Guardar rango
              </button>
              <button type="button" className="radar-btn-danger" disabled={busy} onClick={() => void revoke()}>
                Revocar y borrar credenciales
              </button>
            </div>
          </section>
        )}

        {error && !pendingPayment ? <p className="radar-error">{error}</p> : null}

        <section className="radar-card">
          <h2>Línea de tiempo</h2>
          {state?.events.length ? (
            <ol className="radar-timeline">
              {state.events.map((event) => (
                <li key={event.id}>
                  <time dateTime={event.createdAt}>{formatWhen(event.createdAt)}</time>
                  <div>{EVENT_LABELS[event.eventType] ?? event.eventType}</div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="radar-note">Aquí aparecen las revisiones cuando el radar esté activo.</p>
          )}
        </section>
      </div>
    </main>
  );
}
