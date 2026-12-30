"""在本地分析同一站点的 Search Console 导出文件，结果仅输出到终端。

python -B scripts/search_console.py ~/Downloads/performance.zip ~/Downloads/indexing.zip
python -B scripts/search_console.py ~/Downloads/{Dates,Pages,Queries}.csv
"""

import argparse
import csv
import io
import math
import zipfile
from datetime import date, timedelta
from pathlib import Path

LIMIT = 16 * 1024 * 1024
HEADERS = {
    "date": ("date", "日期"),
    "page": ("top pages", "page", "pages", "热门网页", "热门页面", "网页", "页面"),
    "query": ("top queries", "query", "queries", "热门查询", "热门查询字词", "查询字词", "查询"),
    "clicks": ("clicks", "点击次数", "点击量"),
    "impressions": ("impressions", "展示次数", "曝光次数", "展示量"),
    "position": ("position", "average position", "排名", "平均排名"),
    "indexed": ("indexed", "已编入索引", "已将其编入索引", "有效"),
    "excluded": ("not indexed", "未编入索引", "未将其编入索引", "未被编入索引"),
}
FIELDS = {alias: name for name, aliases in HEADERS.items() for alias in aliases}


def csv_files(paths):
    for path in paths:
        if path.suffix.lower() == ".zip":
            with zipfile.ZipFile(path) as archive:
                remaining = LIMIT
                for item in archive.infolist():
                    if not item.filename.lower().endswith(".csv"):
                        continue
                    remaining -= item.file_size
                    if remaining < 0:
                        raise ValueError("每份 ZIP 内的 CSV 总大小不得超过 16 MiB")
                    yield archive.read(item)
        elif path.suffix.lower() == ".csv" and path.stat().st_size <= LIMIT:
            yield path.read_bytes()
        else:
            raise ValueError("请提供 ZIP 或不超过 16 MiB 的 CSV 文件")


def count(value):
    result = int(value.replace(",", ""))
    if result < 0:
        raise ValueError("计数不能为负数")
    return result


def read_report(paths):
    tables = {"date": {}, "page": {}, "query": {}, "index": {}}
    for data in csv_files(paths):
        reader = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""))
        names = [FIELDS.get(cell.strip().lower()) for cell in next(reader, [])]
        if {"date", "indexed", "excluded"}.issubset(names):
            kind = "index"
        elif {"clicks", "impressions"}.issubset(names):
            kind = next((x for x in ("date", "page", "query") if x in names), None)
            if kind is None:
                continue
        else:
            continue
        for row in reader:
            if not row:
                continue
            values = dict(zip(names, row, strict=True))
            if kind in ("index", "date"):
                key = date.fromisoformat(values["date"].strip().replace("/", "-"))
            else:
                key = values[kind].strip()
            if kind == "index":
                metrics = count(values["indexed"]), count(values["excluded"])
            else:
                position = values.get("position", "").strip()
                rank = None if position in ("", "-", "—") else float(position)
                if rank is not None and (rank < 0 or not math.isfinite(rank)):
                    raise ValueError("排名无效")
                metrics = count(values["clicks"]), count(values["impressions"]), rank
            if not key or tables[kind].setdefault(key, metrics) != metrics:
                raise ValueError("维度为空或数据有冲突，请使用同一站点、同一筛选条件的一份导出")
    if not any(tables.values()):
        raise ValueError("没有识别到效果或编入索引数据，请检查 CSV 表头和日期范围")
    return tables


def totals(rows):
    clicks = sum(row[0] for row in rows)
    impressions = sum(row[1] for row in rows)
    ctr = f"{clicks / impressions:.2%}" if impressions else "无展示"
    result = f"点击 {clicks:,}，展示 {impressions:,}，点击率 {ctr}"
    if impressions and all(rank is not None or not views for _, views, rank in rows):
        position = sum(views * (rank or 0) for _, views, rank in rows) / impressions
        result += f"，平均排名 {position:.2f}"
    return result


def summarize(tables):
    daily = tables["date"]
    if daily:
        end = max(daily)
        print(f"效果（{min(daily)} 至 {end}，共 {len(daily)} 天）", totals(daily.values()))
        dates = [end - timedelta(days=i) for i in range(56)]
        if all(day in daily for day in dates):
            for label, period in (("近 28 天", dates[:28]), ("前 28 天", dates[28:])):
                print(f"{label}（{period[-1]} 至 {period[0]}）", totals([daily[d] for d in period]))
        else:
            print("缺少连续 56 天的效果数据，无法比较两个 28 天周期。")
    else:
        print("缺少每日效果数据，无法计算全站流量和 28 天对比。")

    for key, label in (("page", "页面"), ("query", "查询词")):
        rows = tables[key]
        if not rows:
            continue
        print(f"{label}（导出区间内的 {len(rows)} 行，非全站总计）", totals(rows.values()))
        if not any(rank is not None for _, _, rank in rows.values()):
            print("缺少排名数据，无法筛选。")
            continue
        print(f"潜力{label}（展示 ≥100、平均排名 4–20、点击率 <3%，按展示取前 10）")
        candidates = [
            name for name, (clicks, views, rank) in rows.items()
            if views >= 100 and rank is not None and 4 <= rank <= 20 and clicks / views < .03
        ]
        if not candidates:
            print("无符合条件的记录。")
        for name in sorted(candidates, key=lambda name: -rows[name][1])[:10]:
            print(repr(name), totals([rows[name]]))

    index = tables["index"]
    if not index:
        print("缺少网页编入索引图表，无法判断索引趋势。")
        return
    last = max(index)
    before = last - timedelta(days=28)
    first = before if before in index else min(index)
    print(f"索引（{last}）已编入索引 {index[last][0]}，未编入索引 {index[last][1]}")
    if first != last:
        print(f"较 {first} 已编入索引 {index[last][0] - index[first][0]:+}，"
              f"未编入索引 {index[last][1] - index[first][1]:+}")
    else:
        print("仅有一天的索引数据，无法判断趋势。")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("files", nargs="+", type=Path, help="本地 CSV 或 ZIP 文件")
    args = parser.parse_args()
    try:
        summarize(read_report(args.files))
    except (ValueError, OSError, csv.Error, zipfile.BadZipFile, RuntimeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
