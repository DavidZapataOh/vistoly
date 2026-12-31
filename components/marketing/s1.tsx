"use client";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Encaje, IArrow, ICheck, MOTIVOS, motivoStore, useMotivo, usePara, type EncajeState } from "./shared";

/* ---------- Hero restaurado (v2, deploy dpl_EVtNoQ1zUhz2ZcrbND5nXK57LJXd) ---------- */
const HERO: Record<string, { a: string; b: string; s: React.ReactNode }> = {
  "": { a: "Tu visa americana.", b: "Sin errores ni tramitadores.", s: <>Respondes preguntas simples en español. Vistoly arma tu <span className="whitespace-nowrap">DS-160</span> coherente y te avisa cuando se abre una cita antes.</> },
  cita: { a: "Tu cita americana.", b: "Más cerca, sin tramitadores.", s: <>Vigilamos los cupos que libera la Embajada y tú confirmas en tu propia cuenta. Mientras tanto, tu <span className="whitespace-nowrap">DS-160</span> queda listo.</> },
  familia: { a: "Toda la familia.", b: "Un solo trámite, sin tramitadores.", s: <>Un perfil por persona. Lo que comparten se llena una vez, en español, y se revisa entre todos.</> },
  "segundo-intento": { a: "Una negación no es para siempre.", b: "Revisa qué no cuadró.", s: <>Revisemos juntos qué se contradijo, sin juzgarte, antes de volver a pagar la tasa de USD 185.</> },
  negocio: { a: "Tu visa de negocios.", b: "Sin errores ni tramitadores.", s: <>Te preguntamos en el español de todos los días y armamos tu <span className="whitespace-nowrap">DS-160</span> en inglés. Tú apruebas cada campo.</> },
};

