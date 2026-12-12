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
      empty: "没有结果",
      error: "加载失败",
    },
  });
  const status = new Element();
  env.elements.set("#pagefind-search", form);
  env.elements.set("#search-input", input);
  env.elements.set("#search-status", status);
  env.elements.set(
    "#search-results",
    Object.assign(new Element(), {
      replaceChildren() {},
      childElementCount: 0,
    })
  );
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
  return { ...env, input, status, location, returns, run: () => timer?.() };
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
      return { url: `/posts/${index}/`, meta: { title } };
    },
  }));
  const env = loadSearch(async () => ({ results }));
  const shown = [];
  env.document.createElement = () => ({
    dataset: {},
    append(link) {
      this.link = link;
    },
  });
  env.elements.get("#search-results").append = item =>
    shown.push(item.link.textContent);
  env.input.value = "我的书单";
  env.input.dispatchEvent(new Event("input"));
  await env.run();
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
      }),
    }));
    let position = JSON.stringify({ url: saved, count: 16, index: 10 });
    const env = loadSearch(async () => ({ results }), {
      getItem: () => position,
      removeItem: () => {
        position = null;
      },
    });
    let focused;
    env.document.createElement = () => ({
      dataset: {},
      append(link) {
        this.link = link;
      },
      querySelector() {
        return this.link;
      },
      focus() {
        focused = this.href;
      },
    });
    const list = env.elements.get("#search-results");
    list.children = [];
    list.append = item => {
      list.childElementCount = list.children.push(item);
    };
    await env.run();
    assert.equal(position, null);
    assert.equal(list.childElementCount, saved === url ? 16 : 8);
    assert.equal(focused, saved === url ? "/posts/10/" : undefined);
  }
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
