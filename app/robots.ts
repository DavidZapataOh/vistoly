import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/escaner", "/agencias", "/privacidad", "/terminos"],
      disallow: [
        "/cuenta",
        "/entrar",
        "/expediente",
        "/pasaporte",
        "/grupo",
        "/checkout",
        "/ds160",
        "/practica",
        "/radar",
        "/agencia",
        "/api/",
        "/auth/",
      ],
    },
    sitemap: "https://vistoly.com/sitemap.xml",
  };
}
