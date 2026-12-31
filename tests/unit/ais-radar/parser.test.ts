import { describe, expect, it } from "vitest";
import {
  hasCsrfTokenMeta,
  parseAppointmentForm,
  parseConfirmedAppointment,
  parseContinueActionsGroupUrl,
  parseCsrfToken,
  parseDaysJson,
  parseTimesJson,
} from "@/lib/ais-radar/parser";
import { AisParserError } from "@/lib/ais-radar/types";

describe("AIS radar parser", () => {
  it("parses Bogota consular and ASC days plus bookable times", () => {
    const consularDays = parseDaysJson(
      JSON.stringify([
        { date: "2026-04-10", business_day: true },
        { date: "2026-04-11", business_day: false },
      ]),
      "days/25",
    );
    const ascDays = parseDaysJson(JSON.stringify([{ date: "2026-04-09", business_day: true }]), "days/26");
    expect(consularDays).toEqual([
      { date: "2026-04-10", businessDay: true },
      { date: "2026-04-11", businessDay: false },
    ]);
    expect(ascDays[0]?.date).toBe("2026-04-09");

    const times = parseTimesJson(
      JSON.stringify({
        available_times: ["07:00", "08:00", "09:30"],
        business_times: ["08:00", "09:00", "09:30"],
      }),
      "times/25",
    );
    expect(times.bookableTimes).toEqual(["08:00", "09:30"]);
  });

  it("reads the login csrf token and appointment hidden fields", () => {
    const html = `<html><head><meta name="csrf-token" content="csrf-live"></head>
      <body><input type="hidden" name="authenticity_token" value="auth-live">
      <div data-appointment-date="2026-08-20" data-appointment-time="08:15">cita</div></body></html>`;
    expect(parseCsrfToken(html)).toBe("csrf-live");
    expect(hasCsrfTokenMeta(html)).toBe(true);
    expect(hasCsrfTokenMeta("<html><body>no token</body></html>")).toBe(false);
    expect(parseAppointmentForm(html).authenticityToken).toBe("auth-live");
    expect(parseConfirmedAppointment(html).date).toBe("2026-08-20");
  });

  it("fails closed on Cloudflare, HTML, and malformed JSON", () => {
    expect(() => parseDaysJson("<html>Just a moment... cf-browser-verification</html>")).toThrow(AisParserError);
    expect(() => parseTimesJson("<html><body>unexpected</body></html>")).toThrow(AisParserError);
    expect(() => parseDaysJson("{not-json")).toThrow(AisParserError);
    expect(() => parseTimesJson(JSON.stringify({ available_times: ["8:00"], business_times: [] }))).toThrow(
      AisParserError,
    );
    expect(() => parseCsrfToken("<html><body>no token</body></html>")).toThrow(AisParserError);
    expect(() => parseDaysJson("")).toThrow(AisParserError);
    expect(() => parseDaysJson(JSON.stringify({ date: "2026-04-09" }))).toThrow(AisParserError);
    expect(() => parseDaysJson(JSON.stringify(["bad"]))).toThrow(AisParserError);
    expect(() => parseDaysJson(JSON.stringify([{ date: "09-04-2026", business_day: true }]))).toThrow(AisParserError);
    expect(() => parseDaysJson(JSON.stringify([{ date: "2026-04-09", business_day: "yes" }]))).toThrow(AisParserError);
    expect(() => parseTimesJson(JSON.stringify([]))).toThrow(AisParserError);
    expect(() => parseTimesJson(JSON.stringify({ available_times: ["08:00"] }))).toThrow(AisParserError);
    expect(() => parseTimesJson(JSON.stringify({ available_times: ["08:00"], business_times: ["8:00"] }))).toThrow(
      AisParserError,
    );
    expect(() => parseContinueActionsGroupUrl("", "https://ais.usvisa-info.com")).toThrow(AisParserError);
    expect(() =>
      parseContinueActionsGroupUrl("<html>Just a moment... cf-browser-verification</html>", "https://ais.usvisa-info.com"),
    ).toThrow(AisParserError);
    expect(() =>
      parseContinueActionsGroupUrl('<form action="/users/sign_in"><input name="user[password]"></form>', "https://ais.usvisa-info.com"),
    ).toThrow(AisParserError);
    expect(() =>
      parseContinueActionsGroupUrl('<a href="https://evil.example/groups/1">grupo</a>', "https://ais.usvisa-info.com"),
    ).toThrow(AisParserError);
    expect(() => parseConfirmedAppointment('<form action="/users/sign_in"><input name="user[password]"></form>')).toThrow(
      AisParserError,
    );
    expect(() => parseConfirmedAppointment("<html><body>sin cita</body></html>")).toThrow(AisParserError);
    expect(() =>
      parseAppointmentForm('<meta name="csrf-token" content="csrf"><html></html>'),
    ).toThrow(AisParserError);
  });

  it("reads a confirmed date only from explicit AIS appointment markers", () => {
    expect(
      parseConfirmedAppointment(
        `<html><body><p class="consular-appt">14 May, 2026, 08:00</p></body></html>`,
      ).date,
    ).toBe("2026-05-14");
    expect(
      parseConfirmedAppointment(`<html><body>Consular Appointment: 2026-06-02 09:15</body></html>`).date,
    ).toBe("2026-06-02");
    expect(parseConfirmedAppointment(`<html><body>Cita Consular: 3 julio 2026</body></html>`).date).toBe(
      "2026-07-03",
    );
  });

  it("fails closed instead of charging from an arbitrary date on the page", () => {
    expect(() =>
      parseConfirmedAppointment(
        `<html><body><p>Visa fee paid on 2026-01-15</p><p>consular section 2026-04-01</p></body></html>`,
      ),
    ).toThrow(AisParserError);
    expect(() => parseConfirmedAppointment(`<html><body>Appointment 2026-05-10</body></html>`)).toThrow(
      AisParserError,
    );
  });

  it("extracts the AIS group URL from continue_actions and fails closed when it is missing", () => {
    expect(
      parseContinueActionsGroupUrl(
        `<html><body><a href="/es-co/niv/groups/445566">Continue</a></body></html>`,
        "https://ais.usvisa-info.com",
      ),
    ).toBe("https://ais.usvisa-info.com/es-co/niv/groups/445566");
    expect(() =>
      parseContinueActionsGroupUrl(
        `<html><body><a href="/es-co/niv/schedule/1/appointment">Schedule</a></body></html>`,
        "https://ais.usvisa-info.com",
      ),
    ).toThrow(AisParserError);
  });
});
