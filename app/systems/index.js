// Répertoire des modèles de fiche. Chaque fiche de l'app garde l'identifiant de son modèle
// (sheet.system) ; un export Foundry est reconnu par son modèle CSB (actor.system.template).
//
// Ajouter une V2 : créer systems/anthese-v2.js, l'importer ici et l'ajouter à SYSTEMS.

import antheseV1 from "./anthese-v1.js";
import { APP_FORMAT, fromCSB, blankActor, isSafePortrait } from "../model.js";

export const SYSTEMS = [antheseV1];
export const DEFAULT_SYSTEM = antheseV1;

export const systemById = (id) => SYSTEMS.find((s) => s.id === id) ?? DEFAULT_SYSTEM;

// Modèle d'un acteur Foundry d'après son modèle CSB ; à défaut, le modèle par défaut.
export function detectSystem(actor) {
  const tpl = actor?.system?.template;
  return SYSTEMS.find((s) => s.templateIds.includes(tpl)) ?? DEFAULT_SYSTEM;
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
    if (!isSafePortrait(s.portrait)) delete s.portrait;
    return { sheet: { ...s, system: systemById(s.system).id, items: s.items ?? [], history: s.history ?? [] }, foundry: null };
  }
  const S = detectSystem(data);
  return { sheet: fromCSB(data, S), foundry: data };
}

// Personnage vierge d'un modèle, à partir d'un personnage rempli de ce modèle
export const makeBlank = (actor, S = detectSystem(actor)) => blankActor(actor, S.blankKeep);
