import type { Metadata } from "next";
import { Nav, Footer } from "@/components/marketing/shared";

export const metadata: Metadata = { title: "Términos y retracto · Vistoly" };

const BLOCKS: [string, string][] = [
  [
    "Quiénes somos",
    "Vistoly es una plataforma tecnológica de autoservicio en la nube (SaaS) operada por GLEMO S.A.S., NIT 902.091.972-5, con domicilio en Medellín, Antioquia, Colombia. No estamos afiliados a la Embajada ni al Gobierno de EE. UU. y no emitimos visas.",
  ],
  [
    "Qué hace Vistoly",
    "La plataforma te deja preparar tu DS-160 con preguntas en español, revisa la coherencia de tus respuestas, te permite practicar la entrevista y, si lo eliges, vigila cupos de cita en tu propia cuenta. El cobro corresponde al acceso a ese software en la nube, excluido de IVA según el artículo 476 numeral 21 del Estatuto Tributario.",
  ],
  [
    "Lo que no prometemos",
    "Nadie puede garantizar una visa ni una fecha de cita. La decisión es siempre del funcionario consular.",
  ],
  [
    "Precios",
    "Acceso a la plataforma: COP 199.000 la primera persona y COP 149.000 cada persona adicional del mismo grupo. Adelantamiento de cita opcional: COP 100.000 por grupo (1 a 6 personas en la misma cuenta), cobrado solo si confirmas una cita más cercana. El servicio SaaS está excluido de IVA (Art. 476 num. 21 E.T.).",
  ],
  [
    "Tasa consular",
    "La tasa consular de USD 185 por persona la pagas tú directamente en el portal oficial. Vistoly nunca la cobra ni la recibe.",
  ],
  [
    "Cuándo pagas",
    "Pagas cuando tu DS-160 queda listo para tu revisión final. Medios de pago: PSE, Nequi, Daviplata, Botón Bancolombia y tarjetas Visa/Mastercard, a través de Bold.",
  ],
  [
    "Segundo intento gratis",
    "Si te niegan la visa con una solicitud preparada con Vistoly, el siguiente intento no tiene costo de servicio en la plataforma. La nueva tasa consular se paga aparte.",
  ],
  [
    "Retracto",
    "Tienes 5 días hábiles para retractarte, siempre que no se haya generado tu DS-160 final (Ley 1480 de 2011).",
  ],
  [
    "Declaración honesta",
    "El DS-160 pregunta si alguien te ayudó a prepararlo. Lo declaramos con honestidad: YES — VISTOLY. Tú revisas, firmas y eres responsable de la veracidad de tus respuestas.",
  ],
  [
    "Contacto y mensajes",
    "hola@vistoly.com · Medellín, Antioquia, Colombia. Los mensajes comerciales respetan la Ley 2300 de 2023: puedes dejar de recibirlos cuando quieras.",
  ],
];

export default function Page() {
  return (
    <>
      <Nav />
      <main className="bg-papel">
        <div className="wrap max-w-[860px] py-16 md:py-24">
          <h1 className="d-1">Términos y retracto</h1>
          <p className="mt-4 text-[17px] text-tinta-2">Lo que hacemos, lo que cobramos y lo que nunca prometemos.</p>
          <div className="mt-10 grid gap-8">
            {BLOCKS.map(([h, p], i) => (
              <section key={h} id={undefined} className="scroll-mt-24">
                <h2 className="text-[22px] tracking-[-0.01em]">{i + 1}. {h}</h2>
                <p className="mt-2 text-[16px] leading-relaxed text-tinta-2">{p}</p>
              </section>
            ))}
          </div>
          <p className="mt-12 text-[14px] text-tinta-2">Última actualización: 26 de diciembre de 2026.</p>
        </div>
      </main>
      <Footer />
    </>
  );
}
