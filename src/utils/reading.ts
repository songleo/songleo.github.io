import type { CollectionEntry } from "astro:content";

// Estimate prose and examples separately so a long URL or a row of shell
// flags doesn't count as a paragraph. The estimate excludes hands-on work.
export function readingMinutes(markdown: string) {
  let codeLines = 0;
  const prose = markdown
    .replace(
      /^ *(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^ *\1 *$/gm,
      (_, _fence, code: string) => {
        codeLines += code.split("\n").filter(line => line.trim()).length;
        return " ";
      }
    )
    .replace(/<!--[^]*?-->|<[^>\n]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ");
  const characters = prose.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = prose.match(/[a-z0-9]+(?:[-_.'][a-z0-9]+)*/gi)?.length ?? 0;
  return Math.max(
    1,
    Math.ceil(characters / 300 + words / 200 + codeLines / 25)
  );
}

const personal = new Set([
  "读书",
  "随笔",
  "个人成长",
  "生活",
  "职场",
  "羽毛球",
]);
const technical =
  /^(?:[a-z][a-z\d.+/-]*|部署|开发|云原生|数据库|可观测性|工具|安全|网络|运维|自动化|故障排查|测试|存储)$/i;

export function ageNotice(
  { data, body = "" }: Pick<CollectionEntry<"posts">, "data" | "body">,
  now = new Date()
) {
  if (
    data.tags.some(tag => personal.has(tag)) ||
    !data.tags.some(tag => technical.test(tag))
  )
    return null;
  // Flag version-sensitive instructions, not every older article about tech.
  if (
    !/^\s*(?:`{3,}|~{3,})/m.test(body) &&
    !/安装|配置|部署|命令|升级|排查|调试|搭建|迁移|教程|使用指南/.test(
      data.title
    )
  )
    return null;

  const { modDatetime, pubDatetime } = data;
  const updated = modDatetime && modDatetime > pubDatetime;
  const anniversary = new Date(updated ? modDatetime : pubDatetime);
  anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 3);
  if (now < anniversary) return null;
  return updated ? "距上次更新已满 3 年" : "本文发布已满 3 年";
}
