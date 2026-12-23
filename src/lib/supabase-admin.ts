import {
  EXPOSED_SCHEMAS_CSV,
  LMS_DOMAIN_SCHEMAS,
  getRpcSchema,
  getSupabaseSchemaMode,
  getTableSchema,
  normalizeUnqualifiedDbName,
  type LmsDbSchemaName,
} from "./db-schemas";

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
  schema?: string;
}

export interface SupabaseHealthResult {
  ok: boolean;
  error?: string;
  schemaMode?: "multi_schema" | "public_fallback";
  resolvedSchema?: LmsDbSchemaName;
}

export class SupabaseRequestError extends Error {
  status: number;
  code?: string;
  details?: string | null;
  hint?: string | null;
  table?: string;
  schema?: string;

  constructor(message: string, info: SupabaseErrorDetails) {
    super(message);
    this.name = "SupabaseRequestError";
    this.status = info.status;
    this.code = info.code;
    this.details = info.details;
    this.hint = info.hint;
    this.table = info.table;
    this.schema = info.schema;
  }
}

const SCHEMA_FALLBACK_TTL_MS = 30_000;
const gSchemaCache = globalThis as typeof globalThis & {
  __mvSchemaFallbackUntil?: Map<string, number>;
  __mvObjectFallbackUntil?: Map<string, number>;
  __mvLoggedSchemaFallback?: Set<string>;
};

function getSchemaFallbackMap(): Map<string, number> {
  if (!gSchemaCache.__mvSchemaFallbackUntil) {
    gSchemaCache.__mvSchemaFallbackUntil = new Map();
  }
  return gSchemaCache.__mvSchemaFallbackUntil;
}

function getObjectFallbackMap(): Map<string, number> {
  if (!gSchemaCache.__mvObjectFallbackUntil) {
    gSchemaCache.__mvObjectFallbackUntil = new Map();
  }
  return gSchemaCache.__mvObjectFallbackUntil;
}

