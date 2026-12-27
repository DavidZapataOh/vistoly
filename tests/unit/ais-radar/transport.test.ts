import { afterEach, describe, expect, it } from "vitest";
import { parseConfirmedAppointment } from "@/lib/ais-radar/parser";
import {
  classifyAisHttpStatus,
  createAisTransport,
  HttpAisTransport,
  MockAisTransport,
} from "@/lib/ais-radar/transport";
import {
  AisAuthError,
  AisParserError,
  AisRateLimitError,
  AisSessionExpiredError,
  AisTransientError,
} from "@/lib/ais-radar/types";

type CapturedRequest = {
  url: string;
  headers: Headers;
  dispatcher: unknown;
};

const PROXY_URL = "http://proxy-user:proxy-secret@127.0.0.1:8080";
const ORIGINAL_TRANSPORT_MODE = process.env.AIS_TRANSPORT_MODE;
const ORIGINAL_PROXY_URL = process.env.AIS_PROXY_URL;

function restoreEnv(name: "AIS_TRANSPORT_MODE" | "AIS_PROXY_URL", value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
    return;
  }
  process.env[name] = value;
}

function captureFetch(responseFactory?: (url: string) => Response): {
  fetchImpl: typeof fetch;
  calls: CapturedRequest[];
} {
  const calls: CapturedRequest[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      headers,
      dispatcher: (init as RequestInit & { dispatcher?: unknown } | undefined)?.dispatcher,
    });
    if (responseFactory) return responseFactory(String(input));
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fetchImpl, calls };
}

function expectNoProxyLeak(value: string) {
  expect(value).not.toContain("x-ais-proxy-url");
  expect(value).not.toContain(PROXY_URL);
  expect(value).not.toContain("proxy-user");
  expect(value).not.toContain("proxy-secret");
  expect(value).not.toContain("127.0.0.1:8080");
}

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

describe("AIS live HTTP transport proxy and headers", () => {
  afterEach(() => {
    restoreEnv("AIS_TRANSPORT_MODE", ORIGINAL_TRANSPORT_MODE);
    restoreEnv("AIS_PROXY_URL", ORIGINAL_PROXY_URL);
  });

  it("attaches a reusable proxy dispatcher when proxyUrl is provided", async () => {
    const { fetchImpl, calls } = captureFetch();
    const transport = new HttpAisTransport(fetchImpl, PROXY_URL);

    await transport.getDays({ sessionCookie: "live-session", scheduleId: "1", facilityId: 25 });
    await transport.getTimes({
      sessionCookie: "live-session",
      scheduleId: "1",
      facilityId: 25,
      date: "2026-05-14",
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.dispatcher).toBeDefined();
    expect(calls[1]?.dispatcher).toBe(calls[0]?.dispatcher);
  });

  it("omits the proxy dispatcher when proxyUrl is unset", async () => {
    delete process.env.AIS_PROXY_URL;
    const { fetchImpl, calls } = captureFetch();
    const transport = new HttpAisTransport(fetchImpl, undefined);

    await transport.getDays({ sessionCookie: "live-session", scheduleId: "1", facilityId: 25 });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.dispatcher).toBeUndefined();
  });

  it("never sends x-ais-proxy-url or proxy credentials in request headers", async () => {
    const { fetchImpl, calls } = captureFetch();
    const transport = new HttpAisTransport(fetchImpl, PROXY_URL);

    await transport.getDays({ sessionCookie: "live-session", scheduleId: "1", facilityId: 25 });
    await transport.getAppointmentPage({ sessionCookie: "live-session", scheduleId: "1" });

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.headers.get("x-ais-proxy-url")).toBeNull();
      expectNoProxyLeak([...call.headers.entries()].flat().join("\n"));
    }
  });

  it("never exposes proxy credentials when proxy configuration is invalid", () => {
    try {
      new HttpAisTransport(async () => new Response("[]", { status: 200 }), "not-a-proxy-url-with-proxy-secret");
      throw new Error("expected invalid proxy configuration to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(AisTransientError);
      const text = error instanceof Error ? `${error.name} ${error.message} ${error.stack ?? ""}` : String(error);
      expect(text).not.toContain("proxy-secret");
      expect(text).not.toContain("not-a-proxy-url-with-proxy-secret");
    }
  });

  it("never exposes proxy credentials in thrown error messages", async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new Error(`connect failed via ${PROXY_URL}`);
    };
    const transport = new HttpAisTransport(fetchImpl, PROXY_URL);

    try {
      await transport.getDays({ sessionCookie: "live-session", scheduleId: "1", facilityId: 25 });
      throw new Error("expected getDays to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(AisTransientError);
      expectNoProxyLeak(error instanceof Error ? `${error.name} ${error.message} ${error.stack ?? ""}` : String(error));
    }
  });

  it("includes browser User-Agent and Accept-Language without overriding caller headers", async () => {
    const { fetchImpl, calls } = captureFetch((url) => {
      if (url.includes("/appointment/days/")) {
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(
        `<!doctype html><html><head><meta name="csrf-token" content="csrf-live"></head><body>sign in</body></html>`,
        {
          status: 200,
          headers: { "set-cookie": "_yatri_session=live-session; Path=/" },
        },
      );
    });
    const transport = new HttpAisTransport(fetchImpl, undefined);

    await transport.getDays({ sessionCookie: "live-session", scheduleId: "1", facilityId: 25 });
    await transport.login({ email: "radar@example.com", password: "secret", countryCode: "es-co" });

    const daysCall = calls.find((call) => call.url.includes("/appointment/days/"));
    const loginPost = calls.find((call) => call.url.includes("/users/sign_in") && call.headers.get("X-CSRF-Token"));

    expect(daysCall?.headers.get("User-Agent")).toMatch(/Mozilla\/5\.0/);
    expect(daysCall?.headers.get("Accept-Language")).toMatch(/es-CO/);
    expect(daysCall?.headers.get("Accept")).toBe("application/json");
    expect(daysCall?.headers.get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(daysCall?.headers.get("Cookie")).toBe("_yatri_session=live-session");

    expect(loginPost?.headers.get("User-Agent")).toMatch(/Mozilla\/5\.0/);
    expect(loginPost?.headers.get("Accept-Language")).toMatch(/es-CO/);
    expect(loginPost?.headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(loginPost?.headers.get("Cookie")).toContain("_yatri_session=");
    expect(loginPost?.headers.get("X-CSRF-Token")).toBe("csrf-live");
  });

  it("returns HttpAisTransport when AIS_TRANSPORT_MODE=live and MockAisTransport otherwise", () => {
    process.env.AIS_TRANSPORT_MODE = "live";
    expect(createAisTransport()).toBeInstanceOf(HttpAisTransport);

    process.env.AIS_TRANSPORT_MODE = "mock";
    expect(createAisTransport()).toBeInstanceOf(MockAisTransport);

    delete process.env.AIS_TRANSPORT_MODE;
    expect(createAisTransport()).toBeInstanceOf(MockAisTransport);
  });
});
