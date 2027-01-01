// Génère le modèle CSB « Nef » à partir de la configuration de l'app (systems/nef-v1.js) : champs, bornes, compétences.
// L'en-tête (logo) et les réglages communs des composants viennent du modèle V1, comme pour la V2.
//
// Usage : node tools/make-nef-template.mjs
// Écrit : app/templates/nef-v1.json                       nef vierge (base des exports)
//         foundry/anthese-link/templates/nef-v1.json      modèle, au format d'import natif de CSB
import { readFileSync, writeFileSync } from "node:fs";
import { hash } from "./make-v2-template.mjs";
import S from "../app/systems/nef-v1.js";

const ROOT = new URL("../", import.meta.url);
const v1 = JSON.parse(readFileSync(new URL("app/templates/anthese-v1.json", ROOT), "utf8"));
const F = S.FIELDS;

// --- Composants ---
const base = (type, key, patch) => ({ key, colSpan: 1, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0, tooltip: "", visibilityFormula: "", editableFormula: "", escapeHTML: false, type, ...patch });
const panel = (key, flow, contents, patch) => base("panel", key, { contents, flow, align: "center", verticalAlign: "top", collapsible: false, defaultCollapsed: false, title: "", titleStyle: "default", ...patch });
// escapeHTML : ces étiquettes affichent des textes saisis par les joueurs
const label = (key, value, style, patch) => base("label", key, { size: "full-size", icon: "", value, prefix: "", suffix: "", rollMessage: "", altRollMessage: "", rollMessageToChat: true, altRollMessageToChat: true, style, escapeHTML: true, ...patch });
const text = (key, title, patch) => base("textField", key, { size: "full-size", label: title, defaultValue: "", charList: "", maxLength: null, autocomplete: "", ...patch });
const number = (key, title, { min = 0, max }, value, patch) =>
  base("numberField", key, { size: "full-size", label: title, defaultValue: value, allowDecimal: false, minVal: String(min), maxVal: String(max), allowRelative: false, showControls: true, controlsStyle: "full", controlsCustomIncrements: "-1, 1", inputStyle: "text", ...patch });
const rich = (key, patch) => base("textArea", key, { size: "full-size", label: "", defaultValue: "", style: "sheet", ...patch });
const choice = (key, title, options, patch) => base("select", key, { size: "full-size", label: title, defaultValue: "", selectedOptionType: "custom", options, ...patch });
const table = (key, labelWhenEmpty, rowLayout) =>
  base("dynamicTable", key, { rowLayout, head: true, deleteWarning: true, canPlayerAdd: true, labelWhenEmpty, predefinedLines: [], hiddenColumns: [], sortOption: "manual", sortPredicates: [] });
const column = (c, colName, align = "center") => ({ ...c, align, colName, readonlyPredefined: false });
const tab = (key, name, contents) => base("tab", key, { name, contents });

const total = (list, col) => `sum(lookup('${list}', '${col}'))`;
const used = `${total("Voilures", "slots")} + ${total("Arsenal", "slots")}`;
const navLabel = "${NavBranche ? NavBranche : 'Navigation'}$";

export function buildNef() {
  const header = structuredClone(v1.system.header);
  const body = {
    key: "custom_body",
    type: "panel",
    contents: [
      panel("NefGauges", "grid-3", [
        label("SlotsTotal", `Slots \${${used}}$ / \${CoqueSlots}$`, "title"),
        label("VitesseTotale", `Vitesse \${${total("Voilures", "vitesse")}}$`, "title"),
        label("Navigation", "Navigation : 4dF + ${NavValeur}$", "button", { icon: "dice", rollMessage: `${navLabel} : \${[4dF + \${NavValeur}$]}$`, tooltip: "Jet de navigation" }),
        label("Surcharge", `Surcharge : \${${used} - CoqueSlots}$ slot(s) de trop pour cette coque`, "bold", { colSpan: 3, visibilityFormula: `${used} > CoqueSlots` }),
      ]),
      base("tabbedPanel", "MainBody", {
        contents: [
          tab("NefCoque", "Coque", [
            panel("CoquePanel", "grid-2", [
              text("CoqueNom", "Type de coque"),
              number("CoqueSlots", "Slots", F.CoqueSlots, "6"),
              label("ApparenceTitre", "Apparence", "title", { colSpan: 2 }),
              rich("CoqueApparence", { colSpan: 2 }),
              label("NotesTitre", "Notes", "title", { colSpan: 2 }),
              rich("Notes", { colSpan: 2 }),
            ]),
          ]),
          tab("NefVoilure", "Voilure", [
            table("Voilures", "Aucune voile", [
              column(text("nom", ""), "Voile", "left"),
              column(number("slots", "", F.Voilures.columns.slots, "1"), "Slots"),
              column(number("vitesse", "", F.Voilures.columns.vitesse, "1"), "Vitesse"),
              column(text("description", ""), "Description", "left"),
            ]),
          ]),
          tab("NefNavigateur", "Navigateur", [
            panel("NavPanel", "grid-2", [
              text("NavNom", "Personnage"),
              text("NavBranche", "Branche"),
              choice("NavCompetence", "Compétence", S.SKILLS.map((k) => ({ key: k.key, value: k.label }))),
              number("NavValeur", "Valeur", F.NavValeur, "0"),
            ]),
            table("NavPouvoirs", "Aucun pouvoir", [column(text(F.NavPouvoirs.column, ""), "Pouvoirs de la Branche", "left")]),
          ]),
          tab("NefArsenal", "Arsenal", [
            table("Arsenal", "Aucune faune ni flore à bord", [
              column(choice("type", "", S.ARSENAL_TYPES.map((t) => ({ key: t, value: t })), { defaultValue: S.ARSENAL_TYPES[0] }), "Type"),
              column(text("nom", ""), "Nom", "left"),
              column(number("slots", "", F.Arsenal.columns.slots, "1"), "Slots"),
              column(text("pouvoir", ""), "Pouvoir", "left"),
            ]),
          ]),
        ],
      }),
    ],
  };
  const version = hash(JSON.stringify([header, body]));
  const system = { header, body, hidden: [], display: v1.system.display, attributeBar: {}, initiativeFormula: "", templateSystemUniqueVersion: version };
  const blank = structuredClone(v1);
  blank.name = S.generatedBlank().name;
  blank.system = { ...system, props: { ...S.generatedBlank().system.props, TitleLogo: v1.system.props.TitleLogo }, template: S.templateIds[0] };
  const pack = {
    isCustomSystemExport: true,
    actors: [{ id: S.templateIds[0], type: "_template", name: "Anthèse Nef", data: system, flags: { "custom-system-builder": { version: v1._stats.systemVersion } } }],
    items: [],
  };
  return { blank, pack };
}

const { blank, pack } = buildNef();
writeFileSync(new URL("app/templates/nef-v1.json", ROOT), JSON.stringify(blank));
writeFileSync(new URL("foundry/anthese-link/templates/nef-v1.json", ROOT), JSON.stringify(pack, null, 1));
console.log(`Modèle de nef écrit (version ${pack.actors[0].data.templateSystemUniqueVersion}).`);
