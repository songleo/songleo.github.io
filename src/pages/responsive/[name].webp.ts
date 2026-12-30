import { readdir } from "node:fs/promises";
import type { APIRoute } from "astro";
import sharp from "sharp";
import { previewWidths } from "@/utils/transformers/publicImages";

export async function getStaticPaths() {
  const paths = [];
  for (const file of await readdir("public/images")) {
    if (!/^[\w.-]+\.(png|jpe?g)$/i.test(file)) continue;
    const source = `public/images/${file}`;
    const metadata = await sharp(source).metadata();
    for (const width of previewWidths(metadata)) {
      paths.push({
        params: { name: `${file}-${width}` },
        props: { source, width },
      });
    }
  }
  return paths;
}

export const GET: APIRoute = async ({ props }) => {
  const data = await sharp(props.source)
    .autoOrient()
    .resize(props.width)
    .webp({ quality: 86 })
    .toBuffer();
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "image/webp" },
  });
};
