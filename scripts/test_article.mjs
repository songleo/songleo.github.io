import assert from "node:assert/strict";
import test from "node:test";
import { zoomView } from "../src/scripts/lightbox.js";

const size = {
  image: { width: 320, height: 240 },
  frame: { width: 360, height: 600 },
};
const start = { scale: 1, x: 0, y: 0 };
const centre = { x: 0, y: 0, distance: 1 };

test("pinching keeps the focal point under the pointer and clamps to the frame", () => {
  const from = { x: 40, y: 70, distance: 100 };
  const to = { x: 55, y: 70, distance: 200 };
  const view = zoomView(start, from, to, size);
  assert.deepEqual(view, { scale: 2, x: -25, y: 0 });
  assert.deepEqual(zoomView(view, centre, { ...centre, x: -300 }, size), {
    scale: 2,
    x: -140,
    y: 0,
  });
});

test("zoom limits prevent offscreen images and reset pan when zooming out", () => {
  const view = zoomView(start, centre, { x: 500, y: 500, distance: 8 }, size);
  assert.deepEqual(view, { scale: 4, x: 460, y: 180 });
  assert.deepEqual(
    zoomView(view, { ...centre, distance: 8 }, centre, size),
    start
  );
});
