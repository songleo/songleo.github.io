import assert from "node:assert/strict";
import test from "node:test";
import {
  readShelf,
  setupReadingShelf,
  toggleSaved,
  visit,
} from "../src/scripts/readingShelf.js";

const post = n => ({
  path: `/posts/2026-01-01-example-${n}/`,
  title: `文章${n}`,
});
const parse = value => readShelf({ getItem: () => JSON.stringify(value) });

test("reading history is opt-in, bounded and deduplicated by article path", () => {
  let shelf = parse({ enabled: "true", recent: [post(1)] });
  assert.deepEqual(shelf, { saved: [], recent: [], enabled: false });
  assert.equal(visit(shelf, post(2)), shelf);
  shelf = { ...shelf, enabled: true };
  for (let i = 1; i <= 35; i++) shelf = visit(shelf, post(i));
  assert.equal(shelf.recent.length, 30);
  assert.deepEqual(shelf.recent.at(-1), post(6));
  assert.equal(visit(shelf, post(35)), shelf);
  shelf = visit(shelf, { ...post(7), title: "新标题" });
  assert.equal(shelf.recent[0].title, "新标题");
  assert.equal(
    shelf.recent.filter(item => item.path === post(7).path).length,
    1
  );
  assert.deepEqual(parse({ ...shelf, enabled: false }).recent, []);
});

test("manual bookmarks never evict older choices at capacity", () => {
  let shelf = parse({});
  for (let i = 1; i <= 100; i++) shelf = toggleSaved(shelf, post(i));
  assert.equal(toggleSaved(shelf, post(101)), shelf);
  assert.equal(shelf.saved.length, 100);
  assert.deepEqual(shelf.saved.at(-1), post(1));
  shelf = toggleSaved(shelf, post(25));
  assert.equal(shelf.saved.length, 99);
  assert.deepEqual(toggleSaved(shelf, post(101)).saved[0], post(101));
  assert.deepEqual(shelf.recent, []);
});

test("stored data cannot inject links, markup or extra fields", () => {
  const bad = [
    "https://example.com/",
    "//example.com/",
    "javascript:alert(1)",
    "/posts/2024-01-01-eg/../../about/",
    "/posts/2024-01-01-eg%2Fbad/",
    post(1).path + "?private",
    post(1).path + "#private",
  ].map(path => ({ path, title: "bad" }));
  bad.push(
    null,
    "bad",
    { ...post(2), title: "<img src=x>" },
    { ...post(3), title: "a".repeat(999) }
  );
  const items = [...bad, { ...post(4), extra: true }, post(4)];
  assert.deepEqual(parse({ saved: items, recent: items, enabled: true }), {
    saved: [post(4)],
    recent: [post(4)],
    enabled: true,
  });
  assert.deepEqual(readShelf({ getItem: () => "{" }), parse({}));
});

test("Astro page changes bind the new button without writes until a save", t => {
  const controls = { hidden: true };
  const link = { hidden: true };
  const status = {};
  function button(n) {
    return {
      dataset: { savePost: post(n).path, postTitle: post(n).title },
      setAttribute(name, value) {
        this[name] = value;
      },
      querySelector: () => ({}),
    };
  }
  const elements = {
    "[data-save-controls]": controls,
    "[data-shelf-status]": status,
    "[data-shelf-link]": link,
    "[data-save-post]": button(1),
  };
  const document = Object.assign(new EventTarget(), {
    querySelector: key => elements[key],
  });
  let value;
  const localStorage = {
    getItem: () => value,
    setItem: (_, data) => {
      value = data;
    },
    removeItem: () => {
      value = undefined;
    },
  };
  for (const [name, fake] of Object.entries({
    document,
    localStorage,
    window: new EventTarget(),
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      value: fake,
      configurable: true,
    });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  setupReadingShelf();
  assert.equal(value, undefined);
  assert.equal(controls.hidden, false);
  elements["[data-save-post]"].onclick();
  assert.equal(link.hidden, false);
  assert.deepEqual(JSON.parse(value).saved, [post(1)]);

  const second = button(2);
  elements["[data-save-post]"] = second;
  document.dispatchEvent(new Event("astro:after-swap"));
  assert.equal(second["aria-pressed"], "false");
  assert.equal(link.hidden, true);
  localStorage.setItem = () => {
    throw new Error("quota exceeded");
  };
  second.onclick();
  assert.match(status.textContent, /无法保存/);
  assert.equal(second["aria-pressed"], "false");
  assert.deepEqual(JSON.parse(value).saved, [post(1)]);
  localStorage.getItem = () => {
    throw new Error("storage blocked");
  };
  document.dispatchEvent(new Event("astro:after-swap"));
  assert.equal(controls.hidden, true);
});
