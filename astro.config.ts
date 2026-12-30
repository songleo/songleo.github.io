import { readFile } from "node:fs/promises";
import { defineConfig, envField, svgoOptimizer } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import rehypeCallouts from "rehype-callouts";
import {
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from "@shikijs/transformers";
import { transformerFileName } from "./src/utils/transformers/fileName";
import { rehypePublicImages } from "./src/utils/transformers/publicImages";
import legacyPosts from "./src/utils/legacyPosts.json";
import config from "./astro-paper.config";

const legacyPaths = new Set(Object.values(legacyPosts).flat());
let outputDirectory: URL;

export default defineConfig({
  site: config.site.url,
  integrations: [
    mdx(),
    {
      name: "sitemap-output-directory",
      hooks: {
        "astro:build:generated": ({ dir }) => {
          outputDirectory = dir;
        },
      },
    },
    sitemap({
      // Use the dates emitted by PostLayout. Rebuilding the site is not an
      // editorial change, and listing pages have no reliable update date.
      async serialize(item) {
        const path = new URL(item.url).pathname;
        if (!/^\/posts\/.+\/$/.test(path)) return item;
        const file = new URL(`.${path}index.html`, outputDirectory);
        const html = await readFile(file, "utf8");
        const head = html.split("</head>", 1)[0];
        const lastmod =
          head.match(
            /property="article:modified_time"\s+content="([^"]+)"/
          )?.[1] ??
          head.match(
            /property="article:published_time"\s+content="([^"]+)"/
          )?.[1];
        return { ...item, lastmod };
      },
      filter(page) {
        const path = new URL(page).pathname.replace(/\/$/, "");
        // Legacy Jekyll URLs render noindex HTML redirects on GitHub Pages.
        if (/^\/\d{4}\/\d{2}\/\d{2}\//.test(path)) return false;
        if (legacyPaths.has(`${path}/`)) return false;
        if (path === "/search" || path === "/404" || path === "/404.html")
          return false;
        return path !== "/archives" || config.features?.showArchives !== false;
      },
    }),
  ],
  i18n: {
    locales: ["zh-cn"],
    defaultLocale: "zh-cn",
    routing: {
      prefixDefaultLocale: false,
    },
  },
  markdown: {
    processor: unified({
      remarkPlugins: [
        remarkToc,
        [remarkCollapse, { test: "Table of contents" }],
      ],
      rehypePlugins: [rehypeCallouts, rehypePublicImages],
    }),
    shikiConfig: {
      themes: { light: "min-light", dark: "night-owl" },
      defaultColor: false,
      wrap: false,
      transformers: [
        transformerFileName({ style: "v2", hideDot: false }),
        transformerNotationHighlight(),
        transformerNotationWordHighlight(),
        transformerNotationDiff({ matchAlgorithm: "v3" }),
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  env: {
    schema: {
      PUBLIC_GOOGLE_SITE_VERIFICATION: envField.string({
        access: "public",
        context: "client",
        optional: true,
      }),
    },
  },
  experimental: {
    svgOptimizer: svgoOptimizer(),
  },
});
