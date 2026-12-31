# Spend-log trim proxy (ops)

Localhost-only sidecar that strips non-primitive `metadata` values from
`GET /spend/logs/v2` and `GET /spend/logs/ui` list responses before they reach
the browser. This matches the dashboard's `normalizeLog`, which only keeps
primitive metadata values. All other paths and error responses pass through.

## Files

- `log-trim-proxy.py` — Python 3 stdlib service (`127.0.0.1:4001` → LiteLLM `127.0.0.1:4000`)
- `litellm-log-trim.service` — systemd unit template
- `nginx-lane-spend-logs.conf` — nginx `location ^~ /spend/logs/` snippet for `lane.gourl.my.id`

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

# 3. Add ops/nginx-lane-spend-logs.conf inside the lane HTTPS server block
#    before `location /`, then validate and reload nginx
nginx -t && systemctl reload nginx
```

Verify: `/spend/logs/v2` page size drops from ~13 MB to ~1.2 MB, primitive
metadata is intact, `/spend/logs/ui/{request_id}` and `/v1/chat/completions`
streaming remain unchanged.

## Rollback

```bash
systemctl disable --now litellm-log-trim.service
rm -f /etc/systemd/system/litellm-log-trim.service
systemctl daemon-reload
cp -a /etc/nginx/sites-available/lane.gourl.my.id.conf.bak.<timestamp> \
  /etc/nginx/sites-available/lane.gourl.my.id.conf
nginx -t && systemctl reload nginx
```
