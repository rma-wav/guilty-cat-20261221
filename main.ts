// Caught Red-Handed: The Guilty Cat
// One deterministic 1024x1024 PNG, drawn entirely from code.
// No dependencies, no network, no text anywhere in the picture.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor for antialiasing
const CW = W * SS;
const CH = H * SS;
const buf = new Uint8ClampedArray(CW * CH * 4);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// Seeded RNG (mulberry32) so every run is byte-identical.
let seed = 20261221 >>> 0;
function rnd(): number {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= CW || y >= CH || a <= 0) return;
  const i = (y * CW + x) * 4;
  const ia = 1 - a;
  buf[i] = c[0] * a + buf[i] * ia;
  buf[i + 1] = c[1] * a + buf[i + 1] * ia;
  buf[i + 2] = c[2] * a + buf[i + 2] * ia;
  buf[i + 3] = 255;
}

// Fill every pixel whose centre satisfies test(), inside a bounding box.
function fill(
  x0: number, y0: number, x1: number, y1: number,
  test: (x: number, y: number) => boolean,
  c: RGB, a = 1,
): void {
  const ix0 = Math.max(0, Math.floor(x0 * SS));
  const iy0 = Math.max(0, Math.floor(y0 * SS));
  const ix1 = Math.min(CW - 1, Math.ceil(x1 * SS));
  const iy1 = Math.min(CH - 1, Math.ceil(y1 * SS));
  for (let y = iy0; y <= iy1; y++) {
    const py = (y + 0.5) / SS;
    for (let x = ix0; x <= ix1; x++) {
      const px = (x + 0.5) / SS;
      if (test(px, py)) blend(x, y, c, a);
    }
  }
}

const OUTLINE = hex("#4a2c17");

function ellipse(
  cx: number, cy: number, rx: number, ry: number,
  c: RGB, a = 1, rot = 0, outline = 0,
): void {
  if (outline > 0) ellipse(cx, cy, rx + outline, ry + outline, OUTLINE, a, rot, 0);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  fill(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, c, a);
}

function circle(cx: number, cy: number, r: number, c: RGB, a = 1, outline = 0): void {
  ellipse(cx, cy, r, r, c, a, 0, outline);
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = ax + t * dx - px, ey = ay + t * dy - py;
  return Math.hypot(ex, ey);
}

// Thick rounded line (capsule) — legs, tail, whiskers, steam.
function capsule(
  ax: number, ay: number, bx: number, by: number, r: number,
  c: RGB, a = 1, outline = 0,
): void {
  if (outline > 0) capsule(ax, ay, bx, by, r + outline, OUTLINE, a, 0);
  fill(
    Math.min(ax, bx) - r - 2, Math.min(ay, by) - r - 2,
    Math.max(ax, bx) + r + 2, Math.max(ay, by) + r + 2,
    (x, y) => segDist(x, y, ax, ay, bx, by) <= r, c, a,
  );
}

function polyline(pts: [number, number][], r: number, c: RGB, a = 1, outline = 0): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r, c, a, outline);
  }
}

// Smooth curve through control points (Catmull-Rom), stroked.
function curve(pts: [number, number][], r: number, c: RGB, a = 1, outline = 0): void {
  const out: [number, number][] = [];
  const ext: [number, number][] = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i + 2 < ext.length; i++) {
    const [p0, p1, p2, p3] = [ext[i - 1], ext[i], ext[i + 1], ext[i + 2]];
    for (let j = 0; j < 16; j++) {
      const t = j / 16, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[pts.length - 1]);
  polyline(out, r, c, a, outline);
}

function polygon(pts: [number, number][], c: RGB, a = 1, outline = 0): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  fill(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2,
    (x, y) => {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }, c, a);
  if (outline > 0) polyline([...pts, pts[0]], outline, OUTLINE, a);
}

