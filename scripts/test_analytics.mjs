import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const read = file => readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
const inline = read("components/Analytics.astro").match(/<script [^>]*>([\s\S]*?)<\/script>/)[1];
const home = "https://example.com";

function browser(referrer, origin = home) {
  const scripts = [];
  const handlers = new Map();
  const context = {
    URL,
    productionHost: new URL(home).hostname,
    location: new URL("/posts/?q=private#private", origin),
    document: {
      referrer,
      createElement: () => ({}),
      head: { append: tag => scripts.push(tag) },
      addEventListener: (name, fn) => handlers.set(name, fn),
    },
    window: {},
  };
  const start = () => vm.runInNewContext(inline, context);
  start();
  return { context, start, scripts, handlers };
}

test("only the production host loads analytics, once across Astro navigations", () => {
  const preview = browser("", "http://localhost:4321");
  assert.equal(preview.scripts.length, 0);
  assert.equal(preview.context.window.gtag, undefined);
  const { context, scripts, start } = browser("");
  start();
  assert.equal(scripts.length, 1);
  assert.deepEqual(Array.from(context.window.dataLayer, event => event[0]), ["js", "set", "config"]);
});

test("GA page context omits private query strings, fragments and offsite paths", () => {
  const { context, handlers } = browser("https://ref.example.org/account?q=private#private");
  const calls = context.window.dataLayer;
  assert.equal(calls[1][1].page_location, home + "/posts/");
  assert.equal(calls[1][1].page_referrer, "https://ref.example.org");
  handlers.get("astro:before-swap")({
    from: context.location,
    to: new URL("/tags/?q=private#private",home),
  });
  assert.equal(calls.at(-1)[1].page_location, home + "/tags/");
  assert.equal(calls.at(-1)[1].page_referrer, home + "/posts/");
  assert.doesNotMatch(JSON.stringify(calls), /private/);
  for (const input of ["", "bad url", "file:///home/private"]) {
    assert.equal(browser(input).context.window.dataLayer[1][1].page_referrer, "");
  }
});

test("vitals stay attributed to the initial document and only CLS is scaled", () => {
  const { context } = browser("");
  const vitals = {};
  const { outputText } = ts.transpileModule(read("scripts/vitals.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(outputText, {
    ...context,
    exports: {},
    require: name => {
      assert.equal(name, "web-vitals");
      return Object.fromEntries(["CLS", "INP", "LCP"].map(key => ["on" + key, fn => {vitals[key] = fn;}]));
    },
  });
  context.location.pathname = "/tags/";
  for (const [name, value, expected] of [["CLS", 0.123, 123], ["INP", 52.4, 52], ["LCP", 1100.8, 1101]]) {
    vitals[name]({ name, value, delta:value/2, id:"sample",rating:"good" });
    const [mode, key, detail] = Array.from(context.window.dataLayer.at(-1));
    assert.equal(mode, "event");
    assert.equal(key, name);
    assert.equal(detail.page_location, home + "/posts/");
    assert.equal(detail.metric_value, expected);
    assert.equal(detail.value, Math.round(value/2 * (name === "CLS" ? 1000 : 1)));
  }
});
