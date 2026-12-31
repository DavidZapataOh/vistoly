import type { Metadata } from "next";
import Link from "next/link";
import { OfflineRetry } from "@/components/app/offline-retry";
import { Encaje } from "@/components/marketing/shared";
import { VkIcon } from "@/components/app/visual-kit";
import "@/app/pwa.css";

export const metadata: Metadata = {
  title: "Sin conexión · Vistoly",
};

export default function OfflinePage() {
  return (
    <main className="pwa-offline">
      <header className="pwa-offline-bar">
        <div className="pwa-offline-bar-inner">
          <Link href="/" className="pwa-offline-brand" aria-label="Vistoly, inicio">
            <Encaje size={28} />
            <span>Vistoly</span>
          </Link>
        </div>
      </header>
      <div className="pwa-offline-main">
        <span className="vk-state-mark">
          <VkIcon name="offline" size={28} />
        </span>
        <h1>No hay conexión</h1>
        <p>Por privacidad, los datos sensibles de visa nunca se guardan para uso sin conexión.</p>
        <div className="pwa-offline-actions">
          <OfflineRetry />
          <Link href="/escaner" className="pwa-offline-home">
            Ir al diagnóstico
          </Link>
        </div>
      </div>
    </main>
  );
}
