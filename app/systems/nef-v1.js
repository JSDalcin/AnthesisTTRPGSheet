// Fiche de nef (navire volant) : un « puzzle » de slots.
//
// - Coque : apparence et nombre de slots du nef (valeur estimée par le MJ).
// - Voilure : chaque voile prend des slots (1 au moins) et ajoute de la vitesse.
// - Navigateur : un personnage et sa Branche liée à la navigation (compétence, valeur, pouvoirs),
//   de quoi faire le jet de navigation. Il ne prend pas de slot.
// - Arsenal : faunes et flores, chacune avec un pouvoir libre ; chacune prend des slots (1 par défaut).
//
// Les valeurs vivent dans sheet.props, comme pour un personnage, pour profiter des mêmes outils (export, QR, jets).
// Dans Foundry (modèle généré par tools/make-nef-template.mjs), les listes sont des tableaux dynamiques de CSB :
// { "0": { colonnes }, "1": … } ; propsFromActor et propsToActor font le passage.

import { num, clamp } from "../model.js";
import { ANTHESE_V1 } from "./anthese-v1.js";

const SKILLS = ANTHESE_V1.SKILLS;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const strList = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : "")) : []);

const NEF = {
  id: "nef-v1",
  label: "Nef",
  short: "Nef",
  kind: "ship", // pas un personnage : vues et création propres
  templateIds: ["AntheseNefModel1"],
  foundry: true,
  blankUrl: "templates/nef-v1.json",
  slimStore: true,
  blankKeep: [],
  SKILLS,
  SKILL_MAX: ANTHESE_V1.SKILL_MAX,
  INVENTORY: { container: null, dropKeys: [] },
  TABS: [
    ["hull", "Coque", "hull"],
    ["sails", "Voilure", "sails"],
    ["nav", "Navigateur", "nav"],
    ["arsenal", "Arsenal", "arsenal"],
    ["history", "Jets", "dice"],
  ],
  ARSENAL_TYPES: ["Faune", "Flore"],
  MAX_HULL_SLOTS: 60,
  MAX_SAIL_SPEED: 20,
  MAX_POWERS: 6,
  NAV_POWERS_DEFAULT: 4,
};

// Champs échangés avec Foundry (voir fieldTypes dans foundry.js) ; colonnes des listes, dans l'ordre
const SLOTS = { type: "int", min: 1, max: NEF.MAX_HULL_SLOTS };
const TEXT = { type: "text" };
NEF.FIELDS = {
  CoqueNom: { ...TEXT, label: "Coque" },
  CoqueSlots: { type: "int", max: NEF.MAX_HULL_SLOTS, label: "Coque" },
  CoqueApparence: { type: "html", label: "Coque" },
  Voilures: { type: "rows", label: "Voilure", columns: { nom: TEXT, slots: SLOTS, vitesse: { type: "int", max: NEF.MAX_SAIL_SPEED }, description: TEXT } },
  NavNom: { ...TEXT, label: "Navigateur" },
  NavBranche: { ...TEXT, label: "Navigateur" },
  NavCompetence: { type: "skill", label: "Navigateur" },
  NavValeur: { type: "int", max: NEF.SKILL_MAX, label: "Navigateur" },
  NavPouvoirs: { type: "lines", max: NEF.MAX_POWERS, label: "Navigateur", column: "texte" },
  Arsenal: { type: "rows", label: "Arsenal", columns: { type: { type: "choice", options: NEF.ARSENAL_TYPES }, nom: TEXT, slots: SLOTS, pouvoir: TEXT } },
  Notes: { type: "html", label: "Notes" },
};
NEF.TABLES = ["Voilures", "NavPouvoirs", "Arsenal"];

NEF.skillLabel = (key) => SKILLS.find((s) => s.key === key)?.label ?? key ?? "";
NEF.itemsFromActor = () => [];

// Accès tolérants (une fiche reçue d'un autre téléphone peut être incomplète)
NEF.sails = (p) => list(p.Voilures);
NEF.arsenal = (p) => list(p.Arsenal);
NEF.navPowers = (p) => strList(p.NavPouvoirs);

