// Modèle de fiche : conversion depuis un export Foundry / Custom System Builder,
// schéma du système (compétences, santé, pouvoirs…) et dés Fate.
// Module pur, sans DOM : testable avec Node (voir test-model.js).

export const APP_FORMAT = "ficherpg-sheet";

export const num = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// --- Compétences -----------------------------------------------------------
export const SKILLS = [
  { key: "Physique", label: "Physique" },
  { key: "Symbiose", label: "Symbiose" },
  { key: "Volonte", label: "Volonté" },
  { key: "Deplacement", label: "Déplacement" },
  { key: "Persuasion", label: "Persuasion" },
  { key: "Observation", label: "Observation" },
  { key: "Affrontement", label: "Affrontement" },
  { key: "Duperie", label: "Duperie" },
  { key: "Savoir", label: "Savoir" },
  { key: "Finesse", label: "Finesse" },
  { key: "Art", label: "Art" },
  { key: "Ressources", label: "Ressources" },
  { key: "Chance", label: "Chance" },
];
export const SKILL_MAX = 6;
export const skillLabel = (key) => SKILLS.find((s) => s.key === key)?.label ?? key ?? "";

// Passifs : effet amélioré quand la compétence dépasse PASSIVE_THRESHOLD.
export const PASSIVE_THRESHOLD = 3;
export const PASSIVES = {
  Physique: { name: "Encaisser sans broncher", low: "Endurance à 4", high: "Endurance à 5" },
  Symbiose: { name: "Veiller sur la communauté", low: "Assistance à 4", high: "Assistance à 5" },
  Volonte: {
    name: "Reprends-toi !",
    low: "Récupérer un Endurance ou Assistance (Valeur 1/2 + 1/séance)",
    high: "Récupérer Endurance ou Assistance (Valeur 1/2/3/4 + 1/séance)",
  },
  Deplacement: { name: "Trace ta route", low: "Deux déplacements par tour", high: "Trois déplacements par tour" },
  Persuasion: { name: "Maître de l'attention", low: "Attire l'attention (1/séance)", high: "Redirige l'attention (1/séance)" },
  Observation: { name: "Voir venir le danger", low: "Agit à l'initiative 'Moyenne'", high: "Agit à l'initiative 'Rapide'" },
  Affrontement: { name: "Déluge de coups", low: "Deux attaques par tour", high: "Trois attaques par tour" },
  Duperie: { name: "Comme un arracheur de dents", low: "Cacher une information (1/arc)", high: "Réussite d'un mensonge (1/arc)" },
  Savoir: {
    name: "Carte mentale",
    low: "Se souvenir d'un détail important (1/arc)",
    high: "Se souvenir d'une information essentielle (1/arc)",
  },
  Finesse: { name: "Mains lestes", low: "Deux utilisations d'objets par tour", high: "Trois utilisations d'objets par tour" },
  Art: { name: "Inspirer le groupe", low: "Modifier un dé du pot commun (1/séance)", high: "Modifier un dé du pot commun (2/séance)" },
  Ressources: {
    name: "Ça tombe à pic !",
    low: "Obtention d'une ressource simple matérielle ou sociale (1/séance)",
    high: "Obtention d'une ressource importante matérielle ou sociale (1/arc)",
  },
  Chance: { name: "Coup de pot !", low: "Relancer 1dF (1/séance)", high: "Relancer 2dF (1/séance)" },
};

// Passif débloqué à 2 dans la compétence (effet de base), amélioré à 4 (> PASSIVE_THRESHOLD).
export const PASSIVE_UNLOCK_MIN = 2;

export function passive(props, key) {
  const p = PASSIVES[key];
  const v = num(props[key]);
  const high = v > PASSIVE_THRESHOLD;
  return { ...p, key, high, unlocked: v >= PASSIVE_UNLOCK_MIN, effect: high ? p.high : p.low };
}

export const unlockedPassives = (props) =>
  SKILLS.map((s) => passive(props, s.key)).filter((p) => p.unlocked);

export function initiative(props) {
  const o = num(props.Observation);
  return o >= 4 ? "HAUTE" : o >= 2 ? "MOYENNE" : "BASSE";
}

