import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HttpAisTransport,
  MockAisTransport,
  createAisTransport,
  defaultMockState,
  setMockAisTransport,
} from "@/lib/ais-radar/transport";
import { AisSessionExpiredError, AisTransientError } from "@/lib/ais-radar/types";

describe("AIS HTTP transport", () => {
  afterEach(() => {
    delete process.env.AIS_TRANSPORT_MODE;
    delete process.env.AIS_PROXY_URL;
    delete process.env.AIS_MOCK_LATENCY_MS;
    setMockAisTransport(null);
    vi.unstubAllGlobals();
  });

  it("rejects an invalid proxy and requires a proxy for live mode", () => {
    expect(() => new HttpAisTransport(async () => new Response("ok"), "ftp://proxy.example")).toThrow(AisTransientError);
    process.env.AIS_TRANSPORT_MODE = "live";
    process.env.AIS_PROXY_URL = "http://127.0.0.1:8888";
    expect(createAisTransport()).toBeInstanceOf(HttpAisTransport);
  });

  it("submits a reschedule with ASC fields and reads a confirmed appointment", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/continue_actions")) {
        return new Response('<a href="/es-co/niv/groups/99">grupo</a>', { status: 200 });
      }
      if (url.includes("/groups/")) {
        return new Response('<div class="consular-appt" data-appointment-date="2026-08-20">Cita</div>', { status: 200 });
      }
      return new Response("scheduled", { status: 200 });
    });
    const transport = new HttpAisTransport(fetchImpl as unknown as typeof fetch);
    const html = await transport.submitReschedule({
      sessionCookie: "session",
      scheduleId: "12345",
      consulateDate: "2026-05-12",
      consulateTime: "08:15",
      ascDate: "2026-05-11",
      ascTime: "07:00",
      authenticityToken: "auth",
      csrfToken: "csrf",
    });
    expect(html).toBe("scheduled");
    const confirmed = await transport.readConfirmedAppointment({ sessionCookie: "session", scheduleId: "12345" });
    expect(confirmed).toContain("2026-08-20");
  });

  it("treats a sign-in group page as an expired session", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/continue_actions")) {
        return new Response('<a href="/es-co/niv/groups/99">grupo</a>', { status: 200 });
      }
      return new Response('<form action="/users/sign_in"><input name="user[password]"></form>', { status: 200 });
    });
    const transport = new HttpAisTransport(fetchImpl as unknown as typeof fetch);
    await expect(
      transport.readConfirmedAppointment({ sessionCookie: "session", scheduleId: "12345" }),
    ).rejects.toBeInstanceOf(AisSessionExpiredError);
  });

  it("waits for mock latency and can replace the mock singleton", async () => {
    process.env.AIS_MOCK_LATENCY_MS = "1";
    const mock = new MockAisTransport(defaultMockState());
    setMockAisTransport(mock);
    expect(createAisTransport()).toBe(mock);
    await expect(mock.getDays({ sessionCookie: "wrong", scheduleId: "1", facilityId: 25 })).rejects.toBeInstanceOf(
      AisSessionExpiredError,
    );
  });
});
