"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_AGENCY_COMMISSION_RATE_BPS,
  TITULAR_PRICE_COP,
  commissionRateBpsOrDefault,
  defaultTitularCommissionCop,
  formatCommissionPercent,
} from "@/lib/agencies/commission";
import "@/app/agencia.css";

type Portal = {
  needsOnboarding: boolean;
  agency?: {
    name: string;
    rntNumber: string;
    referralCode: string;
    commissionRateBps?: number;
    brandAccentHex: string | null;
    status: string;
  };
  referralUrl?: string;
  qrSvg?: string;
  kpis?: {
    attributedClients: number;
    inProgress: number;
    paid: number;
    commissionTotalCop: number;
  };
  clients?: Array<{
    clientCode: string;
    peopleCount: number;
    stage: string;
    completionPercent: number;
    ds160Paid: boolean;
    radarStatus: string;
    attributedAt: string | null;
    lastActivityAt: string | null;
  }>;
  commissions?: Array<{
    id: string;
    orderAmountCop: number;
    commissionCop: number;
    status: string;
    createdAt: string;
  }>;
};

const STAGE_LABELS: Record<string, string> = {
  escaner: "Diagnóstico",
  expediente: "Expediente",
  ds160_listo: "DS-160 listo",
  pagado: "Pagado",
  firmado: "Firmado",
  entrevista: "Entrevista",
  segundo_intento: "Segundo intento",
  aprobada: "Aprobada",
};

const RADAR_LABELS: Record<string, string> = {
  none: "Sin radar",
  active: "Vigilando",
  paused: "En pausa",
  cooldown: "En pausa",
  awaiting_confirmation: "Cupo por confirmar",
  rescheduled: "Cita reprogramada",
  revoked: "Revocado",
  error: "Detenido",
};

const COMMISSION_LABELS: Record<string, string> = {
  pending: "Pendiente",
  approved: "Aprobada",
  paid: "Pagada",
  void: "Anulada",
};

function formatCop(amount: number): string {
  return `COP ${amount.toLocaleString("es-CO").replace(/,/g, ".")}`;
}

function commissionExplanation(rateBps: number): string {
  return `Comisión de ${formatCommissionPercent(rateBps)}: ${formatCop(defaultTitularCommissionCop(rateBps))} sobre el trámite de ${formatCop(TITULAR_PRICE_COP)}. El acompañante paga COP 149.000 y el radar opcional COP 100.000. La tasa consular de USD 185 se paga aparte.`;
}

