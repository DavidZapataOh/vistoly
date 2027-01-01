"use client";

import { useEffect, useMemo, useState } from "react";
import { SearchCombobox } from "@/components/app/search-combobox";
import { countryLabel, loadCountries, searchCountries, type CountryOption } from "@/lib/geo/places";

export const COUNTRY_FIELD_IDS = new Set([
  "birthCountry",
  "nationality",
  "otherNationality",
  "passportIssueCountry",
  "homeCountry",
  "employerCountry",
  "spouseNationality",
  "formerSpouseNationality",
  "marriageEndCountry",
  "lostPassportCountry",
  "militaryCountry",
]);

export function CountryField({
  id,
  label,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  onChange: (code: string) => void;
}) {
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [open, setOpen] = useState(!value);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    void loadCountries().then((list) => {
      if (!cancelled) setCountries(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = useMemo(() => searchCountries(countries, query), [countries, query]);

  return (
    <div className="ex-field">
      <div className="ex-country-row">
        <div>
          <p className="ex-country-label">{label}</p>
          <p className="ex-country-value">{value ? countryLabel(value, countries) : "Elige un país"}</p>
        </div>
        <button type="button" className="ex-change-country" onClick={() => setOpen((current) => !current)}>
          Cambiar
        </button>
      </div>
      {open ? (
        <SearchCombobox
          id={id}
          label="Buscar país"
          value={query}
          unfinished={query.trim() !== ""}
          placeholder="Escribe un país"
          options={matches.map((country) => ({ id: country.code, label: country.name }))}
          invalid={Boolean(error)}
          describedBy={error ? `${id}-error` : undefined}
          onQueryChange={setQuery}
          onSelect={(option) => {
            onChange(option.id);
            setOpen(false);
            setQuery("");
          }}
        />
      ) : (
        <input id={id} type="hidden" value={value} readOnly />
      )}
      {error ? (
        <p id={`${id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
