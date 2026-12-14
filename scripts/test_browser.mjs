import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

class Element extends EventTarget {
  attrs = new Map();
  classes = new Set();
  style = { setProperty: (name, value) => (this.style[name] = value) };
  classList = {
    toggle: (name, enabled) =>
      enabled ? this.classes.add(name) : this.classes.delete(name),
  };
  setAttribute(name, value) {
    this.attrs.set(name, value);
  }
  getAttribute(name) {
    return this.attrs.get(name);
  }
}

function browser() {
  const root = new Element();
  Object.assign(root, { scrollTop: 0, scrollHeight: 1000, clientHeight: 500 });
  const elements = new Map(
    [
      "#btt-btn-container",
      "[data-button='back-to-top']",
      "#progress-indicator",
      "#myBar",
      "#theme-btn",
      "meta[name='theme-color']",
    ].map(selector => [selector, new Element()])
  );
  const document = Object.assign(new EventTarget(), {
    documentElement: root,
    firstElementChild: root,
    body: new Element(),
    querySelector: selector => elements.get(selector) ?? null,
  });
  const scrollCalls = [];
  const window = Object.assign(new EventTarget(), {
    getComputedStyle: () => ({ backgroundColor: "rgb(0, 0, 0)" }),
    scrollTo: options => scrollCalls.push(options),
  });
  let frameId = 0;
  const frames = new Map();
  const values = new Map();
  const context = vm.createContext({
    document,
    window,
    AbortController,
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
    requestAnimationFrame: callback => {
      frames.set(++frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: id => frames.delete(id),
  });
  return {
    context,
    document,
    window,
    root,
    elements,
    frames,
    values,
    scrollCalls,
    flush() {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(callback => callback());
    },
  };
}

function runScript(environment, path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  vm.runInContext(outputText, environment.context);
}

function loadSearch(search, sessionStorage) {
  const env = browser();
  const input = Object.assign(new Element(), { maxLength: 200 });
  const form = Object.assign(new Element(), {
    hidden: true,
    isConnected: true,
    dataset: {
      module: "/pagefind/pagefind.js",
      searching: "正在搜索",
      retry: "重试",
      empty: "没有结果",
      error: "加载失败",
    },
  });
  const status = new Element();
  const year = new Element();
  const tag = new Element();
  env.elements.set("#search-year", year);
  env.elements.set("#search-tag", tag);
  env.elements.set("#pagefind-search", form);
  env.elements.set("#search-input", input);
  env.elements.set("#search-status", status);
  class SearchNode extends Element {
    children = [];
    dataset = {};
    constructor(name) {
      super();
      this.name = name;
    }
    get childElementCount() {
      return this.children.length;
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes) {
      this.children = nodes;
    }
    querySelector() {
      return this.children[0];
    }
    querySelectorAll() {
      return this.children.map(item => item.children[0]);
    }
    focus() {
      env.document.activeElement = this;
    }
  }
  env.document.createElement = name => new SearchNode(name);
  const list = new SearchNode("ul");
  env.elements.set("#search-results", list);
  env.elements.set("#search-more", new Element());
  const returns = [];
  const state = { marker: "preserve-router-state" };
  const location = { href: "https://example.com/search/?sort=date#q=astro" };
  let timer;
  Object.assign(env.window, {
    location,
    setTimeout(callback) {
      timer = callback;
    },
    clearTimeout() {
      timer = undefined;
    },
  });
  Object.assign(env.context, {
    URL,
    URLSearchParams,
    sessionStorage,
    history: {
      state,
      replaceState(nextState, _, url) {
        assert.equal(nextState, state);
        location.href = url;
      },
    },
    exports: {},
    require: id => {
      if (id === "@/utils/backUrl")
        return { rememberBackUrl: url => returns.push(url) };
      if (id === "@/i18n/format")
        return { tplStr: (_, { count }) => String(count) };
      if (id === form.dataset.module) return { search };
      throw new Error(`Unexpected import: ${id}`);
    },
  });
  const page = readFileSync(
    new URL("../src/pages/search.astro", import.meta.url),
    "utf8"
  );
  const source = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  vm.runInContext(outputText, env.context);
  return {
    ...env,
    input,
    year,
    tag,
    list,
    status,
    location,
    returns,
    run: () => timer?.(),
  };
}

test("search restores and clears private fragments without sending terms in the query", async () => {
  const env = loadSearch(async () => ({ results: [] }));
  assert.equal(env.input.value, "astro");
  env.input.value = "容器 网络";
  env.input.dispatchEvent(new Event("input"));
  await env.run();
  const url = new URL(env.location.href);
  assert.equal(url.search, "?sort=date");
  assert.equal(new URLSearchParams(url.hash.slice(1)).get("q"), "容器 网络");
  assert.equal(env.returns.at(-1), url.href);
  assert.equal(env.status.textContent, "没有结果");
  env.input.value = "";
  env.input.dispatchEvent(new Event("input"));
  assert.equal(env.location.href, "https://example.com/search/?sort=date");
  assert.equal(env.returns.at(-1), env.location.href);
  assert.equal(env.status.textContent, "");
});

test("an exact title outranks body results without loading extra fragments", async () => {
  const loaded = [];
  const titles = [
    "年度回顾",
    "我的阅读时间",
    "读书笔记",
    "读书 2",
    "读书 3",
    "读书 4",
    "读书 5",
    "读书 6",
    "我的书单",
  ];
  const results = titles.map((title, index) => ({
    matchedMetaFields: [1, 8].includes(index) ? ["title"] : undefined,
    data: async () => {
      loaded.push(index);
      return { url: `/posts/${index}/`, meta: { title }, excerpt: "" };
    },
  }));
  const env = loadSearch(async () => ({ results }));
  env.input.value = "我的书单";
  env.input.dispatchEvent(new Event("input"));
  await env.run();
  const shown = env.list.children.map(item => item.children[0].textContent);
  assert.deepEqual(shown.slice(0, 3), ["我的书单", "我的阅读时间", "年度回顾"]);
  assert.equal(loaded.length, 8);
});

test("returning to an expanded search restores the selected link only for the same URL", async () => {
  const url = "https://example.com/search/?sort=date#q=astro";
  for (const saved of [url, url + "other"]) {
    const results = Array.from({ length: 20 }, (_, index) => ({
      data: async () => ({
        url: `/posts/${index}/`,
        meta: { title: String(index) },
        excerpt: "",
      }),
    }));
    // A previously missing result may now have moved the selected link.
    let position = JSON.stringify({
      url: saved,
      count: 16,
      index: 9,
      target: "/posts/10/",
    });
    const env = loadSearch(async () => ({ results }), {
      getItem: () => position,
      removeItem: () => {
        position = null;
      },
    });
    await env.run();
    assert.equal(position, null);
    assert.equal(env.list.childElementCount, saved === url ? 16 : 8);
    assert.equal(
      env.document.activeElement?.href,
      saved === url ? "/posts/10/" : undefined
    );
  }
});

test("year and tag filters combine in the fragment, with or without a query", async () => {
  const calls = [];
  const env = loadSearch(async (term, { filters }) => {
    calls.push([term, { ...filters }]);
    return { results: [] };
  });
  env.year.value = "2019";
  env.tag.value = "网络";
  env.tag.dispatchEvent(new Event("change"));
  await env.run();
  assert.deepEqual(calls[0], ["astro", { year: "2019", tag: "网络" }]);
  env.input.value = "";
  env.input.dispatchEvent(new Event("input"));
  await env.run();
  assert.deepEqual(calls[1], [null, { year: "2019", tag: "网络" }]);
  const url = new URL(env.location.href);
  assert.equal(url.search, "?sort=date");
  env.tag.value = env.year.value = "";
  env.window.dispatchEvent(new Event("hashchange"));
  assert.equal(env.year.value, "2019");
  assert.equal(env.tag.value, "网络");
});

test("retry only reloads the failed fragment, preserving slots, focus and safe marks", async () => {
  const loaded = [];
  const results = Array.from({ length: 10 }, (_, index) => ({
    data: async () => {
      loaded.push(index);
      if (index === 0 && loaded.length === 1) throw new Error("offline");
      return {
        url: `/posts/${index}/`,
        meta: { title: index === 2 ? "astro" : String(index) },
        excerpt: "&lt;img&gt;<mark>astro</mark><script>bad</script>",
      };
    },
  }));
  const env = loadSearch(async () => ({ results }));
  await env.run();
  const items = env.list.children;
  assert.equal(items.length, 8);
  assert.equal(items[0].children[0].textContent, "astro");
  const summary = items[0].children[1];
  assert.equal(summary.children[0], "<img>");
  assert.equal(summary.children[1].name, "mark");
  assert.equal(summary.children[1].textContent, "astro");
  assert.equal(summary.children[2], "<script>bad</script>");
  const retry = items[1].children[0];
  assert.equal(retry.name, "button");
  env.elements.get("#search-more").dispatchEvent(new Event("click"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(items.length, 10);
  assert.equal(env.document.activeElement.href, "/posts/8/");
  retry.dispatchEvent(new Event("click"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.document.activeElement.href, "/posts/0/");
  assert.equal(items[1].children[0].href, "/posts/0/");
  assert.deepEqual(loaded, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
});

test("search reports failures and ignores stale responses after clearing or navigation", async () => {
  const env = loadSearch(async () => {
    throw new Error("Index offline");
  });
  await env.run();
  assert.equal(env.status.textContent, "加载失败");
  env.input.dispatchEvent(new Event("input"));
  const pending = env.run();
  env.input.value = "";
  env.input.dispatchEvent(new Event("input"));
  await pending;
  assert.equal(env.status.textContent, "");
  env.input.value = "another";
  env.input.dispatchEvent(new Event("input"));
  env.document.dispatchEvent(new Event("astro:before-swap"));
  assert.equal(env.run(), undefined);
});

test("scroll progress initializes restored positions and clamps edge cases", () => {
  const env = browser();
  env.root.scrollTop = 250;
  runScript(env, "../src/scripts/scroll-progress.ts");
  env.document.dispatchEvent(new Event("astro:page-load"));
  const bar = env.elements.get("#myBar");
  const container = env.elements.get("#btt-btn-container");
  assert.equal(bar.style.width, "50%");
  assert.equal(container.style.visibility, "visible");
  for (const [top, height, expected] of [
    [-10, 1000, "0%"],
    [1000, 1000, "100%"],
    [0, 500, "0%"],
  ]) {
    Object.assign(env.root, { scrollTop: top, scrollHeight: height });
    env.window.dispatchEvent(new Event("resize"));
    env.flush();
    assert.equal(bar.style.width, expected);
  }
  assert.equal(container.style.visibility, "hidden");
});

test("navigation disposes scroll listeners, pending frames and button handlers", () => {
  const env = browser();
  runScript(env, "../src/scripts/scroll-progress.ts");
  for (let navigation = 0; navigation < 4; navigation++) {
    env.document.dispatchEvent(new Event("astro:page-load"));
    env.document.dispatchEvent(new Event("scroll"));
    env.document.dispatchEvent(new Event("scroll"));
    assert.equal(env.frames.size, 1);
    env.elements
      .get("[data-button='back-to-top']")
      .dispatchEvent(new Event("click"));
    assert.equal(env.scrollCalls.length, navigation + 1);
    env.document.dispatchEvent(new Event("astro:before-swap"));
    assert.equal(env.frames.size, 0);
    env.document.dispatchEvent(new Event("scroll"));
    env.window.dispatchEvent(new Event("resize"));
    assert.equal(env.frames.size, 0);
  }
  env.elements.clear();
  env.document.dispatchEvent(new Event("astro:page-load"));
  env.document.dispatchEvent(new Event("scroll"));
  assert.equal(env.frames.size, 0);
  assert.equal(env.scrollCalls.length, 4);
});

test("theme remains usable when reading or writing storage throws", () => {
  const env = browser();
  env.context.localStorage = {
    getItem() {
      throw new Error("Storage blocked");
    },
    setItem() {
      throw new Error("Storage blocked");
    },
  };
  const button = env.elements.get("#theme-btn");
  button.setAttribute("aria-label", "切换明暗主题");
  runScript(env, "../src/scripts/theme.ts");
  assert.equal(env.root.getAttribute("data-theme"), "dark");
  button.dispatchEvent(new Event("click"));
  assert.equal(env.root.getAttribute("data-theme"), "light");
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(button.getAttribute("aria-label"), "切换明暗主题");
  const replacement = new Element();
  env.elements.set("#theme-btn", replacement);
  env.document.dispatchEvent(new Event("astro:after-swap"));
  assert.equal(env.root.getAttribute("data-theme"), "light");
  replacement.dispatchEvent(new Event("click"));
  assert.equal(env.root.getAttribute("data-theme"), "dark");
});

test("inline and interactive theme initialization reject invalid stored values", () => {
  const layout = readFileSync(
    new URL("../src/layouts/Layout.astro", import.meta.url),
    "utf8"
  );
  const inline = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)]
    .map(match => match[1])
    .find(source => source.includes("window.__theme"));
  assert.ok(inline);
  for (const stored of ["light", "dark", "auto", "", null]) {
    const expected = stored === "light" ? "light" : "dark";
    const env = browser();
    env.values.set("theme", stored);
    vm.runInContext(inline, env.context);
    assert.equal(env.root.getAttribute("data-theme"), expected);
    runScript(env, "../src/scripts/theme.ts");
    assert.equal(env.root.getAttribute("data-theme"), expected);
  }
  const env = browser();
  env.context.localStorage = {
    getItem() {
      throw new Error("Storage blocked");
    },
  };
  vm.runInContext(inline, env.context);
  assert.equal(env.root.getAttribute("data-theme"), "dark");
});

test("copy buttons report success and permission failures without unhandled rejections", async () => {
  const source = readFileSync(
    new URL("../src/scripts/article.js", import.meta.url),
    "utf8"
  );
  for (const rejected of [false, true]) {
    const copied = [];
    const timers = [];
    const buttons = [];
    const block = {
      querySelector: selector =>
        selector === "code"
          ? { innerText: "echo hello" }
          : (buttons[0] ?? null),
      setAttribute() {},
      appendChild: button => buttons.push(button),
      parentNode: { insertBefore() {} },
    };
    const context = vm.createContext({
      document: Object.assign(new EventTarget(), {
        getElementById: () => ({ querySelector: () => null }),
        querySelectorAll: selector =>
          selector === "#article pre" ? [block] : [],
        createElement: () => ({
          style: {},
          setAttribute() {},
          appendChild() {},
          addEventListener(name, callback) {
            this[name] = callback;
          },
        }),
      }),
      navigator: {
        clipboard: {
          async writeText(text) {
            if (rejected) throw new Error("Permission denied");
            copied.push(text);
          },
        },
      },
      setTimeout: callback => timers.push(callback),
    });
    vm.runInContext(source, context);
    context.document.dispatchEvent(new Event("astro:after-swap"));
    assert.equal(buttons.length, 1);
    const button = buttons[0];
    await button.click();
    assert.equal(button.disabled, true);
    assert.equal(
      button.textContent,
      rejected ? "复制失败，请手动选择代码" : "已复制"
    );
    assert.deepEqual(copied, rejected ? [] : ["echo hello"]);
    timers.forEach(callback => callback());
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, "复制");
  }
});