// --- Santé -----------------------------------------------------------------
export const ENDURANCE = [
  "Stamina1",
  "Stamina1_copy1",
  "Stamina1_copy1_copy1",
  "Stamina1_copy1_copy1_copy1",
  "Stamina1_copy1_copy1_copy1_copy1",
];
export const ASSISTANCE = [
  "Stamina1_copy2",
  "Stamina1_copy1_copy2",
  "Stamina1_copy1_copy1_copy2",
  "Stamina1_copy1_copy1_copy1_copy2",
  "Stamina1_copy1_copy1_copy1_copy1_copy1",
];
// Nombre de cases utilisables (formules de visibilité CSB) : 3 de base,
// 4e case si la compétence > 1, 5e case si > 3 (Physique pour l'Endurance, Symbiose pour l'Assistance)
const healthBoxes = (v) => 3 + (v > 1 ? 1 : 0) + (v > 3 ? 1 : 0);
export const enduranceMax = (props) => healthBoxes(num(props.Physique));
export const assistanceMax = (props) => healthBoxes(num(props.Symbiose));

export const WOUNDS = [
  { key: "WoundsText1", label: "Légère", value: 2 },
  { key: "WoundsText1_copy1", label: "Modérée", value: 4 },
  { key: "WoundsText1_copy1_copy1", label: "Lourde", value: 6 },
  { key: "WoundsText1_copy1_copy1_copy1", label: "Immuable", value: 8 },
];

// --- Progression -----------------------------------------------------------
export const LEVELS = [
  { key: "SymbioseLevel", label: "Niveau de Symbiose", max: 18 },
  { key: "BrancheLevel", label: "Niveau de Branche", max: 7 },
];

export const BRANCH_SLOTS = ["Branch1", "Branch2", "Branch3", "Branch4", "Branch5", "Branch6", "Branch7"];
const DEFAULT_BRANCHES = [
  "Outilleur", "Décuplé", "Reflet", "Acclimaté", "Aléaire", "Voyageur", "Exalté", "Duplice", "Esthète",
  "Mercantile", "Lié", "Enonciateur", "Hôte", "Gigogne", "Flux", "Matière",
];
export function branchOptions(props) {
  const table = props.branches_perso;
  if (table && typeof table === "object") {
    const names = Object.values(table)
      .filter((r) => r && !r.$deleted && r.nom)
      .map((r) => r.nom.trim());
    if (names.length) return names;
  }
  return DEFAULT_BRANCHES;
}

const SYMBIOSIS_SUFFIXES = ["", "_copy5", "_copy4", "_copy3", "_copy1", "_copy2"];
export const SYMBIOSES = SYMBIOSIS_SUFFIXES.map((s, i) => ({
  name: "SymbiosisName1" + s,
  power: "SymbiosisPower1" + s,
  rank: "Symbiosis" + (i + 1),
}));
export const SYMBIOSIS_RANK_MAX = 3;
// Le pouvoir d'une Symbiose n'apparaît qu'à ce rang (formule CSB : Symbiosis≥3)
export const SYMBIOSIS_POWER_RANK = 3;

export const LEARNING = { skill: "TeachingSkillChoice", xp: "TeachedSkillExpUp" };
// Formule CSB : (ref(TeachingSkillChoice) + 1) * 3
export const learningMax = (props) => (num(props[props[LEARNING.skill]]) + 1) * 3;

// --- Arbres d'Anthèse ------------------------------------------------------
// Un Arbre = un nom (son concept), une compétence liée, des utilisations, et des pouvoirs
// (un par point dans la compétence liée, 6 au maximum).
const TEXT_PARTS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
export const POWERS = [
  { sfx: "", skill: "PowerSkill1" },
  { sfx: "_copy1", skill: "PowerSkill2" },
  { sfx: "_copy1_copy1", skill: "PowerSkill3" },
].map((p) => ({
  title: "PowerTitleMinor1" + p.sfx,
  skill: p.skill,
  uses: "PowerUsesNumber1" + p.sfx,
  texts: TEXT_PARTS.map((t) => "Power" + t + "1" + p.sfx),
}));
// Formule CSB : utilisations max = valeur de la compétence liée
export const powerUsesMax = (props, power) => num(props[props[power.skill]]);
// Nombre de pouvoirs de l'Arbre = valeur de la compétence liée
export const treePowerCount = (props, tree) => clamp(num(props[props[tree.skill]]), 0, tree.texts.length);

