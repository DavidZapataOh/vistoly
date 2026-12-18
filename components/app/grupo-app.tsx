"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExpedienteShell, formatCop } from "@/components/app/expediente-shell";
import { withViajero } from "@/lib/expediente/viajero";
import "@/app/(app)/expediente/expediente.css";

type Member = {
  travelerId: string;
  role: string;
  roleLabel: string;
  isMinor: boolean;
  name: string;
  initials: string;
  progress: { chapters_done: number; chapters_total: number };
};

type Pricing = {
  people: number;
  serviceTotalCop: number;
  consularFeeUsd: number;
  firstPersonCop: number;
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
  const [open, setOpen] = useState(false);
  const [isMinor, setIsMinor] = useState(false);
  const [consent, setConsent] = useState(false);
  const [givenNames, setGivenNames] = useState("");
  const [surnames, setSurnames] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardianId, setGuardianId] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/grupo");
    if (!response.ok) return;
    const data = (await response.json()) as { members: Member[]; pricing: Pricing };
    setMembers(data.members);
    setPricing(data.pricing);
    const titular = data.members.find((member) => member.role === "titular");
    setGuardianId(titular?.travelerId ?? null);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/grupo");
      if (!response.ok || cancelled) return;
      const data = (await response.json()) as { members: Member[]; pricing: Pricing };
      if (cancelled) return;
      setMembers(data.members);
      setPricing(data.pricing);
      const titular = data.members.find((member) => member.role === "titular");
      setGuardianId(titular?.travelerId ?? null);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function addMember() {
    setError(null);
    if (isMinor && !consent) {
      setError("Marca la autorización como representante del menor.");
      return;
    }
    const response = await fetch("/api/grupo/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isMinor,
        guardianTravelerId: isMinor ? guardianId : undefined,
        guardianConsent: isMinor ? consent : undefined,
        givenNames: givenNames || undefined,
        surnames: surnames || undefined,
      }),
    });
    const data = (await response.json()) as { error?: string; members?: Member[]; pricing?: Pricing };
    if (!response.ok) {
      setError(data.error ?? "No se pudo agregar a la persona.");
      return;
    }
    if (data.members && data.pricing) {
      setMembers(data.members);
      setPricing(data.pricing);
    } else {
      await refresh();
    }
    setOpen(false);
    setGivenNames("");
    setSurnames("");
    setConsent(false);
    setIsMinor(false);
  }

  async function removeMember(travelerId: string) {
    const response = await fetch(`/api/grupo/members/${travelerId}`, { method: "DELETE" });
    if (response.ok) await refresh();
  }

  const extra = Math.max(0, pricing.people - 1);

  return (
    <ExpedienteShell badge="Grupo familiar" progress={45}>
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Las personas de tu solicitud</h1>
        <p className="ex-subtitle">Cada persona, incluidos los menores, tiene su propio DS-160. Los datos que se repiten se copian entre ustedes.</p>

        <div className="ex-app-grid">
          <div>
            <div className="ex-panel ex-members">
              {members.map((member) => (
                <div key={member.travelerId} className="ex-member">
                  <span className="ex-avatar">{member.initials}</span>
                  <div>
                    <p className="ex-member-name">
                      {member.name} <span className="ex-role-tag">{member.roleLabel}</span>
                    </p>
                    <p className="ex-member-meta">
                      {member.progress.chapters_done} de {member.progress.chapters_total} secciones
                    </p>
                  </div>
                  <div>
                    <div className="ex-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round((member.progress.chapters_done / Math.max(member.progress.chapters_total, 1)) * 100)}%` }} />
                    </div>
                    <span className="ex-member-progress-text">
                      {member.progress.chapters_done}/{member.progress.chapters_total} secciones
                    </span>
                  </div>
                  <div>
                    <Link href={withViajero("/expediente", member.travelerId)} className="ex-member-action">
                      Continuar
                    </Link>
                    {member.role !== "titular" ? (
                      <button type="button" className="ex-member-action" onClick={() => void removeMember(member.travelerId)}>
                        Quitar
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {members.length < 6 ? (
                <button type="button" className="ex-add-row" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
                  <span className="ex-avatar">+</span>
                  <span>
                    <span className="ex-chapter-title">Agregar persona</span>
                    <span className="ex-chapter-desc">Cónyuge, hijo, padre o acompañante. Puedes sumar hasta {6 - members.length} más.</span>
                  </span>
                </button>
              ) : null}
              {open ? (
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
                  <div className="ex-role-options" role="group" aria-label="Tipo de persona" style={{ marginTop: 16 }}>
                    <button type="button" className="ex-role-option" aria-pressed={!isMinor} onClick={() => setIsMinor(false)}>
                      Adulto
                    </button>
                    <button type="button" className="ex-role-option" aria-pressed={isMinor} onClick={() => setIsMinor(true)}>
                      Hijo menor
                    </button>
                  </div>
                  {isMinor ? (
                    <label className="ex-guardian">
                      <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                      <span>Soy su padre, madre o representante legal y autorizo el tratamiento de los datos de este menor para preparar su DS-160.</span>
                    </label>
                  ) : null}
                  {error ? <p className="ex-pay-block">{error}</p> : null}
                  <div className="ex-nav-actions">
                    <button type="button" className="ex-btn-back" onClick={() => setOpen(false)}>
                      Cancelar
                    </button>
                    <button type="button" className="ex-btn-primary" onClick={() => void addMember()}>
                      Agregar al grupo
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            <p className="ex-minor-note">
              Para agregar un hijo menor, su padre, madre o representante debe autorizar el tratamiento de sus datos. De los demás adultos solo ves el avance, no sus respuestas.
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
                {extra > 0 ? (
                  <div className="ex-price-line">
                    <span>
                      {extra} acompañante{extra === 1 ? "" : "s"} · COP 149.000
                    </span>
                    <span className="amt">{formatCop(extra * 149000)}</span>
                  </div>
                ) : null}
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
                  Tasa consular aparte · <span className="ex-mono">USD 185 × {pricing.people}</span>. Cada persona la paga directo en el portal oficial.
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
