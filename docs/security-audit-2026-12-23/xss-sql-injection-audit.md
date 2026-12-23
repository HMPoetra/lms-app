# XSS / SQL Injection Audit

## SQL Injection / Query Injection

### Method
- Static review of DB access modules and API handlers.
- Searched for raw SQL/query concatenation patterns.

### Evidence
- DB access uses Supabase REST client (`src/lib/supabase-admin.ts`) with `supabaseSelect/Insert/Update/Delete/Upsert/Rpc`.
- No raw SQL strings or `pg` query concatenation found in reviewed server DB modules.
- Queries are sent as REST params/JSON payloads.

### Result
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Classic SQLi (raw SQL concatenation) | Not observed | No raw SQL concatenation in reviewed code | Still run SAST/CI scan. |
| Parameterized/prepared DB access | Pass (REST pattern) | Supabase REST JSON/query param usage | Not SQL prepared statements; avoids manual SQL. |
| Unsafe dynamic filtering/sorting | Partial risk | Manual filter string interpolation (`eq.${...}`, `in.(...)`, ilike) | Validate/allowlist IDs/sort columns. |
| DB error leakage | Low risk | Some detailed errors mapped/logged; health exposes diagnostics | Keep details server-side. |

### Finding
- **V-005 (Medium):** Potential PostgREST filter injection/malformed filter manipulation due to interpolated filter values without central strict validation.

### Safe Staging Tests (Non-destructive)
- Use metacharacters in IDs/search (`' " ) ,`) and confirm 400/404/no data leak.
- Do not use destructive SQL payloads.

## XSS

### Method
- Searched for `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `document.write`.
- Reviewed CSP and rendering patterns.

### Evidence
- No dangerous HTML sinks found in `src`.
- React JSX escaping is default.
- CSP exists but includes `'unsafe-inline'` for scripts/styles (`next.config.mjs`).
- Sanitization helpers exist (`sanitizePlainText`, `sanitizeCsvCell`).

### Result
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Stored XSS via HTML sinks | Not observed | No dangerous sink matches | Re-scan on future rich-text features. |
| Reflected XSS | Low risk | React escaping; params mostly used for navigation | Ensure no HTML injection. |
| DOM XSS | Not observed | No innerHTML/eval/document.write | Keep lint rules. |
| CSP defense | Partial | unsafe-inline present | Harden CSP. |
| Output encoding | Pass (framework default) | JSX rendering | Continue plain-text rendering. |

### Findings
- **V-002 (Medium):** CSP weakened by unsafe-inline.
- Informational: keep user/LLM/file-name content rendered as text.

### Safe Staging Tests
- Store `<script>alert(1)</script>` in non-production text fields and verify escaped rendering.
- Verify upload original filename renders safely.
- After CSP hardening, confirm inline scripts blocked.

## Conclusion
- No confirmed SQLi/XSS exploit found by static review.
- Main risks: filter interpolation hardening and CSP weakening.
