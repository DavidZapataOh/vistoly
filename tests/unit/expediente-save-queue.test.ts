import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaveQueue, type SaveResult } from "@/lib/expediente/save-queue";

describe("saving the dossier", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(delay = 300) {
    const sent: Array<Record<string, unknown>> = [];
    const states: unknown[] = [];
    let fail = false;
    let open = 0;
    let mostOpen = 0;
    const queue = createSaveQueue(
      async (_traveler, patch): Promise<SaveResult | null> => {
        mostOpen = Math.max(mostOpen, ++open);
        sent.push(patch);
        await new Promise((resolve) => setTimeout(resolve, delay));
        open -= 1;
        return fail ? null : { missing: [] };
      },
      (state) => states.push(state),
    );
    return { queue, sent, states, fail: (value: boolean) => (fail = value), mostOpen: () => mostOpen };
  }

  it("sends one request for a whole sentence", async () => {
    const { queue, sent, states } = setup();
    for (let length = 1; length <= 80; length += 1) {
      queue.add("t", { jobDuties: "x".repeat(length) });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([{ jobDuties: "x".repeat(80) }]);
    expect(states.at(-1)).toBe("saved");
  });

  it("does not wait again when everything is already saved", async () => {
    const { queue, sent } = setup();
    const first = queue.commit("t", { a: "1", prefilled: "yes" });
    await vi.runAllTimersAsync();
    expect(await first).toEqual({ missing: [] });
    queue.add("t", { a: "2" });
    await vi.runAllTimersAsync();
    expect(await queue.commit("t", { a: "2", prefilled: "yes" })).toEqual({ missing: [] });
    expect(sent).toEqual([{ a: "1", prefilled: "yes" }, { a: "2" }]);
  });

  it("saves right away when the traveler continues, one request at a time", async () => {
    const { queue, sent, mostOpen } = setup();
    queue.add("t", { a: "1" });
    await vi.advanceTimersByTimeAsync(650);
    queue.add("t", { a: "12" });
    const done = queue.commit("t", { a: "12", b: "x" });
    await vi.advanceTimersByTimeAsync(600);
    await done;
    expect(sent).toEqual([{ a: "1" }, { a: "12", b: "x" }]);
    await vi.runAllTimersAsync();
    expect(sent).toHaveLength(2);
    expect(mostOpen()).toBe(1);
  });

  it("sends an answer that a later screen filled in", async () => {
    const { queue, sent } = setup();
    void queue.commit("t", { a: "1" });
    await vi.runAllTimersAsync();
    void queue.commit("t", { a: "1", genocide: "no" });
    await vi.runAllTimersAsync();
    expect(sent).toEqual([{ a: "1" }, { genocide: "no" }]);
  });

  it("keeps what failed for the next attempt", async () => {
    const { queue, sent, states, fail } = setup();
    fail(true);
    queue.add("t", { a: "1", b: "1" });
    await vi.runAllTimersAsync();
    expect(states.at(-1)).toBeNull();
    fail(false);
    queue.add("t", { a: "2" });
    await vi.runAllTimersAsync();
    expect(sent.at(-1)).toEqual({ a: "2", b: "1" });
  });

  it("sends the screen being left and nothing that the server already has", async () => {
    const { queue, sent } = setup();
    queue.known({ old: "1", proposed: "COL" });
    void queue.commit("t", { old: "1", proposed: "COL", fresh: "x" }, ["proposed"]);
    await vi.runAllTimersAsync();
    expect(sent).toEqual([{ proposed: "COL", fresh: "x" }]);
  });

  it("keeps what is typed while the screen is being saved", async () => {
    const { queue, sent } = setup();
    void queue.commit("t", { a: "1" });
    queue.add("t", { a: "12" });
    await vi.runAllTimersAsync();
    expect(Object.assign({}, ...sent)).toEqual({ a: "12" });
  });

  it("sends the last letters when the page closes in the middle of a save", async () => {
    const { queue, sent } = setup(5000);
    queue.add("t", { a: "1" });
    await vi.advanceTimersByTimeAsync(700);
    queue.add("t", { a: "12" });
    queue.flush();
    expect(sent.at(-1)).toEqual({ a: "12" });
  });

  it("does not hold back an answer when the traveler leaves", async () => {
    const { queue, sent } = setup();
    queue.add("t", { a: "1" });
    queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([{ a: "1" }]);
  });
});
