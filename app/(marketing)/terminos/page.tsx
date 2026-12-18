import type { Metadata } from "next";
import { Nav, Footer } from "@/components/marketing/shared";

export const metadata: Metadata = { title: "Términos y retracto · Vistoly" };

const BLOCKS: [string, string][] = [["Quiénes somos","Vistoly es un servicio privado de [Razón social], NIT [pendiente]. No estamos afiliados a la Embajada ni al Gobierno de EE. UU. y no emitimos visas."],["Qué hace Vistoly","Te ayuda a preparar tu DS-160 con preguntas en español, revisa la coherencia de tus respuestas, te deja practicar la entrevista y, si lo eliges, vigila cupos de cita en tu propia cuenta."],["Lo que no prometemos","Nadie puede garantizar una visa ni una fecha de cita. La decisión es siempre del funcionario consular."],["Precios","DS-160 y preparación: COP 199.000 la primera persona y COP 149.000 cada persona adicional del mismo grupo. Adelantamiento de cita opcional: COP 100.000 por grupo (1 a 6 personas en la misma cuenta), cobrado solo si confirmas una cita más cercana. Precios con impuestos incluidos."],["Tasa consular","La tasa consular de USD 185 por persona la pagas tú directamente en el portal oficial. Vistoly nunca la cobra ni la recibe."],["Cuándo pagas","Pagas cuando tu DS-160 queda listo para tu revisión final. Medios de pago: PSE, Nequi, Bancolombia o tarjeta, a través de Wompi."],["Segundo intento gratis","Si te niegan la visa con una solicitud preparada con Vistoly, preparamos tu siguiente intento sin costo de servicio. La nueva tasa consular se paga aparte."],["Retracto","Tienes 5 días hábiles para retractarte, siempre que no se haya generado tu DS-160 final (Ley 1480 de 2011)."],["Declaración honesta","El DS-160 pregunta si alguien te ayudó a prepararlo. Lo declaramos con honestidad. Tú revisas, firmas y eres responsable de la veracidad de tus respuestas."],["Contacto","hola@vistoly.com · [Domicilio], Colombia."]];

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
          <p className="mt-12 text-[14px] text-tinta-2">Última actualización: 12 de diciembre de 2026.</p>
        </div>
      </main>
      <Footer />
    </>
  );
}
