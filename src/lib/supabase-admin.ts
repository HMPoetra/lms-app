export interface SupabaseConfig {
  url: string;
  secretKey: string;
  publishableKey?: string;
}

export interface SupabaseErrorDetails {
  status: number;
  code?: string;
  details?: string | null;
  hint?: string | null;
  table?: string;
}

export class SupabaseRequestError extends Error {
  status: number;
  code?: string;
  details?: string | null;
  hint?: string | null;
  table?: string;

  constructor(message: string, info: SupabaseErrorDetails) {
    super(message);
    this.name = "SupabaseRequestError";
    this.status = info.status;
    this.code = info.code;
    this.details = info.details;
    this.hint = info.hint;
    this.table = info.table;
  }
}

export function getSupabaseConfig(): SupabaseConfig {
  const url = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  const publishableKey =
    (
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ""
    ).trim() || undefined;

  if (!url) {
    throw new Error(
      "Konfigurasi NEXT_PUBLIC_SUPABASE_URL tidak ditemukan di Environment Variables."
    );
  }
  if (!secretKey) {
    throw new Error(
      "Konfigurasi SUPABASE_SECRET_KEY (atau SUPABASE_SERVICE_ROLE_KEY) tidak ditemukan di Environment Variables."
    );
  }

  return { url, secretKey, publishableKey };
}

function createFetchTimeoutSignal(timeoutMs = 15_000): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function buildAuthHeaders(
  secretKey: string,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    Accept: "application/json",
    ...extra,
  };
}

function normalizeBatchKeys<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  if (rows.length <= 1) return [...rows];
  const allKeys = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      allKeys.add(k);
    }
  }
  const keyList = Array.from(allKeys);
  return rows.map((row) => {
    const normalized: Record<string, unknown> = {};
    for (const k of keyList) {
      normalized[k] = row[k] === undefined ? null : row[k];
    }
    return normalized as T;
  });
}

async function parseSupabaseError(
  res: Response,
  table: string
): Promise<SupabaseRequestError> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    raw = "";
  }

  let parsed: {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  } = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {
      parsed = { message: raw };
    }
  }

  let message = parsed.message || `Supabase HTTP ${res.status} pada tabel ${table}`;
  if (res.status === 403 && parsed.code === "42501") {
    message = `Permission denied pada tabel Supabase "${table}" untuk role service_role. Jalankan GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role di Supabase SQL Editor.`;
  } else if (parsed.hint) {
    message = `${message} (${parsed.hint})`;
  }

  return new SupabaseRequestError(message, {
    status: res.status,
    code: parsed.code,
    details: parsed.details,
    hint: parsed.hint,
    table,
  });
}

