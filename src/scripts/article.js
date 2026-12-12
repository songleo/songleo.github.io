function addHeadingLinks() {
  const headings = Array.from(
    document.querySelectorAll("#article :is(h2, h3, h4, h5, h6)[id]")
  );
  for (const heading of headings) {
    if (heading.querySelector(".heading-link")) continue;
    heading.classList.add("group");
    const link = document.createElement("a");
    link.className =
      "heading-link ms-2 no-underline opacity-75 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100";
    link.href = "#" + encodeURIComponent(heading.id);
    link.setAttribute("aria-label", heading.textContent.trim());

    const span = document.createElement("span");
    span.ariaHidden = "true";
    span.innerText = "#";
    link.appendChild(span);
    heading.appendChild(link);
  }
}

function attachCopyButtons() {
  const copyButtonLabel = "复制";
  const codeBlocks = Array.from(document.querySelectorAll("#article pre"));

  for (const codeBlock of codeBlocks) {
    if (
      !codeBlock.querySelector("code") ||
      codeBlock.querySelector(".copy-code")
    )
      continue;
    const wrapper = document.createElement("div");
    wrapper.style.position = "relative";

    const copyButton = document.createElement("button");
    copyButton.className = `copy-code absolute end-3 top-[var(--file-name-offset,-0.75rem)] rounded bg-muted border border-muted px-2 py-1 text-xs leading-4 text-foreground font-medium`;
    copyButton.type = "button";
    copyButton.textContent = copyButtonLabel;
    copyButton.setAttribute("aria-live", "polite");
    codeBlock.setAttribute("tabindex", "0");
    codeBlock.appendChild(copyButton);

    codeBlock?.parentNode?.insertBefore(wrapper, codeBlock);
    wrapper.appendChild(codeBlock);

    copyButton.addEventListener("click", async () => {
      await copyCode(codeBlock, copyButton);
    });
  }

  async function copyCode(block, button) {
    const code = block.querySelector("code");
    const text = code?.innerText;

    button.disabled = true;
    try {
      await navigator.clipboard.writeText(text ?? "");
      button.textContent = "已复制";
    } catch {
      button.textContent = "复制失败，请手动选择代码";
    } finally {
      setTimeout(() => {
        button.textContent = copyButtonLabel;
        button.disabled = false;
      }, 2000);
    }
  }
}

async function initArticle() {
  const article = document.getElementById("article");
  if (!article) return;

  addHeadingLinks();
  attachCopyButtons();

  if (article.querySelector("img")) {
    const { initLightbox } = await import("./lightbox.js");
    if (article.isConnected) initLightbox(article);
  }
}

// Module scripts run once, even across Astro's client-side navigations.
initArticle();
document.addEventListener("astro:after-swap", initArticle);