function warnSchemaFallbackOnce(key: string, message: string): void {
  if (!gSchemaCache.__mvLoggedSchemaFallback) {
    gSchemaCache.__mvLoggedSchemaFallback = new Set();
  }
  if (gSchemaCache.__mvLoggedSchemaFallback.has(key)) return;
  gSchemaCache.__mvLoggedSchemaFallback.add(key);
  console.warn(message);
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

function buildSchemaProfileHeaders(
  schema: LmsDbSchemaName,
  method: "GET" | "HEAD" | "POST" | "PATCH" | "DELETE",
  includeAcceptOnMutation = false
): Record<string, string> {
  if (!schema || schema === "public") return {};
  if (method === "GET" || method === "HEAD") {
    return { "Accept-Profile": schema };
  }
  return includeAcceptOnMutation
    ? { "Content-Profile": schema, "Accept-Profile": schema }
    : { "Content-Profile": schema };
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
  table: string,
  schema: LmsDbSchemaName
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

  let message = parsed.message || `Supabase HTTP ${res.status} pada ${schema}.${table}`;
  if (res.status === 403 && parsed.code === "42501") {
    message = `Permission denied pada tabel Supabase "${schema}.${table}" untuk role service_role. Jalankan GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA ${schema} TO service_role di Supabase SQL Editor.`;
  } else if (parsed.code === "PGRST106") {
    message = `Schema PostgreSQL "${schema}" belum diekspos di Supabase PostgREST (PGRST106). Tambahkan "${EXPOSED_SCHEMAS_CSV}" di Supabase Dashboard -> Project Settings -> API -> Exposed schemas.`;
  } else if (parsed.hint) {
    message = `${message} (${parsed.hint})`;
  }

  return new SupabaseRequestError(message, {
    status: res.status,
    code: parsed.code,
    details: parsed.details,
    hint: parsed.hint,
    table,
    schema,
  });
}

function isRetryableToPublicSchemaError(err: SupabaseRequestError): boolean {
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  return (
    code === "PGRST106" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    code === "42P01" ||
    msg.includes("must be one of the following") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the function") ||
    msg.includes("does not exist")
  );
}

async function executePostgrestRequest(params: {
  path: string;
  objectName: string;
  domainSchema: LmsDbSchemaName;
  method: "GET" | "HEAD" | "POST" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  includeAcceptOnMutation?: boolean;
}): Promise<{ res: Response; usedSchema: LmsDbSchemaName }> {
  const { url, secretKey } = getSupabaseConfig();
  const mode = getSupabaseSchemaMode();
  const now = Date.now();
  const schemaFallbackUntil = getSchemaFallbackMap().get(params.domainSchema) || 0;
  const objectFallbackUntil = getObjectFallbackMap().get(params.objectName) || 0;

  let initialSchema: LmsDbSchemaName = params.domainSchema;
  if (mode === "public") {
    initialSchema = "public";
  } else if (
    mode === "auto" &&
    params.domainSchema !== "public" &&
    (schemaFallbackUntil > now || objectFallbackUntil > now)
  ) {
    initialSchema = "public";
  }

  const doFetch = async (schema: LmsDbSchemaName) =>
    fetch(`${url}${params.path}`, {
      method: params.method,
      headers: buildAuthHeaders(secretKey, {
        ...buildSchemaProfileHeaders(
          schema,
          params.method,
          params.includeAcceptOnMutation
        ),
        ...params.headers,
      }),
      body: params.body,
      cache: "no-store",
      signal: params.timeoutMs ? createFetchTimeoutSignal(params.timeoutMs) : undefined,
    });

  const firstRes = await doFetch(initialSchema);
  if (firstRes.ok) {
    return { res: firstRes, usedSchema: initialSchema };
  }

  const firstErr = await parseSupabaseError(firstRes, params.objectName, initialSchema);

  if (
    mode === "auto" &&
    initialSchema !== "public" &&
    isRetryableToPublicSchemaError(firstErr)
  ) {
    const publicRes = await doFetch("public");
    if (publicRes.ok) {
      const expireAt = Date.now() + SCHEMA_FALLBACK_TTL_MS;
      if (firstErr.code === "PGRST106") {
        getSchemaFallbackMap().set(params.domainSchema, expireAt);
        warnSchemaFallbackOnce(
          `schema:${params.domainSchema}`,
          `[SUPABASE_SCHEMA_FALLBACK] Schema "${params.domainSchema}" belum diekspos di API Supabase (PGRST106). Fallback sementara ke "public" untuk "${params.objectName}".`
        );
      } else {
        getObjectFallbackMap().set(params.objectName, expireAt);
        warnSchemaFallbackOnce(
          `obj:${params.objectName}`,
          `[SUPABASE_SCHEMA_FALLBACK] Objek "${params.domainSchema}.${params.objectName}" belum ditemukan; fallback sementara ke "public.${params.objectName}". Jalankan 07_multi_schema_separation_migration.sql di Supabase.`
        );
      }
      return { res: publicRes, usedSchema: "public" };
    }

    if (firstErr.code === "PGRST106") {
      throw firstErr;
    }
    throw await parseSupabaseError(publicRes, params.objectName, "public");
  }

  throw firstErr;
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
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const pageSize = options?.pageSize ?? 1000;
  const query = buildFilterQuery(options?.filters, {
    select: options?.select || "*",
    order: options?.order,
  });

  const allRows: T[] = [];
  let offset = 0;

  while (true) {
    const { res } = await executePostgrestRequest({
      path: `/rest/v1/${objectName}${query}`,
      objectName,
      domainSchema,
      method: "GET",
      headers: {
        Range: `${offset}-${offset + pageSize - 1}`,
      },
      timeoutMs: 15_000,
    });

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
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const query = buildFilterQuery(options.filters, {
    select: options.select || "*",
    order: options.order,
    limit: options.limit,
  });

  const { res } = await executePostgrestRequest({
    path: `/rest/v1/${objectName}${query}`,
    objectName,
    domainSchema,
    method: "GET",
    timeoutMs: 12_000,
  });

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
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const query = buildFilterQuery(filters, { select: "id", limit: 1 });

  const { res } = await executePostgrestRequest({
    path: `/rest/v1/${objectName}${query}`,
    objectName,
    domainSchema,
    method: "GET",
    headers: {
      Prefer: "count=exact",
      Range: "0-0",
    },
    timeoutMs: 12_000,
  });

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
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const returnRep = options?.returnRepresentation !== false;
  const results: T[] = [];
  const chunkSize = 200;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = normalizeBatchKeys(rows.slice(i, i + chunkSize));
    const { res } = await executePostgrestRequest({
      path: `/rest/v1/${objectName}`,
      objectName,
      domainSchema,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: returnRep ? "return=representation" : "return=minimal",
      },
      body: JSON.stringify(slice),
      includeAcceptOnMutation: returnRep,
    });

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
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const query = buildFilterQuery(undefined, { onConflict });
  const chunkSize = 200;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = normalizeBatchKeys(rows.slice(i, i + chunkSize));
    await executePostgrestRequest({
      path: `/rest/v1/${objectName}${query}`,
      objectName,
      domainSchema,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(slice),
    });
  }
}

