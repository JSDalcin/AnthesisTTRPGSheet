// Répertoire des modèles de fiche. Chaque fiche de l'app garde l'identifiant de son modèle
// (sheet.system) ; un export Foundry est reconnu par son modèle CSB (actor.system.template).
//
// Ajouter un modèle : créer systems/<id>.js, l'importer ici et l'ajouter à SYSTEMS.
// La V2 coexiste avec la V1 (choix à la création) ; à terme elle deviendra le modèle par défaut.

import antheseV1 from "./anthese-v1.js";
import antheseV2 from "./anthese-v2.js";
import nefV1 from "./nef-v1.js";
import { APP_FORMAT, EXTRA_KEYS, cleanExtras, fromCSB, blankActor, isSafePortrait, newId } from "../model.js";

export const SYSTEMS = [antheseV1, antheseV2, nefV1];
// Modèles présents dans Foundry (un acteur est reconnu par son modèle CSB)
export const systemOfTemplate = (id) => SYSTEMS.find((s) => id && s.templateIds.includes(id)) ?? null;
// Modèles de personnage (proposés dans l'assistant de création) et de nef
export const CHARACTER_SYSTEMS = SYSTEMS.filter((s) => s.kind !== "ship");
export const SHIP_SYSTEM = nefV1;
export const DEFAULT_SYSTEM = antheseV1;

export const systemById = (id) => SYSTEMS.find((s) => s.id === id) ?? DEFAULT_SYSTEM;

// Modèle d'un acteur Foundry d'après son modèle CSB ; à défaut, le modèle par défaut.
export function detectSystem(actor) {
  return systemOfTemplate(actor?.system?.template) ?? DEFAULT_SYSTEM;
}

// Modèle d'une fiche de l'app (les fiches d'avant l'ajout des modèles n'ont pas sheet.system)
export const systemOf = (sheet) => systemById(sheet?.system);

// Accepte un export Foundry CSB ou un export de l'app.
// Renvoie { sheet, foundry } : foundry = acteur d'origine à conserver pour l'export Foundry (ou null).
export function importAny(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Fichier illisible : ce n'est pas du JSON valide.");
  }
  if (data?.format === APP_FORMAT && data.sheet?.props) {
    const s = { ...data.sheet };
    if (!s.props || typeof s.props !== "object" || Array.isArray(s.props))
      throw new Error("Fiche invalide : ses propriétés ne sont pas un objet.");
    if (s.system != null && !SYSTEMS.some((system) => system.id === s.system))
      throw new Error(`Modèle de fiche inconnu : ${String(s.system)}.`);
    if (s.items != null && !Array.isArray(s.items)) throw new Error("Fiche invalide : l'inventaire n'est pas une liste.");
    if (s.history != null && !Array.isArray(s.history)) throw new Error("Fiche invalide : l'historique n'est pas une liste.");
    const history = (s.history ?? [])
      .filter((r) => r && typeof r === "object" && Array.isArray(r.dice) && Array.isArray(r.log) && Number.isFinite(r.t) && typeof r.label === "string")
      .map((r) => ({
        ...r,
        id: typeof r.id === "string" && /^[a-f\d]{16}$/i.test(r.id) ? r.id : newId(),
        base: Number.isFinite(r.base) ? r.base : 0,
        mod: Number.isFinite(r.mod) ? r.mod : 0,
        orig: Array.isArray(r.orig) ? r.orig : [...r.dice],
        log: r.log.filter((line) => typeof line === "string"),
      }));
    if (!isSafePortrait(s.portrait)) delete s.portrait;
    const extras = cleanExtras(s);
    for (const k of EXTRA_KEYS) delete s[k];
    systemById(s.system).propsFromActor?.(s.props);
    return {
      sheet: {
        ...s,
        ...extras,
        id: typeof s.id === "string" && /^[a-f\d]{16}$/i.test(s.id) ? s.id : newId(),
        system: systemById(s.system).id,
        items: (s.items ?? []).filter((item) => item && typeof item === "object" && !Array.isArray(item)),
        history,
      },
      foundry: null,
    };
  }
  const S = detectSystem(data);
  return { sheet: fromCSB(data, S), foundry: data };
}

// Personnage vierge d'un modèle, à partir d'un personnage rempli de ce modèle
export const makeBlank = (actor, S = detectSystem(actor)) => blankActor(actor, S.blankKeep);
