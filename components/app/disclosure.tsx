"use client";

import { useId, useState, type ReactNode } from "react";
import { VkIcon } from "@/components/app/visual-kit";

export function Disclosure({
  summary,
  children,
}: {
  summary: string;
  children: ReactNode;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);

  return (
    <details
      className="vk-disclosure"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary aria-expanded={open} aria-controls={panelId}>
        <VkIcon name="info" size={18} />
        <span>{summary}</span>
        <span className="vk-disclosure-chevron" aria-hidden="true">
          <VkIcon name="chevron" size={18} />
        </span>
      </summary>
      <div id={panelId} className="vk-disclosure-panel">
        {children}
      </div>
    </details>
  );
}
