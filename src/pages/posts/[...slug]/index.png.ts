import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import config from "@/config";
import { getPostSlug } from "@/utils/getPostPaths";
import { postFilter } from "@/utils/postFilter";
import { renderPostCard } from "@/utils/renderPostCard";

export async function getStaticPaths() {
  if (!config.features.dynamicOgImage) return [];

  const posts = await getCollection("posts", postFilter);
  return posts
    .filter(({ data }) => !data.ogImage)
    .map(({ data, id, filePath }) => ({
      params: { slug: getPostSlug(id, filePath) },
      props: {
        title: data.title,
        date: new Intl.DateTimeFormat("sv-SE", {
          timeZone: data.timezone ?? config.site.timezone,
        }).format(data.pubDatetime),
      },
    }));
}

export const GET: APIRoute = async ({ props }) => {
  const png = await renderPostCard(props.title, props.date, config.site);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