function buildFilterQuery(
  filters?: ReadonlyArray<[string, string]>,
  extra?: {
    select?: string;
    order?: string;
    onConflict?: string;
    limit?: number;
  }
): string {
  const params = new URLSearchParams();
  if (extra?.select) params.set("select", extra.select);
  if (extra?.order) params.set("order", extra.order);
  if (extra?.onConflict) params.set("on_conflict", extra.onConflict);
  if (extra?.limit !== undefined) params.set("limit", String(extra.limit));
  if (filters) {
    for (const [k, v] of filters) {
      params.append(k, v);
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function escapePostgrestIlikeExact(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export function formatPostgrestInList(ids: ReadonlyArray<string | number>): string {
  const encoded = ids.map((id) => {
    if (typeof id === "number" && Number.isFinite(id)) {
      return String(id);
    }
    const str = String(id).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${str}"`;
  });
  return `in.(${encoded.join(",")})`;
}

export async function supabaseSelectAll<T = Record<string, unknown>>(
  table: string,
  options?: {
    select?: string;
    order?: string;
    filters?: ReadonlyArray<[string, string]>;
    pageSize?: number;
  }
): Promise<T[]> {
  const { url, secretKey } = getSupabaseConfig();
  const pageSize = options?.pageSize ?? 1000;
  const query = buildFilterQuery(options?.filters, {
    select: options?.select || "*",
    order: options?.order,
  });

  const allRows: T[] = [];
  let offset = 0;

  while (true) {
    const res = await fetch(`${url}/rest/v1/${table}${query}`, {
      method: "GET",
      headers: buildAuthHeaders(secretKey, {
        Range: `${offset}-${offset + pageSize - 1}`,
      }),
      cache: "no-store",
      signal: createFetchTimeoutSignal(15_000),
    });

    if (!res.ok) {
      throw await parseSupabaseError(res, table);
    }

    const batch = (await res.json()) as T[];
    allRows.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return allRows;
}

export async function supabaseSelectLimited<T = Record<string, unknown>>(
  table: string,
  options: {
    select?: string;
    order?: string;
    filters?: ReadonlyArray<[string, string]>;
    limit: number;
  }
): Promise<T[]> {
  const { url, secretKey } = getSupabaseConfig();
  const query = buildFilterQuery(options.filters, {
    select: options.select || "*",
    order: options.order,
    limit: options.limit,
  });

  const res = await fetch(`${url}/rest/v1/${table}${query}`, {
    method: "GET",
    headers: buildAuthHeaders(secretKey),
    cache: "no-store",
    signal: createFetchTimeoutSignal(12_000),
  });

  if (!res.ok) {
    throw await parseSupabaseError(res, table);
  }
  return (await res.json()) as T[];
}

export async function supabaseSelectSingle<T = Record<string, unknown>>(
  table: string,
  options?: {
    select?: string;
    order?: string;
    filters?: ReadonlyArray<[string, string]>;
  }
): Promise<T | null> {
  const rows = await supabaseSelectLimited<T>(table, {
    select: options?.select,
    order: options?.order,
    filters: options?.filters,
    limit: 1,
  });
  return rows[0] ?? null;
}

export async function supabaseCount(
  table: string,
  filters?: ReadonlyArray<[string, string]>
): Promise<number> {
  const { url, secretKey } = getSupabaseConfig();
  const query = buildFilterQuery(filters, { select: "id", limit: 1 });
  const res = await fetch(`${url}/rest/v1/${table}${query}`, {
    method: "GET",
    headers: buildAuthHeaders(secretKey, {
      Prefer: "count=exact",
      Range: "0-0",
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw await parseSupabaseError(res, table);
  }

  const contentRange = res.headers.get("content-range") || "";
  const slashIdx = contentRange.lastIndexOf("/");
  if (slashIdx >= 0) {
    const total = Number(contentRange.slice(slashIdx + 1));
    if (Number.isFinite(total)) return total;
  }
  const rows = (await res.json()) as unknown[];
  return rows.length;
}

export async function supabaseInsert<T = Record<string, unknown>>(
  table: string,
  rows: ReadonlyArray<Record<string, unknown>>,
  options?: { returnRepresentation?: boolean }
): Promise<T[]> {
  if (rows.length === 0) return [];
  const { url, secretKey } = getSupabaseConfig();
  const returnRep = options?.returnRepresentation !== false;
  const results: T[] = [];
  const chunkSize = 200;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = normalizeBatchKeys(rows.slice(i, i + chunkSize));
    const res = await fetch(`${url}/rest/v1/${table}`, {
      method: "POST",
      headers: buildAuthHeaders(secretKey, {
        "Content-Type": "application/json",
        Prefer: returnRep ? "return=representation" : "return=minimal",
      }),
      body: JSON.stringify(slice),
      cache: "no-store",
    });

    if (!res.ok) {
      throw await parseSupabaseError(res, table);
    }

    if (returnRep) {
      const data = (await res.json()) as T[];
      results.push(...data);
    }
  }

  return results;
}

export async function supabaseUpsert(
  table: string,
  rows: ReadonlyArray<Record<string, unknown>>,
  onConflict: string
): Promise<void> {
  if (rows.length === 0) return;
  const { url, secretKey } = getSupabaseConfig();
  const query = buildFilterQuery(undefined, { onConflict });
  const chunkSize = 200;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = normalizeBatchKeys(rows.slice(i, i + chunkSize));
    const res = await fetch(`${url}/rest/v1/${table}${query}`, {
      method: "POST",
      headers: buildAuthHeaders(secretKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify(slice),
      cache: "no-store",
    });

    if (!res.ok) {
      throw await parseSupabaseError(res, table);
    }
  }
}

export async function supabaseUpdate<T = Record<string, unknown>>(
  table: string,
  filters: ReadonlyArray<[string, string]>,
  patch: Record<string, unknown>,
  options?: { returnRepresentation?: boolean }
): Promise<T[]> {
  const { url, secretKey } = getSupabaseConfig();
  const returnRep = Boolean(options?.returnRepresentation);
  const query = buildFilterQuery(filters);

  const res = await fetch(`${url}/rest/v1/${table}${query}`, {
    method: "PATCH",
    headers: buildAuthHeaders(secretKey, {
      "Content-Type": "application/json",
      Prefer: returnRep ? "return=representation" : "return=minimal",
    }),
    body: JSON.stringify(patch),
    cache: "no-store",
  });

  if (!res.ok) {
    throw await parseSupabaseError(res, table);
  }

  if (!returnRep) return [];
  return (await res.json()) as T[];
}

export async function supabaseDelete(
  table: string,
  filters: ReadonlyArray<[string, string]>
): Promise<void> {
  const { url, secretKey } = getSupabaseConfig();
  const query = buildFilterQuery(filters);

  const res = await fetch(`${url}/rest/v1/${table}${query}`, {
    method: "DELETE",
    headers: buildAuthHeaders(secretKey, {
      Prefer: "return=minimal",
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw await parseSupabaseError(res, table);
  }
}

export async function supabaseDeleteByIds(
  table: string,
  column: string,
  ids: ReadonlyArray<string | number>
): Promise<void> {
  if (ids.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const slice = ids.slice(i, i + chunkSize);
    await supabaseDelete(table, [[column, formatPostgrestInList(slice)]]);
  }
}

export async function pingSupabaseHealth(): Promise<{ ok: boolean; error?: string }> {
  try {
    const { url, secretKey } = getSupabaseConfig();
    const res = await fetch(`${url}/rest/v1/system_meta?select=meta_key&limit=1`, {
      method: "GET",
      headers: buildAuthHeaders(secretKey),
      cache: "no-store",
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res, "system_meta");
      return { ok: false, error: err.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal terhubung ke Supabase.",
    };
  }
}
