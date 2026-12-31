import { describe, expect, it } from "vitest";
import catalog from "@/lib/geo/divipola-places.json";
import { normalizeSearch } from "@/lib/geo/normalize";
import {
  cityValueForPlace,
  countryLabel,
  isColombiaCountry,
  loadCountries,
  loadDivipolaPlaces,
  placeLabel,
  searchCountries,
  searchPlaces,
  type DivipolaPlace,
} from "@/lib/geo/places";

const places = catalog.places as DivipolaPlace[];

describe("DANE DIVIPOLA place search", () => {
  it("bundles the official October 2026 municipality file", () => {
    expect(catalog.downloadUrl).toBe("https://geoportal.dane.gov.co/descargas/divipola/DIVIPOLA_Municipios.xlsx");
    expect(catalog.sourceUrl).toContain("dane.gov.co");
    expect(places).toHaveLength(1122);
    expect(places.filter((place) => place.kind === "Municipio")).toHaveLength(1103);
  });

  it("matches municipalities without accents or case", () => {
    expect(normalizeSearch("Bogotá")).toBe("bogota");
    const bogota = searchPlaces(places, "bogota");
    expect(bogota[0]?.code).toBe("11001");
    expect(placeLabel(bogota[0]!)).toBe("Bogotá, D.C.");
    expect(cityValueForPlace(bogota[0]!)).toBe("Bogotá");

    const medellin = searchPlaces(places, "mede");
    expect(medellin.some((place) => place.name === "Medellín" && place.department === "Antioquia")).toBe(true);
    expect(searchPlaces(places, "")).toEqual([]);
    expect(searchPlaces(places, "quia").length).toBeGreaterThan(0);
  });

  it("loads catalogs and labels Colombia and other countries", async () => {
    const catalogLoaded = await loadDivipolaPlaces();
    const again = await loadDivipolaPlaces();
    expect(again).toBe(catalogLoaded);
    const countries = await loadCountries();
    expect(countries.some((country) => country.code === "USA")).toBe(true);
    expect(isColombiaCountry(null)).toBe(true);
    expect(isColombiaCountry("COL")).toBe(true);
    expect(isColombiaCountry("USA")).toBe(false);
    expect(countryLabel(null, countries)).toBe("Colombia");
    expect(countryLabel("USA", countries)).toBe("Estados Unidos");
    expect(countryLabel("ZZ", countries)).toBe("ZZ");
    expect(searchCountries(countries, "")).toHaveLength(8);
    expect(searchCountries(countries, "estados")[0]?.code).toBe("USA");
    expect(searchCountries(countries, "tados").some((country) => country.code === "USA")).toBe(true);
    expect(placeLabel({ code: "1", name: "Cali", department: "Cali", departmentCode: "76", kind: "Municipio" })).toBe("Cali");
    expect(cityValueForPlace({ code: "76001", name: "Cali", department: "Valle", departmentCode: "76", kind: "Municipio" })).toBe(
      "Cali",
    );
  });
});
