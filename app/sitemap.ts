import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-31");
  return [
    { url: "https://vistoly.com/", lastModified, changeFrequency: "weekly", priority: 1 },
    { url: "https://vistoly.com/escaner", lastModified, changeFrequency: "weekly", priority: 0.9 },
    { url: "https://vistoly.com/agencias", lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: "https://vistoly.com/privacidad", lastModified, changeFrequency: "yearly", priority: 0.4 },
    { url: "https://vistoly.com/terminos", lastModified, changeFrequency: "yearly", priority: 0.4 },
  ];
}
