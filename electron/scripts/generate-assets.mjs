// Generates the tray icon and the multi-size Windows icon, so no binary has to be hand-made or downloaded. Output is
// committed; re-run with `pnpm --filter @alarm-calendar/electron generate-assets`.
//   electron/assets/tray.png                   32 px tray icon
//   electron/assets/icon.ico                   16..256 px installer / app icon (PNG entries)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(assetsDir, { recursive: true });

// ---------------------------------------------------------------------------
// Icon. One drawing (a clock face: light disc, dark rim, two hands) rendered at
// any size with 4x4 supersampling, used for the tray PNG and every ICO entry.
// ---------------------------------------------------------------------------
function pngChunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

const DARK = [20, 20, 20];
const LIGHT = [245, 245, 245];

/** Colour of the clock at unit coordinates (u, v) in [-1, 1]; alpha 0 outside the rim. */
function clockPixel(u, v) {
  const distance = Math.hypot(u, v);
  if (distance > 0.906) return [0, 0, 0, 0];
  if (distance > 0.75) return [...DARK, 255];
  const handHalfWidth = 0.075;
  const onMinuteHand = Math.abs(u) < handHalfWidth && v <= 0 && v >= -0.65;
  const onHourHand = Math.abs(v) < handHalfWidth && u >= 0 && u <= 0.45;
  return [...(onMinuteHand || onHourHand ? DARK : LIGHT), 255];
}

function buildClockPng(size) {
  const grid = 4;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // leading 0 = no PNG filter
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < grid; sy++) {
        for (let sx = 0; sx < grid; sx++) {
          const u = ((x + (sx + 0.5) / grid) / size) * 2 - 1;
          const v = ((y + (sy + 0.5) / grid) / size) * 2 - 1;
          const [pr, pg, pb, pa] = clockPixel(u, v);
          // Weighted by alpha so the antialiased rim does not pick up a dark fringe.
          r += pr * pa;
          g += pg * pa;
          b += pb * pa;
          a += pa;
        }
      }
      const rgba = a === 0 ? [0, 0, 0, 0] : [r / a, g / a, b / a, a / (grid * grid)].map(Math.round);
      row.set(rgba, 1 + x * 4);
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
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** ICO container with PNG-compressed entries (supported since Windows Vista). */
function buildIco(sizes) {
  const images = sizes.map((size) => ({ size, png: buildClockPng(size) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, png }, index) => {
    const entry = index * 16;
    directory[entry] = size === 256 ? 0 : size; // 0 means 256
    directory[entry + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, entry + 4); // colour planes
    directory.writeUInt16LE(32, entry + 6); // bits per pixel
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, directory, ...images.map(({ png }) => png)]);
}

writeFileSync(join(assetsDir, 'tray.png'), buildClockPng(32));
writeFileSync(join(assetsDir, 'icon.ico'), buildIco([16, 24, 32, 48, 64, 128, 256]));
console.log('wrote electron/assets/tray.png and electron/assets/icon.ico');
