import { describe, expect, it } from "vitest";
import schema from "@/lib/visa-engine/schemas/us-b1b2.co.json";
import { SCAN_QUESTIONS, SCAN_STEP_COUNT } from "@/lib/visa-engine/questions";

describe("us-b1b2 Colombia v2 schema", () => {
  it("declares the 9-step diagnostic with duration ranges and Q7 multi-select", () => {
    expect(schema.questions).toHaveLength(9);
    expect(SCAN_STEP_COUNT).toBe(9);
    expect(SCAN_QUESTIONS.map((question) => question.id)).toEqual([
      "purpose",
      "durationDays",
      "companion",
      "occupation",
      "tenure",
      "funding",
      "ties",
      "travelHistory",
      "visaHistory",
    ]);
    expect(SCAN_QUESTIONS[1]?.type).toBe("duration");
    expect(SCAN_QUESTIONS[1]?.ranges).toHaveLength(4);
    expect(SCAN_QUESTIONS[6]?.type).toBe("multi");
    expect(SCAN_QUESTIONS[0]?.options).toHaveLength(4);
  });
});
