type Row = Record<string, unknown>;

type Filter = { column: string; op: "eq" | "in" | "is"; value: unknown };

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    const current = row[filter.column];
    if (filter.op === "eq") return current === filter.value;
    if (filter.op === "is") return current === filter.value;
    if (filter.op === "in") return Array.isArray(filter.value) && filter.value.includes(current);
    return true;
  });
}

export function createMemoryAdmin(seed?: {
  userId?: string;
  travelers?: Row[];
  documents?: Row[];
  applications?: Row[];
  consents?: Row[];
  profiles?: Row[];
}) {
  const tables: Record<string, Row[]> = {
    profiles: seed?.profiles ? [...seed.profiles] : [],
    travelers: seed?.travelers ? [...seed.travelers] : [],
    travel_groups: [],
    group_members: [],
    vault_documents: seed?.documents ? [...seed.documents] : [],
    applications: seed?.applications ? [...seed.applications] : [],
    consent_logs: seed?.consents ? [...seed.consents] : [],
    event_logs: [],
  };
  const storage = new Map<string, Buffer>();
  const authState = { deleted: false, banned: false };

  function from(table: string) {
    const filters: Filter[] = [];
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | Row[] | null = null;
    let limitCount: number | null = null;
    const orderings: { column: string; ascending: boolean }[] = [];

    const builder = {
      select() {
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
        mode = "insert";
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
      order(column: string, options?: { ascending?: boolean }) {
        orderings.push({ column, ascending: options?.ascending !== false });
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      async maybeSingle() {
        const rows = await execute();
        return { data: rows[0] ?? null, error: null };
      },
      async single() {
        const rows = await execute();
        return { data: rows[0] ?? null, error: rows[0] ? null : { message: "not found" } };
      },
      then(resolve: (value: { data: Row[]; error: null }) => unknown) {
        return execute().then((data) => resolve({ data, error: null }));
      },
    };

    async function execute(): Promise<Row[]> {
      const rows = tables[table] ?? [];
      if (mode === "insert") {
        const incoming = Array.isArray(payload) ? payload : [payload ?? {}];
        const inserted = incoming.map((item) => ({
          id: (item.id as string | undefined) ?? crypto.randomUUID(),
          created_at: (item.created_at as string | undefined) ?? new Date().toISOString(),
          updated_at: (item.updated_at as string | undefined) ?? new Date().toISOString(),
          ...item,
        }));
        tables[table] = [...rows, ...inserted];
        return inserted;
      }
      if (mode === "update") {
        const updated: Row[] = [];
        tables[table] = rows.map((row) => {
          if (!matches(row, filters)) return row;
          const next = { ...row, ...(payload as Row) };
          updated.push(next);
          return next;
        });
        return updated;
      }
      if (mode === "delete") {
        const kept: Row[] = [];
        const removed: Row[] = [];
        for (const row of rows) {
          if (matches(row, filters)) removed.push(row);
          else kept.push(row);
        }
        tables[table] = kept;
        return removed;
      }

      let selected = rows.filter((row) => matches(row, filters));
      for (const ordering of orderings) {
        selected = [...selected].sort((a, b) => {
          const left = String(a[ordering.column] ?? "");
          const right = String(b[ordering.column] ?? "");
          return ordering.ascending ? left.localeCompare(right) : right.localeCompare(left);
        });
      }
      if (limitCount !== null) selected = selected.slice(0, limitCount);
      return selected;
    }

    return builder;
  }

  return {
    tables,
    storage,
    authState,
    from,
    storageApi: {
      from() {
        return {
          async upload(path: string, body: Buffer | ArrayBuffer | Blob) {
            const bytes = Buffer.isBuffer(body)
              ? body
              : body instanceof ArrayBuffer
                ? Buffer.from(body)
                : Buffer.from(await (body as Blob).arrayBuffer());
            storage.set(path, bytes);
            return { data: { path }, error: null };
          },
          async remove(paths: string[]) {
            for (const path of paths) storage.delete(path);
            return { data: paths, error: null };
          },
          async download(path: string) {
            const bytes = storage.get(path);
            if (!bytes) return { data: null, error: { message: "missing" } };
            return { data: new Blob([Uint8Array.from(bytes)]), error: null };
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
    storage: memory.storageApi,
    auth: memory.auth,
  };
}
