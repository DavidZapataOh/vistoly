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
  const stored = new Map<string, string>();

  function run(): Promise<unknown> {
    clearTimeout(timer);
    running = running.then(async () => {
      if (!pending) return;
      const patch = pending;
      pending = null;
      last = await send(target, patch).catch(() => null);
      // What was not saved goes along with the next attempt, unless it changed since.
      if (!last) pending = { ...patch, ...(pending ?? {}) };
      else for (const [id, value] of Object.entries(patch)) stored.set(id, JSON.stringify(value));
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
    /** Leaves everything saved, also the answers that were filled in for the traveler. */
    async commit(travelerId: string, answers: Ds160Answers): Promise<SaveResult | null> {
      clearTimeout(timer);
      await running;
      const unsaved = Object.entries(answers).filter(([id, value]) => stored.get(id) !== JSON.stringify(value));
      if (unsaved.length === 0 && !pending && last) return last;
      target = travelerId;
      pending = Object.fromEntries(unsaved);
      onState("saving");
      await run();
      return last;
    },
    flush() {
      if (pending) void run();
    },
  };
}
