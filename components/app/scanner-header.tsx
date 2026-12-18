"use client";

import Link from "next/link";
import { Encaje } from "@/components/marketing/shared";

type ScannerHeaderProps = {
  badge: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  showProgress?: boolean;
  progress?: number;
};

export function ScannerHeader({
  badge,
  actionLabel,
  onAction,
  actionHref,
  showProgress = false,
  progress = 0,
}: ScannerHeaderProps) {
  return (
    <header className="scan-topbar">
      <div className="scan-topbar-inner">
        <Link href="/" className="scan-brand" aria-label="Vistoly inicio">
          <Encaje size={28} />
          <span className="scan-brand-name">Vistoly</span>
        </Link>
        <div className="scan-topbar-meta">
          <span className="scan-step-badge">{badge}</span>
          {actionLabel && onAction ? (
            <button type="button" className="scan-exit" onClick={onAction}>
              {actionLabel}
            </button>
          ) : null}
          {actionLabel && actionHref ? (
            <Link href={actionHref} className="scan-exit">
              {actionLabel}
            </Link>
          ) : null}
        </div>
      </div>
      {showProgress ? (
        <div
          className="scan-progress-rail"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div className="scan-progress-fill" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
    </header>
  );
}
