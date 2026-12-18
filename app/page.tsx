import { Nav, Footer } from "@/components/shared";
import { Hero, Recorrido, Termometro } from "@/components/s1";
import { Pasaporte, Entrevista, Radar, TuCaso } from "@/components/s2";
import { Comparativa, Precios, Preguntas, Cierre, AgenciasBand } from "@/components/s3";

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
