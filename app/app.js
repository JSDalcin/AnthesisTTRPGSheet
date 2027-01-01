// FicheRPG — mode Joueur : coffre de fiches, fiche mobile, lancers 4dF avec historique.
import * as M from "./model.js";
import * as I from "./systems/index.js";
import * as Sh from "./share.js";
import * as AI from "./ai.js";
import * as X from "./extras.js";
import * as F from "./foundry.js";
import * as L from "./link.js";
import { store, embedded } from "./store.js";
import { sanitize } from "./html.js";
import qrcode from "./vendor/qrcode.js";

// Modèle de fiche (systems/) de ce qui est affiché : fiche ouverte, création en cours, sinon défaut.
// Mis à jour avant chaque rendu et chaque action (voir syncSystem).
let S = I.DEFAULT_SYSTEM;
function syncSystem() {
  S = ui.view === "wizard" && ui.wizard ? ui.wizard.S : (ui.view === "sheet" || ui.view === "chronicle") && current() ? I.systemOf(current()) : I.DEFAULT_SYSTEM;
}

const STORAGE_KEY = "ficherpg.sheets.v1";
const PINNED_KEY = "ficherpg.sheets.pinned";
const RECENT_KEY = "ficherpg.sheets.recent";
const HISTORY_MAX = 200;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// --- Stockage --------------------------------------------------------------
function loadSheets() {
  try {
    const list = JSON.parse(store.getItem(STORAGE_KEY));
    if (!Array.isArray(list)) return [];
    for (const s of list) {
      s.system ??= I.DEFAULT_SYSTEM.id; // fiches d'avant les modèles
      if (s.props) I.systemOf(s).propsFromActor?.(s.props);
    }
    return list;
  } catch {
    return [];
  }
}
let sheets = loadSheets();
const readIdList = (key) => {
  try {
    const value = JSON.parse(store.getItem(key));
    return Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
};
const pinnedIds = new Set(readIdList(PINNED_KEY));
let recentIds = readIdList(RECENT_KEY);
const saveIdList = (key, ids) => {
  try {
    store.setItem(key, JSON.stringify(ids));
  } catch {}
};
function rememberRecent(id) {
  recentIds = [id, ...recentIds.filter((x) => x !== id)].slice(0, 12);
  saveIdList(RECENT_KEY, recentIds);
}

// Acteur Foundry d'origine, stocké à part (plus lourd) pour l'export compatible Foundry.
const foundryKey = (id) => `ficherpg.foundry.${id}`;
function loadFoundry(id) {
  try {
    return JSON.parse(store.getItem(foundryKey(id)));
  } catch {
    return null;
  }
}
function saveFoundry(id, actor) {
  try {
    store.setItem(foundryKey(id), JSON.stringify(F.slimActor(I.systemOf(sheets.find((s) => s.id === id)), actor)));
    return true;
  } catch (e) {
    toast("Stockage plein : l'export Foundry ne sera pas disponible pour cette fiche");
    return false;
  }
}
// Export Foundry possible : acteur d'origine gardé, ou modèle dont on a le vierge
const canExport = (s) => I.systemOf(s).slimStore || store.getItem(foundryKey(s.id)) !== null;

let link = null; // lien en direct avec Foundry (link.js), si l'app a été ouverte depuis le module

function persistAll() {
  clearUndo();
  link?.changed(() => sheets);
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(sheets));
  } catch (e) {
    toast("Impossible d'enregistrer : " + e.message);
  }
}
function persist() {
  clearUndo();
  link?.changed(() => sheets);
  const s = current();
  if (s) s.updatedAt = Date.now();
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(sheets));
  } catch (e) {
    toast("Impossible d'enregistrer : " + e.message);
  }
}

// --- État de l'interface ---------------------------------------------------
const ui = {
  view: "vault", // vault | sheet
  sheetId: null,
  tab: "skills",
  edit: false,
  mod: 0, // modificateur ponctuel du prochain jet
  roll: null, // id du jet affiché
  dieMenu: null, // index du dé sélectionné
  paste: false,
  qr: null, // partage en cours : { name, chunks, k, paused }
  scan: null, // scan en cours : { received, total }
  rich: null, // clé du texte en cours d'édition
  openPowers: new Set(), // pouvoirs dépliés
  wizard: null, // création guidée : { step, d }
  ai: null, // suggestions de l'IA : { kind, i, b, loading, items, error, seq }
  aiSettings: false, // réglage de la clé API
  filter: "all", // catégorie affichée dans le coffre : all | character | ship
  collection: "all", // all | recent | pinned
  search: "",
  folderFor: null, // id de la fiche dont on choisit le dossier
  menuFor: null, // id de la fiche dont le menu ⋯ est ouvert
  restore: null, // sauvegarde relue, en attente de confirmation
  group: null, // vue de groupe : { folder ("*" = tous), mode: state | links, et pour la carte : focus, depth, rank, moved, box ; from = fiche d'où elle a été ouverte }
  reset: false, // fenêtre « Nouvelle séance »
  host: embedded ? { ready: false, can: {} } : null, // affichée dans Foundry : droits du joueur (voir store.js)
  bloom: null, // compétence dont le passif vient de s'éveiller (animation jouée une fois)
  freshRoll: null, // jet dont l'animation reste à jouer
  imageFor: null, // clé de l'organe à illustrer ; null = portrait
  journal: "", // note de journal en cours d'écriture
  journalDate: "", // sa date, si ce n'est pas aujourd'hui (aaaa-mm-jj)
};

