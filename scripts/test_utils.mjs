import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { rehypePublicImages } from "../src/utils/transformers/publicImages.js";

const require = createRequire(import.meta.url);
const config = { site: { lang: "zh-cn" }, posts: { scheduledPostMargin: 0 } };

// Supply Astro's virtual config/env modules while executing the real utilities.
function loadUtility(name, globals = {}, cache = new Map()) {
  if (cache.has(name)) return cache.get(name);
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
        esModuleInterop: true,
      },
    }
  );
  const module = { exports: {} };
  const resolve = id => {
    if (id === "@/config") return config;
    if (id.startsWith("./")) return loadUtility(id.slice(2), globals, cache);
    return require(id);
  };
  new Function(
    "require",
    "module",
    "exports",
    ...Object.keys(globals),
    outputText
  )(resolve, module, module.exports, ...Object.values(globals));
  cache.set(name, module.exports);
  return module.exports;
}

test("archive grouping uses publication timezone at month and year boundaries", () => {
  const { getArchiveDate } = loadUtility("getArchiveDate");
  assert.deepEqual(
    getArchiveDate(new Date("2018-03-01T00:05:00+08:00"), "Asia/Shanghai"),
    { year: 2018, month: 3, day: 1 }
  );
  assert.deepEqual(
    getArchiveDate(new Date("2026-01-01T00:05:00+08:00"), "Asia/Shanghai"),
    { year: 2026, month: 1, day: 1 }
  );
  assert.deepEqual(
    getArchiveDate(new Date("2026-01-01T00:05:00+08:00"), "UTC"),
    { year: 2025, month: 12, day: 31 }
  );
  assert.deepEqual(
    getArchiveDate(new Date("2026-03-01T04:00:00Z"), "America/New_York"),
    { year: 2026, month: 2, day: 28 }
  );
});

