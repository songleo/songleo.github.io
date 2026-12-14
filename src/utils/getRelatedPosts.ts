import type { CollectionEntry } from "astro:content";

type Post = CollectionEntry<"posts">;

// A shared format alone (e.g. two unrelated tutorials) is a weak signal.
const formats = new Set([
  "最佳实践",
  "学习笔记",
  "tips",
  "开发",
  "部署",
  "随笔",
  "工具",
  "故障排查",
]);

/** Use the same filtered, newest-first list as the adjacent post links. */
export function getRelatedPosts(
  posts: Post[],
  index: number,
  seriesIds?: ReadonlySet<string>
) {
  const tags = new Set(posts[index].data.tags);
  return posts
    .flatMap((post, candidate) => {
      // The current article and its immediate neighbours are already linked.
      if (Math.abs(candidate - index) <= 1 || seriesIds?.has(post.id))
        return [];
      const shared = post.data.tags.filter(tag => tags.has(tag));
      if (!shared.some(tag => !formats.has(tag))) return [];
      const score = shared.reduce(
        (sum, tag) => sum + (formats.has(tag) ? 1 : 3),
        0
      );
      return [{ post, score }];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ post: { id, filePath, data } }) => ({
      id,
      filePath,
      title: data.title,
    }));
}
