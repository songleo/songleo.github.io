import type { CollectionEntry } from "astro:content";
import { getSortedPosts } from "./getSortedPosts";

type Post = CollectionEntry<"posts">;

// Each topic starts with an intentional reading order. Leave posts in their
// original locations so feeds, search results and shared URLs stay stable.
type Topic = {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  start: string[];
  include?: string[];
  series: string[];
};

const topics: Topic[] = [
  {
    slug: "ai-workflows",
    title: "AI 工程实践",
    description:
      "从日常工作流到开发和复盘一个项目，看看怎样把需求说清楚，怎样检查 codex 交付的结果。",
    tags: ["chatgpt", "codex", "claude code", "agents", "skills"],
    start: [
      "2026-08-11-my-codex-workflow",
      "2026-10-07-codex-complex-software-from-zero",
      "2026-08-12-chatgpt-codex-collaboration-lessons",
    ],
    include: ["2026-08-07-ai-comment-classification-workflow"],
    series: ["chatgpt-tips", "chatgpt-automation-share"],
  },
  {
    slug: "ai-infrastructure",
    title: "算力与大模型推理",
    description:
      "一张加速卡如何跑起模型？先认识计算与通信，再看集群调度、设备分配和推理并行。",
    tags: ["slurm"],
    include: [
      "2026-05-13-intelligent-computing-platform-tips",
      "2026-10-29-five-models-explained-and-compared",
    ],
    start: [
      "2026-09-15-ai-infra-for-beginners",
      "2026-10-23-ascend-npu-kubernetes",
      "2026-10-28-llm-tp-pp-vllm-ascend-explained",
    ],
    series: [],
  },
  {
    slug: "cloud-native",
    title: "云原生与容器",
    description:
      "沿着一次 pod 通信理解容器网络和访问策略，再用 argocd 把应用部署到多个集群。",
    tags: [
      "kubernetes",
      "docker",
      "云原生",
      "openshift",
      "helm",
      "argocd",
      "flux",
      "cka",
      "kustomize",
    ],
    start: [
      "2019-09-25-kubernetes-network-1",
      "2026-05-14-k8s-network-policy-tips",
      "2021-12-23-argocd-learning-1",
    ],
    series: ["docker-network", "cka-practice"],
  },
  {
    slug: "observability",
    title: "监控与可观测性",
    description:
      "先搭起 prometheus 和 grafana，再处理查询慢、告警过多和日志难以定位的问题。",
    tags: [
      "可观测性",
      "prometheus",
      "grafana",
      "vector",
      "日志",
      "dynatrace",
      "sre",
    ],
    start: [
      "2020-03-17-prometheus-grafana-via-docker",
      "2026-05-15-prometheus-query-tips",
      "2026-05-22-alert-improvement-tips",
    ],
    series: [],
  },
  {
    slug: "programming",
    title: "编程与调试",
    description:
      "写测试、定位内存泄漏、整理提交记录。也可以按语言查找 go、python 和 shell 的常用写法。",
    tags: ["golang", "python", "shell", "c", "测试", "算法", "git", "valgrind"],
    start: [
      "2016-08-13-unit-testing-with-golang",
      "2016-11-07-how-to-check-mem-leak",
      "2019-05-24-squash-commits-into-one-with-git",
    ],
    series: ["python-tricks", "shell-tricks", "golang-tricks"],
  },
  {
    slug: "growth",
    title: "读书与个人成长",
    description:
      "从历年书单到每天的阅读安排，回顾哪些书改变了日常习惯，也记录工作中的经验和选择。",
    tags: ["读书", "个人成长", "职场", "red hat"],
    start: [
      "2016-01-30-my-book-list",
      "2019-01-19-about-my-reading-time",
      "2020-02-29-reading-changes-1",
    ],
    series: ["redhat-thoughts"],
  },
];

function matches(topic: Topic, post: Post) {
  return (
    topic.start.includes(post.id) ||
    topic.include?.includes(post.id) ||
    (topic.slug === "ai-workflows" &&
      post.data.tags.includes("ai") &&
      post.data.tags.includes("工具")) ||
    topic.tags.some(tag => post.data.tags.includes(tag)) ||
    (topic.slug === "ai-infrastructure" &&
      /(?:^|-)(?:llm|vllm|vnpu|npu|ascend|slurm)(?:-|$)/.test(post.id))
  );
}

export const topicsFor = (post: Post) =>
  topics.filter(topic => matches(topic, post));

export function getTopics(posts: Post[]) {
  const published = getSortedPosts(posts);
  const byId = new Map(published.map(post => [post.id, post]));
  return topics
    .map(topic => {
      const start = topic.start.flatMap(id => byId.get(id) ?? []);
      const more = published.filter(
        post => !topic.start.includes(post.id) && matches(topic, post)
      );
      return { ...topic, start, more, count: start.length + more.length };
    })
    .filter(topic => topic.count > 0);
}