export function AgencyPortal() {
  const [portal, setPortal] = useState<Portal | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [name, setName] = useState("");
  const [rntNumber, setRntNumber] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/agency");
      if (cancelled) return;
      if (response.status === 401) {
        setAuthRequired(true);
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "No se pudo cargar el portal.");
        return;
      }
      setPortal((await response.json()) as Portal);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onboard() {
    setError(null);
    const response = await fetch("/api/agency", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        rntNumber,
        referralCode: referralCode || undefined,
      }),
    });
    const data = (await response.json()) as Portal & { error?: string };
    if (!response.ok) {
      setError(data.error ?? "No se pudo registrar la agencia.");
      return;
    }
    setPortal(data);
  }

  const filtered = useMemo(() => {
    const rows = portal?.clients ?? [];
    return stage ? rows.filter((row) => row.stage === stage) : rows;
  }, [portal, stage]);

  if (authRequired) {
    return (
      <main className="ag-wrap">
        <h1 className="ag-title">Entra para ver tu panel</h1>
        <p className="ag-lead">Usa tu cuenta Vistoly.</p>
        <a className="ag-btn" href="/cuenta?next=/agencia">
          Entrar a mi cuenta
        </a>
      </main>
    );
  }

  if (!portal) {
    return (
      <main className="ag-wrap">
        <p className="ag-kicker">Portal de agencias</p>
        <h1 className="ag-title">{error ? "No se pudo abrir el portal" : "Cargando el portal…"}</h1>
        {error ? (
          <>
            <p className="ag-error">{error}</p>
            <button type="button" className="ag-btn" onClick={() => window.location.reload()}>
              Reintentar
            </button>
          </>
        ) : (
          <p className="ag-lead">Cargando el portal…</p>
        )}
      </main>
    );
  }

  if (portal.needsOnboarding) {
    return (
      <main className="ag-wrap">
        <h1 className="ag-title">Registra tu agencia</h1>
        <ul className="vk-chips">
          <li className="vk-chip">Código anónimo</li>
          <li className="vk-chip">Sin pasaportes</li>
          <li className="vk-chip">Comisión {formatCommissionPercent(DEFAULT_AGENCY_COMMISSION_RATE_BPS)}</li>
        </ul>
        <p className="ag-lead">{commissionExplanation(DEFAULT_AGENCY_COMMISSION_RATE_BPS)}</p>
        <form
          className="ag-card ag-form"
          onSubmit={(event) => {
            event.preventDefault();
            void onboard();
          }}
        >
          <label>
            Nombre comercial
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            Número RNT
            <input value={rntNumber} onChange={(event) => setRntNumber(event.target.value)} inputMode="numeric" required />
          </label>
          <label>
            Código de referido (opcional)
            <input
              value={referralCode}
              onChange={(event) => setReferralCode(event.target.value.toUpperCase())}
              placeholder="VIAJES01"
            />
          </label>
          {error ? <p className="ag-error">{error}</p> : null}
          <button type="submit" className="ag-btn">
            Crear mi link de agencia
          </button>
        </form>
      </main>
    );
  }

  const accent = portal.agency?.brandAccentHex || "#0B5351";
  const commissionRateBps = commissionRateBpsOrDefault(portal.agency?.commissionRateBps);
  const referralUrl = portal.referralUrl ?? "";
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Prepara tu visa con Vistoly: ${referralUrl}`)}`;

  return (
    <main className="ag-wrap" style={{ ["--ag-accent" as string]: accent }}>
      <h1 className="ag-title">{portal.agency?.name}</h1>
      <p className="ag-lead">RNT {portal.agency?.rntNumber}. Solo códigos anónimos.</p>
      <p className="ag-lead">{commissionExplanation(commissionRateBps)}</p>

      <section className="ag-hero">
        <div>
          <p className="ag-kicker">Enlace de 90 días</p>
          <p className="ag-link">{referralUrl}</p>
          <div className="ag-actions">
            <button
              type="button"
              className="ag-btn"
              onClick={async () => {
                await navigator.clipboard.writeText(referralUrl);
                setCopied(true);
              }}
            >
              {copied ? "Copiado" : "Copiar enlace"}
            </button>
            <a className="ag-btn ag-btn-ghost" href={whatsapp} target="_blank" rel="noreferrer">
              Enviar por WhatsApp
            </a>
          </div>
        </div>
        {portal.qrSvg ? <div className="ag-qr" dangerouslySetInnerHTML={{ __html: portal.qrSvg }} /> : null}
      </section>

      <section className="ag-kpis">
        <article>
          <p>Clientes atribuidos</p>
          <strong>{portal.kpis?.attributedClients ?? 0}</strong>
        </article>
        <article>
          <p>Expedientes en curso</p>
          <strong>{portal.kpis?.inProgress ?? 0}</strong>
        </article>
        <article>
          <p>Pagados</p>
          <strong>{portal.kpis?.paid ?? 0}</strong>
        </article>
        <article>
          <p>Comisiones acumuladas</p>
          <strong>{formatCop(portal.kpis?.commissionTotalCop ?? 0)}</strong>
        </article>
      </section>

      <section className="ag-card">
        <div className="ag-table-head">
          <h2>Avance de clientes</h2>
          <label>
            Etapa
            <select value={stage} onChange={(event) => setStage(event.target.value)}>
              <option value="">Todas</option>
              {Object.entries(STAGE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">Código</th>
              <th role="columnheader">Personas</th>
              <th role="columnheader">Etapa</th>
              <th role="columnheader">Avance</th>
              <th role="columnheader">DS-160</th>
              <th role="columnheader">Radar</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {filtered.map((row) => (
              <tr role="row" key={row.clientCode}>
                <td role="cell" data-label="Código" className="ag-mono">
                  {row.clientCode}
                </td>
                <td role="cell" data-label="Personas">
                  {row.peopleCount}
                </td>
                <td role="cell" data-label="Etapa">
                  {STAGE_LABELS[row.stage] ?? row.stage}
                </td>
                <td role="cell" data-label="Avance">
                  {row.completionPercent}%
                </td>
                <td role="cell" data-label="DS-160">
                  {row.ds160Paid ? "Pagado" : "Pendiente"}
                </td>
                <td role="cell" data-label="Radar">
                  {RADAR_LABELS[row.radarStatus] ?? row.radarStatus}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 ? (
          <p className="ag-empty">{stage ? "Nadie está en esta etapa." : "Comparte tu enlace para ver aquí el avance."}</p>
        ) : null}
      </section>

      <section className="ag-card">
        <h2>Comisiones</h2>
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">Pedido</th>
              <th role="columnheader">Comisión</th>
              <th role="columnheader">Estado</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {(portal.commissions ?? []).map((row) => (
              <tr role="row" key={row.id}>
                <td role="cell" data-label="Pedido">
                  {formatCop(row.orderAmountCop)}
                </td>
                <td role="cell" data-label="Comisión">
                  {formatCop(row.commissionCop)}
                </td>
                <td role="cell" data-label="Estado">
                  {COMMISSION_LABELS[row.status] ?? row.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(portal.commissions ?? []).length === 0 ? <p className="ag-empty">Aún no hay comisiones.</p> : null}
      </section>
    </main>
  );
}
