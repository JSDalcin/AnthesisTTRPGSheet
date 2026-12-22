// Test du modèle avec Node : node app/test-model.js [chemin.json]
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import * as M from "./model.js";

const path = process.argv[2] ?? new URL("../fiches/Exemple1.json", import.meta.url);
const { sheet, foundry } = M.importAny(readFileSync(path, "utf8"));
const p = sheet.props;

console.log("Fiche :", sheet.name, "| initiative", M.initiative(p));
console.log("Compétences :", M.SKILLS.map((s) => `${s.label} ${M.num(p[s.key])}`).join(", "));
console.log("Endurance max", M.enduranceMax(p), "| Assistance max", M.assistanceMax(p));
console.log("Branches :", M.BRANCH_SLOTS.map((k) => p[k]).filter(Boolean).join(", "));
console.log("Symbioses :", M.SYMBIOSES.filter((s) => p[s.name]?.trim()).map((s) => `${p[s.name].trim()} (rang ${M.num(p[s.rank])})`).join(", "));
for (const pw of M.POWERS) {
  if (!p[pw.title]) continue;
  const texts = pw.texts.filter((k) => !M.isBlankHtml(p[k])).length;
  console.log(`Pouvoir ${p[pw.title]} [${M.skillLabel(p[pw.skill])}] ${M.num(p[pw.uses])}/${M.powerUsesMax(p, pw)} — ${texts} texte(s)`);
}
console.log("Apprentissage :", M.skillLabel(p[M.LEARNING.skill]), `${M.num(p[M.LEARNING.xp])}/${M.learningMax(p)}`);
console.log("Inventaire :", sheet.items.map((i) => i.name + (i.value ? ` (${i.value})` : "")).join(", "));

// Vérifications
assert.equal(sheet.name, "Garguelin");
assert.equal(M.num(p.Symbiose), 3);
assert.equal(M.initiative(p), "BASSE");
assert.equal(M.powerUsesMax(p, M.POWERS[0]), 3); // Symbiose = 3
assert.equal(M.learningMax(p), 6); // (Volonté 1 + 1) * 3

// Aller-retour export app → import
const again = M.importAny(JSON.stringify(M.exportSheet(sheet))).sheet;
assert.deepEqual(again.props, sheet.props);

// Export Foundry : modification dans l'app → acteur Foundry → réimport
const edited = structuredClone(sheet);
edited.props.Physique = "4";
edited.props.Stamina1 = true;
edited.props.WoundsText1 = "Coupure au bras";
edited.items.push({ id: "x", name: "Corde", category: "", value: "", description: "" });
const actor = M.toFoundry(edited, foundry);
assert.equal(actor.system.props.Physique, "4");
assert.equal(actor.system.props.Stamina1, true);
assert.deepEqual(actor.system.props.Inventory, foundry.system.props.Inventory); // inventaire Foundry intact
assert.deepEqual(actor.system.body, foundry.system.body); // mise en page CSB intacte
assert.equal(actor.system.template, foundry.system.template);
assert.equal(actor._id, foundry._id);
for (const k of Object.keys(foundry)) assert.ok(k in actor, "clé conservée : " + k);
assert.equal(foundry.system.props.Physique, "1"); // l'original n'est pas modifié
const back = M.importAny(JSON.stringify(actor)).sheet;
assert.equal(back.props.WoundsText1, "Coupure au bras");
assert.ok(back.items.some((i) => i.name === "Corde")); // inventaire de l'app récupéré via flags
console.log("Export Foundry : OK (aller-retour app ⇄ Foundry)");

// Dés : distribution des faces
const counts = { "-1": 0, 0: 0, 1: 0 };
for (let i = 0; i < 30000; i++) counts[M.rollFateDie()]++;
console.log("Distribution 30000 dés :", counts);
for (const c of Object.values(counts)) assert.ok(Math.abs(c - 10000) < 500);
const r = M.makeRoll({ label: "Physique", skill: "Physique", base: 1, mod: 0 });
assert.equal(r.dice.length, 4);
assert.equal(M.rollTotal(r), M.diceSum(r.dice) + 1);

assert.throws(() => M.importAny('{"foo":1}'), /Custom System Builder/);

