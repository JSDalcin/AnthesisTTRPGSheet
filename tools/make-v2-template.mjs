// Génère le modèle CSB « Anthèse V2 » à partir du modèle V1 (app/templates/anthese-v1.json) et de la
// configuration de l'app (systems/anthese-v2.js) : textes des passifs, seuils des pouvoirs, clés.
// Une règle changée dans l'app se retrouve donc dans Foundry en relançant ce script.
//
// Usage : node tools/make-v2-template.mjs
// Écrit : app/templates/anthese-v2.json                       personnage vierge (base des exports)
//         foundry/anthese-link/templates/anthese-v2.json      modèle, au format d'import natif de CSB
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import S from "../app/systems/anthese-v2.js";
import { passiveText } from "../app/extras.js";

const ROOT = new URL("../", import.meta.url);
const v1 = JSON.parse(readFileSync(new URL("app/templates/anthese-v1.json", ROOT), "utf8"));
const clone = structuredClone;

export function buildTemplate() {
  const header = clone(v1.system.header);
  const body = clone(v1.system.body);

  // --- Parcours ---
  const visit = (c, fn, parent = null) => {
    if (!c || typeof c !== "object") return;
    if (Array.isArray(c)) return [...c].forEach((x) => visit(x, fn, parent));
    fn(c, parent);
    if (c.contents) visit(c.contents, fn, c);
  };
  const find = (key) => {
    let r = null, p = null;
    visit([header, body], (c, parent) => { if (c.key === key && !r) [r, p] = [c, parent]; });
    if (!r) throw new Error(`Composant « ${key} » introuvable dans le modèle V1.`);
    return [r, p];
  };
  const get = (key) => find(key)[0];
  const remove = (key) => {
    const [c, p] = find(key);
    p.contents.splice(p.contents.indexOf(c), 1);
  };
  // Nouveau composant : copie d'un composant V1 du même type (mêmes options), avec ce qui change
  const from = (key, patch) => ({ ...clone(get(key)), ...patch });
  const label = (key, value, style, extra = {}) => from("PowerTitleMajor", { key, value, style, colSpan: 1, ...extra });
  const panel = (key, contents, extra = {}) => ({ ...clone(get("PowersPanel")), key, contents, ...extra });

  // --- Nœuds (ancien niveau de Branche) ---
  const nodeMax = S.LEVELS.find((l) => l.key === S.BRANCH_LEVEL).max;
  Object.assign(get("BrancheLevel"), { key: S.BRANCH_LEVEL, label: "Nœud", maxVal: String(nodeMax) });
  Object.assign(get("BrancheJauge"), { key: "NoeudJauge", value: `\${${S.BRANCH_LEVEL}}$`, max: String(nodeMax) });
  get("BrancheUnderLevelPanel").key = "NoeudUnderLevelPanel";
  get("SymbioseLevel").label = "Symbiose";
  get("BranchSymbiosis").name = "Nœuds & Symbioses";

  // --- Retirés en V2 ---
  for (const k of ["BranchesPanel", "branches_perso", "LearningPanel", "AssistancePanel"]) remove(k);
  get("WoundsPanel").rowSpan = 1;

  // --- Symbioses : lien à une Branche, puis fusion au rang 3 ---
  S.SYMBIOSES.forEach((sy, i) => {
    const p = get(`SymbiosisPanel${i + 1}`);
    p.contents = p.contents.filter((c) => c.type !== "textArea");
    const fused = `${sy.rank} >= ${S.SYMBIOSIS_POWER_RANK} ? true : false`; // même forme qu'en V1
    p.contents.push(
      from("SymbiosisName1", { key: sy.branch, label: "Branche liée", colSpan: 4 }),
      from("PowerSkill1", { key: sy.skill, label: "Compétence", colSpan: 4 }),
      from("SymbiosisName1", { key: sy.own, label: "Ma Branche fusionnée", colSpan: 8, visibilityFormula: fused }),
      from("PowerFirst1", { key: sy.concept, colSpan: 8, visibilityFormula: fused })
    );
  });

  // --- Passifs : mêmes textes que l'app ---
  const table = get("SkillPassiveTable");
  const cell = { ...clone(get("PowerTitleMajor")), key: "", colSpan: 1 };
  const rows = [];
  for (let i = 0; i < S.SKILLS.length; i += 3) {
    const trio = S.SKILLS.slice(i, i + 3);
    while (trio.length < 3) trio.push(null);
    rows.push(
      trio.map((sk) => sk && { ...cell, style: "bold", value: `${sk.label} - ${S.PASSIVES[sk.key].name}` }),
      trio.map((sk) => {
        if (!sk) return null;
        const p = S.PASSIVES[sk.key];
        const q = (t) => JSON.stringify(t.includes("/scène)") ? passiveText(t) : t);
        return {
          ...cell, style: "label",
          value: `\${${sk.key} > ${S.PASSIVE_THRESHOLD} ? ${q(p.high)} : ${q(p.low)}}$`,
          visibilityFormula: `${sk.key} >= ${S.PASSIVE_UNLOCK_MIN} ? true : false`,
        };
      })
    );
  }
  Object.assign(table, { contents: rows, rows: rows.length, cols: 3 });

  // --- Branches d'Anthèse : 4 pouvoirs, seuils décalés ---
  get("PowerTitleMajor").value = S.TERMS.trees;
  S.POWERS.forEach((tr, i) => {
    const p = get(`UnderPowerPanel${i + 1}`);
    p.contents = tr.texts.map((key, k) => from("PowerFirst1", { key, visibilityFormula: `ref(${tr.skill}) > ${S.powerUnlock(tr, k) - 1}` }));
  });

  // --- Organes d'Anthèse : nouvel onglet ---
  const organs = S.POWERS.map((tr, i) => {
    const n = i + 1;
    return panel(`OrganPanel${n}`, [
      label(`OrganTitle${n}`, `\${${tr.title} ? ${tr.title} : "Branche ${n}"}$`, "subtitle"),
      from("PowerFirst1", { key: tr.biology[0], visibilityFormula: "" }),
      from("Stamina1", { key: tr.evolved, label: "A évolué", visibilityFormula: "" }),
      label(`OrganEvoTitle${n}`, S.TERMS.organEvolution, "bold", { visibilityFormula: tr.evolved }),
      from("PowerFirst1", { key: tr.biology[1], visibilityFormula: tr.evolved }),
    ], { colSpan: 1 });
  });
  const tabs = get("MainBody");
  const powersTab = get("Powers");
  tabs.contents.splice(tabs.contents.indexOf(powersTab) + 1, 0, {
    ...clone(powersTab),
    key: "Organs",
    name: S.TERMS.organ,
    contents: [panel("OrgansPanel", [label("OrgansTitle", `${S.TERMS.organ.replace("Organe", "Organes")}`, "title"), ...organs])],
  });

  return { header, body };
}

