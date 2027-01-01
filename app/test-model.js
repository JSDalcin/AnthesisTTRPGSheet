// Test du modèle avec Node : node app/test-model.js [chemin.json]
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import * as M from "./model.js";
import * as I from "./systems/index.js";

const S = I.DEFAULT_SYSTEM;

const path = process.argv[2] ?? new URL("../tests/fixtures/anthese-v1.json", import.meta.url);
const { sheet, foundry } = I.importAny(readFileSync(path, "utf8"));
const p = sheet.props;

console.log("Fiche :", sheet.name, "| initiative", S.initiative(p));
console.log("Compétences :", S.SKILLS.map((s) => `${s.label} ${M.num(p[s.key])}`).join(", "));
console.log("Endurance max", S.enduranceMax(p), "| Assistance max", S.assistanceMax(p));
console.log("Branches :", S.BRANCH_SLOTS.map((k) => p[k]).filter(Boolean).join(", "));
console.log("Symbioses :", S.SYMBIOSES.filter((s) => p[s.name]?.trim()).map((s) => `${p[s.name].trim()} (rang ${M.num(p[s.rank])})`).join(", "));
for (const pw of S.POWERS) {
  if (!p[pw.title]) continue;
  const texts = pw.texts.filter((k) => !M.isBlankHtml(p[k])).length;
  console.log(`Pouvoir ${p[pw.title]} [${S.skillLabel(p[pw.skill])}] ${M.num(p[pw.uses])}/${S.powerUsesMax(p, pw)} — ${texts} texte(s)`);
}
console.log("Apprentissage :", S.skillLabel(p[S.LEARNING.skill]), `${M.num(p[S.LEARNING.xp])}/${S.learningMax(p)}`);
console.log("Inventaire :", sheet.items.map((i) => i.name + (i.value ? ` (${i.value})` : "")).join(", "));

// Vérifications
assert.equal(sheet.name, "Personnage de test");
assert.equal(M.num(p.Symbiose), 3);
assert.equal(S.initiative(p), "BASSE");
assert.equal(S.powerUsesMax(p, S.POWERS[0]), 3); // Symbiose = 3
assert.equal(S.learningMax(p), 6); // (Volonté 1 + 1) * 3

// Aller-retour export app → import
const again = I.importAny(JSON.stringify(M.exportSheet(sheet))).sheet;
assert.deepEqual(again.props, sheet.props);
const hostileId = '" onerror="test';
const hostileHistory = [{ id: hostileId, label: "Jet", t: Date.now(), dice: [0, 0, 0, 0], log: [], base: 0, mod: 0 }];
const sanitizedImport = I.importAny(JSON.stringify(M.exportSheet({ ...sheet, id: hostileId, history: hostileHistory }))).sheet;
assert.match(sanitizedImport.id, /^[a-f\d]{16}$/);
assert.match(sanitizedImport.history[0].id, /^[a-f\d]{16}$/);
assert.throws(() => I.importAny(JSON.stringify(M.exportSheet({ ...sheet, system: "future-model" }))), /inconnu/);
console.log("Import : IDs normalisés, modèle inconnu refusé");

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
const back = I.importAny(JSON.stringify(actor)).sheet;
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

assert.throws(() => I.importAny('{"foo":1}'), /Custom System Builder/);

// Personnage vierge + création guidée
const blank = I.makeBlank(foundry);
assert.ok(!JSON.stringify(blank).includes("Personnage de test"));
assert.equal(M.num(blank.system.props.Symbiose), 0);
assert.deepEqual(blank.system.body, foundry.system.body);
assert.ok(S.branchOptions(blank.system.props).includes("Acclimaté"));
// Création à 1 Branche
const d1 = S.newCreation();
Object.assign(d1, { name: "Test <Héros>" });
d1.branches[0] = { branch: "Reflet", skills: { Finesse: 2, Savoir: 1, Art: 1, Chance: 1 }, evolve: null };
d1.trees[0] = { name: "Miroir", skill: "Finesse", powers: ["Échange sa place avec son reflet", "Voit à travers les miroirs", "", "", "", ""] };
d1.symbioses = [{ name: "Mousse", rank: 1, text: "" }, { name: "Corvin", rank: 1, text: "" }];
assert.deepEqual(S.creationErrors(d1), []);
assert.equal(S.creationSteps(d1).length, 1 + 3 + 2);
const bad = structuredClone(d1);
bad.branches[0].skills = { Finesse: 2, Art: 2, Chance: 1 };
assert.ok(S.creationErrors(bad).some((e) => /Compétences/.test(e)));
const bad2 = structuredClone(d1);
bad2.trees[0].powers[1] = "";
assert.ok(S.creationErrors(bad2).some((e) => /Miroir.*1 manquant/.test(e)));
const created = S.createActor(blank, d1);
assert.notEqual(created._id, blank._id);
const cs = M.fromCSB(created, S);
assert.equal(cs.name, "Test <Héros>");
assert.equal(cs.props.Branch1, "Reflet");
assert.equal(cs.props.SymbiosisName1_copy5, "Corvin");
assert.equal(cs.props.Symbiosis2, "1");
assert.equal(cs.props.PowerTitleMinor1, "MIROIR");
assert.equal(S.treePowerCount(cs.props, S.POWERS[0]), 2);
assert.ok(cs.props.PowerSecond1.includes("miroirs"));
assert.equal(cs.props.BrancheLevel, "1");
assert.equal(cs.props.SymbioseLevel, "2");
assert.ok(M.textToHtml("a\nb").includes("<p>b</p>"));

