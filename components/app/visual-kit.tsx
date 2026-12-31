import type { ReactNode } from "react";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export type VkIconName =
  | "account"
  | "folder"
  | "review"
  | "passport"
  | "home"
  | "plane"
  | "users"
  | "stamp"
  | "pin"
  | "family"
  | "work"
  | "shield"
  | "camera"
  | "lock"
  | "phone"
  | "check"
  | "alert"
  | "calendar"
  | "chat"
  | "link"
  | "offline"
  | "search"
  | "info"
  | "chevron";

export function VkIcon({ name, size = 20 }: { name: VkIconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true as const, ...STROKE };
  switch (name) {
    case "account":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.2" />
          <path d="M5 19c1.2-3 3.4-4.5 7-4.5S17.8 16 19 19" />
        </svg>
      );
    case "folder":
      return (
        <svg {...common}>
          <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5Z" />
        </svg>
      );
    case "review":
      return (
        <svg {...common}>
          <path d="M8 4h8a2 2 0 0 1 2 2v14l-6-3-6 3V6a2 2 0 0 1 2-2Z" />
          <path d="m9 11 2 2 4-4" />
        </svg>
      );
    case "passport":
      return (
        <svg {...common}>
          <rect x="6" y="3" width="12" height="18" rx="1.5" />
          <circle cx="12" cy="10" r="2.4" />
          <path d="M9 16h6" />
        </svg>
      );
    case "home":
      return (
        <svg {...common}>
          <path d="m4 11 8-7 8 7" />
          <path d="M6 10.5V20h12v-9.5" />
        </svg>
      );
    case "plane":
      return (
        <svg {...common}>
          <path d="M3 12h7l8-7 1.5 1.5L14 12l5.5 5.5L18 19l-8-7H3Z" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="2.6" />
          <path d="M4 18c.8-2.4 2.4-3.6 5-3.6s4.2 1.2 5 3.6" />
          <circle cx="16.5" cy="9" r="2.1" />
          <path d="M15 14.6c2 .3 3.4 1.4 4 3.4" />
        </svg>
      );
    case "stamp":
      return (
        <svg {...common}>
          <rect x="5" y="4" width="14" height="10" rx="1.5" />
          <path d="M8 18h8M7 21h10" />
        </svg>
      );
    case "pin":
      return (
        <svg {...common}>
          <path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10Z" />
          <circle cx="12" cy="11" r="1.8" />
        </svg>
      );
    case "family":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="2.2" />
          <circle cx="16" cy="8" r="2.2" />
          <circle cx="12" cy="13" r="1.8" />
          <path d="M4.5 19c.6-2 2-3 3.5-3M19.5 19c-.6-2-2-3-3.5-3M9 19c.5-1.6 1.6-2.4 3-2.4s2.5.8 3 2.4" />
        </svg>
      );
    case "work":
      return (
        <svg {...common}>
          <rect x="3" y="8" width="18" height="11" rx="1.5" />
          <path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 3 5 6v6c0 4.2 2.8 7.2 7 9 4.2-1.8 7-4.8 7-9V6Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "camera":
      return (
        <svg {...common}>
          <path d="M4 8h3l1.5-2h7L17 8h3v11H4Z" />
          <circle cx="12" cy="13" r="3" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="5" y="11" width="14" height="9" rx="1.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      );
    case "phone":
      return (
        <svg {...common}>
          <rect x="7" y="3" width="10" height="18" rx="2" />
          <path d="M11 18h2" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 12 4.5 4.5L19 7" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <path d="M12 4 3 19h18Z" />
          <path d="M12 10v4M12 16.5h.01" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="15" rx="1.5" />
          <path d="M8 3v4M16 3v4M4 10h16" />
        </svg>
      );
    case "chat":
      return (
        <svg {...common}>
          <path d="M5 6h14v9H9l-4 3Z" />
        </svg>
      );
    case "link":
      return (
        <svg {...common}>
          <path d="M9 12a4 4 0 0 1 0-5.5l1.5-1.5a4 4 0 0 1 5.5 5.5L15 12" />
          <path d="M15 12a4 4 0 0 1 0 5.5L13.5 19a4 4 0 0 1-5.5-5.5L9 12" />
        </svg>
      );
    case "offline":
      return (
        <svg {...common}>
          <path d="M4 10c4.5-4 11.5-4 16 0" />
          <path d="M7 13.5c2.8-2.4 7.2-2.4 10 0" />
          <path d="M10.2 17c1-.8 2.6-.8 3.6 0" />
          <path d="m5 5 14 14" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6" />
          <path d="m16 16 4 4" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M12 11v5" />
          <path d="M12 8h.01" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common}>
          <path d="m7 10 5 5 5-5" />
        </svg>
      );
  }
}

