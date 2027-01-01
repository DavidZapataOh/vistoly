"use client";

import { useEffect, useMemo, useState } from "react";
import { SearchCombobox } from "@/components/app/search-combobox";
import { VkIcon } from "@/components/app/visual-kit";
import { LANGUAGES } from "@/lib/geo/languages";
import { normalizeSearch } from "@/lib/geo/normalize";
import { countryLabel, loadCountries, searchCountries, type CountryOption } from "@/lib/geo/places";

/** Questions with several answers, stored in one field separated by commas. */
export const LIST_FIELD_IDS = new Set(["countriesVisited", "languages", "permanentResidenceCountry"]);

export function splitList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function ListField({
  id,
  label,
  value,
  error,
  homeCountry,
  onChange,
}: {
  /** The country the traveler lives in is not one they visited. */
  homeCountry?: string;
  id: string;
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const isCountries = id !== "languages";
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [query, setQuery] = useState("");
  const chosen = splitList(value);

  useEffect(() => {
    if (!isCountries) return;
    let cancelled = false;
    void loadCountries().then((list) => {
      if (!cancelled) setCountries(list);
    });
    return () => {
      cancelled = true;
    };
  }, [isCountries]);

  const matches = useMemo(() => {
    if (isCountries) return searchCountries(countries, query).map((item) => ({ id: item.code, label: item.name }));
    const needle = normalizeSearch(query);
    if (!needle) return [];
    return LANGUAGES.filter(([name]) => normalizeSearch(name).includes(needle)).map(([name]) => ({ id: name, label: name }));
  }, [isCountries, countries, query]);
  const options = matches.filter((option) => !chosen.includes(option.id) && !(isCountries && option.id === (homeCountry || "COL")));
  const typed = query.replace(/,/g, " ").trim();
  const custom = !isCountries && typed && matches.length === 0 ? `Usar “${typed}”` : null;
  const name = (item: string) => (isCountries ? countryLabel(item, countries) : item);

  return (
    <div className="ex-field">
      <SearchCombobox
        id={id}
        label={label}
        value={query}
        placeholder={isCountries ? "Escribe un país" : "Agrega otro idioma"}
        options={options}
        emptyLabel={custom}
        invalid={Boolean(error)}
        unfinished={typed !== ""}
        describedBy={error ? `${id}-error` : undefined}
        onQueryChange={setQuery}
        onSelect={(option) => {
          onChange([...chosen, option.id === "__custom__" ? typed : option.id].join(", "));
          setQuery("");
        }}
      />
      {chosen.length > 0 ? (
        <ul className="ex-chips">
          {chosen.map((item) => (
            <li key={item}>
              <button
                type="button"
                aria-label={`Quitar ${name(item)}`}
                onClick={() => onChange(chosen.filter((other) => other !== item).join(", "))}
              >
                {name(item)}
                <VkIcon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
