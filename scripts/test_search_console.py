"""Synthetic Search Console exports. Never read site metrics from the workspace."""

import io
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from search_console import read_report, summarize


class OfflineReport(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def csv(self, text):
        path = self.root / "chart.csv"
        path.write_text(text, encoding="utf-8-sig")
        return path

    def report(self, *paths):
        out = io.StringIO()
        with redirect_stdout(out):
            summarize(read_report(paths))
        return out.getvalue()

    def test_calendar_windows_weighted_position_and_incomplete_data(self):
        end = date(2026, 3, 1)
        rows = ["Date,Clicks,Impressions,CTR,Position"]
        for i in range(56):
            metrics = "1,10,10%,2" if i < 28 else "0,30,0%,6"
            rows.append(f"{end - timedelta(days=i)},{metrics}")
        text = self.report(self.csv("\n".join(rows)))
        self.assertIn("平均排名 5.00", text)
        self.assertIn("点击率 2.50%", text)
        self.assertIn("近 28 天（2026-02-02 至 2026-03-01） 点击 28，展示 280", text)
        self.assertIn("前 28 天（2026-01-05 至 2026-02-01） 点击 0，展示 840", text)
        del rows[7]
        self.assertIn("缺少连续 56 天", self.report(self.csv("\n".join(rows))))

    def test_chinese_and_english_dimensions_and_index_trend(self):
        path = self.root / "export.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("../index.csv", "日期,未编入索引,已编入索引,展示次数\n"
                             "2026-02-01,9,13,0\n2026-01-04,17,8,0")
            archive.writestr("pages.csv", "Top pages,Clicks,Impressions,Position\n"
                             'https://example.org/,1,"1,234",4\nhttps://example.org/skip,3,100,10')
            archive.writestr("queries.csv", "热门查询字词,点击次数,展示次数,平均排名\n"
                             "第一,1,100,20\n第二,0,300,7\n第三,0,99,9\n第四,0,200,21")
            archive.writestr("Devices.csv", "Device,Clicks,Impressions,Position\nMobile,12,555,8")
        text = self.report(path)
        self.assertEqual(list(self.root.iterdir()), [path])
        self.assertIn("缺少每日效果", text)
        self.assertIn("已编入索引 +5，未编入索引 -8", text)
        self.assertIn("https://example.org/", text)
        self.assertNotIn("skip", text)
        self.assertLess(text.index("第二"), text.index("第一"))
        self.assertNotIn("第三", text)
        self.assertNotIn("第四", text)
        with patch("search_console.LIMIT", 12), self.assertRaises(ValueError):
            read_report([path])

    def test_missing_rank_zero_traffic_and_unusable_inputs(self):
        text = self.report(self.csv("网页,点击次数,展示次数\n/example/,0,0"))
        self.assertIn("无展示", text)
        self.assertIn("缺少排名", text)
        self.assertIn("缺少网页编入索引图表", text)
        for bad in ("Date,Clicks,Impressions\n2026-01-01,2,6\n2026-01-01,2,9",
                    "Date,Clicks,Impressions\n2026-01-01,,12",
                    "Date,Clicks,Impressions\n2026-01-01,1",
                    "foo,bar\n1,2"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                read_report([self.csv(bad)])


if __name__ == "__main__":
    unittest.main()
