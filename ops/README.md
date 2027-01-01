# Spend-log trim proxy (ops)

Localhost-only sidecar that strips non-primitive `metadata` values from
`GET /spend/logs/v2` and `GET /spend/logs/ui` list responses before they reach
the browser. This matches the dashboard's `normalizeLog`, which only keeps
primitive metadata values. It also serves bucketed request aggregates for the
Overview charts. All other paths and error responses pass through.

## Files

- `log-trim-proxy.py` — Python 3 stdlib service (`127.0.0.1:4001` → LiteLLM `127.0.0.1:4000`)
- `litellm-log-trim.service` — systemd unit template
- `nginx-lane-spend-logs.conf` — nginx `location ^~ /spend/logs/` snippet for `lane.gourl.my.id`
- `nginx-lane-buckets.conf` — nginx exact `location = /spend/buckets` snippet for `lane.gourl.my.id`

## Bucketed aggregates: `GET /spend/buckets`

`GET /spend/buckets?start=<ISO-UTC>&end=<ISO-UTC>&bucket=<60|360>[&model=<model_group>][&refresh=1]`

- `start`/`end` are required ISO-8601 UTC timestamps with `start < end`; the
  window is capped at 8 days.
- `bucket` is 60 (hourly) or 360 (6-hour) minutes; omitted defaults to 60.
- Forwards the caller's `Authorization` to LiteLLM `/spend/logs/v2`, aggregates
  server-side into zero-filled UTC buckets, and returns aggregates only (no log
  rows, request IDs, users, or key aliases).
- Upstream pagination uses `page_size=1000`, `sort_order=asc`, and at most 20
  pages; responses over the cap return `truncated: true` / `complete: false`.
- Successful responses are cached in memory for 30 seconds (max 32 entries,
  keyed by a SHA-256 of `Authorization`); `refresh=1` bypasses the cache.
- Timeout budget: frontend request 90s, sidecar overall 75s with a 20s cap per
  upstream page (aborts on the first failed page), nginx proxy 120s.
- The sidecar logs only the path and status, never `Authorization` or query
  strings. CORS/OPTIONS is handled the same way as `/spend/logs/`.

## Tests

```bash
python3 -m unittest ops/test_log_trim_proxy.py -v
```

## Host activation (deferred until branch merge/deploy)

```bash
# 1. Back up nginx config
cp -a /etc/nginx/sites-available/lane.gourl.my.id.conf \
  /etc/nginx/sites-available/lane.gourl.my.id.conf.bak.$(date +%Y%m%d-%H%M%S)

# 2. Install sidecar + service
install -m 755 ops/log-trim-proxy.py /opt/litellm/log-trim-proxy.py
install -m 644 ops/litellm-log-trim.service /etc/systemd/system/litellm-log-trim.service
systemctl daemon-reload
systemctl enable --now litellm-log-trim.service

# 3. Add ops/nginx-lane-spend-logs.conf and ops/nginx-lane-buckets.conf inside
#    the lane HTTPS server block before `location /`, then validate and reload nginx
nginx -t && systemctl reload nginx
```

Verify: `/spend/logs/v2` page size drops from ~13 MB to ~1.2 MB, primitive
metadata is intact, `/spend/logs/ui/{request_id}` and `/v1/chat/completions`
streaming remain unchanged. Also verify `OPTIONS /spend/buckets` returns 204
with CORS headers and an authenticated `GET /spend/buckets?start=...&end=...&bucket=60`
returns 200 with 24 small buckets (and `bucket=360` over the 7d window returns
32 buckets). Invalid parameters return 400 JSON with CORS.

## Rollback

```bash
systemctl disable --now litellm-log-trim.service
rm -f /etc/systemd/system/litellm-log-trim.service
systemctl daemon-reload
cp -a /etc/nginx/sites-available/lane.gourl.my.id.conf.bak.<timestamp> \
  /etc/nginx/sites-available/lane.gourl.my.id.conf
nginx -t && systemctl reload nginx
```
