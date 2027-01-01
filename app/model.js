// Moteur commun, indépendant du modèle de fiche : conversion Foundry CSB ⇄ fiche de l'app,
// personnage vierge, dés Fate, utilitaires. Ce qui dépend du modèle est dans systems/.
// Module pur, sans DOM : testable avec Node (voir test-model.js).

export const APP_FORMAT = "ficherpg-sheet";
// Clé des données propres à l'app dans actor.flags (Foundry conserve les flags inconnus)
export const FOUNDRY_FLAG = "ficherpg";

export const num = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// --- Textes ----------------------------------------------------------------
const stripHtml = (html) => String(html ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
export const isBlankHtml = (html) => !stripHtml(html);
export const htmlToTextLength = (html) => stripHtml(html).length;

const escHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const textToHtml = (text) =>
  String(text ?? "")
    .split("\n")
    .map((l) => (l.trim() ? `<p>${escHtml(l)}</p>` : ""))
    .join("");

// Branches regroupées avec leur nombre de niveaux : [["Reflet", 2], ["Flux", 1]]
export function branchCounts(names) {
  const m = new Map();
  for (const n of names) if (n) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m];
}

// Portrait : seulement une image encodée (les fiches peuvent venir d'autres personnes)
const PORTRAIT_RE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;
export const isSafePortrait = (v) => typeof v === "string" && v.length < 2_000_000 && PORTRAIT_RE.test(v);

// Données propres à l'app, en plus des valeurs de la fiche : couleur, compteurs des passifs, journal,
// illustrations des organes. Relues avec contrôle (une fiche peut venir de quelqu'un d'autre).
const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
export const isColor = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
export const EXTRA_KEYS = ["color", "colorAuto", "uses", "journal", "art"];
export function cleanExtras(x) {
  const o = {};
  if (!plain(x)) return o;
  if (isColor(x.color)) {
    o.color = x.color;
    if (x.colorAuto === true) o.colorAuto = true;
  }
  const pick = (v, ok) => Object.fromEntries(Object.entries(plain(v) ? v : {}).filter(([k, y]) => /^\w+$/.test(k) && ok(y)));
  const uses = pick(x.uses, (n) => Number.isInteger(n) && n > 0 && n < 100);
  if (Object.keys(uses).length) o.uses = uses;
  const art = pick(x.art, isSafePortrait);
  if (Object.keys(art).length) o.art = art;
  const journal = (Array.isArray(x.journal) ? x.journal : [])
    .filter((e) => plain(e) && typeof e.text === "string" && Number.isFinite(e.t))
    .map((e) => ({ id: typeof e.id === "string" && /^[a-f\d]{16}$/i.test(e.id) ? e.id : newId(), t: e.t, kind: e.kind === "level" ? "level" : "note", text: e.text }));
  if (journal.length) o.journal = journal;
  return o;
}

// --- Identifiants ----------------------------------------------------------
export function newId() {
  const b = new Uint8Array(8);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

// Identifiant au format Foundry (16 caractères alphanumériques)
export function foundryId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => chars[x % chars.length]).join("");
}

// --- Foundry ⇄ app ---------------------------------------------------------

