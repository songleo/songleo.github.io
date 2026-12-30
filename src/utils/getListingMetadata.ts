import type { Page } from "astro";
import type { CollectionEntry } from "astro:content";
import { tplStr, useTranslations } from "@/i18n";
import config from "@/config";

export function getListingMetadata(
  page: Page<CollectionEntry<"posts">>,
  locale: string,
  tagName?: string
) {
  const t = useTranslations(locale);
  const label = tagName
    ? `${t.pages.tagTitle} · ${tagName}`
    : t.pages.postsTitle;
  const pageLabel = tplStr(t.pagination.page, { page: page.currentPage });
  const heading = page.lastPage > 1 ? `${label} · ${pageLabel}` : label;
  const titles = page.data.slice(0, 3).map(post => post.data.title);
  const articles = new Intl.ListFormat(locale).format(titles);

  return {
    title: `${heading} | ${config.site.title}`,
    description: `${heading} — ${articles}`,
  };
}
