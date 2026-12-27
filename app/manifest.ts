import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vistoly",
    short_name: "Vistoly",
    description:
      "Prepara tu visa B1/B2 desde Colombia: diagnóstico, expediente, DS-160 y práctica de entrevista en tu propia cuenta.",
    start_url: "/escaner",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    lang: "es-CO",
    theme_color: "#0B5351",
    background_color: "#F6F8F7",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
