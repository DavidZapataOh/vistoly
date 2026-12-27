import { describe, expect, it } from "vitest";
import { parseConfirmedAppointment } from "@/lib/ais-radar/parser";
import { classifyAisHttpStatus, HttpAisTransport } from "@/lib/ais-radar/transport";
import {
  AisAuthError,
  AisParserError,
  AisRateLimitError,
  AisSessionExpiredError,
  AisTransientError,
} from "@/lib/ais-radar/types";

const CONTINUE_ACTIONS_HTML = `<!doctype html>
<html>
  <head><meta name="csrf-token" content="csrf-live"></head>
  <body>
    <h1>Continue</h1>
    <a class="button" href="/es-co/niv/groups/445566">Continue</a>
  </body>
</html>`;

const GROUP_HTML = `<!doctype html>
<html>
  <head><meta name="csrf-token" content="csrf-live"></head>
  <body>
    <div class="application card">
      <p class="consular-appt">
        14 May, 2026, 08:00, Bogota
      </p>
    </div>
  </body>
</html>`;

describe("AIS HTTP transport status checks", () => {
  it("throws typed errors for auth, rate limit, and transient statuses", () => {
    expect(() => classifyAisHttpStatus(401, null, "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(403, null, "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(302, "/es-co/niv/users/sign_in", "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(429, null, "days")).toThrow(AisRateLimitError);
    expect(() => classifyAisHttpStatus(503, null, "days")).toThrow(AisTransientError);
    expect(() => classifyAisHttpStatus(302, "/es-co/niv/users/sign_in", "login")).toThrow(AisAuthError);
  });

  it("does not parse an unauthorized days response as JSON", async () => {
    const transport = new HttpAisTransport(async () => new Response("nope", { status: 401 }));
    await expect(
      transport.getDays({ sessionCookie: "stale", scheduleId: "1", facilityId: 25 }),
    ).rejects.toBeInstanceOf(AisSessionExpiredError);
  });

  it("reads the confirmed appointment from continue_actions and the group page", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/continue_actions")) {
        return new Response(CONTINUE_ACTIONS_HTML, { status: 200 });
      }
      if (url.includes("/niv/groups/445566")) {
        return new Response(GROUP_HTML, { status: 200 });
      }
      return new Response("missing", { status: 404 });
    };
    const transport = new HttpAisTransport(fetchImpl);
    const html = await transport.readConfirmedAppointment({
      sessionCookie: "live-session",
      scheduleId: "9988",
      countryCode: "es-co",
    });
    expect(html).toContain('class="consular-appt"');
    expect(parseConfirmedAppointment(html).date).toBe("2026-05-14");
  });

  it("fails closed when the continue_actions group link is missing", async () => {
    const transport = new HttpAisTransport(async () => {
      return new Response(`<html><body><a href="/es-co/niv/schedule/1/appointment">Schedule</a></body></html>`, {
        status: 200,
      });
    });
    await expect(
      transport.readConfirmedAppointment({ sessionCookie: "live-session", scheduleId: "9988" }),
    ).rejects.toBeInstanceOf(AisParserError);
  });

  it("fails closed when the group page has no consular-appt marker", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/continue_actions")) {
        return new Response(CONTINUE_ACTIONS_HTML, { status: 200 });
      }
      return new Response(`<html><body><p>Visa fee paid on 2026-01-15</p></body></html>`, { status: 200 });
    };
    const transport = new HttpAisTransport(fetchImpl);
    const html = await transport.readConfirmedAppointment({
      sessionCookie: "live-session",
      scheduleId: "9988",
    });
    expect(() => parseConfirmedAppointment(html)).toThrow(AisParserError);
  });

  it("treats a sign_in redirect on continue_actions as an expired session", async () => {
    const transport = new HttpAisTransport(async () => {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://ais.usvisa-info.com/es-co/niv/users/sign_in" },
      });
    });
    await expect(
      transport.readConfirmedAppointment({ sessionCookie: "stale", scheduleId: "9988" }),
    ).rejects.toBeInstanceOf(AisSessionExpiredError);
  });
});
