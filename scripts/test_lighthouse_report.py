"""Exercise the monitor's annotations without Chrome or network requests."""
import io
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from lighthouse_report import print_scores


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

    def test_audit_error_is_not_a_passing_score(self):
        self.report["runtimeError"] = {"code": "PAGE_HUNG"}
        with self.assertRaises(RuntimeError):
            self.render("/")


if __name__ == "__main__":
    unittest.main()