export function StepRail({
  steps,
  current,
}: {
  steps: { id: string; label: string; icon: VkIconName }[];
  current: string;
}) {
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === current),
  );
  return (
    <ol className="vk-steps" aria-label="Pasos">
      {steps.map((step, index) => {
        const state = index < currentIndex ? "done" : index === currentIndex ? "current" : "next";
        return (
          <li key={step.id} className={`vk-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="vk-step-mark">
              {state === "done" ? <VkIcon name="check" size={16} /> : <VkIcon name={step.icon} size={16} />}
            </span>
            <span className="vk-step-label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function IconRow({
  icon,
  title,
  detail,
}: {
  icon: VkIconName;
  title: string;
  detail?: string;
}) {
  return (
    <li className="vk-icon-row">
      <span className="vk-icon-mark">
        <VkIcon name={icon} size={18} />
      </span>
      <span>
        <span className="vk-icon-title">{title}</span>
        {detail ? <span className="vk-icon-detail">{detail}</span> : null}
      </span>
    </li>
  );
}

export function StateBlock({
  icon,
  title,
  line,
  action,
}: {
  icon: VkIconName;
  title: string;
  line?: string;
  action?: ReactNode;
}) {
  return (
    <section className="vk-state">
      <span className="vk-state-mark">
        <VkIcon name={icon} size={28} />
      </span>
      <h2 className="vk-state-title">{title}</h2>
      {line ? <p className="vk-state-line">{line}</p> : null}
      {action}
    </section>
  );
}

export function PassportExample({ kind }: { kind: "ok" | "crop" | "glare" | "blur" }) {
  const label = kind === "ok" ? "Bien" : kind === "crop" ? "Recortado" : kind === "glare" ? "Reflejo" : "Borroso";
  return (
    <figure className={`vk-passport ${kind}`}>
      <svg viewBox="0 0 88 58" aria-hidden="true">
        <rect x="2" y="2" width="84" height="54" rx="4" fill="#F6F8F7" stroke="#0B5351" strokeWidth="1.6" />
        <rect x="8" y="8" width="22" height="28" rx="2" fill="#E1ECEB" stroke="#0B5351" strokeWidth="1.2" />
        <circle cx="19" cy="18" r="5" fill="none" stroke="#0B5351" strokeWidth="1.2" />
        <path d="M34 12h40M34 20h32M34 28h36" stroke="#0B5351" strokeWidth="1.4" />
        <path d="M8 44h72M8 50h72" stroke="#0B5351" strokeWidth="1.6" />
        {kind === "glare" ? <path d="M48 6 70 52" stroke="#FFB23F" strokeWidth="6" opacity="0.85" /> : null}
        {kind === "crop" ? <rect x="2" y="2" width="28" height="54" fill="#F6F8F7" opacity="0.92" /> : null}
        {kind === "blur" ? <rect x="2" y="2" width="84" height="54" rx="4" fill="#0B5351" opacity="0.18" /> : null}
      </svg>
      <figcaption>
        <VkIcon name={kind === "ok" ? "check" : "alert"} size={14} />
        {label}
      </figcaption>
    </figure>
  );
}

export function InterviewerMark() {
  return (
    <svg className="vk-interviewer" viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="34" fill="#E1ECEB" />
      <circle cx="36" cy="28" r="10" fill="#0B5351" />
      <path d="M16 60c3-12 10-18 20-18s17 6 20 18" fill="#0B5351" />
      <rect x="24" y="40" width="24" height="8" rx="2" fill="#FFB23F" />
    </svg>
  );
}

const CHAPTER_ICONS: Record<string, VkIconName> = {
  "pasaporte-personal": "passport",
  "direccion-contacto": "home",
  "plan-viaje": "plane",
  acompanantes: "users",
  "viajes-anteriores": "stamp",
  "contacto-eeuu": "pin",
  familia: "family",
  "trabajo-estudios": "work",
  antecedentes: "shield",
  foto: "camera",
};

export function chapterIcon(chapterId: string): VkIconName {
  return CHAPTER_ICONS[chapterId] ?? "folder";
}

export function formatSpanishDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}
