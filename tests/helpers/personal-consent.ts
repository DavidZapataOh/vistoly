import type { createMemoryAdmin } from "./memory-admin";

type MemoryAdmin = ReturnType<typeof createMemoryAdmin>;

export function seedPersonalConsent(
  memory: MemoryAdmin,
  userId: string,
  granted = true,
  createdAt = "2026-12-28T00:00:00.000Z",
) {
  memory.tables.consent_logs.push({
    id: crypto.randomUUID(),
    subject_id: userId,
    purpose: "datos_personales",
    channel: "web",
    text_version: "2026-12-18.personal.v1",
    granted,
    created_at: createdAt,
  });
}