// Création à 4 Branches : 3 Arbres, puis évolution ; Finesse monte → l'Arbre Miroir gagne des pouvoirs
const d4 = S.setBranchCount(structuredClone(d1), 4);
assert.equal(d4.trees.length, 3);
assert.equal(S.creationSteps(d4).length, 1 + 4 * 3 + 2);
d4.branches[1] = { branch: "Flux", skills: { Finesse: 1, Physique: 1, Volonte: 1, Art: 1 }, evolve: null };
d4.branches[2] = { branch: "Hôte", skills: { Finesse: 1, Physique: 1, Symbiose: 1, Duperie: 1 }, evolve: null };
d4.branches[3] = { branch: "Lié", skills: { Symbiose: 1, Physique: 1, Duperie: 1, Savoir: 1 }, evolve: 0 };
const sk4 = S.creationSkills(d4);
assert.equal(sk4.Finesse, 4);
assert.equal(sk4.Physique, 3);
assert.equal(S.creationTreeCount(d4.trees[0], S.creationSkills(d4, 1), 0), 3); // après Branche 2
d4.trees[0].powers = ["a", "b", "c", "d", "", ""];
d4.trees[1] = { name: "Courant", skill: "Physique", powers: ["x", "y", "z", "", "", ""] };
d4.trees[2] = { name: "Nid", skill: "Duperie", powers: ["n", "o", "", "", "", ""] };
d4.symbiosisLevel = 5;
d4.symbioses = [{ name: "Mousse", rank: 3, text: "Pouvoir de rang 3" }, { name: "Corvin", rank: 2, text: "" }];
assert.deepEqual(S.creationErrors(d4), []);
// Reprendre une Branche déjà choisie = un niveau de plus dans cette Branche
const dupe = structuredClone(d4);
dupe.branches[3].branch = "Flux";
assert.deepEqual(S.creationErrors(dupe), []);
assert.deepEqual(M.branchCounts(dupe.branches.map((x) => x.branch)), [["Reflet", 1], ["Flux", 2], ["Hôte", 1]]);
const noEvolve = structuredClone(d4);
noEvolve.branches[3].evolve = null;
assert.ok(S.creationErrors(noEvolve).some((e) => /faire évoluer/.test(e)));
const c4 = M.fromCSB(S.createActor(blank, d4), S).props;
assert.equal(c4.BrancheLevel, "4");
assert.equal(c4.Branch4, "Lié");
assert.equal(c4.SymbioseLevel, "5");
assert.equal(c4.Symbiosis1, "3");
assert.ok(c4.SymbiosisPower1.includes("rang 3"));
assert.equal(c4.PowerTitleMinor1_copy1_copy1, "NID");
assert.equal(S.treePowerCount(c4, S.POWERS[0]), 4);
assert.equal(S.enduranceMax(c4), 4); // Physique 3

