import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { enqueueJob } from "@/lib/jobs/queue";

type AdminClient = SupabaseClient<Database>;

const TARGET_WORKERS = 8;

export async function enqueueRadarWorkers(admin: AdminClient): Promise<{
  dueRemaining: number;
  workersEnqueued: number;
}> {
  try {
    const { data: dueData, error } = await admin.rpc("count_due_radar_subscriptions");
    if (error) return { dueRemaining: 0, workersEnqueued: 0 };
    const dueRemaining = typeof dueData === "number" ? dueData : 0;
    if (dueRemaining <= 0) return { dueRemaining: 0, workersEnqueued: 0 };

    const { count } = await admin
      .from("background_jobs")
      .select("id", { count: "exact", head: true })
      .eq("kind", "radar_tick_batch")
      .in("status", ["queued", "running", "failed"]);

    const already = count ?? 0;
    const needed = Math.max(0, Math.min(TARGET_WORKERS, Math.ceil(dueRemaining / 40)) - already);
    let workersEnqueued = 0;
    for (let index = 0; index < needed; index += 1) {
      const id = await enqueueJob(admin, "radar_tick_batch", { worker: index });
      if (id) workersEnqueued += 1;
    }
    return { dueRemaining, workersEnqueued };
  } catch {
    return { dueRemaining: 0, workersEnqueued: 0 };
  }
}
