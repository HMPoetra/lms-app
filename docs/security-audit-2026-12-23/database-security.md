# Database Security Audit

## Scope
- `src/lib/supabase-admin.ts`
- `src/lib/server-db.ts`
- `src/lib/server-user-security-db.ts`
- `src/lib/server-material-files-db.ts`
- `src/lib/server-enhancement-store.ts`
- `src/lib/db-schemas.ts` (referenced), `.env.example`

## Actual DB Used by Project (from code/config)
- Supabase PostgreSQL via `NEXT_PUBLIC_SUPABASE_URL` and server secret key (`SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`).
- Multi-schema mode supported (`SUPABASE_SCHEMA_MODE`): `master, identity, curriculum, assessment, training_ops, meeting, library, ai_assistant, certification, audit` plus fallback behavior.

## Evidence

### Positive
- **No raw SQL concatenation observed** in reviewed app DB modules. Access uses Supabase REST (`/rest/v1`, RPC) with JSON bodies and query params.
- **Schema/table mapping** via `getTableSchema`/`getRpcSchema`.
- **Sensitive data protection intent** in env: `LMS_DATA_ENCRYPTION_KEY` (AES-256-GCM), key rotation vars, `LMS_HMAC_SECRET` for blind indexes.
- **Password hashes stored** (argon2id/scrypt), not plaintext.
- **Audit logging** exists for auth/actions.

### Risks / Gaps
| ID | Severity | Issue | Evidence | Impact | Recommendation |
|---|---|---|---|---|---|
| D-001 | Medium | Manual filter interpolation may allow PostgREST filter manipulation if inputs not strictly validated | Patterns like `eq.${id}`, `ilike.${...}`, `in.(...)` in DB modules. | Unintended filter behavior/data exposure or errors. | Strict ID validation (UUID/int/slug), central filter builder/escaping. |
| D-002 | Low | Service key gives broad DB capability; relies on app-layer authorization | `supabase-admin.ts` uses secret key for requests. | App auth bug could have high blast radius. | Least-privilege DB roles/RLS defense-in-depth, separate service roles. |
| D-003 | Low | Backup/PITR/RLS/grants not verifiable from code-only audit | No runtime DB inspection. | Operational recovery/compliance risk unknown. | Verify in Supabase: RLS, grants, backups, PITR, restore tests. |
| D-004 | Informational | Error details may expose schema/config hints | `SupabaseRequestError` includes code/hint; health/schema probes. | Recon aid. | Generic client errors; internal logs only. |
| D-005 | Informational | Schema fallback/missing-schema handling can mask drift | `isMissingSchemaError`, schema fallback logic. | Misconfig may persist unnoticed. | Monitor migration state; fail fast for critical tables in prod. |

## SQL Injection Assessment
- **Result:** No confirmed SQL injection in reviewed code.
- **Reason:** No raw SQL query construction found; Supabase REST used.
- **Residual risk:** PostgREST filter injection/input-shaping risk (D-001), not classic SQLi.

## Safe Checks (No Destructive Payloads)
- Validate IDs/search inputs reject metacharacters (`' " ) , ;`).
- Confirm no DB error details returned to clients.
- Confirm service key not exposed in client bundle/env public vars.

## Recommendations
1. Validate all IDs before DB filters (`uuid`, int, safe slug/filename).
2. Centralize query/filter construction.
3. Keep service key server-only; rotate regularly.
4. Verify RLS/grants/least privilege in Supabase.
5. Verify backups/PITR and restore drills.
6. Protect audit logs from tampering.
