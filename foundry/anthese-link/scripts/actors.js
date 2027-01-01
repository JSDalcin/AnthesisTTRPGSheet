// Opérations sur les acteurs et le modèle CSB. Le format des données est dans app/ (copie de l'app, voir tools/build-module.mjs).
import * as I from "../app/systems/index.js";
import * as M from "../app/model.js";
import * as F from "../app/foundry.js";
import { sanitize } from "../app/html.js";

export const ID = "anthese-link";
const V1 = I.systemById("anthese-v1");
const V2 = I.systemById("anthese-v2");

// Modèle de règles d'un personnage ou d'un nef ; null si ce n'est pas une fiche Anthèse
export const systemOfActor = (actor) => (actor?.type === "character" ? I.systemOfTemplate(actor.system.template) : null);
export const isShip = (actor) => systemOfActor(actor)?.kind === "ship";
export const isV1 = (actor) => systemOfActor(actor) === V1;

// --- Modèles fournis par le module : personnage V2 et nef --------------------
const PACKS = ["anthese-v2", "nef-v1"];
async function templatePack(name) {
  const res = await fetch(`modules/${ID}/templates/${name}.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Modèle « ${name} » introuvable (${res.status}).`);
  return (await res.json()).actors[0];
}

// missing | current | outdated | edited (retouché à la main dans Foundry depuis l'installation)
export const templateStates = () => Promise.all(PACKS.map(templateState));
export async function templateState(name = PACKS[0]) {
  const pack = await templatePack(name);
  const local = game.actors.get(pack.id);
  if (!local) return { state: "missing", pack };
  const installed = local.getFlag(ID, "installed");
  const now = local.system.templateSystemUniqueVersion;
  const latest = pack.data.templateSystemUniqueVersion;
  if (now === latest) return { state: "current", pack, local };
  return { state: installed === now ? "outdated" : "edited", pack, local };
}

// Installe ou met à jour les modèles qui en ont besoin ; renvoie le nombre de fiches rechargées
export async function installTemplates() {
  let n = 0;
  for (const name of PACKS) if ((await templateState(name)).state !== "current") n += await installTemplate(name);
  return n;
}
// Un modèle, puis les fiches qui l'utilisent (leurs valeurs sont gardées)
export async function installTemplate(name = PACKS[0]) {
  const { pack, local } = await templateState(name);
  const flags = { ...pack.flags, [ID]: { installed: pack.data.templateSystemUniqueVersion } };
  if (!local) {
    await Actor.create({ _id: pack.id, name: pack.name, type: pack.type, system: pack.data, flags }, { keepId: true });
    return 0;
  }
  const { header, body, templateSystemUniqueVersion } = pack.data;
  await local.update({ system: { header, body, templateSystemUniqueVersion }, flags });
  const users = game.actors.filter((a) => a.type === "character" && a.system.template === pack.id);
  for (const a of users) await a.reloadTemplate();
  return users.length;
}

// --- Foundry → app ----------------------------------------------------------
// Image du personnage réduite, pour servir de portrait dans l'app (gardée tant que l'image ne change pas)
const portraits = new Map();
const wantsPortrait = (a) => !a.flags?.ficherpg?.portrait && !!a.img && !a.img.startsWith("icons/svg/");
export const hasPortrait = (actor) => !wantsPortrait(actor) || portraits.has(actor.img);
async function portraitOf(actor) {
  if (!wantsPortrait(actor)) return null;
  if (!portraits.has(actor.img)) portraits.set(actor.img, await shrink(actor.img));
  return portraits.get(actor.img);
}
// Vignette pour la carte partagée avec les joueurs
const thumbs = new Map();
export async function thumbOf(actor) {
  const own = actor.flags?.ficherpg?.portrait;
  const src = M.isSafePortrait(own) ? own : wantsPortrait(actor) ? actor.img : null;
  if (!src) return null;
  if (thumbs.get(actor.id)?.src !== src) thumbs.set(actor.id, { src, url: await shrink(src, 96) });
  return thumbs.get(actor.id).url;
}
async function shrink(src, size = 320) {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    // Pas img.decode() : il reste en attente quand l'onglet de Foundry est caché derrière l'app
    await new Promise((ok, no) => {
      img.onload = ok;
      img.onerror = no;
      img.src = src;
    });
    const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/webp", 0.85);
    return M.isSafePortrait(url) ? url : null;
  } catch {
    return null; // image illisible ou d'un autre site : pas de portrait
  }
}
// withPortrait = false : ne charge aucune image, seulement le portrait déjà prêt
export async function toApp(actor, withPortrait = true) {
  const portrait = withPortrait || portraits.has(actor.img) ? await portraitOf(actor) : null;
  return F.actorForApp(systemOfActor(actor), actor.toObject(), portrait);
}

// --- App → Foundry ----------------------------------------------------------
export async function applyPatch(actor, patch) {
  const S = systemOfActor(actor);
  if (!S) throw new Error("Ce personnage n'utilise pas un modèle Anthèse.");
  if (!actor.isOwner) throw new Error(`Tu n'as pas le droit de modifier « ${actor.name} ».`);
  const clean = { ...patch };
  if ("portrait" in clean && !M.isSafePortrait(clean.portrait)) clean.portrait = null;
  const { update, items } = F.actorChanges(S, actor.toObject(), clean, sanitize);
  // Listes d'un nef : remplacées en entier, sinon Foundry garderait les lignes retirées
  for (const k of S.TABLES ?? []) if (update.system?.props[k]) update.system.props[k] = replace(update.system.props[k]);
  if (Object.keys(update).length) await actor.update(update);
  if (items.length) await actor.updateEmbeddedDocuments("Item", items);
}

