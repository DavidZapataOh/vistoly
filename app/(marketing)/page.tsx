import { Nav, Footer } from "@/components/marketing/shared";
import { Hero, Recorrido, Termometro } from "@/components/marketing/s1";
import { Pasaporte, Entrevista, Radar, TuCaso } from "@/components/marketing/s2";
import { Comparativa, Precios, Preguntas, Cierre, AgenciasBand } from "@/components/marketing/s3";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Recorrido />
        <Termometro />
        <Pasaporte />
        <Entrevista />
        <Radar />
        <TuCaso />
        <Comparativa />
        <Precios />
        <Preguntas />
        <Cierre />
        <AgenciasBand />
      </main>
      <Footer />
    </>
  );
}
