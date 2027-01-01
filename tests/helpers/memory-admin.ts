type Row = Record<string, unknown>;

type Filter = { column: string; op: "eq" | "in" | "is" | "gt" | "lte" | "lt" | "contains" | "not"; value: unknown };

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    const current = row[filter.column];
    if (filter.op === "eq") return current === filter.value;
    if (filter.op === "is") return current === filter.value;
    if (filter.op === "in") return Array.isArray(filter.value) && filter.value.includes(current);
    if (filter.op === "gt") return String(current ?? "") > String(filter.value ?? "");
    if (filter.op === "lte") return String(current ?? "") <= String(filter.value ?? "");
    if (filter.op === "lt") return String(current ?? "") < String(filter.value ?? "");
    if (filter.op === "not") {
      const [operator, expected] = Array.isArray(filter.value) ? filter.value : ["eq", filter.value];
      if (operator === "is") return current !== (expected === "null" ? null : expected);
      return current !== expected;
    }
    if (filter.op === "contains") {
      if (!current || typeof current !== "object" || !filter.value || typeof filter.value !== "object") return false;
      return Object.entries(filter.value as Record<string, unknown>).every(
        ([key, value]) => (current as Record<string, unknown>)[key] === value,
      );
    }
    return true;
  });
}

export type MemoryAdminFailure = {
  table?: string;
  op?: "select" | "insert" | "update" | "delete";
  storage?: "remove" | "download" | "upload";
};

