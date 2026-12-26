"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Cta, Encaje, IArrow, ICheck, IMinus, IPlus } from "./shared";

const ROWS = [
  ["¿Te explica qué no cuadra y por qué?", "No: el formulario no avisa", "“Llénalo así y ya”", "Sí, con tus datos y sin regaños"],
  ["¿Ves el precio total antes de pagar?", "Sí, pero no sabes si quedó bien", "“Depende”", "Sí, desglosado en 3 líneas"],
  ["¿Te cobra la tasa consular?", "La pagas tú", "Suele pedirla a su cuenta", "Nunca. Los USD 185 los pagas tú"],
  ["¿Promete aprobación o cita en una semana?", "—", "Con frecuencia", "Nunca. Nadie puede"],
  ["¿Declara que te ayudó en el DS-160?", "No aplica", "No se menciona", "Sí, con honestidad"],
];
/* Comparativa restaurada (v3, deploy dpl_3r8P4ExueFBzzkUM89cbHjb69xLq) */
export function Comparativa() {
  return (
    <section id="comparar" className="bg-blanco py-[72px] md:py-28" aria-labelledby="cmp-h">
      <div className="container-r">
        <h2 id="cmp-h" className="max-w-[18ch] text-[34px] leading-[1.05] tracking-[-0.025em] md:text-[52px]" style={{ fontWeight: 700 }}>Cinco preguntas para cualquier servicio.</h2>
        <p className="mt-4 max-w-[40ch] text-[17px] text-tinta-2">Incluidos nosotros.</p>
        <div className="mt-10 hidden overflow-hidden rounded-[22px] border border-linea md:block">
          <table className="w-full text-left text-[15px]">
            <thead className="bg-papel text-[14px] text-tinta-2"><tr>
              <th scope="col" className="p-5 font-medium">Pregunta</th>
              <th scope="col" className="p-5 font-medium">Hacerlo solo</th>
              <th scope="col" className="p-5 font-medium">Tramitador informal</th>
              <th scope="col" className="bg-petroleo p-5 font-semibold text-niebla">Vistoly</th>
            </tr></thead>
            <tbody>{ROWS.map((r) => (
              <tr key={r[0]} className="border-t border-linea">
                <th scope="row" className="p-5 font-semibold">{r[0]}</th>
                <td className="p-5 text-tinta-2">{r[1]}</td>
                <td className="p-5 text-tinta-2">{r[2]}</td>
                <td className="bg-petroleo-100 p-5 font-semibold"><span className="flex items-center gap-2"><Encaje size={18} />{r[3]}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-8 grid gap-3 md:hidden">
          {ROWS.map((r) => (
            <div key={r[0]} className="rounded-[22px] border border-linea bg-papel p-4">
              <p className="text-[16px] font-semibold">{r[0]}</p>
              <p className="mt-2 text-[14px] text-tinta-2">Tramitador informal: {r[2]}</p>
              <p className="mt-2 flex items-center gap-2 text-[15px] font-semibold text-petroleo"><Encaje size={18} />{r[3]}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[13px] text-tinta-2">Comparación general de prácticas del mercado, no referida a ninguna empresa en particular.</p>
      </div>
    </section>
  );
}

const fmt = (n: number) => "COP " + n.toLocaleString("es-CO");
function Line({ k, v, strong = false }: { k: React.ReactNode; v: string; strong?: boolean }) {
  return <div className={"flex items-baseline gap-3 py-2 " + (strong ? "font-semibold" : "")}><dt className="min-w-0">{k}</dt><span className="leader" aria-hidden="true" /><dd className="whitespace-nowrap font-mono text-[15px] tnum">{v}</dd></div>;
}
export function Precios() {
  const [n, setN] = useState(2);
  const [cita, setCita] = useState(false);
  const titular = 199000, extra = 149000, grupo = 100000;
  const ahorro = (n - 1) * (titular - extra);
  const total = titular + (n - 1) * extra + (cita ? grupo : 0);
  return (
    <section id="precios" className="bg-petroleo text-niebla" aria-labelledby="pre-h">
      <div className="wrap grid gap-14 py-24 md:py-32 lg:grid-cols-[1fr_1fr] lg:gap-20">
        <div>
          <h2 id="pre-h" className="d-1 max-w-[11ch]">Un precio claro. Sin letra pequeña.</h2>
          <p className="mt-6 max-w-[38ch] text-[18px] leading-relaxed text-niebla-p">Pagas cuando tu DS-160 queda listo. Cada acompañante paga menos.</p>
          <ul className="mt-12 max-w-[440px] border-t border-linea-p text-[17px]">
            {["DS-160 revisado campo a campo, en inglés", "Termómetro de Coherencia y alertas", "Práctica de entrevista con tus respuestas", "Panel familiar coordinado", "Segundo intento gratis si te niegan la visa"].map((t) => (
              <li key={t} className="flex items-center gap-4 border-b border-linea-p py-4"><ICheck size={20} className="shrink-0 text-mango" />{t}</li>
            ))}
          </ul>
        </div>

        <div className="self-start bg-papel px-6 pb-8 pt-7 text-tinta md:px-10 md:pb-10 md:pt-9">
          <div className="flex items-center justify-between gap-4 border-b border-tinta/15 pb-6">
            <p className="text-[18px] font-semibold">¿Cuántas personas viajan?</p>
            <div className="flex items-center" role="group" aria-label="Número de personas">
              <button type="button" aria-label="Quitar persona" onClick={() => setN(Math.max(1, n - 1))} disabled={n === 1} className="grid h-12 w-12 place-items-center rounded-sm border border-tinta/25 hover:border-petroleo disabled:opacity-35"><IMinus /></button>
              <span className="display w-14 text-center text-[36px] leading-none tnum" aria-live="polite">{n}</span>
              <button type="button" aria-label="Agregar persona" onClick={() => setN(Math.min(6, n + 1))} disabled={n === 6} className="grid h-12 w-12 place-items-center rounded-sm border border-tinta/25 hover:border-petroleo disabled:opacity-35"><IPlus /></button>
            </div>
          </div>
          <label className="flex cursor-pointer items-start justify-between gap-4 border-b border-tinta/15 py-5">
            <span><span className="block text-[16px] font-semibold">Quiero adelantar mi cita</span><span className="mt-0.5 block text-[14px] text-tinta-2">Opcional. Solo pagas si confirmas una cita más cercana.</span></span>
            <input type="checkbox" checked={cita} onChange={(e) => setCita(e.target.checked)} className="peer sr-only" />
            <span aria-hidden="true" className={"relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-petroleo " + (cita ? "bg-petroleo" : "bg-tinta/20")}>
              <span className={"absolute top-1 h-5 w-5 rounded-full bg-blanco transition-transform " + (cita ? "translate-x-6" : "translate-x-1")} />
            </span>
          </label>
          <dl className="mt-4 text-[16px]">
            <Line k="DS-160 y preparación · titular" v={fmt(titular)} />
            {n > 1 && <Line k={(n - 1) + " acompañante" + (n > 2 ? "s" : "") + " × 149.000"} v={fmt((n - 1) * extra)} />}
            {cita && <Line k="Adelantar cita · todo el grupo" v={fmt(grupo)} />}
          </dl>
          {ahorro > 0 && <p className="mt-3 flex items-baseline justify-between gap-3 bg-mango px-3 py-2.5 text-[15px] font-semibold"><span>Ahorras por acompañantes</span><span className="whitespace-nowrap font-mono tnum">{fmt(ahorro)}</span></p>}
          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-t-2 border-tinta pt-5">
            <span className="text-[15px] text-tinta-2">Total a Vistoly</span>
            <span className="display whitespace-nowrap text-[44px] leading-none tracking-[-0.03em] tnum md:text-[56px]">{fmt(total)}</span>
          </div>
          <p className="mt-6 border-y border-tinta/15 py-4 text-[15px] leading-relaxed">Tasa consular: <b className="font-mono font-medium tnum">USD {185 * n}</b> ({n} × USD 185). La pagas tú, directo en el portal oficial. Nunca pasa por nosotros.</p>
          <p className="mt-4 text-[13px] leading-relaxed text-tinta-2">Servicio SaaS excluido de IVA. Retracto de 5 días hábiles hasta que se genere tu DS-160 final. Pagos por Bold: PSE, Nequi, Daviplata, Botón Bancolombia o tarjetas Visa/Mastercard.</p>
          <Cta className="mt-7 w-full">Empezar gratis</Cta>
        </div>
      </div>
    </section>
  );
}

const FAQ = [
  ["¿Me garantizan la visa?", "No. Nadie puede, y quien lo prometa no dice la verdad. Te ayudamos a llegar con un DS-160 coherente y bien preparado. La decisión es siempre del cónsul."],
  ["¿Y si la IA se equivoca?", "Por eso tú apruebas cada campo antes de enviar. Ves el campo en inglés con su traducción y Vistoly te avisa si algo no cuadra. Nada se envía sin tu visto bueno."],
  ["¿Qué hacen con mi pasaporte y mis datos?", "Los usamos solo para preparar tu solicitud, con tu autorización previa y expresa (Ley 1581 de 2012). El pasaporte se pide aparte, va cifrado y puedes borrar todo cuando quieras."],
  ["¿Adelantar la cita es legal?", "El radar solo vigila y reprograma dentro de tu propia cuenta, con tu confirmación. No usamos contactos ni influencia y no prometemos fechas. Puedes pausarlo cuando quieras."],
  ["¿Pago la tasa consular a Vistoly?", "No. Los USD 185 por persona los pagas tú en el portal oficial. Nosotros solo cobramos nuestro servicio, desglosado antes de pagar."],
  ["¿Cómo funciona el segundo intento gratis?", "Si te niegan la visa, revisamos contigo qué se contradijo y preparamos tu siguiente solicitud sin costo de servicio. La tasa consular se vuelve a pagar aparte."],
  ["¿Sirve para renovar o si ya me negaron?", "Sí. Hay caminos para primera visa, renovación, familias y segundo intento después de una negación 214(b)."],
  ["¿Vistoly es de la Embajada?", "No. Somos un servicio privado, sin afiliación a la Embajada ni al Gobierno de EE. UU. Declaramos con honestidad en tu DS-160 que te ayudamos a prepararlo."],
];
export function Preguntas() {
  return (
    <section id="preguntas" className="bg-papel pb-24 pt-20 md:pb-32 md:pt-28" aria-labelledby="faq-h">
      <div className="wrap grid gap-12 lg:grid-cols-[0.75fr_1.25fr] lg:gap-20">
        <h2 id="faq-h" className="d-1 max-w-[9ch] lg:sticky lg:top-28 lg:self-start">Lo que todos preguntan.</h2>
        <div className="border-t border-tinta/20">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group border-b border-tinta/20">
              <summary className="flex min-h-[76px] cursor-pointer items-center justify-between gap-6 py-4 text-[19px] font-semibold md:text-[21px]">{q}<IPlus size={22} className="shrink-0 text-petroleo transition-transform duration-200 group-open:rotate-45" /></summary>
              <p className="max-w-[62ch] pb-7 text-[17px] leading-relaxed text-tinta-2">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Cierre() {
  return (
    <section className="relative overflow-hidden bg-noche text-niebla" aria-labelledby="cie-h">
      <div className="relative mx-auto flex w-full max-w-[1600px] flex-col sm:block sm:aspect-[16/10] lg:aspect-[16/9]">
        <div className="relative order-2 aspect-[4/3] w-full sm:absolute sm:inset-0 sm:aspect-auto">
          <Image src="/art2/closing-field.webp" alt="Grabado de un arco colonial que enmarca un amanecer sobre el mar" fill sizes="100vw" className="object-cover object-bottom" />
        </div>
        <div className="relative order-1 px-6 pt-20 text-center sm:absolute sm:inset-x-0 sm:top-[12%] sm:px-8 sm:pt-0">
          <h2 id="cie-h" className="d-1 mx-auto max-w-[13ch]">Dos minutos y sabes por dónde empezar.</h2>
          <p className="mx-auto mt-5 max-w-[36ch] text-[17px] leading-relaxed text-niebla-2 md:text-[18px]">Gratis, sin cuenta y sin pasaporte. Hoy, visa americana desde Colombia. Después, más destinos.</p>
          <Cta tone="mango" className="mt-8">Empezar mi diagnóstico gratis</Cta>
        </div>
      </div>
    </section>
  );
}

export function AgenciasBand() {
  return (
    <section className="bg-papel" aria-labelledby="ag-h">
      <div className="wrap grid items-center gap-10 py-20 md:grid-cols-[1fr_1fr] md:py-24">
        <div className="relative aspect-[16/9] w-full bg-papel">
          <Image src="/art2/agencias.webp" alt="Grabado de un escritorio de agencia de viajes junto a una ventana" fill sizes="(min-width: 768px) 50vw, 100vw" className="object-cover mix-blend-multiply" />
        </div>
        <div>
          <h2 id="ag-h" className="d-2 max-w-[14ch]">¿Tienes una agencia de viajes con RNT?</h2>
          <p className="mt-5 max-w-[40ch] text-[18px] leading-relaxed text-tinta-2">Tus clientes llenan su DS-160 solos y tú ves el avance. Ganas comisión por cada trámite.</p>
          <Link href="/agencias" className="mt-8 inline-flex min-h-[44px] items-center gap-3 border-b-2 border-petroleo pb-1 text-[17px] font-semibold text-petroleo">Conocer Vistoly para agencias<IArrow size={18} /></Link>
        </div>
      </div>
    </section>
  );
}
