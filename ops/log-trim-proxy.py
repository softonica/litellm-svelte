#!/usr/bin/env python3
"""Localhost trim proxy for LiteLLM spend-log list responses.

Forwards requests to the LiteLLM upstream and strips non-primitive metadata
objects/arrays from GET /spend/logs/v2 and GET /spend/logs/ui list responses.
All other paths and error responses pass through unchanged.
"""

import argparse
import hashlib
import json
import math
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TRIM_PATHS = {"/spend/logs/v2", "/spend/logs/ui"}
BUCKET_PATH = "/spend/buckets"
ALLOWED_BUCKETS = {60, 360}
MAX_PAGES = 20
CACHE_TTL = 30
CACHE_MAX = 32
MAX_WINDOW = timedelta(days=8)
UPSTREAM_PAGE_TIMEOUT = 20
BUCKET_DEADLINE = 75
BUCKET_CACHE = {}
BUCKET_CACHE_LOCK = threading.Lock()


def format_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso_utc(value: str) -> datetime:
    if not value:
        raise ValueError("start and end are required")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("invalid ISO-8601 UTC timestamp") from error
    if parsed.tzinfo is None or parsed.utcoffset() != timedelta(0):
        raise ValueError("timestamp must be UTC")
    return parsed.astimezone(timezone.utc)


def parse_bucket_query(query: str) -> dict:
    params = urllib.parse.parse_qs(query, keep_blank_values=True)

    def first(name: str):
        values = params.get(name)
        return values[0] if values else None

    start_raw = first("start")
    end_raw = first("end")
    if not start_raw or not end_raw:
        raise ValueError("start and end are required")
    start = parse_iso_utc(start_raw)
    end = parse_iso_utc(end_raw)
    if start >= end:
        raise ValueError("start must be before end")
    if end - start > MAX_WINDOW:
        raise ValueError("window must be at most 8 days")
    bucket_raw = first("bucket")
    if bucket_raw in (None, ""):
        bucket = 60
    else:
        try:
            bucket = int(bucket_raw)
        except (TypeError, ValueError) as error:
            raise ValueError("bucket must be 60 or 360") from error
        if bucket not in ALLOWED_BUCKETS:
            raise ValueError("bucket must be 60 or 360")
    model = first("model") or None
    refresh = first("refresh") == "1"
    return {
        "start": start,
        "end": end,
        "start_iso": format_iso(start),
        "end_iso": format_iso(end),
        "bucket": bucket,
        "model": model,
        "refresh": refresh,
    }


def bucket_cache_key(
    start_iso: str,
    end_iso: str,
    bucket: int,
    model: str | None,
    authorization: str | None,
) -> tuple:
    auth_hash = hashlib.sha256((authorization or "").encode("utf-8")).hexdigest()
    return (start_iso, end_iso, bucket, model or "", auth_hash)


def _number(value, fallback: float = 0.0) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return fallback
    return parsed if math.isfinite(parsed) else fallback


def _row_time(row: dict):
    raw = row.get("startTime") or row.get("start_time") or row.get("timestamp")
    if not isinstance(raw, str) or not raw:
        return None
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _row_failed(row: dict) -> bool:
    metadata = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
    status = row.get("status") or metadata.get("status") or ""
    if isinstance(status, str) and status.lower() in {"failure", "error", "failed"}:
        return True
    status_code = row.get("status_code", metadata.get("status_code"))
    try:
        return status_code is not None and int(status_code) >= 400
    except (TypeError, ValueError):
        return False


def aggregate_buckets(
    rows: list[dict],
    start: datetime,
    end: datetime,
    bucket_minutes: int,
) -> tuple[list[dict], dict]:
    bucket_seconds = bucket_minutes * 60

    def floor_bucket(value: datetime) -> datetime:
        epoch = int(value.timestamp())
        return datetime.fromtimestamp(epoch - (epoch % bucket_seconds), tz=timezone.utc)

    first = floor_bucket(start)
    last = floor_bucket(end)
    buckets = []
    by_start = {}
    current = first
    while current <= last:
        bucket = {
            "start": format_iso(current),
            "requests": 0,
            "successful": 0,
            "failed": 0,
            "spend": 0.0,
            "tokens": 0,
            "promptTokens": 0,
            "completionTokens": 0,
            "cacheReadTokens": 0,
        }
        buckets.append(bucket)
        by_start[bucket["start"]] = bucket
        current += timedelta(seconds=bucket_seconds)

    for row in rows:
        if not isinstance(row, dict):
            continue
        timestamp = _row_time(row)
        if timestamp is None:
            continue
        bucket = by_start.get(format_iso(floor_bucket(timestamp)))
        if bucket is None:
            continue
        metadata = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
        prompt = int(_number(row.get("prompt_tokens", metadata.get("prompt_tokens", 0))))
        completion = int(_number(row.get("completion_tokens", metadata.get("completion_tokens", 0))))
        total_raw = row.get("total_tokens", metadata.get("total_tokens"))
        total = prompt + completion if total_raw is None or total_raw == "" else int(_number(total_raw))
        cache_read = int(_number(row.get("cache_read_input_tokens", metadata.get("cache_read_input_tokens", 0))))
        bucket["requests"] += 1
        if _row_failed(row):
            bucket["failed"] += 1
        else:
            bucket["successful"] += 1
        bucket["spend"] += _number(row.get("spend"))
        bucket["tokens"] += total
        bucket["promptTokens"] += prompt
        bucket["completionTokens"] += completion
        bucket["cacheReadTokens"] += cache_read

    totals = {
        "requests": sum(bucket["requests"] for bucket in buckets),
        "successful": sum(bucket["successful"] for bucket in buckets),
        "failed": sum(bucket["failed"] for bucket in buckets),
        "spend": sum(bucket["spend"] for bucket in buckets),
        "tokens": sum(bucket["tokens"] for bucket in buckets),
    }
    return buckets, totals


