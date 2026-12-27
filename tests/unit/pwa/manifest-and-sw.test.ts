import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngSize(relativePath: string): { width: number; height: number } {
  const data = readFileSync(path.join(ROOT, relativePath));
  expect(data.subarray(0, 8).equals(PNG_SIG)).toBe(true);
  return {
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
  };
}

describe("PWA manifest and service worker", () => {
  it("returns Brandkit D1 identity, locale, and install icons", () => {
    const payload = manifest();
    expect(payload.name).toBe("Vistoly");
    expect(payload.short_name).toBe("Vistoly");
    expect(payload.start_url).toBe("/escaner");
    expect(payload.scope).toBe("/");
    expect(payload.display).toBe("standalone");
    expect(payload.orientation).toBe("portrait-primary");
    expect(payload.lang).toBe("es-CO");
    expect(payload.theme_color).toBe("#0B5351");
    expect(payload.background_color).toBe("#F6F8F7");
    expect(payload.description).toMatch(/B1\/B2/);
    expect(payload.description?.toLowerCase()).not.toMatch(/aprobaci[oó]n|garantiz/);
    expect(payload.icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });

  it("ships valid PNG icons at the declared dimensions", () => {
    expect(readPngSize("public/icons/icon-192.png")).toEqual({ width: 192, height: 192 });
    expect(readPngSize("public/icons/icon-512.png")).toEqual({ width: 512, height: 512 });
    expect(readPngSize("public/icons/icon-maskable-512.png")).toEqual({ width: 512, height: 512 });
    expect(readPngSize("public/icons/apple-touch-icon.png")).toEqual({ width: 180, height: 180 });
  });

  it("keeps the service worker away from sensitive and authenticated routes", () => {
    const source = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    for (const route of [
      "/api/",
      "/cuenta",
      "/pasaporte",
      "/expediente",
      "/ds160",
      "/grupo",
      "/radar",
      "/checkout",
      "/agencia",
    ]) {
      expect(source).toContain(route);
    }
    expect(source).toContain('request.method !== "GET"');
    expect(source).toContain("/offline");
    expect(source).toContain("/icons/");
    expect(source).not.toMatch(/cache\.put\([^)]*\/api\//);
  });
});
