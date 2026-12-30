// A key exists only after a reader opts in for this article. Zero means
// enabled with no saved position. Never store titles, queries or fragments.
export function savedPercent(value: string | null) {
  return value !== null && /^(?:0|[1-9]\d?)$/.test(value)
    ? Number(value)
    : null;
}

export function setupReadingPosition() {
  const article = document.getElementById("article");
  const toggle = document.querySelector<HTMLButtonElement>(
    "[data-save-position]"
  );
  const resume = document.querySelector<HTMLButtonElement>("[data-resume]");
  const key = toggle?.dataset.savePosition;
  if (!article || !toggle || !resume || !key) return;

  let progress: number | null;
  try {
    progress = savedPercent(localStorage.getItem(key));
  } catch {
    return;
  }
  const updateControls = () => {
    toggle.hidden = false;
    toggle.textContent = progress !== null ? "清除进度" : "记住进度";
    toggle.title =
      progress !== null
        ? "删除本篇的阅读进度并停止记录"
        : "仅在当前浏览器记住本篇阅读进度";
    resume.hidden = !progress;
    if (progress) resume.textContent = `续读 ${progress}%`;
  };
  updateControls();

  const controller = new AbortController();
  const { signal } = controller;
  let timer: number | undefined;
  // Opening a shared heading must not replace an existing position with an
  // automatic anchor jump. Resume tracking when the reader starts scrolling.
  let anchored = Boolean(location.hash);
  window.addEventListener(
    "hashchange",
    () => {
      anchored = Boolean(location.hash);
    },
    { signal }
  );
  const continueReading = () => {
    anchored = false;
  };
  for (const event of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    window.addEventListener(event, continueReading, { passive: true, signal });
  }
  window.addEventListener(
    "storage",
    event => {
      if (event.key !== key && event.key !== null) return;
      window.clearTimeout(timer);
      timer = undefined;
      progress = savedPercent(event.newValue);
      updateControls();
    },
    { signal }
  );

  const write = (value: number | null) => {
    if (progress === value) return;
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch {
      controller.abort();
      toggle.textContent = "存储不可用";
      toggle.disabled = true;
      return;
    }
    progress = value;
    updateControls();
  };

  toggle.addEventListener(
    "click",
    () => {
      window.clearTimeout(timer);
      timer = undefined;
      write(progress === null ? 0 : null);
    },
    { signal }
  );

  resume.addEventListener(
    "click",
    () => {
      if (!progress) return;
      anchored = false;
      const rect = article.getBoundingClientRect();
      window.scrollBy({
        top: rect.top + (progress * rect.height) / 100,
        behavior: "instant",
      });
      article.tabIndex = -1;
      article.focus({ preventScroll: true });
    },
    { signal }
  );

  const save = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (progress === null || signal.aborted || anchored) return;
    const rect = article.getBoundingClientRect();
    if (!rect.height || rect.top >= 0) return;
    const percent = Math.round((-100 * rect.top) / rect.height);
    if (rect.bottom <= window.innerHeight) write(null);
    else if (percent >= 1 && percent < 100) write(percent);
  };

  // Flush pending scrolls on tab suspension or client-side navigation. A
  // visit without scrolling should never overwrite a saved position.
  const flush = () => {
    if (timer !== undefined) save();
  };
  document.addEventListener(
    "scroll",
    () => {
      if (progress === null) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 350);
    },
    { passive: true, signal }
  );
  window.addEventListener("pagehide", flush, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) flush();
    },
    { signal }
  );
  document.addEventListener(
    "astro:before-swap",
    () => {
      flush();
      controller.abort();
    },
    { signal }
  );
}