// --- Textes ----------------------------------------------------------------
export const TEXTS = {
  appearance: "ApperanceText",
  backstory: "BackstoryText",
  notes: "CampaignNotes",
};

// Un texte HTML est-il vide une fois les balises retirées ?
const stripHtml = (html) => String(html ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
export const isBlankHtml = (html) => !stripHtml(html);
export const htmlToTextLength = (html) => stripHtml(html).length;

// --- Import / export -------------------------------------------------------
export function newId() {
  const b = new Uint8Array(8);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

// Convertit un acteur Foundry CSB (export JSON) en fiche de l'app.
export function fromCSB(actor) {
  if (!actor || typeof actor !== "object" || !actor.system || typeof actor.system.props !== "object") {
    throw new Error("Ce JSON n'est pas un personnage Custom System Builder (system.props introuvable).");
  }
  const props = structuredClone(actor.system.props);
  const foundryItems = Array.isArray(actor.items) ? actor.items : [];
  const byId = new Map(foundryItems.map((i) => [i._id, i]));
  const toItem = (id, name, it) => {
    const ip = it?.system?.props ?? {};
    return {
      id,
      name: name || it?.name || "Objet",
      category: ip.type ?? "",
      value: ip.valeur ?? "",
      description: ip.description ?? "",
    };
  };
  let items = [];
  for (const [id, ref] of Object.entries(props.Inventory ?? {})) {
    items.push(toItem(id, ref?.name, byId.get(id)));
  }
  for (const it of foundryItems) {
    if (!items.some((x) => x.id === it._id)) items.push(toItem(it._id, it.name, it));
  }
  // Fiche déjà passée par l'app : on récupère l'inventaire tel qu'édité dans l'app
  const appFlags = actor.flags?.[FOUNDRY_FLAG];
  if (Array.isArray(appFlags?.items)) items = structuredClone(appFlags.items);
  delete props.Inventory;
  delete props.equipmentEffects;

  const now = Date.now();
  return {
    id: newId(),
    name: actor.name || "Sans nom",
    sourceId: actor._id ?? null,
    template: actor.system.template ?? null,
    props,
    items,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

// Export au format de l'app (fiches sans acteur Foundry d'origine).
export function exportSheet(sheet) {
  return { format: APP_FORMAT, version: 1, exportedAt: new Date().toISOString(), sheet };
}

// Clé des données propres à l'app dans actor.flags (Foundry conserve les flags inconnus).
export const FOUNDRY_FLAG = "ficherpg";

// Export compatible Foundry : l'acteur d'origine, avec les valeurs de la fiche réinjectées.
// Réimportable dans Foundry (clic droit sur l'acteur → « Importer des données ») et dans l'app.
export function toFoundry(sheet, original) {
  const actor = structuredClone(original);
  actor.name = sheet.name;
  // Les clés retirées à l'import (Inventory, equipmentEffects) restent celles d'origine
  actor.system.props = { ...actor.system.props, ...structuredClone(sheet.props) };
  actor.flags = {
    ...actor.flags,
    [FOUNDRY_FLAG]: { version: 1, exportedAt: new Date().toISOString(), items: structuredClone(sheet.items) },
  };
  return actor;
}

// Accepte un export Foundry CSB ou un export de l'app.
// Renvoie { sheet, foundry } : foundry = acteur d'origine à conserver pour l'export Foundry (ou null).
export function importAny(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error("Fichier illisible : ce n'est pas du JSON valide.");
  }
  if (data?.format === APP_FORMAT && data.sheet?.props) {
    const s = data.sheet;
    return { sheet: { ...s, items: s.items ?? [], history: s.history ?? [] }, foundry: null };
  }
  const sheet = fromCSB(data);
  return { sheet, foundry: data };
}

// --- Personnage vierge et création guidée ----------------------------------

// Identifiant au format Foundry (16 caractères alphanumériques)
export function foundryId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => chars[x % chars.length]).join("");
}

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

const BLANK_KEEP = new Set(["branches_perso"]); // listes propres au modèle, pas au personnage
const DEFAULT_IMG = "icons/svg/mystery-man.svg";

// Vide un acteur CSB de tout ce qui appartient au personnage, en gardant le modèle et sa mise en page.
export function blankActor(actor) {
  const a = structuredClone(actor);
  const defs = csbDefaults(a);
  const props = {};
  for (const [k, v] of Object.entries(a.system.props)) {
    if (BLANK_KEEP.has(k)) props[k] = v;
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

// Règles de création (données par le MJ)
export const CREATION = {
  skillsAt2: 1, // 1re Branche : une compétence à 2…
  skillsAt1: 3, // … et trois compétences à 1
  branchSkillPoints: 4, // chaque Branche suivante : +1 dans 4 compétences différentes
  maxTrees: 3, // un nouvel Arbre par Branche jusqu'à la 3e ; ensuite on fait évoluer un Arbre
  maxBranches: BRANCH_SLOTS.length,
  startSymbiosisLevel: 2, // niveau de Symbiose de départ = points de Symbiose à répartir
  maxSymbiosisLevel: SYMBIOSES.length * SYMBIOSIS_RANK_MAX,
};

const escHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const textToHtml = (text) =>
  String(text ?? "")
    .split("\n")
    .map((l) => (l.trim() ? `<p>${escHtml(l)}</p>` : ""))
    .join("");

// --- Données du formulaire de création ---
// d = { name, concept, symbiosisLevel,
//       branches: [{ branch, skills: { clé: points }, evolve: index d'Arbre | null }],
//       trees: [{ name, skill, powers: [6 textes] }], symbioses: [{ name, rank, text }] }
const newTree = () => ({ name: "", skill: "", powers: Array(POWERS[0].texts.length).fill("") });
const newBranch = () => ({ branch: "", skills: {}, evolve: null });

export function newCreation() {
  return {
    name: "",
    concept: "",
    symbiosisLevel: CREATION.startSymbiosisLevel,
    branches: [newBranch()],
    trees: [newTree()],
    symbioses: [{ name: "", rank: 1, text: "" }, { name: "", rank: 1, text: "" }],
  };
}

// Change le nombre de Branches visé (ajoute/retire Branches et Arbres en conséquence)
export function setBranchCount(d, n) {
  n = clamp(n, 1, CREATION.maxBranches);
  while (d.branches.length < n) d.branches.push(newBranch());
  d.branches.length = n;
  const nt = Math.min(n, CREATION.maxTrees);
  while (d.trees.length < nt) d.trees.push(newTree());
  d.trees.length = nt;
  return d;
}

// Branches regroupées avec leur nombre de niveaux : [["Reflet", 2], ["Flux", 1]]
export function branchCounts(names) {
  const m = new Map();
  for (const n of names) if (n) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m];
}

// Valeurs de compétences cumulées jusqu'à la Branche `upto` incluse
export function creationSkills(d, upto = d.branches.length - 1) {
  const v = {};
  for (const b of d.branches.slice(0, upto + 1)) for (const [k, x] of Object.entries(b.skills)) v[k] = (v[k] ?? 0) + x;
  return v;
}

// Arbres disponibles après la Branche b (un par Branche, 3 au maximum)
export const treesAt = (b) => Math.min(b + 1, CREATION.maxTrees);

// Nombre de pouvoirs d'un Arbre du formulaire, d'après les compétences cumulées
export const creationTreeCount = (tree, skills) => clamp(skills[tree.skill] ?? 0, 0, tree.powers.length);

export function creationSteps(d) {
  const steps = [{ type: "identity", label: "Identité" }];
  const many = d.branches.length > 1;
  d.branches.forEach((_, b) => {
    const tag = many ? ` · Branche ${b + 1}` : "";
    steps.push(
      { type: "branch", b, label: "Branche" + (many ? ` ${b + 1}` : "") },
      { type: "skills", b, label: (b ? `Compétences +${CREATION.branchSkillPoints}` : "Compétences") + tag },
      { type: "tree", b, label: (b < CREATION.maxTrees ? `Arbre ${b + 1}` : "Évolution d'un Arbre") + tag }
    );
  });
  steps.push({ type: "symbioses", label: "Symbioses" }, { type: "recap", label: "Récapitulatif" });
  return steps;
}

// Problèmes d'une étape (liste vide = étape valide)
export function stepErrors(d, step) {
  const e = [];
  const b = step.b;
  if (step.type === "identity") {
    if (!d.name?.trim()) e.push("Donne un nom au personnage.");
  } else if (step.type === "branch") {
    // Une même Branche peut être reprise : chaque prise = un niveau de plus dans cette Branche
    if (!d.branches[b].branch) e.push(`Choisis la Branche ${b + 1}.`);
  } else if (step.type === "skills") {
    const vals = Object.values(d.branches[b].skills);
    if (b === 0) {
      const at2 = vals.filter((v) => v === 2).length;
      const at1 = vals.filter((v) => v === 1).length;
      if (at2 !== CREATION.skillsAt2 || at1 !== CREATION.skillsAt1)
        e.push(`Compétences : ${CREATION.skillsAt2} à 2 et ${CREATION.skillsAt1} à 1 (actuellement ${at2} à 2 et ${at1} à 1).`);
    } else if (vals.length !== CREATION.branchSkillPoints || vals.some((v) => v !== 1)) {
      e.push(`Branche ${b + 1} : +1 dans ${CREATION.branchSkillPoints} compétences différentes (${vals.length} choisie(s)).`);
    }
    const cum = creationSkills(d, b);
    if (Object.values(cum).some((v) => v > SKILL_MAX)) e.push(`Une compétence ne peut pas dépasser ${SKILL_MAX}.`);
  } else if (step.type === "tree") {
    const skills = creationSkills(d, b);
    if (b >= CREATION.maxTrees && d.branches[b].evolve == null) e.push("Choisis l'Arbre à faire évoluer.");
    d.trees.slice(0, treesAt(b)).forEach((t, i) => {
      const label = t.name.trim() || `Arbre ${i + 1}`;
      if (!t.name.trim()) e.push(`Donne un nom (concept) à l'Arbre ${i + 1}.`);
      if (!t.skill) e.push(`${label} : choisis la compétence liée.`);
      else if (!skills[t.skill]) e.push(`${label} : la compétence liée doit être au moins à 1.`);
      const n = creationTreeCount(t, skills);
      const missing = t.powers.slice(0, n).filter((x) => !x.trim()).length;
      if (missing) e.push(`${label} : décris ${n} pouvoir(s), un par point de ${skillLabel(t.skill)} (${missing} manquant(s)).`);
    });
  } else if (step.type === "symbioses") {
    const used = d.symbioses.reduce((a, s) => a + s.rank, 0);
    if (used !== d.symbiosisLevel) e.push(`Répartis exactement ${d.symbiosisLevel} point(s) de Symbiose (${used} réparti(s)).`);
    if (d.symbioses.some((s) => !s.name.trim())) e.push("Donne un nom à chaque Symbiose.");
    if (d.symbioses.length > SYMBIOSES.length) e.push(`${SYMBIOSES.length} Symbioses au maximum.`);
  }
  return e;
}

// Tous les problèmes du formulaire
export function creationErrors(d) {
  return [...new Set(creationSteps(d).flatMap((st) => stepErrors(d, st)))];
}

// Construit l'acteur Foundry d'un nouveau personnage à partir du vierge et des choix du formulaire.
export function createActor(blank, d) {
  const a = structuredClone(blank);
  a._id = foundryId();
  a.name = d.name.trim();
  if (a.prototypeToken) a.prototypeToken.name = a.name;
  const p = a.system.props;
  const skills = creationSkills(d);
  p.BrancheLevel = String(d.branches.length);
  d.branches.forEach((b, i) => (p[BRANCH_SLOTS[i]] = b.branch));
  for (const s of SKILLS) p[s.key] = String(skills[s.key] ?? 0);
  d.trees.forEach((t, i) => {
    const slot = POWERS[i];
    p[slot.title] = t.name.trim().toUpperCase();
    p[slot.skill] = t.skill;
    t.powers.slice(0, creationTreeCount(t, skills)).forEach((txt, j) => (p[slot.texts[j]] = textToHtml(txt)));
  });
  p.SymbioseLevel = String(d.symbiosisLevel);
  d.symbioses.slice(0, SYMBIOSES.length).forEach((sy, i) => {
    const slot = SYMBIOSES[i];
    p[slot.name] = sy.name.trim();
    p[slot.rank] = String(sy.rank);
    if (sy.rank >= SYMBIOSIS_POWER_RANK && sy.text?.trim()) p[slot.power] = textToHtml(sy.text);
  });
  if (d.concept?.trim()) p[TEXTS.backstory] = textToHtml(d.concept);
  a._stats = { ...a._stats, createdTime: Date.now() };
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
