// Définition du modèle « Anthèse V1 » (fiche Foundry CSB, modèle B8jGWX7IoHFaw5fD).
//
// Tout ce qui dépend de la fiche (noms des champs CSB, compétences, passifs, santé, Arbres,
// règles de création) est ici. Pour une V2 : copier la configuration ANTHESE_V1, modifier ce qui
// change, et appeler defineAnthese(config) ; les règles s'appliquent alors à la nouvelle config.

import { num, clamp, textToHtml, foundryId, branchCounts } from "../model.js";

// --- Configuration (données) -----------------------------------------------
const TEXT_PARTS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const SYMBIOSIS_SUFFIXES = ["", "_copy5", "_copy4", "_copy3", "_copy1", "_copy2"];

export const ANTHESE_V1 = {
  id: "anthese-v1",
  label: "Anthèse V1",
  short: "V1",
  // Vocabulaire affiché (la V2 renomme les Arbres en Branches d'Anthèse et les niveaux de Branche en Nœuds)
  TERMS: { level: "Branche", levels: "Branches", tree: "Arbre", aTree: "un Arbre", theTree: "l'Arbre", newTree: "Nouvel Arbre",
    evolveHint: "À partir de la 4e Branche, on ne gagne plus d'Arbre : on fait évoluer l'Arbre de son choix.", trees: "Arbres d'Anthèse" },
  // Identifiants du modèle CSB (actor.system.template) reconnus par cette définition
  templateIds: ["B8jGWX7IoHFaw5fD"],
  // Personnage vierge servant de base aux nouvelles fiches (généré par tools/make-blank.mjs)
  blankUrl: "templates/anthese-v1.json",
  // Clés de props propres au modèle (listes), conservées dans le personnage vierge
  blankKeep: ["branches_perso"],

  SKILLS: [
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
  ],
  SKILL_MAX: 6,

  // Passif débloqué à PASSIVE_UNLOCK_MIN dans la compétence, amélioré au-delà de PASSIVE_THRESHOLD
  PASSIVE_UNLOCK_MIN: 2,
  PASSIVE_THRESHOLD: 3,
  PASSIVES: {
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
  },

  // Initiative : Observation ≥ 4 HAUTE, ≥ 2 MOYENNE, sinon BASSE
  INITIATIVE: { skill: "Observation", steps: [[4, "HAUTE"], [2, "MOYENNE"]], fallback: "BASSE" },

  // Santé : cases à cocher ; nombre utilisable = 3 + 1 si compétence > 1 + 1 si > 3 (formules CSB)
  ENDURANCE: {
    skill: "Physique",
    keys: ["Stamina1", "Stamina1_copy1", "Stamina1_copy1_copy1", "Stamina1_copy1_copy1_copy1", "Stamina1_copy1_copy1_copy1_copy1"],
  },
  ASSISTANCE: {
    skill: "Symbiose",
    keys: [
      "Stamina1_copy2",
      "Stamina1_copy1_copy2",
      "Stamina1_copy1_copy1_copy2",
      "Stamina1_copy1_copy1_copy1_copy2",
      "Stamina1_copy1_copy1_copy1_copy1_copy1",
    ],
  },
  HEALTH_BASE: 3,
  HEALTH_STEPS: [1, 3], // +1 case si compétence > 1, +1 si > 3

  WOUNDS: [
    { key: "WoundsText1", label: "Légère", value: 2 },
    { key: "WoundsText1_copy1", label: "Modérée", value: 4 },
    { key: "WoundsText1_copy1_copy1", label: "Lourde", value: 6 },
    { key: "WoundsText1_copy1_copy1_copy1", label: "Immuable", value: 8 },
  ],

  LEVELS: [
    { key: "SymbioseLevel", label: "Niveau de Symbiose", max: 18 },
    { key: "BrancheLevel", label: "Niveau de Branche", max: 7 },
  ],
  SYMBIOSIS_LEVEL: "SymbioseLevel",
  BRANCH_LEVEL: "BrancheLevel",

  BRANCH_SLOTS: ["Branch1", "Branch2", "Branch3", "Branch4", "Branch5", "Branch6", "Branch7"],
  BRANCH_TABLE: { key: "branches_perso", column: "nom" },
  DEFAULT_BRANCHES: [
    "Outilleur", "Décuplé", "Reflet", "Acclimaté", "Aléaire", "Voyageur", "Exalté", "Duplice", "Esthète",
    "Mercantile", "Lié", "Enonciateur", "Hôte", "Gigogne", "Flux", "Matière",
  ],

  SYMBIOSES: SYMBIOSIS_SUFFIXES.map((s, i) => ({
    name: "SymbiosisName1" + s,
    power: "SymbiosisPower1" + s,
    rank: "Symbiosis" + (i + 1),
  })),
  SYMBIOSIS_RANK_MAX: 3,
  SYMBIOSIS_POWER_RANK: 3, // le pouvoir d'une Symbiose n'apparaît qu'à ce rang

  // Apprentissage : XP max = (valeur de la compétence choisie + 1) × 3
  LEARNING: { skill: "TeachingSkillChoice", xp: "TeachedSkillExpUp", factor: 3 },

  // Arbres d'Anthèse : nom (concept), compétence liée, utilisations, pouvoirs (un par point de la compétence)
  POWERS: [
    { sfx: "", skill: "PowerSkill1" },
    { sfx: "_copy1", skill: "PowerSkill2" },
    { sfx: "_copy1_copy1", skill: "PowerSkill3" },
  ].map((p) => ({
    title: "PowerTitleMinor1" + p.sfx,
    skill: p.skill,
    uses: "PowerUsesNumber1" + p.sfx,
    texts: TEXT_PARTS.map((t) => "Power" + t + "1" + p.sfx),
  })),

  PICTURES: ["ApperanceImage"], // grande image d'apparence (chemin Foundry)
  TEXTS: { appearance: "ApperanceText", backstory: "BackstoryText", notes: "CampaignNotes" },

  // Inventaire : conteneur d'items CSB et correspondance des champs d'un item
  INVENTORY: {
    container: "Inventory",
    dropKeys: ["Inventory", "equipmentEffects"], // retirés des props de l'app, restaurés à l'export Foundry
    fields: { category: "type", value: "valeur", description: "description" },
  },

  // Règles de création (données par le MJ)
  CREATION: {
    maxBranches: 7, // nombre de niveaux (Branches en V1, Nœuds en V2)
    skillsAt2: 1, // 1re Branche : une compétence à 2…
    skillsAt1: 3, // … et trois compétences à 1
    branchSkillPoints: 4, // chaque Branche suivante : +1 dans 4 compétences différentes
    maxTrees: 3, // un nouvel Arbre par Branche jusqu'à la 3e ; ensuite on fait évoluer un Arbre
    startSymbiosisLevel: 2, // niveau de Symbiose de départ = points de Symbiose à répartir
  },
};

