// Smoke-test the production HTML and Pagefind index without contacting the live site.
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import puppeteer from "puppeteer-core";

const dist = await realpath(new URL("../dist", import.meta.url));
assert(existsSync(join(dist, "pagefind/pagefind.js")), "Run pnpm build first");
const executablePath =
  process.env.CHROME_PATH ||
  [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find(existsSync);
assert(executablePath, "Set CHROME_PATH to the installed Chrome or Chromium");

const media = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname
    );
    const file = await realpath(
      join(dist, path, path.endsWith("/") ? "index.html" : "")
    );
    if (!file.startsWith(dist + sep)) throw new Error("Outside dist");
    const data = await readFile(file);
    res.setHeader(
      "Content-Type",
      media[extname(file)] ?? "application/octet-stream"
    );
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

async function checkWidth(page) {
  const [width, viewport] = await page.evaluate(async () => {
    await document.fonts.ready;
    return [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ];
  });
  assert(
    width <= viewport,
    `Horizontal overflow: ${width}px in ${viewport}px viewport`
  );
}

async function visit(page, route) {
  const response = await page.goto(origin + route);
  assert.equal(response.status(), 200, route);
  await checkWidth(page);
}

// Astro swaps in the destination DOM before the transition overlay disappears.
// A click in that interval can hit the overlay instead of the new link.
async function follow(page, selector) {
  await page.waitForSelector(selector, { visible: true });
  await page.waitForFunction(
    () => !document.documentElement.matches(":active-view-transition")
  );
  await page.click(selector);
}

async function menu(page, mobile) {
  await visit(page, "/");
  if (mobile) {
    await page.click("#menu-btn");
    await page.waitForSelector('#menu-btn[aria-expanded="true"]');
    await page.waitForSelector("#menu-items", { visible: true });
    await checkWidth(page);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#menu-items", { hidden: true });
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "menu-btn"
    );
    await page.click("#menu-btn");
  }
  const theme = () =>
    page.evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await page.click("#theme-btn");
  assert.notEqual(await theme(), before);
  await page.click("#theme-btn");
  assert.equal(await theme(), before);
  await page.click('#menu-items a[href="/search/"]');
  await page.waitForSelector("#search-input", { visible: true });
}

async function search(page) {
  await page.type("#search-input", "网络");
  await page.waitForSelector("#search-results > li a");
  await page.select("#search-year", "2019");
  await page.select("#search-tag", "网络");
  const result = '#search-results a[href*="/posts/2019-"]';
  await page.waitForSelector(result, { visible: true });
  await page.waitForSelector("#search-results mark");
  const hash = new URL(page.url()).hash;
  assert.deepEqual(Object.fromEntries(new URLSearchParams(hash.slice(1))), {
    q: "网络",
    year: "2019",
    tag: "网络",
  });
  const links = () =>
    page.$$eval("#search-results a", nodes => nodes.map(a => a.pathname));
  const before = await links();
  assert(before.every(path => path.startsWith("/posts/2019-")));
  await checkWidth(page);
  await page.click(result);
  await page.waitForSelector("#article");
  assert.equal(new URL(page.url()).pathname, before[0]);
  await page.click("#back-button");
  await page.waitForSelector(result, { visible: true });
  assert.equal(new URL(page.url()).hash, hash);
  assert.deepEqual(await links(), before);
  assert.deepEqual(
    await page.$$eval(
      "#pagefind-search input, #pagefind-search select",
      nodes => nodes.map(node => node.value)
    ),
    ["网络", "2019", "网络"]
  );
}

async function article(page) {
  await visit(page, "/posts/2021-12-23-argocd-learning-1/");
  await page.click("main > details > summary");
  await checkWidth(page);
  const link = 'main > details nav a[href^="#"]';
  const hash = await page.$eval(link, a => a.hash);
  await page.click(link);
  await page.waitForFunction(
    expected => {
      const heading = document.getElementById(
        decodeURIComponent(expected.slice(1))
      );
      return (
        location.hash === expected &&
        heading?.getBoundingClientRect().top < innerHeight
      );
    },
    {},
    hash
  );

  // Keep clipboard writes in this isolated page, including in local developer runs.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text) {
          window.copiedText = text;
        },
      },
    });
  });
  await page.click("#article .copy-code");
  await page.waitForFunction(
    () => document.querySelector(".copy-code").textContent === "已复制"
  );
  assert(
    await page.evaluate(
      () =>
        window.copiedText ===
        document.querySelector("#article pre code").textContent
    )
  );

  const image = '#article img[aria-haspopup="dialog"]';
  await page.waitForSelector(image);
  await page.focus(image);
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => document.querySelector("dialog[open] img")?.naturalWidth > 0
  );
  const width = () =>
    page.$eval("dialog img", img => img.getBoundingClientRect().width);
  const original = await width();
  await page.click('dialog [aria-label="放大图片"]');
  assert((await width()) > original, "Zoom should enlarge the preview");
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog", { hidden: true });
  assert(
    await page.evaluate(
      selector => document.activeElement.matches(selector),
      image
    )
  );
  await checkWidth(page);
}