function rrect(
  x: number, y: number, w: number, h: number, r: number,
  c: RGB, a = 1, outline = 0,
): void {
  if (outline > 0) rrect(x - outline, y - outline, w + outline * 2, h + outline * 2, r + outline, OUTLINE, a, 0);
  fill(x - 2, y - 2, x + w + 2, y + h + 2, (px, py) => {
    const qx = Math.max(x + r - px, 0, px - (x + w - r));
    const qy = Math.max(y + r - py, 0, py - (y + h - r));
    return px >= x && px <= x + w && py >= y && py <= y + h && Math.hypot(qx, qy) <= r;
  }, c, a);
}

// Ring / arc stroke (halo, mug handle, saucer rim).
function ring(
  cx: number, cy: number, rx: number, ry: number, thick: number,
  c: RGB, a = 1, rot = 0, a0 = 0, a1 = Math.PI * 2,
): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + thick + 2;
  fill(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    const d = Math.hypot(u / rx, v / ry);
    if (Math.abs(d - 1) * Math.min(rx, ry) > thick / 2) return false;
    let ang = Math.atan2(v / ry, u / rx);
    if (ang < 0) ang += Math.PI * 2;
    return ang >= a0 && ang <= a1;
  }, c, a);
}

function gradientWall(top: RGB, bottom: RGB, yEnd: number): void {
  for (let y = 0; y < Math.min(CH, yEnd * SS); y++) {
    const t = y / (yEnd * SS);
    const c: RGB = [
      top[0] + (bottom[0] - top[0]) * t,
      top[1] + (bottom[1] - top[1]) * t,
      top[2] + (bottom[2] - top[2]) * t,
    ];
    for (let x = 0; x < CW; x++) blend(x, y, c, 1);
  }
}

function speckle(n: number, x0: number, y0: number, x1: number, y1: number, c: RGB, a: number, rMax: number): void {
  for (let i = 0; i < n; i++) {
    circle(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), 1 + rnd() * rMax, c, a);
  }
}

// ---- PNG encoder (from scratch, filter 0 rows, zlib deflate) ----
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(): Uint8Array {
  // Box-downsample the supersampled buffer.
  const raw = new Uint8Array(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    const rowStart = y * (1 + W * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * CW + x * SS + dx) * 4;
          r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
        }
      }
      const n = SS * SS;
      const o = rowStart + 1 + x * 4;
      raw[o] = Math.round(r / n);
      raw[o + 1] = Math.round(g / n);
      raw[o + 2] = Math.round(b / n);
      raw[o + 3] = 255;
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W);
  v.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { png.set(p, off); off += p.length; }
  return png;
}

// ---- Scene ----
const ORANGE = hex("#f59a3c");
const ORANGE_D = hex("#dd7f22");
const CREAM = hex("#fff1dc");
const PINK = hex("#f49bb4");
const COFFEE = hex("#4b2a16");
const COFFEE_L = hex("#7a4a26");
const TEAL = hex("#1f8a8c");
const TEAL_D = hex("#146668");

function pawPrint(x: number, y: number, s: number, rot: number): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const place = (u: number, v: number): [number, number] => [
    x + (u * cos - v * sin) * s,
    y + (u * sin + v * cos) * s,
  ];
  const pad = place(0, 8);
  ellipse(pad[0], pad[1], 17 * s, 13 * s, COFFEE, 0.92, rot);
  for (const [u, v] of [[-20, -8], [-7, -15], [7, -15], [20, -8]] as [number, number][]) {
    const p = place(u, v);
    ellipse(p[0], p[1], 7.5 * s, 10 * s, COFFEE, 0.92, rot);
  }
}

function sweatDrop(x: number, y: number, s: number): void {
  polygon([[x, y - 26 * s], [x - 13 * s, y + 8 * s], [x + 13 * s, y + 8 * s]], hex("#7ec8e8"), 0.95);
  circle(x, y + 9 * s, 13 * s, hex("#7ec8e8"), 0.95);
  circle(x - 4 * s, y + 5 * s, 4 * s, hex("#dff4ff"), 0.9);
}

