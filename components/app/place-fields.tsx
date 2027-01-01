"use client";

import { useEffect, useMemo, useState } from "react";
import { SearchCombobox } from "@/components/app/search-combobox";
import { DO_NOT_KNOW, DOES_NOT_APPLY } from "@/lib/visa-engine/answer-validation";
import {
  cityValueForPlace,
  exactPlace,
  countryLabel,
  isColombiaCountry,
  loadCountries,
  loadDivipolaPlaces,
  placeLabel,
  searchCountries,
  searchPlaces,
  type CountryOption,
  type DivipolaPlace,
} from "@/lib/geo/places";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

export type PlaceGroup = {
  id: string;
  countryId: string;
  cityId: string;
  stateId?: string;
  streetId?: string;
  titleEs: string;
};

export const PLACE_GROUPS: PlaceGroup[] = [
  {
    id: "birth",
    countryId: "birthCountry",
    cityId: "birthCity",
    stateId: "birthState",
    titleEs: "Lugar de nacimiento",
  },
  {
    id: "passport-issue",
    countryId: "passportIssueCountry",
    cityId: "passportIssueCity",
    titleEs: "Expedición del pasaporte",
  },
  {
    id: "home",
    countryId: "homeCountry",
    streetId: "homeStreet",
    cityId: "homeCity",
    stateId: "homeState",
    titleEs: "Dirección de residencia",
  },
  {
    id: "mailing",
    countryId: "mailingCountry",
    streetId: "mailingStreet",
    cityId: "mailingCity",
    stateId: "mailingState",
    titleEs: "Dirección de correspondencia",
  },
  {
    id: "payer",
    countryId: "payerCountry",
    streetId: "payerAddress",
    cityId: "payerCity",
    stateId: "payerState",
    titleEs: "Dirección de quien paga",
  },
  {
    id: "spouse-address",
    countryId: "spouseAddressCountry",
    streetId: "spouseAddress",
    cityId: "spouseAddressCity",
    stateId: "spouseAddressState",
    titleEs: "Dirección de tu pareja",
  },
  {
    id: "spouse-birth",
    countryId: "spouseBirthCountry",
    cityId: "spouseBirthCity",
    titleEs: "Lugar de nacimiento de tu pareja",
  },
  {
    id: "former-spouse-birth",
    countryId: "formerSpouseBirthCountry",
    cityId: "formerSpouseBirthCity",
    titleEs: "Lugar de nacimiento de tu ex",
  },
  {
    id: "employer",
    countryId: "employerCountry",
    streetId: "employerStreet",
    cityId: "employerCity",
    stateId: "employerState",
    titleEs: "Dirección del empleador",
  },
  {
    id: "previous-employer",
    countryId: "previousEmployerCountry",
    streetId: "previousEmployerStreet",
    cityId: "previousEmployerCity",
    stateId: "previousEmployerState",
    titleEs: "Dirección del trabajo anterior",
  },
  {
    id: "school",
    countryId: "schoolCountry",
    streetId: "schoolStreet",
    cityId: "schoolCity",
    stateId: "schoolState",
    titleEs: "Dirección de donde estudiaste",
  },
];

export function placeGroupForField(fieldId: string): PlaceGroup | undefined {
  return PLACE_GROUPS.find(
    (group) =>
      group.countryId === fieldId ||
      group.cityId === fieldId ||
      group.stateId === fieldId ||
      group.streetId === fieldId,
  );
}