// Dossiers du coffre : nom libre gardé dans la fiche (sheet.folder), local au téléphone
const CLOSED_KEY = "ficherpg.folders.closed";
let closedFolders = new Set();
try {
  closedFolders = new Set(JSON.parse(store.getItem(CLOSED_KEY)) ?? []);
} catch {}
const saveClosed = () => {
  try {
    store.setItem(CLOSED_KEY, JSON.stringify([...closedFolders]));
  } catch {}
};
const folderOf = (s) => (typeof s.folder === "string" ? s.folder.trim() : "");
// Les jetons d'un combat de Foundry sont des fiches de passage : hors du coffre
const vaultSheets = () => sheets.filter((s) => !s.token);
const folderNames = () => [...new Set(sheets.map(folderOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
const kindOf = (s) => (I.systemOf(s).kind === "ship" ? "ship" : "character");

// --- Assistant IA : clé API du MJ, gardée sur ce téléphone ----------------
const aiKey = () => store.getItem(AI.KEY_STORAGE) || "";
const current = () => sheets.find((s) => s.id === ui.sheetId);

const TABS = [
  ["skills", "Compétences", "skills"],
  ["health", "Santé", "health"],
  ["powers", "Pouvoirs", "powers"],
  ["growth", "Évolution", "growth"],
  ["perso", "Perso", "perso"],
  ["history", "Jets", "dice"],
];

// --- Thème : Nuit (par défaut) ou Herbier, clair ; choisi sur chaque appareil ---
const THEME_KEY = "ficherpg.theme";
let lightTheme = false;
function useTheme(name) {
  lightTheme = name === "herbier";
  document.documentElement.dataset.theme = lightTheme ? "herbier" : "nuit";
  $('meta[name="theme-color"]')?.setAttribute("content", lightTheme ? "#efe6d2" : "#16141a");
}
useTheme(store.getItem(THEME_KEY));

// --- HTML importé : nettoyage (les fiches peuvent venir d'autres joueurs) ---
function htmlToText(html) {
  const marked = String(html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n");
  const doc = new DOMParser().parseFromString(marked, "text/html");
  return doc.body.textContent.replace(/\n{3,}/g, "\n\n").trim();
}
const textToHtml = (text) =>
  String(text ?? "")
    .split("\n")
    .map((l) => (l.trim() ? `<p>${esc(l)}</p>` : ""))
    .join("");

// Valeur d'une prop par chemin : "Physique" ou, pour les listes du nef, "Voilures.0.slots"
const getPath = (o, path) => path.split(".").reduce((x, k) => x?.[k], o);
function setPath(o, path, v) {
  const ks = path.split(".");
  let x = o;
  for (const k of ks.slice(0, -1)) {
    if (x[k] == null || typeof x[k] !== "object") return;
    x = x[k];
  }
  x[ks.at(-1)] = v;
}

// --- Icônes au trait (SVG), une seule famille pour toute l'app ---
const ICONS = {
  skills: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z"/>',
  health: '<path d="M12 20C5 15.500 3.500 11.800 3.500 9A4.300 4.300 0 0 1 12 7.500 4.300 4.300 0 0 1 20.500 9c0 2.800-1.500 6.500-8.500 11z"/>',
  powers: '<path d="M12 3c.8 5.300 3.200 8 8.500 9-5.300 1-7.700 3.700-8.500 9-.8-5.300-3.200-8-8.500-9 5.300-1 7.700-3.700 8.500-9z"/>',
  growth: '<path d="M12 21v-9"/><path d="M12 13c0-4 2.800-6.500 8-6.500 0 4.500-3 6.500-8 6.500z"/><path d="M12 10.500C12 6.800 9.500 4 4 4c0 4.300 3 6.500 8 6.500z"/>',
  perso: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.8-4.200 3.600-6 7.500-6s6.700 1.800 7.500 6"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.500"/><path d="M8 9h3M9.500 7.500v3M13 15h3"/>',
  hull: '<path d="M3 12.500h18c-.8 4.500-3.800 7-9 7s-8.200-2.500-9-7z"/><path d="M12 12.500V4M12 5l5.500 3.200L12 10"/>',
  sails: '<path d="M11 3.500V18H4c1-6 3.500-11 7-14.500z"/><path d="M14 7.500c3 2.500 5 6 6 10.500h-6z"/><path d="M4 21h16"/>',
  nav: '<circle cx="12" cy="12" r="8.500"/><path d="M15.800 8.200l-2.300 5.300-5.300 2.300 2.300-5.300z"/>',
  arsenal: '<path d="M5 20C4 11 9 4.500 20 4c.3 10-5 15.500-13 14.500"/><path d="M5 20c2-5 5-8 9.500-10"/>',
  star: '<path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z"/>',
  more: '<circle cx="5.500" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18.500" cy="12" r=".9"/>',
  edit: '<path d="M4 20l1-4.200L16 4.800a1.700 1.700 0 0 1 2.400 0l.8.8a1.700 1.700 0 0 1 0 2.400L8.200 19z"/><path d="M14.200 6.600l3.200 3.200"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M14.500 5l-7 7 7 7"/>',
  down: '<path d="M6 9.500l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  sync: '<path d="M19.500 9.500A8 8 0 0 0 5 8M4.500 14.500A8 8 0 0 0 19 16"/><path d="M5 4v4h4M19 20v-4h-4"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
};
const icon = (name, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// --- Petits composants -----------------------------------------------------
const pips = (v, max, cls = "") =>
  `<span class="pips ${cls}" role="img" aria-label="${v} sur ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? "on" : ""}"></i>`).join("")}</span>`;

const meter = (v, max) =>
  `<div class="meter" role="meter" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="${max}"><span style="width:${max ? Math.round((100 * M.clamp(v, 0, max)) / max) : 0}%"></span></div>`;

const stepper = (key, v, min, max) => `<div class="stepper">
  <button data-act="step" data-key="${key}" data-d="-1" data-min="${min}" data-max="${max}" ${v <= min ? "disabled" : ""} aria-label="Diminuer">−</button>
  <output>${v}</output>
  <button data-act="step" data-key="${key}" data-d="1" data-min="${min}" data-max="${max}" ${v >= max ? "disabled" : ""} aria-label="Augmenter">+</button>
</div>`;

const skillSelect = (key, value) => `<select data-bind="${key}">
  <option value="">—</option>
  ${S.SKILLS.map((s) => `<option value="${s.key}" ${s.key === value ? "selected" : ""}>${s.label}</option>`).join("")}
</select>`;

function rich(s, key, editable, empty = "—") {
  const html = s.props[key];
  if (ui.rich === key) {
    return `<div class="rich-edit">
      <textarea data-richedit="${key}" rows="7">${esc(htmlToText(html))}</textarea>
      <div class="row-actions">
        <button class="primary" data-act="rich-save" data-key="${key}">Enregistrer</button>
        <button data-act="rich-cancel">Annuler</button>
      </div></div>`;
  }
  const body = M.isBlankHtml(html) ? `<p class="muted">${esc(empty)}</p>` : sanitize(html);
  return `<div class="rich">${body}${editable ? `<button class="ghost small" data-act="rich-edit" data-key="${key}">Modifier</button>` : ""}</div>`;
}

// Avatar du coffre : portrait s'il y en a un, sinon initiales
const avatar = (s) =>
  M.isSafePortrait(s.portrait) ? `<img class="avatar" src="${s.portrait}" alt="">` : `<span class="avatar">${esc(initials(s.name))}</span>`;

const initials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// --- Vues : coffre ---------------------------------------------------------
function cardInfo(s) {
  const sys = I.systemOf(s);
  if (sys.kind === "ship") return `Nef · ${sys.cardInfo(s.props)}`;
  return `${sys === I.DEFAULT_SYSTEM ? "" : sys.short + " · "}Initiative ${sys.initiative(s.props)}`;
}
function sheetCard(s) {
  const pinned = pinnedIds.has(s.id);
  return `<article class="sheet-card" style="${themeVars(s)}">
      <button class="sheet-open" data-act="open" data-id="${esc(s.id)}">
        ${avatar(s)}
        <strong>${esc(s.name)}</strong>
        <small>${esc(cardInfo(s))}</small>
      </button>
      <button class="icon pin-button ${pinned ? "on" : ""}" data-act="pin" data-id="${esc(s.id)}" aria-label="${pinned ? "Désépingler" : "Épingler"} ${esc(s.name)}" aria-pressed="${pinned}" title="${pinned ? "Désépingler" : "Épingler"}">${icon("star")}</button>
      <button class="icon menu-button" data-act="sheet-menu" data-id="${esc(s.id)}" aria-label="Actions pour ${esc(s.name)}" title="Actions">${icon("more")}</button>
    </article>`;
}

// Recherche sans tenir compte de la casse ni des accents
const searchable = (x) => String(x).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Liste des fiches, séparée du champ de recherche pour être mise à jour pendant la frappe
function vaultResults() {
  let shown = vaultSheets().filter((s) => ui.filter === "all" || kindOf(s) === ui.filter);
  if (ui.collection === "pinned") shown = shown.filter((s) => pinnedIds.has(s.id));
  if (ui.collection === "recent") {
    const order = new Map(recentIds.map((id, i) => [id, i]));
    shown = shown.filter((s) => order.has(s.id)).sort((a, b) => order.get(a.id) - order.get(b.id));
  }
  const query = searchable(ui.search.trim());
  if (query && shown.length) {
    shown = shown.filter((s) => searchable(`${s.name} ${folderOf(s)}`).includes(query));
    if (!shown.length) return `<p class="empty">Aucune fiche ne correspond à la recherche.</p>`;
  }
  if (!shown.length)
    return `<p class="empty">${{ pinned: "Aucune fiche épinglée. Touche l'étoile d'une fiche pour l'épingler.", recent: "Aucune fiche récemment ouverte." }[ui.collection] ?? "Aucune fiche."}</p>`;
  const grid = (list) => `<div class="sheet-grid">${list.map(sheetCard).join("")}</div>`;
  if (ui.collection !== "all") return grid(shown);
  const names = [...new Set(shown.map(folderOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const group = (name, list) => {
    // Pendant une recherche, les dossiers repliés ne doivent pas cacher les résultats
    if (query) return `<h3 class="sub">${esc(name)}</h3>${grid(list)}`;
    const closed = closedFolders.has(name);
    return `<section class="folder">
      <div class="folder-head">
        <button class="folder-toggle" data-act="folder-toggle" data-f="${esc(name)}" aria-expanded="${!closed}">${icon("down", closed ? "turned" : "")}${esc(name)} <small>${list.length}</small></button>
        ${list.some((s) => kindOf(s) === "character") ? `<button class="ghost small" data-act="group-open" data-f="${esc(name)}">Groupe</button>` : ""}
        ${ui.host ? "" : `<button class="ghost small" data-act="folder-rename" data-f="${esc(name)}">Renommer</button>`}
      </div>
      ${closed ? "" : grid(list)}
    </section>`;
  };
  const loose = shown.filter((s) => !folderOf(s));
  return names.map((n) => group(n, shown.filter((s) => folderOf(s) === n))).join("") +
    (loose.length ? (names.length ? `<h3 class="sub">Sans dossier</h3>` : "") + grid(loose) : "");
}

// Dans Foundry, les fiches et leurs dossiers sont ceux du monde : ils se gèrent là-bas
function vaultActions() {
  const create = `<button class="primary" data-act="wiz-start">${icon("plus")}Créer un personnage</button>`;
  const ship = `<button data-act="ship-new">${icon("plus")}Créer un nef</button>`;
  const ai = `<button class="ghost" data-act="ai-settings">Assistant IA${aiKey() ? " · activé" : ""}</button>`;
  if (ui.host) return `<div class="import-actions">${ui.host.can.create ? create + ship : ""}<button data-act="vault-sync">${icon("sync")}Synchroniser mon coffre</button>${ai}${ui.host.can.close ? `<button class="ghost" data-act="host-close">Voir Foundry</button>` : ""}</div>`;
  return `<div class="import-actions">
      ${create}
      ${ship}
      <button class="ghost" data-act="import">Importer un fichier</button>
      <button class="ghost" data-act="qr-scan">Scanner un QR</button>
      <button class="ghost" data-act="paste">Coller du JSON</button>
      ${ai}
    </div>
    ${sheets.length ? `<section class="card backup-card"><div><h2>Sauvegarde du coffre</h2><small>${backupAge()}</small></div><button data-act="backup">Tout sauvegarder</button></section>` : ""}`;
}

function vaultView() {
  const sheets = vaultSheets();
  const kinds = new Set(sheets.map(kindOf));
  if (kinds.size < 2) ui.filter = "all"; // une seule catégorie : pas de filtre
  const count = (k) => sheets.filter((s) => kindOf(s) === k).length;
  const filters =
    kinds.size > 1
      ? `<div class="seg vault-filter">${[["all", `Tout (${sheets.length})`], ["character", `Personnages (${count("character")})`], ["ship", `Nefs (${count("ship")})`]]
          .map(([k, l]) => `<button data-act="vault-filter" data-v="${k}" class="${ui.filter === k ? "on" : ""}">${l}</button>`)
          .join("")}</div>`
      : "";
  const collectionFilter = sheets.length
    ? `<div class="seg vault-collection">${[["all", "Toutes"], ["recent", "Récentes"], ["pinned", `Épinglées (${pinnedIds.size})`]]
        .map(([k, label]) => `<button data-act="collection-filter" data-v="${k}" class="${ui.collection === k ? "on" : ""}" aria-pressed="${ui.collection === k}">${label}</button>`).join("")}</div>
      <input id="sheet-search" class="vault-search" type="search" value="${esc(ui.search)}" placeholder="Rechercher un nom ou un dossier" aria-label="Rechercher une fiche" autocomplete="off">`
    : "";
  const cards = sheets.length
    ? `${collectionFilter}${filters}<div id="vault-results">${vaultResults()}</div>`
    : ui.host
      ? `<p class="empty">${ui.host.ready ? "Aucun personnage Anthèse ne t'est attribué dans ce monde.<br>Demande au MJ de t'en donner la propriété." : "Ouverture des fiches du monde…"}</p>`
    : `<p class="empty">Aucune fiche pour l'instant.<br>Importe un export JSON Foundry (Custom System Builder) ou une fiche partagée depuis l'app.</p>`;
  return `<header class="topbar"><h1>Coffre de fiches</h1>${count("character") || playerMap() ? `<button class="small" data-act="group-open" data-f="*">Vue de groupe</button>` : ""}</header>
  <main class="content vault">
    ${cards}
    ${vaultActions()}
    ${themeCard()}
    ${fontCard()}
  </main>
  ${ui.sync ? syncDialog() : ""}${ui.menuFor ? sheetMenu() : ""}${ui.restore ? restoreDialog() : ""}${ui.paste ? pasteDialog() : ""}${ui.folderFor ? folderDialog() : ""}${ui.aiSettings ? aiSettingsDialog() : ""}${ui.qr ? qrDialog() : ""}${ui.scan ? scanDialog() : ""}`;
}

function folderDialog() {
  const s = sheets.find((x) => x.id === ui.folderFor);
  if (!s) return "";
  const cur = folderOf(s);
  return `<div class="overlay" data-act="backdrop">
    <div class="panel" role="dialog" aria-label="Ranger dans un dossier">
      <h2>Ranger « ${esc(s.name)} »</h2>
      <div class="folder-choices">
        ${folderNames()
          .map((n) => `<button class="choice ${n === cur ? "on" : ""}" data-act="folder-set" data-f="${esc(n)}">${esc(n)}</button>`)
          .join("")}
        <button class="choice ${cur ? "" : "on"}" data-act="folder-set" data-f="">Sans dossier</button>
      </div>
      <input type="text" id="folder-new" placeholder="Nouveau dossier (ex. Campagne, PNJ, Flotte…)" maxlength="40" autocomplete="off">
      <div class="row-actions">
        <button class="primary" data-act="folder-create">Créer et ranger</button>
        <button data-act="folder-close">Fermer</button>
      </div>
    </div></div>`;
}

function aiSettingsDialog() {
  const key = aiKey();
  return `<div class="overlay" data-act="backdrop">
    <div class="panel" role="dialog" aria-label="Assistant IA">
      <h2>Assistant IA</h2>
      <p class="hint left">L'assistant de création propose des idées de Branches d'Anthèse, de pouvoirs, de transformations physiques et d'apparence, et reformule les pouvoirs. Il utilise ta clé API Claude (console Anthropic) : chaque demande est facturée sur ton compte, quelques centimes.</p>
      ${key ? `<p class="gold">Clé enregistrée sur ce téléphone (…${esc(key.slice(-4))}).</p>` : ""}
      <input type="password" id="ai-key" placeholder="${key ? "Remplacer la clé" : "Colle ta clé API (sk-ant-…)"}" autocomplete="off">
      <p class="muted small-text">La clé reste dans ce navigateur et n'est envoyée qu'à l'API d'Anthropic. Elle ne part ni dans les exports ni dans les QR codes. Ne l'enregistre que sur ton propre téléphone.</p>
      <div class="row-actions">
        <button class="primary" data-act="ai-key-save">Enregistrer</button>
        ${key ? `<button class="ghost danger" data-act="ai-key-forget">Oublier la clé</button>` : ""}
        <button data-act="ai-settings-close">Fermer</button>
      </div>
    </div></div>`;
}

// Bouton de suggestion (affiché seulement si une clé est enregistrée)
const aiBtn = (kind, i, b, label) =>
  aiKey() ? `<button class="ai-btn" data-act="ai-ask" data-kind="${kind}" data-i="${i}" data-b="${b}">${label}</button>` : "";

function aiPanel() {
  const a = ui.ai;
  const T = S.TERMS;
  const titles = { branch: `Idées de ${T.tree}`, powers: "Idées de pouvoirs", bio2: `Idées : ${T.organEvolution ?? "seconde Biologie"}`, rephrase: "Pouvoirs reformulés", look: "Idées d'apparence" };
  let body;
  if (a.loading) body = `<p class="hint">L'IA réfléchit… (quelques secondes)</p>`;
  else if (a.error) body = `<p class="errors">${esc(a.error)}</p><button data-act="ai-ask" data-kind="${a.kind}" data-i="${a.i}" data-b="${a.b}">Réessayer</button>`;
  else if (!a.items.length) body = `<p class="muted">Plus de proposition.</p>`;
  else {
    const t = ui.wizard.d.trees[a.i];
    body = a.items
      .map((it, n) => {
        const pick = (label) => `<button class="primary small" data-act="ai-pick" data-n="${n}">${label}</button>`;
        if (a.kind === "branch")
          return `<div class="ai-item"><strong>${esc(it.name.toUpperCase())}</strong> <small class="gold">${esc(S.skillLabel(it.skill))}</small>
            <p>${esc(it.concept)}</p>${it.biology ? `<p class="bio-line">${esc(S.TERMS.organ ?? "Biologie")} : ${esc(it.biology)}</p>` : ""}
            <ol>${it.powers.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>${pick("Choisir")}</div>`;
        if (a.kind === "bio2")
          return `<div class="ai-item"><p class="bio-line">${esc(it.biology)}</p><small class="muted">${esc(it.trigger)}</small>${pick("Choisir")}</div>`;
        if (a.kind === "rephrase")
          return `<div class="ai-item"><small class="muted">Pouvoir ${it.index + 1} : ${esc(t?.powers[it.index] ?? "")}</small><p>→ ${esc(it.text)}</p>${pick("Remplacer")}</div>`;
        return `<div class="ai-item"><p>${esc(it)}</p>${pick(a.kind === "powers" ? "Ajouter" : "Choisir")}</div>`;
      })
      .join("");
  }
  return `<div class="overlay" data-act="backdrop">
    <div class="panel ai-panel" role="dialog" aria-label="${titles[a.kind]}">
      <h2>${titles[a.kind]}</h2>${body}
      <div class="row-actions">${!a.loading && !a.error ? `<button data-act="ai-ask" data-kind="${a.kind}" data-i="${a.i}" data-b="${a.b}">Autres idées</button>` : ""}
        <button data-act="ai-close">Fermer</button></div>
    </div></div>`;
}

function pasteDialog() {
  return `<div class="overlay" data-act="backdrop">
    <div class="panel" role="dialog" aria-label="Coller du JSON">
      <h2>Coller un JSON</h2>
      <textarea id="paste-text" rows="10" placeholder="Colle ici le contenu d'un export Foundry ou d'une fiche partagée"></textarea>
      <div class="row-actions">
        <button class="primary" data-act="paste-ok">Importer</button>
        <button data-act="paste-cancel">Annuler</button>
      </div>
    </div></div>`;
}

// --- Vues : fiche ----------------------------------------------------------
function sheetView() {
  const s = current();
  if (!s) {
    ui.view = "vault";
    return vaultView();
  }
  const tabs = S.TABS ?? TABS;
  const first = ui.tab === tabs[0][0]; // le premier onglet porte le bandeau : nom et initiative y sont en grand
  return `<header class="topbar sheet-bar">
    <button class="icon" data-act="back" aria-label="${ui.group ? "Retour au groupe" : "Retour au coffre"}">${icon("back")}</button>
    ${first
      ? `<span class="grow muted">${esc(S.label)}</span>`
      : `${M.isSafePortrait(s.portrait) ? `<img class="head-portrait" src="${s.portrait}" alt="">` : ""}<h1>${esc(s.name)}</h1>
    ${S.kind === "ship" ? `<span class="chip" title="Vitesse">Vitesse ${S.speed(s.props)}</span>` : `<span class="chip" title="Initiative">Init. ${S.initiative(s.props)}</span>`}`}
    <button class="icon ${ui.edit ? "on" : ""}" data-act="edit" aria-pressed="${ui.edit}" aria-label="Mode édition">${icon("edit")}</button>
  </header>
  ${ui.edit ? `<div class="edit-banner">Mode édition : ${S.kind === "ship" ? "coque, voilures, navigateur et arsenal modifiables" : "compétences, titres et textes modifiables"}</div>` : ""}
  <main class="content">${first ? heroBanner(s) : ""}${(TAB_VIEWS[ui.tab] ?? TAB_VIEWS.history)(s)}</main>
  <nav class="tabbar" style="--tab-count:${tabs.length}">${tabs.map(
    ([k, label, ico, full = label]) => `<button data-act="tab" data-tab="${k}" class="${ui.tab === k ? "on" : ""}" title="${esc(full)}" aria-label="${esc(full)}">${icon(ico)}<span class="tab-label">${esc(label)}</span></button>`
  ).join("")}</nav>
  ${backdrop(s.props)}${ui.roll ? rollView(s) : ""}${ui.reset ? resetDialog(s) : ""}`;
}

// Apprentissage (V1 seulement : retiré des règles en V2)
function learningCard(p) {
  const lk = p[S.LEARNING.skill];
  const xp = M.num(p[S.LEARNING.xp]);
  const xpMax = S.learningMax(p);
  return `<section class="card">
      <div class="card-head"><h2>Apprentissage</h2>
        ${ui.edit ? skillSelect(S.LEARNING.skill, lk) : `<strong class="grow">${esc(S.skillLabel(lk) || "—")}</strong>`}
        ${stepper(S.LEARNING.xp, xp, 0, xpMax)}<small>/ ${xpMax}</small></div>
      ${meter(xp, xpMax)}</section>`;
}

// Passif d'une compétence : 0 endormi, 1 éveillé (à 2), 2 épanoui (à 4)
const tierOf = (key, v) => (!S.PASSIVES?.[key] || v < S.PASSIVE_UNLOCK_MIN ? 0 : v > S.PASSIVE_THRESHOLD ? 2 : 1);
const tierClass = (key, v) => `${tierOf(key, v) ? "tier" + tierOf(key, v) : ""} ${ui.bloom === key ? "bloom" : ""}`;

// Ornement : deux feuilles quand le passif s'éveille, une corolle quand il s'épanouit
const petals = (n, d, rx, ry, cls) => `<g class="${cls}">${Array.from({ length: n }, (_, i) => `<ellipse transform="rotate(${(360 * i) / n})" cy="${-d}" rx="${rx}" ry="${ry}"/>`).join("")}</g>`;
const ornament = (tier) =>
  tier === 2
    ? petals(8, 13, 4.6, 6.4, "petals")
    : tier === 1
      ? '<g class="sprig"><path d="M-3 14C-13 13-18 5-16.500-6-9.500-3-6 4-3 14z"/><path d="M3 14C13 13 18 5 16.500-6 9.500-3 6 4 3 14z"/></g>'
      : "";
const skillValue = (key, v) => {
  const tier = tierOf(key, v);
  return `<span class="skill-val">${tier ? `<svg viewBox="-20 -20 40 40" aria-hidden="true">${ornament(tier)}<circle r="10.500"/></svg>` : ""}<b>${v}</b></span>`;
};
const emblem = (tier) =>
  `<svg class="emblem" viewBox="-30 -30 60 60" aria-hidden="true"><circle class="ring" r="28"/>${tier === 2 ? '<circle class="ring dots" r="24"/>' : ""}<g transform="scale(1.050)">${ornament(tier)}${tier === 2 ? petals(8, 7, 2.2, 4.2, "petals inner") : '<path class="heart" d="M0-13C6-5 5.500 4 0 8-5.500 4-6-5 0-13z"/>'}${tier === 2 ? '<circle class="core" r="3.600"/>' : ""}</g></svg>`;

function skillsTab(s) {
  const p = s.props;
  const tile = (sk) => {
    const v = M.num(p[sk.key]);
    return `<div class="skill ${v ? "" : "zero"} ${tierClass(sk.key, v)}">
      <button class="skill-roll" data-act="roll" data-skill="${sk.key}" aria-label="Lancer ${sk.label} (${v})${["", ", passif éveillé", ", passif épanoui"][tierOf(sk.key, v)]}">
        <span class="skill-name">${sk.label}</span>${skillValue(sk.key, v)}
      </button>${ui.edit ? stepper(sk.key, v, 0, S.SKILL_MAX) : ""}</div>`;
  };
  const known = S.SKILLS.filter((sk) => M.num(p[sk.key]));
  const rest = S.SKILLS.filter((sk) => !M.num(p[sk.key]));
  const rows = ui.edit
    ? `<div class="skills editing">${S.SKILLS.map(tile).join("")}</div>`
    : `${known.length ? `<div class="skills">${known.map(tile).join("")}</div>` : ""}${rest.length ? `<div class="skills rest">${rest.map(tile).join("")}</div>` : ""}`;

  const limited = X.limitedPassives(S, p).length > 0;
  const passives = S.unlockedPassives(p)
    .map((ps) => {
      const tier = ps.high ? 2 : 1;
      return `<li class="passive tier${tier} ${ui.bloom === ps.key ? "bloom" : ""}">${emblem(tier)}
        <div class="p-text"><small>${S.skillLabel(ps.key)}<span class="p-tier" role="img" aria-label="${ps.high ? "Épanoui, palier 4" : "Éveillé, palier 2 ; s'épanouit à 4"}"><i class="on"></i><i class="${ps.high ? "on" : ""}"></i></span></small>
          <strong>${esc(ps.name)}</strong><p>${esc(X.passiveText(ps.effect))}</p>${passivePips(s, ps)}</div></li>`;
    })
    .join("");

  return `<section class="card">
      <div class="card-head">
        <h2>Compétences</h2>
        <div class="stepper compact" title="Modificateur du prochain jet">
          <button data-act="mod" data-d="-1" aria-label="Malus">−</button><output class="${ui.mod ? "on" : ""}">${M.signed(ui.mod)}</output><button data-act="mod" data-d="1" aria-label="Bonus">+</button>
        </div>
        <button class="small" data-act="roll-free">4dF</button>
      </div>
      ${rows}
    </section>
    ${S.LEARNING ? learningCard(p) : ""}
    <section class="card"><div class="card-head"><h2>Passifs</h2>${limited ? `<button class="small" data-act="reset-open">Recharger</button>` : ""}</div>
      ${passives ? `<ul class="passives">${passives}</ul>` : `<p class="muted">Aucun passif débloqué</p>`}</section>`;
}

function boxes(p, keys, max) {
  return `<div class="boxes">${keys
    .map(
      (k, i) => `<label class="box ${i >= max ? "locked" : ""}">
        <input type="checkbox" data-check="${k}" ${p[k] ? "checked" : ""} ${i >= max ? "disabled" : ""}><span>${i + 1}</span></label>`
    )
    .join("")}</div>`;
}

function healthTab(s) {
  const p = s.props;
  const eMax = S.enduranceMax(p);
  return `<section class="card"><h2>Endurance <small>${eMax} cases</small></h2>${boxes(p, S.ENDURANCE.keys, eMax)}</section>
    ${S.ASSISTANCE ? `<section class="card"><h2>Assistance <small>${S.assistanceMax(p)} cases</small></h2>${boxes(p, S.ASSISTANCE.keys, S.assistanceMax(p))}</section>` : ""}
    <section class="card"><h2>Plaies</h2><div class="wounds">
      ${S.WOUNDS.map(
        (w) => `<label class="wound"><small>${w.label} (${w.value})</small>
          <input type="text" data-bind="${w.key}" value="${esc(p[w.key])}" placeholder="—"></label>`
      ).join("")}
    </div></section>`;
}

function powersTab(s) {
  const p = s.props;
  const cards = S.POWERS.map((tr, i) => {
    const title = p[tr.title] || "";
    const skill = p[tr.skill] || "";
    const n = S.treePowerCount(p, tr); // un pouvoir par point dans la compétence liée
    const slots = tr.texts.slice(0, n);
    const hidden = tr.texts.slice(n).filter((k) => !M.isBlankHtml(p[k])).length;
    if (!ui.edit && !title.trim() && !slots.some((k) => !M.isBlankHtml(p[k])) && !hasOrgan(s, tr)) return "";
    const max = S.powerUsesMax(p, tr);
    const uses = M.clamp(M.num(p[tr.uses]), 0, max);

    if (ui.edit) {
      return `<section class="card power">
        <label class="field"><span>${S.TERMS.tree} ${i + 1} : nom (concept)</span>
          <input class="title-input" type="text" data-bind="${tr.title}" value="${esc(title)}" placeholder="Nom (concept)"></label>
        <label class="line">Compétence liée ${skillSelect(tr.skill, skill)}</label>
        <p class="hint left">${unlockHint(tr, n, skill)}</p>
        ${slots.map((k, j) => `<div class="power-slot"><small>Pouvoir ${j + 1}</small>${rich(s, k, true, "À décrire")}</div>`).join("")}
        ${hidden ? `<p class="muted small-text">${hidden} texte(s) au-delà de la valeur de la compétence, masqué(s).</p>` : ""}
        ${organBlock(s, tr)}
      </section>`;
    }

    const open = ui.openPowers.has(i);
    const rollBtn = skill
      ? `<button class="power-roll" data-act="roll" data-skill="${skill}" data-label="${esc(title)}" aria-label="Lancer ${esc(S.skillLabel(skill))}">
          ${icon("dice")}${M.num(p[skill])}</button>`
      : "";
    const pipsRow = max
      ? `<div class="use-pips" role="group" aria-label="Utilisations ${uses} sur ${max}">
          ${Array.from({ length: max }, (_, j) => `<button class="use-pip ${j < uses ? "on" : ""}" data-act="use-set" data-key="${tr.uses}" data-v="${j + 1}" data-max="${max}" aria-label="${j + 1} utilisation(s)"></button>`).join("")}
          <span class="use-count">${uses}/${max}</span></div>`
      : "";
    const long = slots.some((k) => M.htmlToTextLength(p[k]) > 90);
    const powers = slots
      .map((k, j) => {
        const blank = M.isBlankHtml(p[k]);
        return `<li class="${blank ? "blank" : ""}"><span class="p-num">${j + 1}</span>
          <div class="rich-flow">${blank ? "<p>À décrire</p>" : sanitize(p[k])}</div></li>`;
      })
      .join("");
    const body = n
      ? `<div class="power-text ${open ? "open" : ""}" role="button" tabindex="0" data-act="power-toggle" data-i="${i}" aria-expanded="${open}">
          <ol class="power-list">${powers}</ol>
          <span class="more">${long ? (open ? "Réduire" : "Tout lire") : ""}</span>
        </div>`
      : `<p class="muted small-text">Aucun pouvoir : ${unlockHint(tr, 0, skill)}</p>`;
    return `<section class="card power">
      <div class="power-head">
        ${tr.biology ? `<svg class="organ-bloom" viewBox="-20 -20 40 40" aria-hidden="true">${p[tr.evolved] ? flower(0, 0, 17) : bud(0, 2)}</svg>` : ""}
        <div class="power-title"><strong>${esc(title || S.TERMS.tree + " " + (i + 1))}</strong>
          ${skill ? `<span class="chip">${esc(S.skillLabel(skill))}</span>` : ""}</div>
        ${rollBtn}
      </div>
      ${pipsRow}
      ${body}
      ${organBlock(s, tr)}
    </section>`;
  }).join("");
  return `<h2 class="section-title">${S.TERMS.trees}</h2>${cards || `<p class="empty">Rien pour l'instant. Active le mode édition pour remplir.</p>`}`;
}

// Nombre de pouvoirs débloqués et seuil du suivant (V2 : seuils décalés selon la Branche d'Anthèse)
function unlockHint(tr, n, skill) {
  const label = S.skillLabel(skill) || "la compétence liée";
  if (!skill) return "Choisis la compétence liée : elle débloque les pouvoirs.";
  const next = n < tr.texts.length ? ` · le suivant à ${S.powerUnlock(tr, n)} en ${esc(label)}` : " (maximum)";
  return `${n} pouvoir(s) débloqué(s)${next}.`;
}

// V2 : l'organe de la Branche (et sa forme évoluée), dans la même carte que ses pouvoirs
const hasOrgan = (s, tr) => !!tr.biology?.some((k, j) => (!j || s.props[tr.evolved]) && (!M.isBlankHtml(s.props[k]) || M.isSafePortrait(s.art?.[k])));
function organBlock(s, tr) {
  if (!tr.biology || (!ui.edit && !hasOrgan(s, tr))) return "";
  const evolved = !!s.props[tr.evolved];
  const stage = (key, mark, label, empty) => `<div class="organ-stage ${mark === "II" ? "evolved-stage" : ""}">
      <div class="organ-stage-head"><span class="organ-stage-mark" aria-hidden="true">${mark}</span><small>${label}</small></div>
      ${artBlock(s, key, label)}${rich(s, key, ui.edit, empty)}</div>`;
  return `<div class="organ-block"><div class="morph">
      ${stage(tr.biology[0], "I", S.TERMS.organ, "Transformation physique à décrire")}
      ${evolved ? `<div class="morph-link" aria-hidden="true"></div>${stage(tr.biology[1], "II", S.TERMS.organEvolution, "Nouvelle transformation à décrire")}` : ""}
    </div>
    ${ui.edit ? `<label class="line check-line"><input type="checkbox" data-check="${tr.evolved}" ${evolved ? "checked" : ""}> Organe évolué</label>` : ""}</div>`;
}

// Symbiose V2 : liée à une Branche d'un autre personnage (+1 dans sa compétence liée dès le rang 1)
function symbiosisLink(p, sy, rank) {
  const branch = (p[sy.branch] || "").trim();
  const skill = p[sy.skill] || "";
  if (ui.edit)
    return `<div class="line sym-link"><input type="text" data-bind="${sy.branch}" value="${esc(branch)}" placeholder="Branche liée">${skillSelect(sy.skill, skill)}</div>`;
  if (!branch && !skill) return "";
  const bonus = skill && rank >= S.SYMBIOSIS_SKILL_RANK ? ` · <span class="gold">+1 ${esc(S.skillLabel(skill))}</span>` : skill ? ` · ${esc(S.skillLabel(skill))}` : "";
  return `<p class="sym-line">Liée à <strong>${esc(branch || "?")}</strong>${bonus}</p>`;
}

// Symbiose V2 au rang 3 : Branche d'Anthèse du personnage fusionnée avec celle du symbiote
function symbiosisFusion(p, sy) {
  const own = (p[sy.own] || "").trim();
  if (ui.edit) {
    const names = [...new Set([...S.POWERS.map((tr) => (p[tr.title] || "").trim()).filter(Boolean), own].filter(Boolean))];
    return `<label class="line sym-link"><span>Ta Branche fusionnée</span><select data-bind="${sy.own}"><option value="">—</option>${names
      .map((n) => `<option ${n === own ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
  }
  if (!own) return "";
  return `<p class="sym-line">Fusion : <strong>${esc(own)}</strong> × <strong>${esc((p[sy.branch] || "?").trim())}</strong></p>`;
}

const symLabel = (p) => (X.symFree(S, p) ? "Placer un point de Symbiose" : `Monter en Symbiose ${X.symNext(S, p)}`);
function growthTab(s) {
  const p = s.props;
  const levels = S.LEVELS.map((l) => {
    const v = M.num(p[l.key]);
    const line = `<div class="line"><span>${l.label}</span>${ui.edit ? stepper(l.key, v, 0, l.max) : `<strong>${v}</strong>`}<small>/ ${l.max}</small></div>`;
    return l.key === S.BRANCH_LEVEL ? plantSvg(p) + line : vineSvg(v, l.max) + line;
  });
  const up = !ui.edit && X.canLevelUp(S, p)
    ? `<button class="primary wide" data-act="level-start">Monter ${S.TERMS.level === "Nœud" ? "au Nœud" : "à la Branche"} ${X.levelOf(S, p) + 1}</button>`
    : "";

  const symUp = !ui.edit && X.canSymbiosisUp(S, p) ? `<button class="primary wide" data-act="sym-start">${symLabel(p)}</button>` : "";

  const options = S.branchOptions(p);
  const branches = !S.BRANCH_SLOTS?.length ? "" : ui.edit
    ? `<div class="branch-grid">${S.BRANCH_SLOTS.slice(0, Math.max(1, M.num(p[S.BRANCH_LEVEL]))).map(
        (k) => `<select data-bind="${k}"><option value="">—</option>${[...new Set([...options, p[k]].filter(Boolean))]
          .map((o) => `<option ${o === p[k] ? "selected" : ""}>${esc(o)}</option>`)
          .join("")}</select>`
      ).join("")}</div>`
    : `<div class="chips">${M.branchCounts(S.BRANCH_SLOTS.map((k) => p[k]))
        .map(([b, n]) => `<span class="chip">${esc(b)}${n > 1 ? ` · niv. ${n}` : ""}</span>`)
        .join("") || `<span class="muted">Aucune branche</span>`}</div>`;

  const symbioses = S.SYMBIOSES.map((sy, i) => {
    const name = (p[sy.name] || "").trim();
    if (!ui.edit && !name) return "";
    const rank = M.num(p[sy.rank]);
    return `<div class="symbiosis">
      <div class="line">${ui.edit ? `<input type="text" data-bind="${sy.name}" value="${esc(name)}" placeholder="Symbiose ${i + 1}">` : `<strong>${esc(name)}</strong>`}
        ${ui.edit ? stepper(sy.rank, rank, 0, S.SYMBIOSIS_RANK_MAX) : pips(rank, S.SYMBIOSIS_RANK_MAX, "gold")}</div>
      ${sy.power && rank >= S.SYMBIOSIS_POWER_RANK && (ui.edit || !M.isBlankHtml(p[sy.power])) ? rich(s, sy.power, ui.edit, "Pouvoir de Symbiose à décrire") : ""}
      ${sy.branch ? symbiosisLink(p, sy, rank) : ""}
      ${sy.own && rank >= S.SYMBIOSIS_POWER_RANK ? symbiosisFusion(p, sy) : ""}
      ${sy.concept && rank >= S.SYMBIOSIS_POWER_RANK && (ui.edit || !M.isBlankHtml(p[sy.concept])) ? rich(s, sy.concept, ui.edit, "Concept fusionné : une de tes Branches et celle de ton symbiote") : ""}
    </div>`;
  }).join("");
  const branchLevel = S.LEVELS.findIndex((l) => l.key === S.BRANCH_LEVEL);

  return `<section class="card plant-card"><h2>Croissance</h2>${levels[branchLevel]}${up}${ui.edit ? "" : `<button class="ghost wide" data-act="chronicle-open">Voir la chronique</button>`}</section>
    ${branches ? `<section class="card"><h2>Branches</h2>${branches}</section>` : ""}
    <section class="card"><h2>Symbioses</h2>${levels.filter((_, i) => i !== branchLevel).join("")}${symbioses || `<p class="muted">Aucune symbiose</p>`}${symUp}${ui.edit ? "" : `<button class="ghost wide" data-act="map-open">Voir sur la carte des Symbioses</button>`}</section>`;
}

// Carte Portrait (personnage ou nef) : image locale, voyage avec l'export, pas par QR code
function portraitCard(s) {
  return `<section class="card"><h2>Portrait</h2>
    <div class="portrait-box">
      ${M.isSafePortrait(s.portrait) ? `<img class="portrait" src="${s.portrait}" alt="Portrait de ${esc(s.name)}">` : `<div class="portrait empty">${esc(initials(s.name))}</div>`}
      <div class="portrait-actions">
        <button data-act="portrait-pick">${s.portrait ? "Changer l'image" : "Choisir une image"}</button>
        ${s.portrait ? `<button class="ghost danger" data-act="portrait-del">Retirer</button>` : ""}
        <small>${S.kind === "ship" ? "Illustration du nef" : "Token ou illustration"} enregistré sur le téléphone. Il voyage avec la fiche (export), pas par QR code.</small>
      </div>
    </div></section>${colorCard(s)}`;
}

function persoTab(s) {
  const items = s.items.length
    ? `<ul class="items">${s.items
        .map(
          (it, i) => `<li><div class="line"><strong>${esc(it.name)}</strong>
            ${it.category ? `<span class="chip">${esc(it.category)}</span>` : ""}
            ${it.value !== "" ? `<small>Valeur ${esc(it.value)}</small>` : ""}
            ${ui.edit ? `<button class="ghost danger small" data-act="item-del" data-i="${i}" aria-label="Retirer ${esc(it.name)}">${icon("close")}</button>` : ""}</div>
            ${M.isBlankHtml(it.description) ? "" : `<div class="rich small">${sanitize(it.description)}</div>`}</li>`
        )
        .join("")}</ul>`
    : `<p class="muted">Inventaire vide</p>`;
  return `<section class="card"><h2>Notes de campagne</h2>${rich(s, S.TEXTS.notes, true, "Aucune note")}</section>
    ${journalCard(s)}
    <section class="card"><h2>Inventaire</h2>${items}
      <div class="line add-item"><input type="text" id="new-item" placeholder="Ajouter un objet"><button data-act="item-add">Ajouter</button></div></section>
    ${portraitCard(s)}
    <section class="card"><h2>Apparence</h2>${rich(s, S.TEXTS.appearance, ui.edit)}</section>
    <section class="card"><h2>Histoire</h2>${rich(s, S.TEXTS.backstory, ui.edit)}</section>`;
}

const timeFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function historyTab(s) {
  if (!s.history.length) return `<p class="empty">Aucun jet pour l'instant. Touche une compétence pour lancer les dés.</p>`;
  return `<section class="card"><h2>Historique <small>${s.history.length} jet(s)</small></h2>
    <ul class="history">${s.history
      .map(
        (r) => `<li><button data-act="show-roll" data-id="${esc(r.id)}">
          <span class="hist-main"><strong>${esc(r.label)}</strong><small>${timeFmt.format(r.t)}${r.log.length ? " · modifié" : ""}</small></span>
          <span class="mini-dice">${r.dice.map((v) => `<i class="f${v + 1}">${M.faceSymbol(v)}</i>`).join("")}</span>
          <span class="hist-total">${M.rollTotal(r)}</span></button></li>`
      )
      .join("")}</ul>
    <button class="ghost danger" data-act="hist-clear">Effacer l'historique</button></section>`;
}

// --- Création guidée -------------------------------------------------------
const blanks = new Map(); // personnage vierge par modèle
async function loadBlank(sys) {
  if (!blanks.has(sys.id) && !sys.blankUrl) blanks.set(sys.id, sys.generatedBlank());
  if (!blanks.has(sys.id)) {
    const res = await fetch(sys.blankUrl);
    if (!res.ok) throw new Error("Personnage vierge introuvable (" + res.status + ")");
    blanks.set(sys.id, await res.json());
  }
  return blanks.get(sys.id);
}
const blankOf = (sys) => blanks.get(sys.id);

// Étapes calculées à partir du nombre de Branches visé (voir S.creationSteps)
// ui.wizard.level = fiche de départ (montée de niveau ou, avec ui.wizard.sym, point de Symbiose) ; absent à la création
const wizSteps = () => (ui.wizard.sym ? X.symbiosisSteps(S, ui.wizard.d, ui.wizard.level) : ui.wizard.level ? X.levelSteps(S, ui.wizard.d) : S.creationSteps(ui.wizard.d));
const wizErrors = (step) => (ui.wizard.sym ? X.symbiosisErrors(S, ui.wizard.d, step) : ui.wizard.level ? X.levelErrors(S, ui.wizard.d, step) : S.stepErrors(ui.wizard.d, step));

const wizStepper = (act, v, min, max, label, extra = "") => `<div class="line"><span>${label}</span>
  <div class="stepper"><button data-act="${act}" data-d="-1" ${extra} ${v <= min ? "disabled" : ""} aria-label="Diminuer">−</button>
  <output>${v}</output><button data-act="${act}" data-d="1" ${extra} ${v >= max ? "disabled" : ""} aria-label="Augmenter">+</button></div></div>`;

function wizTreeFields(d, i, skills, onlyMissing = false, b = d.branches.length - 1) {
  const t = d.trees[i];
  const tr = S.POWERS[i];
  const organLabel = S.TERMS.organ ?? "Biologie";
  const organEvolutionLabel = S.TERMS.organEvolution ?? "Seconde Biologie";
  const n = S.creationTreeCount(t, skills, i);
  const fields = Array.from({ length: n }, (_, j) => j)
    .filter((j) => !onlyMissing || !(onlyMissing.powers ?? t.powers)[j].trim()) // onlyMissing = true, ou le brouillon de départ : un champ rempli à l'instant reste affiché
    .map(
      (j) => `<textarea data-wiz="trees.${i}.powers.${j}" rows="2" placeholder="Pouvoir ${j + 1} : une phrase ou un concept simple">${esc(t.powers[j])}</textarea>`
    )
    .join("");
  if (onlyMissing) return fields;
  const options = S.SKILLS.filter((x) => skills[x.key]);
  const bio = !tr.biology
    ? ""
    : `<textarea data-wiz="trees.${i}.bio" rows="2" placeholder="${esc(organLabel)} : la transformation physique qui vient avec cette Branche (ex. une bouche pleine de dents acérées)">${esc(t.bio)}</textarea>
      ${S.evolvedTrees(d, b).has(i) ? `<textarea data-wiz="trees.${i}.bio2" rows="2" placeholder="${esc(organEvolutionLabel)} : une nouvelle transformation du même acabit">${esc(t.bio2)}</textarea>` : ""}`;
  const isNew = i === b && b < S.CREATION.maxTrees;
  const evolving = d.branches[b].evolve === i;
  const aiRow = aiKey()
    ? `<div class="ai-row">${isNew ? aiBtn("branch", i, b, `Idées de ${S.TERMS.tree}`) : ""}${t.name.trim() ? aiBtn("powers", i, b, "Idées de pouvoirs") : ""}${
        t.powers.some((x) => x.trim()) ? aiBtn("rephrase", i, b, "Reformuler les pouvoirs") : ""}${evolving && tr.biology ? aiBtn("bio2", i, b, "Idées d'évolution") : ""}</div>`
    : "";
  return `${aiRow}<input type="text" data-wiz="trees.${i}.name" value="${esc(t.name)}" placeholder="Nom (concept), ex. CROQUEMITAINE" autocomplete="off">
    <label class="line">Compétence liée
      <select data-wiz="trees.${i}.skill" data-wiz-render><option value="">—</option>
        ${options.map((x) => `<option value="${x.key}" ${t.skill === x.key ? "selected" : ""}>${x.label} (${skills[x.key]})</option>`).join("")}
      </select></label>
    <small class="gold">${unlockHint(tr, n, t.skill)}</small>
    ${fields}${bio}`;
}

const WIZ_VIEWS = {
  sympick(d) {
    const { used, free } = X.symbiosisChoices(d);
    const v2 = S.SYMBIOSIS_SKILL_RANK != null;
    const effect = (rank) => rank === S.SYMBIOSIS_SKILL_RANK ? "+1 dans la compétence liée" : rank === S.SYMBIOSIS_POWER_RANK ? (v2 ? "concept fusionné" : "pouvoir de Symbiose") : "le lien se renforce";
    const card = (i, title, rank) => `<button class="sym-pick ${d.pick === i ? "on" : ""}" data-act="sym-pick" data-i="${i}" aria-pressed="${d.pick === i}" ${rank > S.SYMBIOSIS_RANK_MAX ? "disabled" : ""}>
        <span class="line"><strong>${esc(title)}</strong>${pips(Math.min(rank, S.SYMBIOSIS_RANK_MAX), S.SYMBIOSIS_RANK_MAX, "gold")}</span>
        <small>${rank > S.SYMBIOSIS_RANK_MAX ? "Rang maximum atteint" : `Rang ${rank} : ${effect(rank)}`}</small></button>`;
    return `<p class="hint left">${d.free ? `${d.free} point(s) de Symbiose pas encore placé(s) : où va celui-ci ?` : "Un point de Symbiose de plus : renforce un lien, ou noue-en un nouveau."}</p>
      <div class="sym-picks">${used.map((i) => card(i, d.was[i].name || `Symbiose ${i + 1}`, d.was[i].rank + 1)).join("")}${free == null ? "" : card(free, "Nouvelle Symbiose", 1)}</div>`;
  },
  symlink(d) {
    const s = d.symbioses[d.pick];
    const was = d.was[d.pick];
    const k = X.symbiosisBonus(S, d);
    const v2 = S.SYMBIOSIS_SKILL_RANK != null;
    const old = was.rank >= S.SYMBIOSIS_SKILL_RANK;
    return `${was.name ? `<p class="level-title">${esc(was.name)}</p>` : `<label class="field"><span>Avec qui ?</span><input type="text" data-wiz="symbioses.${d.pick}.name" value="${esc(s.name)}" placeholder="Nom du symbiote" autocomplete="off"></label>`}
      ${v2 ? `<p class="hint left">${old ? "Cette Symbiose n'a pas encore de Branche liée. Renseigne-la maintenant pour gagner son +1, ou passe cette étape si tu l'as déjà compté." : "Entrer en Symbiose, c'est se lier à une Branche de ce personnage : +1 dans la compétence liée à cette Branche."}</p>${wizSymbiosisLink(s, d.pick)}
        ${k ? `<div class="chips"><span class="chip">${esc(S.skillLabel(k))} ${d.skills[k] ?? 0} → ${(d.skills[k] ?? 0) + 1}</span></div>` : ""}` : ""}`;
  },
  symfusion(d) {
    const s = d.symbioses[d.pick];
    const v2 = S.SYMBIOSIS_SKILL_RANK != null;
    return `<p class="level-title">${esc(s.name)}</p>${v2 ? wizSymbiosisOwn(d, s, d.pick) : ""}
      <label class="field"><span>${v2 ? "Concept fusionné" : "Pouvoir de Symbiose"}</span>
      <textarea data-wiz="symbioses.${d.pick}.text" rows="4" placeholder="${v2 ? "Ce qui naît de ta Branche et de celle de ton symbiote" : "Une phrase ou un concept simple"}">${esc(s.text)}</textarea></label>`;
  },
  sympowers(d) {
    const skills = X.symbiosisSkillsAfter(S, d);
    return `<p class="hint left">${esc(S.skillLabel(X.symbiosisBonus(S, d)))} monte : un pouvoir s'ouvre. Décris-le maintenant, ou plus tard sur la fiche.</p>
      <div class="funnel">${X.symbiosisUnlocks(S, d, ui.wizard.level).map((i) => `<div class="funnel-step"><small>${esc(d.trees[i].name.toUpperCase() || `${S.TERMS.tree} ${i + 1}`)}</small>${wizTreeFields(d, i, skills, ui.wizard.level.trees[i])}</div>`).join("")}</div>`;
  },
  symrecap(d) {
    const errors = [...new Set(wizSteps().flatMap(wizErrors))];
    const k = X.symbiosisBonus(S, d);
    return `<div class="level-recap"><p class="level-title">Symbiose ${d.symbiosisLevel}</p>
      <ul>${X.symbiosisSummary(S, d).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      ${k ? `<div class="chips"><span class="chip">${esc(S.skillLabel(k))} ${d.skills[k] ?? 0} → ${(d.skills[k] ?? 0) + 1}</span></div>` : ""}</div>
      ${errors.length ? `<ul class="errors">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p class="hint left">Ce lien sera noté dans le journal du personnage.</p>`}`;
  },
  levelrecap(d, { b }) {
    const errors = wizSteps().flatMap(wizErrors);
    const before = S.creationSkills(d, b - 1);
    const todo = d.trees.reduce((n, t, i) => n + t.powers.slice(0, S.creationTreeCount(t, S.creationSkills(d, b), i)).filter((x) => !x.trim()).length, 0);
    return `<div class="level-recap"><p class="level-title">${S.TERMS.level} ${b + 1}</p>
      <ul>${X.levelSummary(S, d).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      <div class="chips">${Object.keys(d.branches[b].skills).map((k) => `<span class="chip">${esc(S.skillLabel(k))} ${before[k] ?? 0} → ${(before[k] ?? 0) + 1}</span>`).join("")}</div></div>
      ${todo ? `<p class="hint left">${todo} pouvoir(s) débloqué(s) restent à décrire : tu pourras le faire plus tard sur la fiche.</p>` : ""}
      ${errors.length ? `<ul class="errors">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p class="hint left">La montée sera notée dans le journal du personnage.</p>`}`;
  },
  identity(d) {
    const models = I.CHARACTER_SYSTEMS.length > 1
      ? `<section class="card"><h2>Modèle de fiche</h2><div class="choices">${I.CHARACTER_SYSTEMS.map(
          (x) => `<button class="choice ${x === S ? "on" : ""}" data-act="wiz-model" data-id="${x.id}">${esc(x.label)}${x.foundry ? "" : " <small>en test</small>"}</button>`
        ).join("")}</div>${S.foundry ? "" : `<p class="hint left">Pas encore de modèle Foundry pour cette version : la fiche s'exporte au format de l'app.</p>`}</section>`
      : "";
    return `${models}<label class="field"><span>Nom du personnage</span>
        <input type="text" data-wiz="name" value="${esc(d.name)}" placeholder="Ex. : Garguelin" autocomplete="off"></label>
      <label class="field"><span>Concept du personnage <small>(facultatif, ira dans l'Histoire)</small></span>
        <textarea data-wiz="concept" rows="3" placeholder="Qui est-il, en quelques mots ?">${esc(d.concept)}</textarea></label>
      <section class="card"><h2>Niveau du personnage</h2>
        ${wizStepper("wiz-count", d.branches.length, 1, S.CREATION.maxBranches, "Nombre de " + S.TERMS.levels)}
        ${wizStepper("wiz-symlevel", d.symbiosisLevel, S.CREATION.startSymbiosisLevel, S.CREATION.maxSymbiosisLevel, "Niveau de Symbiose")}
        <p class="hint left">Débutant : 1 ${S.TERMS.level} et ${S.CREATION.startSymbiosisLevel} en Symbiose. Au-delà, le personnage se construit ${S.TERMS.level} par ${S.TERMS.level}, comme il a évolué, puis on répartit les points de Symbiose.</p>
      </section>`;
  },
  branch(d, { b }) {
    const before = new Map(M.branchCounts(d.branches.slice(0, b).map((x) => x.branch)));
    const cur = d.branches[b].branch;
    return `<p class="hint left">${b ? "Branche suivante : libre. Reprendre une Branche déjà choisie lui ajoute un niveau." : "La Branche est le grand entonnoir : les Arbres et leurs pouvoirs devront s'y inscrire."}</p>
      <div class="choices">${S.branchOptions(blankOf(S)?.system?.props ?? {})
        .map((x) => {
          const lvl = before.get(x);
          return `<button class="choice ${cur === x ? "on" : ""}" data-act="wiz-branch" data-b="${b}" data-v="${esc(x)}">${esc(x)}${lvl ? ` <small>niv. ${lvl} → ${lvl + 1}</small>` : ""}</button>`;
        })
        .join("")}</div>`;
  },
  skills(d, { b }) {
    const own = d.branches[b].skills;
    const before = b ? S.creationSkills(d, b - 1) : S.symbiosisSkills(d);
    let counters;
    if (b === 0) {
      const vals = Object.values(own);
      const at2 = vals.filter((v) => v === 2).length;
      const at1 = vals.filter((v) => v === 1).length;
      const cls = (n, want) => (n === want ? "ok" : n > want ? "over" : "");
      const sym = Object.entries(S.symbiosisSkills(d));
      counters = `<p class="hint left">Touche une compétence pour passer de 0 → 1 → 2 → 0.${sym.length ? ` Déjà inclus grâce aux Symbioses : ${sym.map(([k, v]) => `${esc(S.skillLabel(k))} +${v}`).join(", ")}.` : ""}</p>
        <div class="counters"><span class="${cls(at2, S.CREATION.skillsAt2)}">À 2 : ${at2}/${S.CREATION.skillsAt2}</span>
        <span class="${cls(at1, S.CREATION.skillsAt1)}">À 1 : ${at1}/${S.CREATION.skillsAt1}</span></div>`;
    } else {
      const n = Object.keys(own).length;
      counters = `<p class="hint left">${S.TERMS.level} ${b + 1}${d.branches[b].branch ? ` (${esc(d.branches[b].branch)})` : ""} : +1 dans ${S.CREATION.branchSkillPoints} compétences différentes.</p>
        <div class="counters"><span class="${n === S.CREATION.branchSkillPoints ? "ok" : ""}">Points : ${n}/${S.CREATION.branchSkillPoints}</span></div>`;
    }
    const tiles = S.SKILLS.map((sk) => {
      const mine = own[sk.key] ?? 0;
      const v = (before[sk.key] ?? 0) + mine;
      const full = b && !mine && v >= S.SKILL_MAX;
      return `<div class="skill ${v ? "" : "zero"} ${b && mine ? "plus" : ""} ${tierClass(sk.key, v)}"><button class="skill-roll" data-act="wiz-skill" data-b="${b}" data-k="${sk.key}" ${full ? "disabled" : ""}>
        <span class="skill-name">${sk.label}</span>${skillValue(sk.key, v)}</button></div>`;
    }).join("");
    return `${counters}<div class="skills">${tiles}</div>`;
  },
  tree(d, { b }) {
    const T = S.TERMS;
    const skills = S.creationSkills(d, b);
    const available = S.treesAt(b);
    const name = (i) => esc(d.trees[i].name.toUpperCase() || `${T.tree} ${i + 1}`);
    let focus, head;
    if (b < S.CREATION.maxTrees) {
      focus = b;
      // V1 : la Branche choisie est l'entonnoir ; V2 : exemples de Ramure pour s'inspirer
      const top = S.BRANCH_SLOTS?.length
        ? `<div class="funnel-step"><small>Branche ${b + 1}</small><strong>${esc(d.branches[b].branch || "—")}</strong></div><div class="funnel-arrow">${icon("down")}</div>`
        : S.RAMURE_EXAMPLES?.length
          ? `<details class="ramure"><summary>Exemples de Ramure</summary><div class="chips">${S.RAMURE_EXAMPLES.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}</div></details>`
          : "";
      head = `${top}<div class="funnel-step"><small>${T.newTree} ${b + 1}</small>${wizTreeFields(d, b, skills, false, b)}</div>`;
    } else {
      focus = d.branches[b].evolve;
      const done = S.CREATION.evolveOnce ? S.evolvedTrees(d, b - 1) : new Set();
      head = `<p class="hint left">${T.evolveHint}</p>
        <div class="choices">${d.trees
          .map((t, i) => `<button class="choice ${focus === i ? "on" : ""}" data-act="wiz-evolve" data-b="${b}" data-i="${i}" ${done.has(i) ? "disabled" : ""}>${name(i)}${done.has(i) ? " <small>a évolué</small>" : ""}</button>`)
          .join("")}</div>
        ${focus != null ? `<div class="funnel-step"><small>Faire évoluer ${T.theTree} ${focus + 1}</small>${wizTreeFields(d, focus, skills, false, b)}</div>` : ""}`;
    }
    // Arbres existants dont la compétence liée a monté : nouveaux pouvoirs à décrire
    const others = Array.from({ length: available }, (_, i) => i)
      .filter((i) => i !== focus)
      .map((i) => [i, wizTreeFields(d, i, skills, true, b)])
      .filter(([, f]) => f)
      .map(([i, f]) => `<div class="funnel-step"><small>${name(i)} : nouveau(x) pouvoir(s)</small>${f}</div>`)
      .join("");
    return `<div class="funnel">${head}${others}</div>
      <p class="hint left">Pas de règle chiffrée : le joueur décrit comment il veut utiliser son pouvoir, le MJ fixe la difficulté du jet.</p>`;
  },
  symbioses(d) {
    const used = d.symbioses.reduce((a, s) => a + s.rank, 0);
    const n = d.symbiosisLevel;
    const cards = d.symbioses
      .map(
        (s, i) => `<div class="card inner">
        <div class="line"><input type="text" data-wiz="symbioses.${i}.name" value="${esc(s.name)}" placeholder="Symbiose ${i + 1} : qui ?" autocomplete="off">
          ${d.symbioses.length > 1 ? `<button class="ghost danger small" data-act="wiz-symdel" data-i="${i}" aria-label="Retirer">${icon("close")}</button>` : ""}</div>
        ${wizStepper("wiz-symrank", s.rank, 1, S.SYMBIOSIS_RANK_MAX, "Rang", `data-i="${i}"`)}
        ${S.SYMBIOSIS_SKILL_RANK != null ? wizSymbiosisLink(s, i) : ""}
        ${S.SYMBIOSIS_SKILL_RANK != null
          ? s.rank >= S.SYMBIOSIS_POWER_RANK ? `${wizSymbiosisOwn(d, s, i)}<textarea data-wiz="symbioses.${i}.text" rows="2" placeholder="Concept fusionné (rang ${S.SYMBIOSIS_POWER_RANK}) : une de tes Branches et la Branche de ton symbiote vers laquelle tu tends">${esc(s.text)}</textarea>` : ""
          : s.rank >= S.SYMBIOSIS_POWER_RANK ? `<textarea data-wiz="symbioses.${i}.text" rows="2" placeholder="Pouvoir de Symbiose (rang ${S.SYMBIOSIS_POWER_RANK})">${esc(s.text)}</textarea>` : ""}
      </div>`
      )
      .join("");
    const bonus = S.symbiosisSkills(d);
    const bonusLine = S.SYMBIOSIS_SKILL_RANK != null
      ? `<p class="hint left">Entrer en Symbiose, c'est se lier à une Branche d'un autre personnage : au rang 1, +1 dans la compétence liée à cette Branche ; au rang 3, un concept fusionne une de tes Branches avec celle de ton symbiote.${Object.keys(bonus).length ? ` <span class="gold">Bonus : ${Object.entries(bonus).map(([k, v]) => `${esc(S.skillLabel(k))} +${v}`).join(", ")}</span>` : ""}</p>`
      : "";
    return `<p class="hint left">Niveau de Symbiose ${n} : ${n} point(s) à répartir librement (rang ${S.SYMBIOSIS_RANK_MAX} maximum).</p>${bonusLine}
      <div class="counters"><span class="${used === n ? "ok" : used > n ? "over" : ""}">Points : ${used}/${n}</span></div>
      ${cards}
      ${d.symbioses.length < S.SYMBIOSES.length ? `<button class="wide" data-act="wiz-symadd">+ Ajouter une Symbiose</button>` : ""}`;
  },
  recap(d) {
    const errors = S.creationErrors(d);
    const skills = S.creationSkills(d);
    const list = S.SKILLS.filter((s) => skills[s.key]).sort((a, b) => skills[b.key] - skills[a.key]);
    return `<dl class="recap">
        <dt>Nom</dt><dd>${esc(d.name || "—")}</dd>
        ${S.BRANCH_SLOTS?.length ? `<dt>Branches</dt><dd>${d.branches.map((x) => esc(x.branch || "?")).join(" → ")}
          <br><small>${M.branchCounts(d.branches.map((x) => x.branch)).map(([n, c]) => `${esc(n)} ${c}`).join(" · ")}</small></dd>` : ""}
        <dt>Compétences</dt><dd>${list.map((s) => `${s.label} ${skills[s.key]}`).join(", ") || "—"}</dd>
        ${d.trees
          .map(
            (t, i) => `<dt>${S.TERMS.tree} ${i + 1}</dt><dd>${esc(t.name.toUpperCase() || "—")}${t.skill ? ` (${S.skillLabel(t.skill)})` : ""}
            ${t.powers.slice(0, S.creationTreeCount(t, skills, i)).map((x) => `<br><small>• ${esc(x)}</small>`).join("")}
            ${S.POWERS[i].biology && t.bio ? `<br><small>${esc(S.TERMS.organ ?? "Biologie")} : ${esc(t.bio)}</small>` : ""}
            ${S.POWERS[i].biology && S.evolvedTrees(d).has(i) ? `<br><small>${esc(S.TERMS.organEvolution ?? "Seconde Biologie")} : ${esc(t.bio2)}</small>` : ""}</dd>`
          )
          .join("")}
        <dt>Symbioses</dt><dd>${d.symbioses.map((s) => `${esc(s.name || "?")} (${s.rank})${s.branch || s.skill ? ` <small>→ ${esc((s.branch || "?").toUpperCase())}${s.skill ? `, +1 ${esc(S.skillLabel(s.skill))}` : ""}${s.rank >= S.SYMBIOSIS_POWER_RANK && d.trees[s.own]?.name ? ` · fusion avec ${esc(d.trees[s.own].name.toUpperCase())}` : ""}</small>` : ""}`).join("<br>")}</dd>
        <dt>Niveaux</dt><dd>${S.TERMS.level} ${d.branches.length} · Symbiose ${d.symbiosisLevel}</dd>
      </dl>
      <label class="field"><span>Apparence <small>(facultatif)</small></span>
        <textarea data-wiz="appearance" rows="3" placeholder="À quoi ressemble le personnage, avec ses transformations ?">${esc(d.appearance ?? "")}</textarea></label>
      ${aiBtn("look", 0, d.branches.length - 1, "Proposer une apparence")}
      ${errors.length ? `<ul class="errors">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p class="hint">Tout est prêt. ${S.foundry ? "La fiche pourra être exportée vers Foundry depuis le coffre." : "La fiche s'exportera au format de l'app (pas encore de modèle Foundry pour cette version)."}</p>`}`;
  },
};

// Symbiose V2 au rang 3 : laquelle des Branches d'Anthèse du personnage fusionne (elles seront nommées plus loin)
function wizSymbiosisOwn(d, s, i) {
  const T = S.TERMS;
  const n = S.treesAt(d.branches.length - 1);
  const opts = Array.from({ length: n }, (_, k) => {
    const nm = d.trees[k]?.name?.trim();
    return `<button class="choice ${s.own === k ? "on" : ""}" data-act="wiz-symown" data-i="${i}" data-k="${k}">${esc(nm ? nm.toUpperCase() : `${T.tree} ${k + 1}`)}</button>`;
  }).join("");
  return `<p class="hint left">Ta ${T.tree} d'Anthèse fusionnée avec ${esc((s.branch || "la Branche du symbiote").toUpperCase())} :</p><div class="choices">${opts}</div>`;
}

// Symbiose V2 dans l'assistant : Branche liée (copiable depuis le coffre) et sa compétence
function wizSymbiosisLink(s, i) {
  const options = vaultBranches();
  return `${options.length ? `<select data-symcopy="${i}" aria-label="Se lier à une Branche du coffre"><option value="">Se lier à une Branche du coffre…</option>${options.map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join("")}</select>` : ""}
    <div class="line sym-link"><input type="text" data-wiz="symbioses.${i}.branch" value="${esc(s.branch ?? "")}" placeholder="Branche liée (ex. CROQUEMITAINE)" autocomplete="off">
      <select data-wiz="symbioses.${i}.skill" data-wiz-render aria-label="Compétence liée"><option value="">Compétence…</option>
      ${S.SKILLS.map((k) => `<option value="${k.key}" ${k.key === s.skill ? "selected" : ""}>${k.label}</option>`).join("")}</select></div>`;
}

function wizardView() {
  const { d } = ui.wizard;
  const steps = wizSteps();
  ui.wizard.step = M.clamp(ui.wizard.step, 0, steps.length - 1);
  const i = ui.wizard.step;
  const step = steps[i];
  const progress = steps.map((_, j) => `<span class="${j === i ? "on" : j < i ? "done" : ""}"></span>`).join("");
  const last = /recap$/.test(step.type);
  const level = !!ui.wizard.level;
  return `<header class="topbar">
      <button class="icon" data-act="wiz-prev" aria-label="${i ? "Étape précédente" : "Annuler"}">${icon("back")}</button>
      <h1>${esc(step.label)} <small>${i + 1}/${steps.length}</small></h1>
      <button class="icon" data-act="wiz-cancel" aria-label="${level ? "Annuler la montée" : "Annuler la création"}">${icon("close")}</button>
    </header>
    <div class="wiz-progress">${progress}</div>
    <main class="content wizard">${WIZ_VIEWS[step.type](d, step)}
      <div class="wiz-nav">
        ${last
          ? level
            ? `<button class="primary" data-act="level-apply" ${steps.flatMap(wizErrors).length ? "disabled" : ""}>${ui.wizard.sym ? "Nouer ce lien" : `Faire éclore ce ${S.TERMS.level === "Nœud" ? "Nœud" : "niveau"}`}</button>`
            : `<button class="primary" data-act="wiz-create" ${S.creationErrors(d).length ? "disabled" : ""}>Créer la fiche</button>`
          : `<button class="primary" data-act="wiz-next">Suivant</button>`}
      </div>
    </main>${ui.ai ? aiPanel() : ""}`;
}

function setWizField(path, value) {
  const parts = path.split(".");
  let o = ui.wizard.d;
  for (const k of parts.slice(0, -1)) o = o[k];
  o[parts.at(-1)] = value;
}

const TAB_VIEWS = {
  skills: skillsTab, health: healthTab, powers: powersTab, growth: growthTab, perso: persoTab, history: historyTab,
  hull: hullTab, sails: sailsTab, nav: navTab, arsenal: arsenalTab,
};

// --- Vues : nef ------------------------------------------------------------
// La jauge de slots (le « puzzle ») est en tête de chaque onglet du nef
function slotGauge(p) {
  const cap = S.capacity(p);
  const used = S.slotsUsed(p);
  const free = cap - used;
  const cells = S.slotCells(p)
    .map((c) => `<span class="slot ${c.kind}${c.over ? " over" : ""}" title="${esc(c.name ?? "libre")}"></span>`)
    .join("");
  return `<section class="card slot-card">
    <div class="line"><strong>Slots ${used} / ${cap}</strong>
      <small>Voilure ${S.sailSlots(p)} · Arsenal ${S.arsenalSlots(p)}</small></div>
    <div class="slot-grid" aria-hidden="true">${cells}</div>
    ${free < 0 ? `<p class="errors">Surcharge : ${-free} slot(s) de trop pour cette coque.</p>` : `<small class="muted">${free} slot(s) libre(s)</small>`}
  </section>`;
}

const field = (label, key, value, ph = "") =>
  `<label class="field"><span>${label}</span><input type="text" data-bind="${key}" value="${esc(value ?? "")}" placeholder="${esc(ph)}" autocomplete="off"></label>`;
const area = (key, value, ph = "") => `<textarea data-bind="${key}" rows="2" placeholder="${esc(ph)}">${esc(value ?? "")}</textarea>`;

function hullTab(s) {
  const p = s.props;
  const hull = ui.edit
    ? `${field("Type de coque", "CoqueNom", p.CoqueNom, "Ex. : caraque de chêne-lune")}
      <div class="line"><span>Slots de la coque</span>${stepper("CoqueSlots", S.capacity(p), 0, S.MAX_HULL_SLOTS)}</div>`
    : `<div class="line"><strong>${esc(p.CoqueNom || "Coque sans nom")}</strong><span class="chip">${S.capacity(p)} slots</span></div>`;
  return `${slotGauge(p)}
    <section class="card"><h2>Coque</h2>${hull}
      <h3 class="sub">Apparence</h3>${rich(s, "CoqueApparence", ui.edit, "Apparence à décrire")}</section>
    ${portraitCard(s)}
    <section class="card"><h2>Notes</h2>${rich(s, "Notes", true, "Aucune note")}</section>`;
}

function sailsTab(s) {
  const p = s.props;
  const sails = S.sails(p);
  const cards = sails
    .map((x, i) =>
      ui.edit
        ? `<section class="card ship-item sail">
          <div class="line"><input type="text" data-bind="Voilures.${i}.nom" value="${esc(x.nom)}" placeholder="Voile ${i + 1}" autocomplete="off">
            <button class="ghost danger small" data-act="ship-del" data-list="Voilures" data-i="${i}" aria-label="Retirer">${icon("close")}</button></div>
          <div class="line"><span>Slots</span>${stepper(`Voilures.${i}.slots`, S.slotsOf(x), 1, S.MAX_HULL_SLOTS)}</div>
          <div class="line"><span>Vitesse</span>${stepper(`Voilures.${i}.vitesse`, M.num(x.vitesse), 0, S.MAX_SAIL_SPEED)}</div>
          ${area(`Voilures.${i}.description`, x.description, "Description (facultatif)")}
        </section>`
        : `<section class="card ship-item sail"><div class="line"><strong>${esc(x.nom || "Voile " + (i + 1))}</strong>
            <span class="chips"><span class="chip">${S.slotsOf(x)} slot(s)</span><span class="chip gold">+${M.num(x.vitesse)} vitesse</span></span></div>
          ${x.description ? `<p class="muted small-text">${esc(x.description)}</p>` : ""}</section>`
    )
    .join("");
  return `${slotGauge(p)}
    <h2 class="section-title">Voilure · vitesse ${S.speed(p)}</h2>
    ${cards || `<p class="empty">Aucune voile.${ui.edit ? "" : " Active le mode édition pour en ajouter."}</p>`}
    ${ui.edit ? `<button class="wide" data-act="ship-add" data-list="Voilures">+ Ajouter une voile</button>` : ""}`;
}

function navTab(s) {
  const p = s.props;
  const skill = p.NavCompetence || "";
  const v = S.navValue(p);
  const powers = S.navPowers(p);
  if (ui.edit) {
    const chars = vaultSheets().filter((x) => I.systemOf(x).kind !== "ship");
    const options = chars.flatMap((c) => {
      const cs = I.systemOf(c);
      return cs.POWERS.map((tr, i) => [c, cs, tr, i]).filter(([, , tr]) => (c.props[tr.title] || "").trim())
        .map(([c, , tr, i]) => `<option value="${c.id}|${i}">${esc(c.name)} — ${esc(c.props[tr.title])}</option>`);
    });
    return `${slotGauge(p)}
      <section class="card"><h2>Navigateur</h2>
        ${options.length ? `<label class="field"><span>Copier depuis une fiche du coffre</span>
          <select data-navcopy><option value="">Choisir une Branche…</option>${options.join("")}</select></label>` : ""}
        ${field("Personnage", "NavNom", p.NavNom, "Nom du navigateur")}
        ${field("Branche de navigation", "NavBranche", p.NavBranche, "Ex. : CHANT DES VENTS")}
        <label class="line">Compétence ${skillSelect("NavCompetence", skill)}</label>
        <div class="line"><span>Valeur</span>${stepper("NavValeur", v, 0, S.SKILL_MAX)}</div>
        <h3 class="sub">Pouvoirs de la Branche</h3>
        ${powers.map((x, i) => `<div class="line power-edit">${area(`NavPouvoirs.${i}`, x, `Pouvoir ${i + 1}`)}
          <button class="ghost danger small" data-act="ship-del" data-list="NavPouvoirs" data-i="${i}" aria-label="Retirer">${icon("close")}</button></div>`).join("")}
        ${powers.length < S.MAX_POWERS ? `<button class="wide" data-act="ship-add" data-list="NavPouvoirs">+ Ajouter un pouvoir</button>` : ""}
      </section>`;
  }
  const label = p.NavBranche || "Navigation";
  return `${slotGauge(p)}
    <section class="card power">
      <div class="power-head">
        <div class="power-title"><strong>${esc((p.NavBranche || "Branche de navigation").toUpperCase())}</strong>
          ${skill ? `<span class="chip">${esc(S.skillLabel(skill))}</span>` : ""}</div>
        ${skill ? `<button class="power-roll" data-act="roll" data-skill="${skill}" data-base="${v}" data-label="${esc(label)}" aria-label="Jet de navigation">${icon("dice")}${v}</button>` : ""}
      </div>
      <p class="muted small-text">${esc(p.NavNom || "Navigateur sans nom")}</p>
      ${powers.some((x) => x.trim()) ? `<ol class="power-list">${powers.filter((x) => x.trim()).map((x, i) => `<li><span class="p-num">${i + 1}</span><div class="rich-flow"><p>${esc(x)}</p></div></li>`).join("")}</ol>` : `<p class="muted">Aucun pouvoir. Active le mode édition pour les écrire, ou copie la Branche d'un personnage du coffre.</p>`}
      ${!skill ? `<p class="hint left">Choisis la compétence du navigateur pour lancer les dés.</p>` : ""}
    </section>`;
}

function arsenalTab(s) {
  const p = s.props;
  const items = S.arsenal(p);
  const cards = items
    .map((x, i) => {
      const flore = x.type === "Flore";
      return ui.edit
        ? `<section class="card ship-item ${flore ? "flora" : "fauna"}">
          <div class="line"><div class="seg">${S.ARSENAL_TYPES.map((t) => `<button class="${x.type === t ? "on" : ""}" data-act="ship-type" data-i="${i}" data-v="${t}">${t}</button>`).join("")}</div>
            <button class="ghost danger small" data-act="ship-del" data-list="Arsenal" data-i="${i}" aria-label="Retirer">${icon("close")}</button></div>
          <input type="text" data-bind="Arsenal.${i}.nom" value="${esc(x.nom)}" placeholder="Nom de la ${(x.type || "faune").toLowerCase()}" autocomplete="off">
          <div class="line"><span>Slots</span>${stepper(`Arsenal.${i}.slots`, S.slotsOf(x), 1, S.MAX_HULL_SLOTS)}</div>
          ${area(`Arsenal.${i}.pouvoir`, x.pouvoir, "Pouvoir (une phrase, sans règle chiffrée)")}
        </section>`
        : `<section class="card ship-item ${flore ? "flora" : "fauna"}"><div class="line"><strong>${esc(x.nom || x.type || "Arsenal")}</strong>
            <span class="chips"><span class="chip">${esc(x.type || "Faune")}</span><span class="chip">${S.slotsOf(x)} slot(s)</span></span></div>
          ${x.pouvoir ? `<p>${esc(x.pouvoir)}</p>` : `<p class="muted small-text">Pouvoir à décrire</p>`}</section>`;
    })
    .join("");
  return `${slotGauge(p)}
    <h2 class="section-title">Arsenal · faunes et flores</h2>
    ${cards || `<p class="empty">Arsenal vide.${ui.edit ? "" : " Active le mode édition pour en ajouter."}</p>`}
    ${ui.edit ? `<div class="row-actions"><button data-act="ship-add" data-list="Arsenal" data-v="Faune">+ Faune</button><button data-act="ship-add" data-list="Arsenal" data-v="Flore">+ Flore</button></div>` : ""}`;
}

// Branches (Arbres) des personnages du coffre, pour s'y lier (Symbiose) ou copier un navigateur
function vaultBranches() {
  return vaultSheets()
    .filter((x) => I.systemOf(x).kind !== "ship" && !(ui.wizard?.level && x.id === ui.sheetId)) // on ne se lie pas à soi-même
    .flatMap((c) => {
      const cs = I.systemOf(c);
      return cs.POWERS.map((tr, i) => ({ c, tr, i, title: (c.props[tr.title] || "").trim() }))
        .filter((x) => x.title)
        .map(({ c, tr, i, title }) => ({ value: `${c.id}|${i}`, label: `${c.name} — ${title}`, name: c.name, branch: title, skill: c.props[tr.skill] || "" }));
    });
}

// Navigateur copié d'une Branche (Arbre) d'un personnage du coffre : nom, compétence, valeur, pouvoirs
function copyNavigator(ship, value) {
  const [id, idx] = value.split("|");
  const c = sheets.find((x) => x.id === id);
  if (!c) return;
  const cs = I.systemOf(c);
  const tr = cs.POWERS[Number(idx)];
  if (!tr) return;
  const p = ship.props;
  const skill = c.props[tr.skill] || "";
  p.NavNom = c.name;
  p.NavBranche = (c.props[tr.title] || "").trim();
  p.NavCompetence = skill;
  p.NavValeur = String(M.num(c.props[skill]));
  p.NavPouvoirs = tr.texts.slice(0, cs.treePowerCount(c.props, tr)).map((k) => htmlToText(c.props[k])).filter((x) => x.trim());
  persist();
  toast(`Navigateur : ${c.name} (${p.NavBranche})`);
}

// --- Jet de dés ------------------------------------------------------------
function rollView(s) {
  const r = s.history.find((h) => h.id === ui.roll);
  if (!r) return "";
  const fresh = ui.freshRoll === r.id; // l'animation ne joue qu'au moment du jet
  ui.freshRoll = null;
  const sum = M.diceSum(r.dice);
  const dice = r.dice
    .map(
      (v, i) => `<button class="die f${v + 1} ${ui.dieMenu === i ? "sel" : ""} ${v !== r.orig[i] ? "changed" : ""}" style="--i:${i}"
        data-act="die" data-i="${i}" aria-label="Dé ${i + 1} : ${M.signed(v)}">${M.faceSymbol(v)}</button>`
    )
    .join("");
  const menu =
    ui.dieMenu != null
      ? `<div class="die-menu"><span>Dé ${ui.dieMenu + 1}, échanger avec le pot commun :</span>
          <div class="row-actions">
            ${[-1, 0, 1].map((v) => `<button class="die small f${v + 1}" data-act="die-set" data-v="${v}" aria-label="${M.signed(v)}">${M.faceSymbol(v)}</button>`).join("")}
            <button data-act="die-reroll">Relancer ce dé</button>
          </div></div>`
      : `<p class="hint">Touche un dé pour l'échanger avec le pot commun ou le relancer.</p>`;
  const detail = [`Dés ${M.signed(sum)}`, r.skill ? `${S.skillLabel(r.skill)} ${r.base}` : null, r.mod ? `Modif. ${M.signed(r.mod)}` : null]
    .filter(Boolean)
    .join(" · ");
  return `<div class="overlay" data-act="backdrop">
    <div class="panel roll-panel ${fresh ? "rolling" : ""}" role="dialog" aria-label="Résultat du jet">
      <h2>${esc(r.label)}</h2>
      <div class="dice">${dice}</div>
      <div class="total" aria-live="polite">${M.rollTotal(r)}</div>
      <p class="detail">${detail}</p>
      ${menu}
      ${r.log.length ? `<ul class="roll-log">${r.log.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
      <div class="row-actions">
        <button class="primary" data-act="reroll-all">Nouveau jet</button>
        <button data-act="close-roll">Fermer</button>
      </div>
    </div></div>`;
}

function doRoll({ skill = null, label = "", base = null }) {
  const s = current();
  base = base != null ? base : skill ? M.num(s.props[skill]) : 0;
  const name = skill ? (label ? `${label} (${S.skillLabel(skill)})` : S.skillLabel(skill)) : label || "Jet libre";
  pushRoll(s, M.makeRoll({ label: name, skill, base, mod: ui.mod }));
  ui.mod = 0;
}

function pushRoll(s, r) {
  s.history.unshift(r);
  if (s.history.length > HISTORY_MAX) s.history.length = HISTORY_MAX;
  link?.roll(s, r);
  ui.roll = ui.freshRoll = r.id;
  ui.dieMenu = null;
  navigator.vibrate?.([0, 330, 12, 138, 12, 138, 12, 138, 30]); // un petit choc par dé qui s'arrête (voir .rolling)
  persist();
}

const currentRoll = () => current()?.history.find((h) => h.id === ui.roll);

// --- Import / export -------------------------------------------------------
function importText(text) {
  try {
    if (text.includes(`"${X.BACKUP_FORMAT}"`)) {
      const data = JSON.parse(text);
      if (data?.format === X.BACKUP_FORMAT) {
        ui.restore = X.parseBackup(data);
        return true;
      }
    }
    importParsed(I.importAny(text));
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

// Ajoute (ou remplace) une fiche dans le coffre ; foundry = acteur Foundry à garder pour l'export
function importParsed({ sheet, foundry }) {
  const existing = sheets.find((x) => x.id === sheet.id || (sheet.sourceId && x.sourceId === sheet.sourceId));
  let target = sheet;
  if (existing && confirm(`La fiche « ${existing.name} » existe déjà. La remplacer ? (son historique de jets est conservé)`)) {
    Object.assign(existing, {
      name: sheet.name,
      system: sheet.system,
      props: sheet.props,
      items: sheet.items,
      template: sheet.template,
      portrait: sheet.portrait ?? existing.portrait,
      updatedAt: Date.now(),
    });
    for (const k of M.EXTRA_KEYS) if (sheet[k] !== undefined) existing[k] = sheet[k];
    target = existing;
    toast(`Fiche « ${existing.name} » mise à jour`);
  } else {
    if (existing) sheet.id = M.newId();
    sheets.push(sheet);
    toast(`Fiche « ${sheet.name} » importée`);
  }
  if (foundry) saveFoundry(target.id, foundry);
  persistAll();
}

// --- Lien en direct avec Foundry (voir link.js) ---
// Un personnage arrive de Foundry : fusionné avec la fiche du coffre qui a la même identité
function receiveActor(actor, baseOf, folder, choiceOf = () => null, token = false) {
  let remote;
  try {
    remote = I.importAny(JSON.stringify(actor)).sheet;
  } catch (e) {
    toast(e.message);
    return null;
  }
  const sys = I.systemOf(remote);
  let sheet = sheets.find((x) => x.sourceId === actor._id && x.system === remote.system);
  let changed = true;
  if (sheet) {
    const base = baseOf(sheet.id);
    const choice = choiceOf(sheet.id);
    let next = remote;
    // « foundry » : même fusion, mais sur un champ changé des deux côtés c'est Foundry qui l'emporte
    if (base) next = choice === "foundry" ? F.merge(sys, base, remote, { ...F.snapshot(sheet), template: remote.template }) : F.merge(sys, base, F.snapshot(sheet), remote);
    else if (choice) next = choice === "app" ? sheet : remote;
    else if (
      F.diff(sys, F.snapshot(remote), F.snapshot(sheet)) &&
      !confirm(`« ${sheet.name} » est différente dans Foundry et dans l'app. OK : garder la version de Foundry. Annuler : garder celle de l'app et l'envoyer à Foundry.`)
    )
      next = sheet;
    changed = !!F.diff(sys, F.snapshot(sheet), F.snapshot(next));
    if (changed) {
      for (const k of ["name", "props", "items", "template", "portrait", ...M.EXTRA_KEYS]) next[k] == null ? delete sheet[k] : (sheet[k] = next[k]);
      sheet.updatedAt = Date.now();
    }
  } else {
    sheet = structuredClone(remote);
    if (token) sheet.token = true;
    if (ui.host) sheet.id = `fvtt-${actor._id}`; // identité stable d'une ouverture à l'autre (épingles, récentes)
    sheets.push(sheet);
    if (!ui.host && !choiceOf(sheet.id)) openSheet(sheet.id);
  }
  if (ui.host && (sheet.folder ?? "") !== (folder ?? "")) {
    sheet.folder = folder ?? "";
    changed = true;
  }
  saveFoundry(sheet.id, actor);
  if (changed) {
    persistAll();
    renderWhenIdle();
  }
  return { sheet, remote };
}
function openSheet(id) {
  const s = sheets.find((x) => x.id === id);
  if (!s) return;
  ui.view = "sheet";
  ui.sheetId = id;
  ui.wizard = null;
  ui.edit = false;
  ui.rich = null;
  ui.tab = I.systemOf(s).TABS?.[0][0] ?? "skills";
  ui.openPowers.clear();
  rememberRecent(id);
}
// Personnage supprimé dans Foundry, ou dont le joueur n'est plus propriétaire
function dropActor(actorId) {
  const s = sheets.find((x) => x.sourceId === actorId);
  if (!s || !ui.host) return;
  sheets = sheets.filter((x) => x !== s);
  store.removeItem(foundryKey(s.id));
  if (ui.sheetId === s.id) {
    Object.assign(ui, { view: ui.group ? "group" : "vault", sheetId: null, edit: false, rich: null, menuFor: null });
    toast(`« ${s.name} » n'est plus accessible dans Foundry`);
  }
  render();
}
// Ne pas redessiner sous les doigts : attend la fin de la saisie en cours
let idle = null;
function renderWhenIdle() {
  clearTimeout(idle);
  if (drag?.ghost) return void (idle = setTimeout(renderWhenIdle, 200));
  const typing = app.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (typing || ui.rich) idle = setTimeout(renderWhenIdle, 600);
  else render();
}
// --- Synchroniser le coffre avec Foundry : rien n'est changé avant la validation ---
function planSync({ actors, can, asked, gm }) {
  const remotes = [];
  for (const actor of actors)
    try {
      remotes.push({ actorId: actor._id, actor, sheet: I.importAny(JSON.stringify(actor)).sheet });
    } catch {} // pas une fiche Anthèse lisible
  const rows = F.syncPlan(sheets, remotes, link.baseOf, I.systemOf, { gm, asked });
  Object.assign(ui, { view: "vault", sheetId: null, wizard: null, edit: false, rich: null, menuFor: null, restore: null, roll: null });
  ui.sync = { rows, actors: new Map(remotes.map((r) => [r.actorId, r.actor])), can, done: false };
  if (rows.every((r) => r.kind === "same")) applySync(); // rien à décider : les fiches se suivent, c'est tout
  render();
}
const SYNC_TEXT = {
  add: () => "Seulement dans Foundry : ajouter à l'app",
  update: (r) => ({ foundry: "Mettre à jour dans l'app", app: "Mettre à jour dans Foundry", both: "Changée des deux côtés, sans conflit : réunir les changements" })[r.from],
  replace: (r) => `${r.old} dans l'app, ${r.system} dans Foundry : prendre la ${r.system} (ta fiche ${r.old} est gardée à part)`,
  offer: (r) =>
    r.asked ? "Déjà proposée, en attente du MJ : envoyer de nouveau"
      : r.gone ? "N'est plus dans Foundry, ou ne t'est plus attribuée : proposer de nouveau"
      : ui.sync.can.create ? "Seulement dans l'app : créer dans Foundry" : "Seulement dans l'app : proposer au MJ",
};
function syncRow(r, i) {
  const title = `<strong>${esc(r.name)}</strong>`;
  if (ui.sync.done) return `<li class="sync-row"><span>${title}<small class="${r.failed ? "bad" : ""}">${esc(r.result)}</small></span></li>`;
  if (r.kind !== "conflict")
    return `<li class="sync-row"><label><input type="checkbox" data-sync="${i}" ${r.on ? "checked" : ""}><span>${title}<small>${SYNC_TEXT[r.kind](r)}</small></span></label></li>`;
  const what = r.fields.slice(0, 4).join(", ") + (r.fields.length > 4 ? "…" : "");
  return `<li class="sync-row conflict"><span>${title}<small>${r.linked ? "Changée des deux côtés" : "Versions différentes"} : ${esc(what)}. Quelle version garder ?</small></span>
    <div class="seg">${[["foundry", "Foundry"], ["app", "L'app"], ["skip", "Plus tard"]].map(([k, l]) => `<button data-act="sync-choice" data-i="${i}" data-v="${k}" class="${r.choice === k ? "on" : ""}" aria-pressed="${r.choice === k}">${l}</button>`).join("")}</div></li>`;
}
function syncDialog() {
  const { rows, done } = ui.sync;
  const shown = rows.map((r, i) => [r, i]).filter(([r]) => r.kind !== "same" && (!done || r.result));
  const same = rows.filter((r) => r.kind === "same").length;
  const boxes = shown.filter(([r]) => r.kind !== "conflict");
  const all = boxes.every(([r]) => r.on);
  return `<div class="overlay"><div class="panel menu-panel sync-panel" role="dialog" aria-label="Synchroniser mon coffre">
      <h2>${done ? "Coffre synchronisé" : "Synchroniser mon coffre"}</h2>
      ${same ? `<p>${same} fiche(s) déjà à jour.</p>` : ""}
      ${shown.length ? "" : `<p>${done ? "Aucun changement." : "Rien d'autre à synchroniser."}</p>`}
      ${!done && boxes.length > 1 ? `<button class="ghost small" data-act="sync-all">${all ? "Tout décocher" : "Tout cocher"}</button>` : ""}
      ${shown.length ? `<ul class="sync-list">${shown.map(([r, i]) => syncRow(r, i)).join("")}</ul>` : ""}
      <p class="muted small-text">${done ? "Tant que Foundry et l'app restent ouverts, ces fiches se suivent en direct." : "Aucune fiche n'est supprimée, ni ici ni dans Foundry."}</p>
      ${done ? `<button class="primary" data-act="sync-close">Terminé</button>` : `<button class="primary" data-act="sync-ok">Synchroniser</button><button class="ghost" data-act="sync-close">Annuler</button>`}
    </div></div>`;
}
// Fiche d'un ancien modèle mise de côté : copie sans lien avec le personnage de Foundry
function setAside(old) {
  const actorId = old.sourceId;
  const stored = loadFoundry(old.id);
  const kept = { color: old.color, colorAuto: old.colorAuto, journal: old.journal, history: old.history, folder: old.folder, portrait: old.portrait };
  old.sourceId = M.foundryId();
  old.name = `${old.name} (${I.systemOf(old).short})`;
  old.folder = "Anciennes fiches";
  link.forget(old.id);
  if (stored) saveFoundry(old.id, { ...stored, _id: old.sourceId });
  // Ce que Foundry ne connaît pas suit le personnage sur sa nouvelle fiche
  return () => {
    const s = sheets.find((x) => x.sourceId === actorId);
    if (!s) return;
    for (const [k, v] of Object.entries(kept)) if (v != null && (s[k] == null || (Array.isArray(s[k]) && !s[k].length))) s[k] = structuredClone(v);
    if (pinnedIds.delete(old.id)) pinnedIds.add(s.id);
    saveIdList(PINNED_KEY, [...pinnedIds]);
  };
}
function applySync() {
  const { rows, actors, can } = ui.sync;
  const adopt = [];
  const after = [];
  const offers = [];
  for (const r of rows) {
    if (r.kind === "conflict" ? r.choice === "skip" : !r.on) {
      if (r.kind === "conflict") r.result = "Laissée de côté : les deux versions restent telles quelles";
      continue;
    }
    if (r.kind === "offer") {
      offers.push(r);
      continue;
    }
    if (r.kind === "replace") after.push(setAside(sheets.find((s) => s.id === r.id)));
    adopt.push({ actor: actors.get(r.actorId), choice: r.kind === "conflict" ? r.choice : "merge" });
    r.result = { add: "Ajoutée à l'app", update: "Mise à jour", replace: `${r.system} ajoutée, ${r.old} rangée dans « Anciennes fiches »`, conflict: `Version ${r.choice === "app" ? "de l'app" : "de Foundry"} gardée` }[r.kind];
  }
  ui.sync.done = true;
  link.adopt(adopt);
  after.forEach((f) => f());
  for (const r of offers) {
    const s = sheets.find((x) => x.id === r.id);
    s.sourceId ??= M.foundryId();
    r.result = can.create ? "Création dans Foundry…" : "Envoi au MJ…";
    link.offer(s);
  }
  persistAll();
}
// Réponse de Foundry à une fiche proposée
function offerDone({ id, asked, error }) {
  const r = ui.sync?.rows.find((x) => x.kind === "offer" && x.id === id);
  const text = error || (asked ? "Proposée au MJ : elle apparaîtra dans Foundry dès qu'il l'acceptera" : "Créée dans Foundry");
  if (!r) return toast(text);
  r.result = text;
  r.failed = !!error;
  render();
}
function showLink({ on, world, can }) {
  if (ui.host) {
    if (can) ui.host = { ...ui.host, can };
    return;
  }
  const el = $("#link-bar");
  el.hidden = false;
  el.className = on ? "on" : "off";
  el.textContent = on ? `Lié à Foundry${world ? " : " + world : ""}` : "Lien avec Foundry interrompu : tes changements partiront au retour";
}

// --- Partage par QR code ---------------------------------------------------
function qrSvg(text) {
  const q = qrcode(0, "M");
  q.addData(text, "Alphanumeric");
  q.make();
  const n = q.getModuleCount();
  const m = 4; // marge blanche obligatoire autour du code
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg class="qr-svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" role="img" aria-label="QR code">
    <rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const QR_INTERVAL = 1300; // ms entre deux QR codes
let qrTimer = null;

function qrBox() {
  const { chunks, k, paused } = ui.qr;
  return `${qrSvg(chunks[k])}
    <div class="qr-dots">${chunks.map((_, i) => `<span class="${i === k ? "on" : ""}"></span>`).join("")}</div>
    <p class="hint">Code ${k + 1} / ${chunks.length}${chunks.length > 1 ? (paused ? " · en pause (touche pour reprendre)" : " · défilement automatique") : ""}</p>`;
}

function qrDialog() {
  return `<div class="overlay" data-act="backdrop">
    <div class="panel qr-panel" role="dialog" aria-label="Partager par QR code">
      <h2>${esc(ui.qr.name)}</h2>
      <p class="hint">Sur l'autre téléphone : coffre → « Scanner un QR », puis vise cet écran.${ui.qr.chunks.length > 1 ? " Garde-le visé pendant que les codes défilent." : ""}</p>
      <div id="qr-box" data-act="qr-pause">${qrBox()}</div>
      <p class="hint small-text">Le portrait et l'historique des jets ne sont pas transmis.</p>
      <div class="row-actions"><button class="primary" data-act="qr-close">Terminé</button></div>
    </div></div>`;
}

function startQrTimer() {
  clearInterval(qrTimer);
  if (!ui.qr || ui.qr.chunks.length < 2) return;
  qrTimer = setInterval(() => {
    if (!ui.qr) return clearInterval(qrTimer);
    if (ui.qr.paused) return;
    ui.qr.k = (ui.qr.k + 1) % ui.qr.chunks.length;
    const box = $("#qr-box");
    if (box) box.innerHTML = qrBox();
  }, QR_INTERVAL);
}

async function showQr(id) {
  const s = sheets.find((x) => x.id === id);
  if (!s) return;
  const sys = I.systemOf(s);
  try {
    const chunks = await Sh.encodeChunks(Sh.packSheet(s, sys, await loadBlank(sys)));
    ui.qr = { name: s.name, chunks, k: 0, paused: false };
    history.pushState({ v: "overlay" }, "");
    render();
    startQrTimer();
  } catch (e) {
    toast("Impossible de créer le QR code : " + e.message);
  }
}

function closeQr() {
  clearInterval(qrTimer);
  ui.qr = null;
}

// Scan : lecteur intégré de Chrome (BarcodeDetector), sinon jsQR chargé à la demande
const scanner = { stream: null, timer: null, collector: null };

function scanDialog() {
  const { received, total } = ui.scan;
  return `<div class="overlay" data-act="backdrop">
    <div class="panel scan-panel" role="dialog" aria-label="Scanner un QR code">
      <h2>Scanner une fiche</h2>
      <div class="scan-view"><video id="scan-video" playsinline muted></video><div class="scan-frame"></div></div>
      <p class="hint" id="scan-status">${scanStatus(received, total)}</p>
      <div class="row-actions"><button data-act="scan-close">Annuler</button></div>
    </div></div>`;
}

const scanStatus = (received, total) =>
  total ? `QR codes reçus : <b>${received} / ${total}</b>. Reste visé sur l'autre écran…` : "Vise le QR code affiché sur l'autre téléphone.";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const el = document.createElement("script");
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error("lecteur de QR introuvable"));
    document.head.append(el);
  });
}