async function reading(page) {
  const route = "/posts/2026-09-15-ai-infra-for-beginners/";
  await visit(page, route);
  const toggle = "[data-save-position]";
  await page.waitForSelector(toggle, { visible: true });
  const key = await page.$eval(toggle, node => node.dataset.savePosition);
  const saved = () => page.evaluate(name => localStorage.getItem(name), key);
  assert.equal(await saved(), null, "Progress must be opt-in");
  await page.click(toggle);
  await page.$eval("#article", node => {
    const { top, height } = node.getBoundingClientRect();
    scrollBy({ top: top + height * 0.45, behavior: "instant" });
  });
  await page.waitForFunction(
    name => Number(localStorage.getItem(name)) > 40,
    {},
    key
  );
  await visit(page, "/");
  await visit(page, route);
  await page.waitForSelector("[data-resume]", { visible: true });
  await page.click("[data-resume]");
  const position = await page.$eval("#article", node => {
    const { top, height } = node.getBoundingClientRect();
    return -top / height;
  });
  assert(Math.abs(position - 0.45) < 0.05, "Resume near the saved position");
  await page.click(toggle);
  assert.equal(await saved(), null, "Clearing progress removes the key");
}

async function discover(page, mobile) {
  await visit(page, "/");
  await page.waitForSelector('#featured a[href^="/posts/"]', { visible: true });
  if (mobile) await page.click("#menu-btn");
  await page.click('#menu-items a[href="/topics/"]');
  const topic = mobile
    ? 'main a[href="/topics/ai-workflows/"]'
    : 'main a[href="/topics/cloud-native/"]';
  await page.waitForSelector(topic, { visible: true });
  await follow(page, topic);
  await page.waitForSelector('section[aria-labelledby="start"] ol');
  const parent = 'body > nav a[href="/topics/"]';
  assert.equal(await page.$eval(parent, a => a.textContent.trim()), "知识库");
  assert.equal(await page.$$eval("main ol li", nodes => nodes.length), 3);
  await checkWidth(page);
  await follow(page, parent);
  const series = 'main a[href="/series/python-tricks/"]';
  await page.waitForSelector(series, { visible: true });
  assert.equal(new URL(page.url()).pathname, "/topics/");
  await checkWidth(page);
  await follow(page, series);
  const first = "/posts/2018-01-25-python-tricks-1/";
  const link = `main ol a[href="${first}"]`;
  await page.waitForSelector(link, { visible: true });
  assert.equal(new URL(page.url()).pathname, "/series/python-tricks/");
  await checkWidth(page);
  await follow(page, link);
  await page.waitForSelector("[data-age-notice]", { visible: true });
  assert.equal(new URL(page.url()).pathname, first);
  await page.waitForSelector('[data-series-nav] a[rel="next"]', {
    visible: true,
  });
  const next = await page.$eval('[data-series-nav] a[rel="next"]', a => a.href);
  assert.equal(await page.$eval('main > div:last-child a', a => a.href), next);
  await follow(page, "[data-series-nav] summary");
  await page.waitForSelector(
    '[data-series-nav] li:first-child [aria-current="page"]',
    { visible: true }
  );
  await checkWidth(page);
}

async function shelf(page) {
  // Save the article reached through the series, then follow its shelf link.
  const path = new URL(page.url()).pathname;
  const saved = `#reading-shelf[open] [data-saved-list] a[href="${path}"]`;
  const recent = `[data-recent-list] a[href="${path}"]`;
  const history = "[data-history-toggle]";
  await page.click('[data-save-post][aria-pressed="false"]');
  await page.waitForSelector('[data-save-post][aria-pressed="true"]');
  await follow(page, "[data-shelf-link]");
  await page.waitForSelector(saved, { visible: true });
  assert.equal(page.url(), origin + "/topics/#reading-shelf");
  assert.equal(await page.$eval(history, box => box.checked), false);
  assert.equal(await page.$("[data-recent-list] a"), null);
  await checkWidth(page);

  await follow(page, history);
  await follow(page, saved);
  await page.waitForSelector('[data-save-post][aria-pressed="true"]');
  await follow(page, "[data-shelf-link]");
  await page.waitForSelector(recent, { visible: true });
  await follow(page, history);
  await page.reload();
  await page.waitForSelector(saved, { visible: true });
  assert.equal(await page.$eval(history, box => box.checked), false);
  assert.equal(await page.$("[data-recent-list] a"), null);
  await page.click("[data-saved-list] button");
  assert.equal(await page.$("[data-saved-list] a"), null);
}

async function run(browser, width) {
  const mobile = width < 640;
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.setViewport({
    width,
    height: 844,
    isMobile: mobile,
    hasTouch: mobile,
  });
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on("request", req => {
    const url = new URL(req.url());
    if (url.origin === origin || url.protocol === "data:")
      return req.continue();
    return req.abort();
  });
  if (mobile) {
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw new DOMException("Storage disabled", "SecurityError");
        },
      });
    });
  }
  for (const step of [article, menu, search, reading, discover, shelf]) {
    try {
      await step(page, mobile);
      assert.deepEqual(errors, [], "Unexpected page errors");
      process.stdout.write(`OK ${width}px ${step.name}\n`);
    } catch (cause) {
      throw new Error(
        `${width}px ${step.name} failed at ${page.url()} ${errors.join(", ")}`,
        { cause }
      );
    }
  }
  await page.close();
}

let browser;
try {
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    pipe: true,
    args: [
      "--disable-dev-shm-usage",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  for (const width of [1280, 375]) await run(browser, width);
} finally {
  await browser?.close();
  server.close();
}
