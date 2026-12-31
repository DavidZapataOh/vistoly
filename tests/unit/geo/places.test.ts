import { describe, expect, it } from "vitest";
import catalog from "@/lib/geo/divipola-places.json";
import { normalizeSearch } from "@/lib/geo/normalize";
import { cityValueForPlace, placeLabel, searchPlaces, type DivipolaPlace } from "@/lib/geo/places";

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
  });
});
