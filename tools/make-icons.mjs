// Génère les icônes PNG de la PWA (Chrome Android en a besoin pour installer l'app)
// à partir du même dessin que app/icon.svg. Usage : node tools/make-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BG = hex("#16141a"), CARD = hex("#221f27"), GOLD = hex("#c9a45c");
const inRR = (x, y, x0, y0, w, h, r) => {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r), cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const BARS = [[166, 176, 70, 20], [191, 151, 20, 70], [276, 176, 70, 20], [166, 316, 70, 20], [276, 316, 70, 20], [301, 291, 20, 70]];
// Couleur d'un point (coordonnées du SVG 512×512) ; null = transparent
function color(x, y, maskable) {
  if (BARS.some(([a, b, w, h]) => inRR(x, y, a, b, w, h, 6))) return GOLD;
  if (inRR(x, y, 126, 126, 260, 260, 38)) return CARD;
  if (inRR(x, y, 106, 106, 300, 300, 58)) return GOLD; // contour de 20
  if (maskable || inRR(x, y, 0, 0, 512, 512, 96)) return BG;
  return null;
}
function png(size, maskable) {
  const SS = 4, k = 512 / size, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const c = color((px + (sx + 0.5) / SS) * k, (py + (sy + 0.5) / SS) * k, maskable);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a * 255) / (SS * SS);
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
const out = new URL("../app/", import.meta.url);
for (const [name, size, m] of [["icon-192.png", 192, false], ["icon-512.png", 512, false], ["icon-maskable-512.png", 512, true], ["apple-touch-icon.png", 180, true]])
  writeFileSync(new URL(name, out), png(size, m));
console.log("Icônes générées dans app/");