function sparkle(x: number, y: number, s: number): void {
  polygon(
    [[x, y - s], [x + s * 0.22, y - s * 0.22], [x + s, y], [x + s * 0.22, y + s * 0.22],
     [x, y + s], [x - s * 0.22, y + s * 0.22], [x - s, y], [x - s * 0.22, y - s * 0.22]],
    hex("#ffd95e"), 0.95,
  );
}

function drawRoom(): void {
  gradientWall(hex("#fbe8c8"), hex("#f3d3a4"), 735);
  // floor
  fill(0, 735, W, H, () => true, hex("#b97e4e"));
  for (let i = 0; i < 6; i++) {
    const y = 735 + i * 52;
    capsule(-10, y, W + 10, y + 14, 3, hex("#9c6538"), 0.8);
  }
  for (const x of [120, 380, 660, 900]) capsule(x, 740, x - 90, 1024, 3, hex("#9c6538"), 0.55);
  speckle(260, 0, 740, W, H, hex("#8a552c"), 0.25, 2.5);
  capsule(-10, 735, W + 10, 735, 7, hex("#8a5a33"));
  // wallpaper dots
  for (let y = 60; y < 700; y += 92) {
    for (let x = 45 + ((y / 92) % 2) * 46; x < 1024; x += 92) {
      circle(x, y, 5, hex("#ecc896"), 0.5);
    }
  }
}

function drawWindow(): void {
  // frame + sky
  rrect(712, 52, 262, 318, 26, hex("#fffaf0"), 1, 6);
  rrect(734, 74, 218, 274, 16, hex("#aee2f5"));
  ellipse(800, 150, 52, 24, hex("#ffffff"), 0.95);
  ellipse(845, 138, 40, 20, hex("#ffffff"), 0.95);
  circle(912, 118, 30, hex("#ffd95e"));
  // distant rooftops / hills
  polygon([[734, 348], [734, 300], [800, 262], [872, 300], [952, 272], [952, 348]], hex("#8fd0a8"));
  capsule(734, 211, 952, 211, 7, hex("#fffaf0"));
  capsule(843, 74, 843, 348, 7, hex("#fffaf0"));
  // branch + the bird the cat is suddenly VERY interested in
  curve([[734, 316], [800, 292], [880, 300], [952, 278]], 8, hex("#7a4a26"));
  ellipse(876, 256, 38, 29, hex("#4a90d9"), 1, -0.35, 4); // bird body
  circle(908, 230, 21, hex("#5ea8e8"), 1, 4); // bird head
  polygon([[928, 238], [950, 246], [928, 252]], hex("#ffb03a"), 1, 3); // beak
  polygon([[856, 272], [820, 300], [862, 292]], hex("#3570b0"), 1, 3); // tail
  ellipse(882, 264, 20, 12, hex("#3570b0"), 1, -0.4); // wing
  circle(916, 234, 4.5, hex("#222222")); // bird eye, staring back
  ellipse(906, 250, 10, 7, hex("#ffe3ec")); // bird cheek
  capsule(880, 286, 878, 298, 3, hex("#e08a2e"));
  capsule(894, 284, 894, 296, 3, hex("#e08a2e"));
  // windowsill plant
  polygon([[748, 370], [806, 370], [796, 414], [758, 414]], hex("#d96c4a"), 1, 4);
  for (const [x, y, r] of [[762, 348, -0.6], [778, 338, 0], [794, 348, 0.6]] as [number, number, number][]) {
    ellipse(x, y, 11, 24, hex("#4da35e"), 1, r, 3);
  }
}

