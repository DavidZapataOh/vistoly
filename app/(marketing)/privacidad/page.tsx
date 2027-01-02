import type { Metadata } from "next";
import { Nav, Footer } from "@/components/marketing/shared";

export const metadata: Metadata = { title: "Política de tratamiento de datos · Vistoly" };

const BLOCKS: [string, string][] = [
  [
    "Responsable",
    "GLEMO S.A.S., NIT 902.091.972-5, con domicilio en Medellín, Antioquia, Colombia. Correo: hola@vistoly.com.",
  ],
  [
    "Qué datos tratamos",
    "Datos de contacto, respuestas de tu diagnóstico y de tu DS-160, y, solo si tú lo autorizas aparte, los datos de tu pasaporte (dato sensible).",
  ],
  [
    "Para qué los usamos",
    "Únicamente para operar la plataforma tecnológica de autoservicio en la nube, preparar tu DS-160, practicar tu entrevista, vigilar tu cita si lo pides y atenderte. Nunca vendemos tus datos. Para entregarte el DS-160 en inglés, un proveedor de inteligencia artificial traduce lo que escribiste con tus palabras y recibe solo esos textos.",
  ],
  [
    "Autorización",
    "Pedimos tu autorización previa, expresa e informada, según la Ley 1581 de 2012 y el Decreto 1377 de 2013. La autorización para el pasaporte y los datos sensibles es separada y opcional hasta ese paso.",
  ],
  [
    "Menores de edad",
    "Los datos de menores solo se tratan con la autorización de sus padres o representantes, respetando su interés superior.",
  ],
  [
    "Seguridad",
    "Ciframos los datos en tránsito y en reposo y restringimos el acceso al personal que lo necesita. La analítica nunca incluye datos del pasaporte. Si borras tus datos, destruimos las llaves de cifrado (crypto-shredding).",
  ],
  [
    "Tus derechos",
    "Puedes conocer, actualizar, rectificar y suprimir tus datos, revocar la autorización, exportarlos y presentar quejas ante la Superintendencia de Industria y Comercio.",
  ],
  [
    "Borrar mis datos",
    "Desde tu cuenta puedes borrar todos tus datos en un clic. También puedes pedirlo a hola@vistoly.com y lo hacemos en un máximo de 15 días hábiles.",
  ],
  [
    "Sesiones anónimas sin uso",
    "Si visitas el diagnóstico sin crear una cuenta, podemos abrir una sesión anónima temporal. Si esa sesión tiene más de 30 días, no tiene autorización de datos, no tiene expediente y no tiene pedidos, la borramos de forma automática. El registro de esa limpieza no guarda correos ni otros datos personales.",
  ],
];

export default function Page() {
  return (
    <>
      <Nav />
      <main className="bg-papel">
        <div className="wrap max-w-[860px] py-16 md:py-24">
          <h1 className="d-1">Política de tratamiento de datos</h1>
          <p className="mt-4 text-[17px] text-tinta-2">Cómo cuidamos tus datos y tu pasaporte, en palabras claras.</p>
          <div className="mt-10 grid gap-8">
            {BLOCKS.map(([h, p], i) => (
              <section key={h} id={i === 7 ? "borrar" : undefined} className="scroll-mt-24">
                <h2 className="text-[22px] tracking-[-0.01em]">{i + 1}. {h}</h2>
                <p className="mt-2 text-[16px] leading-relaxed text-tinta-2">{p}</p>
              </section>
            ))}
          </div>
          <p className="mt-12 text-[14px] text-tinta-2">Última actualización: 31 de diciembre de 2026.</p>
        </div>
      </main>
      <Footer />
    </>
  );
}
