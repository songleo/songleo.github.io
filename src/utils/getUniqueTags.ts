import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";
import { slugifyStr } from "./slugify";
import config from "@/config";

type Tag = {
  tag: string;
  tagName: string;
  count: number;
};

/**
 * Builds a de-duplicated, sorted tag list from posts.
 *
 * - Drafts and scheduled posts are excluded via `postFilter()`
 * - `tag` is the slug used in URLs; `tagName` is the original label for display
 * - Uniqueness is based on the slug (so differently-cased labels collapse)
 */
export function getUniqueTags(posts: CollectionEntry<"posts">[]) {
  const tags = new Map<string, Tag>();
  for (const post of posts.filter(postFilter)) {
    const seen = new Set<string>();
    for (const tagName of post.data.tags) {
      const tag = slugifyStr(tagName);
      if (seen.has(tag)) continue;
      seen.add(tag);
      const existing = tags.get(tag);
      if (existing) existing.count++;
      else tags.set(tag, { tag, tagName, count: 1 });
    }
  }
  return [...tags.values()].sort((tagA, tagB) =>
    tagA.tag.localeCompare(tagB.tag, config.site.lang)
  );
}
