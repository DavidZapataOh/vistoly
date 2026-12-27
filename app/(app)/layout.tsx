import { PwaInstallBanner } from "@/components/app/pwa-install-banner";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <PwaInstallBanner />
    </>
  );
}
