// Définition du modèle « Anthèse V2 », conçue dans l'app AVANT le modèle Foundry.
//
// Les noms de champs ci-dessous servent de cahier des charges pour construire le modèle CSB V2
// (voir docs/modele-v2.md) : en reprenant exactement ces clés dans Foundry, les fiches de l'app
// et celles de Foundry seront compatibles. Il suffira alors d'ajouter l'identifiant du modèle CSB
// dans templateIds (et éventuellement un personnage vierge exporté dans blankUrl).
//
// Ce qui change par rapport à la V1 :
// - les niveaux de Branche deviennent des Nœuds (6 au maximum) ;
// - la liste des Branches (Outilleur, Décuplé…) disparaît : elle reste comme « Exemples de Ramure » ;
// - les Arbres d'Anthèse deviennent des Branches d'Anthèse : 4 pouvoirs, débloqués de 1 à 4 dans la
//   compétence liée pour la 1re, de 2 à 5 pour la 2e, de 3 à 6 pour la 3e ;
// - chaque Branche d'Anthèse a une Biologie (transformation physique) ; aux Nœuds 4 à 6, une Branche
//   qui n'a pas encore évolué évolue et gagne une seconde Biologie.
// - Symbioses : on se lie à une Branche d'un autre personnage ; au rang 1, +1 dans la compétence liée à
//   cette Branche. Plus de pouvoir de Symbiose : au rang 3, un concept fusionné entre une Branche du
//   personnage et la Branche de son symbiote vers laquelle il tend.
// - Compétences : 1er Nœud = une à 2 et deux à 1 ; Nœuds suivants = +1 dans 3 compétences différentes ;
//   les autres points viennent des Symbioses.
// - l'Apprentissage disparaît ;
// - les cases d'Assistance disparaissent : l'Assistance est une action, limitée par le passif de Symbiose.
// Compétences, Endurance, Plaies, textes et inventaire : inchangés (mêmes clés qu'en V1).

import { ANTHESE_V1, defineAnthese } from "./anthese-v1.js";

const TEXT_PARTS = ["First", "Second", "Third", "Fourth"];

export const ANTHESE_V2 = {
  ...ANTHESE_V1,
  id: "anthese-v2",
  label: "Anthèse V2",
  short: "V2",
  // [clé, libellé court (7 onglets sur un téléphone), icône, nom complet]
  TABS: [
    ["skills", "Compét.", "skills", "Compétences"],
    ["health", "Santé", "health"],
    ["powers", "Pouvoirs", "powers"],
    ["organs", "Organe", "organs", "Organe d'Anthèse"],
    ["growth", "Évolution", "growth"],
    ["perso", "Perso", "perso"],
    ["history", "Jets", "dice"],
  ],
  TERMS: {
    level: "Nœud",
    levels: "Nœuds",
    tree: "Branche",
    aTree: "une Branche",
    theTree: "la Branche",
    newTree: "Nouvelle Branche d'Anthèse",
    trees: "Branches d'Anthèse",
    organ: "Organe d'Anthèse",
    organEvolution: "Organe après évolution",
    evolveHint:
      "Aux Nœuds 4 à 6, on ne gagne plus de Branche d'Anthèse : on fait évoluer une Branche qui n'a pas encore évolué. Son Organe d'Anthèse se transforme à nouveau.",
  },
  templateIds: [], // pas encore de modèle CSB
  blankUrl: null, // personnage vierge construit depuis la configuration
  blankKeep: [],

  LEVELS: [
    { key: "SymbioseLevel", label: "Niveau de Symbiose", max: 18 },
    { key: "NoeudLevel", label: "Nœud", max: 6 },
  ],
  BRANCH_LEVEL: "NoeudLevel",
  LEARNING: null, // plus d'Apprentissage
  ASSISTANCE: null, // plus de cases d'Assistance
  PASSIVES: {
    ...ANTHESE_V1.PASSIVES,
    Symbiose: {
      name: "Veiller sur la communauté",
      low: "Lancer une action d'Assistance jusqu'à deux fois par scène d'action (2/scène)",
      high: "Lancer une action d'Assistance jusqu'à trois fois par scène d'action (3/scène)",
    },
    Volonte: {
      name: "Reprends-toi !",
      low: "Récupérer de l'Endurance (Valeur 1/2 + 1/séance)",
      high: "Récupérer de l'Endurance (Valeur 1/2/3/4 + 1/séance)",
    },
  },
  BRANCH_SLOTS: null,
  BRANCH_TABLE: null,
  DEFAULT_BRANCHES: [],
  // Anciennes Branches, affichées pour l'inspiration à la création
  RAMURE_EXAMPLES: ANTHESE_V1.DEFAULT_BRANCHES,

  // Branches d'Anthèse : mêmes clés que les Arbres V1 pour le nom, la compétence, les utilisations
  // et les 4 premiers pouvoirs ; nouvelles clés pour la Biologie et l'évolution.
  POWERS: [
    { sfx: "", skill: "PowerSkill1", n: 1 },
    { sfx: "_copy1", skill: "PowerSkill2", n: 2 },
    { sfx: "_copy1_copy1", skill: "PowerSkill3", n: 3 },
  ].map((p, i) => ({
    title: "PowerTitleMinor1" + p.sfx,
    skill: p.skill,
    uses: "PowerUsesNumber1" + p.sfx,
    texts: TEXT_PARTS.map((t) => "Power" + t + "1" + p.sfx),
    offset: i, // pouvoir k débloqué à offset + k dans la compétence liée
    biology: ["Biologie" + p.n, "BiologieEvo" + p.n],
    evolved: "Evolution" + p.n, // case à cocher : la Branche a évolué (seconde Biologie visible)
  })),

  // Symbioses : mêmes clés de nom et de rang qu'en V1 ; Branche et compétence liées, concept (plus de pouvoir)
  SYMBIOSES: ANTHESE_V1.SYMBIOSES.map((sy, i) => ({
    name: sy.name,
    rank: sy.rank,
    power: null,
    branch: "SymbiosisBranch" + (i + 1),
    skill: "SymbiosisSkill" + (i + 1),
    concept: "SymbiosisConcept" + (i + 1),
    own: "SymbiosisOwnBranch" + (i + 1), // rang 3 : Branche d'Anthèse du personnage fusionnée (nom)
  })),
  SYMBIOSIS_POWER_RANK: 3, // le concept fusionné n'apparaît qu'à ce rang
  SYMBIOSIS_SKILL_RANK: 1, // dès ce rang, +1 dans la compétence liée à la Branche de la Symbiose

  CREATION: {
    ...ANTHESE_V1.CREATION,
    skillsAt2: 1, // 1er Nœud : une compétence à 2…
    skillsAt1: 2, // … et deux à 1
    branchSkillPoints: 3, // Nœuds suivants : +1 dans 3 compétences différentes
    symbiosesFirst: true, // les points des Symbioses comptent dès le 1er Nœud
    maxBranches: 6, // Nœuds
    evolveOnce: true, // Nœuds 4 à 6 : chaque Branche d'Anthèse n'évolue qu'une fois
  },
};

export default defineAnthese(ANTHESE_V2);