async function makeDetector(video) {
  if ("BarcodeDetector" in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes("qr_code")) {
        const bd = new window.BarcodeDetector({ formats: ["qr_code"] });
        return async () => (await bd.detect(video)).map((c) => c.rawValue);
      }
    } catch {}
  }
  await loadScript("vendor/jsQR.js");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return async () => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w) return [];
    const scale = Math.min(1, 960 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const r = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
    return r ? [r.data] : [];
  };
}

async function startScan() {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast("Caméra indisponible sur ce navigateur (l'app doit être ouverte en https).");
    return;
  }
  ui.scan = { received: 0, total: 0 };
  history.pushState({ v: "overlay" }, "");
  render();
  const video = $("#scan-video");
  try {
    scanner.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    video.srcObject = scanner.stream;
    await video.play();
  } catch {
    toast("Accès à la caméra refusé.");
    history.back();
    return;
  }
  let detect;
  try {
    detect = await makeDetector(video);
  } catch (e) {
    toast("Scan impossible : " + e.message);
    history.back();
    return;
  }
  scanner.collector = new Sh.ChunkCollector();
  const loop = async () => {
    if (!scanner.stream) return;
    try {
      for (const text of await detect()) {
        if (scanner.collector.add(text)) {
          navigator.vibrate?.(20);
          ui.scan = { received: scanner.collector.received, total: scanner.collector.total };
          const st = $("#scan-status");
          if (st) st.innerHTML = scanStatus(ui.scan.received, ui.scan.total);
        }
      }
    } catch {}
    if (scanner.collector.complete) return finishScan();
    scanner.timer = setTimeout(loop, 120);
  };
  loop();
}

