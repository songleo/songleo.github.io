// Pointer coordinates are relative to the centre of the preview. Keep the
// image point under the pinch midpoint fixed while scaling, then clamp panning.
export function zoomView(start, from, to, size) {
  const scale = Math.max(
    1,
    Math.min(4, start.scale * (to.distance / from.distance))
  );
  const offset = (axis, dimension) => {
    const next = to[axis] - (from[axis] - start[axis]) * (scale / start.scale);
    const limit = Math.max(
      0,
      (size.image[dimension] * scale - size.frame[dimension]) / 2
    );
    return Math.max(-limit, Math.min(limit, next)) || 0;
  };
  return { scale, x: offset("x", "width"), y: offset("y", "height") };
}

const centre = { x: 0, y: 0, distance: 1 };

function openPreview(trigger) {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute(
    "aria-label",
    trigger.alt ? `图片预览，${trigger.alt}` : "图片预览"
  );
  dialog.className =
    "fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-white backdrop:bg-black/85 open:flex open:flex-col";

  const frame = document.createElement("div");
  frame.className =
    "flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden select-none";
  const image = document.createElement("img");
  image.src = trigger.dataset.original || trigger.currentSrc || trigger.src;
  image.alt = trigger.alt;
  image.draggable = false;
  image.className = "max-h-full max-w-full cursor-zoom-in object-contain";
  frame.append(image);

  const controls = document.createElement("div");
  controls.className =
    "flex shrink-0 justify-center gap-2 px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]";
  const action = (label, text, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.className =
      "min-h-11 min-w-11 rounded-md bg-black/70 px-2 text-xl text-white hover:bg-black focus-visible:outline-white";
    button.textContent = text;
    button.addEventListener("click", onClick);
    return button;
  };
  const closeButton = action("关闭图片预览", "✕", () => dialog.close());
  closeButton.classList.add("absolute", "end-3", "top-3", "z-10");
  const reset = action("还原图片大小", "1×", () => zoom(1));
  controls.append(
    action("缩小图片", "−", () => zoom(view.scale - 0.5)),
    reset,
    action("放大图片", "+", () => zoom(view.scale + 0.5))
  );
  dialog.append(closeButton, frame, controls);

  let view = { scale: 1, x: 0, y: 0 };
  function move(start, from, to) {
    view = zoomView(start, from, to, {
      frame: { width: frame.clientWidth, height: frame.clientHeight },
      image: { width: image.clientWidth, height: image.clientHeight },
    });
    image.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    image.style.cursor = view.scale > 1 ? "grab" : "zoom-in";
    const label = `${Math.round(view.scale * 10) / 10}×`;
    if (reset.textContent !== label) reset.textContent = label;
  }
  function zoom(scale, point = centre) {
    move(view, point, {
      ...point,
      distance: point.distance * (scale / view.scale),
    });
  }

  dialog.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrows = {
      ArrowLeft: [64, 0],
      ArrowRight: [-64, 0],
      ArrowUp: [0, 64],
      ArrowDown: [0, -64],
    };
    if (event.key === "+" || event.key === "=") zoom(view.scale + 0.5);
    else if (event.key === "-") zoom(view.scale - 0.5);
    else if (event.key === "0") zoom(1);
    else if (Object.hasOwn(arrows, event.key)) {
      const [x, y] = arrows[event.key];
      move(view, centre, { x, y, distance: 1 });
    } else return;
    event.preventDefault();
  });

  const pointers = new Map();
  let start;
  let from;
  let tap;
  let previousTap;
  function position() {
    const [a, b = a] = pointers.values();
    const rect = frame.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX - rect.width) / 2 - rect.left,
      y: (a.clientY + b.clientY - rect.height) / 2 - rect.top,
      distance: Math.max(
        1,
        Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      ),
    };
  }
  frame.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    frame.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
    start = view;
    from = position();
    tap = pointers.size === 1 ? event : null;
    if (!tap) previousTap = null;
  });
  frame.addEventListener("pointermove", event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, event);
    const to = position();
    if (Math.hypot(to.x - from.x, to.y - from.y) > 6) tap = null;
    move(start, from, to);
  });
  function release(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) {
      // Continue panning with the remaining finger without jumping.
      from = position();
      start = view;
    } else if (tap && event.type === "pointerup") {
      if (tap.target === frame) dialog.close();
      else if (
        event.pointerType === "mouse" ||
        (previousTap &&
          event.timeStamp - previousTap.timeStamp < 300 &&
          Math.hypot(
            event.clientX - previousTap.clientX,
            event.clientY - previousTap.clientY
          ) < 32)
      ) {
        zoom(view.scale > 1 ? 1 : 2, from);
        previousTap = null;
      } else previousTap = event;
    }
    tap = null;
  }
  frame.addEventListener("pointerup", release);
  frame.addEventListener("pointercancel", release);
  frame.addEventListener("lostpointercapture", release);

  const resize = () => zoom(view.scale);
  const close = () => dialog.close();
  dialog.addEventListener("close", () => {
    window.removeEventListener("resize", resize);
    document.removeEventListener("astro:before-swap", close);
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  window.addEventListener("resize", resize);
  document.addEventListener("astro:before-swap", close);
  document.body.append(dialog);
  dialog.showModal();
}

export function initLightbox(article) {
  for (const image of article.querySelectorAll("img")) {
    if (image.closest("a, button")) continue;
    image.setAttribute("role", "button");
    image.setAttribute("tabindex", "0");
    image.setAttribute("aria-haspopup", "dialog");
    image.setAttribute(
      "aria-label",
      image.alt ? `放大图片，${image.alt}` : "放大图片"
    );
    image.addEventListener("click", () => openPreview(image));
    image.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openPreview(image);
    });
  }
}