// Listes au format de l'app, toujours avec les mêmes colonnes dans le même ordre : deux fiches égales se comparent égales.
// Accepte les deux formats ; modifie et renvoie p.
NEF.propsFromActor = (p) => {
  for (const key of NEF.TABLES) {
    const f = NEF.FIELDS[key];
    const v = p[key];
    const rows = Array.isArray(v) ? v : Object.entries(v && typeof v === "object" ? v : {}).sort(([a], [b]) => a - b).map(([, r]) => r);
    const kept = rows.filter((r) => r && !r.$deleted);
    p[key] = f.type === "lines"
      ? kept.map((r) => String((typeof r === "object" ? r[f.column] : r) ?? ""))
      : kept.filter((r) => typeof r === "object").map((r) => Object.fromEntries(Object.entries(f.columns).map(([k, c]) => [k, c.type === "choice" && !c.options.includes(r[k]) ? c.options[0] : String(r[k] ?? "")])));
  }
  return p;
};
NEF.propsToActor = (p) => {
  const out = { ...p };
  for (const key of NEF.TABLES)
    if (Array.isArray(p[key])) out[key] = Object.fromEntries(p[key].map((r, i) => [i, { $deleted: false, ...(NEF.FIELDS[key].type === "lines" ? { [NEF.FIELDS[key].column]: r } : r) }]));
  return out;
};

const slotsOf = (x) => Math.max(1, num(x.slots)); // une voile, une faune ou une flore prend au moins 1 slot
NEF.capacity = (p) => Math.max(0, num(p.CoqueSlots));
NEF.sailSlots = (p) => NEF.sails(p).reduce((a, x) => a + slotsOf(x), 0);
NEF.arsenalSlots = (p) => NEF.arsenal(p).reduce((a, x) => a + slotsOf(x), 0);
NEF.slotsUsed = (p) => NEF.sailSlots(p) + NEF.arsenalSlots(p);
NEF.slotsFree = (p) => NEF.capacity(p) - NEF.slotsUsed(p); // négatif = surcharge
NEF.speed = (p) => NEF.sails(p).reduce((a, x) => a + Math.max(0, num(x.vitesse)), 0);
NEF.slotsOf = slotsOf;

// Cases du puzzle, dans l'ordre : voilures, puis arsenal, puis cases libres ; au-delà de la coque = surcharge
NEF.slotCells = (p) => {
  const cells = [];
  NEF.sails(p).forEach((x, i) => { for (let k = 0; k < slotsOf(x); k++) cells.push({ kind: "sail", i, name: x.nom || `Voile ${i + 1}` }); });
  NEF.arsenal(p).forEach((x, i) => { for (let k = 0; k < slotsOf(x); k++) cells.push({ kind: x.type === "Flore" ? "flora" : "fauna", i, name: x.nom || x.type || `Arsenal ${i + 1}` }); });
  const cap = NEF.capacity(p);
  while (cells.length < cap) cells.push({ kind: "free" });
  return cells.map((c, j) => ({ ...c, over: j >= cap }));
};

NEF.cardInfo = (p) => `${NEF.slotsUsed(p)}/${NEF.capacity(p)} slots · Vitesse ${NEF.speed(p)}`;
NEF.initiative = () => "—";

NEF.newSail = () => ({ nom: "", slots: "1", vitesse: "1", description: "" });
NEF.newArsenal = (type = "Faune") => ({ type, nom: "", slots: "1", pouvoir: "" });

// Navigateur : valeur bornée, compétence connue
NEF.navValue = (p) => clamp(num(p.NavValeur), 0, NEF.SKILL_MAX);

NEF.generatedBlank = () => ({
  name: "Nouveau nef",
  type: "ship",
  items: [],
  system: {
    template: null,
    props: {
      CoqueNom: "",
      CoqueSlots: "6",
      CoqueApparence: "",
      Voilures: [],
      NavNom: "",
      NavBranche: "",
      NavCompetence: "",
      NavValeur: "0",
      NavPouvoirs: [],
      Arsenal: [],
      Notes: "",
    },
  },
});

export default Object.freeze(NEF);