test("archive grouping is independent of the build machine timezone", () => {
  const { getArchiveDate } = loadUtility("getArchiveDate");
  const previous = process.env.TZ;
  try {
    for (const timezone of ["UTC", "America/Los_Angeles", "Asia/Shanghai"]) {
      process.env.TZ = timezone;
      assert.deepEqual(
        getArchiveDate(new Date("2026-09-01T00:12:05+08:00"), "Asia/Shanghai"),
        { year: 2026, month: 9, day: 1 }
      );
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("tags count each published post once per slug and retain the first label", () => {
  const { getUniqueTags } = loadUtility("getUniqueTags");
  const post = (tags, overrides = {}) => ({
    data: { tags, pubDatetime: new Date("2020-01-01T00:00:00Z"), ...overrides },
  });
  const posts = [
    post(["Python", "学习笔记", "python"]),
    post(["学习笔记", "Astro", "PYTHON"]),
    post(["draft-tag"], { draft: true }),
    post(["future-tag"], { pubDatetime: new Date("2999-01-01T00:00:00Z") }),
  ];
  const original = structuredClone(posts);
  assert.deepEqual(getUniqueTags(posts), [
    { tag: "学习笔记", tagName: "学习笔记", count: 2 },
    { tag: "astro", tagName: "Astro", count: 1 },
    { tag: "python", tagName: "Python", count: 2 },
  ]);
  assert.deepEqual(posts, original);
  assert.deepEqual(getUniqueTags([]), []);
});

function backUrls(storage = new Map()) {
  const location = new URL("https://example.com/blog/posts/article/");
  const sessionStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  return {
    ...loadUtility("backUrl", { window: { location }, sessionStorage }),
    storage,
    sessionStorage,
  };
}

test("return URLs retain pagination, encoded queries and anchors across reloads", () => {
  const env = backUrls();
  env.rememberBackUrl("/blog/tags/python/2/?q=a%26b#results");
  const expected = "https://example.com/blog/tags/python/2/?q=a%26b#results";
  assert.equal(env.readBackUrl(), expected);
  assert.equal(backUrls(env.storage).readBackUrl(), expected);
  env.rememberBackUrl("/blog/posts/3/");
  assert.equal(env.readBackUrl(), "https://example.com/blog/posts/3/");
});

test("return URLs reject external, executable, credentialed and malformed values", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,example",
    "//external.example/path",
    "https://external.example/",
    "https://example.com.evil.test/",
    "http://example.com/",
    "https://user@example.com/",
    "http://[bad/",
    "",
    "  ",
  ]) {
    const env = backUrls(new Map([["backUrl", value]]));
    assert.equal(env.readBackUrl(), null, value);
    env.rememberBackUrl(value);
    assert.equal(env.readBackUrl(), null, value);
  }
  const env = backUrls();
  env.rememberBackUrl("https://example.com//external.example/path");
  assert.equal(new URL(env.readBackUrl()).origin, "https://example.com");
});

test("blocked session storage uses the latest in-memory return URL", () => {
  const env = backUrls();
  env.sessionStorage.getItem = () => {
    throw new Error("Storage blocked");
  };
  env.sessionStorage.setItem = () => {
    throw new Error("Storage blocked");
  };
  assert.equal(env.readBackUrl(), null);
  env.rememberBackUrl("/blog/posts/2/");
  assert.equal(env.readBackUrl(), "https://example.com/blog/posts/2/");
  env.rememberBackUrl("/blog/tags/astro/");
  assert.equal(env.readBackUrl(), "https://example.com/blog/tags/astro/");
});

test("failed storage writes do not restore an older stored return URL", () => {
  const env = backUrls(new Map([["backUrl", "/blog/posts/2/"]]));
  env.sessionStorage.setItem = () => {
    throw new Error("Quota exceeded");
  };
  env.rememberBackUrl("/blog/posts/4/");
  assert.equal(env.readBackUrl(), "https://example.com/blog/posts/4/");
});

test("Markdown images reserve local space and defer later images", async () => {
  const animated = { src: "/images/listary_demo.gif?raw=true" };
  const remote = { src: "https://example.org/image.png" };
  const custom = {
    src: "/images/custom.png",
    width: 30,
    height: 20,
    loading: "eager",
  };
  const images = [animated, remote, custom].map(properties => ({
    tagName: "img",
    properties,
  }));
  await rehypePublicImages()({
    children: [{ tagName: "p", children: images }],
  });
  assert.equal(animated.src, "/images/listary_demo.gif?raw=true");
  assert.equal(animated.width, 600);
  assert.equal(animated.height, 449);
  assert.equal(animated.decoding, "async");
  assert.equal(animated.loading, undefined);
  assert.equal(remote.width, undefined);
  assert.equal(remote.loading, "lazy");
  assert.equal(custom.width, 30);
  assert.equal(custom.height, 20);
  assert.equal(custom.loading, "eager");
});

test("related links rank shared topics, ignore generic matches and skip adjacent posts", () => {
  const { getRelatedPosts } = loadUtility("getRelatedPosts");
  const posts = [
    ["python"], ["shell", "学习笔记"], ["python", "学习笔记"], ["python"],
    ["python", "学习笔记"], ["python"], ["python", "学习笔记"], ["python"],
  ].map((tags, id) => ({ id, data: { tags, title: String(id) } }));
  assert.deepEqual(getRelatedPosts(posts, 4).map(p => p.id), [2, 6, 0]);
  assert.deepEqual(getRelatedPosts(posts, 1), []);
});

function topicPost(id, tags, overrides = {}) {
  return { id, data: { tags, pubDatetime: new Date(id.slice(0, 10)), ...overrides } };
}

test("topics preserve the curated opening order without repeating posts in more", () => {
  const { getTopics } = loadUtility("topics");
  const first = topicPost("2019-09-25-kubernetes-network-1", ["kubernetes"]);
  const second = topicPost("2026-05-14-k8s-network-policy-tips", []);
  const third = topicPost("2021-12-23-argocd-learning-1", ["argocd"]);
  const older = topicPost("2020-01-01-containers", ["docker", "kubernetes"]);
  const newer = topicPost("2022-01-01-clusters", ["kubernetes"]);
  const posts = Object.freeze([third, older, first, newer, second]);
  const topics = getTopics(posts);
  assert.deepEqual(
    topics.map(topic => topic.slug),
    ["cloud-native"]
  );
  assert.deepEqual(topics[0].start, [first, second, third]);
  assert.deepEqual(topics[0].more, [newer, older]);
  assert.equal(topics[0].count, 5);
});

test("topics omit unpublished introductions, unpublished matches and empty topics", () => {
  const { getTopics } = loadUtility("topics");
  const future = { pubDatetime: new Date("2999-01-01") };
  const hidden = [
    topicPost("2026-08-11-my-codex-workflow", ["codex"], { draft: true }),
    topicPost("2026-10-07-codex-complex-software-from-zero", ["chatgpt"], future),
    topicPost("2020-01-01-vllm-draft", ["codex"], { draft: true }),
    topicPost("2020-01-02-vllm-guide", ["codex"], future),
  ];
  assert.deepEqual(getTopics(hidden), []);
  const shared = topicPost("2020-01-01-vllm-guide", ["codex"]);
  const topics = getTopics([...hidden, shared]);
  assert.deepEqual(
    topics.map(topic => topic.slug),
    ["ai-workflows", "ai-infrastructure"]
  );
  for (const topic of topics) {
    assert.deepEqual(topic.start, []);
    assert.deepEqual(topic.more, [shared]);
    assert.equal(topic.count, 1);
  }
});

test("series links are excluded before selecting the top three related posts", () => {
  const { getRelatedPosts } = loadUtility("getRelatedPosts");
  const posts = [
    "series-2",
    "adjacent",
    "series-1",
    "guide",
    "notes",
    "example",
  ].map(id => ({
    id,
    data: {
      title: id,
      tags: id.startsWith("series-") ? ["python", "git"] : ["python"],
    },
  }));
  const series = new Set(["series-1", "series-2"]);
  assert.deepEqual(
    getRelatedPosts(posts, 0).map(post => post.id),
    ["series-1", "guide", "notes"]
  );
  assert.deepEqual(
    getRelatedPosts(posts, 0, series).map(post => post.id),
    ["guide", "notes", "example"]
  );
});

test("large screenshots retain originals for zoom and provide smaller article sources", async () => {
  const properties = {src: "/images/argocd-hostname.png"};
  await rehypePublicImages()({tagName: "img", properties});
  assert.equal(properties.dataOriginal, properties.src);
  assert.match(properties.srcSet, /-768.webp 768w, .*?-1472.webp 1472w/);
});
