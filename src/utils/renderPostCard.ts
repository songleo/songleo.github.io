import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import sharp from "sharp";

let fontPath: Promise<string> | undefined;

// Sharp's bundled FreeType needs a decoded font. Register it via Pango's
// fontfile option once per build, without installing anything on the host.
async function prepareFont() {
  const require = createRequire(import.meta.url);
  const { decompress } = require("wawoff2");
  const source =
    require.resolve("@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-700-normal.woff2");
  const directory = resolve(".astro", "og");
  const file = resolve(directory, "NotoSansSC-Bold.ttf");
  await mkdir(directory, { recursive: true });
  await writeFile(file, await decompress(await readFile(source)));
  return file;
}

// Both SVG and Pango parse XML text nodes.
function escapeText(text: string) {
  return text
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function renderPostCard(
  title: string,
  date: string,
  site: { title: string; url: string }
) {
  fontPath ??= prepareFont();
  // Fontsource's Chinese subset uses the family "Noto Sans SC Thin"
  // internally, including for its bold face.
  const family = "Noto Sans SC Thin, Noto Sans SC, sans-serif";
  const text = {
    text: `<span insert_hyphens="false" foreground="#f3f5f9">${escapeText(title)}</span>`,
    fontfile: await fontPath,
    font: `${family} Bold 68`,
    rgba: true,
    width: 685,
    wrap: "word-char" as const,
  };

  // Keep short titles at 68px. Fit longer ones using actual glyph metrics.
  const draw = (height?: number) =>
    sharp({ text: { ...text, height } })
      .raw()
      .toBuffer({ resolveWithObject: true });
  let heading = await draw();
  if (heading.info.height > 275) heading = await draw(275);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#212737"/>
    <g transform="translate(1000 315) rotate(-30)" fill="none" stroke="#52627e" stroke-width="2">
      <path d="M-135 -135H135V135H-135Z M-104 -104H104V104H-104Z M-73 -73H73V73H-73Z"/>
      <path stroke="#ff8130" stroke-width="5" d="M-42 -42H42V42H-42Z"/>
      <path d="M0 42V420M0 -42V-420M42 0H400M-42 0H-135"/>
      <circle cy="-135" r="10" fill="#ff8130" stroke="none"/>
      <circle cx="135" r="10" fill="#ff8130" stroke="none"/>
    </g>
    <g font-family="${family}" font-weight="bold" fill="#ff8130">
      <text x="84" y="115" font-size="48">&gt;_</text>
      <text x="155" y="115" font-size="34" fill="#beccdf">${escapeText(site.title)}</text>
      <text x="84" y="540" font-size="30">${escapeText(new URL(site.url).hostname)}</text>
      <text x="480" y="540" font-size="28" fill="#beccdf">${escapeText(date)}</text>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg))
    .composite([
      {
        input: heading.data,
        raw: heading.info,
        left: 84,
        top: Math.round((630 - heading.info.height) / 2),
      },
    ])
    .png({ compressionLevel: 3 })
    .toBuffer();
}