// Crée un personnage à partir d'une fiche de l'app, avec la même identité
export async function createFromSheet(sheet, extra = {}) {
  const S = I.systemOf(sheet);
  if (!sheet?.props) throw new Error("Cette fiche ne peut pas être créée dans Foundry.");
  const template = game.actors.get(S.templateIds[0]);
  if (!template) throw new Error(`Le modèle « ${S.label} » n'est pas installé dans ce monde : le MJ peut l'installer avec le bouton « Anthèse » des acteurs.`);
  if (!Actor.canUserCreate(game.user)) throw new Error("Tu n'as pas le droit de créer un personnage : demande au MJ de l'importer.");
  if (sheet.sourceId && game.actors.get(sheet.sourceId)) throw new Error("Ce personnage existe déjà dans Foundry. S'il est à toi, demande au MJ de t'en donner la propriété.");
  const source = { system: { props: {} }, items: [], flags: {} };
  const { update } = F.actorChanges(S, source, { ...F.snapshot(sheet), portrait: M.isSafePortrait(sheet.portrait) ? sheet.portrait : null }, sanitize);
  const { header, body, hidden, display, attributeBar, initiativeFormula, templateSystemUniqueVersion } = template.toObject().system;
  const actor = await Actor.create(
    {
      name: update.name ?? "Sans nom",
      type: "character",
      ...extra,
      ...(sheet.sourceId ? { _id: sheet.sourceId } : {}),
      system: { header, body, hidden, display, attributeBar, initiativeFormula, templateSystemUniqueVersion, template: template.id, props: update.system?.props ?? {} },
      flags: update.flags ?? {},
    },
    { keepId: true }
  );
  await actor.reloadTemplate(); // valeurs par défaut et effets du modèle
  return actor;
}

// Texte JSON d'une fiche (app ou Foundry). confirmReplace(acteur) est demandé si le personnage existe.
export async function importText(text, confirmReplace) {
  const { sheet } = I.importAny(text);
  const S = I.systemOf(sheet);
  const existing = sheet.sourceId ? game.actors.get(sheet.sourceId) : null;
  if (!existing) return { actor: await createFromSheet(sheet), created: true };
  if (systemOfActor(existing) !== S) throw new Error(`« ${existing.name} » existe déjà avec un autre modèle.`);
  if (!(await confirmReplace(existing))) return null;
  await applyPatch(existing, F.snapshot(sheet));
  return { actor: existing, created: false };
}

// --- Passage V1 → V2 sur place ----------------------------------------------
// Le personnage garde son identité : jetons, droits, dossier, objets et liens restent valables.
// Une copie V1 complète est archivée avant ; restoreV1 y revient.
const ARCHIVE = "Fiches V1 archivées";
const LAYOUT = ["header", "body", "hidden", "display", "attributeBar", "initiativeFormula", "templateSystemUniqueVersion", "template"];
const replace = (v) => foundry.data.operators.ForcedReplacement.create(v ?? {});

async function setSystem(actor, system) {
  const update = Object.fromEntries(LAYOUT.filter((k) => system[k] !== undefined).map((k) => [k, system[k] && typeof system[k] === "object" && !Array.isArray(system[k]) ? replace(system[k]) : system[k]]));
  await actor.update({ system: { ...update, props: replace(system.props) } });
  await actor.reloadTemplate(); // valeurs par défaut et effets du modèle
}

export const archiveOf = (actor) => game.actors.get(actor?.getFlag(ID, "archive") ?? "") ?? null;

// Renvoie les avertissements à montrer au MJ (pouvoirs cachés par les seuils V2)
export async function convertActor(actor) {
  if (!isV1(actor)) throw new Error(`« ${actor.name} » n'est pas une fiche Anthèse V1.`);
  const template = game.actors.get(V2.templateIds[0]);
  if (!template) throw new Error("Installe d'abord le modèle V2 (bouton « Anthèse » des acteurs).");
  const source = actor.toObject();
  const { props } = F.convertToV2(M.fromCSB(structuredClone(source), V1), V1, V2);
  const kept = source.system.props;
  for (const k of ["Inventory"]) if (kept[k] !== undefined) props[k] = kept[k];

  const folder = game.folders.find((f) => f.type === "Actor" && f.name === ARCHIVE) ?? (await Folder.create({ name: ARCHIVE, type: "Actor", sorting: "a" }));
  const { _id, ownership, ...copy } = source;
  const archive = await Actor.create({ ...copy, name: `${source.name} (V1)`, folder: folder.id, ownership: { default: 0 } });
  if (!archive) throw new Error("L'archive V1 n'a pas pu être créée : rien n'a été modifié.");
  const layout = template.toObject().system;
  await setSystem(actor, { ...layout, template: template.id, props });
  await actor.setFlag(ID, "archive", archive.id);
  return F.hiddenPowersText(V2, props);
}

// Remet la fiche V1 archivée ; l'archive est gardée
export async function restoreV1(actor) {
  const archive = archiveOf(actor);
  if (!archive) throw new Error("Aucune archive V1 pour ce personnage.");
  await setSystem(actor, archive.toObject().system);
  await actor.unsetFlag(ID, "archive");
}
export const isArchived = (actor) => actor?.folder?.name === ARCHIVE;
export const v1Actors = () => game.actors.filter((a) => isV1(a) && !isArchived(a));
