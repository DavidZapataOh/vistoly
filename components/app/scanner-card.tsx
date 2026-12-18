"use client";

import type { Card } from "@/lib/visa-engine/types";
import { optionLabel } from "@/lib/scan/labels";

type ScannerCardProps = {
  card: Card;
  value: string | number | boolean | null | undefined;
  onSelect: (value: string) => void;
};

export function ScannerCard({ card, value, onSelect }: ScannerCardProps) {
  const options = card.options ?? [];

  return (
    <section aria-labelledby="scan-prompt" className="rounded-[22px] border border-linea bg-blanco p-5 md:p-7">
      <h1 id="scan-prompt" className="text-[26px] leading-[1.15] tracking-[-0.03em] md:text-[32px]">
        {card.promptEs}
      </h1>
      <div className="mt-6 grid gap-2">
        {options.map((option) => {
          const selected = String(value ?? "") === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => onSelect(option)}
              aria-pressed={selected}
              className={
                "min-h-[52px] rounded-[12px] border px-4 text-left text-[16px] font-medium transition-colors " +
                (selected
                  ? "border-petroleo bg-petroleo text-papel"
                  : "border-linea bg-papel text-tinta hover:border-petroleo/40")
              }
            >
              {optionLabel(card.id, option)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