function drawPicture(): void {
  // crooked picture frame, knocked askew (nobody knows how)
  const frame: [number, number][] = [[78, 96], [300, 70], [322, 262], [100, 290]];
  polygon(frame, hex("#8a5a33"), 1, 5);
  polygon([[100, 116], [282, 94], [300, 244], [120, 268]], hex("#fdf3dd"));
  // fish silhouette inside
  ellipse(196, 182, 58, 30, hex("#e8845a"), 1, -0.1, 4);
  polygon([[248, 182], [282, 156], [280, 210]], hex("#e8845a"), 1, 4);
  circle(168, 174, 6, hex("#4a2c17"));
  curve([[196, 158], [206, 182], [196, 206]], 4, hex("#c25e36"));
  circle(132, 140, 7, hex("#aee2f5"), 0.9);
  circle(150, 122, 5, hex("#aee2f5"), 0.9);
}

function drawSpill(): void {
  // rug
  ellipse(540, 922, 470, 96, hex("#c95d4e"), 1, 0, 5);
  ellipse(540, 922, 405, 76, hex("#e07a63"));
  ellipse(540, 922, 330, 56, hex("#c95d4e"), 0.65);
  // shadows
  ellipse(640, 938, 270, 42, hex("#7a3b24"), 0.35);
  ellipse(245, 872, 175, 34, hex("#7a3b24"), 0.35);
  // coffee puddle pouring out of the mug mouth, spreading left and down
  ellipse(168, 892, 150, 44, COFFEE, 0.96, 0.06);
  ellipse(96, 858, 78, 30, COFFEE, 0.96, -0.25);
  ellipse(252, 918, 120, 36, COFFEE, 0.96, -0.05);
  ellipse(150, 884, 92, 22, COFFEE_L, 0.75, 0.06);
  ellipse(118, 876, 34, 8, hex("#c98d54"), 0.8, -0.15); // glossy highlight
  curve([[196, 806], [172, 842], [158, 872]], 13, COFFEE, 0.96); // pour stream
  // splash droplets
  for (const [x, y, r] of [[52, 806, 9], [86, 772, 7], [330, 884, 8], [372, 850, 6], [40, 902, 7], [300, 952, 6]] as [number, number, number][]) {
    circle(x, y, r, COFFEE, 0.95);
  }
  // spoon, flung aside
  capsule(96, 972, 196, 946, 7, hex("#c9ccd4"), 1, 3);
  ellipse(222, 940, 30, 17, hex("#dde0e8"), 1, -0.24, 3);
  ellipse(222, 940, 19, 10, hex("#b9bec9"), 1, -0.24);
  // sugar cubes, scattered
  for (const [x, y, s] of [[386, 902, 17], [420, 928, 14], [356, 866, 14]] as [number, number, number][]) {
    polygon(
      [[x - s, y - s * 0.7], [x + s * 0.4, y - s], [x + s, y + s * 0.5], [x - s * 0.4, y + s]],
      hex("#ffffff"), 1, 3,
    );
  }
  // coffee beans
  for (const [x, y, r] of [[352, 838, 0.6], [118, 934, -0.4], [452, 896, 0.9]] as [number, number, number][]) {
    ellipse(x, y, 13, 9, hex("#5d3620"), 1, r, 3);
    capsule(x - 8 * Math.cos(r), y - 8 * Math.sin(r), x + 8 * Math.cos(r), y + 8 * Math.sin(r), 2.5, hex("#3c2110"));
  }
}

function drawMug(): void {
  // handle, sticking up (mug lies on its side, mouth to the left)
  ring(318, 700, 54, 46, 17, TEAL_D, 1, 0, Math.PI * 0.95, Math.PI * 2.05);
  ring(318, 700, 54, 46, 10, TEAL, 1, 0, Math.PI * 0.95, Math.PI * 2.05);
  // body as a fat capsule
  capsule(205, 790, 322, 764, 70, TEAL, 1, 6);
  capsule(232, 742, 330, 722, 13, hex("#7fd1d3"), 0.85); // glossy stripe
  capsule(214, 822, 318, 800, 10, TEAL_D, 0.8);
  // base (right end)
  ellipse(336, 762, 26, 62, hex("#e8f6f6"), 1, 0.22, 5);
  ellipse(336, 762, 15, 44, hex("#cfe8e8"), 1, 0.22);
  // mouth (left end) with coffee still inside
  ellipse(188, 792, 38, 68, hex("#e8f6f6"), 1, 0.22, 5);
  ellipse(188, 792, 27, 55, COFFEE, 1, 0.22);
  ellipse(180, 772, 12, 26, COFFEE_L, 0.85, 0.22);
  // steam curls rising off the spill
  curve([[150, 760], [128, 716], [156, 676], [136, 632]], 7, hex("#ffffff"), 0.55);
  curve([[226, 724], [206, 684], [232, 646], [214, 606]], 6, hex("#ffffff"), 0.45);
}

