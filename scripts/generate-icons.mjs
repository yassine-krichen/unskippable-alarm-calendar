// Draws the logo and every icon made from it, so no binary is hand-made or downloaded. Output is committed; re-run with
// `node scripts/generate-icons.mjs` after changing the geometry. The idea behind the mark is in docs/brand/README.md.
//   docs/brand/*.svg                        masters: full cut, small cut, one color, app tile
//   app/src/components/brand-paths.ts       the same paths for the app's own drawing of the mark
//   app/public/favicon.svg
//   electron/assets/{icon.ico,tray.png}     Windows app, installer and tray
//   android/.../res                         adaptive, monochrome, legacy, notification and splash icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const write = (path, content) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

const INK = '#0A0A0A';
const PAPER = '#FAFAFA';
const BRAND = '#F2670A';

// ---------------------------------------------------------------------------
// The mark, on a 256 canvas: a week drawn as a clock face. Seven ring segments,
// and today's has jumped out of line. Each segment is an annular sector with
// parallel gaps and rounded corners.
// ---------------------------------------------------------------------------
const STEP = (2 * Math.PI) / 7;
const TODAY_ANGLE = -Math.PI / 4;

const FULL = { cx: 123.5, cy: 132.5, outer: 105, inner: 58, gap: 11, corner: 7.5 };
const FULL_LIFT = 28;
/** Below about 24 px the gaps between the six other days close up, so the small cut joins them into one arc. */
const SMALL = { cx: 123.3, cy: 132.7, outer: 106, inner: 53, gap: 17, corner: 9.5 };
const SMALL_LIFT = 32;

const today = (cut, lift) => ({ ...cut, angle: TODAY_ANGLE, half: STEP / 2, lift });
const otherDays = Array.from({ length: 6 }, (_, index) => ({
  ...FULL,
  angle: TODAY_ANGLE + (index + 1) * STEP,
  half: STEP / 2,
  lift: 0,
}));
const smallArc = { ...SMALL, angle: TODAY_ANGLE + Math.PI, half: STEP * 3, lift: 0 };

const FULL_MARK = { week: otherDays, today: today(FULL, FULL_LIFT) };
const SMALL_MARK = { week: [smallArc], today: today(SMALL, SMALL_LIFT) };

const round = (value) => String(Math.round(value * 100) / 100);

/** SVG path of a segment, mapped through `scale` and an offset. */
function segmentPath(segment, scale = 1, dx = 0, dy = 0) {
  const { cx, cy, outer, inner, corner, angle, half, lift } = segment;
  const g = segment.gap / 2;
  const ox = cx + Math.cos(angle) * lift;
  const oy = cy + Math.sin(angle) * lift;
  // Corner circles touch the gap edge and the ring edge; x runs along the gap edge, y into the segment.
  const xo = Math.sqrt((outer - corner) ** 2 - (g + corner) ** 2);
  const xi = Math.sqrt((inner + corner) ** 2 - (g + corner) ** 2);
  const so = outer / (outer - corner);
  const si = inner / (inner + corner);
  const point = (side, x, y) => {
    const edge = angle + side * half;
    const px = ox + x * Math.cos(edge) + side * y * Math.sin(edge);
    const py = oy + x * Math.sin(edge) - side * y * Math.cos(edge);
    return `${round(px * scale + dx)} ${round(py * scale + dy)}`;
  };
  const arc = (radius, sweep, to, large = 0) => `A${round(radius * scale)} ${round(radius * scale)} 0 ${large} ${sweep} ${to}`;
  const large = half > Math.PI / 2 ? 1 : 0;
  return [
    `M${point(-1, xi, g)}`,
    `L${point(-1, xo, g)}`,
    arc(corner, 1, point(-1, xo * so, (g + corner) * so)),
    arc(outer, 1, point(1, xo * so, (g + corner) * so), large),
    arc(corner, 1, point(1, xo, g)),
    `L${point(1, xi, g)}`,
    arc(corner, 1, point(1, xi * si, (g + corner) * si)),
    arc(inner, 0, point(-1, xi * si, (g + corner) * si), large),
    arc(corner, 1, point(-1, xi, g)),
    'Z',
  ].join('');
}