def trim_metadata(row: dict) -> dict:
    metadata = row.get("metadata")
    if not isinstance(metadata, dict):
        return row
    trimmed = {
        key: value
        for key, value in metadata.items()
        if isinstance(value, (str, int, float, bool))
    }
    if trimmed:
        row["metadata"] = trimmed
    else:
        row.pop("metadata", None)
    return row


def trim_payload(payload):
    if isinstance(payload, dict) and isinstance(payload.get("data"), list):
        result = dict(payload)
        result["data"] = [
            trim_metadata(row) if isinstance(row, dict) else row
            for row in payload["data"]
        ]
        return result
    return payload


def should_trim_path(path: str) -> bool:
    return urllib.parse.urlsplit(path).path in TRIM_PATHS


class TrimHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    upstream = "http://127.0.0.1:4000"

    def log_message(self, fmt, *args):
        # Suppress default request logging (which includes query strings).
        pass

    def _cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT")
        requested_headers = self.headers.get("Access-Control-Request-Headers")
        self.send_header("Access-Control-Allow-Headers", requested_headers or "Authorization, Content-Type")
        self.send_header("Access-Control-Max-Age", "600")

    def _send_json(self, status: int, payload) -> None:
        raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def _send_error(self, status: int, message: str) -> None:
        self._send_json(status, {"error": message})

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()
        print(f"OPTIONS {urllib.parse.urlsplit(self.path).path} 204", flush=True)

    def do_GET(self) -> None:
        if urllib.parse.urlsplit(self.path).path == BUCKET_PATH:
            self._handle_buckets()
        else:
            self._proxy()

    def _fetch_bucket_rows(self, params: dict, authorization: str | None) -> tuple[list[dict], int, bool]:
        deadline = time.monotonic() + BUCKET_DEADLINE

        def remaining() -> float:
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError("bucket deadline exceeded")
            return left

        base_query = {
            "start_date": params["start"].strftime("%Y-%m-%d %H:%M:%S"),
            "end_date": params["end"].strftime("%Y-%m-%d %H:%M:%S"),
            "page_size": "1000",
            "sort_by": "startTime",
            "sort_order": "asc",
        }
        if params["model"]:
            base_query["model_group"] = params["model"]
        headers = {"Accept": "application/json", "Accept-Encoding": "identity"}
        if authorization:
            headers["Authorization"] = authorization

        def fetch_page(page: int) -> dict:
            query = dict(base_query, page=str(page))
            url = self.upstream + "/spend/logs/v2?" + urllib.parse.urlencode(query)
            request = urllib.request.Request(url, headers=headers, method="GET")
            timeout = min(UPSTREAM_PAGE_TIMEOUT, remaining())
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))

        first = fetch_page(1)
        if not isinstance(first, dict):
            first = {}
        try:
            total_pages = max(1, int(first.get("total_pages", 1)))
        except (TypeError, ValueError):
            total_pages = 1
        pages_to_fetch = min(total_pages, MAX_PAGES)
        truncated = total_pages > MAX_PAGES
        rows = list(first.get("data", []) or [])
        if pages_to_fetch > 1:
            executor = ThreadPoolExecutor(max_workers=4)
            futures = [executor.submit(fetch_page, page) for page in range(2, pages_to_fetch + 1)]
            try:
                for future in as_completed(futures, timeout=remaining()):
                    payload = future.result()
                    if isinstance(payload, dict):
                        rows.extend(payload.get("data", []) or [])
            finally:
                executor.shutdown(wait=False, cancel_futures=True)
        return rows, pages_to_fetch, truncated

    def _handle_buckets(self) -> None:
        query = urllib.parse.urlsplit(self.path).query
        try:
            params = parse_bucket_query(query)
        except ValueError as error:
            self._send_error(400, str(error))
            print(f"GET {BUCKET_PATH} 400", flush=True)
            return
        authorization = self.headers.get("Authorization")
        key = bucket_cache_key(
            params["start_iso"],
            params["end_iso"],
            params["bucket"],
            params["model"],
            authorization,
        )
        if not params["refresh"]:
            now = time.monotonic()
            with BUCKET_CACHE_LOCK:
                cached = BUCKET_CACHE.get(key)
                if cached and cached[0] > now:
                    self._send_json(200, cached[1])
                    print(f"GET {BUCKET_PATH} 200", flush=True)
                    return
                if cached:
                    BUCKET_CACHE.pop(key, None)
        try:
            rows, pages_fetched, truncated = self._fetch_bucket_rows(params, authorization)
        except urllib.error.HTTPError as error:
            raw = error.read()
            status = error.code
            self.send_response(status)
            response_headers = {key.lower(): value for key, value in error.headers.items()} if error.headers else {}
            for header, value in response_headers.items():
                if header in {"content-length", "transfer-encoding", "connection", "content-encoding", "keep-alive", "access-control-allow-origin"}:
                    continue
                self.send_header(header, value)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(raw)
            print(f"GET {BUCKET_PATH} {status}", flush=True)
            return
        except Exception:
            self._send_error(502, "upstream unavailable")
            print(f"GET {BUCKET_PATH} 502", flush=True)
            return
        buckets, totals = aggregate_buckets(rows, params["start"], params["end"], params["bucket"])
        payload = {
            "start": params["start_iso"],
            "end": params["end_iso"],
            "bucketMinutes": params["bucket"],
            "buckets": buckets,
            "totals": totals,
            "complete": not truncated,
            "pagesFetched": pages_fetched,
            "truncated": truncated,
        }
        with BUCKET_CACHE_LOCK:
            BUCKET_CACHE.pop(key, None)
            BUCKET_CACHE[key] = (time.monotonic() + CACHE_TTL, payload)
            while len(BUCKET_CACHE) > CACHE_MAX:
                BUCKET_CACHE.pop(next(iter(BUCKET_CACHE)))
        self._send_json(200, payload)
        print(f"GET {BUCKET_PATH} 200", flush=True)

    def _proxy(self) -> None:
        headers = {"Accept": "application/json", "Accept-Encoding": "identity"}
        authorization = self.headers.get("Authorization")
        if authorization:
            headers["Authorization"] = authorization
        content_type = self.headers.get("Content-Type")
        if content_type:
            headers["Content-Type"] = content_type

        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length else None
        request = urllib.request.Request(
            self.upstream + self.path,
            data=body,
            headers=headers,
            method=self.command,
        )

        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                status = response.status
                raw = response.read()
                response_headers = {key.lower(): value for key, value in response.headers.items()}
        except urllib.error.HTTPError as error:
            status = error.code
            raw = error.read()
            response_headers = {key.lower(): value for key, value in error.headers.items()} if error.headers else {}
        except Exception:
            self._send_error(502, "upstream unavailable")
            print(f"{self.command} {urllib.parse.urlsplit(self.path).path} 502", flush=True)
            return

        if 200 <= status < 300 and should_trim_path(self.path):
            if "json" in response_headers.get("content-type", "").lower():
                try:
                    payload = json.loads(raw.decode("utf-8"))
                    raw = json.dumps(trim_payload(payload), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
                    response_headers["content-type"] = "application/json"
                except (UnicodeDecodeError, json.JSONDecodeError):
                    pass

        self.send_response(status)
        for key, value in response_headers.items():
            if key in {"content-length", "transfer-encoding", "connection", "content-encoding", "keep-alive"}:
                continue
            self.send_header(key, value)
        if "access-control-allow-origin" not in response_headers:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)
        print(f"{self.command} {urllib.parse.urlsplit(self.path).path} {status}", flush=True)

    do_POST = _proxy
    do_PUT = _proxy
    do_PATCH = _proxy
    do_DELETE = _proxy


def create_server(host: str, port: int, upstream: str) -> ThreadingHTTPServer:
    handler = type("ConfiguredTrimHandler", (TrimHandler,), {"upstream": upstream.rstrip("/")})
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="Trim heavy metadata from LiteLLM spend-log list responses")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4001)
    parser.add_argument("--upstream", default="http://127.0.0.1:4000")
    args = parser.parse_args()
    server = create_server(args.host, args.port, args.upstream)
    print(f"log trim proxy listening on {args.host}:{args.port} -> {args.upstream}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
