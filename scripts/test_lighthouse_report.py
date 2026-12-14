"""Exercise the monitor's annotations without Chrome or network requests."""
import io
import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from lighthouse_report import load_baseline, print_scores


class LighthouseReport(unittest.TestCase):
    def setUp(self):
        self.report = {
            "categories": {
                "performance": {"score": 0.89},
                "accessibility": {"score": 0.9},
                "best-practices": {"score": 1},
                "seo": {"score": 0.7},
            },
            "audits": {
                "http-status-code": {"score": 1},
                "largest-contentful-paint": {},
                "cumulative-layout-shift": {},
                "total-blocking-time": {},
            },
        }

    def render(self, route, actions="true"):
        summary, log = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, GITHUB_ACTIONS=actions), redirect_stdout(summary), redirect_stderr(log):
            print_scores(route, self.report)
        return summary.getvalue(), log.getvalue()

    def test_warnings_do_not_interrupt_markdown(self):
        summary, log = self.render("/")
        self.assertIn("| / | 89 | 90 | 100 | 70 |", summary)
        self.assertNotIn("::warning", summary)
        self.assertEqual(log.count("::warning"), 2)
        self.assertIn("performance scored 89", log)
        self.assertIn("seo scored 70", log)
        self.assertEqual(self.render("/", "false")[1], "")

    def test_search_only_skips_seo(self):
        summary, log = self.render("/search/")
        self.assertIn("| noindex |", summary)
        self.assertEqual(log.count("::warning"), 1)
        self.assertIn("/search/ performance", log)

    def test_extract_numbers_and_thresholds_for_trends(self):
        self.report["audits"]["largest-contentful-paint"]["numericValue"] = 2500.1
        self.report["audits"]["cumulative-layout-shift"]["numericValue"] = 0.15
        self.report["audits"]["total-blocking-time"]["numericValue"] = 1100
        self.report["categories"]["performance"]["score"] = 0.94
        previous = {"performance": 99, "accessibility": 94, "seo": 80,
                    "largest-contentful-paint": 2000, "cumulative-layout-shift": 0.10,
                    "total-blocking-time": 1000}
        summary, log = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, GITHUB_ACTIONS="true"), redirect_stdout(summary), redirect_stderr(log):
            metrics = print_scores("/topics/", self.report, previous)
        self.assertIn("94 (-5)", summary.getvalue())
        self.assertIn("2500 (+500)", summary.getvalue())
        self.assertIn("0.15 (+0.05)", summary.getvalue())
        self.assertEqual(log.getvalue().count("::warning"), 4)
        self.assertNotIn("accessibility", log.getvalue())
        self.assertNotIn("total-blocking-time", log.getvalue())
        self.assertEqual(metrics["performance"], 94)
        self.assertEqual(metrics["largest-contentful-paint"], 2500)
        self.assertTrue(all(type(x) in (int, float) for x in metrics.values()))

    def test_baseline_only_accepts_known_numeric_metrics(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "input.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("extra", "unused")
                archive.writestr("lighthouse.json", json.dumps({
                    "/": {"performance": 91, "seo": 101, "accessibility": True,
                          "best-practices": "untrusted", "url": 1},
                    "/other/": {"seo": 100},
                }))
            self.assertEqual(load_baseline(path), {"/": {"performance": 91}})
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_absent_oversized_and_corrupt_baselines_are_optional(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "missing.zip"
            self.assertEqual(load_baseline(path), {})
            path.write_bytes(b"truncated")
            self.assertEqual(load_baseline(path), {})
            for text in ("[1]", "invalid", " " * 33000 + '{"/":{"seo":99}}'):
                with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                    archive.writestr("lighthouse.json", text)
                self.assertEqual(load_baseline(path), {})

    def test_audit_error_is_not_a_passing_score(self):
        self.report["runtimeError"] = {"code": "PAGE_HUNG"}
        with self.assertRaises(RuntimeError):
            self.render("/")


if __name__ == "__main__":
    unittest.main()
