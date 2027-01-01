# U2 — `PATCH /model/{id}/update` returns 200 when the router cannot serve the new value

**Repo target:** `BerriAI/litellm` · **Component:** proxy / model management · **Version:** v1.115.1

## Summary

When an edit produces a value the router cannot register (e.g. upstream without provider prefix),
`PATCH /model/{id}/update` still answers **200**. The DB row holds the invalid value while the
router keeps serving the previous one. `raise_if_reload_degraded_serving` does not catch this
because the written deployment id *is* still live (the old deployment), so the check passes.

## Actual behavior (v1.115.1 code path)

`patch_model` (`litellm/proxy/management_endpoints/model_management_endpoints.py:2048`):

1. The DB row is updated first with the invalid value.
2. `clear_cache()` → upsert of the new value fails → the **old** deployment remains live
   (`registry.py:1780` logs `Error upserting deployment <id>`).
3. `raise_if_reload_degraded_serving` checks whether the written id is still live — it is
   (the old deployment carries the same id) → the check passes → **HTTP 200**.
4. DB (invalid) and router (old value) now diverge; the reconcile loop retries the invalid
   upsert every ~30 s, failing forever.

## Reproduction (verified live 2027-01-01, v1.115.1)

```bash
# 1. Create a valid deployment (upstream "coralbricks/some-model") → 200, live in router.
# 2. Edit it to an invalid upstream (no provider prefix):
curl -X PATCH "$PROXY/model/<id>/update" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"model_name":"demo","litellm_params":{"model":"some-model-no-prefix"}}'
# → HTTP 200  ❌ (expected: 4xx, the new value cannot be served)

# 3. GET /v2/model/info?model=demo → still shows the OLD upstream (router truth).
# 4. LiteLLM_ProxyModelTable holds the INVALID upstream (DB truth) → diverged.
# 5. Logs repeat every ~30 s: "Error upserting deployment <id> … LLM Provider NOT provided".
# 6. Restarting the pod loses the model entirely: the invalid row can never register.
```

## Expected behavior

Return a 4xx with a descriptive error when the new value fails router registration, instead of
200 while the old value keeps being served. At minimum, the response should indicate that the DB
write succeeded but the router rejected the new value (split brain), so callers do not assume the
update was applied.

## Impact

- Silent data divergence between DB and router.
- Clients (UIs, automation) report success for changes that are not in effect.
- Delayed time bomb: the model disappears on the next restart/reload with no warning.

## Mitigation in the wild

Our custom dashboard (private) now refetches `/v2/model/info` after every update and compares the
sent values against the router's reported state, surfacing an explicit error when they diverge.