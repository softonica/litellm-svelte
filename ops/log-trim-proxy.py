#!/usr/bin/env python3
"""Localhost trim proxy for LiteLLM spend-log list responses.

Forwards requests to the LiteLLM upstream and strips non-primitive metadata
objects/arrays from GET /spend/logs/v2 and GET /spend/logs/ui list responses.
All other paths and error responses pass through unchanged.
"""

import argparse
import json
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TRIM_PATHS = {"/spend/logs/v2", "/spend/logs/ui"}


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

    def _send_error(self, status: int, message: str) -> None:
        payload = json.dumps({"error": message}).encode("utf-8")
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()
        print(f"OPTIONS {urllib.parse.urlsplit(self.path).path} 204", flush=True)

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

    do_GET = _proxy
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