// Cases de santé : 3 de base, +1 si > 1, +1 si > 3
assert.deepEqual([0, 1, 2, 3, 4, 6].map((v) => S.enduranceMax({ Physique: String(v) })), [3, 3, 4, 4, 5, 5]);
// Fixture : Arbre 1 (Symbiose 3) = 3 pouvoirs, Arbre 2 (Duperie 2) = 2 pouvoirs
assert.equal(S.treePowerCount(p, S.POWERS[0]), 3);
assert.equal(S.treePowerCount(p, S.POWERS[1]), 2);
console.log("Création guidée : OK");
// Partage par QR code : base45, découpage, réassemblage dans le désordre
const Sh = await import("./share.js");
const bytes = new Uint8Array([0, 1, 255, 254, 128, 7, 42]);
assert.deepEqual(Sh.base45Decode(Sh.base45Encode(bytes)), bytes);
assert.equal(Sh.base45Encode(new TextEncoder().encode("AB")), "BB8"); // exemple de la RFC 9285
assert.throws(() => Sh.base45Decode("A"), /invalide/);
assert.equal(Sh.parseChunk("FR1:ABCD:1:129:x"), null);
assert.equal(Sh.parseChunk("FR1:ABCD:1:999999999999999999999:x"), null);
await assert.rejects(() => Sh.encodeChunks({ p: { x: "x".repeat(Sh.MAX_PAYLOAD_BYTES + 1) } }), /trop volumineuse/);
const mixed = new Sh.ChunkCollector();
mixed.add("FR1:ABCD:1:2:AA");
assert.equal(mixed.add("FR1:ABCD:2:3:BB"), false);
const bombRaw = new TextEncoder().encode(JSON.stringify({ p: { x: "x".repeat(Sh.MAX_PAYLOAD_BYTES + 1) } }));
const bombCompressed = new Uint8Array(await new Response(new Blob([bombRaw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
const bombData = Sh.base45Encode(bombCompressed);
const bombTotal = Math.ceil(bombData.length / Sh.CHUNK_SIZE);
const bomb = new Sh.ChunkCollector();
for (let i = 0; i < bombTotal; i++) bomb.add(`FR1:ABCD:${i + 1}:${bombTotal}:${bombData.slice(i * Sh.CHUNK_SIZE, (i + 1) * Sh.CHUNK_SIZE)}`);
await assert.rejects(() => bomb.payload(), /trop volumineuse/);
const blankQr = JSON.parse(readFileSync(new URL("./templates/anthese-v1.json", import.meta.url), "utf8"));
const chunks = await Sh.encodeChunks(Sh.packSheet(sheet, S, blankQr));
assert.ok(chunks.length >= 2 && chunks.every((c) => /^[0-9A-Z $%*+\-./:]+$/.test(c)), "QR alphanumériques");
const col = new Sh.ChunkCollector();
for (const c of [...chunks].reverse()) col.add(c);
assert.ok(col.complete);
const fromQr = M.fromCSB(Sh.unpackToActor(await col.payload(), blankQr), S);
for (const k of Object.keys(sheet.props)) assert.deepEqual(fromQr.props[k], sheet.props[k], k);
console.log(`Partage QR : OK (${chunks.length} QR codes)`);

// Portrait : vraie image acceptée, texte piégé refusé, conservé par l'export Foundry
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
assert.ok(M.isSafePortrait(png));
assert.ok(!M.isSafePortrait('data:image/png;base64,AAA" onerror="alert(1)'));
assert.ok(!M.isSafePortrait("javascript:alert(1)"));
const withPortrait = { ...sheet, portrait: png };
assert.equal(M.fromCSB(M.toFoundry(withPortrait, foundry), S).portrait, png);
const trapped = M.toFoundry(sheet, foundry);
trapped.flags.ficherpg.portrait = 'x" onerror="alert(1)';
assert.equal(M.fromCSB(trapped, S).portrait, undefined);
assert.equal(I.importAny(JSON.stringify(M.exportSheet({ ...sheet, portrait: "<svg onload=x>" }))).sheet.portrait, undefined);
console.log("Portrait : OK");

// --- Annexes : couleurs, passifs limités, données contrôlées ---
const X = await import("./extras.js");
for (const c of ["#000000", "#ffffff", "#1020c0", "#700000", "#5b82d6", "#808080"]) assert.ok(X.accentContrast(X.accentFrom(c)) >= 5.9 && X.accentContrast(X.accentFrom(c, true), true) >= 5.4, "accent lisible : " + c);
assert.equal(X.dominantColor(Uint8ClampedArray.from([200, 30, 30, 255, 200, 30, 30, 255, 90, 90, 90, 255, 0, 0, 255, 0])), "#c81e1e");
assert.equal(X.dominantColor(Uint8ClampedArray.from([90, 90, 90, 255])), null);
assert.deepEqual(X.passiveLimit(S.PASSIVES.Volonte.low), { max: 1, per: "séance" });
assert.deepEqual(X.passiveLimit(S.PASSIVES.Art.high), { max: 2, per: "séance" });
assert.deepEqual(X.passiveLimit(S.PASSIVES.Savoir.low), { max: 1, per: "arc" });
assert.equal(X.passiveLimit(S.PASSIVES.Finesse.low), null);
const counted = { props: { Art: "2", Savoir: "2", Symbiose: "2", PowerUsesNumber1: "2" }, uses: { Art: 1, Savoir: 1, Symbiose: 2 } };
const sysV2 = I.systemById("anthese-v2");
X.resetUses(sysV2, counted, "scène");
assert.deepEqual(counted.uses, { Art: 1, Savoir: 1 });
X.resetUses(sysV2, counted, "séance");
assert.deepEqual(counted.uses, { Savoir: 1 });
X.resetUses(sysV2, counted, "arc");
assert.deepEqual([counted.uses, counted.props.PowerUsesNumber1], [{}, "2"]); // les pouvoirs ne se rechargent pas ici
assert.deepEqual(["2", "4"].map((v) => X.passiveLimit(sysV2.passive({ Symbiose: v }, "Symbiose").effect)), [{ max: 2, per: "scène" }, { max: 3, per: "scène" }]);
assert.ok(Object.values(sysV2.PASSIVES).every((x) => !/Assistance à|ou Assistance/.test(x.low + x.high)));
assert.equal(X.passiveText("Attire l'attention (1/séance)"), "Attire l'attention");
const extras = { color: "#5b82d6", uses: { Art: 1 }, art: { Biologie1: png }, journal: [{ id: "0123456789abcdef", t: 5, kind: "level", text: "Nœud 2" }] };
const rich = { ...sheet, ...extras };
for (const s of [I.importAny(JSON.stringify(M.exportSheet(rich))).sheet, M.fromCSB(M.toFoundry(rich, foundry), S)])
  for (const k of Object.keys(extras)) assert.deepEqual(s[k], extras[k], "aller-retour : " + k);
const junk = I.importAny(JSON.stringify(M.exportSheet({ ...sheet, color: "red;x:y", uses: { "a b": 1, Art: "2" }, art: { x: "javascript:1" }, journal: [{ text: 3 }] }))).sheet;
assert.ok(M.EXTRA_KEYS.every((k) => junk[k] === undefined), "données annexes invalides écartées");
// Sauvegarde : fiches illisibles écartées, liens conservés
const bk = X.parseBackup(JSON.parse(JSON.stringify(X.buildBackup({ sheets: [rich, { props: null }], foundry: { [rich.id]: foundry, inconnu: foundry }, pinned: [rich.id, "x"], recent: [] }))));
assert.deepEqual([bk.sheets.length, bk.skipped, bk.pinned, Object.keys(bk.foundry)], [1, 1, [rich.id], [rich.id]]);
assert.throws(() => X.parseBackup({ format: "autre" }));
console.log("Annexes : OK");

// --- Modèle V2 : Nœuds, Branches d'Anthèse (seuils décalés), Biologie, évolution unique ---
const V2 = I.systemById("anthese-v2");
assert.equal(V2.id, "anthese-v2");
assert.ok(V2.foundry && V2.slimStore && V2.blankUrl);
const blank2 = V2.generatedBlank();
// Seuils : Branche 1 → pouvoirs à 1..4 ; Branche 2 → 2..5 ; Branche 3 → 3..6
const at = (tree, v) => V2.treePowerCount({ PowerSkill1: "Art", PowerSkill2: "Art", PowerSkill3: "Art", Art: String(v) }, V2.POWERS[tree]);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((v) => at(0, v)), [0, 1, 2, 3, 4, 4, 4]);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((v) => at(1, v)), [0, 0, 1, 2, 3, 4, 4]);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((v) => at(2, v)), [0, 0, 0, 1, 2, 3, 4]);
assert.equal(V2.powerUnlock(V2.POWERS[2], 0), 3);
assert.equal(V2.CREATION.maxBranches, 6);
const e2 = V2.newCreation();
e2.name = "Ronce";
V2.setBranchCount(e2, 9);
assert.equal(e2.branches.length, 6); // 6 Nœuds au maximum
// Pas d'étape « choix de la Branche » : identité + 6 × (compétences, Branche d'Anthèse) + Symbioses + récap
assert.equal(V2.creationSteps(e2).length, 1 + 6 * 2 + 2);
assert.ok(V2.creationSteps(e2).every((st) => st.type !== "branch"));
// V2 : les Symbioses viennent juste après l'identité (leurs points comptent dès le 1er Nœud)
assert.equal(V2.creationSteps(e2)[1].type, "symbioses");
// Symbiose = lien à une Branche d'un autre personnage : +1 dans sa compétence liée au rang 1
e2.symbioses = [
  { name: "Mousse", rank: 1, text: "Elle me prête ses crocs", branch: "Croquemitaine", skill: "Art" },
  { name: "Corvin", rank: 1, text: "", branch: "Ailes du vent", skill: "Finesse" },
];
assert.deepEqual(V2.symbiosisSkills(e2), { Art: 1, Finesse: 1 });
assert.deepEqual(I.DEFAULT_SYSTEM.symbiosisSkills(e2), {}); // V1 : pas de bonus
// 1er Nœud : une à 2 et deux à 1 ; Nœuds suivants : +1 dans 3 compétences
e2.branches[0].skills = { Art: 2, Physique: 1, Finesse: 1 };
e2.branches[1].skills = { Art: 1, Finesse: 1, Duperie: 1 };
e2.branches[2].skills = { Art: 1, Finesse: 1, Symbiose: 1 };
e2.branches[3] = { skills: { Art: 1, Finesse: 1, Symbiose: 1 }, evolve: 0 };
e2.branches[4] = { skills: { Finesse: 1, Symbiose: 1, Volonte: 1 }, evolve: 1 };
e2.branches[5] = { skills: { Physique: 1, Symbiose: 1, Volonte: 1 }, evolve: 2 };
assert.deepEqual(V2.creationSkills(e2, 0), { Art: 3, Finesse: 2, Physique: 1 });
const sk2 = V2.creationSkills(e2);
assert.equal(sk2.Art, 6);
assert.equal(sk2.Finesse, 6);
e2.trees[0] = { name: "Gueule", skill: "Art", powers: ["a", "b", "c", "d"], bio: "Dents acérées", bio2: "Mâchoire double" };
e2.trees[1] = { name: "Ailes", skill: "Finesse", powers: ["e", "f", "g", "h"], bio: "Ailes membraneuses", bio2: "Plumes d'acier" };
e2.trees[2] = { name: "Ronces", skill: "Symbiose", powers: ["i", "j", "", ""], bio: "Peau d'écorce", bio2: "Épines" };
assert.deepEqual(V2.creationErrors(e2), []);
// Au Nœud 2 (Finesse 3 avec la Symbiose), la Branche 2 a deux pouvoirs ; au Nœud 3 (Symbiose 1), la 3e n'en a aucun
assert.equal(V2.creationTreeCount(e2.trees[1], V2.creationSkills(e2, 1), 1), 2);
const old = structuredClone(e2);
old.branches[0].skills = { Art: 2, Physique: 1, Finesse: 1, Savoir: 1 };
old.branches[1].skills = { Art: 1, Finesse: 1, Duperie: 1, Savoir: 1 };
assert.ok(V2.creationErrors(old).some((x) => /2 à 2 et 2 à 1|1 à 2 et 2 à 1/.test(x)));
assert.ok(V2.creationErrors(old).some((x) => /3 compétences différentes/.test(x)));
const noLink = structuredClone(e2);
noLink.symbioses[1].skill = "";
noLink.symbioses[0].branch = " ";
assert.ok(V2.creationErrors(noLink).some((x) => /Corvin : choisis la compétence/.test(x)));
assert.ok(V2.creationErrors(noLink).some((x) => /Mousse : à quelle Branche/.test(x)));
const over = structuredClone(e2);
over.branches[5].skills = { Art: 1, Symbiose: 1, Volonte: 1 }; // Art 7
assert.ok(V2.creationErrors(over).some((x) => /dépasser 6/.test(x)));
assert.equal(V2.creationTreeCount(e2.trees[2], V2.creationSkills(e2, 2), 2), 0);
// Une Branche d'Anthèse n'évolue qu'une fois ; la Biologie est obligatoire
const twice = structuredClone(e2);
twice.branches[4].evolve = 0;
assert.ok(V2.creationErrors(twice).some((x) => /pas encore évolué/.test(x)));
const noBio = structuredClone(e2);
noBio.trees[1].bio2 = "";
assert.ok(V2.creationErrors(noBio).some((x) => x.includes(V2.TERMS.organEvolution)));
const a2 = V2.createActor(blank2, e2);
const s2 = M.fromCSB(a2, V2);
assert.equal(s2.system, "anthese-v2");
const q = s2.props;
assert.equal(q.NoeudLevel, "6");
assert.equal(q.BrancheLevel, undefined);
assert.ok(V2.ASSISTANCE === null && !("Stamina1_copy2" in q) && "Stamina1" in q); // plus de cases d'Assistance
assert.ok(V2.LEARNING === null && !("TeachingSkillChoice" in q) && !("TeachedSkillExpUp" in q)); // plus d'Apprentissage
assert.equal(q.Branch1, undefined);
assert.equal(q.PowerTitleMinor1_copy1, "AILES");
assert.ok(q.Biologie1.includes("Dents") && q.BiologieEvo3.includes("Épines"));
assert.equal(q.Evolution2, true);
assert.equal(V2.treePowerCount(q, V2.POWERS[2]), 2); // Symbiose 4 → pouvoirs 1 et 2
assert.equal(q.PowerFourth1_copy1, "<p>h</p>");
assert.equal(q.Art, "6");
assert.equal(q.SymbiosisBranch1, "CROQUEMITAINE");
assert.equal(q.SymbiosisSkill2, "Finesse");
assert.equal(q.SymbiosisConcept1, ""); // concept fusionné : seulement au rang 3
const r3 = structuredClone(e2);
r3.symbiosisLevel = 4;
r3.symbioses[0].rank = 3;
assert.deepEqual(V2.creationErrors(r3), []);
r3.symbioses[0].own = 0;
r3.symbioses[1].own = 1; // rang 1 : pas de fusion
const q3s = M.fromCSB(V2.createActor(blank2, r3), V2).props;
assert.ok(q3s.SymbiosisConcept1.includes("crocs"));
assert.equal(q3s.SymbiosisOwnBranch1, "GUEULE");
assert.equal(q3s.SymbiosisOwnBranch2, "");
assert.equal(q.SymbiosisPower1, undefined); // plus de pouvoir de Symbiose en V2
assert.ok(!("SymbiosisPower1" in V2.generatedBlank().system.props) && "SymbiosisConcept6" in V2.generatedBlank().system.props);
// Export au format de l'app, réimport, partage QR avec le vierge construit
const back2 = I.importAny(JSON.stringify(M.exportSheet(s2)));
assert.equal(back2.sheet.system, "anthese-v2");
assert.equal(back2.foundry, null);
const ch2 = await Sh.encodeChunks(Sh.packSheet(s2, V2, blank2));
const col2 = new Sh.ChunkCollector();
for (const c of ch2) col2.add(c);
const pay2 = await col2.payload();
assert.equal(pay2.s, "anthese-v2");
const q2 = M.fromCSB(Sh.unpackToActor(pay2, V2.generatedBlank()), I.systemById(pay2.s)).props;
for (const k of Object.keys(q)) assert.deepEqual(q2[k], q[k], k);
// Montée de niveau : tous les Nœuds un par un donnent la même fiche que la création directe au Nœud 6
const text = (h) => String(h ?? "").replace(/<[^>]*>/g, "");
const step1 = structuredClone(e2);
V2.setBranchCount(step1, 1);
const grown = M.fromCSB(V2.createActor(blank2, step1), V2);
for (let b = 1; b < 6; b++) {
  assert.ok(X.canLevelUp(V2, grown.props));
  const d = X.levelDraft(V2, grown, text);
  const before = structuredClone(d);
  assert.ok(X.levelSteps(V2, d).flatMap((st) => X.levelErrors(V2, d, st)).length, "montée vide refusée");
  d.branches[b] = structuredClone(e2.branches[b]);
  const sk = V2.creationSkills(e2, b);
  assert.deepEqual(V2.creationSkills(d, b), sk);
  for (let i = 0; i < d.trees.length; i++) {
    const n = V2.creationTreeCount(e2.trees[i], sk, i);
    Object.assign(d.trees[i], { name: e2.trees[i].name, skill: e2.trees[i].skill, bio: e2.trees[i].bio });
    for (let j = 0; j < n; j++) d.trees[i].powers[j] = e2.trees[i].powers[j];
  }
  if (b >= 3) d.trees[e2.branches[b].evolve].bio2 = e2.trees[e2.branches[b].evolve].bio2;
  assert.deepEqual(X.levelSteps(V2, d).flatMap((st) => X.levelErrors(V2, d, st)), []);
  X.applyLevel(V2, grown, d, before);
}
assert.ok(!X.canLevelUp(V2, grown.props));
for (const k of Object.keys(q)) assert.deepEqual(grown.props[k], q[k], "montée : " + k);
assert.equal(grown.journal.length, 5);
// Point de Symbiose guidé : nouveau lien (+1, pouvoir débloqué), point libre, rang 3, lien manquant
{
  const s = structuredClone(grown);
  const p = s.props;
  const run = (fill) => {
    const d = X.symbiosisDraft(V2, s, text);
    const start = structuredClone(d);
    assert.ok(X.symbiosisSteps(V2, d, start).flatMap((st) => X.symbiosisErrors(V2, d, st)).length, "aucun choix : refusé");
    fill(d);
    const steps = X.symbiosisSteps(V2, d, start);
    assert.deepEqual(steps.flatMap((st) => X.symbiosisErrors(V2, d, st)), []);
    X.applySymbiosis(V2, s, d, start);
    return steps.map((x) => x.type);
  };
  V2.SYMBIOSES.forEach((sy) => { for (const k of Object.values(sy)) p[k] = ""; p[sy.rank] = "0"; });
  const [a, b] = V2.SYMBIOSES;
  p[V2.SYMBIOSIS_LEVEL] = "0";
  const tree = V2.POWERS[0];
  p[tree.skill] = "Art"; p.Art = "1"; p[tree.texts[1]] = "";
  assert.deepEqual(run((d) => { d.pick = 0; Object.assign(d.symbioses[0], { name: "Mousse", branch: "gueule", skill: "Art" }); d.trees[0].powers[1] = "Mordre"; }), ["sympick", "symlink", "sympowers", "symrecap"]);
  assert.deepEqual([p.SymbioseLevel, p[a.rank], p[a.name], p[a.branch], p[a.skill], p.Art], ["1", "1", "Mousse", "GUEULE", "Art", "2"]);
  assert.ok(p[tree.texts[1]].includes("Mordre"));
  assert.ok(s.journal[0].text.startsWith("Symbiose 1. Mousse : rang 1. +1 en Art. Passif éveillé"), s.journal[0].text);
  p.SymbioseLevel = "3"; // deux points gagnés d'avance
  assert.equal(X.symFree(V2, p), 2);
  assert.deepEqual(run((d) => (d.pick = 0)), ["sympick", "symrecap"]);
  assert.deepEqual([p.SymbioseLevel, p[a.rank], p.Art], ["3", "2", "2"], "point libre placé, pas de second +1");
  assert.deepEqual(run((d) => { d.pick = 0; Object.assign(d.symbioses[0], { own: 0, text: "Gueule de mousse" }); }), ["sympick", "symfusion", "symrecap"]);
  assert.deepEqual([p[a.rank], p[a.own]], ["3", p[tree.title]]);
  assert.ok(p[a.concept].includes("Gueule de mousse"));
  // Fiche convertie : rang 1 sans Branche liée. Facultatif ; renseigné, le +1 est enfin donné
  p[b.name] = "Écorce"; p[b.rank] = "1"; p.SymbioseLevel = "4"; p.Chance = "0";
  const copy = structuredClone(s);
  assert.deepEqual(run((d) => (d.pick = 1)), ["sympick", "symlink", "symrecap"]);
  assert.deepEqual([p.SymbioseLevel, p.Chance], ["5", "0"]);
  Object.assign(s, copy);
  const d = X.symbiosisDraft(V2, s, text), start = structuredClone(d);
  d.pick = 1; d.symbioses[1].skill = "Chance";
  X.applySymbiosis(V2, s, d, start);
  assert.equal(s.props.Chance, "1");
  d.skills.Chance = 6;
  assert.ok(X.symbiosisErrors(V2, d, { type: "symlink" }).length, "compétence déjà au maximum : refusé");
  for (const sy of V2.SYMBIOSES) s.props[sy.rank] = "3";
  s.props.SymbioseLevel = "18";
  assert.ok(!X.canSymbiosisUp(V2, s.props));
}
// Symbioses : lien trouvé par prénom, personnage absent gardé à part
const g = X.symbiosisGraph([s2, { ...structuredClone(s2), id: "b", name: "Mousse des Marais", props: {} }]);
assert.deepEqual(g.edges.map((x) => [x.to === "b", x.rank]), [[true, 1], [false, 1]]);
assert.equal(g.nodes.filter((n) => !n.sheet).length, 1);
// Carte partagée : seulement les personnages choisis, sans valeurs ni textes
{
  const a = structuredClone(s2), b = { ...structuredClone(s2), id: "b", sourceId: "AAAAAAAAAAAAAAAA", name: "Mousse des Marais", props: { CampaignNotes: "secret" } };
  const keys = X.symbiosisGraph([a, b]).nodes.map((n) => (n.sheet ? X.shareKey(n.sheet) : n.id));
  const all = X.cleanShare({ on: true, shown: keys });
  const full = X.sharedMap([a, b], all);
  assert.ok(full.edges.length >= 2 && full.edges.every((e) => e.rank >= 0 && !("branch" in e) && !("text" in e)));
  const few = X.sharedMap([a, b], X.cleanShare({ shown: [X.shareKey(a)], ranks: false, portraits: false }));
  assert.ok(few.nodes.length === 1 && !few.edges.some((e) => e.to !== X.shareKey(a)) && !JSON.stringify(few).includes("Mousse"), "nom d'un personnage caché");
  assert.ok(!JSON.stringify(full).includes("secret"));
  // Chez le joueur de b : sa fiche complète, et a par l'extrait seulement
  const g2 = X.graphWithShared([b], full);
  assert.equal(g2.nodes.find((n) => n.name === a.name).sheet.shared, true);
  assert.ok(g2.edges.some((e) => e.to === "b"));
  assert.deepEqual(X.graphWithShared([], null), { nodes: [], edges: [] });
  assert.deepEqual(X.cleanShare("x").shown, []);
}
// Chronique : montées relues dans le journal, le reste à part
{
  const s = structuredClone(s2);
  const [t1, t2, t3] = V2.POWERS.map((tr) => s.props[tr.title]);
  const own = s.props[V2.SYMBIOSES[0].name];
  s.journal = [
    { id: "4", t: 4, kind: "level", text: `Symbiose 3. ${own} : rang 3. Fusion de ${t1} et AILES.` },
    { id: "3", t: 3, kind: "level", text: `Nœud 4. +1 en Art, Finesse, Symbiose. Évolution de ${t1}.` },
    { id: "1", t: 1, kind: "level", text: `Nœud 2. +1 en Art. Éclosion de ${t2}. Passif éveillé : Inspirer le groupe.` },
    { id: "2", t: 2, kind: "note", text: "Nœud 7. Une note qui ressemble à une montée." },
  ];
  const c = X.chronicle(V2, s);
  assert.deepEqual(c.entries.map((e) => [e.type, e.tree ?? null, e.name ?? null]), [["node", 1, t2], ["note", null, null], ["evolution", 0, t1], ["fusion", null, own]]);
  assert.ok(!c.past.some((e) => e.name === own) && c.past.some((e) => e.type === "node" && e.tree === 0));
  assert.ok(t3 === undefined || !t3 || c.past.some((e) => e.tree === 2));
  const trees = V2.POWERS.filter((tr) => s.props[tr.title]).length;
  assert.equal(new Set([...c.past, ...c.entries].filter((e) => e.type === "node" && e.tree != null).map((e) => e.tree)).size, trees);
  assert.ok(c.past.concat(c.entries).every((e) => e.type && Array.isArray(e.lines)));
}
// Carte : filtres, personnage au centre, bulles jamais superposées
{
  const nodes = [..."abcdefghijkl"].map((id) => ({ id, name: id, sheet: {} }));
  const edges = ["ab1", "ba2", "bc3", "cd1", "ae1", "fg2", "hg1", "ha1", "ia1"].map((x) => ({ from: x[0], to: x[1], rank: Number(x[2]) }));
  const ids = (o) => X.symbiosisView({ nodes, edges }, o).nodes.map((n) => n.id).join("");
  assert.equal(ids({}), "abcdefghi");
  assert.equal(X.symbiosisView({ nodes, edges }).alone.map((n) => n.id).join(""), "jkl");
  assert.equal(ids({ focus: "b" }), "abc");
  assert.equal(ids({ focus: "b", depth: 2 }), "abcdehi");
  assert.equal(ids({ focus: "b", depth: 99 }), "abcdefghi");
  assert.equal(ids({ rank: 3 }), "bc");
  assert.equal(ids({ focus: "j" }), "j");
  for (const focus of [null, "a", "d"]) for (const aspect of [0.8, 1.5]) {
    const v = X.symbiosisView({ nodes, edges }, { focus, depth: 99 });
    const pos = X.symbiosisLayout(v.nodes, v.edges, { focus, aspect });
    assert.equal(pos.size, v.nodes.length);
    const at = [...pos.values()];
    at.forEach((p, i) => at.slice(i + 1).forEach((q) => assert.ok(Math.abs(p[0] - q[0]) > X.MAP_CELL[0] - 2 || Math.abs(p[1] - q[1]) > X.MAP_CELL[1] - 2, `bulles superposées ${focus} ${aspect}`)));
    if (focus) assert.deepEqual(pos.get(focus), [0, 0]);
  }
}
console.log("Montée de Nœud et Symbioses : OK");
// V1 inchangée : toujours son vocabulaire et sa liste de Branches
assert.equal(S.TERMS.tree, "Arbre");
assert.ok(S.branchOptions({}).includes("Outilleur"));
console.log(`Modèle V2 : OK (${ch2.length} QR code(s) pour une fiche au Nœud 6)`);

// --- Assistant IA : demandes et lecture des réponses (sans réseau) ---
const AI = await import("./ai.js");
const reqB = AI.buildRequest("branch", { S: V2, d: e2, b: 0, i: 0 });
assert.equal(reqB.model, "claude-opus-5-6");
assert.equal(reqB.fallbacks, "default");
assert.ok(reqB.system.includes("CROQUEMITAINE") && reqB.system.includes("ère de la Symbiose"));
const userB = reqB.messages[0].content;
assert.ok(userB.includes("Ronce") && userB.includes("Art 3") && userB.includes("Biologie") && userB.includes("liée à la Branche CROQUEMITAINE"), "contexte du personnage");
const schemaB = reqB.output_config.format.schema.properties.proposals.items;
assert.deepEqual(schemaB.required, ["name", "concept", "skill", "biology", "powers"]);
assert.equal(schemaB.additionalProperties, false);
assert.ok(!("biology" in AI.buildRequest("branch", { S, d: d4, b: 0, i: 0 }).output_config.format.schema.properties.proposals.items.properties), "V1 : pas de Biologie");
assert.ok(AI.buildRequest("rephrase", { S: V2, d: e2, b: 5, i: 1 }).messages[0].content.includes("0 : e"));
for (const k of Object.keys(AI.KINDS)) AI.buildRequest(k, { S: V2, d: e2, b: 5, i: 2 });
const reply = (obj, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(obj) }] });
const props = AI.parseReply("branch", reply({ proposals: [{ name: " GUEULE ", concept: "c", skill: "Art", biology: "<b>dents</b>", powers: ["a", "", 3] }, { name: "" }] }));
assert.deepEqual(props, [{ name: "GUEULE", concept: "c", skill: "Art", biology: "<b>dents</b>", powers: ["a"] }]);
assert.deepEqual(AI.parseReply("rephrase", reply({ items: [{ index: 1, text: "x" }, { index: "2", text: "y" }] })), [{ index: 1, text: "x" }]);
assert.throws(() => AI.parseReply("look", reply({}, "refusal")), /refusé/);
assert.throws(() => AI.parseReply("look", { stop_reason: "end_turn", content: [{ type: "text", text: "{coupé" }] }), /illisible/);
console.log("Assistant IA : OK (demandes et réponses)");

