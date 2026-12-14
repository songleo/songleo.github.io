import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";

type Post = CollectionEntry<"posts">;

export type Series = {
  slug: string;
  title: string;
  description: string;
  posts: Post[];
};

// Only curated series use the final number as a reading order. Other
// numbered filenames include annual reading lists and software versions.
const catalogue = [
  {
    slug: "chatgpt-tips",
    title: "chatgpt 小贴士",
    description:
      "从写提示词、拆分任务到用 codex 调试和验收，记录日常工作里用得上的小技巧。",
  },
  {
    slug: "chatgpt-automation-share",
    title: "chatgpt 定时任务分享",
    description:
      "看看我怎样安排每日学习、每周技术简报和工作复盘，哪些事情值得定时提醒。",
  },
  {
    slug: "cka-practice",
    title: "cka 练习",
    description:
      "通过 kubernetes 操作题练习集群维护、工作负载、网络、存储和故障排查。",
  },
  {
    slug: "python-tricks",
    title: "python 技巧分享",
    description:
      "从列表、字典和字符串的常见用法，到异常处理、单元测试和命令行工具。",
  },
  {
    slug: "shell-tricks",
    title: "shell 技巧分享",
    description:
      "用实际命令练习查找文件、处理文本、重定向输出和调试 bash 脚本。",
  },
  {
    slug: "golang-tricks",
    title: "go 技巧分享",
    description:
      "用小例子了解 go 的开发工具、并发读写、结构体输出和字符串拼接。",
  },
  {
    slug: "docker-network",
    title: "容器网络",
    description:
      "从 docker 的网络模式和单机网桥开始，逐步了解不同宿主机上的容器如何通信。",
  },
  {
    slug: "redhat-thoughts",
    title: "red hat 随笔",
    description:
      "记录在 red hat 工作时的见闻，聊聊远程协作、知识分享和个人成长。",
  },
];

export function getSeries(posts: Post[]): Series[] {
  const groups = new Map<string, Map<number, Post>>();
  for (const post of posts) {
    const match = post.id.match(/(?:^|\/)\d{4}-\d{2}-\d{2}-(.+)-([1-9]\d*)$/);
    if (!match || !postFilter(post)) continue;
    const [, slug, sequence] = match;
    if (!catalogue.some(series => series.slug === slug)) continue;

    const group = groups.get(slug) ?? new Map<number, Post>();
    const number = Number(sequence);
    if (group.has(number)) {
      throw new Error(`Duplicate series number: ${slug}-${number}`);
    }
    group.set(number, post);
    groups.set(slug, group);
  }

  return catalogue.flatMap(series => {
    const group = groups.get(series.slug);
    if (!group?.size) return [];
    return [
      {
        ...series,
        posts: [...group].sort(([a], [b]) => a - b).map(([, post]) => post),
      },
    ];
  });
}
