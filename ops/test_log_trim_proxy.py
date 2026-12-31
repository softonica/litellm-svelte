import importlib.util
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("log-trim-proxy.py")
spec = importlib.util.spec_from_file_location("log_trim_proxy", MODULE_PATH)
log_trim_proxy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(log_trim_proxy)


class StubUpstream(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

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


if __name__ == "__main__":
    unittest.main()
