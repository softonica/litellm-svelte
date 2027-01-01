# U1 — `/model/new` leaves orphaned DB rows when router registration fails

**Repo target:** `BerriAI/litellm` · **Component:** proxy / model management · **Version:** v1.115.1

## Summary

`POST /model/new` commits the database row before registering the deployment with the router.
When router registration fails (e.g. an upstream model string without a provider prefix), the
endpoint returns 500 — but the DB row is **not** rolled back or marked. The orphaned row is then
invisible to `/v2/model/info` (which reads the router registry), so admin tooling cannot see,
edit, or delete it, and the reconcile loop logs a WARNING every ~30 s indefinitely.

## Actual behavior (v1.115.1 code path)

1. `add_model_to_db` commits the row (`litellm/proxy/management_endpoints/model_management_endpoints.py:3567` `add_new_model`).
2. `proxy_config.add_deployment` → `_core_upsert_deployment` (`litellm/router_rust/surface/registry.py:1746`) swallows the registration exception (`ignore_invalid_deployments=True`) and only logs `WARNING … Error upserting deployment …` (`registry.py:1780`).
3. The registration error originates in `litellm/litellm_core_utils/get_llm_provider_logic.py:611` — `LLM Provider NOT provided. You passed model=deepseek-v4.1-flash-value`.
4. `raise_if_reload_degraded_serving` (`model_management_endpoints.py:4447`) raises HTTP 500: *"Model create was saved to the database, but the model id(s) ['…'] are not live in this pod's router…"*.
5. **The DB write is never rolled back** → orphan row.

## Reproduction

```bash
curl -X POST "$PROXY/model/new" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d '{
  "model_name": "tmp-orphan-demo",
  "litellm_params": { "model": "deepseek-v4.1-flash-value" },
  "model_info": { "mode": "chat" }
}'
# → 500 "Model create was saved to the database, but the model id(s) ['<id>'] are not live …"

# The row exists in LiteLLM_ProxyModelTable …
# … but:
curl "$PROXY/v2/model/info?model=tmp-orphan-demo" -H "Authorization: Bearer $KEY"
# → {"data": []}  (invisible — /v2/model/info reads llm_router.registry().all(), proxy_server.py:18767)

# And the log repeats every ~30 s:
# WARNING registry.py:1780 - Error upserting deployment tmp-orphan-demo (id=<id>): … LLM Provider NOT provided …
```

## Production evidence (2027-01-01, LiteLLM v1.115.1, STORE_MODEL_IN_DB=True)

A user created `cbpay/deepseek-v4.1-flash-value` with upstream `deepseek-v4.1-flash-value`
(no provider prefix) twice → two orphan rows (`7e779e88-…`, `017aaf5c-…`). The models never
appeared in the admin UI list and could never be deleted from it; `Error upserting deployment`
WARNINGs fired every ~30 s until an operator deleted the rows via direct API calls.

## Expected behavior

Either:

- roll back (or tombstone/mark) the DB write when router registration fails, so a 500 leaves no
  durable orphan; or
- keep the row but expose it (see U3) and make the 500 machine-readable (structured error with
  the orphaned deployment ids) so clients can clean up automatically.

## Impact

- Undeletable, invisible rows accumulating in the model DB.
- Permanent log spam (~30 s interval) degrading observability.
- Restarting the proxy makes such deployments permanently unservable with no UI path to repair.

## Mitigation in the wild

Our custom dashboard (private) now detects the "saved to the database" message, extracts the id(s)
and offers one-click deletion of the orphan row.