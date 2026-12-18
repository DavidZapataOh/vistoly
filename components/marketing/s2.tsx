"use client";
import Image from "next/image";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cta, Encaje, IArrow, ICheck, IErase, IKey, ILock, usePara } from "./shared";

/* ---------- Pasaporte + Ley 1581 (campo petróleo, grabado a sangre) ---------- */
const FIELDS = [["Apellidos", "GÓMEZ RÍOS"], ["Nombres", "LAURA"], ["Nacimiento", "14 MAR 1997"], ["Pasaporte", "AX••••••21"], ["Vence", "08 OCT 2034"]];
function Box({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-2 text-[15px] text-niebla">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className={"mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[3px] border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-mango " + (on ? "border-mango bg-mango text-tinta" : "border-niebla-p/70")}>{on && <ICheck size={14} />}</span>
      <span>{children}</span>
    </label>
  );
}
export function Pasaporte() {
  const [phase, setPhase] = useState<"idle" | "scanned" | "deleted">("idle");
  const [c1, setC1] = useState(false);
  const [c2, setC2] = useState(false);
  return (
    <section id="pasaporte" className="relative overflow-hidden bg-petroleo text-niebla" aria-labelledby="pas-h">
      <div className="grid lg:grid-cols-2">
        <div className="relative h-[420px] sm:h-[560px] lg:h-auto lg:min-h-[860px]">
          <Image src="/art2/scan-field.webp" alt="Grabado de unas manos que escanean una libreta con el celular, con el marco de lectura en mango" fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover object-bottom" />
          {phase === "idle" && <span aria-hidden="true" className="absolute left-[24%] right-[32%] top-[58%] h-[2px] bg-mango" style={{ animation: "scanline 2.4s cubic-bezier(0.65,0,0.35,1) infinite alternate", ["--scan-h" as string]: "110px" }} />}
        </div>
        <div className="px-5 pb-20 pt-4 md:px-10 lg:px-16 lg:py-28">
          <h2 id="pas-h" className="d-1 max-w-[12ch]">Tu pasaporte, sin digitar.</h2>
          <p className="mt-6 max-w-[40ch] text-[18px] leading-relaxed text-niebla-p">Lo escaneas con la cámara y los datos se llenan solos. Te lo pedimos después de ver valor, con un permiso aparte.</p>

          <div className="mt-12 border-t lg:min-h-[230px] border-linea-p pt-6">
            <AnimatePresence mode="wait">
              {phase === "idle" && (
                <motion.div key="i" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <p className="text-[16px] text-niebla-p">Apunta la cámara a la página de tus datos.</p>
                  <button type="button" onClick={() => setPhase("scanned")} className="mt-6 inline-flex h-[54px] items-center gap-6 rounded-sm bg-papel pl-5 pr-4 text-[16px] font-semibold text-petroleo hover:bg-blanco">Escanear pasaporte<IArrow /></button>
                </motion.div>
              )}
              {phase === "scanned" && (
                <motion.div key="s" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <dl className="grid grid-cols-2 gap-x-8 font-mono text-[14px] sm:grid-cols-3">
                    {FIELDS.map(([k, v], i) => (
                      <motion.div key={k} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} className="border-b border-linea-p py-3">
                        <dt className="text-[12px] text-niebla-p">{k}</dt><dd className="mt-0.5 text-niebla">{v}</dd>
                      </motion.div>
                    ))}
                  </dl>
                  <div className="mt-5">
                    <Box on={c1} onChange={setC1}>Autorizo usar mis datos para preparar mi solicitud.</Box>
                    <Box on={c2} onChange={setC2}>Autorizo, aparte, el tratamiento de mi pasaporte (dato sensible).</Box>
                  </div>
                  <button type="button" onClick={() => { setPhase("deleted"); setC1(false); setC2(false); }} className="mt-4 inline-flex min-h-[44px] items-center gap-2 text-[15px] font-semibold text-mango underline">
                    <IErase size={18} />Borrar mis datos</button>
                </motion.div>
              )}
              {phase === "deleted" && (
                <motion.div key="d" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <p className="display text-[30px] leading-tight">Listo. Borramos todo.</p>
                  <p className="mt-2 text-[16px] text-niebla-p">Sin preguntas y sin copias guardadas.</p>
                  <button type="button" onClick={() => setPhase("idle")} className="mt-4 min-h-[44px] text-[15px] font-semibold text-niebla underline">Volver a escanear</button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <ul className="mt-10 grid gap-6 sm:grid-cols-3">
            {[[ILock, "Permiso aparte para datos sensibles"], [IKey, "Cifrado y acceso restringido"], [IErase, "Borras todo en un clic"]].map(([I, t]) => {
              const Ic = I as typeof ILock;
              return <li key={t as string} className="text-[15px] leading-snug text-niebla"><Ic size={24} className="mb-3 text-petroleo-claro" />{t as string}</li>;
            })}
          </ul>
          <p className="mt-8 text-[14px] text-niebla-p">Según la Ley 1581 de 2012. Nunca vendemos tus datos.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- Entrevista ---------- */
const QS = [
  { q: "¿Cuánto tiempo se va a quedar?", ds: "15 DAYS", a: [
    { t: "Unas semanas, depende de cómo me vaya.", ok: false, why: "Suena abierto y no coincide con tu formulario." },
    { t: "15 días, del 3 al 18 de julio. Es lo que tengo de vacaciones.", ok: true, why: "Concreta y coherente con tu DS-160 y tu carta laboral." }] },
  { q: "¿Quién paga su viaje?", ds: "SELF", a: [
    { t: "Yo, con mi salario. Llevo 4 años en la misma empresa.", ok: true, why: "Corta, cierta y conecta con tu arraigo." },
    { t: "Pues… un primo allá me va a ayudar con algo.", ok: false, why: "Contradice tu formulario y abre dudas nuevas." }] },
  { q: "¿Qué hace en Colombia?", ds: "MARKETING ANALYST", a: [
    { t: "Trabajo en una empresa, pero estoy buscando otras cosas.", ok: false, why: "Debilita tu razón para volver." },
    { t: "Soy analista de marketing y vuelvo a trabajar el 21 de julio.", ok: true, why: "Clara y muestra que regresas." }] },
];
export function Entrevista() {
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const q = QS[i];
  const chosen = pick === null ? null : q.a[pick];
  return (
    <section id="entrevista" className="relative overflow-hidden bg-papel pb-24 pt-20 md:pb-32 md:pt-28" aria-labelledby="ent-h">
      <div className="pointer-events-none absolute right-0 top-0 hidden h-full w-[34%] lg:block" aria-hidden="true">
        <Image src="/art2/chapter-clarity.webp" alt="" fill sizes="34vw" className="fade-left object-cover object-left mix-blend-multiply" />
      </div>
      <div className="wrap relative">
        <h2 id="ent-h" className="d-2 max-w-[18ch]">Ensaya la entrevista con tus propias respuestas.</h2>
        <p className="mt-5 max-w-[44ch] text-[18px] leading-relaxed text-tinta-2">Las preguntas salen de tu DS-160. Ves qué respuesta es clara y cuál genera dudas, en silencio y desde tu casa. Gratis.</p>

        <div className="mt-16 max-w-[820px]">
          <div className="flex flex-wrap items-baseline justify-between gap-3 font-mono text-[13px] text-tinta-2">
            <span className="tnum">Pregunta {i + 1} de {QS.length}</span>
            <span>Tu DS-160 dice: <b className="font-medium text-petroleo">{q.ds}</b></span>
          </div>
          <AnimatePresence mode="wait">
            <motion.p key={q.q} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.28 }}
              className="display mt-5 text-[clamp(2.2rem,5vw,4.4rem)] leading-[0.98] tracking-[-0.035em] text-petroleo">“{q.q}”</motion.p>
          </AnimatePresence>
          <div className="mt-10 border-t border-tinta/15" role="radiogroup" aria-label="Tu respuesta">
            {q.a.map((a, k) => (
              <button key={a.t} type="button" role="radio" aria-checked={pick === k} onClick={() => setPick(k)}
                className={"flex w-full items-start gap-4 border-b border-tinta/15 py-5 text-left text-[18px] leading-snug transition-colors md:text-[20px] " + (pick === k ? "text-tinta" : "text-tinta-2 hover:text-tinta")}>
                <span className={"mt-2 h-2.5 w-2.5 shrink-0 rounded-full " + (pick === k ? (a.ok ? "bg-petroleo" : "bg-alerta") : "bg-linea")} />{a.t}
              </button>
            ))}
          </div>
          <div className="mt-6 flex min-h-[72px] flex-wrap items-start justify-between gap-6">
            <div className="flex items-start gap-3" role="status">
              {chosen && <><Encaje state={chosen.ok ? "aligned" : "alert"} size={34} />
                <div><p className={"text-[17px] font-semibold " + (chosen.ok ? "text-petroleo" : "text-alerta")}>{chosen.ok ? "Clara" : "Genera dudas"}</p><p className="text-[15px] text-tinta-2">{chosen.why}</p></div></>}
            </div>
            <button type="button" onClick={() => { setI((i + 1) % QS.length); setPick(null); }} className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-semibold text-petroleo">Siguiente pregunta<IArrow size={18} /></button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- Radar (banda noche) ---------- */
const WEEKS = ["13 ene", "27 ene", "10 feb", "24 feb", "3 mar", "17 mar", "31 mar"];
export function Radar() {
  const [state, setState] = useState<"found" | "confirmed" | "paused">("found");
  return (
    <section id="radar" className="relative overflow-hidden bg-noche text-niebla" aria-labelledby="rad-h">
      <div className="absolute inset-y-0 right-0 w-full lg:w-[62%]" aria-hidden="true">
        <Image src="/art/radar-night.webp" alt="" fill sizes="62vw" className="fade-left object-cover opacity-70 lg:opacity-100" />
      </div>
      <div className="wrap relative grid gap-14 py-24 md:py-32 lg:grid-cols-[1fr_1fr]">
        <div>
          <h2 id="rad-h" className="d-1 max-w-[11ch]">Un cupo se libera. Tú confirmas.</h2>
          <p className="mt-6 max-w-[40ch] text-[18px] leading-relaxed text-niebla-2">La espera en Bogotá puede ser de meses. Vigilamos el portal y, cuando la Embajada libera un cupo en tu rango, lo confirmas en tu propia cuenta.</p>
          <ul className="mt-10 max-w-[44ch] border-t border-noche-linea text-[16px]">
            {["Sin contactos ni influencia: solo cupos que la Embajada libera.", "Todo pasa en tu cuenta. Confirmas o pausas cuando quieras.", "Nadie puede prometerte una fecha. Nosotros tampoco."].map((t) => (
              <li key={t} className="border-b border-noche-linea py-4">{t}</li>
            ))}
          </ul>
          <p className="mt-8 text-[16px] text-niebla-2"><b className="font-semibold text-niebla">COP 100.000 por grupo</b>, solo si confirmas una cita más cercana. Si no hay, no pagas.</p>
        </div>

        <div className="lg:pl-10 lg:pt-4">
          <div className="flex items-center justify-between font-mono text-[12px] text-niebla-2">
            <span>TU RANGO · 13 ENE – 31 MAR 2027</span>
            <span className="flex items-center gap-2"><span className={"h-2 w-2 rounded-full " + (state === "paused" ? "bg-niebla-2" : "bg-petroleo-claro")} />{state === "paused" ? "PAUSADO" : "VIGILANDO · BOGOTÁ"}</span>
          </div>
          <div className="h-[min(28vw,260px)]" aria-hidden="true" />
          <ol className="grid grid-cols-7 border-t border-noche-linea font-mono text-[12px]">
            {WEEKS.map((w) => <li key={w} className={"border-r border-noche-linea py-3 text-center leading-tight last:border-r-0 " + (w === "3 mar" ? "bg-mango font-medium text-tinta" : "text-niebla-2")}><span className="block sm:inline">{w.split(" ")[0]}</span> <span className="block sm:inline">{w.split(" ")[1]}</span></li>)}
          </ol>
          <div className="mt-8 min-h-[112px]">
            {state === "confirmed" ? (
              <div className="flex items-center gap-4" role="status"><Encaje state="celebrate" size={40} cup="#5FB8AF" /><p className="text-[17px]"><b>Listo.</b> Tu cita del 3 de marzo queda en tu cuenta.</p></div>
            ) : (
              <>
                <p className="text-[17px]">Cupo nuevo: <span className="font-mono text-mango">3 MAR 2027 · BOGOTÁ</span></p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" onClick={() => setState("confirmed")} disabled={state === "paused"} className="h-[52px] rounded-sm bg-mango px-5 text-[16px] font-semibold text-tinta hover:bg-[#FFC266] disabled:opacity-40">Confirmar en mi cuenta</button>
                  <button type="button" onClick={() => setState(state === "paused" ? "found" : "paused")} className="h-[52px] rounded-sm border border-niebla-2/50 px-5 text-[16px] text-niebla hover:border-niebla">{state === "paused" ? "Reanudar radar" : "Pausar radar"}</button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 5 situaciones ---------- */
const CASES = [
  { k: "primera", tab: "Primera visa", img: "/art2/primera-visa.webp", h: "Desde el celular, en tu idioma.", p: "Sin llamadas ni oficinas. El Termómetro te acompaña en cada respuesta y todo se guarda solo.", ui: ["12 preguntas simples", "Se guarda solo", "Tú apruebas cada campo"] },
  { k: "familia", tab: "Familia", img: "/art2/familia.webp", h: "Un panel para toda la familia.", p: "Un perfil por persona. Fechas, hospedaje y quién paga se llenan una vez y se revisan entre todos.", ui: ["Papá · listo", "Mamá · listo", "Sofía, 13 · revisar", "Tomás, 9 · en curso"] },
  { k: "segundo-intento", tab: "Ya me negaron", img: "/art2/segundo-intento.webp", h: "Entiende qué no cuadró.", p: "Reconstruimos tu intento anterior y marcamos lo que un cónsul cuestionaría. Si te vuelven a negar, el siguiente intento no tiene costo de servicio.", ui: ["Diagnóstico del intento anterior", "Qué cambió desde entonces", "Segundo intento gratis"] },
  { k: "negocio", tab: "Tengo negocio", img: "/art2/negocio.webp", h: "Tu negocio, en palabras de todos los días.", p: "Tienda, arriendo, ventas: te preguntamos así y lo pasamos al formulario. Un hijo o sobrino te puede acompañar desde su celular.", ui: ["Comerciante", "Arrendador", "Independiente"] },
  { k: "cita", tab: "Mi cita está lejos", img: "/art/radar-night.webp", h: "Vigilamos los cupos por ti.", p: "Eliges tu rango de fechas y te avisamos cuando se libera un cupo. Confirmas en tu propia cuenta.", ui: ["Tu rango de fechas", "Aviso al instante", "Pausa cuando quieras"] },
];
export function TuCaso() {
  const para = usePara();
  const initial = Math.max(0, CASES.findIndex((c) => c.k === para));
  const [sel, setSel] = useState<number | null>(null);
  const idx = sel ?? initial;
  const c = CASES[idx];
  return (
    <section id="caso" className="bg-papel pb-24 pt-20 md:pb-32 md:pt-28" aria-labelledby="caso-h">
      <div className="wrap grid gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
        <div>
          <h2 id="caso-h" className="d-2 max-w-[14ch]">Cada situación tiene su camino.</h2>
          <div role="tablist" aria-label="Elige tu situación" className="mt-10 border-t border-tinta/15">
            {CASES.map((x, i) => (
              <button key={x.k} role="tab" id={"tab-" + x.k} aria-controls="caso-panel" aria-selected={i === idx} type="button" onClick={() => setSel(i)}
                className={"flex w-full items-center justify-between gap-4 border-b border-tinta/15 py-4 text-left transition-colors " + (i === idx ? "text-tinta" : "text-tinta-2 hover:text-tinta")}>
                <span className="display text-[30px] leading-none tracking-[-0.025em] md:text-[40px]">{x.tab}</span>
                <span className={"h-3 w-3 shrink-0 rounded-full transition-transform " + (i === idx ? "scale-100 bg-mango" : "scale-0")} />
              </button>
            ))}
          </div>
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={c.k} id="caso-panel" role="tabpanel" aria-labelledby={"tab-" + c.k} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            <div className="relative aspect-[4/3] w-full bg-papel">
              <Image src={c.img} alt="" fill sizes="(min-width: 1024px) 56vw, 100vw" className={"object-cover " + (c.k === "cita" ? "" : "mix-blend-multiply")} />
            </div>
            <div className="mt-8 grid gap-6 md:grid-cols-[1.2fr_1fr] md:gap-10">
              <div><h3 className="d-3">{c.h}</h3><p className="mt-3 text-[17px] leading-relaxed text-tinta-2">{c.p}</p></div>
              <ul className="border-t border-tinta/15 text-[16px]">{c.ui.map((u) => <li key={u} className="flex items-center gap-3 border-b border-tinta/15 py-3"><ICheck size={18} className="text-petroleo" />{u}</li>)}</ul>
            </div>
            <Cta className="mt-8" />
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
