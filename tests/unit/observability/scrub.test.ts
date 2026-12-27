import { afterEach, describe, expect, it, vi } from "vitest";
import {
  reportSafeError,
  reportWebVital,
  scrubError,
  scrubObject,
  scrubString,
  scrubUrl,
} from "@/lib/observability/scrub";

const EMAIL = "laura.perez@correo.com";
const CO_PHONE = "+57 300 123 4567";
const CO_PASSPORT = "AO123456";
const US_PASSPORT = "123456789";
const ICAO_PASSPORT = "L898902C3";
const MRZ_LINE_1 = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<";
const MRZ_LINE_2 = "L898902C36UTO7408122F1204159ZE184226B<<<<<10";
const JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
const AIS_PASSWORD = "AisSecret!99";
const INVITE = "https://vistoly.com/grupo/invitacion/inv_live_9f3aK2pQ";

function assertNoSecrets(serialized: string) {
  expect(serialized).not.toContain(EMAIL);
  expect(serialized).not.toContain("300 123 4567");
  expect(serialized).not.toContain("3001234567");
  expect(serialized).not.toContain(CO_PASSPORT);
  expect(serialized).not.toContain(US_PASSPORT);
  expect(serialized).not.toContain(ICAO_PASSPORT);
  expect(serialized).not.toContain(MRZ_LINE_1);
  expect(serialized).not.toContain(MRZ_LINE_2);
  expect(serialized).not.toContain(JWT);
  expect(serialized).not.toContain(AIS_PASSWORD);
  expect(serialized).not.toContain("inv_live_9f3aK2pQ");
  expect(serialized).not.toContain("super-secret-cookie");
  expect(serialized).not.toContain("dek-material");
  expect(serialized).not.toContain("cipher-blob");
}

describe("observability PII scrubber", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("scrubs emails, phones, passports, MRZ lines, JWTs, and Bearer headers", () => {
    const dirty = [
      `Contact ${EMAIL}`,
      `Phone ${CO_PHONE}`,
      `CO passport ${CO_PASSPORT}`,
      `US passport ${US_PASSPORT}`,
      `ICAO ${ICAO_PASSPORT}`,
      MRZ_LINE_1,
      MRZ_LINE_2,
      `Authorization Bearer ${JWT}`,
      `jwt=${JWT}`,
    ].join(" | ");
    const clean = scrubString(dirty);
    assertNoSecrets(clean);
    expect(clean).toContain("[redacted]");
  });

  it("scrubs cookies, AIS credentials, and invite tokens in URLs", () => {
    expect(scrubString("Cookie: session=super-secret-cookie; Path=/")).not.toContain("super-secret-cookie");
    expect(scrubString("ais_password=AisSecret!99")).not.toContain(AIS_PASSWORD);
    expect(scrubUrl(INVITE)).toBe("https://vistoly.com/grupo/invitacion/[redacted]");
    expect(scrubUrl("/grupo/invitacion/inv_live_9f3aK2pQ?token=abc&email=laura.perez@correo.com")).toBe(
      "/grupo/invitacion/[redacted]?token=%5Bredacted%5D&email=%5Bredacted%5D",
    );
    expect(scrubUrl("https://vistoly.com/escaner?para=familia")).toContain("para=familia");
    expect(scrubUrl("https://vistoly.com/cuenta?code=oauth-code&password=secret")).not.toContain("oauth-code");
  });

  it("redacts nested error and metadata objects without leaking encryption fields", () => {
    const clean = scrubObject({
      step: "pasaporte",
      email: EMAIL,
      phone: CO_PHONE,
      passport_number: CO_PASSPORT,
      dek: "dek-material",
      iv: "iv-bytes",
      ciphertext: "cipher-blob",
      passport_fields_enc: "cipher-blob",
      nested: {
        authorization: `Bearer ${JWT}`,
        cookie: "session=super-secret-cookie",
        note: `Call ${CO_PHONE} about ${ICAO_PASSPORT}`,
        mrz: MRZ_LINE_1,
        ais_password: AIS_PASSWORD,
      },
    });
    const serialized = JSON.stringify(clean);
    assertNoSecrets(serialized);
    expect(serialized).toContain("pasaporte");
  });

  it("scrubs Error instances used by reportSafeError", () => {
    const error = new Error(`Vault failed for ${EMAIL} passport ${CO_PASSPORT} ${MRZ_LINE_1}`);
    const clean = scrubError(error, {
      url: INVITE,
      token: "invite-token",
      dek: "dek-material",
    });
    assertNoSecrets(JSON.stringify(clean));
  });

  it("forwards only scrubbed payloads to PostHog on the client", () => {
    const capture = vi.fn();
    vi.stubGlobal("window", { posthog: { capture } });
    reportWebVital({
      id: "v1",
      name: "LCP",
      value: 1200,
      rating: "good",
    });
    reportSafeError(new Error(`Login failed for ${EMAIL}`), {
      password: AIS_PASSWORD,
      href: INVITE,
    });
    expect(capture).toHaveBeenCalledTimes(2);
    const serialized = JSON.stringify(capture.mock.calls);
    assertNoSecrets(serialized);
    expect(serialized).toContain("web_vital");
    expect(serialized).toContain("app_error");
  });

  it("emits scrubbed structured JSON on the server", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    reportWebVital({ name: "CLS", value: 0.02 });
    reportSafeError(new Error(`Cookie: session=super-secret-cookie for ${EMAIL}`));
    const output = [...info.mock.calls, ...errorLog.mock.calls].flat().join("\n");
    expect(output).toContain("vistoly-observability");
    assertNoSecrets(output);
  });
});