// --- Nef : slots, vitesse, partage ---
const NEF = I.SHIP_SYSTEM;
assert.equal(NEF.kind, "ship");
assert.ok(!I.CHARACTER_SYSTEMS.includes(NEF));
const nb = NEF.generatedBlank();
const ship = M.fromCSB({ ...structuredClone(nb), name: "L'Albatros", _id: M.foundryId() }, NEF);
assert.equal(ship.system, "nef-v1");
const q3 = ship.props;
assert.equal(NEF.capacity(q3), 6);
q3.CoqueSlots = "5";
q3.Voilures = [{ ...NEF.newSail(), nom: "Grand-voile", slots: "2", vitesse: "3" }, { ...NEF.newSail(), slots: "0", vitesse: "1" }];
q3.Arsenal = [NEF.newArsenal("Faune"), { ...NEF.newArsenal("Flore"), nom: "Lierre-grappin", slots: "2", pouvoir: "Agrippe une coque ennemie" }];
assert.equal(NEF.sailSlots(q3), 3); // une voile prend au moins 1 slot
assert.equal(NEF.arsenalSlots(q3), 3);
assert.equal(NEF.slotsFree(q3), -1); // surcharge
assert.equal(NEF.speed(q3), 4);
const cells = NEF.slotCells(q3);
assert.deepEqual(cells.map((c) => c.kind), ["sail", "sail", "sail", "fauna", "flora", "flora"]);
assert.deepEqual(cells.map((c) => c.over), [false, false, false, false, false, true]);
q3.CoqueSlots = "8";
assert.equal(NEF.slotCells(q3).filter((c) => c.kind === "free").length, 2);
assert.equal(NEF.cardInfo(q3), "6/8 slots · Vitesse 4");
// Fiche reçue incomplète ou bizarre : pas de plantage
assert.equal(NEF.slotsUsed({ Voilures: "x", Arsenal: [null, 3] }), 0);
assert.deepEqual(NEF.navPowers({ NavPouvoirs: ["a", 2] }), ["a", ""]);
// Export au format de l'app et QR
assert.equal(I.importAny(JSON.stringify(M.exportSheet(ship))).sheet.system, "nef-v1");
const chS = await Sh.encodeChunks(Sh.packSheet(ship, NEF, nb));
const colS = new Sh.ChunkCollector();
for (const c of chS) colS.add(c);
const payS = await colS.payload();
const shipBack = M.fromCSB(Sh.unpackToActor(payS, NEF.generatedBlank()), I.systemById(payS.s));
assert.equal(shipBack.name, "L'Albatros");
assert.deepEqual(shipBack.props, ship.props);
console.log(`Nef : OK (${chS.length} QR code(s))`);

