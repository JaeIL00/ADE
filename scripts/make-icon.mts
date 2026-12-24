// 앱 아이콘 생성 (M5-05): 1024px PNG — 둥근 사각형 그라데이션 + 괄호 기호. electron-builder가 icns로 변환
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SIZE = 1024;
const CRC_TABLE = Array.from({ length: 256 }, (_, n) =>
  Array.from({ length: 8 }).reduce<number>((c) => (c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1), n),
);
const crc32 = (bytes: Buffer): number =>
  (bytes.reduce((crc, byte) => (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
};

// macOS 아이콘 격자: 824px 둥근 사각형(가장자리 100px 여백), 모서리 반경 185px
const inRoundedRect = (x: number, y: number): boolean => {
  const [min, max, r] = [100, 924, 185];
  const cx = Math.min(Math.max(x, min + r), max - r);
  const cy = Math.min(Math.max(y, min + r), max - r);
  return x >= min && x <= max && y >= min && y <= max && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

// 기호: 가운데 "< / >" 느낌의 두 꺾쇠 + 사선 (코드 도구)
const onGlyph = (x: number, y: number): boolean => {
  const t = 34;
  const nearSegment = (x1: number, y1: number, x2: number, y2: number): boolean => {
    const [dx, dy] = [x2 - x1, y2 - y1];
    const k = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    return (x - (x1 + k * dx)) ** 2 + (y - (y1 + k * dy)) ** 2 <= t * t;
  };
  return (
    nearSegment(400, 380, 290, 512) ||
    nearSegment(290, 512, 400, 644) ||
    nearSegment(624, 380, 734, 512) ||
    nearSegment(734, 512, 624, 644) ||
    nearSegment(560, 350, 464, 674)
  );
};

// 주황(Claude) → 진한 주황 세로 그라데이션, 기호는 흰색
const pixel = (x: number, y: number): readonly number[] => {
  const k = y / SIZE;
  return !inRoundedRect(x, y)
    ? [0, 0, 0, 0]
    : onGlyph(x, y)
      ? [255, 255, 255, 255]
      : [Math.round(232 - 40 * k), Math.round(120 - 45 * k), Math.round(80 - 30 * k), 255];
};

const raw = Buffer.concat(
  Array.from({ length: SIZE }, (_, y) =>
    Buffer.from([0, ...Array.from({ length: SIZE }, (_, x) => pixel(x, y)).flat()]),
  ),
);
const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header.writeUInt8(8, 8); // 비트 깊이
header.writeUInt8(6, 9); // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync("resources/icon.png", png);
console.log(`resources/icon.png ${png.length} bytes`);
