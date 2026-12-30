import assert from "node:assert/strict";
import test from "node:test";
import { ageNotice, readingMinutes } from "../src/utils/reading.ts";
import { savedPercent } from "../src/utils/readingPosition.ts";

test("estimate Chinese prose, words and fenced examples without counting links", () => {
  assert.equal(readingMinutes(""), 1);
  assert.equal(readingMinutes("文".repeat(301)), 2);
  assert.equal(readingMinutes("word ".repeat(401)), 3);
  assert.equal(
    readingMinutes("[链接](https://example.org/" + "a/".repeat(300) + ")"),
    1
  );
  assert.equal(readingMinutes("~~~py\n" + "x = 1\n".repeat(26) + "~~~"), 2);
  assert.equal(readingMinutes("文".repeat(150) + "word ".repeat(100)), 1);
});

const post = {
  body: "```python\nprint(1)\n```",
  data: {
    title: "python 技巧分享",
    pubDatetime: new Date("2020-03-01T12:00:00+08:00"),
    tags: ["python", "开发"],
  },
};

test("age notice uses the later of publication or revision at three years", () => {
  const now = new Date("2023-03-01T12:00:00+08:00");
  assert.equal(ageNotice(post, new Date(+now - 1)), null);
  assert.match(ageNotice(post, now), /发布/);
  const revised = {
    ...post,
    data: { ...post.data, modDatetime: new Date("2022-03-01") },
  };
  assert.equal(ageNotice(revised, now), null);
  assert.match(ageNotice(revised, new Date("2025-03-01")), /更新/);
  assert.equal(post.data.pubDatetime.toISOString(), "2020-03-01T04:00:00.000Z");
});

test("old essays and conceptual articles do not get version notices", () => {
  const now = new Date("2026-12-14");
  assert.equal(
    ageNotice({ ...post, data: { ...post.data, tags: ["随笔", "开发"] } }, now),
    null
  );
  assert.equal(ageNotice({ ...post, body: "关于编程的感想" }, now), null);
  assert.ok(
    ageNotice(
      { body: "打开设置", data: { ...post.data, title: "配置 python" } },
      now
    )
  );
});

test("only valid reading percentages enable an existing opt-in", () => {
  for (const value of [null, "", " ", "1e1", "-1", "101", "2.5", "junk"]) {
    assert.equal(savedPercent(value), null);
  }
  assert.equal(savedPercent("0"), 0);
  assert.equal(savedPercent("42"), 42);
});
