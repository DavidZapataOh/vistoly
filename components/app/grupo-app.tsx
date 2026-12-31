"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExpedienteShell, formatCop } from "@/components/app/expediente-shell";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import "@/app/(app)/expediente/expediente.css";

type Member = {
  travelerId: string;
  role: string;
  roleLabel: string;
  isMinor: boolean;
  name: string;
  initials: string;
  canReadAnswers?: boolean;
  completionPercent?: number;
  progress: { chapters_done: number; chapters_total: number };
};

type Pricing = {
  people: number;
  serviceTotalCop: number;
  consularFeeUsd: number;
  firstPersonCop: number;
};

type Invite = {
  id: string;
  invitedLabel: string | null;
  expiresAt: string;
  accepted: boolean;
  revoked: boolean;
};

const DEFAULT_PRICING: Pricing = {
  people: 1,
  serviceTotalCop: 199000,
  consularFeeUsd: 185,
  firstPersonCop: 199000,
};

export function GrupoApp() {
  const [members, setMembers] = useState<Member[]>([
    {
      travelerId: "local",
      role: "titular",
      roleLabel: "Titular",
      isMinor: false,
      name: "Titular",
      initials: "TI",
      progress: { chapters_done: 0, chapters_total: 10 },
    },
  ]);
  const [pricing, setPricing] = useState<Pricing>(DEFAULT_PRICING);
  const [capacity, setCapacity] = useState({ used: 1, max: 6 });
  const [invites, setInvites] = useState<Invite[]>([]);
  const [minorOpen, setMinorOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [givenNames, setGivenNames] = useState("");
  const [surnames, setSurnames] = useState("");
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardianId, setGuardianId] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/grupo");
    if (await redirectIfPersonalConsentRequired(response, "/grupo")) return;
    if (!response.ok) return;
    const data = (await response.json()) as {
      members: Member[];
      pricing: Pricing;
      capacity?: { used: number; max: number };
      invites?: Invite[];
    };
    setMembers(data.members);
    setPricing(data.pricing);
    setCapacity(data.capacity ?? { used: data.members.length, max: 6 });
    setInvites(data.invites ?? []);
    const titular = data.members.find((member) => member.role === "titular");
    setGuardianId(titular?.travelerId ?? null);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/grupo");
      if (await redirectIfPersonalConsentRequired(response, "/grupo")) return;
      if (!response.ok || cancelled) return;
      const data = (await response.json()) as {
        members: Member[];
        pricing: Pricing;
        capacity?: { used: number; max: number };
        invites?: Invite[];
      };
      if (cancelled) return;
      setMembers(data.members);
      setPricing(data.pricing);
      setCapacity(data.capacity ?? { used: data.members.length, max: 6 });
      setInvites(data.invites ?? []);
      const titular = data.members.find((member) => member.role === "titular");
      setGuardianId(titular?.travelerId ?? null);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function addMinor() {
    setError(null);
    if (!consent) {
      setError("Marca la autorización como representante del menor.");
      return;
    }
    const response = await fetch("/api/grupo/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isMinor: true,
        guardianTravelerId: guardianId,
        guardianConsent: consent,
        givenNames: givenNames || undefined,
        surnames: surnames || undefined,
      }),
    });
    if (await redirectIfPersonalConsentRequired(response, "/grupo")) return;
    const data = (await response.json()) as { error?: string; members?: Member[]; pricing?: Pricing };
    if (!response.ok) {
      setError(data.error ?? "No se pudo agregar al menor.");
      return;
    }
    if (data.members && data.pricing) {
      setMembers(data.members);
      setPricing(data.pricing);
    }
    await refresh();
    setMinorOpen(false);
    setGivenNames("");
    setSurnames("");
    setConsent(false);
  }

  async function createInvite() {
    setError(null);
    const response = await fetch("/api/groups/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invitedLabel: inviteLabel || undefined }),
    });
    if (await redirectIfPersonalConsentRequired(response, "/grupo")) return;
    const data = (await response.json()) as { error?: string; inviteUrl?: string };
    if (!response.ok) {
      setError(data.error ?? "No se pudo crear el enlace.");
      return;
    }
    const absolute = data.inviteUrl ? `${window.location.origin}${data.inviteUrl}` : null;
    setInviteUrl(absolute);
    await refresh();
  }

  async function revokeInvite(id: string) {
    await fetch(`/api/groups/invites?id=${id}`, { method: "DELETE" });
    await refresh();
  }

  async function removeMember(travelerId: string) {
    const response = await fetch(`/api/grupo/members/${travelerId}`, { method: "DELETE" });
    if (response.ok) await refresh();
  }

  const extra = Math.max(0, pricing.people - 1);
  const remaining = Math.max(0, capacity.max - capacity.used);

  return (
    <ExpedienteShell badge="Grupo familiar" progress={45}>
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Las personas de tu solicitud</h1>
        <p className="ex-subtitle">
          Cada adulto entra con su propia cuenta. Tú ves el porcentaje de avance; sus respuestas y su pasaporte
          permanecen privados. Los menores a tu cargo sí se preparan desde tu sesión.
        </p>

        <div className="ex-capacity" aria-live="polite">
          <div>
            <p className="ex-capacity-label">Capacidad del grupo</p>
            <p className="ex-capacity-value">
              {capacity.used} / {capacity.max}
            </p>
          </div>
          <div className="ex-capacity-meter" aria-hidden="true">
            <span style={{ width: `${Math.round((capacity.used / capacity.max) * 100)}%` }} />
          </div>
        </div>

        <div className="ex-app-grid">
          <div>
            <div className="ex-panel ex-members">
              {members.map((member) => {
                const percent =
                  member.completionPercent ??
                  Math.round((member.progress.chapters_done / Math.max(member.progress.chapters_total, 1)) * 100);
                return (
                  <div key={member.travelerId} className="ex-member">
                    <span className="ex-avatar">{member.initials}</span>
                    <div>
                      <p className="ex-member-name">
                        {member.name} <span className="ex-role-tag">{member.roleLabel}</span>
                      </p>
                      <p className="ex-member-meta">
                        {member.canReadAnswers === false
                          ? "Solo ves el avance. Sus respuestas son privadas."
                          : `${member.progress.chapters_done} de ${member.progress.chapters_total} secciones`}
                      </p>
                    </div>
                    <div>
                      <div className="ex-bar" aria-hidden="true">
                        <span style={{ width: `${percent}%` }} />
                      </div>
                      <span className="ex-member-progress-text">{percent}%</span>
                    </div>
                    <div>
                      {member.canReadAnswers === false ? (
                        <span className="ex-member-action" aria-disabled="true">
                          Privado
                        </span>
                      ) : (
                        <Link href={withViajero("/expediente", member.travelerId)} className="ex-member-action">
                          Continuar
                        </Link>
                      )}
                      {member.role !== "titular" && member.canReadAnswers !== false ? (
                        <button type="button" className="ex-member-action" onClick={() => void removeMember(member.travelerId)}>
                          Quitar
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {remaining > 0 ? (
                <div className="ex-role-split">
                  <button
                    type="button"
                    className="ex-add-row"
                    onClick={() => {
                      setInviteOpen((value) => !value);
                      setMinorOpen(false);
                    }}
                    aria-expanded={inviteOpen}
                  >
                    <span className="ex-avatar">+</span>
                    <span>
                      <span className="ex-chapter-title">Invitar adulto con enlace privado</span>
                      <span className="ex-chapter-desc">
                        El adulto crea su cuenta. Tú solo ves su porcentaje de avance. Quedan {remaining} cupos.
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ex-add-row"
                    onClick={() => {
                      setMinorOpen((value) => !value);
                      setInviteOpen(false);
                    }}
                    aria-expanded={minorOpen}
                  >
                    <span className="ex-avatar">+</span>
                    <span>
                      <span className="ex-chapter-title">Agregar menor a mi cargo</span>
                      <span className="ex-chapter-desc">Requiere tu autorización como padre, madre o representante.</span>
                    </span>
                  </button>
                </div>
              ) : null}

              {inviteOpen ? (
                <div className="ex-add-form">
                  <div className="ex-field">
                    <label htmlFor="g-invite-label">Etiqueta para reconocer a esta persona</label>
                    <input
                      id="g-invite-label"
                      value={inviteLabel}
                      onChange={(event) => setInviteLabel(event.target.value)}
                      placeholder="Hermana — Laura"
                    />
                  </div>
                  {inviteUrl ? (
                    <p className="ex-invite-url">
                      Enlace de un solo uso: <span className="ex-mono">{inviteUrl}</span>
                    </p>
                  ) : null}
                  {error ? <p className="ex-pay-block">{error}</p> : null}
                  <div className="ex-nav-actions">
                    <button type="button" className="ex-btn-back" onClick={() => setInviteOpen(false)}>
                      Cerrar
                    </button>
                    <button type="button" className="ex-btn-primary" onClick={() => void createInvite()}>
                      Crear enlace privado
                    </button>
                  </div>
                </div>
              ) : null}

              {minorOpen ? (
                <div className="ex-add-form">
                  <div className="ex-form-grid">
                    <div className="ex-field">
                      <label htmlFor="g-nombres">Nombres</label>
                      <input id="g-nombres" value={givenNames} onChange={(event) => setGivenNames(event.target.value)} />
                    </div>
                    <div className="ex-field">
                      <label htmlFor="g-apellidos">Apellidos</label>
                      <input id="g-apellidos" value={surnames} onChange={(event) => setSurnames(event.target.value)} />
                    </div>
                  </div>
                  <label className="ex-guardian">
                    <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                    <span>
                      Soy su padre, madre o representante legal y autorizo el tratamiento de los datos de este menor
                      para preparar su DS-160.
                    </span>
                  </label>
                  {error ? <p className="ex-pay-block">{error}</p> : null}
                  <div className="ex-nav-actions">
                    <button type="button" className="ex-btn-back" onClick={() => setMinorOpen(false)}>
                      Cancelar
                    </button>
                    <button type="button" className="ex-btn-primary" onClick={() => void addMinor()}>
                      Agregar menor
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {invites.filter((invite) => !invite.accepted && !invite.revoked).length > 0 ? (
              <div className="ex-panel ex-invite-list">
                <h2 className="ex-pay-title">Enlaces pendientes</h2>
                <ul>
                  {invites
                    .filter((invite) => !invite.accepted && !invite.revoked)
                    .map((invite) => (
                      <li key={invite.id}>
                        <span>{invite.invitedLabel || "Adulto invitado"}</span>
                        <button type="button" className="ex-member-action" onClick={() => void revokeInvite(invite.id)}>
                          Revocar
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}

            <p className="ex-minor-note">
              Para agregar un hijo menor, su padre, madre o representante debe autorizar el tratamiento de sus datos.
              De los demás adultos solo ves el avance, no sus respuestas.
            </p>
            <p className="ex-minor-note">
              El radar de citas cubre a todo el grupo cuando lo actives.{" "}
              <Link href="/radar">Abrir el radar del grupo</Link>
            </p>
          </div>

          <aside className="ex-side">
            <div className="ex-panel ex-pay-card">
              <h2 className="ex-pay-title">Precio de tu grupo</h2>
              <p className="ex-pay-text">Se cobra cuando los DS-160 del grupo estén listos.</p>
              <div className="ex-price-box">
                <div className="ex-price-line">
                  <span>Titular · DS-160 y preparación</span>
                  <span className="amt">COP 199.000</span>
                </div>
                <div className="ex-price-line">
                  <span>Acompañante adicional</span>
                  <span className="amt">COP 149.000</span>
                </div>
                {extra > 0 ? (
                  <div className="ex-price-line">
                    <span>
                      {extra} acompañante{extra === 1 ? "" : "s"}
                    </span>
                    <span className="amt">{formatCop(extra * 149000)}</span>
                  </div>
                ) : null}
                <div className="ex-price-line">
                  <span>Radar de citas · opcional, todo el grupo</span>
                  <span className="amt">COP 100.000</span>
                </div>
                <div className="ex-price-line total">
                  <span>Total del servicio</span>
                  <span className="amt">{formatCop(pricing.serviceTotalCop)}</span>
                </div>
                {pricing.people === 3 ? (
                  <p className="ex-fee-note">
                    COP 199.000 + 2 × COP 149.000 = <strong>COP 497.000</strong>
                  </p>
                ) : null}
                <p className="ex-fee-note">
                  Tasa consular aparte · <span className="ex-mono">USD 185 × {pricing.people}</span>. Cada persona la
                  paga directo en el portal oficial.
                </p>
              </div>
              <Link href="/expediente" className="ex-btn-primary">
                Ir al expediente
              </Link>
            </div>
          </aside>
        </div>
      </main>
    </ExpedienteShell>
  );
}
