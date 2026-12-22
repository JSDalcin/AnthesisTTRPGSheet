// Partage d'une fiche par QR code, d'un téléphone à l'autre, sans internet.
//
// Pour rester lisible par une caméra, on n'envoie que ce qui diffère du personnage vierge du modèle,
// compressé (deflate), encodé en base45 (le jeu de caractères du mode « alphanumérique » des QR codes,
// le plus compact), puis découpé en plusieurs QR codes qui défilent.
// Format d'un QR : « FR1:<lot>:<n°>:<total>:<données> ».
// Module sans DOM (sauf CompressionStream, disponible dans Node ≥ 18 et dans Chrome).

import { foundryId, FOUNDRY_FLAG } from "./model.js";

export const CHUNK_SIZE = 700; // caractères de données par QR code (≈ version 16 en correction M)
const PREFIX = "FR1";

// --- base45 (RFC 9285) -----------------------------------------------------
const B45 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

export function base45Encode(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let x = bytes[i] * 256 + bytes[i + 1];
      const c = x % 45; x = (x - c) / 45;
      const d = x % 45; const e = (x - d) / 45;
      out += B45[c] + B45[d] + B45[e];
    } else {
      const x = bytes[i];
      out += B45[x % 45] + B45[Math.floor(x / 45)];
    }
  }
  return out;
}

export function base45Decode(str) {
  const vals = [...str].map((ch) => {
    const v = B45.indexOf(ch);
    if (v < 0) throw new Error("QR code invalide (caractère inattendu).");
    return v;
  });
  const out = [];
  for (let i = 0; i < vals.length; i += 3) {
    if (i + 2 < vals.length) {
      const x = vals[i] + vals[i + 1] * 45 + vals[i + 2] * 2025;
      if (x > 65535) throw new Error("QR code invalide.");
      out.push(x >> 8, x & 255);
    } else {
      const x = vals[i] + vals[i + 1] * 45;
      if (x > 255) throw new Error("QR code invalide.");
      out.push(x);
    }
  }
  return new Uint8Array(out);
}

// --- Compression -----------------------------------------------------------
async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
const deflate = (bytes) => pipe(bytes, new CompressionStream("deflate-raw"));
const inflate = (bytes) => pipe(bytes, new DecompressionStream("deflate-raw"));

// --- Fiche → contenu à partager --------------------------------------------
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Contenu compact d'une fiche : seulement les valeurs qui diffèrent du personnage vierge du modèle.
// Le portrait et l'historique des jets ne sont pas partagés (trop volumineux / personnels).
export function packSheet(sheet, S, blank) {
  const base = blank.system.props;
  const p = {};
  for (const [k, v] of Object.entries(sheet.props)) if (!same(v, base[k])) p[k] = v;
  const payload = { s: S.id, n: sheet.name, p };
  if (sheet.sourceId) payload.id = sheet.sourceId;
  const items = sheet.items.map(({ name, category, value, description }) => {
    const it = { n: name };
    if (category) it.c = category;
    if (value !== "" && value != null) it.v = value;
    if (description) it.d = description;
    return it;
  });
  if (items.length) payload.i = items;
  return payload;
}

// Reconstruit un acteur Foundry complet à partir du vierge du modèle et du contenu reçu
export function unpackToActor(payload, blank) {
  const a = structuredClone(blank);
  a._id = payload.id || foundryId();
  a.name = payload.n || "Fiche partagée";
  if (a.prototypeToken) a.prototypeToken.name = a.name;
  a.system.props = { ...a.system.props, ...payload.p };
  const items = (payload.i ?? []).map((it, j) => ({
    id: `qr${j}`,
    name: it.n || "Objet",
    category: it.c ?? "",
    value: it.v ?? "",
    description: it.d ?? "",
  }));
  a.flags = { ...a.flags, [FOUNDRY_FLAG]: { version: 1, items } };
  return a;
}

// --- Découpage en QR codes -------------------------------------------------
const lotId = () => {
  const b = new Uint8Array(4);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => B45[x % 36]).join(""); // chiffres et lettres uniquement
};

export async function encodeChunks(payload, size = CHUNK_SIZE) {
  const data = base45Encode(await deflate(new TextEncoder().encode(JSON.stringify(payload))));
  const total = Math.max(1, Math.ceil(data.length / size));
  const per = Math.ceil(data.length / total); // morceaux de taille égale
  const lot = lotId();
  return Array.from({ length: total }, (_, k) => `${PREFIX}:${lot}:${k + 1}:${total}:${data.slice(k * per, (k + 1) * per)}`);
}

// Analyse le texte d'un QR code ; null si ce n'est pas un QR de l'app
export function parseChunk(text) {
  const m = /^FR1:([0-9A-Z]{4}):(\d+):(\d+):(.*)$/s.exec(String(text ?? ""));
  if (!m) return null;
  const k = Number(m[2]);
  const total = Number(m[3]);
  if (!k || !total || k > total) return null;
  return { lot: m[1], k, total, data: m[4] };
}

// Réception progressive : on garde les morceaux d'un même lot jusqu'à les avoir tous
export class ChunkCollector {
  constructor() {
    this.lot = null;
    this.total = 0;
    this.parts = new Map();
  }
  // Renvoie true si le morceau est nouveau
  add(text) {
    const c = parseChunk(text);
    if (!c) return false;
    if (c.lot !== this.lot) {
      this.lot = c.lot;
      this.total = c.total;
      this.parts = new Map();
    }
    if (this.parts.has(c.k)) return false;
    this.parts.set(c.k, c.data);
    return true;
  }
  get received() {
    return this.parts.size;
  }
  get complete() {
    return this.total > 0 && this.parts.size === this.total;
  }
  async payload() {
    const data = Array.from({ length: this.total }, (_, i) => this.parts.get(i + 1)).join("");
    let json;
    try {
      json = new TextDecoder().decode(await inflate(base45Decode(data)));
    } catch {
      throw new Error("QR codes illisibles ou incomplets : recommence le scan.");
    }
    const payload = JSON.parse(json);
    if (!payload?.p || typeof payload.p !== "object") throw new Error("Ce QR code ne contient pas de fiche.");
    return payload;
  }
}