function stopCamera() {
  clearTimeout(scanner.timer);
  scanner.stream?.getTracks().forEach((t) => t.stop());
  scanner.stream = null;
}

async function finishScan() {
  const collector = scanner.collector;
  stopCamera();
  try {
    const payload = await collector.payload();
    if (!I.SYSTEMS.some((system) => system.id === payload.s)) throw new Error("Modèle de fiche inconnu dans le QR code.");
    const sys = I.systemById(payload.s);
    const actor = Sh.unpackToActor(payload, await loadBlank(sys));
    importParsed({ sheet: M.fromCSB(actor, sys), foundry: sys.foundry ? actor : null });
    navigator.vibrate?.([30, 60, 30]);
  } catch (e) {
    toast(e.message);
  }
  history.back(); // ferme le scanner
}

function closeScan() {
  stopCamera();
  ui.scan = null;
}

async function exportSheet(id) {
  const s = sheets.find((x) => x.id === id);
  if (!s) return;
  const sys = I.systemOf(s);
  let original = loadFoundry(s.id);
  if (sys.slimStore) {
    s.sourceId ??= M.foundryId(); // identité commune avec Foundry, dès le premier export
    persistAll();
    try {
      original = F.fullActor(sys, original, await loadBlank(sys), s);
    } catch (e) {
      return toast(e.message);
    }
  }
  const safeName = s.name.normalize("NFD").replace(/[^\w-]+/g, "_");
  // Avec l'acteur d'origine : export Foundry (réimportable partout). Sinon : format de l'app.
  const json = original ? JSON.stringify(M.toFoundry(s, original, sys), null, 2) : JSON.stringify(M.exportSheet(s), null, 1);
  await saveFile(json, original ? `fvtt-Actor-${safeName}.json` : `${safeName}.ficherpg.json`, s.name);
}

