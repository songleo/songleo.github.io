"""Offline tests for the advisory external link monitor."""
import io
import json
import os
import socket
import subprocess
import tempfile
import threading
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import check_external as monitor


URL = "https://docs.python.org/guide"


class ExternalChecks(unittest.TestCase):
    def setUp(self):
        # Tests must never contact a real resolver or make a real connection.
        self.dns = self.enter_patch("socket.getaddrinfo")
        self.socket = self.enter_patch("socket.create_connection")
        self.conn = self.enter_patch("http.client.HTTPConnection")
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.dist = Path(self.directory.name) / "dist"
        self.write("index.html", '<a href="https://skip.invalid">skip</a>')

    def enter_patch(self, name, **kwargs):
        mocked = patch(name, **kwargs)
        self.addCleanup(mocked.stop)
        return mocked.start()

    def write(self, path, html):
        file = self.dist / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(html, encoding="utf-8")

    def test_only_published_content_normalized_and_deduplicated(self):
        self.write("posts/item/index.html", '''
            <meta property="og:type" content="article">
            <a href="//DOCS.python.org:443/guide#top">first</a>
            <img srcset="/assets/test.png 1x, https://docs.python.org/guide 2x">
            <script>window.location = 'https://ignore.invalid';</script>
            <a href="https://reborncodinglife.com/posts/">internal</a>
            <a href="mailto:user@example.org">mail</a>
        ''')
        self.write("posts/2/index.html", '<a href="https://skip.invalid">page</a>')
        self.write("posts/legacy/index.html", '<meta http-equiv="refresh" content="0;url=/">')
        self.write("tags/index.html", '<a href="https://ignore.invalid">skip</a>')
        self.write("about/index.html", f'<a href="{URL}#end">last</a>')
        pages, refs = monitor.collect(self.dist)
        self.assertEqual(2, pages)
        self.assertEqual([URL], list(refs))
        self.assertEqual(3, len(refs[URL]))
        self.assertEqual(2, refs[URL][-1]["occurrence"])

    def test_invalid_sites_never_reach_dns(self):
        sites = [
            "https://127.0.0.1", "https://[::1]", "https://169.254.169.254",
            "https://127.1", "https://0x7f000001", "https://localhost",
            "https://internal.local", "https://controller.apps.demo.com",
            "https://foo.example.org", "https://yourwebsite.com",
            "https://user:pass@docs.python.org", "https://docs.python.org:8888",
            URL + "?%61ccess_token=sensitive", "file:///etc/hosts",
            "https://broken:port", "https://docs.python.org\\@other.org/",
        ]
        for site in sites:
            with self.subTest(site=site):
                self.assertEqual(("skipped", None), monitor.Monitor(1, 1, 0).probe(site))
        self.dns.assert_not_called()
        self.socket.assert_not_called()

    def test_mixed_public_and_private_answers_are_refused(self):
        for private in ("10.0.0.1", "127.1.2.3", "169.254.1.1", "100.64.0.1",
                        "224.1.2.3", "192.168.1.1", "192.0.2.1", "168.63.129.16", "192.0.0.8"):
            self.dns.return_value = [(0, 0, 0, "", (ip, 443)) for ip in ("1.1.1.1", private)]
            self.assertEqual(("skipped", None), monitor.Monitor(1, 1, 0).probe(URL))
        self.socket.assert_not_called()

    def test_ip_pinned_with_tls_hostname_check_and_unread_body(self):
        self.dns.return_value = [(0, 0, 0, "", ("1.1.1.1", 443))]
        tls = self.enter_patch("ssl.create_default_context")
        response = self.conn.return_value.getresponse.return_value.__enter__.return_value
        response.status = 200
        response.getheader.return_value = None
        self.assertEqual((200, None), monitor.request(URL, "HEAD", 2))
        self.socket.assert_called_once_with(("1.1.1.1", 443), 2)
        tls.return_value.wrap_socket.assert_called_once_with(
            self.socket.return_value, server_hostname="docs.python.org")
        response.read.assert_not_called()

    def test_redirect_validation_and_loop_limit(self):
        for location in ("http://docs.python.org", "https://localhost/", "//127.0.0.1/",
                         "file:///etc/hosts", "https://other.org/?signature=sensitive"):
            with patch.object(monitor, "request", return_value=(302, location)) as call:
                self.assertEqual("blocked_redirect", monitor.Monitor(1, 1, 0).probe(URL)[0])
                call.assert_called_once()
        with patch.object(monitor, "request", side_effect=[(302, "/next"), (301, URL)]) as call:
            self.assertEqual("redirect_limit", monitor.Monitor(1, 1, 0).probe(URL)[0])
            self.assertEqual(2, call.call_count)

    def test_proxy_needs_curl_with_body_limits(self):
        run = self.enter_patch("subprocess.run")
        run.side_effect = [subprocess.CompletedProcess([], 0, b"curl 8.3.0"),
                           subprocess.CompletedProcess([], 0, b"curl 8.14.1")]
        self.assertFalse(monitor.proxy_available())
        self.assertTrue(monitor.proxy_available())

    def test_trusted_proxy_is_opt_in_and_never_falls_back(self):
        self.dns.return_value = [(0, 0, 0, "", ("1.1.1.1", 443))]
        run = self.enter_patch("subprocess.run")
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(("network_error", None), monitor.Monitor(1, 1, 0, True).probe(URL))
        run.assert_not_called()
        self.socket.assert_not_called()
        self.dns.reset_mock()
        with patch.dict(os.environ, {"https_proxy": "https://user:pw@proxy:8443"}):
            run.side_effect = [
                subprocess.CompletedProcess([], 0, b"404\n"),
                subprocess.CompletedProcess([], 63, b"410\n"),
            ]
            result = monitor.Monitor(1, 1, 0, True).run({URL: []}, 1)[0]
            self.assertEqual("not_found", result["status"])
            self.assertEqual(410, result["code"])
            self.assertEqual("GET", result["confirmed_by"])
            self.assertNotIn("pw", json.dumps(result))
            self.assertNotIn(URL, json.dumps(result))
            self.assertEqual(2, self.dns.call_count)
            self.assertIn("--head", run.call_args_list[0].args[0])
            args = run.call_args.args[0]
            self.assertNotIn("--head", args)
            self.assertNotIn("--location", args)
            self.assertNotIn("--insecure", args)
            self.assertNotIn(URL, " ".join(args))
            self.assertNotIn("pw", " ".join(args))
            self.assertIn(b"user:pw@proxy", run.call_args.kwargs["input"])
            self.assertIn(URL.encode(), run.call_args.kwargs["input"])
            self.socket.assert_not_called()

    def test_proxy_still_requires_local_public_dns_on_every_hop(self):
        run = self.enter_patch("subprocess.run")
        run.return_value = subprocess.CompletedProcess([], 0, b"301\nhttps://other.org/")
        self.dns.side_effect = [
            socket.gaierror(),
            [(0, 0, 0, "", ("1.1.1.1", 443))],
            [(0, 0, 0, "", ("10.0.0.1", 443))],
        ]
        with patch.dict(os.environ, {"https_proxy": "http://proxy:8080"}):
            worker = monitor.Monitor(1, 1, 0, True)
            self.assertEqual(("dns_error", None), worker.probe(URL))
            run.assert_not_called()
            self.assertEqual(("blocked_redirect", None), worker.probe(URL))
            run.assert_called_once()
        self.socket.assert_not_called()

    def test_redirect_dns_checked_again(self):
        self.dns.side_effect = [[(0, 0, 0, "", (ip, 443))] for ip in ("1.1.1.1", "127.0.0.1")]
        self.enter_patch("ssl.create_default_context")
        response = self.conn.return_value.getresponse.return_value.__enter__.return_value
        response.status = 301
        response.getheader.return_value = "/next"
        self.assertEqual("blocked_redirect", monitor.Monitor(1, 1, 0).probe(URL)[0])
        self.socket.assert_called_once()

    def test_status_classification_head_fallback_and_rate_limit(self):
        for code, expected in [(200, "ok"), (401, "restricted"), (403, "restricted"),
                               (404, "not_found"), (410, "not_found"), (418, "other_4xx"),
                               (429, "rate_limited"), (502, "server_error")]:
            self.assertEqual(expected, monitor.classify(code))
        with patch.object(monitor, "request", side_effect=[(404, None), (200, None)]) as call:
            self.assertEqual(("ok", 200), monitor.Monitor(1, 1, 0).probe(URL))
            self.assertEqual(["HEAD", "GET"], [c.args[1] for c in call.call_args_list])
        with patch.object(monitor, "request", return_value=(429, None)) as call:
            results = monitor.Monitor(1, 1, 0).run({URL: [], URL + "2": []}, 2)
            self.assertEqual(["rate_limited", "deferred"], [r["status"] for r in results])
            call.assert_called_once()

    def test_host_throttle_and_total_budget(self):
        with patch.object(monitor, "request", return_value=(200, None)) as call:
            worker = monitor.Monitor(1, 2, 3)
            self.assertEqual(("ok", 200), worker.probe(URL))
            self.assertEqual(("budget", None), worker.probe(URL + "2"))
            call.assert_called_once()
        with patch.object(monitor, "request", side_effect=TimeoutError):
            self.assertEqual(("timeout", None), monitor.Monitor(1, 1, 0).probe(URL))
        event = threading.Event()
        with patch.object(monitor, "request", side_effect=lambda *_: (event.wait(1), None)):
            try:
                links = monitor.Monitor(1, 0.02, 1).run({URL: []}, 1)
                self.assertEqual("budget", links[0]["status"])
            finally:
                event.set()

    def test_private_report_public_summary(self):
        self.write("about/index.html", f'<a href="{URL}/sensitive?x=secret">link</a>')
        report = self.dist.parent / "private.json"
        out = io.StringIO()
        self.enter_patch("sys.argv", new=["check_external", "--dist", str(self.dist),
                                         "--report", str(report)])
        self.enter_patch("check_external.request", return_value=(403, None))
        with redirect_stdout(out), self.assertRaises(SystemExit) as error:
            monitor.main()
        self.assertEqual(1, error.exception.code)
        self.assertTrue(json.loads(out.getvalue())["no_success"])
        self.assertEqual({"restricted": 1}, json.loads(out.getvalue())["counts"])
        self.assertNotIn("docs.python.org", out.getvalue())
        local = report.read_text()
        self.assertNotIn("sensitive", local)
        self.assertNotIn("secret", local)
        self.assertIn("about/index.html", local)
        self.assertEqual(0o600, report.stat().st_mode & 0o777)

    def test_partial_success_stays_advisory(self):
        self.write("about/index.html", f'<a href="{URL}"></a><a href="https://other.org"></a>')
        report = self.dist.parent / "private.json"
        self.enter_patch("sys.argv", new=["check_external", "--dist", str(self.dist),
                                         "--report", str(report)])
        self.enter_patch("check_external.request", side_effect=[(200, None), (403, None)])
        with redirect_stdout(io.StringIO()):
            monitor.main()
        self.assertFalse(json.loads(report.read_text())["summary"]["no_success"])


if __name__ == "__main__":
    unittest.main()