export function PlaceFields({
  group,
  fields,
  answers,
  errors,
  onPatch,
  hints,
}: {
  group: PlaceGroup;
  hints?: Record<string, string>;
  fields: Ds160Field[];
  answers: Ds160Answers;
  errors: Record<string, string>;
  onPatch: (patch: Ds160Answers) => void;
}) {
  const countryField = fields.find((field) => field.id === group.countryId);
  const cityField = fields.find((field) => field.id === group.cityId);
  const stateField = group.stateId ? fields.find((field) => field.id === group.stateId) : undefined;
  const streetField = group.streetId ? fields.find((field) => field.id === group.streetId) : undefined;
  const storedCountry = typeof answers[group.countryId] === "string" ? String(answers[group.countryId]) : "";
  const country = storedCountry || "COL";
  const colombia = isColombiaCountry(country);
  const city = typeof answers[group.cityId] === "string" ? String(answers[group.cityId]) : "";
  const state = group.stateId && typeof answers[group.stateId] === "string" ? String(answers[group.stateId]) : "";
  const street = group.streetId && typeof answers[group.streetId] === "string" ? String(answers[group.streetId]) : "";

  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [places, setPlaces] = useState<DivipolaPlace[]>([]);
  const [changingCountry, setChangingCountry] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  const [cityDraft, setCityDraft] = useState<string | null>(null);
  const leftOut = city === DOES_NOT_APPLY || city === DO_NOT_KNOW;
  const cityQuery = cityDraft ?? (leftOut ? "" : city);

  useEffect(() => {
    let cancelled = false;
    void loadCountries().then((list) => {
      if (!cancelled) setCountries(list);
    });
    void loadDivipolaPlaces().then((catalog) => {
      if (!cancelled) setPlaces(catalog.places);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!storedCountry) onPatch({ [group.countryId]: "COL" });
    // Prefill Colombia when the step opens, and again when saved answers arrive without a country.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.countryId, storedCountry, answers]);

  const countryMatches = useMemo(() => searchCountries(countries, countryQuery), [countries, countryQuery]);
  const placeMatches = useMemo(() => searchPlaces(places, cityQuery), [places, cityQuery]);
  const customCity = colombia && cityQuery.trim() && placeMatches.length === 0 ? `Usar “${cityQuery.trim()}”` : null;

  function errorFor(id: string) {
    return errors[id] ? (
      <p id={`${id}-error`} className="ex-field-error" role="alert">
        {id === group.cityId && colombia && cityQuery.trim() && !city ? "Elige tu ciudad de la lista." : errors[id]}
      </p>
    ) : null;
  }

  return (
    <div className="ex-place">
      <div className="ex-country-row">
        <div>
          <p className="ex-country-label">{countryField?.labelEs ?? "País"}</p>
          <p className="ex-country-value">{countryLabel(country, countries)}</p>
        </div>
        <button
          type="button"
          className="ex-change-country"
          onClick={() => {
            setChangingCountry((open) => !open);
            setCountryQuery("");
          }}
        >
          Cambiar
        </button>
      </div>
      {errors[group.countryId] ? errorFor(group.countryId) : null}

      {changingCountry ? (
        <SearchCombobox
          id={`${group.id}-country`}
          label="Buscar país"
          value={countryQuery}
          placeholder="Escribe un país"
          unfinished={countryQuery.trim() !== ""}
          options={countryMatches.map((item) => ({ id: item.code, label: item.name }))}
          onQueryChange={setCountryQuery}
          onSelect={(option) => {
            // A city belongs to its country, whichever way the traveler changes it.
            if (option.id !== country) {
              onPatch({ [group.countryId]: option.id, [group.cityId]: "", ...(group.stateId ? { [group.stateId]: "" } : {}) });
              setCityDraft(null);
            }
            setChangingCountry(false);
            setCountryQuery("");
          }}
        />
      ) : null}

      {streetField ? (
        <div className="ex-field">
          <label htmlFor={streetField.id}>{streetField.labelEs}</label>
          <input
            id={streetField.id}
            value={street}
            placeholder={hints?.[streetField.id]}
            aria-invalid={errors[streetField.id] ? true : undefined}
            aria-describedby={errors[streetField.id] ? `${streetField.id}-error` : undefined}
            onChange={(event) => onPatch({ [streetField.id]: event.target.value })}
          />
          {errorFor(streetField.id)}
        </div>
      ) : null}

      {cityField && !leftOut ? (
        colombia ? (
          <div className="ex-field">
            <SearchCombobox
              id={cityField.id}
              label={cityField.labelEs}
              value={cityQuery}
              placeholder="Escribe un municipio"
              options={placeMatches.map((place) => ({ id: place.code, label: placeLabel(place) }))}
              emptyLabel={customCity}
              invalid={Boolean(errors[cityField.id])}
              describedBy={errors[cityField.id] ? `${cityField.id}-error` : undefined}
              unfinished={cityQuery.trim() !== "" && !city}
              onQueryChange={(query) => {
                setCityDraft(query);
                // What is saved is always what the box says, and the department goes with the town.
                const exact = exactPlace(places, query);
                const typed = !exact && query.trim() && searchPlaces(places, query).length === 0 ? query.trim() : "";
                const keepsState = typed && city && !places.some((place) => cityValueForPlace(place) === city);
                const patch: Ds160Answers = { [group.cityId]: exact ? cityValueForPlace(exact) : typed };
                if (group.stateId && !keepsState) patch[group.stateId] = exact?.department ?? "";
                onPatch(patch);
              }}
              onSelect={(option) => {
                if (option.id === "__custom__") {
                  setCityDraft(cityQuery.trim());
                  return;
                }
                const place = places.find((item) => item.code === option.id);
                if (!place) return;
                const patch: Ds160Answers = {
                  [group.countryId]: "COL",
                  [group.cityId]: cityValueForPlace(place),
                };
                if (group.stateId) patch[group.stateId] = place.department;
                onPatch(patch);
                setCityDraft(placeLabel(place));
              }}
            />
            {errorFor(cityField.id)}
          </div>
        ) : (
          <div className="ex-field">
            <label htmlFor={cityField.id}>{cityField.labelEs}</label>
            <input
              id={cityField.id}
              value={city}
              aria-invalid={errors[cityField.id] ? true : undefined}
              aria-describedby={errors[cityField.id] ? `${cityField.id}-error` : undefined}
              onChange={(event) => onPatch({ [group.cityId]: event.target.value })}
            />
            {errorFor(cityField.id)}
          </div>
        )
      ) : null}

      {cityField?.doesNotKnow ? (
        <button
          type="button"
          className="ex-dna"
          aria-pressed={city === DO_NOT_KNOW}
          onClick={() => {
            setCityDraft(null);
            onPatch({ [group.cityId]: city === DO_NOT_KNOW ? "" : DO_NOT_KNOW });
          }}
        >
          No lo sé
        </button>
      ) : null}

      {cityField?.doesNotApply && (!colombia || city === DOES_NOT_APPLY) ? (
        <button
          type="button"
          className="ex-dna"
          aria-pressed={city === DOES_NOT_APPLY}
          onClick={() => onPatch({ [group.cityId]: city === DOES_NOT_APPLY ? "" : DOES_NOT_APPLY })}
        >
          No aplica
        </button>
      ) : null}

      {stateField && state !== DOES_NOT_APPLY ? (
        <div className="ex-field">
          <label htmlFor={stateField.id}>{colombia ? "Departamento" : "Estado o provincia"}</label>
          <input
            id={stateField.id}
            value={state}
            readOnly={colombia && Boolean(state) && places.some((place) => place.department === state && cityValueForPlace(place) === city)}
            aria-invalid={errors[stateField.id] ? true : undefined}
            aria-describedby={errors[stateField.id] ? `${stateField.id}-error` : undefined}
            onChange={(event) => onPatch({ [stateField.id]: event.target.value })}
          />
          {errorFor(stateField.id)}
        </div>
      ) : null}

      {stateField?.doesNotApply && (!colombia || state === DOES_NOT_APPLY) ? (
        <button
          type="button"
          className="ex-dna"
          aria-pressed={state === DOES_NOT_APPLY}
          onClick={() => onPatch({ [stateField.id]: state === DOES_NOT_APPLY ? "" : DOES_NOT_APPLY })}
        >
          No aplica
        </button>
      ) : null}
    </div>
  );
}