// Numéro de version déterministe (FNV-1a) : change seulement si le modèle change
const hash = (s) => {
  let h = 0x811c9dc5;
  for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return h || 1;
};

export function buildAll() {
  const { header, body } = buildTemplate();
  const version = hash(JSON.stringify([header, body]));
  const system = { header, body, hidden: [], display: v1.system.display, attributeBar: {}, initiativeFormula: "", templateSystemUniqueVersion: version };
  const blank = clone(v1);
  const pictures = Object.fromEntries(["TitleLogo", "AboveTabs", "ApperanceImage"].map((k) => [k, v1.system.props[k]]));
  blank.system = { ...system, props: { ...S.generatedBlank().system.props, ...pictures }, template: S.templateIds[0] };
  const pack = {
    isCustomSystemExport: true,
    actors: [{ id: S.templateIds[0], type: "_template", name: S.label, data: system, flags: { "custom-system-builder": { version: v1._stats.systemVersion } } }],
    items: [],
  };
  return { blank, pack };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { blank, pack } = buildAll();
  mkdirSync(new URL("foundry/anthese-link/templates/", ROOT), { recursive: true });
  writeFileSync(new URL("app/templates/anthese-v2.json", ROOT), JSON.stringify(blank));
  writeFileSync(new URL("foundry/anthese-link/templates/anthese-v2.json", ROOT), JSON.stringify(pack, null, 1));
  console.log(`Modèle V2 écrit (version ${pack.actors[0].data.templateSystemUniqueVersion}).`);
}
