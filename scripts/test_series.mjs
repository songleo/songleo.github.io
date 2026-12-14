import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Execute the source with Astro's production flag and a deterministic margin.
function load(name) {
  const source = readFileSync(
    new URL(`../src/utils/${name}.ts`, import.meta.url),
    "utf8"
  );
  const { outputText } = ts.transpileModule(
    source.replaceAll("import.meta.env.DEV", "false"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }
  );
  const exports = {};
  new Function("exports", "require", outputText)(exports, id => {
    if (id === "@/config") return { posts: { scheduledPostMargin: 0 } };
    assert.equal(id, "./postFilter");
    return load("postFilter");
  });
  return exports;
}

const { getSeries } = load("series");
const post = (slug, overrides = {}) => ({
  id: `2020-01-01-${slug}`,
  data: { pubDatetime: new Date("2020-01-01"), ...overrides },
});

test("series follow part numbers, retaining the original posts and input order", () => {
  const first = post("python-tricks-1", {
    pubDatetime: new Date("2022-01-01"),
  });
  const second = post("python-tricks-2");
  const tenth = post("python-tricks-10");
  const input = Object.freeze([tenth, first, second]);
  const [series] = getSeries(input);
  assert.equal(series.slug, "python-tricks");
  assert.deepEqual(series.posts, [first, second, tenth]);
  assert.equal(series.posts[0], first);
});

test("only published parts of curated series are listed", () => {
  const published = post("chatgpt-tips-1");
  const series = getSeries([
    post("read-books-2020"),
    post("shell-tricks-1", { draft: true }),
    post("chatgpt-tips-2", { pubDatetime: new Date("2999-01-01") }),
    post("chatgpt-tips-3-other"),
    post("chatgpt-tips-0"),
    post("other-chatgpt-tips-1"),
    published,
  ]);
  assert.equal(series.length, 1);
  assert.deepEqual(series[0].posts, [published]);
  assert.deepEqual(getSeries([]), []);
});

test("duplicate public part numbers cannot silently change navigation", () => {
  const another = {
    ...post("cka-practice-1"),
    id: "2022-02-02-cka-practice-1",
  };
  assert.throws(
    () => getSeries([post("cka-practice-1"), another]),
    /cka-practice-1/
  );
});