// --- Règles (fonctions) ----------------------------------------------------
// Construit un système complet à partir d'une configuration : les règles lisent toujours `S`,
// donc une V2 qui change la configuration récupère automatiquement des règles cohérentes.
export function defineAnthese(config) {
  const S = { ...config };
  S.CREATION = {
    ...config.CREATION,
    maxSymbiosisLevel: config.SYMBIOSES.length * config.SYMBIOSIS_RANK_MAX,
  };

  S.TERMS = config.TERMS;
  // Fiche liée à un vrai modèle CSB : export Foundry possible (sinon : format de l'app)
  S.foundry = config.templateIds.length > 0;
  const T = S.TERMS;

  S.skillLabel = (key) => S.SKILLS.find((s) => s.key === key)?.label ?? key ?? "";

  // Passifs
  S.passive = (props, key) => {
    const p = S.PASSIVES[key];
    const v = num(props[key]);
    const high = v > S.PASSIVE_THRESHOLD;
    return { ...p, key, high, unlocked: v >= S.PASSIVE_UNLOCK_MIN, effect: high ? p.high : p.low };
  };
  S.unlockedPassives = (props) => S.SKILLS.filter((s) => S.PASSIVES[s.key]).map((s) => S.passive(props, s.key)).filter((p) => p.unlocked);

  S.initiative = (props) => {
    const v = num(props[S.INITIATIVE.skill]);
    return S.INITIATIVE.steps.find(([min]) => v >= min)?.[1] ?? S.INITIATIVE.fallback;
  };

  // Santé
  const healthBoxes = (v) => S.HEALTH_BASE + S.HEALTH_STEPS.filter((t) => v > t).length;
  S.enduranceMax = (props) => healthBoxes(num(props[S.ENDURANCE.skill]));
  S.assistanceMax = (props) => healthBoxes(num(props[S.ASSISTANCE.skill]));

  // Branches
  S.branchOptions = (props) => {
    if (!S.BRANCH_TABLE) return S.DEFAULT_BRANCHES ?? [];
    const table = props[S.BRANCH_TABLE.key];
    if (table && typeof table === "object") {
      const names = Object.values(table)
        .filter((r) => r && !r.$deleted && r[S.BRANCH_TABLE.column])
        .map((r) => r[S.BRANCH_TABLE.column].trim());
      if (names.length) return names;
    }
    return S.DEFAULT_BRANCHES;
  };

  S.learningMax = (props) => (num(props[props[S.LEARNING.skill]]) + 1) * S.LEARNING.factor;

  // Arbres : utilisations max = valeur de la compétence liée ; le pouvoir k (0, 1…) se débloque à
  // offset + k + 1 dans cette compétence (V1 : offset 0 ; V2 : 0, 1, 2 selon la Branche d'Anthèse)
  S.powerUsesMax = (props, tree) => num(props[props[tree.skill]]);
  S.powerUnlock = (tree, k) => (tree.offset ?? 0) + k + 1;
  const powerCount = (tree, v) => clamp(v - (tree.offset ?? 0), 0, tree.texts.length);
  S.treePowerCount = (props, tree) => powerCount(tree, num(props[props[tree.skill]]));

  // Personnage vierge construit à partir de la configuration (modèle sans fiche Foundry de référence)
  S.generatedBlank = () => {
    const p = {};
    for (const s of S.SKILLS) p[s.key] = "0";
    for (const k of [...S.ENDURANCE.keys, ...(S.ASSISTANCE?.keys ?? [])]) p[k] = false;
    for (const w of S.WOUNDS) p[w.key] = "";
    for (const l of S.LEVELS) p[l.key] = "0";
    for (const k of S.BRANCH_SLOTS ?? []) p[k] = "";
    for (const sy of S.SYMBIOSES) {
      Object.assign(p, { [sy.name]: "", [sy.rank]: "0" });
      for (const k of [sy.power, sy.branch, sy.skill, sy.concept, sy.own]) if (k) p[k] = "";
    }
    if (S.LEARNING) Object.assign(p, { [S.LEARNING.skill]: "", [S.LEARNING.xp]: "0" });
    for (const tr of S.POWERS) {
      Object.assign(p, { [tr.title]: "", [tr.skill]: "", [tr.uses]: "0" });
      for (const k of tr.texts) p[k] = "";
      if (tr.biology) for (const k of tr.biology) p[k] = "";
      if (tr.evolved) p[tr.evolved] = false;
    }
    for (const k of Object.values(S.TEXTS)) p[k] = "";
    p[S.INVENTORY.container] = {};
    return { name: "Nouveau personnage", type: "character", items: [], system: { template: null, props: p } };
  };

  // Inventaire : items de l'app à partir d'un acteur Foundry
  S.itemsFromActor = (actor, props) => {
    const inv = S.INVENTORY;
    const foundryItems = Array.isArray(actor.items) ? actor.items : [];
    const byId = new Map(foundryItems.map((i) => [i._id, i]));
    const toItem = (id, name, it) => {
      const ip = it?.system?.props ?? {};
      return {
        id,
        name: name || it?.name || "Objet",
        category: ip[inv.fields.category] ?? "",
        value: ip[inv.fields.value] ?? "",
        description: ip[inv.fields.description] ?? "",
      };
    };
    const items = Object.entries(props[inv.container] ?? {}).map(([id, ref]) => toItem(id, ref?.name, byId.get(id)));
    for (const it of foundryItems) if (!items.some((x) => x.id === it._id)) items.push(toItem(it._id, it.name, it));
    return items;
  };

  // --- Création guidée ---
  // d = { name, concept, symbiosisLevel,
  //       branches: [{ branch, skills: { clé: points }, evolve: index d'Arbre | null }],
  //       trees: [{ name, skill, powers: [textes] }], symbioses: [{ name, rank, text, branch, skill }] }
  // text = pouvoir de Symbiose (V1, rang 3) ou concept fusionné de la Symbiose (V2, rang 3)
  // bio / bio2 : Biologie (transformation physique) et seconde Biologie après évolution (V2)
  const newTree = () => ({ name: "", skill: "", powers: Array(S.POWERS[0].texts.length).fill(""), bio: "", bio2: "" });
  const newBranch = () => ({ branch: "", skills: {}, evolve: null });
  const C = S.CREATION;

  // own = index de la Branche d'Anthèse du personnage fusionnée au rang 3 (V2), null si non choisie
  S.newSymbiosis = () => ({ name: "", rank: 1, text: "", branch: "", skill: "", own: null });
  // Points de compétence donnés par les Symbioses (V2) : +1 dans la compétence liée par Symbiose au rang voulu
  S.symbiosisSkills = (d) => {
    const v = {};
    if (S.SYMBIOSIS_SKILL_RANK == null) return v;
    for (const sy of d.symbioses ?? []) if (sy.skill && sy.rank >= S.SYMBIOSIS_SKILL_RANK) v[sy.skill] = (v[sy.skill] ?? 0) + 1;
    return v;
  };
  S.newCreation = () => ({
    name: "",
    concept: "",
    appearance: "",
    symbiosisLevel: C.startSymbiosisLevel,
    branches: [newBranch()],
    trees: [newTree()],
    symbioses: [S.newSymbiosis(), S.newSymbiosis()],
  });

  S.setBranchCount = (d, n) => {
    n = clamp(n, 1, C.maxBranches);
    while (d.branches.length < n) d.branches.push(newBranch());
    d.branches.length = n;
    const nt = Math.min(n, C.maxTrees);
    while (d.trees.length < nt) d.trees.push(newTree());
    d.trees.length = nt;
    return d;
  };

  S.creationSkills = (d, upto = d.branches.length - 1) => {
    const v = { ...S.symbiosisSkills(d) };
    for (const b of d.branches.slice(0, upto + 1)) for (const [k, x] of Object.entries(b.skills)) v[k] = (v[k] ?? 0) + x;
    return v;
  };
  S.treesAt = (b) => Math.min(b + 1, C.maxTrees);
  S.creationTreeCount = (tree, skills, i) => powerCount(S.POWERS[i], skills[tree.skill] ?? 0);
  // Arbres ayant évolué aux niveaux 0…upto (une seule fois chacun si C.evolveOnce)
  S.evolvedTrees = (d, upto = d.branches.length - 1) =>
    new Set(d.branches.slice(0, upto + 1).map((x) => x.evolve).filter((x) => x != null));

  S.creationSteps = (d) => {
    const steps = [{ type: "identity", label: "Identité" }];
    if (C.symbiosesFirst) steps.push({ type: "symbioses", label: "Symbioses" });
    const many = d.branches.length > 1;
    d.branches.forEach((_, b) => {
      const tag = many ? ` · ${T.level} ${b + 1}` : "";
      // V1 : choix de la Branche dans la liste ; V2 : plus de liste (les Nœuds ne sont qu'un niveau)
      if (S.BRANCH_SLOTS?.length) steps.push({ type: "branch", b, label: "Branche" + (many ? ` ${b + 1}` : "") });
      steps.push(
        { type: "skills", b, label: (b ? `Compétences +${C.branchSkillPoints}` : "Compétences") + tag },
        { type: "tree", b, label: (b < C.maxTrees ? `${T.tree} ${b + 1}` : `Évolution d'${T.aTree}`) + tag }
      );
    });
    if (!C.symbiosesFirst) steps.push({ type: "symbioses", label: "Symbioses" });
    steps.push({ type: "recap", label: "Récapitulatif" });
    return steps;
  };

  S.stepErrors = (d, step) => {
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
        if (at2 !== C.skillsAt2 || at1 !== C.skillsAt1)
          e.push(`Compétences : ${C.skillsAt2} à 2 et ${C.skillsAt1} à 1 (actuellement ${at2} à 2 et ${at1} à 1).`);
      } else if (vals.length !== C.branchSkillPoints || vals.some((v) => v !== 1)) {
        e.push(`${T.level} ${b + 1} : +1 dans ${C.branchSkillPoints} compétences différentes (${vals.length} choisie(s)).`);
      }
      if (Object.values(S.creationSkills(d, b)).some((v) => v > S.SKILL_MAX)) e.push(`Une compétence ne peut pas dépasser ${S.SKILL_MAX}.`);
    } else if (step.type === "tree") {
      const skills = S.creationSkills(d, b);
      const ev = d.branches[b].evolve;
      if (b >= C.maxTrees && ev == null) e.push(`Choisis ${T.aTree} à faire évoluer.`);
      else if (b >= C.maxTrees && C.evolveOnce && S.evolvedTrees(d, b - 1).has(ev))
        e.push(`Choisis ${T.aTree} qui n'a pas encore évolué.`);
      const evolved = S.evolvedTrees(d, b);
      d.trees.slice(0, S.treesAt(b)).forEach((t, i) => {
        const label = t.name.trim() || `${T.tree} ${i + 1}`;
        if (!t.name.trim()) e.push(`Donne un nom (concept) à ${T.theTree} ${i + 1}.`);
        if (!t.skill) e.push(`${label} : choisis la compétence liée.`);
        else if (!skills[t.skill]) e.push(`${label} : la compétence liée doit être au moins à 1.`);
        const n = S.creationTreeCount(t, skills, i);
        const missing = t.powers.slice(0, n).filter((x) => !x.trim()).length;
        if (missing) e.push(`${label} : décris ${n} pouvoir(s) (${missing} manquant(s)).`);
        if (S.POWERS[i].biology) {
          if (!t.bio.trim()) e.push(`${label} : décris son ${S.TERMS.organ ?? "Biologie"} (transformation physique).`);
          if (evolved.has(i) && !t.bio2.trim()) e.push(`${label} : décris son ${S.TERMS.organEvolution ?? "seconde Biologie"}.`);
        }
      });
    } else if (step.type === "symbioses") {
      const used = d.symbioses.reduce((a, s) => a + s.rank, 0);
      if (used !== d.symbiosisLevel) e.push(`Répartis exactement ${d.symbiosisLevel} point(s) de Symbiose (${used} réparti(s)).`);
      if (d.symbioses.some((s) => !s.name.trim())) e.push("Donne un nom à chaque Symbiose.");
      if (d.symbioses.length > S.SYMBIOSES.length) e.push(`${S.SYMBIOSES.length} Symbioses au maximum.`);
      if (S.SYMBIOSIS_SKILL_RANK != null)
        d.symbioses.forEach((sy, i) => {
          const label = sy.name.trim() || `Symbiose ${i + 1}`;
          if (!sy.branch?.trim()) e.push(`${label} : à quelle Branche te lies-tu ?`);
          if (!sy.skill) e.push(`${label} : choisis la compétence liée à cette Branche.`);
        });
      if (C.symbiosesFirst && Object.values(S.symbiosisSkills(d)).some((v) => v > S.SKILL_MAX))
        e.push(`Une compétence ne peut pas dépasser ${S.SKILL_MAX}.`);
    }
    return e;
  };

  S.creationErrors = (d) => [...new Set(S.creationSteps(d).flatMap((st) => S.stepErrors(d, st)))];

  // Acteur Foundry d'un nouveau personnage, à partir du vierge et des choix du formulaire
  S.createActor = (blank, d) => {
    const a = structuredClone(blank);
    a._id = foundryId();
    a.name = d.name.trim();
    if (a.prototypeToken) a.prototypeToken.name = a.name;
    const p = a.system.props;
    const skills = S.creationSkills(d);
    p[S.BRANCH_LEVEL] = String(d.branches.length);
    if (S.BRANCH_SLOTS) d.branches.forEach((b, i) => (p[S.BRANCH_SLOTS[i]] = b.branch));
    const evolved = S.evolvedTrees(d);
    for (const s of S.SKILLS) p[s.key] = String(skills[s.key] ?? 0);
    d.trees.forEach((t, i) => {
      const slot = S.POWERS[i];
      p[slot.title] = t.name.trim().toUpperCase();
      p[slot.skill] = t.skill;
      t.powers.slice(0, S.creationTreeCount(t, skills, i)).forEach((txt, j) => (p[slot.texts[j]] = textToHtml(txt)));
      if (slot.biology) {
        p[slot.biology[0]] = textToHtml(t.bio);
        if (evolved.has(i)) p[slot.biology[1]] = textToHtml(t.bio2);
      }
      if (slot.evolved) p[slot.evolved] = evolved.has(i);
    });
    p[S.SYMBIOSIS_LEVEL] = String(d.symbiosisLevel);
    d.symbioses.slice(0, S.SYMBIOSES.length).forEach((sy, i) => {
      const slot = S.SYMBIOSES[i];
      p[slot.name] = sy.name.trim();
      p[slot.rank] = String(sy.rank);
      if (slot.power && sy.rank >= S.SYMBIOSIS_POWER_RANK && sy.text?.trim()) p[slot.power] = textToHtml(sy.text);
      if (slot.concept && sy.rank >= S.SYMBIOSIS_POWER_RANK && sy.text?.trim()) p[slot.concept] = textToHtml(sy.text);
      const own = d.trees[sy.own]?.name?.trim();
      if (slot.own && sy.rank >= S.SYMBIOSIS_POWER_RANK && own) p[slot.own] = own.toUpperCase();
      if (slot.branch) p[slot.branch] = (sy.branch ?? "").trim().toUpperCase();
      if (slot.skill) p[slot.skill] = sy.skill ?? "";
    });
    if (d.concept?.trim()) p[S.TEXTS.backstory] = textToHtml(d.concept);
    if (d.appearance?.trim()) p[S.TEXTS.appearance] = textToHtml(d.appearance);
    a._stats = { ...a._stats, createdTime: Date.now() };
    return a;
  };

  S.branchCounts = branchCounts;
  return Object.freeze(S);
}

export default defineAnthese(ANTHESE_V1);