// Convertit un acteur Foundry CSB (export JSON) en fiche de l'app, selon le modèle S.
export function fromCSB(actor, S) {
  if (!actor || typeof actor !== "object" || !actor.system || typeof actor.system.props !== "object") {
    throw new Error("Ce JSON n'est pas un personnage Custom System Builder (system.props introuvable).");
  }
  const props = structuredClone(actor.system.props);
  let items = S.itemsFromActor(actor, props);
  // Fiche déjà passée par l'app : inventaire et portrait tels qu'édités dans l'app
  const appFlags = actor.flags?.[FOUNDRY_FLAG];
  if (Array.isArray(appFlags?.items)) items = structuredClone(appFlags.items);
  for (const k of S.INVENTORY.dropKeys) delete props[k];
  S.propsFromActor?.(props);

  const now = Date.now();
  const sheet = {
    id: newId(),
    system: S.id,
    name: actor.name || "Sans nom",
    sourceId: actor._id ?? null,
    template: actor.system.template ?? null,
    props,
    items,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
  if (isSafePortrait(appFlags?.portrait)) sheet.portrait = appFlags.portrait;
  Object.assign(sheet, cleanExtras(appFlags));
  return sheet;
}

// Export au format de l'app (fiches sans acteur Foundry d'origine)
export function exportSheet(sheet) {
  return { format: APP_FORMAT, version: 1, exportedAt: new Date().toISOString(), sheet };
}

// Export compatible Foundry : l'acteur d'origine, avec les valeurs de la fiche réinjectées.
// Réimportable dans Foundry (clic droit sur l'acteur → « Importer des données ») et dans l'app.
export function toFoundry(sheet, original, S = null) {
  const actor = structuredClone(original);
  actor.name = sheet.name;
  // Les clés retirées à l'import (inventaire…) restent celles d'origine
  actor.system.props = { ...actor.system.props, ...(S?.propsToActor ?? ((p) => p))(structuredClone(sheet.props)) };
  const flag = { version: 1, exportedAt: new Date().toISOString(), items: structuredClone(sheet.items) };
  if (sheet.portrait) flag.portrait = sheet.portrait;
  Object.assign(flag, structuredClone(cleanExtras(sheet)));
  actor.flags = { ...actor.flags, [FOUNDRY_FLAG]: flag };
  return actor;
}

// --- Personnage vierge -----------------------------------------------------

// Valeurs par défaut déclarées dans l'arbre de composants CSB (defaultValue, bouton radio coché par défaut)
export function csbDefaults(actor) {
  const defs = {};
  const walk = (c) => {
    if (!c || typeof c !== "object") return;
    if (Array.isArray(c)) return c.forEach(walk);
    if (c.key && c.type) {
      if (c.type === "radioButton") {
        if (c.defaultChecked) defs[c.group] = c.value;
      } else if (c.defaultValue !== undefined && c.defaultValue !== "") defs[c.key] = c.defaultValue;
    }
    Object.values(c).forEach(walk);
  };
  walk(actor.system?.header);
  walk(actor.system?.body);
  return defs;
}

const DEFAULT_IMG = "icons/svg/mystery-man.svg";

// Vide un acteur CSB de tout ce qui appartient au personnage, en gardant le modèle et sa mise en page.
// keep : clés de props propres au modèle (listes…) à conserver telles quelles.
export function blankActor(actor, keep = []) {
  const a = structuredClone(actor);
  const defs = csbDefaults(a);
  const kept = new Set(keep);
  const props = {};
  for (const [k, v] of Object.entries(a.system.props)) {
    if (kept.has(k)) props[k] = v;
    else if (k in defs) props[k] = defs[k];
    else if (typeof v === "boolean") props[k] = false;
    else if (typeof v === "number") props[k] = 0;
    else if (v && typeof v === "object") props[k] = {};
    else if (/^-?\d+$/.test(String(v))) props[k] = "0";
    else props[k] = "";
  }
  a.system.props = props;
  a.name = "Nouveau personnage";
  a._id = foundryId();
  a.img = DEFAULT_IMG;
  a.items = [];
  a.effects = [];
  a.folder = null;
  a.ownership = { default: 0 };
  a.flags = a.flags?.["custom-system-builder"] ? { "custom-system-builder": a.flags["custom-system-builder"] } : {};
  if (a.prototypeToken) {
    a.prototypeToken.name = a.name;
    a.prototypeToken.flags = {};
    if (a.prototypeToken.texture) a.prototypeToken.texture.src = DEFAULT_IMG;
  }
  const st = a._stats ?? {};
  a._stats = { coreVersion: st.coreVersion, systemId: st.systemId, systemVersion: st.systemVersion };
  return a;
}

// --- Dés Fate --------------------------------------------------------------
export const FATE_DICE = 4;

export function rollFateDie() {
  const b = new Uint32Array(1);
  // Rejet pour éviter tout biais de modulo
  do globalThis.crypto.getRandomValues(b);
  while (b[0] >= 4294967295 - (4294967295 % 3));
  return (b[0] % 3) - 1; // -1, 0, +1
}

export function rollFate(n = FATE_DICE) {
  return Array.from({ length: n }, rollFateDie);
}

export const diceSum = (dice) => dice.reduce((a, b) => a + b, 0);
export const rollTotal = (r) => diceSum(r.dice) + r.base + r.mod;

// Crée un jet : 4dF + valeur (+ modificateur ponctuel)
export function makeRoll({ label, skill = null, base = 0, mod = 0 }) {
  const dice = rollFate();
  return { id: newId(), t: Date.now(), label, skill, base, mod, dice, orig: [...dice], log: [] };
}

export const signed = (n) => (n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0");
export const faceSymbol = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