/** Whether a point is inside a segment: within `corner` of the segment shrunk by `corner`. */
function insideSegment(segment, x, y) {
  const { cx, cy, corner, angle, half, lift } = segment;
  const px = x - cx - Math.cos(angle) * lift;
  const py = y - cy - Math.sin(angle) * lift;
  const max = segment.outer - corner;
  const min = segment.inner + corner;
  const depth = segment.gap / 2 + corner;
  const radius = Math.hypot(px, py);
  if (radius > segment.outer || radius < segment.inner) return false;
  let turn = Math.atan2(py, px) - angle;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  // Mirror onto one side, then measure along (u) and into the segment from (v) that side's gap edge.
  const toEdge = half - Math.abs(turn);
  const v = toEdge >= Math.PI / 2 ? Infinity : radius * Math.sin(toEdge);
  const u = radius * Math.cos(toEdge);
  if (v >= depth) return true;
  const low = Math.sqrt(min ** 2 - depth ** 2);
  const high = Math.sqrt(max ** 2 - depth ** 2);
  return Math.hypot(u - Math.min(high, Math.max(low, u)), v - depth) <= corner;
}

const weekPath = (mark, ...map) => mark.week.map((segment) => segmentPath(segment, ...map)).join('');
const todayPath = (mark, ...map) => segmentPath(mark.today, ...map);

// ---------------------------------------------------------------------------
// SVG masters and the app's copy
// ---------------------------------------------------------------------------
const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" role="img"><title>Alarm Calendar</title>${body}</svg>\n`;
const markSvg = (mark, week, day, ...map) =>
  `<path fill="${week}" d="${weekPath(mark, ...map)}"/><path fill="${day}" d="${todayPath(mark, ...map)}"/>`;
const centered = (scale) => [scale, 128 * (1 - scale), 128 * (1 - scale)];
const TILE_RADIUS = 58;
const tileSvg = (mark, scale) =>
  svg(`<rect width="256" height="256" rx="${TILE_RADIUS}" fill="${INK}"/>${markSvg(mark, PAPER, BRAND, ...centered(scale))}`);

write('docs/brand/mark.svg', svg(markSvg(FULL_MARK, INK, BRAND)));
write('docs/brand/mark-on-dark.svg', svg(markSvg(FULL_MARK, PAPER, BRAND)));
write('docs/brand/mark-one-color.svg', svg(markSvg(FULL_MARK, INK, INK)));
write('docs/brand/mark-small.svg', svg(markSvg(SMALL_MARK, INK, BRAND)));
write('docs/brand/app-tile.svg', tileSvg(FULL_MARK, 0.74));
write('app/public/favicon.svg', tileSvg(SMALL_MARK, 0.8));
write(
  'app/src/components/brand-paths.ts',
  `// Generated by scripts/generate-icons.mjs. Do not edit.
/** The six other days, clockwise from today, on a 256 canvas. */
export const MARK_DAYS: readonly string[] = [
${FULL_MARK.week.map((segment) => `  '${segmentPath(segment)}',`).join('\n')}
];
export const MARK_TODAY =
  '${todayPath(FULL_MARK)}';
/** The cut for 24 px and below, where the gaps between the days would close up. */
export const SMALL_MARK_WEEK =
  '${weekPath(SMALL_MARK)}';
export const SMALL_MARK_TODAY =
  '${todayPath(SMALL_MARK)}';
`,
);

// ---------------------------------------------------------------------------
// PNG and ICO
// ---------------------------------------------------------------------------
const rgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

/** Rounded square tile (`radius` 128 is a circle) with the mark on it; null outside. Coordinates on the 256 canvas. */
function tilePixel(mark, scale, radius, margin, x, y) {
  const size = 256 - margin * 2;
  const r = Math.min(radius, size / 2);
  const dx = Math.max(margin + r - x, 0, x - (256 - margin - r));
  const dy = Math.max(margin + r - y, 0, y - (256 - margin - r));
  if (x < margin || y < margin || x > 256 - margin || y > 256 - margin || Math.hypot(dx, dy) > r) return null;
  const mx = (x - 128) / scale + 128;
  const my = (y - 128) / scale + 128;
  if (insideSegment(mark.today, mx, my)) return rgb(BRAND);
  return mark.week.some((segment) => insideSegment(segment, mx, my)) ? rgb(PAPER) : rgb(INK);
}

function pngChunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

/** Renders `pixel(x, y)` (canvas coordinates to RGB or null) with 8x8 supersampling. */
function buildPng(size, pixel) {
  const grid = 8;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // leading 0 = no PNG filter
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      let hits = 0;
      for (let sample = 0; sample < grid * grid; sample++) {
        const sx = ((x + ((sample % grid) + 0.5) / grid) / size) * 256;
        const sy = ((y + (Math.floor(sample / grid) + 0.5) / grid) / size) * 256;
        const color = pixel(sx, sy);
        if (color === null) continue;
        hits++;
        color.forEach((value, channel) => (sum[channel] += value));
      }
      if (hits > 0) row.set([...sum.map((value) => Math.round(value / hits)), Math.round((255 * hits) / (grid * grid))], 1 + x * 4);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const tilePng = (size, { radius = TILE_RADIUS, margin = 0 } = {}) => {
  const mark = size <= 32 ? SMALL_MARK : FULL_MARK;
  const scale = (size <= 32 ? 0.84 : 0.74) * (1 - margin / 128);
  return buildPng(size, (x, y) => tilePixel(mark, scale, radius, margin, x, y));
};

/** ICO container with PNG-compressed entries (supported since Windows Vista). */
function buildIco(sizes) {
  const images = sizes.map((size) => ({ size, png: tilePng(size) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, png }, index) => {
    const entry = index * 16;
    directory[entry] = size === 256 ? 0 : size; // 0 means 256
    directory[entry + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, entry + 4); // color planes
    directory.writeUInt16LE(32, entry + 6); // bits per pixel
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, directory, ...images.map(({ png }) => png)]);
}

write('electron/assets/tray.png', tilePng(32));
write('electron/assets/icon.ico', buildIco([16, 24, 32, 48, 64, 128, 256]));

// ---------------------------------------------------------------------------
// Android
// ---------------------------------------------------------------------------
const res = 'android/app/src/main/res';
const DO_NOT_EDIT = '<!-- Generated by scripts/generate-icons.mjs. Do not edit. -->';
const vector = (size, viewport, paths) => `<?xml version="1.0" encoding="utf-8"?>
${DO_NOT_EDIT}
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="${viewport}"
    android:viewportHeight="${viewport}">
${paths
  .map(
    ([color, data]) => `    <path
        android:fillColor="${color}"
        android:pathData="${data}" />`,
  )
  .join('\n')}
</vector>
`;

// Launchers may crop an adaptive icon to its middle 66 of 108 dp; the mark stays inside that circle. The Android 12
// splash screen uses the same proportions, so it shows the same drawing.
const ADAPTIVE = [54 / 256, 27, 27];
const adaptive = (week, day) =>
  vector(108, 108, [
    [week, weekPath(FULL_MARK, ...ADAPTIVE)],
    [day, todayPath(FULL_MARK, ...ADAPTIVE)],
  ]);
write(`${res}/drawable/ic_launcher_foreground.xml`, adaptive(PAPER, BRAND));
write(`${res}/drawable/ic_launcher_monochrome.xml`, adaptive('#FFFFFFFF', '#FFFFFFFF'));
// Status bar icons are white on transparent, and tiny.
const STATUS = [24 / 256, 0, 0];
write(
  `${res}/drawable/ic_alarm_notification.xml`,
  vector(24, 24, [['#FFFFFFFF', weekPath(SMALL_MARK, ...STATUS) + todayPath(SMALL_MARK, ...STATUS)]]),
);
write(
  `${res}/drawable/ic_brand_mark.xml`,
  vector(24, 24, [
    ['#FFFFFFFF', weekPath(SMALL_MARK, ...STATUS)],
    [BRAND, todayPath(SMALL_MARK, ...STATUS)],
  ]),
);
// Android 7 has no adaptive icons.
for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  write(`${res}/mipmap-${density}/ic_launcher.png`, tilePng(size, { margin: 10 }));
  write(`${res}/mipmap-${density}/ic_launcher_round.png`, tilePng(size, { margin: 10, radius: 128 }));
}

console.log('wrote the logo and icons');
