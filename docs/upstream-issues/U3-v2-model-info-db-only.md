# U3 — `/v2/model/info` cannot surface DB-only deployments (no `include_unserved`)

**Repo target:** `BerriAI/litellm` · **Component:** proxy / model management · **Version:** v1.115.1

## Summary

`GET /v2/model/info` builds its list from the in-memory router registry
(`llm_router.registry().all()`, `litellm/proxy/proxy_server.py:18767`), **not** from the raw
`LiteLLM_ProxyModelTable`. Any deployment that exists in the DB but is not live in the router —
the orphan rows produced by U1, or the diverged rows produced by U2 — is therefore invisible to
this endpoint and to every admin UI built on it. Operators cannot discover, edit, or delete such
rows through the API; they need direct SQL access.

## Actual behavior

- `/v2/model/info` returns only router-live deployments (docstring: *"Returns configured **router**
  deployments"*).
- A DB row that never registered (U1) or whose new value failed to register (U2) never appears.
- There is no query parameter to include DB-only / unserved rows.

## Reproduction

```bash
# 1. Trigger U1: POST /model/new with a prefix-less upstream → 500, orphan row in DB.
# 2. Look for it through the API:
curl "$PROXY/v2/model/info?model=tmp-orphan-demo" -H "Authorization: Bearer $KEY"
# → {"data": []}          ❌ row exists in LiteLLM_ProxyModelTable but is invisible

# 3. Contrast: the row IS in the DB
#    SELECT model_name FROM "LiteLLM_ProxyModelTable" WHERE model_name='tmp-orphan-demo';
#    →  tmp-orphan-demo
```

## Related observation (same endpoint)

`api_key` is fully redacted/omitted from `/v2/model/info` responses (verified 2027-01-01, even with
`use_stored_params=true`). Callers cannot tell whether a deployment has an API key configured, so
"remove API key" flows can't be gated on real presence. A boolean like `has_api_key` (without the
secret) would let clients reason about the deployment without exposing the credential. *(Filed as
context, not a separate blocker — redaction of the secret itself is correct.)*

## Expected behavior

Add an opt-in flag, e.g. `GET /v2/model/info?include_unserved=true` (or a dedicated
`/model/db_only` listing), that also returns rows present in the DB but not currently live in the
router, ideally tagged with a status such as `db_only` / `unserved` and the reason if known. This
lets admin tooling clean up orphans (U1) and repair diverged rows (U2) without raw SQL.

## Impact

- Orphaned/unservable deployments are undeletable and uneditable through the API/UI.
- Cleanup requires direct database access, which many operators don't have.
- Compounds U1 and U2: the very rows that need repair are the ones that are invisible.

## Mitigation in the wild

Our custom dashboard (private) detects the U1 "saved to the database" 500, extracts the id(s), and
offers one-click orphan deletion; it also refetches and diffs after updates to catch U2 divergence.
Both are workarounds for the missing server-side visibility.