// Actions d'une fiche du coffre (bouton ⋯)
function sheetMenu() {
  const s = sheets.find((x) => x.id === ui.menuFor);
  if (!s) return "";
  const id = esc(s.id);
  return `<div class="overlay" data-act="backdrop">
    <div class="panel menu-panel" role="dialog" aria-label="Actions pour ${esc(s.name)}" style="${themeVars(s)}">
      <div class="menu-head">${avatar(s)}<div><h2>${esc(s.name)}</h2><small>${esc(cardInfo(s))} · ${s.history.length} jet(s)</small></div></div>
      ${ui.host ? "" : `<button data-act="folder-pick" data-id="${id}">Ranger dans un dossier${folderOf(s) ? ` <small>${esc(folderOf(s))}</small>` : ""}</button>`}
      <button data-act="qr-show" data-id="${id}">Partager par QR code</button>
      <button data-act="export" data-id="${id}">${canExport(s) ? "Exporter (Foundry)" : "Exporter"}</button>
      ${s.system === "anthese-v1" && !ui.host ? `<button data-act="to-v2" data-id="${id}">Créer la version V2</button>` : ""}
      ${ui.host ? "" : `<button class="danger" data-act="delete" data-id="${id}">Supprimer</button>`}
      <button class="ghost" data-act="menu-close">Fermer</button>
    </div></div>`;
}

// --- Couleur de la fiche : remplace l'or de l'app par l'accent du personnage ---
const SWATCHES = ["#c9a45c", "#c8553d", "#d1749b", "#9a6fd0", "#5b82d6", "#3fa7a3", "#5fa657", "#a8a29a"];
const cardAccent = (s) => (M.isColor(s?.color) ? X.accentFrom(s.color, lightTheme) : null);
const themeVars = (s) => {
  const c = cardAccent(s);
  return c ? `--gold:${c};--gold-soft:${c}33` : "";
};

async function colorFromImage(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, 48, 48);
  return X.dominantColor(ctx.getImageData(0, 0, 48, 48).data);
}

// Bandeau d'identité, en tête du premier onglet
function heroBanner(s) {
  const p = s.props;
  const safe = M.isSafePortrait(s.portrait);
  const chips = S.kind === "ship"
    ? `<span class="chip">Vitesse ${S.speed(p)}</span>`
    : `<span class="chip">${S.TERMS.level} ${M.num(p[S.BRANCH_LEVEL])}</span><span class="chip">Symbiose ${M.num(p[S.SYMBIOSIS_LEVEL])}</span><span class="chip">Init. ${S.initiative(p)}</span>`;
  return `<section class="hero">
    ${safe ? `<div class="hero-bg" style="background-image:url(${s.portrait})"></div>` : ""}
    ${heroVine(p)}
    ${safe ? `<img class="hero-portrait" src="${s.portrait}" alt="Portrait de ${esc(s.name)}">` : `<span class="hero-portrait initials" aria-hidden="true">${esc(initials(s.name))}</span>`}
    <div class="hero-text"><h1>${esc(s.name)}</h1><div class="chips">${chips}</div></div>
  </section>`;
}

// --- Motifs végétaux (SVG) ---
const leaf = (x, y, angle, cls = "", k = 1) => `<path class="leaf ${cls}" transform="translate(${x} ${y}) rotate(${angle}) scale(${k})" d="M0 0C5-9 17-10 24-1C17 6 6 7 0 0Z"/>`;
const flower = (x, y, r) =>
  `<g class="flower" transform="translate(${x} ${y})">${[0, 60, 120, 180, 240, 300].map((a) => `<ellipse transform="rotate(${a})" cy="${-r * 0.62}" rx="${r * 0.36}" ry="${r * 0.6}"/>`).join("")}<circle r="${r * 0.28}"/></g>`;
const bud = (x, y) => `<g class="bud" transform="translate(${x} ${y})"><path d="M0-12C8-4 7 6 0 8C-7 6-8-4 0-12Z"/></g>`;

// Végétation de la fiche : elle s'étoffe avec les Nœuds, fleurit avec les évolutions, et une seconde liane suit la Symbiose
function growthOf(p) {
  if (S.kind === "ship") return { node: 0.6, sym: 0, evolved: 1, level: 3 };
  const max = (key) => S.LEVELS.find((l) => l.key === key)?.max || 1;
  const level = M.num(p[S.BRANCH_LEVEL]);
  return {
    level,
    node: M.clamp(level / max(S.BRANCH_LEVEL), 0, 1),
    sym: M.clamp(M.num(p[S.SYMBIOSIS_LEVEL]) / max(S.SYMBIOSIS_LEVEL), 0, 1),
    evolved: S.POWERS.filter((tr) => tr.evolved && p[tr.evolved]).length,
  };
}
function heroVine(p) {
  const g = growthOf(p);
  const leaves = [[150, 104, -150], [127, 84, 170], [125, 58, -20], [140, 34, 200], [165, 25, -60], [172, 110, 30], [123, 72, -170]];
  const blooms = [[188, 30], [128, 46], [158, 112]];
  return `<svg class="hero-vine" viewBox="0 0 200 120" aria-hidden="true"><path class="stem" d="M200 112C150 116 120 92 124 62S160 20 196 30"/>${leaves.slice(0, 1 + g.level).map((l) => leaf(...l)).join("")}${blooms.map(([x, y], i) => (i < g.evolved ? flower(x, y, 11) : i < g.level ? bud(x, y) : "")).join("")}</svg>`;
}
// Deux lianes montent derrière la fiche, de chaque côté de l'écran
function backdrop(p) {
  const g = growthOf(p);
  const H = 800;
  const vine = (part, blooms, cls) => {
    if (!part) return "";
    const top = H - part * (H - 40);
    const x = (y) => 34 + 20 * Math.sin(y / 62);
    let d = "";
    for (let y = H; y >= top; y -= 10) d += `${d ? "L" : "M"}${x(y).toFixed(1)} ${y}`;
    let out = `<path class="stem" d="${d}"/>`;
    for (let y = H - 30, i = 0; y > top + 8; y -= 46, i++) out += leaf(x(y), y, i % 2 ? 200 : -25, "", 1.5);
    for (let i = 0; i < 3; i++) {
      const y = H - 120 - i * 230;
      if (y > top) out += i < blooms ? flower(x(y) + 22, y, 19) : bud(x(y) + 18, y);
    }
    return `<svg class="${cls}" viewBox="0 0 90 ${H}" preserveAspectRatio="xMinYMax slice">${out}</svg>`;
  };
  return `<div class="backdrop" aria-hidden="true">${vine(g.node, g.evolved, "")}${vine(g.sym, 0, "right")}</div>`;
}

// La plante du personnage : un nœud de tige par niveau, une ramification par Branche d'Anthèse (ou Arbre),
// en bouton tant qu'elle n'a pas évolué, en fleur ensuite
function plantSvg(p) {
  const max = S.CREATION.maxBranches;
  const level = M.clamp(M.num(p[S.BRANCH_LEVEL]), 0, max);
  const H = 52 + max * 32;
  const y = (i) => H - 10 - i * 32;
  const x = (yy) => 180 + 7 * Math.sin(yy / 24);
  const stem = (from, to) => {
    let d = "";
    for (let yy = from; yy >= to; yy -= 4) d += `${d ? "L" : "M"}${x(yy).toFixed(1)} ${yy}`;
    return d;
  };
  const tip = level ? y(level) - 12 : y(0);
  let out = `<path class="stem future" d="${stem(tip, y(max) - 12)}"/><path class="stem" d="${stem(H, tip)}"/>`;
  for (let i = 1; i <= max; i++) {
    const on = i <= level;
    const nx = x(y(i));
    const tr = S.POWERS[i - 1];
    const side = i % 2 ? -1 : 1;
    const title = tr ? String(p[tr.title] ?? "").trim() : "";
    if (!on) out += `<circle class="node future" cx="${nx}" cy="${y(i)}" r="4"/>`;
    else {
      out += leaf(nx, y(i), side > 0 ? 195 : -15, "", 1.1);
      if (title) {
        const fx = nx + side * 78;
        const fy = y(i) - 16;
        out += `<path class="stem thin" d="M${nx} ${y(i)}C${nx + side * 30} ${y(i) + 2} ${fx - side * 18} ${fy + 14} ${fx} ${fy}"/>`;
        out += tr.evolved && p[tr.evolved] ? flower(fx, fy, 15) : bud(fx, fy);
        out += `<text x="${fx}" y="${fy + 26}" text-anchor="middle">${esc(title.length > 22 ? title.slice(0, 21) + "…" : title)}</text>`;
      } else out += leaf(nx, y(i), side > 0 ? -15 : 195, "", 0.9);
      out += `<circle class="node" cx="${nx}" cy="${y(i)}" r="4"/>`;
    }
  }
  return `<svg class="plant" viewBox="0 0 360 ${H}" role="img" aria-label="${S.TERMS.level} ${level} sur ${max}">${out}</svg>`;
}

// Liane de Symbiose : une feuille par niveau
function vineSvg(v, max) {
  const x = (i) => 12 + (i * 336) / max;
  const y = (xx) => 22 + 5 * Math.sin(xx / 26);
  let d = "";
  for (let xx = 4; xx <= 356; xx += 6) d += `${d ? "L" : "M"}${xx} ${y(xx).toFixed(1)}`;
  const leaves = Array.from({ length: max }, (_, i) => leaf(x(i), y(x(i)), i % 2 ? 50 : -55, i < v ? "" : "future", 0.68)).join("");
  return `<svg class="vine" viewBox="0 0 360 44" role="img" aria-label="${v} sur ${max}"><path class="stem thin" d="${d}"/>${leaves}</svg>`;
}

// --- Police des titres : fichier choisi par l'utilisateur, gardé dans ce navigateur ---
// Sert aux polices dont la licence interdit la mise en ligne (Thunder Kingdom) : rien n'est publié ni exporté.
const FONT_KEY = "ficherpg.font";
const FONT_MAX = 600_000; // octets
let titleFont = null; // { name, face }
// Chiffres exclus : les versions gratuites les remplacent parfois par un tampon ; ils viennent de la police par défaut
const FONT_RANGE = "U+20-2F, U+3A-17F, U+2010-201F, U+2026";
async function useFont({ name, data }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const face = new FontFace("Titre perso", bytes, { unicodeRange: FONT_RANGE, weight: "100 900" });
  await face.load();
  if (titleFont) document.fonts.delete(titleFont.face);
  document.fonts.add(face);
  titleFont = { name, face };
}
async function pickFont(file) {
  if (file.size > FONT_MAX) throw new Error("Fichier trop lourd pour une police de titre (600 Ko maximum).");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const font = { name: file.name.replace(/\.\w+$/, "").replace(/[-_]+/g, " ").slice(0, 40), data: btoa(bin) };
  await useFont(font).catch(() => {
    throw new Error("Ce fichier n'est pas une police lisible (.woff, .woff2, .ttf ou .otf).");
  });
  try {
    store.setItem(FONT_KEY, JSON.stringify(font));
  } catch {
    throw new Error("Plus de place dans ce navigateur : la police ne sera pas gardée.");
  }
}
function themeCard() {
  return `<section class="card backup-card"><div><h2>Thème</h2><small>Sur cet appareil seulement.</small></div>
    <div class="seg">${[["nuit", "Nuit"], ["herbier", "Herbier"]].map(([k, l]) => `<button data-act="theme-set" data-v="${k}" class="${(k === "herbier") === lightTheme ? "on" : ""}" aria-pressed="${(k === "herbier") === lightTheme}">${l}</button>`).join("")}</div></section>`;
}
function fontCard() {
  return `<section class="card backup-card"><div><h2>Police des titres</h2><small>${titleFont ? `${esc(titleFont.name)}, sur cet appareil seulement.` : "Charge un fichier de police (.woff, .ttf) : il reste sur cet appareil."}</small></div>
    ${titleFont ? `<button class="ghost" data-act="font-reset">Retirer</button>` : `<button data-act="font-pick">Choisir</button>`}</section>`;
}

// --- Sauvegarde complète ------------------------------------------------------
const BACKUP_KEY = "ficherpg.backup.last";
function backupAge() {
  const t = Number(store.getItem(BACKUP_KEY));
  if (!t) return "Jamais faite. Les fiches n'existent que dans ce navigateur.";
  const days = Math.floor((Date.now() - t) / 86400000);
  return `Dernière : ${days < 1 ? "aujourd'hui" : days === 1 ? "hier" : `il y a ${days} jours`}. Pour la restaurer : « Importer un fichier ».`;
}

const readFoundryAll = (list) => Object.fromEntries(list.map((s) => [s.id, loadFoundry(s.id)]).filter(([, a]) => a));

async function backupVault() {
  const data = X.buildBackup({ sheets, foundry: readFoundryAll(sheets), pinned: [...pinnedIds], recent: recentIds });
  if (!(await saveFile(JSON.stringify(data), `coffre-${new Date().toISOString().slice(0, 10)}.ficherpg-coffre.json`, "Sauvegarde du coffre"))) return;
  try {
    store.setItem(BACKUP_KEY, String(Date.now()));
  } catch {}
  render();
}

function restoreDialog() {
  const r = ui.restore;
  const known = new Set(sheets.map((s) => s.id));
  const fresh = r.sheets.filter((s) => !known.has(s.id)).length;
  return `<div class="overlay" data-act="backdrop">
    <div class="panel menu-panel" role="dialog" aria-label="Restaurer une sauvegarde">
      <h2>Restaurer une sauvegarde</h2>
      <p>${r.sheets.length} fiche(s)${r.date ? `, sauvegarde du ${timeFmt.format(r.date)}` : ""}.${r.skipped ? ` ${r.skipped} fiche(s) illisible(s) ignorée(s).` : ""}</p>
      ${sheets.length ? `<button class="primary" data-act="restore-add" ${fresh ? "" : "disabled"}>Ajouter les ${fresh} fiche(s) absente(s)</button>
      <button class="danger" data-act="restore-all">Remplacer tout le coffre (${sheets.length} fiche(s))</button>` : `<button class="primary" data-act="restore-all">Restaurer</button>`}
      <button class="ghost" data-act="restore-close">Annuler</button>
    </div></div>`;
}

// Remplace le contenu du coffre ; si la place manque, tout est remis comme avant
function writeVault(next) {
  const old = { sheets, foundry: readFoundryAll(sheets), pinned: [...pinnedIds], recent: recentIds };
  const write = (from, to) => {
    for (const s of from.sheets) store.removeItem(foundryKey(s.id));
    store.setItem(STORAGE_KEY, JSON.stringify(to.sheets));
    for (const [id, a] of Object.entries(to.foundry)) store.setItem(foundryKey(id), JSON.stringify(a));
  };
  try {
    write(old, next);
  } catch {
    for (const id of Object.keys(next.foundry)) store.removeItem(foundryKey(id));
    write(next, old);
    toast("Pas assez de place dans ce navigateur : rien n'a été changé.");
    return null;
  }
  sheets = next.sheets;
  pinnedIds.clear();
  next.pinned.forEach((id) => pinnedIds.add(id));
  recentIds = next.recent;
  saveIdList(PINNED_KEY, [...pinnedIds]);
  saveIdList(RECENT_KEY, recentIds);
  return old;
}

// --- Vue de groupe (MJ) : état du groupe et liens de Symbiose ---------------------
// Personnages montrés (group.folder) : tous (« * »), un dossier, le groupe temporaire ou le combat de Foundry
const PICK = "@pick";
const COMBAT = "@combat";
const newGroup = (folder, more) => ({ folder, find: "", tray: !pickedSheets().length, mode: "state", focus: null, depth: 1, rank: 0, moved: {}, box: null, from: null, ...more });
function groupSheets() {
  const f = ui.group.folder;
  if (f === PICK) return pickedSheets();
  if (f === COMBAT) return combatMembers().map((m) => m.sheet);
  return allCharacters().filter((s) => f === "*" || folderOf(s) === f);
}

// --- Groupe temporaire : composé à la main, gardé sur l'appareil jusqu'à ce qu'on le vide ---
const PICK_KEY = "ficherpg.group.pick";
function pickKeys() {
  try {
    const list = JSON.parse(store.getItem(PICK_KEY));
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}
const setPick = (keys) => store.setItem(PICK_KEY, JSON.stringify([...new Set(keys)].slice(-100)));
const addPick = (keys) => setPick([...pickKeys(), ...keys]);
const dropPick = (key) => setPick(pickKeys().filter((k) => k !== key));
function pickedSheets() {
  const keys = new Set(pickKeys());
  return sheets.filter((s) => kindOf(s) === "character" && keys.has(X.shareKey(s)));
}
// Participants du combat de Foundry qui ont une fiche ici, dans l'ordre des tours
const combatMembers = () => (ui.host?.combat?.members ?? []).map((m) => ({ ...m, sheet: sheets.find((s) => s.sourceId === m.id) })).filter((m) => m.sheet);

function pickList() {
  const keys = new Set(pickKeys());
  const query = searchable(ui.group.find.trim());
  const left = allCharacters().filter((s) => !keys.has(X.shareKey(s))).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const shown = left.filter((s) => searchable(`${s.name} ${folderOf(s)}`).includes(query));
  if (!shown.length) return `<p class="muted small-text">${left.length ? "Aucun personnage ne correspond." : "Tous les personnages sont dans le groupe."}</p>`;
  return shown.map((s) => `<button class="pick-chip" data-act="pick-add" data-drag="${esc(X.shareKey(s))}" style="${themeVars(s)}">${avatar(s)}<span>${esc(s.name)}</span></button>`).join("");
}
function pickTray(list) {
  const g = ui.group;
  const fight = combatMembers().filter((m) => !list.includes(m.sheet)).length;
  const tools = `${fight ? `<button class="small" data-act="pick-combat">Ajouter le combat (${fight})</button>` : ""}${list.length ? `<button class="ghost small" data-act="pick-clear">Vider le groupe</button>` : ""}`;
  if (!g.tray) return `<div class="pick-tools"><button class="small" data-act="pick-tray">${icon("plus")}Ajouter des personnages</button>${tools}</div>`;
  return `<section class="card pick-tray" data-drop="out">
      <div class="line"><h2>Personnages disponibles</h2>${list.length ? `<button class="icon" data-act="pick-tray" aria-label="Replier">${icon("close")}</button>` : ""}</div>
      <input id="pick-find" type="search" value="${esc(g.find)}" placeholder="Rechercher un nom ou un dossier" aria-label="Rechercher un personnage" autocomplete="off">
      <div id="pick-list" class="pick-list">${pickList()}</div>
      ${tools ? `<div class="pick-tools">${tools}</div>` : ""}
    </section>`;
}
function pickView(list) {
  return `${pickTray(list)}<div class="pick-zone" data-drop="in">${list.length ? stateView(list) : `<p class="empty">Groupe vide.<br>Touche un personnage, ou fais-le glisser ici${ui.host ? " (aussi depuis l'onglet Acteurs de Foundry)" : ""}.</p>`}</div>`;
}
function combatView(list) {
  const c = ui.host?.combat;
  if (!c) return `<p class="empty">Aucun combat en cours dans Foundry.</p>`;
  return `<p class="fight-line"><strong>${c.round ? `Tour ${M.num(c.round)}` : "Combat pas encore commencé"}</strong>${list.length ? `<button class="ghost small" data-act="pick-combat">Copier dans le groupe temporaire</button>` : ""}</p>
    ${list.length ? stateView(list) : `<p class="empty">Aucun de tes personnages Anthèse dans ce combat.</p>`}
    ${c.others?.length ? `<p class="hint left">Sans fiche Anthèse, donc sans état ici : ${c.others.map(esc).join(", ")}.</p>` : ""}`;
}

// --- Carte partagée avec les joueurs (X.sharedMap) ---
// Dans Foundry, le module garde les choix du MJ et donne l'extrait aux joueurs ; seule, l'app envoie une image.
const SHARE_KEY = "ficherpg.map.share";
const canShare = () => !ui.host || !!ui.host.share?.gm;
const playerMap = () => ui.host?.share?.map ?? null;
function shareConfig() {
  if (ui.host) return X.cleanShare(ui.host.share?.config);
  try {
    const saved = JSON.parse(store.getItem(SHARE_KEY));
    if (saved) return X.cleanShare(saved);
  } catch {}
  return X.cleanShare({ shown: allCharacters().map(X.shareKey) });
}
function setShare(change) {
  const config = X.cleanShare({ ...shareConfig(), ...change });
  if (ui.host) {
    ui.host.share = { gm: true, config };
    link.share(config);
  } else store.setItem(SHARE_KEY, JSON.stringify(config));
}
const allCharacters = () => vaultSheets().filter((s) => kindOf(s) === "character");
function groupGraph(list) {
  if (ui.group.preview) return X.graphWithShared([], X.sharedMap(allCharacters(), shareConfig()));
  return playerMap() && ui.group.folder === "*" ? X.graphWithShared(list, playerMap()) : X.symbiosisGraph(list);
}
function shareCard() {
  if (!canShare()) return "";
  const g = ui.group;
  const c = shareConfig();
  if (!g.sharing) return `<button class="wide" data-act="share-open">Partager avec les joueurs${ui.host && c.on ? " · carte visible" : ""}</button>`;
  const box = (key, text, hint = "") => `<label class="share-row"><input type="checkbox" data-share="${key}" ${c[key] ? "checked" : ""}><span>${text}${hint ? `<small>${hint}</small>` : ""}</span></label>`;
  const people = X.symbiosisGraph(allCharacters()).nodes.map((n) => [n.sheet ? X.shareKey(n.sheet) : n.id, n.name, !!n.sheet]).sort((a, b) => b[2] - a[2] || a[1].localeCompare(b[1], "fr"));
  return `<section class="card share-card"><div class="line"><h2>Partager avec les joueurs</h2><button class="icon" data-act="share-open" aria-label="Fermer">${icon("close")}</button></div>
      ${ui.host ? box("on", "Carte visible par les joueurs", "Dans leur vue de groupe, mise à jour en direct.") : `<p class="hint left">Choisis ce qui apparaît, puis envoie l'image de la carte à tes joueurs.</p>`}
      <h3>Montrer</h3>
      ${box("portraits", "Les portraits")}${box("ranks", "Les rangs des Symbioses")}${box("branches", "Les Branches liées et leur +1")}
      <h3>Personnages montrés</h3>
      <div class="share-people">${people.map(([k, name, sheet]) => `<label class="share-row"><input type="checkbox" data-share="shown" value="${esc(k)}" ${c.shown.includes(k) ? "checked" : ""}><span>${esc(name)}${sheet ? "" : "<small>Sans fiche</small>"}</span></label>`).join("")}</div>
      <div class="row-actions"><button class="ghost small" data-act="share-all" data-v="1">Tous</button><button class="ghost small" data-act="share-all">Aucun</button></div>
      <p class="muted small-text">Les joueurs ne reçoivent ni les valeurs, ni les textes, ni le nom des personnages non cochés.</p>
      <div class="row-actions"><button class="${g.preview ? "primary" : ""}" data-act="share-preview" aria-pressed="${!!g.preview}">${g.preview ? "Revenir à ma carte" : "Voir comme un joueur"}</button><button data-act="share-image">Envoyer l'image</button></div></section>`;
}
// Image de la carte affichée : copie du dessin, avec son style écrit dans chaque élément et la police des titres
async function mapImage() {
  const svg = $(".links-map svg");
  const m = 14;
  const base = { x: linkMap.base.x - m, y: linkMap.base.y - m, w: linkMap.base.w + 2 * m, h: linkMap.base.h + 2 * m };
  const copy = svg.cloneNode(true);
  const KEEP = ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "font-family", "font-size", "font-weight", "paint-order", "text-anchor"];
  const from = [...svg.querySelectorAll("*")];
  [...copy.querySelectorAll("*")].forEach((el, i) => {
    const css = getComputedStyle(from[i]);
    el.setAttribute("style", KEEP.map((k) => `${k}:${css.getPropertyValue(k)}`).join(";"));
  });
  const k = Math.min(3, 2400 / Math.max(base.w, base.h));
  copy.setAttribute("viewBox", `${base.x} ${base.y} ${base.w} ${base.h}`);
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", Math.round(base.w * k));
  copy.setAttribute("height", Math.round(base.h * k));
  const faces = [];
  const dataUrl = (blob) => new Promise((ok) => {
    const f = new FileReader();
    f.onload = () => ok(f.result);
    f.readAsDataURL(blob);
  });
  const res = await fetch("vendor/cinzel-decorative-700.woff2").catch(() => null);
  if (res?.ok) faces.push(`@font-face{font-family:"Cinzel Decorative";font-weight:700;src:url(${await dataUrl(await res.blob())})}`);
  if (titleFont) faces.push(`@font-face{font-family:"Titre perso";font-weight:100 900;unicode-range:${FONT_RANGE};src:url(data:font/woff;base64,${JSON.parse(store.getItem(FONT_KEY)).data})}`);
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = faces.join("");
  copy.prepend(style);
  const img = new Image();
  await new Promise((ok, no) => {
    img.onload = ok;
    img.onerror = () => no(new Error("L'image de la carte n'a pas pu être créée."));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  });
  await new Promise((r) => setTimeout(r, 120)); // laisse la police et les portraits se décoder
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(base.w * k);
  canvas.height = Math.round(base.h * k);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--card");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok) => canvas.toBlob(ok, "image/png"));
}