function drawCat(): void {
  // tail curling around the front, tip twitching near the evidence
  curve([[848, 830], [815, 912], [660, 946], [486, 930], [408, 895]], 42, OUTLINE);
  curve([[848, 830], [815, 912], [660, 946], [486, 930], [408, 895]], 36, ORANGE);
  for (const [x, y, r] of [[790, 916, 0.9], [700, 950, 0.25], [604, 958, -0.1], [510, 940, -0.5]] as [number, number, number][]) {
    capsule(x - 26 * Math.sin(r), y - 26 * Math.cos(r), x + 26 * Math.sin(r), y + 26 * Math.cos(r), 11, ORANGE_D, 0.9);
  }
  ellipse(408, 895, 40, 32, CREAM, 1, 0.7, 5); // tail tip

  // haunches + body
  ellipse(452, 806, 108, 128, ORANGE, 1, 0.35, 6);
  ellipse(812, 806, 108, 128, ORANGE, 1, -0.35, 6);
  ellipse(632, 678, 238, 252, ORANGE, 1, 0, 6);
  ellipse(632, 716, 138, 178, CREAM); // chest / belly
  // body stripes
  for (const [x, y, r] of [[452, 620, 0.5], [446, 692, 0.7], [812, 620, -0.5], [818, 692, -0.7]] as [number, number, number][]) {
    capsule(x - 34 * Math.cos(r), y - 34 * Math.sin(r), x + 34 * Math.cos(r), y + 34 * Math.sin(r), 12, ORANGE_D, 0.85);
  }
  // hind paws
  ellipse(470, 918, 76, 38, ORANGE, 1, 0.12, 5);
  ellipse(796, 918, 76, 38, ORANGE, 1, -0.12, 5);
  for (const x of [446, 478, 772, 804]) capsule(x, 896, x, 922, 4, ORANGE_D);

  // the guilty front leg, still stretched toward the mug
  capsule(516, 700, 462, 772, 47, ORANGE, 1, 6);
  capsule(462, 772, 404, 818, 43, ORANGE, 1, 6);
  capsule(478, 730, 446, 764, 12, ORANGE_D, 0.85);
  // wet paw, dipped in coffee
  ellipse(392, 828, 60, 44, ORANGE, 1, 0.55, 5);
  ellipse(376, 846, 52, 32, COFFEE, 0.96, 0.55);
  for (const [x, y] of [[352, 818], [380, 806], [408, 806]] as [number, number][]) {
    ellipse(x, y, 11, 14, COFFEE, 0.96, 0.4);
  }
  circle(360, 884, 8, COFFEE, 0.95); // drips
  circle(396, 892, 6, COFFEE, 0.95);
  ellipse(392, 878, 7, 12, COFFEE, 0.95);

  // flattened guilty ears, pointing sideways
  polygon([[486, 252], [348, 306], [462, 392]], ORANGE, 1, 6);
  polygon([[464, 292], [392, 314], [456, 356]], PINK);
  polygon([[778, 252], [916, 306], [802, 392]], ORANGE, 1, 6);
  polygon([[800, 292], [872, 314], [808, 356]], PINK);

  // head
  ellipse(632, 362, 200, 182, ORANGE, 1, 0, 6);
  ellipse(632, 452, 118, 84, CREAM); // muzzle area
  // forehead stripes
  for (const [x, y] of [[576, 216], [632, 204], [688, 216]] as [number, number][]) {
    capsule(x, y, x + (x - 632) * 0.18, y + 46, 11, ORANGE_D, 0.9);
  }
  // cheek stripes
  capsule(452, 392, 512, 404, 10, ORANGE_D, 0.8);
  capsule(812, 392, 752, 404, 10, ORANGE_D, 0.8);

  // raised eyebrows: pure innocence
  curve([[486, 282], [540, 258], [596, 276]], 9, hex("#8a4d16"));
  curve([[668, 276], [724, 258], [778, 282]], 9, hex("#8a4d16"));

  // huge eyes, pupils darted far away toward the bird
  ellipse(542, 356, 56, 66, hex("#ffffff"), 1, 0, 5);
  ellipse(722, 356, 56, 66, hex("#ffffff"), 1, 0, 5);
  circle(574, 330, 27, hex("#2b1a0e"));
  circle(754, 330, 27, hex("#2b1a0e"));
  circle(583, 320, 9, hex("#ffffff"));
  circle(763, 320, 9, hex("#ffffff"));
  circle(564, 342, 4, hex("#ffffff"), 0.9);
  circle(744, 342, 4, hex("#ffffff"), 0.9);

  // nose + tiny whistling mouth, looking anywhere but at you
  polygon([[612, 428], [652, 428], [632, 450]], hex("#e86a8a"), 1, 4);
  ellipse(668, 472, 17, 21, hex("#7a3324"), 1, 0.2, 4); // whistle "o"
  ellipse(668, 480, 10, 11, hex("#a34a38"), 1, 0.2);
  curve([[632, 452], [632, 466], [614, 476]], 5, hex("#8a4d16"));

  // blush + whiskers
  ellipse(492, 446, 34, 19, PINK, 0.55, 0.15);
  ellipse(772, 446, 34, 19, PINK, 0.55, -0.15);
  for (const [y0, y1] of [[430, 414], [452, 452], [474, 490]] as [number, number][]) {
    capsule(520, y0, 392, y1, 4, hex("#fffaf0"), 0.95);
    capsule(744, y0, 872, y1, 4, hex("#fffaf0"), 0.95);
  }

  // the other paw, casually being licked like nothing happened
  capsule(768, 656, 738, 532, 44, ORANGE, 1, 6);
  ellipse(734, 508, 50, 58, ORANGE, 1, -0.25, 5);
  ellipse(726, 484, 34, 30, CREAM, 1, -0.25);
  for (const x of [708, 732, 756]) capsule(x, 458, x - 4, 484, 4, ORANGE_D);
  ellipse(700, 492, 28, 13, hex("#f78fb0"), 1, 0.45, 3); // tongue mid-lick

  // crooked halo of innocence
  ring(568, 134, 84, 22, 18, hex("#d9a51f"), 1, -0.3);
  ring(568, 134, 84, 22, 10, hex("#ffd95e"), 1, -0.3);
  sparkle(452, 118, 22);
  sparkle(742, 92, 17);
  sparkle(706, 176, 13);

  // nervous sweat
  sweatDrop(404, 238, 1.15);
  sweatDrop(368, 330, 0.85);
  sweatDrop(902, 420, 0.8);
}

drawRoom();
drawWindow();
drawPicture();
drawSpill();
drawMug();
drawCat();
// THE evidence, in the foreground: coffee paw prints from puddle to cat
pawPrint(318, 972, 1.25, 1.35);
pawPrint(438, 986, 1.3, 1.12);
pawPrint(556, 970, 1.32, 1.42);
pawPrint(676, 986, 1.28, 1.18);
speckle(160, 0, 0, W, 720, hex("#ffffff"), 0.10, 2);

const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.png"), encodePng());
console.log(`wrote ${join(dir, "entry.png")}`);