// --- Lien avec Foundry : modèle CSB V2, nettoyage, fusion, conversion ---
const F = await import("./foundry.js");
const V1S = I.systemById("anthese-v1");
const v2Blank = JSON.parse(readFileSync(new URL("templates/anthese-v2.json", import.meta.url), "utf8"));
assert.equal(I.detectSystem(v2Blank).id, "anthese-v2");
// Chaque champ de l'app a son composant dans le modèle, et une seule fois : CSB efface les valeurs sans composant
const inTpl = [];
const walkTpl = (c) => {
  if (!c || typeof c !== "object") return;
  if (Array.isArray(c)) return c.forEach(walkTpl);
  if (c.type === "radioButton") inTpl.includes(c.group) || inTpl.push(c.group);
  else if (c.key) inTpl.push(c.key);
  walkTpl(c.contents);
};
walkTpl([v2Blank.system.header, v2Blank.system.body]);
assert.equal(new Set(inTpl).size, inTpl.length);
for (const k of Object.keys(F.fieldTypes(V2))) assert.ok(inTpl.includes(k) && k in v2Blank.system.props, "champ absent du modèle : " + k);
for (const k of ["BrancheLevel", "Branch1", "TeachingSkillChoice", "Stamina1_copy2", "PowerFifth1", "SymbiosisPower1"]) assert.ok(!inTpl.includes(k), k);
// Export Foundry d'une fiche V2 née dans l'app, avec ou sans acteur gardé (sans sa mise en page)
const noHtml = (h) => h.replace(/<(?!\/?p>)[^>]*>/g, "");
const born = { ...structuredClone(s2), sourceId: M.foundryId() };
const full = M.toFoundry(born, F.fullActor(V2, null, v2Blank, born));
assert.deepEqual([full._id, full.system.template, full.system.props.Art], [born.sourceId, "AntheseV2Modele1", "6"]);
assert.deepEqual(M.toFoundry(born, F.fullActor(V2, F.slimActor(V2, full), v2Blank, born)).system.body, v2Blank.system.body);
assert.ok(!("body" in F.slimActor(V2, full).system) && F.slimActor(V1S, foundry) === foundry);
for (const k of Object.keys(F.fieldTypes(V2))) assert.deepEqual(I.importAny(JSON.stringify(full)).sheet.props[k], born.props[k], k);
// Valeurs reçues : champs inconnus refusés, nombres bornés, ni balise ni formule CSB
assert.deepEqual(
  F.cleanProps(V2, { Art: "99", Chance: -3, Stamina1: "true", PowerSkill1: "${game.user}$", PowerSkill2: "Art", PowerTitleMinor1: "<img src=x>A${1}$", Inventory: {}, constructor: "x", __proto__x: 1, Biologie1: "<p>%{alert(1)}%</p><script>x</script>" }, noHtml),
  { Art: "6", Chance: "0", Stamina1: true, PowerSkill1: "", PowerSkill2: "Art", PowerTitleMinor1: "img src=xA$\u200b{1}$", Biologie1: "<p>%\u200b{alert(1)}%</p>x" }
);
// Différences et fusion : chacun garde ce que l'autre n'a pas touché
const base0 = F.snapshot({ ...born, items: [{ id: "a", name: "Corde" }, { id: "b", name: "Lampe" }], uses: { Art: 1, Savoir: 1 } });
const mine0 = structuredClone(base0), theirs0 = structuredClone(base0);
assert.equal(F.diff(V2, base0, mine0), null);
mine0.props.Chance = "4"; mine0.props.Art = "5"; mine0.items = [{ id: "b", name: "Lampe" }, { id: "c", name: "Plume" }]; mine0.uses = { Savoir: 1 }; mine0.journal = [{ id: "j1", t: 2, text: "app" }];
theirs0.props.Savoir = "3"; theirs0.props.Art = "4"; theirs0.items[1].name = "Lanterne"; theirs0.items.push({ id: "d", name: "Clé" }); theirs0.uses.Chance = 1; theirs0.journal = [{ id: "j2", t: 3, text: "foundry" }];
const fused = F.merge(V2, base0, mine0, theirs0);
assert.deepEqual([fused.props.Chance, fused.props.Savoir, fused.props.Art], ["4", "3", "5"]);
assert.deepEqual(fused.items.map((x) => x.name), ["Lanterne", "Clé", "Plume"]);
assert.deepEqual(fused.uses, { Savoir: 1, Chance: 1 });
assert.deepEqual(fused.journal.map((x) => x.id), ["j2", "j1"]);
// Changements appliqués à un acteur : objet Foundry modifié sur place, objet de l'app gardé dans les flags
const host = { ...structuredClone(full), items: [{ _id: "b", name: "Lampe", system: { props: {} } }], flags: { ficherpg: { uses: { Art: 1 } } } };
const ch = F.actorChanges(V2, host, { props: { Art: "3" }, items: [{ id: "b", name: "Lanterne" }, { id: "c", name: "Plume" }], uses: {}, color: null }, noHtml);
assert.deepEqual([ch.update.system.props, ch.items.map((x) => [x._id, x.name]), ch.update.flags.ficherpg.items.map((x) => x.id), ch.update.flags.ficherpg.uses, ch.update.flags.ficherpg.color], [{ Art: "3" }, [["b", "Lanterne"]], ["c"], { Art: 0 }, null]);
assert.deepEqual(F.actorForApp(V2, { ...host, flags: ch.update.flags }).flags.ficherpg.items.map((x) => x.id), ["b", "c"]);
// Conversion V1 → V2 : rien ne se perd, l'original ne bouge pas
const old1 = structuredClone(sheet);
Object.assign(old1.props, { BrancheLevel: "7", Branch1: "Reflet", Branch2: "Reflet", Branch3: "Flux", PowerFifth1: "<p>Cinquième</p>", Symbiosis1: "3", SymbiosisPower1: "<p>Lien</p>", PowerSkill1: "Art", Art: "2", PowerUsesNumber1: "5", ApperanceImage: "assets/portrait.webp" });
const second = V2.POWERS[1]; // ses pouvoirs se débloquent un niveau plus tard qu'en V1
Object.assign(old1.props, { [second.title]: "HONTEUX", [second.skill]: "Duperie", Duperie: "2", [second.texts[0]]: "<p>a</p>", [second.texts[1]]: "<p>b</p>", [second.texts[2]]: "" });
const frozen = JSON.stringify(old1);
const conv = F.convertToV2(old1, V1S, V2);
assert.equal(JSON.stringify(old1), frozen);
assert.ok(conv.system === "anthese-v2" && conv.id !== old1.id && conv.sourceId !== old1.sourceId);
assert.deepEqual([conv.props.NoeudLevel, conv.props.SymbiosisConcept1, conv.props.PowerUsesNumber1, conv.props.Physique], ["6", "<p>Lien</p>", "2", old1.props.Physique]);
assert.equal(conv.props.ApperanceImage, "assets/portrait.webp");
assert.deepEqual(F.hiddenPowers(V2, conv.props).filter((h) => h.tree === "HONTEUX"), [{ tree: "HONTEUX", skill: "Duperie", level: 2, needs: [3] }]);
assert.equal(conv.props[second.texts[1]], "<p>b</p>"); // caché, pas perdu
for (const x of ["Reflet ×2, Flux", "Cinquième", "Niveau de Branche : 7"]) assert.ok(conv.props.CampaignNotes.includes(x), x);
// Nef : mêmes champs dans le modèle CSB, listes ⇄ tableaux dynamiques sans perte
{
  const tpl = JSON.parse(readFileSync(new URL("templates/nef-v1.json", import.meta.url), "utf8"));
  assert.equal(I.detectSystem(tpl).id, "nef-v1");
  const found = {};
  const walk = (c) => (Array.isArray(c) ? c.forEach(walk) : c && typeof c === "object" && ((found[c.key] = c), walk(c.contents)));
  walk([tpl.system.header, tpl.system.body]);
  for (const [k, f] of Object.entries(NEF.FIELDS)) {
    assert.ok(found[k], "champ absent du modèle de nef : " + k);
    if (f.columns || f.column) assert.deepEqual(found[k].rowLayout.map((c) => c.key).sort(), (f.column ? [f.column] : Object.keys(f.columns)).sort());
  }
  const s = structuredClone(ship);
  s.props.NavPouvoirs = ["Sentir le vent", ""];
  const actor = M.toFoundry(s, tpl, NEF);
  assert.equal(actor.system.props.Voilures[0].nom, "Grand-voile");
  const back = I.importAny(JSON.stringify(actor)).sheet;
  assert.equal(back.system, "nef-v1");
  assert.equal(F.diff(NEF, F.snapshot({ ...s, name: back.name }), F.snapshot(back)), null);
  // Ligne supprimée dans CSB, ancienne fiche avec des identifiants de ligne
  assert.equal(NEF.propsFromActor({ Voilures: { 1: { nom: "b" }, 0: { nom: "a", $deleted: true } } }).Voilures.map((x) => x.nom).join(), "b");
  assert.ok(!("id" in NEF.propsFromActor({ Arsenal: [{ id: "x", nom: "n", type: "<b>" }] }).Arsenal[0]));
  const { update } = F.actorChanges(NEF, actor, { props: { Voilures: [{ nom: "<i>x${1}$", slots: "0", vitesse: "99", pirate: 1 }] } }, (h) => h);
  assert.deepEqual(update.system.props.Voilures, { 0: { $deleted: false, nom: "ix$\u200b{1}$", slots: "1", vitesse: "20", description: "" } });
}
console.log("Lien Foundry : OK (modèle, nettoyage, fusion, conversion)");

