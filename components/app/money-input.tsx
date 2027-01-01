"use client";

import { useLayoutEffect, useRef } from "react";
import { formatPesos, parsePesos, pesosCursor } from "@/lib/expediente/money";

export function MoneyInput({
  id,
  value,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  value: unknown;
  invalid: boolean;
  describedBy?: string;
  onChange: (value: number | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);
  const shown = formatPesos(value);

  useLayoutEffect(() => {
    if (cursor.current === null) return;
    input.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  });

  return (
    <div className="ex-money">
      <span aria-hidden="true">$</span>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={shown}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          const { value: typed, selectionStart } = event.target;
          const next = parsePesos(typed, typed.length - shown.length > 1);
          const right = typed.slice(selectionStart ?? typed.length).replace(/\D/g, "").length;
          cursor.current = pesosCursor(formatPesos(next), right);
          onChange(next);
        }}
      />
    </div>
  );
}
