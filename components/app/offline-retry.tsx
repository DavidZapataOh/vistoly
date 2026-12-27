"use client";

export function OfflineRetry() {
  return (
    <button type="button" className="pwa-offline-retry" onClick={() => window.location.reload()}>
      Reintentar
    </button>
  );
}