export function createMemoryAdmin(seed?: {
  userId?: string;
  travelers?: Row[];
  documents?: Row[];
  applications?: Row[];
  members?: Row[];
  consents?: Row[];
  profiles?: Row[];
  failOn?: MemoryAdminFailure[];
}) {
  const tables: Record<string, Row[]> = {
    profiles: seed?.profiles ? [...seed.profiles] : [],
    travelers: seed?.travelers ? [...seed.travelers] : [],
    travel_groups: [],
    group_members: seed?.members ? [...seed.members] : [],
    visa_schemas: [],
    vault_documents: seed?.documents ? [...seed.documents] : [],
    applications: seed?.applications ? [...seed.applications] : [],
    coherence_flags: [],
    consent_logs: seed?.consents ? [...seed.consents] : [],
    event_logs: [],
    orders: [],
    payments: [],
    payment_events: [],
    message_log: [],
    revenue_ledger: [],
    radar_subscriptions: [],
    radar_events: [],
    background_jobs: [],
    rate_limit_buckets: [],
    whatsapp_inbound_events: [],
    group_invites: [],
    agencies: [],
    agency_members: [],
    agency_commissions: [],
    group_member_progress: [],
    agency_client_progress: [],
  };
  const storage = new Map<string, Buffer>();
  const authState = { deleted: false, banned: false };
  const failOn = seed?.failOn ?? [];
  const memoryState = { rateLimitAllowed: true, markOrderPaidFails: false };

  function tableFailure(table: string, op: "select" | "insert" | "update" | "delete" | "upsert") {
    const normalized = op === "upsert" ? "insert" : op;
    return failOn.some((item) => item.table === table && item.op === normalized)
      ? { message: `${table}_${normalized}_failed` }
      : null;
  }

  function withDefaults(table: string, item: Row): Row {
    if (table === "applications") {
      return {
        status: "escaner",
        ds160_progress: {},
        last_activity_at: new Date().toISOString(),
        answers_enc: null,
        ds160_enc: null,
        ceac_app_id_enc: null,
        axis_words: null,
        is_second_attempt: false,
        previous_application_id: null,
        interview_reported_at: null,
        ...item,
      };
    }
    if (table === "travelers") {
      return {
        dek_version: 1,
        keep_vault: false,
        deleted_at: null,
        ...item,
      };
    }
    if (table === "group_members") {
      return {
        is_minor: false,
        guardian_traveler_id: null,
        ...item,
      };
    }
    if (table === "radar_subscriptions") {
      return {
        status: "paused",
        mode: "alert_only",
        country_code: "es-co",
        consulate_facility_id: 25,
        asc_facility_id: 26,
        needs_asc: true,
        checks_last_24h: 0,
        logins_last_24h: 0,
        consecutive_empty_count: 0,
        ais_email_enc: null,
        ais_password_enc: null,
        ais_session_enc: null,
        proxy_session_id: null,
        last_checked_at: null,
        next_check_at: null,
        cooldown_until: null,
        last_verified_date: null,
        pending_slot_date: null,
        pending_slot_time: null,
        pending_asc_date: null,
        pending_asc_time: null,
        pending_expires_at: null,
        mandate_consent_id: null,
        ...item,
      };
    }
    if (table === "radar_events") {
      return { payload: {}, id: item.id ?? crypto.randomUUID(), created_at: item.created_at ?? new Date().toISOString(), ...item };
    }
    if (table === "consent_logs") {
      return { id: item.id ?? crypto.randomUUID(), created_at: item.created_at ?? new Date().toISOString(), ...item };
    }
    if (table === "profiles") {
      return { phone_enc: null, phone_hash: null, ...item };
    }
    if (table === "whatsapp_inbound_events") {
      return { action_key: null, processed_at: new Date().toISOString(), ...item };
    }
    if (table === "orders") {
      return { status: "pendiente", provider: "bold", payment_link: null, ...item };
    }
    if (table === "travel_groups") {
      return { radar_paid_at: null, agency_id: null, attributed_at: null, ...item };
    }
    if (table === "group_invites") {
      return {
        role: "acompanante",
        invited_label: null,
        accepted_by: null,
        accepted_traveler_id: null,
        revoked_at: null,
        expires_at: item.expires_at ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        ...item,
      };
    }
    if (table === "agencies") {
      return {
        commission_rate_bps: 2000,
        brand_accent_hex: null,
        status: "active",
        ...item,
      };
    }
    if (table === "agency_commissions") {
      return { status: "pending", ...item };
    }
    return item;
  }

  function conflictMatch(table: string, existing: Row, incoming: Row): boolean {
    if (table === "group_members") {
      return existing.group_id === incoming.group_id && existing.traveler_id === incoming.traveler_id;
    }
    if (table === "visa_schemas") {
      return existing.id === incoming.id && existing.version === incoming.version;
    }
    if (table === "whatsapp_inbound_events") {
      return existing.provider_message_id === incoming.provider_message_id;
    }
    if (table === "radar_subscriptions") {
      return existing.group_id === incoming.group_id || existing.id === incoming.id;
    }
    if (table === "agency_members") {
      return existing.agency_id === incoming.agency_id && existing.user_id === incoming.user_id;
    }
    if (table === "agency_commissions") {
      return existing.order_id === incoming.order_id;
    }
    if (incoming.id !== undefined) return existing.id === incoming.id;
    return false;
  }

  function storageFailure(op: "remove" | "download" | "upload") {
    return failOn.some((item) => item.storage === op) ? { message: `storage_${op}_failed` } : null;
  }

  function from(table: string) {
    const filters: Filter[] = [];
    let mode: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Row | Row[] | null = null;
    let limitCount: number | null = null;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let countExact = false;
    let headOnly = false;
    const orderings: { column: string; ascending: boolean }[] = [];

    const builder = {
      select(_columns?: string, options?: { count?: string; head?: boolean }) {
        countExact = options?.count === "exact";
        headOnly = options?.head === true;
        return builder;
      },
      insert(value: Row | Row[]) {
        mode = "insert";
        payload = value;
        return builder;
      },
      update(value: Row) {
        mode = "update";
        payload = value;
        return builder;
      },
      delete() {
        mode = "delete";
        return builder;
      },
      upsert(value: Row) {
        mode = "upsert";
        payload = value;
        return builder;
      },
      eq(column: string, value: unknown) {
        filters.push({ column, op: "eq", value });
        return builder;
      },
      in(column: string, value: unknown[]) {
        filters.push({ column, op: "in", value });
        return builder;
      },
      is(column: string, value: unknown) {
        filters.push({ column, op: "is", value });
        return builder;
      },
      not(column: string, operator: string, value: unknown) {
        filters.push({ column, op: "not", value: [operator, value] });
        return builder;
      },
      gt(column: string, value: unknown) {
        filters.push({ column, op: "gt", value });
        return builder;
      },
      lte(column: string, value: unknown) {
        filters.push({ column, op: "lte", value });
        return builder;
      },
      lt(column: string, value: unknown) {
        filters.push({ column, op: "lt", value });
        return builder;
      },
      contains(column: string, value: unknown) {
        filters.push({ column, op: "contains", value });
        return builder;
      },
      or() {
        return builder;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return builder;
      },
      order(column: string, options?: { ascending?: boolean }) {
        orderings.push({ column, ascending: options?.ascending !== false });
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      async maybeSingle() {
        const result = await execute();
        return { data: result.data?.[0] ?? null, error: result.error };
      },
      async single() {
        const result = await execute();
        const row = result.data?.[0] ?? null;
        return {
          data: row,
          error: result.error ?? (row ? null : { message: "not found" }),
        };
      },
      then(resolve: (value: { data: Row[] | null; error: { message: string } | null; count?: number | null }) => unknown) {
        return execute().then((result) => resolve(result));
      },
    };

    async function execute(): Promise<{ data: Row[] | null; error: { message: string } | null; count?: number | null }> {
      const failure = tableFailure(table, mode);
      if (failure) return { data: [], error: failure, count: null };
      const rows = tables[table] ?? [];
      if (mode === "insert" || mode === "upsert") {
        const incoming = Array.isArray(payload) ? payload : [payload ?? {}];
        const written: Row[] = [];
        let nextRows = [...rows];
        for (const raw of incoming) {
          const item = withDefaults(table, raw);
          const existingIndex =
            mode === "upsert" ? nextRows.findIndex((row) => conflictMatch(table, row, item)) : -1;
          if (existingIndex >= 0) {
            const merged = { ...nextRows[existingIndex], ...item };
            nextRows[existingIndex] = merged;
            written.push(merged);
            continue;
          }
          if (table === "whatsapp_inbound_events") {
            const duplicate = nextRows.some((row) => row.provider_message_id === item.provider_message_id);
            if (duplicate) {
              return { data: [], error: { message: "duplicate", code: "23505" } as { message: string } };
            }
          }
          if (table === "group_members") {
            const count = nextRows.filter((row) => row.group_id === item.group_id).length;
            if (count >= 6) {
              return { data: [], error: { message: "a group admits at most 6 members" } };
            }
          }
          if (table === "group_invites") {
            const duplicate = nextRows.some((row) => row.token_hash === item.token_hash);
            if (duplicate) {
              return { data: [], error: { message: "duplicate token_hash" } };
            }
          }
          const inserted = {
            id: (item.id as string | undefined) ?? crypto.randomUUID(),
            created_at: (item.created_at as string | undefined) ?? new Date().toISOString(),
            updated_at: (item.updated_at as string | undefined) ?? new Date().toISOString(),
            ...item,
          };
          nextRows = [...nextRows, inserted];
          written.push(inserted);
        }
        tables[table] = nextRows;
        return { data: written, error: null };
      }
      if (mode === "update") {
        const updated: Row[] = [];
        tables[table] = rows.map((row) => {
          if (!matches(row, filters)) return row;
          const next = { ...row, ...(payload as Row) };
          updated.push(next);
          return next;
        });
        return { data: updated, error: null };
      }
      if (mode === "delete") {
        const kept: Row[] = [];
        const removed: Row[] = [];
        for (const row of rows) {
          if (matches(row, filters)) removed.push(row);
          else kept.push(row);
        }
        tables[table] = kept;
        return { data: removed, error: null };
      }

      let selected = rows.filter((row) => matches(row, filters));
      for (const ordering of [...orderings].reverse()) {
        selected = [...selected].sort((a, b) => {
          const left = String(a[ordering.column] ?? "");
          const right = String(b[ordering.column] ?? "");
          return ordering.ascending ? left.localeCompare(right) : right.localeCompare(left);
        });
      }
      if (limitCount !== null) selected = selected.slice(0, limitCount);
      if (rangeFrom !== null && rangeTo !== null) selected = selected.slice(rangeFrom, rangeTo + 1);
      return { data: headOnly ? null : selected, error: null, count: countExact ? selected.length : null };
    }

    return builder;
  }

  function recordCommission(order: Row) {
    if (order.status !== "pagado" || Number(order.amount_cop ?? 0) <= 0) return;
    const group = (tables.travel_groups ?? []).find((row) => row.id === order.group_id);
    if (!group?.agency_id) return;
    const agency = (tables.agencies ?? []).find((row) => row.id === group.agency_id);
    if (!agency || agency.status !== "active") return;
    const already = (tables.agency_commissions ?? []).some((row) => row.order_id === order.id);
    if (already) return;
    const rate = Number(agency.commission_rate_bps ?? 2000);
    tables.agency_commissions = [
      ...(tables.agency_commissions ?? []),
      {
        id: crypto.randomUUID(),
        agency_id: agency.id,
        order_id: order.id,
        group_id: group.id,
        order_amount_cop: Number(order.amount_cop ?? 0),
        commission_rate_bps: rate,
        commission_cop: Math.round((Number(order.amount_cop ?? 0) * rate) / 10000),
        status: "pending",
        created_at: new Date().toISOString(),
      },
    ];
  }

  async function rpc(fn: string, args: Record<string, string | number | boolean>) {
    if (fn === "mark_order_paid") {
      if (memoryState.markOrderPaidFails) return { data: null, error: { message: "mark_order_paid failed" } };
      const order = (tables.orders ?? []).find((row) => row.id === args.p_order_id);
      if (!order) return { data: null, error: { message: "pedido no encontrado" } };
      if (order.status === "pagado") return { data: "already_paid", error: null };
      if (order.status !== "pendiente" && order.status !== "fallido") {
        return { data: order.status, error: null };
      }
      order.status = "pagado";
      tables.payments = [
        ...(tables.payments ?? []),
        {
          id: crypto.randomUUID(),
          order_id: order.id,
          provider_tx_id: String(args.p_provider_tx_id ?? ""),
          status: "APPROVED",
          amount_in_cents: Number(args.p_amount_in_cents ?? 0),
          raw_event_id: String(args.p_raw_event_id ?? ""),
          provider: "bold",
          created_at: new Date().toISOString(),
        },
      ];
      if (order.kind === "ds160") {
        tables.applications = (tables.applications ?? []).map((row) =>
          row.group_id === order.group_id &&
          (row.status === "escaner" || row.status === "expediente" || row.status === "ds160_listo")
            ? { ...row, status: "pagado" }
            : row,
        );
      }
      if (order.kind === "radar") {
        tables.travel_groups = (tables.travel_groups ?? []).map((row) =>
          row.id === order.group_id ? { ...row, radar_paid_at: row.radar_paid_at ?? new Date().toISOString() } : row,
        );
      }
      recordCommission(order);
      const already = (tables.revenue_ledger ?? []).some((row) => row.order_id === order.id);
      if (!already) {
        tables.revenue_ledger = [
          ...(tables.revenue_ledger ?? []),
          {
            id: crypto.randomUUID(),
            order_id: order.id,
            amount_cop: Number(order.amount_cop ?? 0),
            recorded_at: new Date().toISOString(),
            fiscal_year: new Date().getFullYear(),
          },
        ];
      }
      return { data: "paid", error: null };
    }
    if (fn === "mark_order_failed") {
      const order = (tables.orders ?? []).find((row) => row.id === args.p_order_id);
      if (order && order.status === "pendiente") order.status = "fallido";
      return { data: null, error: null };
    }
    if (fn === "mark_order_refunded") {
      const order = (tables.orders ?? []).find((row) => row.id === args.p_order_id);
      if (order && (order.status === "pagado" || order.status === "revision")) {
        order.status = "reembolsado";
        tables.revenue_ledger = (tables.revenue_ledger ?? []).filter((row) => row.order_id !== order.id);
      }
      return { data: null, error: null };
    }
    if (fn === "mark_order_review") {
      const order = (tables.orders ?? []).find((row) => row.id === args.p_order_id);
      if (order && order.status === "pendiente") order.status = "revision";
      return { data: null, error: null };
    }
    if (fn === "create_or_get_radar_order") {
      const group = (tables.travel_groups ?? []).find((row) => row.id === args.p_group_id);
      if (!group) return { data: null, error: { message: "group not found" } };
      if (group.radar_paid_at) return { data: { status: "already_paid" }, error: null };
      const paid = (tables.orders ?? []).find(
        (row) => row.group_id === args.p_group_id && row.kind === "radar" && row.status === "pagado",
      );
      if (paid) {
        group.radar_paid_at = group.radar_paid_at ?? new Date().toISOString();
        return { data: { status: "already_paid", order_id: paid.id }, error: null };
      }
      const pending = (tables.orders ?? []).find(
        (row) => row.group_id === args.p_group_id && row.kind === "radar" && row.status === "pendiente",
      );
      if (pending) {
        return {
          data: {
            status: "pending",
            order_id: pending.id,
            reference: pending.reference,
            amount_cop: pending.amount_cop,
            people_count: pending.people_count,
          },
          error: null,
        };
      }
      const created = {
        id: crypto.randomUUID(),
        group_id: args.p_group_id,
        kind: "radar",
        amount_cop: 100000,
        people_count: Number(args.p_people_count ?? 1),
        reference: String(args.p_reference ?? ""),
        status: "pendiente",
        provider: "bold",
        payment_link: null,
        created_at: new Date().toISOString(),
      };
      tables.orders = [...(tables.orders ?? []), created];
      return {
        data: {
          status: "created",
          order_id: created.id,
          reference: created.reference,
          amount_cop: created.amount_cop,
          people_count: created.people_count,
        },
        error: null,
      };
    }
    if (fn === "consume_rate_limit") {
      return { data: memoryState.rateLimitAllowed, error: null };
    }
    if (fn === "try_acquire_drain_lease") {
      return { data: true, error: null };
    }
    if (fn === "release_drain_lease") {
      return { data: null, error: null };
    }
    if (fn === "radar_fleet_counts") {
      const rows = tables.radar_subscriptions ?? [];
      return {
        data: {
          active_count: rows.filter((row) => row.status === "active" || row.status === "awaiting_confirmation").length,
          cooldown_count: rows.filter((row) => row.status === "cooldown").length,
        },
        error: null,
      };
    }
    if (fn === "expire_pending_radar_slots") {
      return { data: null, error: { message: "rpc_unavailable_in_memory" } };
    }
    if (fn === "claim_due_radar_subscriptions") {
      const now = Date.parse(String(args.p_now ?? new Date().toISOString()));
      const limit = Number(args.p_limit ?? 20);
      const due = (tables.radar_subscriptions ?? [])
        .filter((row) => {
          if (row.status !== "active" && row.status !== "cooldown") return false;
          if (row.status === "cooldown" && row.cooldown_until && Date.parse(String(row.cooldown_until)) > now) return false;
          if (row.next_check_at && Date.parse(String(row.next_check_at)) > now) return false;
          return true;
        })
        .slice(0, limit)
        .map((row) => ({ id: row.id }));
      return { data: due, error: null };
    }
    if (fn === "release_radar_claim") {
      return { data: null, error: null };
    }
    if (fn === "claim_background_jobs") {
      const now = Date.now();
      const limit = Number(args.p_limit ?? 8);
      const worker = String(args.p_worker ?? "jobs");
      const due = (tables.background_jobs ?? [])
        .filter((row) => {
          if (row.status !== "queued" && row.status !== "failed") return false;
          if (row.run_after && Date.parse(String(row.run_after)) > now) return false;
          return true;
        })
        .slice(0, limit);
      for (const row of due) {
        row.status = "running";
        row.locked_by = worker;
        row.attempts = Number(row.attempts ?? 0) + 1;
      }
      return { data: due, error: null };
    }
    if (fn === "count_due_radar_subscriptions") {
      return { data: 0, error: null };
    }
    if (fn === "claim_due_messages") {
      const now = Date.parse(String(args.p_now ?? new Date().toISOString()));
      const limit = Number(args.p_limit ?? 200);
      const worker = String(args.p_worker ?? "drain");
      const leaseSeconds = Number(args.p_lease_seconds ?? 120);
      const priorityOnly = args.p_priority_only === true || args.p_priority_only === "true";
      const due = (tables.message_log ?? [])
        .filter((row) => {
          if (row.status !== "queued" && row.status !== "failed") return false;
          if (row.scheduled_for && Date.parse(String(row.scheduled_for)) > now) return false;
          if (row.claimed_until && Date.parse(String(row.claimed_until)) >= now) return false;
          if (
            priorityOnly &&
            row.template_key !== "radar_slot_found" &&
            row.template_key !== "radar_charge_link"
          ) {
            return false;
          }
          return true;
        })
        .sort((left, right) => {
          const leftPriority =
            left.template_key === "radar_slot_found" || left.template_key === "radar_charge_link" ? 0 : 1;
          const rightPriority =
            right.template_key === "radar_slot_found" || right.template_key === "radar_charge_link" ? 0 : 1;
          return leftPriority - rightPriority;
        })
        .slice(0, limit);
      for (const row of due) {
        row.claimed_until = new Date(now + leaseSeconds * 1000).toISOString();
        row.claimed_by = worker;
      }
      return { data: due, error: null };
    }
    if (fn === "create_or_get_ds160_order") {
      const groupId = String(args.p_group_id ?? "");
      const existing = (tables.orders ?? []).find(
        (row) => row.group_id === groupId && row.kind === "ds160" && (row.status === "pendiente" || row.status === "pagado"),
      );
      if (existing?.status === "pagado") {
        return {
          data: {
            status: "already_paid",
            order_id: existing.id,
            reference: existing.reference,
            amount_cop: existing.amount_cop,
            payment_link: existing.payment_link ?? null,
          },
          error: null,
        };
      }
      if (existing) {
        return {
          data: {
            status: "pending",
            order_id: existing.id,
            reference: existing.reference,
            amount_cop: existing.amount_cop,
            payment_link: existing.payment_link ?? null,
          },
          error: null,
        };
      }
      return { data: null, error: { message: "rpc_unavailable_in_memory" } };
    }
    if (fn === "consume_rate_limit") {
      return { data: true, error: null };
    }
    if (fn === "list_stale_anonymous_user_ids") {
      return { data: [], error: null };
    }
    if (fn === "reopen_unpaid_ds160") {
      const application = (tables.applications ?? []).find((row) => row.id === args.p_application_id);
      if (!application) return { data: null, error: { message: "application not found" } };
      if (application.status !== "ds160_listo") return { data: application, error: null };
      const paid = (tables.orders ?? []).some(
        (row) => row.group_id === application.group_id && row.kind === "ds160" && row.status === "pagado",
      );
      const progress = application.ds160_progress;
      const pdfGenerated =
        Boolean(
          progress &&
            typeof progress === "object" &&
            !Array.isArray(progress) &&
            typeof (progress as { ds160_final_generated_at?: unknown }).ds160_final_generated_at === "string" &&
            (progress as { ds160_final_generated_at: string }).ds160_final_generated_at,
        ) ||
        (tables.event_logs ?? []).some(
          (row) => row.application_id === application.id && row.type === "ds160_final_generated",
        );
      if (paid || pdfGenerated) return { data: application, error: null };
      const next = {
        ...application,
        status: "expediente",
        last_activity_at: new Date().toISOString(),
      };
      tables.applications = (tables.applications ?? []).map((row) => (row.id === application.id ? next : row));
      tables.event_logs = [
        ...(tables.event_logs ?? []),
        {
          id: crypto.randomUUID(),
          application_id: application.id,
          type: "ds160_reopened",
          payload_min: { from: "ds160_listo", to: "expediente", reason: "answers_not_ready" },
          created_at: new Date().toISOString(),
        },
      ];
      return { data: next, error: null };
    }
    if (fn !== "transition_application_status") {
      return { data: null, error: { message: `unknown_rpc_${fn}` } };
    }
    const application = (tables.applications ?? []).find((row) => row.id === args.p_application_id);
    if (!application) return { data: null, error: { message: "application not found" } };
    if (application.status !== args.p_from) {
      return { data: null, error: { message: "application status does not match expected from-state" } };
    }
    const allowed =
      (args.p_from === "escaner" && (args.p_to === "expediente" || args.p_to === "pagado")) ||
      (args.p_from === "expediente" && (args.p_to === "ds160_listo" || args.p_to === "pagado")) ||
      (args.p_from === "ds160_listo" && args.p_to === "pagado") ||
      (args.p_from === "pagado" && args.p_to === "firmado") ||
      (args.p_from === "firmado" &&
        (args.p_to === "entrevista" || args.p_to === "aprobada" || args.p_to === "negada_214b")) ||
      (args.p_from === "entrevista" && (args.p_to === "aprobada" || args.p_to === "negada_214b")) ||
      (args.p_from === "negada_214b" && args.p_to === "segundo_intento") ||
      (args.p_from === "segundo_intento" && args.p_to === "expediente");
    if (!allowed) return { data: null, error: { message: "status transition is not allowed" } };
    const next = {
      ...application,
      status: args.p_to,
      last_activity_at: new Date().toISOString(),
    };
    tables.applications = (tables.applications ?? []).map((row) => (row.id === application.id ? next : row));
    return { data: next, error: null };
  }

  return {
    tables,
    storage,
    authState,
    get rateLimitAllowed() {
      return memoryState.rateLimitAllowed;
    },
    set rateLimitAllowed(value: boolean) {
      memoryState.rateLimitAllowed = value;
    },
    get markOrderPaidFails() {
      return memoryState.markOrderPaidFails;
    },
    set markOrderPaidFails(value: boolean) {
      memoryState.markOrderPaidFails = value;
    },
    from,
    rpc,
    storageApi: {
      from() {
        return {
          async upload(path: string, body: Buffer | ArrayBuffer | Blob) {
            const failure = storageFailure("upload");
            if (failure) return { data: null, error: failure };
            const bytes = Buffer.isBuffer(body)
              ? body
              : body instanceof ArrayBuffer
                ? Buffer.from(body)
                : Buffer.from(await (body as Blob).arrayBuffer());
            storage.set(path, bytes);
            return { data: { path }, error: null };
          },
          async remove(paths: string[]) {
            const failure = storageFailure("remove");
            if (failure) return { data: null, error: failure };
            for (const path of paths) storage.delete(path);
            return { data: paths, error: null };
          },
          async download(path: string) {
            const failure = storageFailure("download");
            if (failure) return { data: null, error: failure };
            const bytes = storage.get(path);
            if (!bytes) return { data: null, error: { message: "missing" } };
            return { data: new Blob([Uint8Array.from(bytes)]), error: null };
          },
          async list(prefix = "") {
            const failure = storageFailure("download");
            if (failure) return { data: null, error: failure };
            const data = [...storage.keys()]
              .filter((path) => path.startsWith(prefix))
              .map((path) => ({ name: path }));
            return { data, error: null };
          },
        };
      },
    },
    auth: {
      admin: {
        async deleteUser() {
          authState.deleted = true;
          return { data: { user: null }, error: { message: "consent_logs_subject_id_fkey" } };
        },
        async updateUserById() {
          authState.banned = true;
          return { data: { user: { id: seed?.userId } }, error: null };
        },
      },
    },
  };
}

export function asAdminClient(memory: ReturnType<typeof createMemoryAdmin>) {
  return {
    from: memory.from,
    rpc: memory.rpc,
    storage: memory.storageApi,
    auth: memory.auth,
  };
}
