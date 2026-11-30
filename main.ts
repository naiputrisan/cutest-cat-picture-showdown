// Cutest Cat Picture Showdown — one AI-generated picture of a cat.
// main.ts (Node 22, stdlib only, deterministic) writes /output/entry.png:
// a 1024x1024 PNG of a ginger kitten peeking out of a cardboard box,
// mid-yawn, paws draped over the edge, yarn ball beside it.
// The whole picture is drawn procedurally with a tiny rasterizer + a
// hand-rolled PNG encoder. No network, no clock, no randomness beyond
// a fixed-seed PRNG, so two runs are byte-identical.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const OUT = process.env.OUT_DIR ? `${process.env.OUT_DIR}/entry.png` : "/output/entry.png";

type RGBA = [number, number, number, number];

const buf = Buffer.alloc(W * H * 4);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261130);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// Alpha-blend one pixel over the buffer.
function px(x: number, y: number, c: RGBA): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const o = (iy * W + ix) * 4;
  const a = c[3] / 255;
  buf[o] = Math.round(c[0] * a + buf[o] * (1 - a));
  buf[o + 1] = Math.round(c[1] * a + buf[o + 1] * (1 - a));
  buf[o + 2] = Math.round(c[2] * a + buf[o + 2] * (1 - a));
  buf[o + 3] = 255;
}

function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGBA): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++) px(x, y, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    const dx = Math.sqrt(Math.max(0, 1 - dy * dy)) * rx;
    for (let x = Math.max(x0, Math.floor(cx - dx)); x <= Math.min(x1, Math.ceil(cx + dx)); x++) px(x, y, c);
  }
}

function circle(cx: number, cy: number, r: number, c: RGBA): void {
  fillEllipse(cx, cy, r, r, c);
}

// Scanline polygon fill.
function fillPoly(points: Array<[number, number]>, c: RGBA): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.max(0, Math.floor(xs[i])); x <= Math.min(W - 1, Math.ceil(xs[i + 1])); x++) px(x, y, c);
    }
  }
}

// Thick polyline: stamp circles along the path.
function polyline(points: Array<[number, number]>, width: number, c: RGBA): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len / (width / 3)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      circle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width / 2, c);
    }
  }
}

// Points along an arc (angles in radians).
function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, n = 24): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function vgrad(top: RGBA, bottom: RGBA): void {
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const c: RGBA = [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
      255,
    ];
    fillRect(0, y, W, y + 1, c);
  }
}

// ---------- palette ----------
const CREAM_TOP: RGBA = [255, 246, 232, 255];
const CREAM_BOT: RGBA = [255, 224, 190, 255];
const FUR: RGBA = [242, 166, 94, 255]; // ginger
const FUR_LIGHT: RGBA = [250, 199, 138, 255];
const FUR_DARK: RGBA = [216, 138, 61, 255];
const MUZZLE: RGBA = [255, 227, 194, 255];
const PINK: RGBA = [242, 125, 138, 255];
const PINK_SOFT: RGBA = [248, 168, 178, 255];
const DARK: RGBA = [43, 27, 18, 255];
const BOX: RGBA = [201, 143, 90, 255];
const BOX_DARK: RGBA = [178, 122, 72, 255];
const BOX_LIGHT: RGBA = [216, 164, 110, 255];
const BOX_IN: RGBA = [138, 90, 51, 255];
const YARN: RGBA = [224, 142, 142, 255];
const YARN_DARK: RGBA = [196, 110, 110, 255];

