import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Onest, JetBrains_Mono } from "next/font/google";
import { AnalyticsBoot } from "@/components/app/analytics-boot";
import { PwaLifecycle } from "@/components/app/pwa-lifecycle";
import "./globals.css";
import "./visual-kit.css";

const display = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], axes: ["opsz", "wdth"], variable: "--f-display", display: "swap" });
const sans = Onest({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600"], variable: "--f-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--f-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://vistoly.com"),
  title: "Vistoly · Tu visa americana, clara",
  description: "Prepara tu visa B1/B2 desde Colombia: respondes en español, el Termómetro de Coherencia te muestra qué no cuadra, practicas la entrevista y vigilamos tu cita. Diagnóstico gratis.",
  openGraph: { title: "Vistoly · Tu visa, clara.", description: "DS-160 coherente, práctica de entrevista y radar de citas en tu propia cuenta. Servicio privado, no afiliado a la Embajada.", images: ["/art2/hero-field.webp"], locale: "es_CO", type: "website" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Vistoly", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};
export const viewport: Viewport = { themeColor: "#0B5351", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-CO" className={display.variable + " " + sans.variable + " " + mono.variable}>
      <body className="text-tinta antialiased">
        <AnalyticsBoot />
        <PwaLifecycle />
        {children}
      </body>
    </html>
  );
}
