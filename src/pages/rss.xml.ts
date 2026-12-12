import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { getSortedPosts } from "@/utils/getSortedPosts";
import { getPostUrl } from "@/utils/getPostPaths";
import config from "@/config";

export async function GET() {
  const posts = await getCollection("posts");
  const sortedPosts = getSortedPosts(posts);
  const latestChange = Math.max(
    ...sortedPosts.map(({ data }) =>
      (data.modDatetime ?? data.pubDatetime).getTime()
    )
  );

  return rss({
    title: config.site.title,
    description: config.site.description,
    site: config.site.url,
    xmlns: { atom: "http://www.w3.org/2005/Atom" },
    customData: [
      `<language>${config.site.lang}</language>`,
      `<atom:link href="${new URL("rss.xml", config.site.url)}" rel="self" type="application/rss+xml" />`,
      sortedPosts.length
        ? `<lastBuildDate>${new Date(latestChange).toUTCString()}</lastBuildDate>`
        : "",
    ].join(""),
    items: sortedPosts.map(({ data, id, filePath }) => ({
      link: getPostUrl(id, filePath, config.site.lang),
      title: data.title,
      description: data.description,
      categories: data.tags,
      pubDate: data.pubDatetime,
      customData: data.modDatetime
        ? `<atom:updated>${data.modDatetime.toISOString()}</atom:updated>`
        : undefined,
    })),
  });
}