function groupView() {
  const list = groupSheets();
  const { folder, mode } = ui.group;
  const zone = folder === PICK || folder === COMBAT ? folder : "*";
  const folders = [...new Set(allCharacters().map(folderOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const zones = [["*", "Coffre"], [PICK, `Temporaire (${pickedSheets().length})`]];
  if (ui.host?.combat || zone === COMBAT) zones.push([COMBAT, `Combat (${combatMembers().length})`]);
  const scope = zone === "*" && folders.length
    ? `<select id="group-scope" aria-label="Personnages affichés"><option value="*">Tous les personnages</option>${folders.map((f) => `<option value="${esc(f)}" ${f === folder ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>`
    : "";
  return `<header class="topbar"><button class="icon" data-act="back" aria-label="Retour au coffre">${icon("back")}</button><h1>Le groupe</h1></header>
    <main class="content group">
      <div class="seg group-zones">${zones.map(([k, l]) => `<button data-act="group-zone" data-v="${k}" class="${zone === k ? "on" : ""}" aria-pressed="${zone === k}">${l}</button>`).join("")}</div>
      <div class="seg vault-collection">${[["state", "État"], ["links", "Symbioses"]].map(([k, l]) => `<button data-act="group-mode" data-v="${k}" class="${ui.group.mode === k ? "on" : ""}">${l}</button>`).join("")}</div>
      ${scope}
      ${mode === "state" && zone === PICK ? pickView(list) : mode === "state" && zone === COMBAT ? combatView(list) : !list.length && !(zone === "*" && mode === "links" && playerMap()) ? `<p class="empty">Aucun personnage ici.</p>` : ui.group.mode === "links" ? linksView(list) : stateView(list)}
    </main>`;
}

function stateView(list) {
  const order = (s) => {
    const sys = I.systemOf(s);
    return M.num(s.props[sys.INITIATIVE.skill]);
  };
  const health = (s, def, max, label) => {
    const p = s.props;
    const keys = def.keys.slice(0, max);
    const on = keys.filter((k) => p[k]).length;
    return `<div class="g-health ${on === max ? "full" : ""}"><small>${label} <b>${on}/${max}</b></small><span class="g-boxes">${keys.map((k, i) => `<button class="${p[k] ? "on" : ""}" data-act="g-check" data-id="${esc(s.id)}" data-k="${k}" aria-pressed="${!!p[k]}" aria-label="${label}, case ${i + 1}"></button>`).join("")}</span></div>`;
  };
  const fight = ui.group.folder === COMBAT;
  const pick = ui.group.folder === PICK;
  const turns = new Map(fight ? combatMembers().map((m) => [m.sheet, m]) : []);
  return `<p class="hint left">${fight ? "Dans l'ordre des tours." : "Par initiative décroissante."} Coche l'Endurance et note les Plaies ici ; touche un nom pour ouvrir sa fiche.</p><div class="group-grid">${[...list]
    .sort((a, b) => (fight ? 0 : order(b) - order(a)))
    .map((s) => {
      const turn = turns.get(s);
      const sys = I.systemOf(s);
      const p = s.props;
      const all = ui.group.wounds === s.id;
      const wounds = sys.WOUNDS.filter((w) => all || String(p[w.key] ?? "").trim());
      const top = sys.SKILLS.filter((k) => M.num(p[k.key])).sort((a, b) => M.num(p[b.key]) - M.num(p[a.key])).slice(0, 4);
      const tag = turn?.defeated ? "Hors combat" : turn?.current ? "À son tour" : "";
      return `<article class="g-card ${turn?.current ? "current" : ""} ${turn?.defeated ? "down" : ""}" style="${themeVars(s)}">
        <div class="g-top"><button class="g-head" data-act="open" data-id="${esc(s.id)}" ${pick ? `data-drag="${esc(X.shareKey(s))}" data-from="group"` : ""}>${avatar(s)}<strong>${esc(s.name)}${tag ? `<small>${tag}</small>` : ""}</strong><span class="chip">${sys.initiative(p)}</span></button>${pick ? `<button class="icon" data-act="pick-del" data-k="${esc(X.shareKey(s))}" aria-label="Retirer ${esc(s.name)} du groupe">${icon("close")}</button>` : ""}</div>
        ${health(s, sys.ENDURANCE, sys.enduranceMax(p), "Endurance")}${sys.ASSISTANCE ? health(s, sys.ASSISTANCE, sys.assistanceMax(p), "Assistance") : ""}
        ${wounds.map((w) => `<label class="g-wound"><b>${w.label}</b><input type="text" data-gbind="${w.key}" data-id="${esc(s.id)}" value="${esc(p[w.key])}" placeholder="Plaie ${w.label.toLowerCase()}" autocomplete="off"></label>`).join("")}
        ${all || wounds.length < sys.WOUNDS.length ? `<button class="ghost small g-more" data-act="g-wounds" data-id="${esc(s.id)}">${all ? "Terminé" : `${icon("plus")}Plaie`}</button>` : ""}
        <span class="g-skills">${top.map((k) => `${k.label} <b>${M.num(p[k.key])}</b>`).join(" · ") || "Aucune compétence"}</span>
      </article>`;
    })
    .join("")}</div>`;
}

// Carte affichée : { pos, edges, base (cadre entier) }
let linkMap = null;
const shortName = (x, n) => (x.length > n ? x.slice(0, n - 1).trimEnd() + "…" : x);

function linksView(list) {
  const g = ui.group;
  const graph = groupGraph(list);
  const ranked = graph.edges.some((e) => e.rank != null); // le MJ peut cacher les rangs
  if (!graph.nodes.some((n) => n.id === g.focus)) g.focus = null;
  const shown = X.symbiosisView(graph, g);
  const center = graph.nodes.find((n) => n.id === g.focus);
  const options = [...graph.nodes].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const controls = `<div class="map-controls">
      <select id="map-focus" aria-label="Personnage au centre de la carte"><option value="">Toute la carte</option>${options.map((n) => `<option value="${esc(n.id)}" ${n === center ? "selected" : ""}>${esc(n.name)}</option>`).join("")}</select>
      ${ranked ? `<select id="map-rank" aria-label="Rangs affichés">${[[0, "Tous les rangs"], [2, "Rang 2 et plus"], [3, "Fusions (rang 3)"]].map(([v, l]) => `<option value="${v}" ${v === g.rank ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}
      ${center ? `<div class="seg">${[[1, "Ses liens"], [2, "Et les leurs"], [99, "Le réseau"]].map(([v, l]) => `<button data-act="map-depth" data-v="${v}" class="${g.depth === v ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
    </div>`;
  const person = (id) => {
    const n = graph.nodes.find((x) => x.id === id);
    return `<button class="map-name" data-act="map-focus" data-id="${esc(id)}">${esc(n.name)}</button>`;
  };
  const row = (e, title) => {
    const infos = [e.branch && `Branche liée : ${esc(e.branch)}`, e.skill && (e.rank ?? 1) >= 1 && `+1 ${esc(I.DEFAULT_SYSTEM.skillLabel(e.skill))}`, e.own && `fusion avec ${esc(e.own)}`].filter(Boolean);
    const text = M.isBlankHtml(e.text) ? "" : htmlToText(e.text);
    return `<li><div class="line"><span>${title}</span>${e.rank == null ? "" : pips(e.rank, 3, "gold")}</div>${infos.length ? `<small>${infos.join(" · ")}</small>` : ""}${center && text ? `<p class="map-concept">${esc(text)}</p>` : ""}</li>`;
  };
  const rows = (edges, title) => `<ul class="links-list">${edges.map((e) => row(e, title(e))).join("")}</ul>`;
  const none = g.rank ? "Aucune Symbiose de ce rang." : center ? "Aucune Symbiose." : "Aucune Symbiose dans ce groupe.";
  const map = shown.edges.length ? mapCard(shown, g) : `<p class="empty">${none}</p>`;
  linkMap = shown.edges.length ? linkMap : null;
  if (center) {
    const out = shown.edges.filter((e) => e.from === center.id);
    const into = shown.edges.filter((e) => e.to === center.id);
    return `${controls}${map}
      <section class="card"><div class="line map-who">${center.sheet ? avatar(center.sheet) : ""}<h2>${esc(center.name)}</h2>${center.sheet && !center.sheet.shared ? `<button class="small" data-act="open" data-id="${esc(center.id)}">Ouvrir la fiche</button>` : ""}</div>
        ${center.sheet ? "" : `<p class="hint left">${g.preview || playerMap() ? "Personnage sans fiche" : "Sa fiche n'est pas dans ce groupe"} : ses propres Symbioses ne sont pas connues.</p>`}
        ${out.length ? `<h3>Ses Symbioses</h3>${rows(out, (e) => person(e.to))}` : ""}
        ${into.length ? `<h3>Liens reçus</h3>${rows(into, (e) => person(e.from))}` : ""}
        ${out.length + into.length ? "" : `<p class="muted">${none}</p>`}</section>${shareCard()}`;
  }
  return `${g.preview ? `<p class="preview-note">Ce que voient les joueurs${ui.host && !shareConfig().on ? " (pas encore partagé)" : ""}</p>` : ""}${controls}${map}${shareCard()}
    ${shown.alone.length ? `<section class="card"><h2>${g.rank ? "Sans lien de ce rang" : "Sans Symbiose"}</h2><div class="chips">${shown.alone.map((n) => `<button class="chip" data-act="map-focus" data-id="${esc(n.id)}">${esc(n.name)}</button>`).join("")}</div></section>` : ""}
    ${shown.edges.length ? `<section class="card"><h2>Liens</h2>${rows(shown.edges, (e) => `${person(e.from)} → ${person(e.to)}`)}</section>` : ""}`;
}

function mapCard({ nodes, edges }, g) {
  const pos = X.symbiosisLayout(nodes, edges, { focus: g.focus, aspect: window.innerWidth < 600 ? 0.8 : 1.5 });
  const xs = [...pos.values()].map((p) => p[0]);
  const ys = [...pos.values()].map((p) => p[1]);
  const base = { x: Math.min(...xs) - 66, y: Math.min(...ys) - 42 };
  base.w = Math.max(...xs) + 66 - base.x;
  base.h = Math.max(...ys) + 72 - base.y;
  // Quelques bulles seulement : ne pas les grossir démesurément
  for (const [side, at, min] of [["w", "x", 340], ["h", "y", 240]])
    if (base[side] < min) {
      base[at] -= (min - base[side]) / 2;
      base[side] = min;
    }
  for (const [id, p] of Object.entries(g.moved)) if (pos.has(id)) pos.set(id, p);
  linkMap = { pos, edges, base };
  const box = g.box ?? base;
  // Deux liens de même sens entre les mêmes personnages : courbures différentes
  edges.forEach((e, i) => (e.bend = 0.14 + 0.12 * edges.slice(0, i).filter((x) => x.from === e.from && x.to === e.to).length));
  const lines = edges.map((e, i) => {
    const r = M.clamp(e.rank, 0, 3);
    return `<g class="edge" data-i="${i}"><path class="link r${r}"/><path class="arrow r${r}" d="M1 0L-12 6.500V-6.500Z"/>${r >= 3 ? flower(0, 0, 11) : ""}</g>`;
  }).join("");
  const dots = nodes.map((n, i) => {
    const safe = M.isSafePortrait(n.sheet?.portrait);
    const link = g.focus && n.id !== g.focus && (edges.find((e) => e.from === g.focus && e.to === n.id) ?? edges.find((e) => e.to === g.focus && e.from === n.id));
    return `<g class="g-node ${n.sheet ? "" : "ghost"} ${n.id === g.focus ? "center" : ""}" data-act="map-focus" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.name)}" style="${themeVars(n.sheet)}"><circle class="halo" r="34"/><circle class="disc" r="26"/>
      ${safe ? `<clipPath id="gc${i}"><circle r="24"/></clipPath><image href="${n.sheet.portrait}" x="-24" y="-24" width="48" height="48" preserveAspectRatio="xMidYMid slice" clip-path="url(#gc${i})"/>` : `<text class="ini" y="5" text-anchor="middle">${esc(initials(n.name))}</text>`}
      <text y="42" text-anchor="middle">${esc(shortName(n.name, 16))}</text>${link?.branch ? `<text class="via" y="56" text-anchor="middle">${esc(shortName(link.branch, 18))}</text>` : ""}</g>`;
  }).join("");
  return `<section class="card links-map"><div class="map-frame"><svg class="${g.box ? "zoomed" : ""}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" style="aspect-ratio:${(base.w / base.h).toFixed(3)}" role="group" aria-label="Carte des Symbioses, détaillée dans la liste ci-dessous">${lines}${dots}</svg>
      <div class="map-zoom"><button class="icon" data-act="map-zoom" data-v="0.7" aria-label="Agrandir">${icon("plus")}</button><button class="icon" data-act="map-zoom" data-v="1.43" aria-label="Réduire">${icon("minus")}</button><button class="icon" data-act="map-fit" aria-label="Tout recadrer">${icon("fit")}</button></div></div>
      <div class="legend">${edges.some((e) => e.rank != null) ? `<span><i class="r1"></i>Rang 1</span><span><i class="r2"></i>Rang 2</span><span><i class="r3"></i>Rang 3, fusion</span>` : ""}${nodes.some((n) => !n.sheet) ? `<span><i class="out"></i>${g.preview || playerMap() ? "Sans fiche" : "Hors de ce groupe"}</span>` : ""}</div>
      <p class="hint">Touche un personnage pour le mettre au centre, fais glisser sa bulle pour la déplacer.</p></section>`;
}

// Écrit les positions dans le dessin (sans le refaire : il contient les portraits)
function placeMap() {
  const svg = $(".links-map svg");
  if (!svg || !linkMap) return;
  const { pos, edges } = linkMap;
  for (const el of svg.querySelectorAll(".g-node")) el.setAttribute("transform", `translate(${pos.get(el.dataset.id).join(" ")})`);
  for (const el of svg.querySelectorAll(".edge")) {
    const e = edges[el.dataset.i];
    const [x1, y1] = pos.get(e.from);
    const [x2, y2] = pos.get(e.to);
    const mx = (x1 + x2) / 2 - (y2 - y1) * e.bend;
    const my = (y1 + y2) / 2 + (x2 - x1) * e.bend;
    const at = (t) => [0, 1].map((k) => (1 - t) ** 2 * [x1, y1][k] + 2 * t * (1 - t) * [mx, my][k] + t * t * [x2, y2][k]);
    // Flèche au milieu, fleur à côté : jamais derrière un nom, qui est sous sa bulle
    const flat = Math.abs(y2 - y1) < 60;
    const mid = flat ? 0.62 : 0.54;
    const [ax, ay] = at(mid);
    const [bx, by] = at(mid - 0.04);
    el.querySelector(".link").setAttribute("d", `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`);
    el.querySelector(".arrow").setAttribute("transform", `translate(${ax} ${ay}) rotate(${(Math.atan2(ay - by, ax - bx) * 180) / Math.PI})`);
    el.querySelector(".flower")?.setAttribute("transform", `translate(${at(flat ? 0.42 : y2 < y1 ? 0.32 : 0.7).join(" ")})`);
  }
}

// La carte se recompose sous les yeux : chaque bulle part de sa place à l'écran et rejoint la nouvelle
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function mapOnScreen() {
  const ctm = linkMap && !calm() && globalThis.DOMPoint && $(".links-map svg")?.getScreenCTM?.();
  return ctm ? new Map([...linkMap.pos].map(([id, [x, y]]) => [id, new DOMPoint(x, y).matrixTransform(ctm)])) : null;
}
let stopMove = null;
function moveMap(before) {
  stopMove?.();
  const ctm = $(".links-map svg")?.getScreenCTM?.();
  if (!ctm || document.hidden || calm()) return;
  const map = linkMap;
  const target = map.pos;
  const inverse = ctm.inverse();
  const start = new Map([...target.keys()].filter((id) => before.has(id)).map((id) => [id, before.get(id).matrixTransform(inverse)]));
  if (![...start].some(([id, p]) => Math.hypot(p.x - target.get(id)[0], p.y - target.get(id)[1]) > 3)) return;
  for (const el of document.querySelectorAll(".g-node")) if (!start.has(el.dataset.id)) el.classList.add("appear");
  const began = performance.now();
  const end = () => {
    clearTimeout(timer);
    stopMove = null;
    map.pos = target;
    if (linkMap === map) placeMap();
  };
  const timer = setTimeout(end, 700); // onglet caché entre-temps : on arrive quand même
  stopMove = end;
  const step = () => {
    if (stopMove !== end) return;
    const t = (performance.now() - began) / 450;
    if (t >= 1 || linkMap !== map) return end();
    const k = 1 - (1 - t) ** 3;
    map.pos = new Map([...target].map(([id, [x, y]]) => {
      const s = start.get(id);
      return [id, s ? [s.x + (x - s.x) * k, s.y + (y - s.y) * k] : [x, y]];
    }));
    placeMap();
    requestAnimationFrame(step);
  };
  step();
}

// Zoom de la carte : f < 1 agrandit, autour du point (x, y) du dessin ; jamais plus large que la carte entière
function zoomMap(f, x, y) {
  const { base } = linkMap;
  const b = ui.group.box ?? base;
  const w = M.clamp(b.w * f, base.w / 8, base.w);
  const k = w / b.w;
  setMapBox(w >= base.w ? null : { x: (x ?? b.x + b.w / 2) * (1 - k) + b.x * k, y: (y ?? b.y + b.h / 2) * (1 - k) + b.y * k, w, h: b.h * k });
}
function setMapBox(box) {
  const { base } = linkMap;
  if (box) {
    box.x = M.clamp(box.x, base.x, base.x + base.w - box.w);
    box.y = M.clamp(box.y, base.y, base.y + base.h - box.h);
  }
  ui.group.box = box;
  const b = box ?? base;
  const svg = $(".links-map svg");
  svg.setAttribute("viewBox", `${b.x} ${b.y} ${b.w} ${b.h}`);
  svg.classList.toggle("zoomed", !!box);
}
// Nouveau contenu de la carte : positions et zoom repartent de zéro
const setMap = (change) => Object.assign(ui.group, { moved: {}, box: null }, change);

// Pastilles d'un passif à usage limité (« 1/séance », « 1/arc »)
function passivePips(s, ps) {
  const limit = X.passiveLimit(ps.effect);
  if (!limit) return "";
  const used = M.clamp(M.num(s.uses?.[ps.key]), 0, limit.max);
  return `<span class="use-pips" role="group" aria-label="${used} utilisation(s) sur ${limit.max} par ${limit.per}">${Array.from({ length: limit.max }, (_, j) =>
    `<button class="use-pip ${j < used ? "on" : ""}" data-act="passive-use" data-key="${ps.key}" data-v="${j + 1}" data-max="${limit.max}" aria-pressed="${j < used}" aria-label="${esc(ps.name)} : utilisation ${j + 1}"></button>`).join("")}
    <span class="use-count">${used}/${limit.max} par ${X.PERIODS[limit.per]}</span></span>`;
}

// Recharger les passifs limités : chaque période comprend les plus courtes
function resetDialog(s) {
  const used = new Set(X.limitedPassives(S, s.props).map((ps) => ps.limit.per));
  const row = (per, label, hint) => (used.has(per) ? `<button class="reset-choice" data-act="reset-ok" data-per="${per}">${label}<small>${hint}</small></button>` : "");
  return `<div class="overlay" data-act="backdrop">
    <div class="panel menu-panel" role="dialog" aria-label="Recharger les passifs">
      <h2>Recharger les passifs</h2>
      ${row("scène", "Nouvelle scène d'action", "Passifs par scène")}
      ${row("séance", "Nouvelle séance", "Passifs par séance et par scène")}
      ${row("arc", "Nouvel arc", "Tous les passifs")}
      <button class="ghost" data-act="reset-close">Annuler</button>
    </div></div>`;
}

// Illustration d'un organe (une par forme), rangée dans sheet.art sous la clé du texte
function artBlock(s, key, label) {
  const src = s.art?.[key];
  const img = M.isSafePortrait(src) ? `<img class="organ-art" src="${src}" alt="Illustration : ${esc(label)}">` : "";
  if (!ui.edit) return img;
  return `${img}<div class="row-actions art-actions"><button class="ghost small" data-act="art-pick" data-key="${key}">${img ? "Changer l'illustration" : "Ajouter une illustration"}</button>${img ? `<button class="ghost danger small" data-act="art-del" data-key="${key}">Retirer</button>` : ""}</div>`;
}

// Journal du personnage : notes datées et montées de niveau (ajoutées automatiquement)
const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const isoDay = (t) => {
  const d = new Date(t);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};
function journalCard(s) {
  const list = (s.journal ?? [])
    .map((e) => `<li class="${e.kind === "level" ? "level" : ""}"><div class="line"><small>${dayFmt.format(e.t)}</small>${ui.edit ? `<button class="ghost danger small" data-act="journal-del" data-id="${esc(e.id)}" aria-label="Retirer cette note">${icon("close")}</button>` : ""}</div><p>${esc(e.text)}</p></li>`)
    .join("");
  return `<section class="card"><h2>Journal</h2>
    <textarea id="journal-new" rows="2" placeholder="Ce qui s'est passé, une décision, un souvenir…">${esc(ui.journal)}</textarea>
    <div class="journal-form"><input type="date" id="journal-date" value="${ui.journalDate || isoDay(Date.now())}" max="${isoDay(Date.now())}" aria-label="Date de la note"><button data-act="journal-add">Ajouter au journal</button></div>
    <button class="ghost wide" data-act="chronicle-open">Voir la chronique</button>
    ${list ? `<ul class="journal">${list}</ul>` : ""}</section>`;
}

// Chronique illustrée, tirée du journal (voir X.chronicle)
const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const SIGNS = {
  node: () => bud(0, 3),
  evolution: () => flower(0, 0, 13),
  symbiosis: () => leaf(-2, 2, -50, "", 0.8) + leaf(2, 2, 130, "", 0.8),
  fusion: () => leaf(-5, 5, 140, "", 0.7) + leaf(5, -5, -40, "", 0.7) + flower(0, 0, 9),
  note: () => leaf(-9, 5, -25, "", 0.8),
};
function chronicleEntry(s, e) {
  const tr = e.tree != null ? S.POWERS[e.tree] : null;
  const key = tr?.biology?.[e.type === "evolution" ? 1 : 0];
  const art = key && s.art?.[key];
  const organ = key && !M.isBlankHtml(s.props[key]) ? htmlToText(s.props[key]) : "";
  const friend = e.type === "symbiosis" || e.type === "fusion" ? sheets.find((x) => x.id !== s.id && searchable(x.name) === searchable(e.name)) : null;
  const sy = e.type === "fusion" ? S.SYMBIOSES.find((x) => searchable(s.props[x.name] ?? "") === searchable(e.name)) : null;
  const concept = sy ? s.props[sy.concept ?? sy.power] : "";
  const lines = e.lines.filter((x) => !/^(Éclosion|Évolution) de /.test(x)).map((x) => (e.name && x.startsWith(`${e.name} : rang`) ? `Rang ${x.at(-1)}` : x));
  return `<li class="ch-${e.type}"><svg class="ch-sign" viewBox="-20 -20 40 40" aria-hidden="true">${SIGNS[e.type]()}</svg>
    <div class="ch-body" style="${friend ? themeVars(friend) : ""}">
      ${e.title || e.t ? `<small>${[e.title, e.t && dayFmt.format(e.t)].filter(Boolean).join(" · ")}</small>` : ""}
      ${e.name ? `<div class="ch-name">${friend ? avatar(friend) : ""}<strong>${esc(e.name)}</strong></div>` : ""}
      ${M.isSafePortrait(art) ? `<img class="ch-art" src="${art}" alt="Illustration de ${esc(e.name)}">` : ""}
      ${organ ? `<p class="ch-organ">${esc(organ)}</p>` : ""}
      ${concept && !M.isBlankHtml(concept) ? `<p class="ch-organ">${esc(htmlToText(concept))}</p>` : ""}
      ${e.type === "note" ? lines.map((x) => `<p>${esc(x)}</p>`).join("") : lines.length ? `<p class="muted">${esc(lines.join(" · "))}</p>` : ""}
    </div></li>`;
}
function chronicleView() {
  const s = current();
  const { past, entries } = X.chronicle(S, s);
  const story = s.props[S.TEXTS.backstory];
  const list = (items) => `<ol class="ch-list">${items.map((e) => chronicleEntry(s, e)).join("")}</ol>`;
  const months = [];
  for (const e of entries) {
    const name = monthFmt.format(e.t);
    if (months.at(-1)?.name !== name) months.push({ name, items: [] });
    months.at(-1).items.push(e);
  }
  return `<header class="topbar"><button class="icon" data-act="back" aria-label="Retour à la fiche">${icon("back")}</button><h1>Chronique</h1></header>
    <main class="content chronicle">${heroBanner(s)}
      ${M.isBlankHtml(story) ? "" : `<section class="card"><h2>Origines</h2><div class="rich">${sanitize(story)}</div></section>`}
      ${past.length ? `<h2 class="ch-time">${entries.length ? "Avant le journal" : "Jusqu'ici"}</h2>${list(past)}` : ""}
      ${months.map((m) => `<h2 class="ch-time">${m.name}</h2>${list(m.items)}`).join("")}
      ${entries.length ? "" : `<p class="hint">Les prochaines montées s'inscriront ici toutes seules. Ajoute aussi des notes au journal, même à une date passée.</p>`}
      <section class="card plant-card"><h2>Aujourd'hui</h2>${plantSvg(s.props)}</section>
    </main>${backdrop(s.props)}`;
}

// Couleur de la fiche : pastilles, couleur libre, ou teinte dominante du portrait
function colorCard(s) {
  const cur = (s.color ?? SWATCHES[0]).toLowerCase();
  return `<section class="card"><h2>Couleur de la fiche</h2>
    <div class="swatches">${SWATCHES.map((c) => `<button class="swatch ${cur === c && !s.colorAuto ? "on" : ""}" style="background:${X.accentFrom(c, lightTheme)}" data-act="color-set" data-c="${c}" aria-label="Couleur ${c}" aria-pressed="${cur === c && !s.colorAuto}"></button>`).join("")}
      <label class="swatch custom" title="Autre couleur"><input type="color" id="color-custom" value="${cur}" aria-label="Autre couleur">+</label></div>
    ${M.isSafePortrait(s.portrait) ? `<button class="ghost small ${s.colorAuto ? "on" : ""}" data-act="color-portrait">${s.colorAuto ? `${icon("check")}Couleur tirée du portrait` : "Tirer la couleur du portrait"}</button>` : ""}</section>`;
}

// Partage du téléphone si possible, sinon téléchargement ; false si l'utilisateur annule
async function saveFile(content, fileName, title, type = "application/json") {
  const file = new File([content], fileName, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return true;
    } catch (e) {
      if (e.name === "AbortError") return false;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

// --- Annuler ---------------------------------------------------------------------
// Proposé quelques secondes après une modification ; retiré dès qu'autre chose est enregistré.
let undo = null;
function offerUndo(label, fn) {
  toast(label, 7000);
  undo = fn;
  const el = $("#toast");
  const b = document.createElement("button");
  b.textContent = "Annuler";
  b.addEventListener("click", () => {
    const run = undo;
    clearUndo();
    run?.();
    persistAll();
    render();
  });
  el.append(b);
  el.classList.add("action");
}
function clearUndo() {
  if (!undo) return;
  undo = null;
  $("#toast").classList.remove("show", "action");
}
// Modifie la fiche ouverte (ou s) et propose de revenir à son état d'avant
function undoable(label, fn, s = current()) {
  const before = JSON.stringify(s);
  const result = fn(s);
  if (result === false) return false;
  persist();
  offerUndo(label, () => {
    const i = sheets.findIndex((x) => x.id === s.id);
    if (i >= 0) sheets[i] = JSON.parse(before);
  });
}

// --- Navigation (bouton retour Android) ------------------------------------
function goBack() {
  if (ui.ai) ui.ai = null;
  else if (ui.menuFor) ui.menuFor = null;
  else if (ui.restore) ui.restore = null;
  else if (ui.reset) ui.reset = false;
  else if (ui.folderFor) ui.folderFor = null;
  else if (ui.aiSettings) ui.aiSettings = false;
  else if (ui.qr) closeQr();
  else if (ui.scan) closeScan();
  else if (ui.roll) {
    ui.roll = null;
    ui.dieMenu = null;
  } else if (ui.paste) ui.paste = false;
  else if (ui.view === "wizard") {
    // Retour Android : étape précédente ; sortie à la 1re étape ou après confirmation d'abandon
    if (!ui.wizardExit && ui.wizard.step > 0) ui.wizard.step--;
    else {
      ui.view = ui.wizard.level ? "sheet" : "vault";
      ui.wizard = null;
      ui.wizardExit = false;
    }
  } else if (ui.view === "chronicle") ui.view = "sheet";
  else if (ui.view === "group") {
    const { from, focus, mode } = ui.group;
    if (sheets.some((s) => s.id === from)) {
      ui.view = "sheet";
      ui.sheetId = from;
      ui.group = null;
    } else if (focus && mode === "links") setMap({ focus: null });
    else {
      ui.view = "vault";
      ui.group = null;
    }
  } else if (ui.view === "sheet") {
    ui.view = ui.group ? "group" : "vault";
    ui.sheetId = null;
    ui.edit = false;
    ui.rich = null;
  }
  render();
}
window.addEventListener("popstate", () => {
  const was = ui.view;
  goBack();
  if (ui.view === "sheet" || ui.view === "wizard" || (ui.view === "group" && was === "group")) history.pushState({ v: ui.view }, "");
});

// --- Actions ---------------------------------------------------------------
const actions = {
  open(t) {
    ui.view = "sheet";
    ui.sheetId = t.dataset.id;
    if (!current()?.token) rememberRecent(ui.sheetId);
    ui.tab = I.systemOf(sheets.find((x) => x.id === t.dataset.id)).TABS?.[0][0] ?? "skills";
    ui.edit = false;
    ui.journal = "";
    ui.openPowers.clear();
    history.pushState({ v: "sheet" }, "");
    scrollTo(0, 0);
  },
  back: () => history.back(),
  export(t) {
    ui.menuFor = null;
    exportSheet(t.dataset.id);
  },
  "theme-set"(t) {
    store.setItem(THEME_KEY, t.dataset.v);
    useTheme(t.dataset.v);
  },
  "font-pick"() {
    $("#font-input").click();
    return false;
  },
  "font-reset"() {
    if (titleFont) document.fonts.delete(titleFont.face);
    titleFont = null;
    store.removeItem(FONT_KEY);
  },
  "to-v2"(t) {
    const s = sheets.find((x) => x.id === t.dataset.id);
    const v2 = F.convertToV2(s, I.systemOf(s), I.systemById("anthese-v2"));
    sheets.push(v2);
    persistAll();
    ui.menuFor = null;
    const hidden = F.hiddenPowersText(I.systemOf(v2), v2.props);
    toast(`« ${v2.name} » créée : la fiche V1 est gardée telle quelle${hidden.length ? `. ${hidden.join(". ")}.` : ""}`, hidden.length ? 9000 : undefined);
  },
  "host-close"() {
    link?.close();
    return false;
  },
  "sheet-menu": (t) => (ui.menuFor = t.dataset.id),
  "menu-close": () => (ui.menuFor = null),
  backup() {
    backupVault();
    return false;
  },
  "restore-close": () => (ui.restore = null),
  "restore-add"() {
    const known = new Set(sheets.map((s) => s.id));
    const r = ui.restore;
    const fresh = r.sheets.filter((s) => !known.has(s.id));
    const ids = new Set(fresh.map((s) => s.id));
    const old = writeVault({
      sheets: [...sheets, ...fresh],
      foundry: { ...readFoundryAll(sheets), ...Object.fromEntries(Object.entries(r.foundry).filter(([id]) => ids.has(id))) },
      pinned: [...pinnedIds, ...r.pinned.filter((id) => ids.has(id))],
      recent: recentIds,
    });
    ui.restore = null;
    if (old) offerUndo(`${fresh.length} fiche(s) ajoutée(s)`, () => writeVault(old));
  },
  "restore-all"() {
    const r = ui.restore;
    const old = writeVault(r);
    ui.restore = null;
    if (old) offerUndo(`Coffre restauré : ${r.sheets.length} fiche(s)`, () => writeVault(old));
  },
  "group-open"(t) {
    ui.group = newGroup(t.dataset.f, playerMap() && t.dataset.f === "*" ? { mode: "links" } : {});
    ui.view = "group";
    history.pushState({ v: "group" }, "");
    scrollTo(0, 0);
  },
  "group-zone"(t) {
    setMap({ folder: t.dataset.v, focus: null, preview: false, sharing: false, find: "", tray: !pickedSheets().length });
  },
  "pick-add": (t) => addPick([t.dataset.drag]),
  "pick-del": (t) => dropPick(t.dataset.k),
  "pick-tray": () => void (ui.group.tray = !ui.group.tray),
  "pick-combat"() {
    const list = combatMembers().map((m) => m.sheet);
    addPick(list.map(X.shareKey));
    setMap({ folder: PICK, tray: false });
    if (list.some((s) => s.token)) toast("Groupe complété. Les jetons non liés le quitteront à la fin du combat.", 5000);
  },
  "pick-clear"() {
    const old = pickKeys();
    setPick([]);
    ui.group.tray = true;
    offerUndo("Groupe temporaire vidé", () => setPick(old));
  },
  // Dans Foundry : ouvre l'app hors ligne, qui montre ce qu'il y a à échanger
  "vault-sync"() {
    link.sync();
    return false;
  },
  "sync-choice": (t) => void (ui.sync.rows[t.dataset.i].choice = t.dataset.v),
  "sync-all"() {
    const boxes = ui.sync.rows.filter((r) => r.kind !== "conflict" && r.kind !== "same");
    const on = !boxes.every((r) => r.on);
    boxes.forEach((r) => (r.on = on));
  },
  "sync-ok": applySync,
  "sync-close": () => void (ui.sync = null),
  "g-check"(t) {
    const s = sheets.find((x) => x.id === t.dataset.id);
    s.props[t.dataset.k] = !s.props[t.dataset.k];
    s.updatedAt = Date.now();
    navigator.vibrate?.(10);
    persistAll();
  },
  "g-wounds": (t) => void (ui.group.wounds = ui.group.wounds === t.dataset.id ? null : t.dataset.id),
  "group-mode": (t) => (ui.group.mode = t.dataset.v),
  // Carte des Symbioses
  "map-focus"(t) {
    setMap({ focus: t.dataset.id });
    if (t.closest(".card:not(.links-map)")) scrollTo(0, 0);
  },
  "share-open"() {
    ui.group.sharing = !ui.group.sharing;
    if (!ui.group.sharing && ui.group.preview) setMap({ preview: false, focus: null });
  },
  "share-preview"() {
    setMap({ preview: !ui.group.preview, focus: null, rank: 0 });
    scrollTo(0, 0);
  },
  "share-all": (t) => setShare({ shown: t.dataset.v ? X.symbiosisGraph(allCharacters()).nodes.map((n) => (n.sheet ? X.shareKey(n.sheet) : n.id)) : [] }),
  // L'image montre toujours la carte des joueurs, affichée d'abord à l'écran : rien ne part sans avoir été vu
  "share-image"() {
    if (!ui.group.preview) {
      setMap({ preview: true, focus: null, rank: 0 });
      render();
      scrollTo(0, 0);
      toast("Voici ce que verront les joueurs. Touche encore « Envoyer l'image » pour la partager.", 6000);
      return false;
    }
    if (!linkMap) return void toast("Aucun lien à montrer avec ces choix.");
    mapImage().then((png) => saveFile(png, "carte-des-symbioses.png", "Carte des Symbioses", "image/png")).catch((e) => toast(e.message));
    return false;
  },
  "map-depth": (t) => setMap({ depth: Number(t.dataset.v) }),
  "map-zoom": (t) => (zoomMap(Number(t.dataset.v)), false),
  "map-fit"() {
    setMap();
  },
  // Depuis une fiche : même profondeur d'historique, le bouton retour y revient
  "map-open"() {
    ui.group = newGroup("*", { mode: "links", focus: ui.sheetId, from: ui.sheetId });
    ui.view = "group";
    scrollTo(0, 0);
  },
  "chronicle-open"() {
    ui.view = "chronicle";
    scrollTo(0, 0);
  },
  // Montée de niveau : même profondeur d'historique que la fiche, le bouton retour y revient
  "level-start"() {
    const sys = S;
    const s = current();
    loadBlank(sys)
      .then(() => {
        const d = X.levelDraft(sys, s, htmlToText);
        ui.wizard = { step: 0, S: sys, d, level: structuredClone(d) };
        ui.view = "wizard";
        scrollTo(0, 0);
        render();
      })
      .catch((e) => toast(e.message));
    return false;
  },
  "sym-start"() {
    const d = X.symbiosisDraft(S, current(), htmlToText);
    ui.wizard = { step: 0, S, d, level: structuredClone(d), sym: true };
    ui.view = "wizard";
    scrollTo(0, 0);
  },
  "sym-pick"(t) {
    const { d, level } = ui.wizard;
    // Changer d'avis efface ce qui avait été saisi pour l'autre choix
    d.symbioses = structuredClone(d.was);
    d.trees = structuredClone(level.trees);
    d.pick = Number(t.dataset.i);
  },
  "level-apply"() {
    const { d, level, sym } = ui.wizard;
    if (wizSteps().flatMap(wizErrors).length) return false;
    if (sym) undoable(`Symbiose ${d.symbiosisLevel}`, (s) => void X.applySymbiosis(S, s, d, level));
    else undoable(`${S.TERMS.level} ${d.branches.length} atteint`, (s) => void X.applyLevel(S, s, d, level));
    ui.wizard = null;
    ui.view = "sheet";
    ui.tab = "growth";
    scrollTo(0, 0);
  },
  "passive-use"(t) {
    const s = current();
    const { key } = t.dataset;
    const v = Number(t.dataset.v);
    const now = M.num(s.uses?.[key]) === v ? v - 1 : v;
    s.uses = { ...s.uses, [key]: now };
    if (!now) delete s.uses[key];
    navigator.vibrate?.(10);
    persist();
  },
  "reset-open": () => (ui.reset = true),
  "reset-close": () => (ui.reset = false),
  "reset-ok"(t) {
    ui.reset = false;
    undoable("Passifs rechargés", (s) => void X.resetUses(S, s, t.dataset.per));
  },
  "art-pick"(t) {
    ui.imageFor = t.dataset.key;
    $("#image-input").click();
    return false;
  },
  "art-del": (t) => undoable("Illustration retirée", (s) => void delete s.art[t.dataset.key]),
  "color-set"(t) {
    const s = current();
    s.color = t.dataset.c;
    if (s.color === SWATCHES[0]) delete s.color; // l'or de l'app
    delete s.colorAuto;
    persist();
  },
  "color-portrait"() {
    autoColor(current()).then(render);
    return false;
  },
  "journal-add"() {
    if (!ui.journal.trim()) return false;
    // Une date passée est rangée à midi ; aujourd'hui garde l'heure exacte
    const day = ui.journalDate && ui.journalDate < isoDay(Date.now()) ? new Date(`${ui.journalDate}T12:00`).getTime() : NaN;
    X.addJournal(current(), ui.journal, "note", Number.isFinite(day) ? day : Date.now());
    ui.journal = ui.journalDate = "";
    persist();
  },
  "journal-del": (t) => undoable("Note retirée", (s) => void (s.journal = s.journal.filter((e) => e.id !== t.dataset.id))),
  delete(t) {
    ui.menuFor = null;
    const s = sheets.find((x) => x.id === t.dataset.id);
    if (!s || !confirm(`Supprimer la fiche « ${s.name} » et son historique ?`)) return;
    const at = sheets.indexOf(s);
    const actor = store.getItem(foundryKey(s.id));
    const pinned = pinnedIds.delete(s.id);
    const recent = recentIds;
    sheets = sheets.filter((x) => x !== s);
    recentIds = recentIds.filter((id) => id !== s.id);
    saveIdList(PINNED_KEY, [...pinnedIds]);
    saveIdList(RECENT_KEY, recentIds);
    store.removeItem(foundryKey(s.id));
    L.forgetBase(s.id);
    persistAll();
    offerUndo(`« ${s.name} » supprimée`, () => {
      sheets.splice(at, 0, s);
      if (actor) store.setItem(foundryKey(s.id), actor);
      if (pinned) pinnedIds.add(s.id);
      recentIds = recent;
      saveIdList(PINNED_KEY, [...pinnedIds]);
      saveIdList(RECENT_KEY, recentIds);
    });
  },
  import: () => $("#file-input").click(),
  paste: () => (ui.paste = true),
  "portrait-pick"() {
    ui.imageFor = null;
    $("#image-input").click();
    return false;
  },
  "portrait-del": () => undoable("Portrait retiré", (s) => {
    delete s.portrait;
    if (s.colorAuto) {
      delete s.color;
      delete s.colorAuto;
    }
  }),
  "qr-show"(t) {
    ui.menuFor = null;
    showQr(t.dataset.id);
    return false;
  },
  "qr-pause"() {
    if (!ui.qr || ui.qr.chunks.length < 2) return false;
    ui.qr.paused = !ui.qr.paused;
    if (!ui.qr.paused) ui.qr.k = (ui.qr.k + 1) % ui.qr.chunks.length;
    $("#qr-box").innerHTML = qrBox();
    return false;
  },
  "qr-close"() {
    history.back();
    return false;
  },
  "qr-scan"() {
    startScan();
    return false;
  },
  "scan-close"() {
    history.back();
    return false;
  },
  "paste-cancel": () => (ui.paste = false),
  "paste-ok"() {
    if (importText($("#paste-text").value)) ui.paste = false;
  },
  backdrop(t, e) {
    if (e.target !== t) return false; // clic dans le panneau : ne rien faire
    if (ui.qr || ui.scan) {
      history.back(); // arrête le défilement / la caméra (voir goBack)
      return false;
    }
    ui.roll = null;
    ui.paste = false;
    ui.dieMenu = null;
    ui.ai = null;
    ui.aiSettings = false;
    ui.folderFor = null;
    ui.menuFor = null;
    ui.restore = null;
    ui.reset = false;
  },
  "vault-filter": (t) => (ui.filter = t.dataset.v),
  "collection-filter": (t) => (ui.collection = t.dataset.v),
  pin(t) {
    const id = t.dataset.id;
    pinnedIds.has(id) ? pinnedIds.delete(id) : pinnedIds.add(id);
    saveIdList(PINNED_KEY, [...pinnedIds]);
  },
  "folder-pick"(t) {
    ui.menuFor = null;
    ui.folderFor = t.dataset.id;
  },
  "folder-close": () => (ui.folderFor = null),
  "folder-set"(t) {
    const s = sheets.find((x) => x.id === ui.folderFor);
    if (!s) return;
    const f = t.dataset.f.trim();
    if (f) s.folder = f;
    else delete s.folder;
    closedFolders.delete(f);
    saveClosed();
    ui.folderFor = null;
    persistAll();
  },
  "folder-create"() {
    const f = $("#folder-new")?.value.trim().slice(0, 40);
    if (!f) {
      toast("Donne un nom au dossier");
      return false;
    }
    actions["folder-set"]({ dataset: { f } });
  },
  "folder-toggle"(t) {
    const f = t.dataset.f;
    closedFolders.has(f) ? closedFolders.delete(f) : closedFolders.add(f);
    saveClosed();
  },
  "folder-rename"(t) {
    const old = t.dataset.f;
    const raw = prompt(`Nouveau nom du dossier « ${old} » (vide = retirer le dossier, les fiches restent dans le coffre) :`, old);
    if (raw == null) return false;
    const f = raw.trim().slice(0, 40);
    for (const s of sheets) if (folderOf(s) === old) f ? (s.folder = f) : delete s.folder;
    if (closedFolders.delete(old) && f) closedFolders.add(f);
    saveClosed();
    persistAll();
  },
  "ai-settings": () => (ui.aiSettings = true),
  "ai-settings-close": () => (ui.aiSettings = false),
  "ai-key-save"() {
    const v = $("#ai-key").value.trim();
    if (!v) return false;
    store.setItem(AI.KEY_STORAGE, v);
    ui.aiSettings = false;
    toast("Assistant IA activé sur ce téléphone");
  },
  "ai-key-forget"() {
    store.removeItem(AI.KEY_STORAGE);
    toast("Clé oubliée");
  },
  "ai-ask"(t) {
    const kind = t.dataset.kind;
    const i = Number(t.dataset.i);
    const b = Number(t.dataset.b);
    const seq = (ui.ai?.seq ?? 0) + 1;
    ui.ai = { kind, i, b, loading: true, items: [], error: null, seq };
    const sys = S;
    AI.ask(aiKey(), kind, { S: sys, d: ui.wizard.d, b, i })
      .then((items) => ui.ai?.seq === seq && Object.assign(ui.ai, { items, loading: false }))
      .catch((e) => ui.ai?.seq === seq && Object.assign(ui.ai, { error: e.message, loading: false }))
      .finally(() => ui.ai?.seq === seq && render());
  },
  "ai-close": () => (ui.ai = null),
  "ai-pick"(t) {
    const a = ui.ai;
    const it = a.items[Number(t.dataset.n)];
    const d = ui.wizard.d;
    const tree = d.trees[a.i];
    if (a.kind === "branch") {
      tree.name = it.name.toUpperCase();
      if (S.SKILLS.some((x) => x.key === it.skill)) tree.skill = it.skill;
      if (it.biology) tree.bio = it.biology;
      tree.powers = tree.powers.map((_, j) => it.powers[j] ?? "");
      ui.ai = null;
    } else if (a.kind === "powers") {
      // Premier emplacement libre parmi les pouvoirs débloqués, sinon le premier libre
      const n = S.creationTreeCount(tree, S.creationSkills(d, a.b), a.i);
      let j = tree.powers.findIndex((x, k) => k < n && !x.trim());
      if (j < 0) j = tree.powers.findIndex((x) => !x.trim());
      if (j < 0) {
        toast("Tous les pouvoirs sont déjà écrits : efface-en un pour le remplacer.");
        return false;
      }
      tree.powers[j] = it;
      a.items.splice(Number(t.dataset.n), 1);
      toast(`Pouvoir ${j + 1} ajouté${j >= n ? " (il se débloquera plus tard)" : ""}`);
    } else if (a.kind === "bio2") {
      tree.bio2 = it.biology;
      ui.ai = null;
    } else if (a.kind === "rephrase") {
      if (it.index >= 0 && it.index < tree.powers.length) tree.powers[it.index] = it.text;
      a.items.splice(Number(t.dataset.n), 1);
    } else if (a.kind === "look") {
      d.appearance = it;
      ui.ai = null;
    }
  },
  tab(t) {
    ui.tab = t.dataset.tab;
    ui.rich = null;
    scrollTo(0, 0);
  },
  edit() {
    ui.edit = !ui.edit;
    ui.rich = null;
  },
  step(t) {
    const s = current();
    const k = t.dataset.key;
    const before = tierOf(k, M.num(getPath(s.props, k)));
    setPath(s.props, k, String(M.clamp(M.num(getPath(s.props, k)) + Number(t.dataset.d), Number(t.dataset.min), Number(t.dataset.max))));
    persist();
    const tier = tierOf(k, M.num(getPath(s.props, k)));
    if (tier > before) {
      ui.bloom = k;
      toast(`${tier === 2 ? "Passif épanoui" : "Passif éveillé"} : ${S.PASSIVES[k].name}`);
    }
  },
  "wiz-start"() {
    const sys = I.DEFAULT_SYSTEM;
    loadBlank(sys)
      .then(() => {
        ui.wizard = { step: 0, S: sys, d: sys.newCreation() };
        ui.view = "wizard";
        history.pushState({ v: "wizard" }, "");
        scrollTo(0, 0);
        render();
      })
      .catch((e) => toast(e.message));
    return false;
  },
  // Changer de modèle repart d'une création vierge (les règles diffèrent), en gardant nom et concept
  "wiz-model"(t) {
    const sys = I.systemById(t.dataset.id);
    if (sys === ui.wizard.S) return false;
    const { name, concept } = ui.wizard.d;
    loadBlank(sys)
      .then(() => {
        ui.wizard = { step: 0, S: sys, d: { ...sys.newCreation(), name, concept } };
        render();
      })
      .catch((e) => toast(e.message));
    return false;
  },
  "wiz-cancel"() {
    if (!confirm(ui.wizard.level ? "Abandonner cette montée ? La fiche reste inchangée." : "Abandonner la création de ce personnage ?")) return false;
    ui.wizardExit = true;
    history.back();
    return false;
  },
  "wiz-prev"() {
    if (ui.wizard.step === 0) return actions["wiz-cancel"]();
    ui.wizard.step--;
    scrollTo(0, 0);
  },
  "wiz-next"() {
    const errs = wizErrors(wizSteps()[ui.wizard.step]);
    if (errs.length) {
      toast(errs[0]);
      return false;
    }
    ui.wizard.step++;
    scrollTo(0, 0);
  },
  "wiz-count": (t) => S.setBranchCount(ui.wizard.d, ui.wizard.d.branches.length + Number(t.dataset.d)),
  "wiz-symlevel"(t) {
    const d = ui.wizard.d;
    d.symbiosisLevel = M.clamp(d.symbiosisLevel + Number(t.dataset.d), S.CREATION.startSymbiosisLevel, S.CREATION.maxSymbiosisLevel);
  },
  "wiz-branch": (t) => (ui.wizard.d.branches[Number(t.dataset.b)].branch = t.dataset.v),
  "wiz-skill"(t) {
    const b = Number(t.dataset.b);
    const k = t.dataset.k;
    const own = ui.wizard.d.branches[b].skills;
    if (b === 0) {
      const v = ((own[k] ?? 0) + 1) % 3; // 0 → 1 → 2 → 0
      if (v) own[k] = v;
      else delete own[k];
    } else if (own[k]) delete own[k];
    else if (Object.keys(own).length >= S.CREATION.branchSkillPoints) {
      toast(`${S.CREATION.branchSkillPoints} compétences maximum par ${S.TERMS.level} : retire d'abord un point.`);
      return false;
    } else own[k] = 1;
  },
  "wiz-evolve": (t) => (ui.wizard.d.branches[Number(t.dataset.b)].evolve = Number(t.dataset.i)),
  "wiz-symrank"(t) {
    const s = ui.wizard.d.symbioses[Number(t.dataset.i)];
    s.rank = M.clamp(s.rank + Number(t.dataset.d), 1, S.SYMBIOSIS_RANK_MAX);
  },
  "wiz-symown"(t) {
    const s = ui.wizard.d.symbioses[Number(t.dataset.i)];
    const k = Number(t.dataset.k);
    s.own = s.own === k ? null : k;
  },
  "wiz-symadd": () => ui.wizard.d.symbioses.push(S.newSymbiosis()),
  "wiz-symdel": (t) => ui.wizard.d.symbioses.splice(Number(t.dataset.i), 1),
  "wiz-create"() {
    const d = ui.wizard.d;
    const blank = blankOf(S);
    if (S.creationErrors(d).length || !blank) return false;
    const actor = S.createActor(blank, d);
    const sheet = M.fromCSB(actor, S);
    if (ui.host) sheet.sourceId ??= M.foundryId(); // le personnage est créé aussitôt dans Foundry, avec cette identité
    sheets.push(sheet);
    if (S.foundry) saveFoundry(sheet.id, actor);
    persist();
    ui.wizard = null;
    ui.view = "sheet";
    ui.sheetId = sheet.id;
    rememberRecent(sheet.id);
    ui.tab = "skills";
    ui.edit = false;
    ui.openPowers.clear();
    history.replaceState({ v: "sheet" }, "");
    scrollTo(0, 0);
    toast(`« ${sheet.name} » a rejoint le coffre`);
  },
  "use-set"(t) {
    // Toucher la pastille n règle le compteur à n ; la retoucher quand c'est la dernière allumée revient à n-1.
    const s = current();
    const k = t.dataset.key;
    const v = Number(t.dataset.v);
    const cur = M.num(s.props[k]);
    s.props[k] = String(M.clamp(cur === v ? v - 1 : v, 0, Number(t.dataset.max)));
    navigator.vibrate?.(10);
    persist();
  },
  "power-toggle"(t) {
    const i = Number(t.dataset.i);
    ui.openPowers.has(i) ? ui.openPowers.delete(i) : ui.openPowers.add(i);
  },
  mod: (t) => (ui.mod = M.clamp(ui.mod + Number(t.dataset.d), -10, 10)),
  roll: (t) => doRoll({ skill: t.dataset.skill, label: t.dataset.label, base: t.dataset.base != null ? Number(t.dataset.base) : null }),
  "ship-new"() {
    const name = prompt("Nom du nef ?", "")?.trim();
    if (!name) return false;
    const sys = I.SHIP_SYSTEM;
    const actor = sys.generatedBlank();
    actor.name = name;
    actor._id = M.foundryId(); // dans Foundry, le nef est créé aussitôt avec cette identité
    const sheet = M.fromCSB(actor, sys);
    sheet.template = sys.templateIds[0];
    sheets.push(sheet);
    persist();
    ui.view = "sheet";
    ui.sheetId = sheet.id;
    rememberRecent(sheet.id);
    ui.tab = "hull";
    ui.edit = true;
    history.pushState({ v: "sheet" }, "");
    scrollTo(0, 0);
    toast(`« ${name} » a rejoint le coffre`);
  },
  "ship-add"(t) {
    const p = current().props;
    const key = t.dataset.list;
    const arr = key === "NavPouvoirs" ? S.navPowers(p) : key === "Voilures" ? S.sails(p) : S.arsenal(p);
    if (key === "NavPouvoirs" && arr.length >= S.MAX_POWERS) return false;
    arr.push(key === "Voilures" ? S.newSail() : key === "Arsenal" ? S.newArsenal(t.dataset.v) : "");
    p[key] = arr;
    persist();
  },
  "ship-del"(t) {
    const p = current().props;
    const key = t.dataset.list;
    const arr = key === "NavPouvoirs" ? S.navPowers(p) : key === "Voilures" ? S.sails(p) : S.arsenal(p);
    const i = Number(t.dataset.i);
    const label = key === "NavPouvoirs" ? `le pouvoir ${i + 1}` : `« ${arr[i]?.nom || "sans nom"} »`;
    return undoable(`Retiré : ${label}`, () => {
      arr.splice(i, 1);
      p[key] = arr;
    });
  },
  "ship-type"(t) {
    const p = current().props;
    const arr = S.arsenal(p);
    if (arr[Number(t.dataset.i)]) arr[Number(t.dataset.i)].type = t.dataset.v;
    p.Arsenal = arr;
    persist();
  },
  "roll-free": () => doRoll({}),
  "show-roll"(t) {
    ui.roll = t.dataset.id;
    ui.dieMenu = null;
  },
  "close-roll"() {
    ui.roll = null;
    ui.dieMenu = null;
  },
  die(t) {
    const i = Number(t.dataset.i);
    ui.dieMenu = ui.dieMenu === i ? null : i;
  },
  "die-set"(t) {
    const r = currentRoll();
    const i = ui.dieMenu;
    const v = Number(t.dataset.v);
    if (r && i != null && r.dice[i] !== v) {
      r.log.push(`Dé ${i + 1} échangé avec le pot commun : ${M.signed(r.dice[i])} → ${M.signed(v)}`);
      r.dice[i] = v;
      persist();
    }
    ui.dieMenu = null;
  },
  "die-reroll"() {
    const r = currentRoll();
    const i = ui.dieMenu;
    if (r && i != null) {
      const v = M.rollFateDie();
      r.log.push(`Dé ${i + 1} relancé : ${M.signed(r.dice[i])} → ${M.signed(v)}`);
      r.dice[i] = v;
      navigator.vibrate?.(15);
      persist();
    }
    ui.dieMenu = null;
  },
  "reroll-all"() {
    const r = currentRoll();
    if (r) pushRoll(current(), M.makeRoll({ label: r.label, skill: r.skill, base: r.base, mod: r.mod }));
  },
  "hist-clear": () => undoable("Historique effacé", (s) => void (s.history = [])),
  "rich-edit": (t) => (ui.rich = t.dataset.key),
  "rich-cancel": () => (ui.rich = null),
  "rich-save"(t) {
    const s = current();
    const ta = $(`[data-richedit="${t.dataset.key}"]`);
    ui.rich = null;
    undoable("Texte modifié", () => void (s.props[t.dataset.key] = textToHtml(ta.value)));
  },
  "item-add"() {
    const input = $("#new-item");
    const name = input.value.trim();
    if (!name) return false;
    current().items.push({ id: M.newId(), name, category: "", value: "", description: "" });
    persist();
  },
  "item-del"(t) {
    const s = current();
    const it = s.items[Number(t.dataset.i)];
    if (it) undoable(`« ${it.name} » retiré de l'inventaire`, () => void s.items.splice(Number(t.dataset.i), 1));
  },
};

const app = $("#app");
app.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t || t.disabled) return;
  syncSystem();
  const fn = actions[t.dataset.act];
  if (fn && fn(t, e) !== false) render();
});

