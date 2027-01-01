import importlib.util
import json
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("log-trim-proxy.py")
spec = importlib.util.spec_from_file_location("log_trim_proxy", MODULE_PATH)
log_trim_proxy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(log_trim_proxy)


class StubUpstream(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    total_pages = 2
    bucket_requests = []
    fail_page = 0
    fail_status = 500

    def log_message(self, fmt, *args):
        pass

    def _send(self, status, body):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("access-control-allow-origin", "*")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path.startswith("/spend/logs/v2"):
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            if self.headers.get("Authorization") == "Bearer bad":
                self._send(401, {"error": "unauthorized"})
                return
            if self.headers.get("Authorization") == "Bearer forbidden":
                self._send(403, {"error": "forbidden"})
                return
            if query.get("page_size") == ["1000"]:
                page = int(query.get("page", ["1"])[0])
                StubUpstream.bucket_requests.append(self.path)
                if StubUpstream.fail_page and page == StubUpstream.fail_page:
                    self._send(StubUpstream.fail_status, {"error": "page failure"})
                    return
                if page == 1:
                    rows = [
                        {
                            "startTime": "2026-12-31T10:15:00Z",
                            "status": "success",
                            "spend": 0.5,
                            "total_tokens": 10,
                            "prompt_tokens": 6,
                            "completion_tokens": 4,
                            "cache_read_input_tokens": 2,
                            "metadata": {"status": "success", "key_alias": "k"},
                        },
                        {
                            "startTime": "2026-12-31T10:45:00Z",
                            "status_code": 500,
                            "spend": 0.25,
                            "prompt_tokens": 3,
                            "completion_tokens": 2,
                        },
                    ]
                elif page == 2:
                    rows = [{"startTime": "2026-12-31T11:05:00Z", "status": "success", "spend": 0.1}]
                else:
                    rows = []
                self._send(200, {
                    "data": rows,
                    "total": 3,
                    "page": page,
                    "page_size": 1000,
                    "total_pages": StubUpstream.total_pages,
                })
                return
            self._send(200, {
                "data": [{
                    "request_id": "r1",
                    "model_group": "m",
                    "metadata": {
                        "status": "success",
                        "key_alias": "k",
                        "status_code": 200,
                        "time_to_first_token": 0.5,
                        "model_map_information": {"big": "x"},
                        "usage_object": {"a": 1},
                        "nested": {"x": 1},
                        "list": [1, 2],
                    },
                }],
                "total": 1,
                "page": 1,
                "page_size": 1000,
                "total_pages": 1,
            })
        elif self.path.startswith("/spend/logs/ui/req-1"):
            self._send(200, {"request_id": "req-1", "metadata": {"model_map_information": {"big": "x"}}})
        elif self.path.startswith("/health/readiness"):
            self._send(200, {"status": "healthy", "db": "ok"})
        elif self.path.startswith("/error"):
            self._send(500, {"error": "boom"})
        else:
            self._send(404, {"error": "not found"})


class TrimUnitTests(unittest.TestCase):
    def test_trim_metadata_keeps_primitives_only(self):
        row = {
            "request_id": "r",
            "metadata": {"a": "x", "b": 1, "c": True, "d": None, "nested": {"x": 1}, "arr": [1]},
        }
        out = log_trim_proxy.trim_metadata(row)
        self.assertEqual(out["metadata"], {"a": "x", "b": 1, "c": True})
        self.assertEqual(out["request_id"], "r")

    def test_trim_metadata_removes_empty_metadata(self):
        row = {"request_id": "r", "metadata": {"nested": {"x": 1}, "arr": [1]}}
        out = log_trim_proxy.trim_metadata(row)
        self.assertNotIn("metadata", out)

    def test_should_trim_path(self):
        self.assertTrue(log_trim_proxy.should_trim_path("/spend/logs/v2"))
        self.assertTrue(log_trim_proxy.should_trim_path("/spend/logs/v2?page=1"))
        self.assertTrue(log_trim_proxy.should_trim_path("/spend/logs/ui"))
        self.assertFalse(log_trim_proxy.should_trim_path("/spend/logs/ui/req-1"))
        self.assertFalse(log_trim_proxy.should_trim_path("/health/readiness"))
        self.assertFalse(log_trim_proxy.should_trim_path("/v1/chat/completions"))


class TrimProxyIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), StubUpstream)
        cls.upstream_port = cls.upstream.server_address[1]
        cls.upstream_thread = threading.Thread(target=cls.upstream.serve_forever, daemon=True)
        cls.upstream_thread.start()
        cls.proxy = log_trim_proxy.create_server("127.0.0.1", 0, f"http://127.0.0.1:{cls.upstream_port}")
        cls.proxy_port = cls.proxy.server_address[1]
        cls.proxy_thread = threading.Thread(target=cls.proxy.serve_forever, daemon=True)
        cls.proxy_thread.start()
        cls.base = f"http://127.0.0.1:{cls.proxy_port}"

    @classmethod
    def tearDownClass(cls):
        cls.proxy.shutdown()
        cls.proxy.server_close()
        cls.upstream.shutdown()
        cls.upstream.server_close()

    def get(self, path):
        with urllib.request.urlopen(self.base + path, timeout=5) as response:
            return response.status, json.loads(response.read())

    def test_options_preflight_returns_cors_headers(self):
        request = urllib.request.Request(
            self.base + "/spend/logs/v2?page=1",
            method="OPTIONS",
            headers={
                "Origin": "https://aillm.gourl.my.id",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers.get("access-control-allow-origin"), "*")
            self.assertIn("GET", response.headers.get("access-control-allow-methods", ""))
            self.assertEqual(response.headers.get("access-control-allow-headers"), "authorization")

    def test_spend_logs_list_is_trimmed(self):
        status, body = self.get("/spend/logs/v2?page=1")
        self.assertEqual(status, 200)
        self.assertEqual(body["total"], 1)
        self.assertEqual(body["total_pages"], 1)
        metadata = body["data"][0]["metadata"]
        self.assertEqual(metadata, {
            "status": "success",
            "key_alias": "k",
            "status_code": 200,
            "time_to_first_token": 0.5,
        })

    def test_other_paths_pass_through(self):
        status, body = self.get("/health/readiness")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"status": "healthy", "db": "ok"})

    def test_detail_endpoint_is_not_trimmed(self):
        status, body = self.get("/spend/logs/ui/req-1")
        self.assertEqual(status, 200)
        self.assertEqual(body["metadata"], {"model_map_information": {"big": "x"}})

    def test_upstream_errors_pass_through(self):
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.get("/error")
        self.assertEqual(context.exception.code, 500)
        body = json.loads(context.exception.read())
        self.assertEqual(body, {"error": "boom"})


