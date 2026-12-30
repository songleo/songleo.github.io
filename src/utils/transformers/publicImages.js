import sharp from "sharp";

// Fit the 736px article column at 1x and 2x. Keep animations untouched.
export function previewWidths({ autoOrient, pages = 1 }) {
  if (pages > 1 || autoOrient.width < 1024) return [];
  return [768, Math.min(1472, autoOrient.width)];
}

// Markdown images in public/ bypass Astro's asset pipeline. Reserve their
// space without changing the source URL, including for GIFs and shared links.
export function rehypePublicImages() {
  return async tree => {
    let firstImage = true;
    const pending = [];

    function visit(node) {
      if (node.tagName === "img" && typeof node.properties?.src === "string") {
        const props = node.properties;
        props.decoding ??= "async";
        if (!firstImage) props.loading ??= "lazy";
        firstImage = false;

        const path = props.src.split(/[?#]/, 1)[0];
        if (
          /^\/images\/[\w.-]+\.(?:png|jpe?g|webp|avif|gif)$/i.test(path) &&
          props.width == null &&
          props.height == null
        ) {
          pending.push(
            sharp(`public${path}`)
              .metadata()
              .then(metadata => {
                const { autoOrient } = metadata;
                props.width = autoOrient.width;
                props.height = autoOrient.height;
                if (props.srcSet || !/\.(png|jpe?g)$/i.test(path)) return;
                const widths = previewWidths(metadata);
                if (!widths.length) return;
                props.srcSet = widths
                  .map(
                    width =>
                      `/responsive/${path.slice("/images/".length)}-${width}.webp ${width}w`
                  )
                  .join(", ");
                props.sizes = "(min-width: 768px) 736px, calc(100vw - 32px)";
                props.dataOriginal = props.src;
              })
          );
        }
      }
      node.children?.forEach(visit);
    }

    visit(tree);
    await Promise.all(pending);
  };
}