// Saisie du formulaire de création : pas de re-rendu (garde le focus et le clavier)
app.addEventListener("input", (e) => {
  if (e.target.id === "journal-new") {
    ui.journal = e.target.value;
    return;
  }
  if (e.target.id === "journal-date") {
    ui.journalDate = e.target.value;
    return;
  }
  if (e.target.id === "pick-find") {
    ui.group.find = e.target.value;
    $("#pick-list").innerHTML = pickList();
    return;
  }
  if (e.target.id === "sheet-search") {
    ui.search = e.target.value;
    $("#vault-results").innerHTML = vaultResults(); // le champ reste en place : focus et saisie prédictive conservés
    return;
  }
  if (e.target.dataset.symcopy != null && ui.wizard) {
    const o = vaultBranches().find((x) => x.value === e.target.value);
    const sy = ui.wizard.d.symbioses[Number(e.target.dataset.symcopy)];
    if (o && sy) Object.assign(sy, { name: sy.name.trim() ? sy.name : o.name, branch: o.branch, skill: o.skill });
    render();
    return;
  }
  if (e.target.dataset.wiz && ui.wizard) {
    setWizField(e.target.dataset.wiz, e.target.value);
    if ("wizRender" in e.target.dataset) render(); // ex. compétence liée → nombre de champs de pouvoirs
  }
});

