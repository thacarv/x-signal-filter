import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, "../public/icons");
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderShieldPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter byte
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / r;
      const dist = Math.hypot(dx, dy);

      // Rounded dark-navy badge with blue ring + crisp white/cyan signal chevron
      if (dist > 1.0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      if (dist > 0.84) {
        // X-blue outer ring (#1d9bf0)
        raw[idx] = 29;
        raw[idx + 1] = 155;
        raw[idx + 2] = 240;
        raw[idx + 3] = 255;
        continue;
      }

      // Inner shield / funnel icon geometry
      const inTopBar = dy >= -0.45 && dy <= -0.22 && Math.abs(dx) <= 0.48;
      const inMidBar = dy >= -0.05 && dy <= 0.16 && Math.abs(dx) <= 0.30;
      const inBotBar = dy >= 0.32 && dy <= 0.52 && Math.abs(dx) <= 0.14;

      if (inTopBar || inMidBar || inBotBar) {
        raw[idx] = 231;
        raw[idx + 1] = 233;
        raw[idx + 2] = 234;
        raw[idx + 3] = 255;
      } else {
        // Deep slate background (#0f1419)
        raw[idx] = 15;
        raw[idx + 1] = 20;
        raw[idx + 2] = 25;
        raw[idx + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", deflateSync(raw)),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const size of [16, 48, 128]) {
  writeFileSync(resolve(outDir, `icon${size}.png`), renderShieldPng(size));
}
console.log("[x-signal-filter] Generated 16/48/128 PNG icons.");
