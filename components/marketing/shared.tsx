"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { useSyncExternalStore } from "react";

/* ---------- estado compartido: respuesta del hero → Termómetro ---------- */
let motivoState = 0;
const listeners = new Set<() => void>();
export const motivoStore = {
  get: () => motivoState,
  set: (v: number) => { motivoState = v; listeners.forEach((l) => l()); },
  sub: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
};
export function useMotivo() {
  return useSyncExternalStore(motivoStore.sub, motivoStore.get, () => 0);
}
const noop = () => () => {};
export function usePara() {
  return useSyncExternalStore(noop, () => new URLSearchParams(window.location.search).get("para") ?? "", () => "");
}

export const MOTIVOS = [
  { k: "Turismo", en: "TOURISM / PLEASURE (B2)" },
  { k: "Visitar familia", en: "VISIT FAMILY / FRIENDS (B2)" },
  { k: "Negocios o evento", en: "BUSINESS / CONFERENCE (B1)" },
  { k: "Tratamiento médico", en: "MEDICAL TREATMENT (B2)" },
];

/* ---------- iconos dibujados (trazo 1.6) ---------- */
type IP = { className?: string; size?: number };
const S = (p: IP, d: React.ReactNode) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={p.className}>{d}</svg>
);
export const IArrow = (p: IP) => S(p, <path d="M4 12h15M13 6l6 6-6 6" />);
export const ICheck = (p: IP) => S(p, <path d="M4.5 12.5l4.5 4.5L19.5 6.5" />);
export const ILock = (p: IP) => S(p, <><rect x="5" y="10.5" width="14" height="9.5" rx="1.5" /><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" /></>);
export const IKey = (p: IP) => S(p, <><circle cx="8" cy="12" r="3.5" /><path d="M11.5 12H20M17 12v3M20 12v2" /></>);
export const IErase = (p: IP) => S(p, <><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" /><path d="M10.5 11v5M13.5 11v5" /></>);
export const IPlus = (p: IP) => S(p, <path d="M12 5v14M5 12h14" />);
export const IMinus = (p: IP) => S(p, <path d="M5 12h14" />);
export const IAlert = (p: IP) => S(p, <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17.2v.1" /></>);

export type EncajeState = "idle" | "listening" | "aligned" | "alert" | "celebrate";
export function Encaje({ state = "idle", size = 40, cup = "#0B5351" }: { state?: EncajeState; size?: number; cup?: string }) {
  const wedge = {
    idle: { x: 0, y: 0, rotate: 0 },
    listening: { x: 0, y: -12, rotate: 0 },
    aligned: { x: 0, y: 0, rotate: 0 },
    alert: { x: 10, y: -3, rotate: 0 },
    celebrate: { x: 0, y: 0, rotate: 360 },
  }[state];
  return (
    <svg viewBox="0 0 256 256" width={size} height={size} aria-hidden="true" className="shrink-0 overflow-visible">
      <g style={{ transformOrigin: "128px 128px", animation: state === "idle" ? "breath 3.2s cubic-bezier(0.65,0,0.35,1) infinite" : undefined }}>
        <path fill={state === "alert" ? "#9A5800" : cup} d="M128 186L52.95 56.01A104 104 0 1 0 203.05 56.01Z" style={{ transition: "fill 420ms" }} />
      </g>
      <motion.path fill="#FFB23F" d="M128 150L189.23 43.94A104 104 0 0 0 66.77 43.94Z" animate={wedge}
        transition={{ duration: state === "celebrate" ? 0.42 : 0.28, ease: [0.16, 1, 0.3, 1] }} style={{ originX: "128px", originY: "100px" }} />
    </svg>
  );
}

export function Logo({ tone = "papel" }: { tone?: "papel" | "field" }) {
  const onField = tone === "field";
  return (
    <Link href="/" className="flex min-h-[44px] items-center gap-2.5" aria-label="Vistoly, inicio">
      <Encaje size={28} cup={onField ? "#F3F6F5" : "#0B5351"} />
      <span className={"display text-[23px] tracking-[-0.02em] " + (onField ? "text-niebla" : "text-tinta")} style={{ fontWeight: 650 }}>Vistoly</span>
    </Link>
  );
}

export function Cta({ children = "Empezar mi diagnóstico gratis", tone = "petroleo", href = "/escaner", className = "" }: { children?: React.ReactNode; tone?: "petroleo" | "mango" | "papel"; href?: string; className?: string }) {
  const t = { petroleo: "bg-petroleo text-niebla hover:bg-petroleo-700", mango: "bg-mango text-tinta hover:bg-[#FFC266]", papel: "bg-papel text-petroleo hover:bg-blanco" }[tone];
  return (
    <Link href={href} className={"group inline-flex h-[54px] items-center justify-between gap-6 rounded-sm pl-5 pr-4 text-[16px] font-semibold transition-colors duration-200 " + t + " " + className}>
      {children}
      <IArrow className="transition-transform duration-200 group-hover:translate-x-1" />
    </Link>
  );
}

export function Nav() {
  return (
    <header className="sticky top-0 z-50 bg-petroleo text-niebla">
      <div className="wrap flex h-16 items-center justify-between gap-2 sm:gap-6">
        <Logo tone="field" />
        <nav className="hidden items-center gap-8 text-[15px] text-niebla-p lg:flex" aria-label="Principal">
          <Link href="/#termometro" className="inline-flex min-h-[44px] items-center hover:text-niebla">Termómetro</Link>
          <Link href="/#pasaporte" className="inline-flex min-h-[44px] items-center hover:text-niebla">Pasaporte</Link>
          <Link href="/#entrevista" className="inline-flex min-h-[44px] items-center hover:text-niebla">Entrevista</Link>
          <Link href="/#radar" className="inline-flex min-h-[44px] items-center hover:text-niebla">Citas</Link>
          <Link href="/#precios" className="inline-flex min-h-[44px] items-center hover:text-niebla">Precios</Link>
          <Link href="/agencias" className="inline-flex min-h-[44px] items-center hover:text-niebla">Agencias</Link>
        </nav>
        <div className="flex items-center gap-1 sm:gap-3">
          {/* The dossier asks for the email first when nobody is signed in. */}
          <Link href="/expediente" prefetch={false} className="inline-flex min-h-[48px] items-center px-3 text-[15px] font-semibold text-niebla hover:text-white">
            Entrar
          </Link>
          <Link href="/escaner" className="inline-flex min-h-[48px] items-center whitespace-nowrap rounded-sm bg-mango px-3 text-[14px] font-semibold text-tinta hover:bg-[#FFC266] min-[380px]:px-4">
            Diagnóstico<span className="max-[379px]:hidden">&nbsp;gratis</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="bg-noche text-niebla-2">
      <div className="wrap grid gap-12 pb-12 pt-20 md:grid-cols-[1.6fr_1fr_1fr]">
        <div className="max-w-md">
          <p className="display text-[44px] leading-none tracking-[-0.035em] text-niebla md:text-[64px]">Tu visa, clara.</p>
          <p className="mt-6 text-[15px] leading-relaxed">Servicio privado, no afiliado a la Embajada ni al Gobierno de EE. UU. Nadie puede garantizar una visa. La tasa consular de USD 185 se paga aparte, directo en el portal oficial.</p>
        </div>
        <nav aria-label="Producto" className="text-[15px]">
          <p className="text-[13px] font-semibold text-petroleo-claro">Producto</p>
          <ul className="mt-4 space-y-3">
            <li><Link href="/escaner" className="inline-flex min-h-[44px] items-center hover:text-niebla">Diagnóstico gratis</Link></li>
            <li><Link href="/#entrevista" className="inline-flex min-h-[44px] items-center hover:text-niebla">Práctica de entrevista</Link></li>
            <li><Link href="/#radar" className="inline-flex min-h-[44px] items-center hover:text-niebla">Radar de citas</Link></li>
            <li><Link href="/#precios" className="inline-flex min-h-[44px] items-center hover:text-niebla">Precios</Link></li>
            <li><Link href="/agencias" className="inline-flex min-h-[44px] items-center hover:text-niebla">Para agencias</Link></li>
          </ul>
        </nav>
        <nav aria-label="Legal" className="text-[15px]">
          <p className="text-[13px] font-semibold text-petroleo-claro">Legal</p>
          <ul className="mt-4 space-y-3">
            <li><Link href="/privacidad" className="inline-flex min-h-[44px] items-center hover:text-niebla">Política de datos (Ley 1581 de 2012)</Link></li>
            <li><Link href="/terminos" className="inline-flex min-h-[44px] items-center hover:text-niebla">Términos y retracto</Link></li>
            <li><Link href="/privacidad#borrar" className="inline-flex min-h-[44px] items-center hover:text-niebla">Borrar mis datos</Link></li>
            <li><a href="mailto:hola@vistoly.com" className="inline-flex min-h-[44px] items-center hover:text-niebla">hola@vistoly.com</a></li>
          </ul>
        </nav>
      </div>
      <div className="wrap flex flex-col gap-4 border-t border-noche-linea py-6 text-[13px] sm:flex-row sm:items-center sm:justify-between">
        <Logo tone="field" />
        <p>© 2026 Vistoly · GLEMO S.A.S. · NIT 902.091.972-5 · Medellín, Antioquia, Colombia</p>
      </div>
    </footer>
  );
}
