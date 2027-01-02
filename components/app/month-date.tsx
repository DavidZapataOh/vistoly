"use client";

import { useState, useSyncExternalStore } from "react";
import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import { isMonthOnly } from "@/lib/expediente/month-date";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const OLDEST_YEARS = 90;
const noChanges = () => () => {};

/** Firefox and Safari on a computer have no month picker and would show a plain text box. */
function hasMonthPicker(): boolean {
  const input = document.createElement("input");
  input.type = "month";
  return input.type === "month";
}

interface ControlProps {
  id: string;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}

function MonthAndYear({ id, value, invalid, onChange }: ControlProps) {
  // Half a date is not an answer yet, so it waits here.
  const [half, setHalf] = useState({ year: "", month: "" });
  const shown = value ? { year: value.slice(0, 4), month: value.slice(5, 7) } : half;
  const thisYear = Number(bogotaIsoDate().slice(0, 4));
  const state = { "aria-invalid": invalid ? true : undefined, "aria-describedby": invalid ? `${id}-error` : undefined } as const;

  function change(part: Partial<typeof half>) {
    const next = { ...shown, ...part };
    setHalf(next);
    onChange(next.year && next.month ? `${next.year}-${next.month}` : "");
  }

  return (
    <div className="ex-month-year">
      <select id={id} aria-label="Mes" value={shown.month} {...state} onChange={(event) => change({ month: event.target.value })}>
        <option value="">Mes</option>
        {MONTHS.map((name, index) => (
          <option key={name} value={String(index + 1).padStart(2, "0")}>{name}</option>
        ))}
      </select>
      <select id={`${id}-year`} aria-label="Año" value={shown.year} {...state} onChange={(event) => change({ year: event.target.value })}>
        <option value="">Año</option>
        {Array.from({ length: OLDEST_YEARS }, (_, index) => (
          <option key={index} value={String(thisYear - index)}>{thisYear - index}</option>
        ))}
      </select>
    </div>
  );
}

/** The same date box as everywhere else, which asks only for the month when the traveler does not remember the day. */
export function MonthDate({ id, label, value, error, onChange }: { id: string; label: string; value: string; error?: string; onChange: (value: string) => void }) {
  const [forgotten, setForgotten] = useState(false);
  const noDay = value ? isMonthOnly(value) : forgotten;
  const monthPicker = useSyncExternalStore(noChanges, hasMonthPicker, () => true);

  function change(next: string) {
    // With a date saved, the date itself says if it has a day.
    setForgotten(noDay && !next);
    onChange(next);
  }

  return (
    <div className="ex-field">
      <label htmlFor={id}>{label}</label>
      {noDay && !monthPicker ? (
        <MonthAndYear id={id} value={value} invalid={Boolean(error)} onChange={change} />
      ) : (
        <input
          key={noDay ? "month" : "date"}
          id={id}
          className="mono"
          type={noDay ? "month" : "date"}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => change(event.target.value)}
        />
      )}
      <label className="ex-no-day">
        <input
          type="checkbox"
          aria-label={`No recuerdo el día. ${label}`}
          checked={noDay}
          onChange={(event) => {
            setForgotten(event.target.checked);
            onChange(event.target.checked ? value.slice(0, 7) : "");
          }}
        />
        No recuerdo el día
      </label>
      {error ? (
        <p id={`${id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
