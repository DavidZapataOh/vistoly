import type { Metadata } from "next";
import Image from "next/image";
import { Nav, Footer, ICheck } from "@/components/marketing/shared";

export const metadata: Metadata = { title: "Vistoly para agencias de viaje · RNT", description: "Tus clientes llenan su DS-160 solos, en español y desde el celular. Tú ves el avance y ganas 20 % de comisión por cada trámite." };

const CLIENTS: [string, string, number, boolean][] = [["Familia Rojas · 4", "DS-160 listos", 100, false], ["Carlos M.", "Revisar coherencia", 70, true], ["Ana y Luis", "Práctica de entrevista", 85, false], ["Marta G.", "Respondiendo", 35, false]];

export default function Agencias() {
  return (
    <>
      <Nav />
      <main>
        <section className="relative overflow-hidden bg-petroleo text-niebla">
          <div className="wrap relative z-10 pb-6 pt-14 md:pt-24">
            <h1 className="d-hero max-w-[12ch]">Deja de llenar DS-160 gratis.</h1>
            <p className="mt-8 max-w-[44ch] text-[19px] leading-relaxed text-niebla-p">Tus clientes lo hacen solos, en español y desde el celular. Tú ves el avance de cada uno, el cliente sigue siendo tuyo y ganas 20 % de comisión por cada trámite (COP 39.800 sobre COP 199.000).</p>
            <a href="/agencia" className="mt-10 inline-flex h-[54px] items-center rounded-sm bg-mango px-6 text-[16px] font-semibold text-tinta hover:bg-[#FFC266]">Quiero mi link de agencia</a>
          </div>
          <div className="relative h-[280px] w-full sm:h-[420px] md:-mt-20 md:h-[min(52vw,720px)]">
            <Image src="/art2/agencias-field.webp" alt="Grabado de un escritorio de agencia de viajes junto a una ventana" fill priority sizes="100vw" className="object-cover object-bottom" />
          </div>
        </section>
        <section className="bg-papel py-24 md:py-32">
          <div className="wrap grid gap-14 lg:grid-cols-2 lg:gap-20">
            <div>
              <h2 className="d-1 max-w-[12ch]">Tu panel, todos tus clientes.</h2>
              <ul className="mt-12 border-t border-tinta/15 text-[17px]">
                {["Link propio para enviar por WhatsApp", "Avance y alertas de coherencia por cliente", "20 % de comisión por cada trámite pagado", "Tus clientes ven tu agencia, no un tramitador más"].map((t) => <li key={t} className="flex items-center gap-4 border-b border-tinta/15 py-4"><ICheck size={20} className="shrink-0 text-petroleo" />{t}</li>)}
              </ul>
              <p className="mt-8 text-[14px] text-tinta-2">La tasa consular de USD 185 la paga cada cliente aparte. Servicio privado, no afiliado a la Embajada.</p>
            </div>
            <div className="bg-noche px-6 py-7 text-niebla md:px-9 md:py-9">
              <div className="flex items-center justify-between gap-4"><p className="text-[18px] font-semibold">Clientes activos</p><span className="font-mono text-[12px] text-niebla-2">AGENCIA · RNT 000000</span></div>
              <ul className="mt-6 border-t border-noche-linea">
                {CLIENTS.map(([n, s, p, warn]) => (
                  <li key={n} className="border-b border-noche-linea py-5">
                    <div className="flex justify-between gap-3 text-[16px]"><span className="font-semibold">{n}</span><span className={warn ? "text-alerta-oscuro" : "text-niebla-2"}>{s}</span></div>
                    <div className="mt-3 h-[4px] bg-noche-linea"><div className={"h-[4px] " + (warn ? "bg-alerta-oscuro" : "bg-mango")} style={{ width: p + "%" }} /></div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