class BucketUnitTests(unittest.TestCase):
    def test_aggregate_buckets_60_minutes_zero_fills_and_sums(self):
        start = datetime(2026, 12, 31, 0, 0, tzinfo=timezone.utc)
        end = datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
        rows = [
            {"startTime": "2026-12-31T10:15:00Z", "status": "success", "spend": 0.5, "total_tokens": 10, "prompt_tokens": 6, "completion_tokens": 4},
            {"startTime": "2026-12-31T10:45:00+00:00", "status_code": 500, "spend": 0.25, "prompt_tokens": 3, "completion_tokens": 2},
        ]
        buckets, totals = log_trim_proxy.aggregate_buckets(rows, start, end, 60)
        self.assertEqual(len(buckets), 24)
        self.assertEqual(buckets[0]["start"], "2026-12-31T00:00:00Z")
        self.assertEqual(buckets[10]["requests"], 2)
        self.assertEqual(buckets[10]["successful"], 1)
        self.assertEqual(buckets[10]["failed"], 1)
        self.assertEqual(buckets[10]["spend"], 0.75)
        self.assertEqual(buckets[10]["tokens"], 15)
        self.assertEqual(totals["requests"], 2)
        self.assertEqual(totals["failed"], 1)

    def test_aggregate_buckets_360_minutes_returns_32_six_hour_buckets(self):
        start = datetime(2026, 12, 24, 0, 0, tzinfo=timezone.utc)
        end = datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
        rows = [{"startTime": "2026-12-24T07:30:00Z", "status": "success"}]
        buckets, _ = log_trim_proxy.aggregate_buckets(rows, start, end, 360)
        self.assertEqual(len(buckets), 32)
        self.assertEqual(buckets[1]["start"], "2026-12-24T06:00:00Z")
        self.assertEqual(buckets[1]["requests"], 1)

    def test_parse_bucket_query_validation_and_cache_key_hashes_auth(self):
        parsed = log_trim_proxy.parse_bucket_query("start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=360&model=m&refresh=1")
        self.assertEqual(parsed["bucket"], 360)
        self.assertEqual(parsed["model"], "m")
        self.assertTrue(parsed["refresh"])
        for query in [
            "",
            "start=bad&end=2026-12-31T23:59:59Z",
            "start=2026-12-31T00:00:00Z&end=2026-12-31T00:00:00Z",
            "start=2026-12-24T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=90",
            "start=2026-12-23T00:00:00Z&end=2026-12-31T23:59:59Z",
        ]:
            with self.assertRaises(ValueError):
                log_trim_proxy.parse_bucket_query(query)
        key = log_trim_proxy.bucket_cache_key("2026-12-31T00:00:00Z", "2026-12-31T23:59:59Z", 60, None, "Bearer secret-token")
        self.assertNotIn("secret-token", repr(key))


class BucketEndpointIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), StubUpstream)
        cls.upstream_port = cls.upstream.server_address[1]
        cls.upstream_thread = threading.Thread(target=cls.upstream.serve_forever, daemon=True)
        cls.upstream_thread.start()
        cls.proxy = log_trim_proxy.create_server("127.0.0.1", 0, f"http://127.0.0.1:{cls.upstream_port}")
        cls.proxy_port = cls.proxy.server_address[1]
        cls.proxy_thread = threading.Thread(target=cls.proxy.serve_forever, daemon=True)
        cls.proxy_thread.start()
        cls.base = f"http://127.0.0.1:{cls.proxy_port}"

    @classmethod
    def tearDownClass(cls):
        cls.proxy.shutdown()
        cls.proxy.server_close()
        cls.upstream.shutdown()
        cls.upstream.server_close()

    def setUp(self):
        StubUpstream.total_pages = 2
        StubUpstream.bucket_requests = []
        StubUpstream.fail_page = 0
        log_trim_proxy.BUCKET_CACHE.clear()

    def get(self, path, headers=None):
        request = urllib.request.Request(self.base + path, headers=headers or {})
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status, json.loads(response.read()), response.headers

    def test_bucket_endpoint_returns_aggregates_and_forwards_query(self):
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60&model=m"
        status, body, headers = self.get(path, {"Authorization": "Bearer good"})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("access-control-allow-origin"), "*")
        self.assertEqual(body["bucketMinutes"], 60)
        self.assertEqual(len(body["buckets"]), 24)
        self.assertTrue(body["complete"])
        self.assertFalse(body["truncated"])
        self.assertEqual(body["pagesFetched"], 2)
        self.assertEqual(body["totals"]["requests"], 3)
        self.assertEqual(body["totals"]["failed"], 1)
        self.assertEqual(body["buckets"][10]["requests"], 2)
        self.assertEqual(body["buckets"][11]["requests"], 1)
        self.assertEqual(len(StubUpstream.bucket_requests), 2)
        self.assertTrue(all("page_size=1000" in path for path in StubUpstream.bucket_requests))
        self.assertTrue(all("sort_order=asc" in path for path in StubUpstream.bucket_requests))
        self.assertTrue(all("model_group=m" in path for path in StubUpstream.bucket_requests))

    def test_bucket_endpoint_marks_truncated_when_over_page_cap(self):
        StubUpstream.total_pages = 25
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
        status, body, _ = self.get(path)
        self.assertEqual(status, 200)
        self.assertTrue(body["truncated"])
        self.assertFalse(body["complete"])
        self.assertEqual(body["pagesFetched"], 20)
        self.assertEqual(len(StubUpstream.bucket_requests), 20)

    def test_bucket_cache_and_refresh_and_auth_isolation(self):
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
        self.get(path, {"Authorization": "Bearer good"})
        first = len(StubUpstream.bucket_requests)
        self.get(path, {"Authorization": "Bearer good"})
        self.assertEqual(len(StubUpstream.bucket_requests), first)
        self.get(path + "&refresh=1", {"Authorization": "Bearer good"})
        refreshed = len(StubUpstream.bucket_requests)
        self.assertGreater(refreshed, first)
        self.get(path, {"Authorization": "Bearer other"})
        self.assertGreater(len(StubUpstream.bucket_requests), refreshed)

    def test_bucket_validation_errors_and_cors(self):
        for path in [
            "/spend/buckets",
            "/spend/buckets?start=bad&end=2026-12-31T23:59:59Z",
            "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=90",
        ]:
            with self.assertRaises(urllib.error.HTTPError) as context:
                self.get(path)
            self.assertEqual(context.exception.code, 400)
            self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
            body = json.loads(context.exception.read())
            self.assertIn("error", body)

    def test_bucket_mid_pagination_error_passes_through_with_cors(self):
        StubUpstream.fail_page = 2
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.get(path)
        self.assertEqual(context.exception.code, 500)
        self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
        self.assertEqual(json.loads(context.exception.read()), {"error": "page failure"})
        self.assertEqual(len(log_trim_proxy.BUCKET_CACHE), 0)

    def test_bucket_forbidden_auth_passes_through_with_cors(self):
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.get(path, {"Authorization": "Bearer forbidden"})
        self.assertEqual(context.exception.code, 403)
        self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
        self.assertEqual(json.loads(context.exception.read()), {"error": "forbidden"})

    def test_bucket_upstream_unavailable_returns_502_with_cors(self):
        proxy = log_trim_proxy.create_server("127.0.0.1", 0, "http://127.0.0.1:1")
        port = proxy.server_address[1]
        thread = threading.Thread(target=proxy.serve_forever, daemon=True)
        thread.start()
        try:
            path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
            with self.assertRaises(urllib.error.HTTPError) as context:
                urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5)
            self.assertEqual(context.exception.code, 502)
            self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
            self.assertEqual(json.loads(context.exception.read()), {"error": "upstream unavailable"})
        finally:
            proxy.shutdown()
            proxy.server_close()

    def test_bucket_deadline_exceeded_returns_502_with_cors(self):
        old_deadline = log_trim_proxy.BUCKET_DEADLINE
        log_trim_proxy.BUCKET_DEADLINE = 0
        try:
            path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
            with self.assertRaises(urllib.error.HTTPError) as context:
                self.get(path)
            self.assertEqual(context.exception.code, 502)
            self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
            self.assertEqual(json.loads(context.exception.read()), {"error": "upstream unavailable"})
        finally:
            log_trim_proxy.BUCKET_DEADLINE = old_deadline

    def test_bucket_cache_ttl_expiry_refetches(self):
        old_ttl = log_trim_proxy.CACHE_TTL
        log_trim_proxy.CACHE_TTL = -1
        try:
            path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
            self.get(path)
            first = len(StubUpstream.bucket_requests)
            self.get(path)
            self.assertGreater(len(StubUpstream.bucket_requests), first)
        finally:
            log_trim_proxy.CACHE_TTL = old_ttl

    def test_bucket_cache_evicts_oldest_over_max(self):
        old_max = log_trim_proxy.CACHE_MAX
        log_trim_proxy.CACHE_MAX = 2
        try:
            for model in ["a", "b", "c"]:
                path = f"/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60&model={model}"
                self.get(path)
            models = [key[3] for key in log_trim_proxy.BUCKET_CACHE]
            self.assertEqual(len(models), 2)
            self.assertNotIn("a", models)
            self.assertEqual(models, ["b", "c"])
        finally:
            log_trim_proxy.CACHE_MAX = old_max

    def test_bucket_options_and_bad_auth_cors(self):
        request = urllib.request.Request(
            self.base + "/spend/buckets",
            method="OPTIONS",
            headers={
                "Origin": "https://aillm.gourl.my.id",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers.get("access-control-allow-origin"), "*")
            self.assertEqual(response.headers.get("access-control-allow-headers"), "authorization")
        path = "/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60"
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.get(path, {"Authorization": "Bearer bad"})
        self.assertEqual(context.exception.code, 401)
        self.assertEqual(context.exception.headers.get("access-control-allow-origin"), "*")
        self.assertEqual(json.loads(context.exception.read()), {"error": "unauthorized"})


if __name__ == "__main__":
    unittest.main()
