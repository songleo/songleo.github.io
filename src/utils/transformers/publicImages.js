import sharp from "sharp";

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
              .then(({ autoOrient }) => {
                props.width = autoOrient.width;
                props.height = autoOrient.height;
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