// Synchroniser deux coffres : le plan, sans rien modifier
{
  const fiche = (id, actorId, patch = {}) => ({ ...structuredClone(mine0), system: "anthese-v2", id, sourceId: actorId, name: id, ...patch });
  const props = (s, p) => ({ ...s, props: { ...s.props, ...p } });
  const bases = { egale: fiche("egale", "A1"), maj: fiche("maj", "A2"), heurt: fiche("heurt", "A3"), partie: fiche("partie", "A9") };
  const local = [
    bases.egale, props(bases.maj, { Art: "4" }), props(bases.heurt, { Savoir: "5" }), bases.partie,
    fiche("neuve", null), { ...fiche("ancienne", "A4"), system: "anthese-v1" }, fiche("demandee", "A8"),
  ];
  const remote = [
    fiche("egale", "A1"), props(bases.maj, { Chance: "6" }), props(bases.heurt, { Savoir: "1" }), fiche("convertie", "A4"), fiche("inconnue", "A5"),
  ].map((sheet) => ({ actorId: sheet.sourceId, sheet }));
  const before = JSON.stringify(local);
  const plan = (o) => F.syncPlan(local, remote, (id) => (bases[id] ? F.snapshot(bases[id]) : null), I.systemOf, o);
  const rows = Object.fromEntries(plan({ asked: ["A8"] }).map((r) => [r.name, r]));
  assert.deepEqual(Object.values(rows).map((r) => r.kind), ["same", "update", "conflict", "replace", "add", "offer", "offer", "offer"]);
  assert.equal(rows.maj.from, "both");
  assert.deepEqual([rows.heurt.fields, rows.heurt.choice], [["Savoir"], "skip"]);
  assert.deepEqual([rows.convertie.id, rows.convertie.old, rows.convertie.on], ["ancienne", "V1", true]);
  assert.deepEqual([rows.neuve.on, rows.partie.on, rows.partie.gone, rows.demandee.on, rows.demandee.asked], [true, false, true, false, true]);
  assert.equal(plan({ gm: true }).find((r) => r.kind === "add").on, false, "MJ : rien d'ajouté sans le choisir");
  assert.equal(JSON.stringify(local), before, "le plan ne modifie rien");
}

console.log("\nOK — tous les tests passent.");