// Personnage vierge + création guidée
const blank = M.blankActor(foundry);
assert.ok(!JSON.stringify(blank).includes("Garguelin"));
assert.equal(M.num(blank.system.props.Symbiose), 0);
assert.deepEqual(blank.system.body, foundry.system.body);
assert.ok(M.branchOptions(blank.system.props).includes("Acclimaté"));
// Création à 1 Branche
const d1 = M.newCreation();
Object.assign(d1, { name: "Test <Héros>" });
d1.branches[0] = { branch: "Reflet", skills: { Finesse: 2, Savoir: 1, Art: 1, Chance: 1 }, evolve: null };
d1.trees[0] = { name: "Miroir", skill: "Finesse", powers: ["Échange sa place avec son reflet", "Voit à travers les miroirs", "", "", "", ""] };
d1.symbioses = [{ name: "Mousse", rank: 1, text: "" }, { name: "Corvin", rank: 1, text: "" }];
assert.deepEqual(M.creationErrors(d1), []);
assert.equal(M.creationSteps(d1).length, 1 + 3 + 2);
const bad = structuredClone(d1);
bad.branches[0].skills = { Finesse: 2, Art: 2, Chance: 1 };
assert.ok(M.creationErrors(bad).some((e) => /Compétences/.test(e)));
const bad2 = structuredClone(d1);
bad2.trees[0].powers[1] = "";
assert.ok(M.creationErrors(bad2).some((e) => /Miroir.*1 manquant/.test(e)));
const created = M.createActor(blank, d1);
assert.notEqual(created._id, blank._id);
const cs = M.fromCSB(created);
assert.equal(cs.name, "Test <Héros>");
assert.equal(cs.props.Branch1, "Reflet");
assert.equal(cs.props.SymbiosisName1_copy5, "Corvin");
assert.equal(cs.props.Symbiosis2, "1");
assert.equal(cs.props.PowerTitleMinor1, "MIROIR");
assert.equal(M.treePowerCount(cs.props, M.POWERS[0]), 2);
assert.ok(cs.props.PowerSecond1.includes("miroirs"));
assert.equal(cs.props.BrancheLevel, "1");
assert.equal(cs.props.SymbioseLevel, "2");
assert.ok(M.textToHtml("a\nb").includes("<p>b</p>"));

// Création à 4 Branches : 3 Arbres, puis évolution ; Finesse monte → l'Arbre Miroir gagne des pouvoirs
const d4 = M.setBranchCount(structuredClone(d1), 4);
assert.equal(d4.trees.length, 3);
assert.equal(M.creationSteps(d4).length, 1 + 4 * 3 + 2);
d4.branches[1] = { branch: "Flux", skills: { Finesse: 1, Physique: 1, Volonte: 1, Art: 1 }, evolve: null };
d4.branches[2] = { branch: "Hôte", skills: { Finesse: 1, Physique: 1, Symbiose: 1, Duperie: 1 }, evolve: null };
d4.branches[3] = { branch: "Lié", skills: { Symbiose: 1, Physique: 1, Duperie: 1, Savoir: 1 }, evolve: 0 };
const sk4 = M.creationSkills(d4);
assert.equal(sk4.Finesse, 4);
assert.equal(sk4.Physique, 3);
assert.equal(M.creationTreeCount(d4.trees[0], M.creationSkills(d4, 1)), 3); // après Branche 2
d4.trees[0].powers = ["a", "b", "c", "d", "", ""];
d4.trees[1] = { name: "Courant", skill: "Physique", powers: ["x", "y", "z", "", "", ""] };
d4.trees[2] = { name: "Nid", skill: "Duperie", powers: ["n", "o", "", "", "", ""] };
d4.symbiosisLevel = 5;
d4.symbioses = [{ name: "Mousse", rank: 3, text: "Pouvoir de rang 3" }, { name: "Corvin", rank: 2, text: "" }];
assert.deepEqual(M.creationErrors(d4), []);
// Reprendre une Branche déjà choisie = un niveau de plus dans cette Branche
const dupe = structuredClone(d4);
dupe.branches[3].branch = "Flux";
assert.deepEqual(M.creationErrors(dupe), []);
assert.deepEqual(M.branchCounts(dupe.branches.map((x) => x.branch)), [["Reflet", 1], ["Flux", 2], ["Hôte", 1]]);
const noEvolve = structuredClone(d4);
noEvolve.branches[3].evolve = null;
assert.ok(M.creationErrors(noEvolve).some((e) => /faire évoluer/.test(e)));
const c4 = M.fromCSB(M.createActor(blank, d4)).props;
assert.equal(c4.BrancheLevel, "4");
assert.equal(c4.Branch4, "Lié");
assert.equal(c4.SymbioseLevel, "5");
assert.equal(c4.Symbiosis1, "3");
assert.ok(c4.SymbiosisPower1.includes("rang 3"));
assert.equal(c4.PowerTitleMinor1_copy1_copy1, "NID");
assert.equal(M.treePowerCount(c4, M.POWERS[0]), 4);
assert.equal(M.enduranceMax(c4), 4); // Physique 3

// Cases de santé : 3 de base, +1 si > 1, +1 si > 3
assert.deepEqual([0, 1, 2, 3, 4, 6].map((v) => M.enduranceMax({ Physique: String(v) })), [3, 3, 4, 4, 5, 5]);
// Garguelin : Arbre 1 (Symbiose 3) = 3 pouvoirs, Arbre 2 (Duperie 2) = 2 pouvoirs
assert.equal(M.treePowerCount(p, M.POWERS[0]), 3);
assert.equal(M.treePowerCount(p, M.POWERS[1]), 2);
console.log("Création guidée : OK");
console.log("\nOK — tous les tests passent.");
