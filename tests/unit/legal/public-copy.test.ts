import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const USER_FACING_FILES = [
  "app/(marketing)/privacidad/page.tsx",
  "app/(marketing)/terminos/page.tsx",
  "components/marketing/shared.tsx",
  "components/marketing/s3.tsx",
  "components/app/checkout-panel.tsx",
  "app/(app)/checkout/page.tsx",
  "app/(app)/checkout/sandbox/page.tsx",
  "components/app/sandbox-checkout-panel.tsx",
];

function read(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("public legal and checkout copy", () => {
  it("identifies GLEMO S.A.S. without a street address or leftover Wompi references", () => {
    const corpus = USER_FACING_FILES.map(read).join("\n");
    expect(corpus).toContain("GLEMO S.A.S.");
    expect(corpus).toContain("902.091.972-5");
    expect(corpus).toContain("Medellín, Antioquia, Colombia");
    expect(corpus).toContain("hola@vistoly.com");
    expect(corpus).not.toMatch(/Wompi|wompi|WOMPI/);
    expect(corpus).not.toMatch(/Daviplata/i);
    expect(corpus).toMatch(/PSE/);
    expect(corpus).toMatch(/Nequi/);
    expect(corpus).toMatch(/Botón Bancolombia/);
    expect(corpus).not.toMatch(/\b(Calle|Carrera|Avenida|Cra\.|Cl\.)\b/i);
    expect(corpus).not.toMatch(/\b(calle|carrera)\s+\d+/i);
    expect(corpus).not.toMatch(/licencia de software|asesor[ií]a de visa|tramitaci[oó]n de visa/i);
    expect(corpus).toMatch(/SaaS|plataforma tecnológica de autoservicio en la nube/);
  });

  it("keeps Colombia compliance wording on the legal pages", () => {
    const privacy = read("app/(marketing)/privacidad/page.tsx");
    const terms = read("app/(marketing)/terminos/page.tsx");
    expect(privacy).toContain("Ley 1581 de 2012");
    expect(privacy).toContain("Superintendencia de Industria y Comercio");
    expect(terms).toContain("USD 185");
    expect(terms).toContain("YES — VISTOLY");
    expect(terms).toContain("Ley 2300 de 2023");
    expect(terms).toContain("Art. 476 num. 21");
    expect(terms).toContain("Bold");
  });

  it("names payment methods on the landing without Bold and keeps Bold on the legal pages", () => {
    const landing = read("components/marketing/s3.tsx");
    const privacy = read("app/(marketing)/privacidad/page.tsx");
    const terms = read("app/(marketing)/terminos/page.tsx");
    expect(landing).toContain("Pagas con PSE, Nequi, Botón Bancolombia o tarjeta.");
    expect(landing).not.toMatch(/\bBold\b/);
    expect(terms).toContain("Bold");
    expect(privacy.includes("Bold") || terms.includes("Bold")).toBe(true);
  });
});
