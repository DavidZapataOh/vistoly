"use client";

import { useState } from "react";
import { bogotaIsoDate } from "@/lib/expediente/adult-age";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const OLDEST_YEARS = 90;
const two = (value: number) => String(value).padStart(2, "0");

/** Month and year, and the day only for who remembers it. */
export function MonthDate({ id, label, value, error, onChange }: { id: string; label: string; value: string; error?: string; onChange: (value: string) => void }) {
  const [year = "", month = "", day = ""] = value.split("-");
  // Half a date is not an answer yet, so it waits here.
  const [half, setHalf] = useState({ year, month, day });
  const shown = value ? { year, month, day } : half;
  const thisYear = Number(bogotaIsoDate().slice(0, 4));
  const years = Array.from({ length: OLDEST_YEARS }, (_, index) => String(thisYear - index));
  if (shown.year && !years.includes(shown.year)) years.push(shown.year);
  const daysIn = (date: { year: string; month: string }) => new Date(Date.UTC(Number(date.year) || 2000, Number(date.month) || 1, 0)).getUTCDate();

  function change(part: Partial<typeof half>) {
    const next = { ...shown, ...part };
    if (Number(next.day) > daysIn(next)) next.day = "";
    setHalf(next);
    onChange(next.year && next.month ? [next.year, next.month, next.day].filter(Boolean).join("-") : "");
  }

  const state = { "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined } as const;
  return (
    <div className="ex-field" role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="ex-month-label">{label}</p>
      <div className="ex-month-date">
        <select id={id} aria-label="Mes" value={shown.month} {...state} onChange={(event) => change({ month: event.target.value })}>
          <option value="">Mes</option>
          {MONTHS.map((name, index) => (
            <option key={name} value={two(index + 1)}>{name}</option>
          ))}
        </select>
        <select id={`${id}-year`} aria-label="Año" value={shown.year} {...state} onChange={(event) => change({ year: event.target.value })}>
          <option value="">Año</option>
          {years.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
        <select id={`${id}-day`} className="day" aria-label="Día" value={shown.day} onChange={(event) => change({ day: event.target.value })}>
          <option value="">No recuerdo el día</option>
          {Array.from({ length: daysIn(shown) }, (_, index) => (
            <option key={index} value={two(index + 1)}>{`Día ${index + 1}`}</option>
          ))}
        </select>
      </div>
      {error ? (
        <p id={`${id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
