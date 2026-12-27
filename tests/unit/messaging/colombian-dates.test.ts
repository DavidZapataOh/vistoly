import { describe, expect, it } from "vitest";
import {
  formatColombianDate,
  formatColombianDateTime,
  normalizeWhatsAppButtonId,
} from "@/lib/messaging/whatsapp";

describe("Colombian Spanish date formatting", () => {
  it("formats YYYY-MM-DD without UTC day-shift drift", () => {
    expect(formatColombianDate("2027-03-15")).toBe("15 de marzo de 2027");
    expect(formatColombianDate("2027-11-20")).toBe("20 de noviembre de 2027");
    expect(formatColombianDate("2027-01-01")).toBe("1 de enero de 2027");
    expect(formatColombianDate("2027-12-31")).toBe("31 de diciembre de 2027");
  });

  it("formats morning, afternoon, midnight, and noon times", () => {
    expect(formatColombianDateTime("2027-03-15", "08:30")).toBe("15 de marzo de 2027 a las 8:30 a. m.");
    expect(formatColombianDateTime("2027-03-15", "14:15")).toBe("15 de marzo de 2027 a las 2:15 p. m.");
    expect(formatColombianDateTime("2027-03-15", "00:00")).toBe("15 de marzo de 2027 a las 12:00 a. m.");
    expect(formatColombianDateTime("2027-03-15", "12:00")).toBe("15 de marzo de 2027 a las 12:00 m.");
    expect(formatColombianDateTime("2027-03-15", "12:15")).toBe("15 de marzo de 2027 a las 12:15 p. m.");
  });
});

describe("WhatsApp button normalization", () => {
  it("maps canonical ids and Spanish quick-reply labels", () => {
    expect(normalizeWhatsAppButtonId("confirm_slot")).toBe("confirm_slot");
    expect(normalizeWhatsAppButtonId("  Confirmar cita ")).toBe("confirm_slot");
    expect(normalizeWhatsAppButtonId("MANTENER ACTUAL")).toBe("keep_current");
    expect(normalizeWhatsAppButtonId("Pausar radar")).toBe("pause_radar");
    expect(normalizeWhatsAppButtonId("unknown")).toBeNull();
  });
});
