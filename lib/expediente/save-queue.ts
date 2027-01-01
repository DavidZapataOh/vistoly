import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

export type SaveState = "saving" | "saved" | null;
export type SaveResult = { missing?: Array<{ id: string }> };
type Send = (travelerId: string, patch: Ds160Answers) => Promise<SaveResult | null>;

/** Long enough to cover the gap between two letters, short enough to save before the next question. */
const PAUSE_MS = 600;

let settled: Promise<unknown> = Promise.resolve();

/** Screens read the dossier after the one before has finished writing it. */
export function savesSettled(): Promise<unknown> {
  return settled;
}

/** Saves what changed once the traveler pauses, one request at a time. */
export function createSaveQueue(send: Send, onState: (state: SaveState) => void) {
  let pending: Ds160Answers | null = null;
  let target = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<unknown> = Promise.resolve();
  let last: SaveResult | null = null;
  let inFlight: Ds160Answers | null = null;
  const stored = new Map<string, string>();
  const sent = new Set<string>();

  function run(): Promise<unknown> {
    clearTimeout(timer);
    running = running.then(async () => {
      if (!pending) return;
      const patch = pending;
      pending = null;
      inFlight = patch;
      last = await send(target, patch).catch(() => null);
      // What was not saved goes along with the next attempt, unless it changed since.
      if (!last) pending = { ...patch, ...(pending ?? {}) };
      else {
        for (const [id, value] of Object.entries(patch)) {
          stored.set(id, JSON.stringify(value));
          sent.add(id);
        }
      }
      inFlight = null;
      if (!last || !pending) onState(last ? "saved" : null);
    });
    settled = running;
    return running;
  }

  return {
    add(travelerId: string, patch: Ds160Answers) {
      target = travelerId;
      pending = { ...(pending ?? {}), ...patch };
      onState("saving");
      clearTimeout(timer);
      timer = setTimeout(() => void run(), PAUSE_MS);
    },
    /** What the server already has. Sending it back would undo what was changed since on another device. */
    known(answers: Ds160Answers) {
      for (const [id, value] of Object.entries(answers)) stored.set(id, JSON.stringify(value));
    },
    /**
     * Leaves everything saved. The screen being left goes too, because some of its answers
     * were only proposed by the passport or the diagnosis until now.
     */
    async commit(travelerId: string, answers: Ds160Answers, screenIds: string[] = []): Promise<SaveResult | null> {
      const confirmed = screenIds.filter((id) => !sent.has(id) && answers[id] !== undefined);
      const unsaved = Object.entries(answers).filter(([id, value]) => confirmed.includes(id) || stored.get(id) !== JSON.stringify(value));
      if (unsaved.length === 0 && !pending && last) {
        await running;
        if (last && !pending) return last;
      }
      target = travelerId;
      // Set before waiting for the save in progress, so whatever is typed meanwhile goes on top.
      pending = { ...(pending ?? {}), ...Object.fromEntries(unsaved) };
      onState("saving");
      await run();
      return last;
    },
    flush() {
      if (!pending) return;
      if (!inFlight) return void run();
      // The page is closing and will not be here when the request in progress ends.
      void send(target, { ...inFlight, ...pending }).catch(() => null);
    },
  };
}
