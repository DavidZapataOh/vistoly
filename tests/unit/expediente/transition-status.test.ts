import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationStatus, Database } from "@/lib/db/types";
import { transitionStatus, type ApplicationRecord } from "@/lib/expediente/workspace";

type AdminClient = SupabaseClient<Database>;

function applicationRow(status: ApplicationStatus): ApplicationRecord {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    traveler_id: "22222222-2222-2222-2222-222222222222",
    group_id: "33333333-3333-3333-3333-333333333333",
    schema_id: "us_b1b2_co",
    schema_version: "1",
    answers_enc: null,
    ds160_enc: null,
    ds160_progress: {},
    axis_words: null,
    status,
    ceac_app_id_enc: null,
    last_activity_at: "2026-12-26T00:00:00.000Z",
    is_second_attempt: false,
    previous_application_id: null,
    interview_reported_at: null,
  };
}

describe("transitionStatus", () => {
  it("invokes rpc as a bound method on the supabase client", async () => {
    const next = applicationRow("expediente");
    const mockClient = {
      rest: { url: "https://example.supabase.co" },
      async rpc(
        this: { rest?: { url: string } } | void,
        fn: string,
        args: { p_application_id: string; p_from: string; p_to: string },
      ) {
        if (this !== mockClient) {
          throw new TypeError("Cannot read properties of undefined (reading 'rest')");
        }
        if (!this.rest) {
          throw new TypeError("Cannot read properties of undefined (reading 'rest')");
        }
        expect(fn).toBe("transition_application_status");
        expect(args).toEqual({
          p_application_id: next.id,
          p_from: "escaner",
          p_to: "expediente",
        });
        return { data: next, error: null };
      },
    };

    const result = await transitionStatus(
      mockClient as unknown as AdminClient,
      next.id,
      "escaner",
      "expediente",
    );

    expect(result).toEqual(next);
  });

  it("returns null when the bound rpc reports an error", async () => {
    const mockClient = {
      rest: {},
      async rpc(this: unknown) {
        if (this !== mockClient) {
          throw new TypeError("Cannot read properties of undefined (reading 'rest')");
        }
        return { data: null, error: { message: "status transition is not allowed" } };
      },
    };

    const result = await transitionStatus(
      mockClient as unknown as AdminClient,
      "11111111-1111-1111-1111-111111111111",
      "escaner",
      "expediente",
    );

    expect(result).toBeNull();
  });
});
