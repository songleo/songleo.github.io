const KEY = "leo.reading.v1";
const MAX_SAVED = 100;
const MAX_RECENT = 30;

// Only accept this blog's canonical article paths. Never use a stored string
// as markup, an absolute URL, a query string or a fragment.
function valid(item) {
  return (
    typeof item?.path === "string" &&
    item.path.length <= 256 &&
    /^\/posts\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\/$/.test(item.path) &&
    typeof item.title === "string" &&
    item.title.length <= 256 &&
    item.title.trim() &&
    !/[<>\p{Cc}]/u.test(item.title)
  );
}

function clean(items, limit) {
  const unique = new Map();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!valid(item) || unique.has(item.path)) continue;
      unique.set(item.path, { path: item.path, title: item.title });
      if (unique.size === limit) break;
    }
  }
  return [...unique.values()];
}

export function readShelf(storage) {
  const raw = storage.getItem(KEY);
  let value;
  try {
    if (raw && raw.length <= 256000) value = JSON.parse(raw);
  } catch {
    // A malformed value must never enable recording.
  }
  const enabled = value?.enabled === true;
  return {
    saved: clean(value?.saved, MAX_SAVED),
    enabled,
    recent: enabled ? clean(value.recent, MAX_RECENT) : [],
  };
}

function without(items, path) {
  return items.filter(item => item.path !== path);
}

export function visit(state, item) {
  if (!state.enabled || !valid(item)) return state;
  const [first] = state.recent;
  if (first?.path === item.path && first.title === item.title) return state;
  const recent = [item, ...without(state.recent, item.path)].slice(
    0,
    MAX_RECENT
  );
  return { ...state, recent };
}

export function toggleSaved(state, item) {
  const others = without(state.saved, item.path);
  if (others.length < state.saved.length) return { ...state, saved: others };
  if (!valid(item) || others.length >= MAX_SAVED) return state;
  return { ...state, saved: [item, ...others] };
}

function setup(recordVisit = false) {
  const button = document.querySelector("[data-save-post]");
  const shelf = document.querySelector("details#reading-shelf");
  if (!button && !shelf) return;

  const status = document.querySelector("[data-shelf-status]");
  const checkbox = shelf?.querySelector("[data-history-toggle]");
  const clear = shelf?.querySelector("[data-clear-history]");
  let state;
  try {
    state = readShelf(localStorage);
  } catch {
    if (shelf) {
      status.textContent = "当前浏览器不允许访问本地存储。";
      shelf.querySelector("[data-shelf-controls]").hidden = true;
    }
    if (button) document.querySelector("[data-save-controls]").hidden = true;
    return;
  }

  function commit(next) {
    try {
      if (!next.saved.length && !next.enabled) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      if (checkbox) checkbox.checked = state.enabled;
      status.textContent = "无法保存，请检查浏览器存储设置。";
      return false;
    }
    status.textContent = "";
    state = next;
    render();
    return true;
  }

  function renderList(list, key, empty) {
    list.replaceChildren();
    const items = state[key];
    if (!items.length && empty) {
      const note = document.createElement("li");
      note.className = "text-muted-foreground py-2 text-sm";
      note.textContent = empty;
      list.append(note);
    }
    items.forEach(({ path, title }, index) => {
      const row = shelf
        .querySelector("[data-shelf-row]")
        .content.firstElementChild.cloneNode(true);
      const link = row.querySelector("a");
      link.href = path;
      link.textContent = title;
      const remove = row.querySelector("button");
      remove.setAttribute("aria-label", `移除《${title}》`);
      remove.onclick = () => {
        if (!commit({ ...state, [key]: without(state[key], path) })) return;
        const buttons = list.querySelectorAll("button");
        (
          buttons[index] ??
          buttons[index - 1] ??
          (key === "saved" ? list.previousElementSibling : checkbox)
        ).focus();
      };
      list.append(row);
    });
  }

  function render() {
    if (button) {
      const saved = state.saved.some(
        entry => entry.path === button.dataset.savePost
      );
      button.setAttribute("aria-pressed", String(saved));
      button.title = saved ? "取消收藏" : "收藏到当前浏览器";
      button.querySelector("[data-save-label]").textContent = saved
        ? "已收藏"
        : "收藏";
      document.querySelector("[data-shelf-link]").hidden = !saved;
      document.querySelector("[data-save-controls]").hidden = false;
    }
    if (shelf) {
      checkbox.checked = state.enabled;
      clear.hidden = !state.recent.length;
      renderList(
        shelf.querySelector("[data-saved-list]"),
        "saved",
        "还没有收藏。可在文章日期旁点击收藏。"
      );
      renderList(
        shelf.querySelector("[data-recent-list]"),
        "recent",
        state.enabled ? "还没有阅读记录。" : ""
      );
      shelf.querySelector("[data-shelf-controls]").hidden = false;
    }
  }

  if (button) {
    const item = {
      path: button.dataset.savePost,
      title: button.dataset.postTitle,
    };
    if (!valid(item)) return;
    button.onclick = () => {
      const next = toggleSaved(state, item);
      if (next === state)
        status.textContent = "收藏已满，请先在知识库移除一篇。";
      else commit(next);
    };
    const next = recordVisit ? visit(state, item) : state;
    if (next !== state && commit(next)) return;
  }
  if (shelf) {
    checkbox.onchange = () =>
      commit({ ...state, enabled: checkbox.checked, recent: [] });
    clear.onclick = () => {
      if (commit({ ...state, recent: [] })) checkbox.focus();
    };
    const jump = document.querySelector(
      'a[href="#reading-shelf"][data-shelf-link]'
    );
    if (jump) {
      jump.hidden = false;
      jump.onclick = () => {
        shelf.open = true;
      };
    }
    if (location.hash === "#reading-shelf") shelf.open = true;
  }
  render();
}

export function setupReadingShelf() {
  setup(true);
  document.addEventListener("astro:after-swap", () => setup(true));
  window.addEventListener("pageshow", event => {
    if (event.persisted) setup(true);
  });
  window.addEventListener("storage", event => {
    if (event.key === KEY || event.key === null) setup();
  });
}