export function Hero() {
  const para = usePara();
  const copy = HERO[para] ?? HERO[""];
  return (
    <section className="relative overflow-hidden bg-papel" aria-labelledby="hero-h">
      <div className="container-r relative z-10 flex flex-col items-center pt-12 text-center md:pt-16">
        <h1 id="hero-h" className="display text-[clamp(2.6rem,6.4vw,5.5rem)] leading-[1.04] tracking-[-0.03em]">
          <span className="block">{copy.a}</span>
          <span className="block text-tinta-2">{copy.b}</span>
        </h1>
        <p className="mt-5 max-w-[36ch] text-balance text-[17px] leading-[1.55] text-tinta-2 md:mt-6 md:max-w-[62ch] md:text-[18px] lg:max-w-none lg:whitespace-nowrap">{copy.s}</p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <Link href="/escaner" className="inline-flex min-h-[52px] min-w-[290px] cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-petroleo px-6 text-[16px] font-medium text-papel shadow-[0_8px_20px_-10px_rgb(11_83_81/0.6)] transition-[background-color,transform] duration-200 hover:bg-petroleo-700 active:scale-[0.98]">
            Probar diagnóstico gratis <IArrow size={18} />
          </Link>
          <p className="font-mono text-[12.5px] tracking-[-0.01em] text-tinta-2 tnum">Gratis · 2 minutos · Sin tarjeta</p>
        </div>
      </div>
      <div className="relative mt-4 md:-mt-[19vw]">
        <div className="art-fade relative h-[460px] w-full overflow-hidden md:h-auto md:aspect-[16/9] md:overflow-visible">
          <div className="absolute bottom-0 left-1/2 h-[620px] w-[1102px] -translate-x-1/2 md:inset-0 md:h-full md:w-full md:translate-x-0">
            <Image src="/art/hero-vistoly-world.webp" alt="Grabado de montañas colombianas con palmas de cera que bajan hacia el mar, con un sol dorado naciendo en el horizonte" fill priority sizes="100vw" className="object-cover object-center" />
          </div>
        </div>
        <div className="container-r pointer-events-none absolute inset-0">
          <div className="relative h-full">
            <article aria-label="Así respondes en Vistoly" className="float-slow pointer-events-auto absolute bottom-[3%] left-0 w-[min(330px,88vw)] rounded-[22px] border border-[#0f1c1d14] bg-blanco/95 p-5 text-left shadow-e2 backdrop-blur-sm md:bottom-[24%] md:left-[1%] md:w-[340px]">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[12px] uppercase tracking-[0.06em] text-tinta-2">Tu respuesta · en español</span>
                <span className="font-mono text-[12px] text-tinta-3 tnum">2 de 12</span>
              </div>
              <p className="mt-3 text-[15px] text-tinta-2">¿Cuánto dura tu viaje?</p>
              <p className="display mt-0.5 text-[24px] leading-[1.04] tracking-[-0.03em]">10 días · Turismo</p>
              <ul className="mt-4 space-y-2 border-t border-[#0f1c1d14] pt-4 text-[14.5px]">
                {["Coincide con tu carta laboral", "Fechas coherentes", "Traducido al DS-160"].map((t) => (
                  <li key={t} className="flex items-center gap-2.5"><span className="text-exito"><ICheck size={16} /></span>{t}</li>
                ))}
              </ul>
            </article>
            <div className="float-slower pointer-events-auto absolute right-0 top-[18%] flex items-center gap-3 rounded-full border border-[#0f1c1d14] bg-blanco/95 py-3 pl-4 pr-5 shadow-e2 backdrop-blur-sm md:bottom-[42%] md:right-[2%] md:top-auto">
              <span className="sol" aria-hidden="true" />
              <span className="text-left text-[14px] font-medium leading-tight md:text-[15px]">
                Cita adelantada
                <span className="block font-mono text-[12px] font-normal text-tinta-2 md:inline md:text-[12.5px]"><span className="hidden md:inline"> · </span>11 meses antes · Bogotá</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- Recorrido restaurado (v3, deploy dpl_3r8P4ExueFBzzkUM89cbHjb69xLq), cards alineadas al contenido ---------- */
const STEPS: { t: string; href: string; ui: React.ReactNode }[] = [
  { t: "Escaneas tu pasaporte", href: "#pasaporte", ui: (
    <div className="relative mx-auto h-16 w-24 rounded-md bg-petroleo-100">
      <span className="absolute left-1 top-1 h-3 w-3 border-l-2 border-t-2 border-petroleo" /><span className="absolute right-1 top-1 h-3 w-3 border-r-2 border-t-2 border-petroleo" />
      <span className="absolute bottom-1 left-1 h-3 w-3 border-b-2 border-l-2 border-petroleo" /><span className="absolute bottom-1 right-1 h-3 w-3 border-b-2 border-r-2 border-petroleo" />
      <span className="absolute inset-x-3 top-1/2 h-0.5 bg-mango" />
    </div>) },
  { t: "Respondes en español", href: "#termometro", ui: (
    <div className="mx-auto grid w-28 gap-1.5"><span className="rounded-sm border border-linea bg-blanco px-2 py-1 text-[12px]">Turismo</span><span className="rounded-sm border-2 border-petroleo bg-petroleo-100 px-2 py-1 text-[12px] font-semibold">Ver a mi familia</span></div>) },
  { t: "El Termómetro revisa", href: "#termometro", ui: (
    <div className="mx-auto grid w-28 gap-1.5">{[[100, "bg-mango"], [70, "bg-mango"], [100, "bg-mango"], [40, "bg-alerta"]].map(([w, c], i) => <span key={i} className="h-1.5 rounded-full bg-linea"><span className={"block h-1.5 rounded-full " + c} style={{ width: w + "%" }} /></span>)}</div>) },
  { t: "Apruebas tu DS-160", href: "#termometro", ui: (
    <div className="mx-auto w-[140px] rounded-sm border border-linea bg-blanco p-2 text-left font-mono text-[11px] leading-tight"><p className="text-tinta-2">LENGTH OF STAY</p><p className="font-medium">15 DAYS</p><p className="mt-1 whitespace-nowrap text-petroleo">✓ Aprobado por ti</p></div>) },
  { t: "Practicas la entrevista", href: "#entrevista", ui: (
    <div className="mx-auto w-32 rounded-[12px] rounded-bl-sm bg-petroleo px-2.5 py-2 text-left text-[12px] leading-snug text-niebla">¿Cuánto tiempo se va a quedar?</div>) },
  { t: "Vigilamos tu cita", href: "#radar", ui: (
    <div className="mx-auto grid w-28 grid-cols-7 gap-1">{Array.from({ length: 21 }).map((_, i) => <span key={i} className={"h-2.5 rounded-[3px] " + (i === 9 ? "bg-mango" : "bg-linea")} />)}</div>) },
];

export function Recorrido() {
  return (
    <section id="recorrido" className="bg-papel pb-[72px] pt-10 md:pb-28 md:pt-16" aria-labelledby="rec-h">
      <div className="container-r">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h2 id="rec-h" className="max-w-[16ch] text-[34px] leading-[1.05] tracking-[-0.025em] md:text-[52px]" style={{ fontWeight: 700 }}>De la primera pregunta a tu cita.</h2>
          <p className="max-w-[34ch] text-[17px] text-tinta-2">Todo lo que hoy está regado entre formularios, asesores y bots, en un solo lugar.</p>
        </div>
        <ol className="no-scrollbar -mx-5 mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 md:grid-cols-3 lg:grid-cols-6">
          {STEPS.map((s, i) => (
            <li key={s.t} className="flex w-[46%] shrink-0 snap-start sm:w-auto">
              <Link href={s.href} className="group flex w-full flex-col justify-between gap-6 rounded-[22px] border border-linea bg-blanco p-4 transition-colors hover:border-petroleo">
                <span className="font-mono text-[12px] text-tinta-2 tnum">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex h-20 items-center">{s.ui}</span>
                <span className="text-[15px] font-semibold leading-snug text-tinta group-hover:text-petroleo">{s.t}</span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------- Termómetro restaurado (v3), tarjeta DS-160 en papel de alto contraste ---------- */
type Status = "Sólido" | "Revisar" | "Falta";
const DIAS = [7, 15, 30];
const PAGA = [{ k: "Yo mismo", en: "SELF" }, { k: "Un familiar", en: "OTHER PERSON" }, { k: "Mi empresa", en: "COMPANY / ORGANIZATION" }];

function Opt({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={"min-h-[48px] rounded-[14px] border px-4 text-left text-[15px] transition-colors duration-200 " + (on ? "border-petroleo bg-petroleo-100 font-semibold text-tinta" : "border-linea bg-blanco text-tinta hover:border-petroleo")}>{children}</button>
  );
}

function Meter({ label, status, note, w }: { label: string; status: Status; note: string; w: string }) {
  const tone = status === "Revisar" ? "text-alerta" : status === "Falta" ? "text-tinta-2" : "text-tinta";
  const bar = status === "Sólido" ? "bg-mango" : status === "Revisar" ? "bg-alerta" : "bg-niebla-2";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3"><span className="text-[15px] font-semibold">{label}</span><span className={"text-[14px] font-semibold " + tone}>{status}</span></div>
      <div className="mt-2 h-2 rounded-full bg-linea"><motion.div className={"h-2 rounded-full " + bar} animate={{ width: w }} transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }} /></div>
      <p className="mt-1.5 text-[13px] text-tinta-2">{note}</p>
    </div>
  );
}

export function Termometro() {
  const motivo = useMotivo();
  const [dias, setDias] = useState<number | null>(30);
  const [paga, setPaga] = useState<number | null>(null);
  const permiso = 15;
  const clash = dias !== null && dias > permiso;
  const st = useMemo(() => ({
    coh: (dias === null ? "Falta" : clash ? "Revisar" : "Sólido") as Status,
    fin: (paga === null ? "Falta" : paga === 1 ? "Revisar" : "Sólido") as Status,
  }), [dias, clash, paga]);
  const encaje: EncajeState = clash ? "alert" : paga !== null && dias !== null ? "aligned" : "listening";
  const ds: [string, string, boolean][] = [
    ["Purpose of trip", motivo === 3 ? "TOURISM / PLEASURE (B2)" : MOTIVOS[motivo].en, false],
    ["Intended length of stay", dias === null ? "—" : dias + " DAYS" + (clash ? "  ⚠" : ""), clash],
    ["Person paying for your trip", paga === null ? "—" : PAGA[paga].en, false],
  ];
  return (
    <section id="termometro" className="bg-blanco py-[72px] md:py-28" aria-labelledby="ter-h">
      <div className="container-r">
        <h2 id="ter-h" className="max-w-[18ch] text-[34px] leading-[1.05] tracking-[-0.025em] md:text-[56px]" style={{ fontWeight: 700 }}>Lo difícil no es llenar. Es que todo cuadre.</h2>
        <p className="mt-4 max-w-[44ch] text-[17px] text-tinta-2">Elige tus respuestas y mira cómo las leería un cónsul. Un formulario en inglés no te avisa; Vistoly sí.</p>
        <div className="mt-10 grid gap-4 lg:grid-cols-[1.05fr_1fr_0.9fr]">
          <div className="rounded-[22px] border border-linea bg-papel p-5 md:p-6">
            <div className="flex items-center justify-between"><span className="font-mono text-[12px] text-tinta-2">PREGUNTA 1 DE 3</span></div>
            <p className="mt-2 text-[19px] font-semibold">¿Para qué viajas?</p>
            <div className="mt-3 grid grid-cols-2 gap-2">{MOTIVOS.map((m, i) => <Opt key={m.k} on={motivo === i} onClick={() => motivoStore.set(i)}>{i === 3 ? "Compras" : m.k}</Opt>)}</div>
            <p className="mt-6 text-[19px] font-semibold">¿Cuántos días te vas?</p>
            <p className="mt-1 text-[14px] text-tinta-2">Tu carta laboral dice que tienes <b className="text-tinta">15 días</b> de vacaciones.</p>
            <div className="mt-3 grid grid-cols-3 gap-2">{DIAS.map((d) => <Opt key={d} on={dias === d} onClick={() => setDias(d)}>{d} días</Opt>)}</div>
            <p className="mt-6 text-[19px] font-semibold">¿Quién paga el viaje?</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">{PAGA.map((p, i) => <Opt key={p.k} on={paga === i} onClick={() => setPaga(i)}>{p.k}</Opt>)}</div>
          </div>

          <div className="rounded-[22px] border border-linea bg-blanco p-5 shadow-e2 md:p-6">
            <div className="flex items-center gap-3"><Encaje state={encaje} size={44} /><div><p className="text-[17px] font-semibold">Tu Termómetro</p><p className="text-[13px] text-tinta-2">Se mueve con cada respuesta</p></div></div>
            <div className="mt-6 grid gap-5">
              <Meter label="Plan de viaje" status="Sólido" w="100%" note="Motivo claro y creíble." />
              <Meter label="Coherencia" status={st.coh} w={st.coh === "Revisar" ? "55%" : st.coh === "Falta" ? "8%" : "100%"} note={clash ? "Tus fechas chocan con tu permiso." : "Tus datos dicen lo mismo."} />
              <Meter label="Finanzas" status={st.fin} w={st.fin === "Falta" ? "8%" : st.fin === "Revisar" ? "55%" : "100%"} note={paga === 1 ? "Mostraremos quién es y cómo lo respalda." : "Quién paga y con qué."} />
              <Meter label="Arraigo" status="Falta" w="8%" note="Lo que te hace volver: lo vemos en tu diagnóstico." />
            </div>
            <AnimatePresence initial={false}>
              {clash && (
                <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="mt-6 rounded-[14px] border border-alerta/30 bg-mango-100 p-4">
                  <p className="text-[15px] font-semibold text-tinta">Esto no cuadra</p>
                  <p className="mt-1 text-[14px] leading-snug text-tinta">Dices que viajas {dias} días y tu jefe te dio 15. Ajustemos una de las dos.</p>
                  <button type="button" onClick={() => setDias(15)} className="mt-3 inline-flex min-h-[44px] items-center text-[14px] font-semibold text-petroleo underline underline-offset-4">Ajustar a 15 días</button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex flex-col rounded-[22px] border border-linea bg-papel p-5 text-tinta md:p-6">
            <p className="font-mono text-[13px] font-medium tracking-[0.04em] text-petroleo">TU DS-160 · EN INGLÉS</p>
            <dl className="mt-5 grid gap-5 font-mono">
              {ds.map(([k, v, warn]) => (
                <div key={k} className="border-t border-linea pt-4">
                  <dt className="text-[13px] text-tinta-2">{k}</dt>
                  <dd className="mt-1 min-h-[26px] text-[17px] font-semibold">
                    <AnimatePresence mode="wait"><motion.span key={v} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={warn ? "text-alerta" : "text-petroleo"}>{v}</motion.span></AnimatePresence>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 border-t border-linea pt-4 text-[15px] leading-snug text-tinta">Tú respondes en español. Vistoly escribe en inglés y tú apruebas cada campo antes de enviar.</p>
          </div>
        </div>
        <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <Link href="/escaner" className="inline-flex h-[52px] items-center justify-center gap-2 rounded-[10px] bg-petroleo px-6 text-[16px] font-semibold text-niebla transition-colors duration-200 hover:bg-petroleo-700">Seguir con mi diagnóstico gratis<IArrow size={18} /></Link>
          <p className="text-[14px] text-tinta-2">Son 12 preguntas más. No pedimos tu pasaporte todavía.</p>
        </div>
      </div>
    </section>
  );
}
