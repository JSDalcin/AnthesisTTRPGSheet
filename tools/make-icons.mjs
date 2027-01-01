// Génère les icônes de la PWA : icon.svg et les PNG (Chrome Android en a besoin pour installer l'app).
// Dessin : la fleur d'un passif épanoui (voir `emblem` dans app/app.js). Usage : node tools/make-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BG = "#16141a", PETAL = "#7d6847", GOLD = "#c9a45c", CORE = "#1b1710";
// Formes de l'arrière vers l'avant, au centre (0,0) d'un carré de 60 : couronnes de pétales puis cœur
const PETALS = [
  { n: 8, d: 13, rx: 4.9, ry: 6.9, fill: GOLD },
  { n: 8, d: 13, rx: 4.1, ry: 6.1, fill: PETAL },
  { n: 8, d: 7, rx: 2.2, ry: 4.2, fill: GOLD },
];
const HEART = 3.6;
// La version « maskable » est rognée par Android : fleur plus petite, fond plein
const SCALE = { any: 10.4, maskable: 8.4 };

const svg = () => {
  const ring = ({ n, d, rx, ry, fill }) =>
    `    <g fill="${fill}">${Array.from({ length: n }, (_, i) => `<ellipse transform="rotate(${(360 * i) / n})" cy="${-d}" rx="${rx}" ry="${ry}"/>`).join("")}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="${BG}"/>
  <g transform="translate(256 256) scale(${SCALE.any})">
${PETALS.map(ring).join("\n")}
    <circle r="${HEART}" fill="${CORE}"/>
  </g>
</svg>
`;
};

const inRR = (x, y, x0, y0, w, h, r) => {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r), cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inPetals = ({ n, d, rx, ry }, x, y) => {
  // Ramène le point dans le pétale le plus proche de la verticale
  const step = (2 * Math.PI) / n, a = Math.atan2(x, -y), k = a - Math.round(a / step) * step, r = Math.hypot(x, y);
  return ((r * Math.sin(k)) / rx) ** 2 + ((r * Math.cos(k) - d) / ry) ** 2 <= 1;
};
const C = { bg: hex(BG), core: hex(CORE) };
const FILLS = PETALS.map((p) => hex(p.fill));
// Couleur d'un point (coordonnées du SVG 512×512) ; null = transparent
function color(px, py, maskable) {
  const s = maskable ? SCALE.maskable : SCALE.any, x = (px - 256) / s, y = (py - 256) / s, r = Math.hypot(x, y);
  if (r <= HEART) return C.core;
  for (let i = PETALS.length - 1; i >= 0; i--) if (inPetals(PETALS[i], x, y)) return FILLS[i];
  return maskable || inRR(px, py, 0, 0, 512, 512, 96) ? C.bg : null;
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
writeFileSync(new URL("icon.svg", out), svg());
console.log("Icônes générées dans app/");