// ---------- scene ----------
function draw(): void {
  vgrad(CREAM_TOP, CREAM_BOT);

  // Soft bokeh dots behind everything.
  const bokeh: Array<[number, number, number, RGBA]> = [];
  for (let i = 0; i < 16; i++) {
    const bx = 40 + rnd() * (W - 80);
    const by = 40 + rnd() * (H - 80);
    const br = 18 + rnd() * 52;
    const bc: RGBA = rnd() > 0.5 ? [255, 217, 168, 26] : [247, 201, 217, 24];
    bokeh.push([bx, by, br, bc]);
  }
  for (const [bx, by, br, bc] of bokeh) circle(bx, by, br, bc);

  // Floor shadow under the box.
  fillEllipse(512, 928, 330, 44, [90, 50, 20, 30]);

  // Cardboard box: open flaps behind the kitten.
  fillPoly([[196, 606], [118, 512], [196, 540], [252, 600]], BOX_DARK); // left flap
  fillPoly([[828, 606], [906, 512], [828, 540], [772, 600]], BOX_DARK); // right flap
  fillRect(206, 540, 818, 606, BOX_IN); // inside of the box

  // Head.
  circle(512, 420, 205, FUR);
  // Kitten ears, drawn after the head so they stand proud of its outline.
  fillPoly([[330, 330], [398, 196], [466, 316]], FUR); // left ear
  fillPoly([[694, 330], [626, 196], [558, 316]], FUR); // right ear
  fillPoly([[362, 306], [398, 232], [434, 300]], PINK_SOFT); // left inner ear
  fillPoly([[662, 306], [626, 232], [590, 300]], PINK_SOFT); // right inner ear
  // Cheek fur tufts.
  fillPoly([[316, 470], [288, 520], [330, 520]], FUR);
  fillPoly([[708, 470], [736, 520], [694, 520]], FUR);
  // Forehead tabby stripes, short arcs on the crown.
  polyline(arcPoints(512, 420, 128, Math.PI * 1.22, Math.PI * 1.36, 8), 14, FUR_DARK);
  polyline(arcPoints(512, 420, 128, Math.PI * 1.43, Math.PI * 1.57, 8), 14, FUR_DARK);
  polyline(arcPoints(512, 420, 128, Math.PI * 1.64, Math.PI * 1.78, 8), 14, FUR_DARK);
  // Muzzle.
  fillEllipse(512, 544, 108, 72, MUZZLE);
  // Blush.
  fillEllipse(392, 528, 36, 20, [248, 150, 150, 90]);
  fillEllipse(632, 528, 36, 20, [248, 150, 150, 90]);

  // Eyes: big, round and bright, with highlights.
  for (const ex of [425, 599]) {
    circle(ex, 402, 42, DARK);
    circle(ex - 13, 388, 14, [255, 255, 255, 255]);
    circle(ex + 12, 414, 6, [255, 255, 255, 230]);
  }

  // Nose: soft rounded triangle.
  fillPoly([[488, 496], [536, 496], [512, 524]], PINK);
  circle(512, 500, 12, PINK);
  // Mouth: little "w" under the nose.
  polyline(arcPoints(498, 530, 16, Math.PI * 0.15, Math.PI * 0.85, 10), 5, DARK);
  polyline(arcPoints(526, 530, 16, Math.PI * 0.15, Math.PI * 0.85, 10), 5, DARK);

  // Whiskers.
  const whisker: RGBA = [107, 74, 47, 170];
  polyline([[404, 522], [318, 500]], 3, whisker);
  polyline([[404, 540], [312, 542]], 3, whisker);
  polyline([[404, 556], [322, 584]], 3, whisker);
  polyline([[620, 522], [706, 500]], 3, whisker);
  polyline([[620, 540], [712, 542]], 3, whisker);
  polyline([[620, 556], [702, 584]], 3, whisker);

  // Box front face, overlapping the chin so the kitten sits INSIDE the box.
  fillRect(190, 600, 834, 920, BOX);
  fillRect(190, 600, 834, 612, BOX_LIGHT); // top edge highlight
  fillRect(190, 612, 834, 616, BOX_DARK);
  // Box side shading + tape seam.
  fillRect(190, 600, 206, 920, BOX_DARK);
  fillRect(818, 600, 834, 920, BOX_DARK);
  fillRect(506, 600, 518, 920, [190, 132, 80, 255]);

  // Paws draped over the front edge.
  for (const px0 of [372, 652]) {
    fillEllipse(px0, 632, 62, 42, FUR_LIGHT);
    // Toe lines.
    polyline([[px0 - 22, 648], [px0 - 22, 668]], 4, FUR_DARK);
    polyline([[px0, 652], [px0, 672]], 4, FUR_DARK);
    polyline([[px0 + 22, 648], [px0 + 22, 668]], 4, FUR_DARK);
  }

  // Yarn ball beside the box: wound arcs crossing the ball + a loose strand.
  circle(884, 892, 46, YARN);
  polyline(arcPoints(884, 892, 34, Math.PI * 0.05, Math.PI * 0.95, 14), 5, YARN_DARK);
  polyline(arcPoints(884, 892, 40, Math.PI * 1.05, Math.PI * 1.95, 14), 5, YARN_DARK);
  polyline(arcPoints(884, 892, 26, Math.PI * 1.5, Math.PI * 2.4, 12), 5, YARN_DARK);
  polyline(arcPoints(884, 892, 44, Math.PI * 2.5, Math.PI * 3.1, 10), 5, YARN_DARK);
  circle(872, 880, 10, [255, 255, 255, 90]);
  // Loose strand curling on the floor toward the box.
  polyline(arcPoints(836, 916, 26, Math.PI * 0.9, Math.PI * 2.2, 12), 4, YARN_DARK);

  // One small soft heart floating above the kitten.
  const hx = 792;
  const hy = 296;
  circle(hx - 13, hy, 15, [242, 125, 138, 235]);
  circle(hx + 13, hy, 15, [242, 125, 138, 235]);
  fillPoly([[hx - 27, hy + 4], [hx + 27, hy + 4], [hx, hy + 34]], [242, 125, 138, 235]);

  // Small heart stamp on the box front, so the big blank face has one charm.
  const bx = 512;
  const by = 780;
  circle(bx - 12, by, 14, [242, 125, 138, 220]);
  circle(bx + 12, by, 14, [242, 125, 138, 220]);
  fillPoly([[bx - 25, by + 4], [bx + 25, by + 4], [bx, by + 32]], [242, 125, 138, 220]);
}

// ---------- PNG encoder (stdlib only) ----------
const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    buf.copy(raw, y * (1 + W * 4) + 1, y * W * 4, (y + 1) * W * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

draw();
const png = encodePNG();
mkdirSync(OUT.slice(0, OUT.lastIndexOf("/")), { recursive: true });
writeFileSync(OUT, png);
console.log(`wrote ${OUT} (${png.length} bytes)`);
