import { normalizeSearch } from "@/lib/geo/normalize";

export type DivipolaPlace = {
  code: string;
  name: string;
  department: string;
  departmentCode: string;
  kind: string;
};

export type CountryOption = {
  code: string;
  name: string;
};

export type PlaceCatalog = {
  source: string;
  sourceUrl: string;
  downloadUrl: string;
  places: DivipolaPlace[];
};

let placesPromise: Promise<PlaceCatalog> | null = null;
let countriesPromise: Promise<CountryOption[]> | null = null;

export function loadDivipolaPlaces(): Promise<PlaceCatalog> {
  if (!placesPromise) {
    placesPromise = import("@/lib/geo/divipola-places.json").then((mod) => mod.default as PlaceCatalog);
  }
  return placesPromise;
}

export function loadCountries(): Promise<CountryOption[]> {
  if (!countriesPromise) {
    countriesPromise = import("@/lib/geo/countries.json").then((mod) =>
      (mod.default as Array<[string, string]>).map(([code, name]) => ({ code, name })),
    );
  }
  return countriesPromise;
}

export function isColombiaCountry(value: string | null | undefined): boolean {
  if (!value) return true;
  const normalized = normalizeSearch(value);
  return normalized === "col" || normalized === "co" || normalized === "colombia";
}

export function countryLabel(value: string | null | undefined, countries: CountryOption[]): string {
  if (!value || isColombiaCountry(value)) return "Colombia";
  const match = countries.find((country) => country.code === value || normalizeSearch(country.name) === normalizeSearch(value));
  return match?.name ?? value;
}

export function placeLabel(place: DivipolaPlace): string {
  if (place.name === place.department) return place.name;
  return `${place.name}, ${place.department}`;
}

export function cityValueForPlace(place: DivipolaPlace): string {
  return place.code === "11001" ? "Bogotá" : place.name;
}

export function searchPlaces(places: DivipolaPlace[], query: string, limit = 8): DivipolaPlace[] {
  const needle = normalizeSearch(query);
  if (!needle) return [];
  const starts: DivipolaPlace[] = [];
  const contains: DivipolaPlace[] = [];
  for (const place of places) {
    const haystack = normalizeSearch(`${place.name} ${place.department} ${placeLabel(place)}`);
    if (haystack.startsWith(needle) || normalizeSearch(place.name).startsWith(needle)) starts.push(place);
    else if (haystack.includes(needle)) contains.push(place);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

export function searchCountries(countries: CountryOption[], query: string, limit = 8): CountryOption[] {
  const needle = normalizeSearch(query);
  if (!needle) return countries.slice(0, limit);
  // Guinea comes before Guinea Ecuatorial once the whole name is there.
  const exact: CountryOption[] = [];
  const starts: CountryOption[] = [];
  const contains: CountryOption[] = [];
  for (const country of countries) {
    const haystack = normalizeSearch(`${country.name} ${country.code}`);
    if (normalizeSearch(country.name) === needle) exact.push(country);
    else if (haystack.startsWith(needle) || normalizeSearch(country.name).startsWith(needle)) starts.push(country);
    else if (haystack.includes(needle)) contains.push(country);
  }
  return [...exact, ...starts, ...contains].slice(0, limit);
}