export async function supabaseUpdate<T = Record<string, unknown>>(
  table: string,
  filters: ReadonlyArray<[string, string]>,
  patch: Record<string, unknown>,
  options?: { returnRepresentation?: boolean }
): Promise<T[]> {
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const returnRep = Boolean(options?.returnRepresentation);
  const query = buildFilterQuery(filters);

  const { res } = await executePostgrestRequest({
    path: `/rest/v1/${objectName}${query}`,
    objectName,
    domainSchema,
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Prefer: returnRep ? "return=representation" : "return=minimal",
    },
    body: JSON.stringify(patch),
    includeAcceptOnMutation: returnRep,
  });

  if (!returnRep) return [];
  return (await res.json()) as T[];
}

export async function supabaseDelete(
  table: string,
  filters: ReadonlyArray<[string, string]>
): Promise<void> {
  const { objectName } = normalizeUnqualifiedDbName(table);
  const domainSchema = getTableSchema(table);
  const query = buildFilterQuery(filters);

  await executePostgrestRequest({
    path: `/rest/v1/${objectName}${query}`,
    objectName,
    domainSchema,
    method: "DELETE",
    headers: {
      Prefer: "return=minimal",
    },
  });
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

export async function supabaseRpc<T = unknown>(
  fnName: string,
  params: Record<string, unknown>
): Promise<T> {
  const { objectName } = normalizeUnqualifiedDbName(fnName);
  const domainSchema = getRpcSchema(fnName);

  const { res } = await executePostgrestRequest({
    path: `/rest/v1/rpc/${encodeURIComponent(objectName)}`,
    objectName,
    domainSchema,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
    includeAcceptOnMutation: true,
  });

  return (await res.json()) as T;
}

export async function pingSupabaseHealth(): Promise<SupabaseHealthResult> {
  try {
    const { usedSchema } = await executePostgrestRequest({
      path: "/rest/v1/system_meta?select=meta_key&limit=1",
      objectName: "system_meta",
      domainSchema: getTableSchema("system_meta"),
      method: "GET",
      timeoutMs: 8_000,
    });
    return {
      ok: true,
      schemaMode: usedSchema === "public" ? "public_fallback" : "multi_schema",
      resolvedSchema: usedSchema,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal terhubung ke Supabase.",
    };
  }
}

export async function probeDomainSchemas(): Promise<
  Array<{
    schema: string;
    anchorTable: string;
    resolvedSchema?: LmsDbSchemaName;
    ok: boolean;
    error?: string;
  }>
> {
  const probes = await Promise.all(
    LMS_DOMAIN_SCHEMAS.map(async (def) => {
      const anchorTable = def.tables[0];
      try {
        const { usedSchema } = await executePostgrestRequest({
          path: `/rest/v1/${anchorTable}?limit=1`,
          objectName: anchorTable,
          domainSchema: def.schema,
          method: "GET",
          timeoutMs: 6_000,
        });
        return {
          schema: def.schema,
          anchorTable,
          resolvedSchema: usedSchema,
          ok: usedSchema === def.schema,
          error:
            usedSchema !== def.schema
              ? `Masih terbaca dari "${usedSchema}" (jalankan 07_multi_schema_separation_migration.sql & Expose schema "${def.schema}").`
              : undefined,
        };
      } catch (err) {
        return {
          schema: def.schema,
          anchorTable,
          ok: false,
          error: err instanceof Error ? err.message : "Probe schema gagal.",
        };
      }
    })
  );
  return probes;
}