app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.wiz || t.dataset.symcopy != null) return;
  if (t.dataset.sync) return void (ui.sync.rows[t.dataset.sync].on = t.checked);
  if (t.id === "map-focus" || t.id === "map-rank") {
    setMap(t.id === "map-rank" ? { rank: Number(t.value) } : { focus: t.value || null });
    render();
    $("#" + t.id)?.focus({ preventScroll: true });
    return;
  }
  if (t.dataset.gbind) {
    const s = sheets.find((x) => x.id === t.dataset.id);
    if (!s) return;
    const old = s.props[t.dataset.gbind];
    const set = () => {
      s.props[t.dataset.gbind] = t.value.trim();
      s.updatedAt = Date.now();
    };
    if (old && old !== t.value) undoable("Plaie modifiée", set, s);
    else {
      set();
      persistAll();
    }
    return;
  }
  if (t.dataset.share) {
    setShare(t.dataset.share === "shown" ? { shown: t.checked ? [...shareConfig().shown, t.value] : shareConfig().shown.filter((k) => k !== t.value) } : { [t.dataset.share]: t.checked });
    render();
    return;
  }
  if (t.id === "group-scope") {
    setMap({ folder: t.value, focus: null });
    render();
    return;
  }
  syncSystem();
  const s = current();
  if (!s) return;
  if (t.id === "color-custom") {
    s.color = t.value;
    delete s.colorAuto;
    persist();
    render();
  } else if (t.dataset.navcopy != null) {
    copyNavigator(s, t.value);
    render();
  } else if (t.dataset.bind) {
    const old = getPath(s.props, t.dataset.bind);
    const set = () => void setPath(s.props, t.dataset.bind, t.value);
    // « Annuler » seulement si une valeur a été remplacée
    if (old && old !== t.value) undoable("Modification enregistrée", set);
    else {
      set();
      persist();
    }
    if (t.tagName === "SELECT") render(); // la compétence liée change les maximums
  } else if (t.dataset.check) {
    s.props[t.dataset.check] = t.checked;
    persist();
    if (ui.tab === "powers") {
      // L'organe évolué apparaît ou disparaît ; on garde le texte en cours de saisie
      const draft = $("[data-richedit]")?.value;
      render();
      const field = $("[data-richedit]");
      if (field && draft != null) field.value = draft;
    }
  }
});

// --- Groupe temporaire : glisser un personnage dans le groupe ou hors du groupe ---
// Souris : de la liste vers le groupe, et retour. Doigt : tirer un nom vers le bas (de côté, la liste défile).
let drag = null; // { key, el, x, y, pointer, ghost }
const dropZone = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-drop]");
const markZone = (zone) => document.querySelectorAll("[data-drop]").forEach((z) => z.classList.toggle("over", z === zone));
function endDrag() {
  drag?.ghost?.remove();
  markZone(null);
  document.body.classList.remove("dragging");
  const was = drag;
  drag = null;
  return was;
}
app.addEventListener("pointerdown", (e) => {
  const el = e.target.closest("[data-drag]");
  endDrag();
  if (!el || !e.isPrimary || e.button || (el.dataset.from && e.pointerType !== "mouse")) return;
  drag = { key: el.dataset.drag, from: el.dataset.from ? "in" : "out", el, x: e.clientX, y: e.clientY, pointer: e.pointerId };
});
window.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
    const s = sheets.find((x) => X.shareKey(x) === drag.key);
    if (!s) return void endDrag();
    drag.ghost = Object.assign(document.createElement("div"), { className: "pick-chip drag-ghost", innerHTML: `${avatar(s)}<span>${esc(s.name)}</span>` });
    drag.ghost.style.cssText = themeVars(s);
    document.body.append(drag.ghost);
    document.body.classList.add("dragging");
  }
  drag.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -110%)`;
  const zone = dropZone(e);
  markZone(zone && zone.dataset.drop !== drag.from ? zone : null);
});
let dropped = 0; // fin du dernier glissement : le clic qui le suit n'ouvre rien
window.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const { ghost, key, from } = endDrag();
  if (!ghost) return;
  dropped = Date.now();
  const to = dropZone(e)?.dataset.drop;
  if (!to || to === from) return;
  to === "in" ? addPick([key]) : dropPick(key);
  render();
});
window.addEventListener("pointercancel", endDrag);
app.addEventListener("click", (e) => {
  if (e.detail && Date.now() - dropped < 80) e.stopImmediatePropagation();
}, true);
app.addEventListener("dragstart", (e) => e.target.closest?.("[data-drag]") && e.preventDefault()); // pas le glisser d'image du navigateur

// Personnage glissé depuis l'onglet Acteurs de Foundry jusque sur la vue de groupe
const takesDrop = () => !!ui.host && ui.view === "group";
window.addEventListener("dragover", (e) => {
  if (!takesDrop()) return;
  e.preventDefault();
  markZone($('[data-drop="in"]'));
});
window.addEventListener("dragleave", (e) => e.relatedTarget || markZone(null));
window.addEventListener("drop", (e) => {
  if (!takesDrop()) return;
  e.preventDefault();
  markZone(null);
  let id = null;
  try {
    const d = JSON.parse(e.dataTransfer.getData("text/plain"));
    if (d.type === "Actor") id = /^Actor\.(\w+)$/.exec(d.uuid)?.[1];
  } catch {}
  const s = id && allCharacters().find((x) => x.sourceId === id);
  if (!s) return toast("Seuls les personnages Anthèse de ce monde peuvent rejoindre le groupe.");
  addPick([X.shareKey(s)]);
  if (ui.group.folder !== PICK) setMap({ folder: PICK, focus: null, tray: false });
  ui.group.mode = "state";
  render();
});

// --- Gestes sur la carte des Symbioses : glisser une bulle, glisser la carte agrandie, pincer, molette ---
const mapTouches = new Map(); // pointerId → position dans la fenêtre
let mapDrag = null; // { id (bulle) | null, moved }
const mapPoint = (svg, x, y) => new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
app.addEventListener("pointerdown", (e) => {
  const svg = e.target.closest(".links-map svg");
  if (!svg || (e.pointerType === "mouse" && e.button)) return;
  stopMove?.();
  if (e.isPrimary) mapTouches.clear();
  mapTouches.set(e.pointerId, [e.clientX, e.clientY]);
  mapDrag = { id: mapTouches.size === 1 ? e.target.closest(".g-node")?.dataset.id ?? null : null, moved: mapTouches.size > 1, x: e.clientX, y: e.clientY };
});
window.addEventListener("pointermove", (e) => {
  const old = mapTouches.get(e.pointerId);
  const svg = old && $(".links-map svg");
  if (!svg || !linkMap || !mapDrag) return;
  if (!mapDrag.moved && Math.hypot(e.clientX - mapDrag.x, e.clientY - mapDrag.y) < 7) return;
  mapDrag.moved = true;
  const a = mapPoint(svg, ...old);
  const b = mapPoint(svg, e.clientX, e.clientY);
  if (mapTouches.size > 1) {
    const other = [...mapTouches].find(([id]) => id !== e.pointerId)[1];
    const gap = (x, y) => Math.max(20, Math.hypot(x - other[0], y - other[1]));
    const mid = mapPoint(svg, (e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
    zoomMap(gap(...old) / gap(e.clientX, e.clientY), mid.x, mid.y);
  } else if (mapDrag.id) {
    const p = linkMap.pos.get(mapDrag.id);
    if (p) {
      const { base } = linkMap;
      const next = [M.clamp(p[0] + b.x - a.x, base.x + 30, base.x + base.w - 30), M.clamp(p[1] + b.y - a.y, base.y + 30, base.y + base.h - 60)];
      linkMap.pos.set(mapDrag.id, next);
      ui.group.moved[mapDrag.id] = next;
      placeMap();
    }
  } else if (ui.group.box) setMapBox({ ...ui.group.box, x: ui.group.box.x + a.x - b.x, y: ui.group.box.y + a.y - b.y });
  mapTouches.set(e.pointerId, [e.clientX, e.clientY]);
});
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (e) => mapTouches.delete(e.pointerId));
// Le clic qui termine un glissement n'ouvre rien
app.addEventListener("click", (e) => {
  if (mapDrag?.moved && e.detail && e.target.closest(".links-map svg")) e.stopImmediatePropagation();
  mapDrag = null;
}, true);
app.addEventListener("wheel", (e) => {
  const svg = e.target.closest(".links-map svg");
  if (!svg || !linkMap || (e.deltaY > 0 && !ui.group.box)) return; // carte entière : la page défile
  e.preventDefault();
  const p = mapPoint(svg, e.clientX, e.clientY);
  zoomMap(e.deltaY < 0 ? 0.85 : 1.18, p.x, p.y);
}, { passive: false });

app.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".g-node")) {
    e.preventDefault();
    actions["map-focus"](e.target);
    render();
    return;
  }
  if (e.key === "Enter" && e.target.id === "new-item") {
    actions["item-add"]();
    render();
  }
});

// --- Portrait : image réduite (côté max PORTRAIT_SIZE), transparence conservée ---
const PORTRAIT_SIZE = 320;
async function toPortrait(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image illisible."));
      el.src = url;
    });
    const scale = Math.min(1, PORTRAIT_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL("image/webp", 0.85); // webp : léger et garde la transparence des tokens
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Couleur de la fiche tirée du portrait
async function autoColor(s) {
  const c = await colorFromImage(s.portrait).catch(() => null);
  if (c) Object.assign(s, { color: c, colorAuto: true });
  else toast("Pas de couleur nette dans ce portrait");
  persist();
}

$("#image-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  const s = current();
  if (!file || !s) return;
  try {
    const img = await toPortrait(file);
    const key = ui.imageFor;
    if (key) s.art = { ...s.art, [key]: img };
    else {
      s.portrait = img;
      if (!s.color || s.colorAuto) await autoColor(s);
    }
    persist();
    render();
    toast(key ? "Illustration enregistrée" : "Portrait enregistré");
  } catch (err) {
    toast(err.message);
  }
});

$("#font-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    await pickFont(file);
    toast("Police des titres appliquée");
  } catch (err) {
    toast(err.message);
  }
  render();
});

$("#file-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file && importText(await file.text())) render();
});

// --- Rendu -----------------------------------------------------------------
function render() {
  syncSystem();
  const before = mapOnScreen();
  const themed = ui.view === "sheet" || ui.view === "chronicle" || (ui.view === "wizard" && ui.wizard.level);
  app.style.cssText = themed ? themeVars(current()) : "";
  app.innerHTML = ({ sheet: sheetView, wizard: wizardView, group: groupView, chronicle: current() ? chronicleView : vaultView }[ui.view] ?? vaultView)();
  if (ui.view === "group") {
    placeMap();
    if (before) moveMap(before);
  }
  ui.bloom = null;
  if (ui.rich) $(`[data-richedit="${ui.rich}"]`)?.focus();
  if (ui.paste) $("#paste-text")?.focus();
}

// --- Titres ajustés à la place disponible ---
// Chaque nom est réduit, juste ce qu'il faut, jusqu'à tenir en N lignes sans couper un mot (70 % et 11 px au minimum).
const FIT = [[".hero h1", 2], [".sheet-bar h1", 2], [".topbar h1", 1], [".sheet-open strong", 2], [".g-head strong", 2], [".power-title strong", 1], [".backup-card h2", 2], [".map-who h2", 2], [".card h2", 1], [".section-title", 1], [".level-title", 1], [".panel h2", 2]];
function fitTitles() {
  const seen = new Set();
  let todo = [];
  for (const [sel, lines] of FIT)
    for (const el of app.querySelectorAll(sel)) {
      if (seen.has(el)) continue;
      seen.add(el);
      el.style.fontSize = "";
      todo.push({ el, lines });
    }
  for (const t of todo) t.size = parseFloat(getComputedStyle(t.el).fontSize);
  const tooBig = ({ el, lines }) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    // une ligne = un groupe de rectangles de même hauteur ; un mot coupé se voit sans la césure de secours
    const tops = [...range.getClientRects()].map((r) => r.bottom).sort((a, b) => a - b);
    const height = parseFloat(getComputedStyle(el).lineHeight) || 1.3 * parseFloat(getComputedStyle(el).fontSize);
    const count = tops.reduce((n, y, i) => n + (i && y - tops[i - 1] > height / 2 ? 1 : 0), 1);
    return count > lines || el.scrollWidth > el.clientWidth + 1;
  };
  for (const { el } of todo) el.style.overflowWrap = "normal";
  for (let scale = 0.95; todo.length && scale > 0.69; scale -= 0.05) {
    todo = todo.filter(tooBig); // toutes les lectures, puis toutes les écritures
    for (const { el, size } of todo) el.style.fontSize = `${Math.min(size, Math.max(11, size * scale)).toFixed(1)}px`;
  }
  for (const el of seen) el.style.overflowWrap = "";
}
new MutationObserver(fitTitles).observe(app, { childList: true, subtree: true });
window.addEventListener("resize", fitTitles);
document.fonts?.addEventListener?.("loadingdone", fitTitles);

let toastTimer;
function toast(msg, ms = 3500) {
  const el = $("#toast");
  undo = null;
  el.classList.remove("action");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    undo = null;
    el.classList.remove("show", "action");
  }, ms);
}

if (!embedded && "serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// Demande au navigateur de ne pas effacer les fiches s'il manque de place
if (sheets.length && !embedded) navigator.storage?.persist?.().catch(() => {});

render();
try {
  const font = JSON.parse(store.getItem(FONT_KEY));
  if (font) useFont(font).then(render, () => {});
} catch {}

link = L.startLink({
  approve: (origin, world) => confirm(`Lier FicheRPG à Foundry (${world || origin}) ?\n\nAdresse : ${origin}\nLes personnages ouverts depuis ce Foundry seront synchronisés avec ton coffre.`),
  receive: receiveActor,
  ready() {
    if (ui.host) ui.host.ready = true;
    renderWhenIdle();
  },
  open({ id, view }) {
    if (view === "combat") {
      if (ui.view !== "group") actions["group-open"]({ dataset: { f: COMBAT } });
      setMap({ folder: COMBAT, mode: "state", focus: null, from: null });
      return render();
    }
    const focus = view === "group" && id ? sheets.find((x) => x.sourceId === id)?.id : null;
    if (focus) {
      if (ui.view !== "group") actions["group-open"]({ dataset: { f: "*" } });
      setMap({ folder: "*", mode: "links", focus, from: null });
      return render();
    }
    if (view === "group") {
      if (ui.view !== "group") actions["group-open"]({ dataset: { f: "*" } });
      return render();
    }
    const s = sheets.find((x) => x.sourceId === id);
    if (!s) return;
    openSheet(s.id);
    history.pushState({ v: "sheet" }, "");
    render();
    if (view === "chronicle") {
      actions["chronicle-open"]();
      return render();
    }
    if (view !== "level" && view !== "symbiosis") return;
    const sym = view === "symbiosis";
    if (!(sym ? X.canSymbiosisUp : X.canLevelUp)(S, s.props)) return toast("Ce personnage est déjà au dernier niveau.");
    ui.tab = "growth";
    actions[sym ? "sym-start" : "level-start"]();
    render();
  },
  combat(c) {
    if (!ui.host) return;
    ui.host.combat = c && Array.isArray(c.members) ? c : null;
    if (ui.view === "group") renderWhenIdle();
  },
  share(x) {
    if (!ui.host) return;
    ui.host.share = x?.gm ? { gm: true, config: X.cleanShare(x.config) } : { gm: false, map: x?.map ?? null };
    renderWhenIdle();
  },
  vault: planSync,
  created: offerDone,
  gone: dropActor,
  systemOf: I.systemOf,
  state: showLink,
  error: (text) => toast("Foundry : " + text),
});
// Ouverte par Foundry mais coupée de sa fenêtre (application installée qui a intercepté l'ouverture)
if (!link && !ui.host && /^#foundry\b/.test(location.hash)) toast("Lien avec Foundry impossible ici : ouvre Foundry et l'app dans le même navigateur.");
