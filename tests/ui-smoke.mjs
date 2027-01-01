// Test de fumée de l'interface dans un DOM simulé (linkedom). Usage : node ui-smoke.mjs <dossier app>
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const APP = process.argv[2];
const FICHE = process.argv[3];
const window = new Window();
window.document.write(readFileSync(join(APP, "index.html"), "utf8"));
const { document } = window;

const store = new Map();
const errors = [];
Object.assign(globalThis, {
  window, document,
  Node: window.Node, MutationObserver: window.MutationObserver, getComputedStyle: window.getComputedStyle.bind(window), Event: window.Event, HTMLElement: window.HTMLElement,
  // Un vrai navigateur ajoute <html><body> autour d'un fragment ; linkedom non
  DOMParser: class { parseFromString(html, type) { return new window.DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, type); } },
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  history: { pushState() {}, replaceState() {}, back() { window.dispatchEvent(new window.Event("popstate")); } },
  location: { protocol: "file:", origin: "null" },
  scrollTo() {}, confirm: () => true, alert() {}, prompt: () => "L'Albatros",
  fetch: async (u) => ({ ok: true, status: 200, json: async () => JSON.parse(readFileSync(join(APP, String(u)), "utf8")) }),
  File: class { constructor(parts, name) { this.parts = parts; this.name = name; } },
  URL: Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL() {} }),
});
Object.defineProperty(globalThis, "navigator", { value: { vibrate() {} }, configurable: true });
window.addEventListener = window.addEventListener.bind(window);
process.on("unhandledRejection", (e) => errors.push("rejet : " + (e?.stack || e)));

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const app = () => $("#app");
function click(sel) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (!el) throw new Error("élément introuvable : " + sel);
  el.dispatchEvent(new window.Event("click", { bubbles: true }));
}
function type(sel, value, ev = "input") {
  const el = $(sel);
  if (!el) throw new Error("champ introuvable : " + sel);
  // Certains DOM de test rendent la valeur d'un <select> en lecture seule.
  if (el.tagName === "SELECT") Object.defineProperty(el, "value", { value, configurable: true });
  else el.value = value;
  el.dispatchEvent(new window.Event(ev, { bubbles: true }));
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const must = (cond, msg) => { if (!cond) errors.push("ÉCHEC : " + msg); else console.log("✓", msg); };

if (process.env.AI) store.set("ficherpg.ai.key", "sk-test");
await import(pathToFileURL(join(APP, "app.js")).href);
must(app().innerHTML.includes("Coffre de fiches"), "coffre affiché");

// Import du personnage fictif par « Coller du JSON »
click('[data-act="paste"]');
type("#paste-text", readFileSync(FICHE, "utf8"));
click('[data-act="paste-ok"]');
must(app().innerHTML.includes("Personnage de test"), "personnage de test importé");
click('[data-act="sheet-menu"]');
must(app().innerHTML.includes("Exporter (Foundry)"), "export Foundry disponible");
click('[data-act="menu-close"]');
// Suppression puis annulation : la fiche, son épingle et son acteur Foundry reviennent
const keysBefore = [...store.keys()].filter((k) => k.startsWith("ficherpg.foundry.")).join();
click('[data-act="sheet-menu"]');
click('[data-act="delete"]');
must($$(".sheet-card").length === 0 && $("#toast button"), "suppression : « Annuler » proposé");
$("#toast button").click();
must($$(".sheet-card").length === 1 && [...store.keys()].filter((k) => k.startsWith("ficherpg.foundry.")).join() === keysBefore, "suppression annulée");
click('[data-act="pin"]');
must($('[data-act="pin"]').getAttribute("aria-pressed") === "true", "fiche épinglée");
click('[data-act="collection-filter"][data-v="pinned"]');
must($$(".sheet-card").length === 1, "filtre Épinglées");
type("#sheet-search", "aucun résultat");
must($$(".sheet-card").length === 0, "recherche du coffre filtre les fiches");
const searchField = $("#sheet-search");
type("#sheet-search", "PÉRSONNAGE de");
must($$(".sheet-card").length === 1, "recherche sans tenir compte de la casse ni des accents");
must($("#sheet-search") === searchField, "champ de recherche conservé pendant la frappe");
type("#sheet-search", "");
must($$(".sheet-card").length === 1, "recherche effaçable");
click('[data-act="collection-filter"][data-v="all"]');

click('[data-act="open"]');
must($$(".tabbar button").length === 6 && !$('[data-tab="organs"]'), "V1 : navigation inchangée, sans onglet Organe");
for (const tab of ["skills", "health", "powers", "growth", "perso", "history"]) {
  click(`[data-act="tab"][data-tab="${tab}"]`);
  must(app().querySelector("main.content")?.innerHTML.length > 50, `onglet ${tab} rendu`);
  click('[data-act="edit"]');
  must(app().querySelector("main.content")?.innerHTML.length > 50, `onglet ${tab} en mode édition`);
  click('[data-act="edit"]');
}
click('[data-act="tab"][data-tab="skills"]');
must(app().innerHTML.includes("Apprentissage"), "V1 : Apprentissage conservé");
must($$(".skill").length === 13, "13 compétences");
must(app().innerHTML.includes("Veiller sur la communauté"), "passif Symbiose (3) affiché");
must(!app().innerHTML.includes("Encaisser sans broncher"), "passif Physique (1) masqué");
click('[data-act="roll"][data-skill="Symbiose"]');
must($$(".roll-panel .die").length === 4, "jet : 4 dés");
click('.roll-panel [data-act="die"]');
click('[data-act="die-set"][data-v="1"]');
must(app().innerHTML.includes("pot commun"), "échange avec le pot commun noté");
click('[data-act="close-roll"]');
click('[data-act="tab"][data-tab="health"]');
must($$('.box:not(.locked)').length === 3 + 4, "santé : 3 Endurance (Physique 1) + 4 Assistance (Symbiose 3)");
click('[data-act="tab"][data-tab="powers"]');
must($$(".power-list li").length === 3 + 2, "Arbres : 3 + 2 pouvoirs");
click('[data-act="back"]');
must(app().innerHTML.includes("Coffre de fiches"), "retour au coffre");
click('[data-act="collection-filter"][data-v="recent"]');
must($$(".sheet-card").length === 1, "fiche ouverte présente dans Récentes");
click('[data-act="collection-filter"][data-v="all"]');

// Création guidée à 2 Branches
click('[data-act="wiz-start"]');
await tick(); await tick();
must(app().innerHTML.includes("Identité"), "formulaire ouvert");
type('[data-wiz="name"]', "Testeur");
click('[data-act="wiz-count"][data-d="1"]');
click('[data-act="wiz-next"]');
click('[data-act="wiz-branch"][data-v="Reflet"]');
click('[data-act="wiz-next"]');
const cycle = (k, n) => { for (let i = 0; i < n; i++) click(`[data-act="wiz-skill"][data-k="${k}"]`); };
cycle("Finesse", 2); cycle("Savoir", 1); cycle("Art", 1); cycle("Chance", 1);
click('[data-act="wiz-next"]');
type('[data-wiz="trees.0.name"]', "Miroir");
type('[data-wiz="trees.0.skill"]', "Finesse");
type('[data-wiz="trees.0.powers.0"]', "Échange avec son reflet");
type('[data-wiz="trees.0.powers.1"]', "Voit à travers les miroirs");
click('[data-act="wiz-next"]');
click('[data-act="wiz-branch"][data-v="Reflet"]'); // même Branche reprise
must(app().innerHTML.includes("niv. 1 → 2"), "Branche reprise : niveau affiché");
click('[data-act="wiz-next"]');
for (const k of ["Finesse", "Physique", "Volonte", "Duperie"]) click(`[data-act="wiz-skill"][data-k="${k}"]`);
click('[data-act="wiz-next"]');
must($$('[data-wiz^="trees.0.powers"]').length === 1, "Arbre 1 : nouveau pouvoir (Finesse 3) demandé");
type('[data-wiz="trees.0.powers.2"]', "Se cache dans un reflet");
type('[data-wiz="trees.1.name"]', "Rage");
type('[data-wiz="trees.1.skill"]', "Physique");
type('[data-wiz="trees.1.powers.0"]', "Frappe en hurlant");
click('[data-act="wiz-next"]');
type('[data-wiz="symbioses.0.name"]', "Mousse");
type('[data-wiz="symbioses.1.name"]', "Corvin");
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("Récapitulatif"), "récapitulatif atteint");
must(!$('[data-act="wiz-create"]').hasAttribute("disabled"), "création possible");
click('[data-act="wiz-create"]');
must(app().innerHTML.includes("Testeur"), "fiche créée et ouverte");
click('[data-act="tab"][data-tab="powers"]');
must(app().innerHTML.includes("MIROIR") && app().innerHTML.includes("RAGE"), "2 Arbres sur la fiche");

click('[data-act="tab"][data-tab="perso"]');
must(app().innerHTML.includes("Choisir une image") && !!$(".portrait.empty"), "emplacement du portrait (sans image)");

// Partage QR depuis le coffre
click('[data-act="back"]');
const qrCard = $$(".sheet-card").find((card) => card.textContent.includes("Personnage de test"));
if (!qrCard) throw new Error("fiche de test absente du coffre");
click(qrCard.querySelector('[data-act="sheet-menu"]'));
click('[data-act="qr-show"]');
for (let i = 0; i < 20 && !$(".qr-svg"); i++) await new Promise((r) => setTimeout(r, 20));
must(!!$(".qr-svg"), "QR code affiché");
must($$(".qr-dots span").length >= 2, `plusieurs QR codes (${$$(".qr-dots span").length})`);
click("#qr-box");
must(app().innerHTML.includes("en pause"), "pause du défilement");
click('[data-act="qr-close"]');
must(!$(".qr-svg"), "QR fermé");

// Création V2 : 4 Nœuds, Biologie, évolution au Nœud 4
click('[data-act="wiz-start"]');
await tick(); await tick();
must(app().innerHTML.includes("Modèle de fiche"), "choix du modèle proposé");
click('[data-act="wiz-model"][data-id="anthese-v2"]');
await tick(); await tick();
must(app().innerHTML.includes("Nombre de Nœuds"), "V2 : vocabulaire Nœuds");
type('[data-wiz="name"]', "Ronce");
for (let i = 0; i < 3; i++) click('[data-act="wiz-count"][data-d="1"]');
click('[data-act="wiz-next"]');
// Symbioses d'abord : lien à une Branche (copiée du coffre ou écrite), +1 dans sa compétence
must(app().innerHTML.includes("se lier à une Branche d'un autre personnage") && !app().innerHTML.includes("Pouvoir de Symbiose"), "V2 : Symbioses juste après l'identité, sans pouvoir");
const symOpt = $$('[data-symcopy="0"] option').find((o) => o.textContent.includes("CROQUEMITAINE"));
must(!!symOpt, "V2 : Branches du coffre proposées pour la Symbiose");
type('[data-symcopy="0"]', symOpt.getAttribute("value"));
must($('[data-wiz="symbioses.0.branch"]').value === "CROQUEMITAINE" && $('[data-wiz="symbioses.0.name"]').value === "Personnage de test", "V2 : Symbiose liée à CROQUEMITAINE (personnage de test)");
type('[data-wiz="symbioses.0.name"]', "Mousse");
must(!$('[data-wiz="symbioses.0.text"]'), "V2 : pas de concept au rang 1");
click('[data-act="wiz-symrank"][data-i="0"][data-d="1"]');
click('[data-act="wiz-symrank"][data-i="0"][data-d="1"]');
must(!!$('[data-wiz="symbioses.0.text"]') && app().innerHTML.includes("Concept fusionné (rang 3)"), "V2 : concept fusionné au rang 3");
must($$('[data-act="wiz-symown"][data-i="0"]').length === 3, "V2 : choix de sa Branche fusionnée (3 Branches à 4 Nœuds)");
click('[data-act="wiz-symown"][data-i="0"][data-k="1"]');
must($('[data-act="wiz-symown"][data-k="1"]').className.includes("on") && app().innerHTML.includes("fusionnée avec CROQUEMITAINE"), "V2 : Branche fusionnée choisie");
click('[data-act="wiz-symrank"][data-i="0"][data-d="-1"]');
click('[data-act="wiz-symrank"][data-i="0"][data-d="-1"]');
type('[data-wiz="symbioses.1.name"]', "Corvin");
click('[data-act="wiz-next"]');
must(document.body.innerHTML.includes("Corvin : à quelle Branche"), "V2 : Branche liée obligatoire");
type('[data-wiz="symbioses.1.branch"]', "Ailes du vent");
type('[data-wiz="symbioses.1.skill"]', "Finesse");
must(app().innerHTML.includes("Bonus : Symbiose +1, Finesse +1"), "V2 : bonus des Symbioses affiché");
click('[data-act="wiz-next"]');
must(!app().innerHTML.includes('data-act="wiz-branch"'), "V2 : pas de liste de Branches");
must(app().innerHTML.includes("Déjà inclus grâce aux Symbioses"), "V2 : bonus rappelé aux compétences");
cycle("Art", 2); cycle("Physique", 1); cycle("Finesse", 1); cycle("Savoir", 1);
click('[data-act="wiz-next"]');
must(document.body.innerHTML.includes("2 à 1 (actuellement 1 à 2 et 3 à 1)"), "V2 : 1er Nœud = une à 2 et deux à 1");
cycle("Savoir", 2); // 1 → 2 → 0
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("Exemples de Ramure") && app().innerHTML.includes("Outilleur"), "V2 : exemples de Ramure");
type('[data-wiz="trees.0.name"]', "Gueule");
type('[data-wiz="trees.0.skill"]', "Art");
type('[data-wiz="trees.0.powers.0"]', "Mord le métal");
type('[data-wiz="trees.0.powers.1"]', "Hurlement");
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("Organe d'Anthèse"), "V2 : Organe d'Anthèse demandé avant de continuer");
type('[data-wiz="trees.0.bio"]', "Bouche pleine de dents acérées");
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("Points : 0/3"), "V2 : 3 points aux Nœuds suivants");
for (const k of ["Art", "Finesse", "Duperie"]) click(`[data-act="wiz-skill"][data-k="${k}"]`);
click('[data-act="wiz-next"]');
type('[data-wiz="trees.0.powers.2"]', "Avale une flamme");
type('[data-wiz="trees.1.name"]', "Ailes");
type('[data-wiz="trees.1.skill"]', "Finesse");
must(app().innerHTML.includes("le suivant à 4 en Finesse"), "V2 : seuil décalé de la 2e Branche (Finesse 3 avec la Symbiose → 2 pouvoirs)");
type('[data-wiz="trees.1.powers.0"]', "Plane");
type('[data-wiz="trees.1.powers.1"]', "Vol stationnaire");
type('[data-wiz="trees.1.bio"]', "Ailes membraneuses");
click('[data-act="wiz-next"]');
for (const k of ["Art", "Finesse", "Symbiose"]) click(`[data-act="wiz-skill"][data-k="${k}"]`);
click('[data-act="wiz-next"]');
type('[data-wiz="trees.0.powers.3"]', "Mâche la pierre");
type('[data-wiz="trees.1.powers.2"]', "Piqué");
type('[data-wiz="trees.2.name"]', "Écorce");
type('[data-wiz="trees.2.skill"]', "Symbiose");
type('[data-wiz="trees.2.bio"]', "Peau d'écorce");
click('[data-act="wiz-next"]');
for (const k of ["Physique", "Finesse", "Volonte"]) click(`[data-act="wiz-skill"][data-k="${k}"]`);
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("Organe d'Anthèse se transforme à nouveau"), "V2 : évolution au Nœud 4");
click('[data-act="wiz-evolve"][data-b="3"][data-i="0"]');
type('[data-wiz="trees.0.bio2"]', "Mâchoire qui se déboîte");
type('[data-wiz="trees.1.powers.3"]', "Tornade");
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("→ CROQUEMITAINE, +1 Symbiose"), "V2 : Symbioses au récapitulatif");
must(app().innerHTML.includes("Organe après évolution : Mâchoire"), "V2 : récapitulatif avec organes");
must(!$('[data-act="wiz-create"]').hasAttribute("disabled"), "V2 : création possible");
click('[data-act="wiz-create"]');
must(app().innerHTML.includes("Passifs") && !app().innerHTML.includes("Apprentissage"), "V2 : plus d'Apprentissage");
click('[data-act="tab"][data-tab="powers"]');
must(app().innerHTML.includes("Branches d'Anthèse") && app().innerHTML.includes("GUEULE"), "V2 : onglet Branches d'Anthèse");
must($$(".power-list li").length === 4 + 4, "V2 : 4 + 4 pouvoirs (Écorce : aucun à Symbiose 2)");
must(!$('[data-tab="organs"]') && $$(".tabbar button").length === 6, "V2 : six onglets, l'Organe est avec sa Branche");
must($$(".power .organ-block").some((b) => b.innerHTML.includes("Ailes membraneuses")) && app().innerHTML.includes("Organe après évolution"), "V2 : organe et évolution dans la carte de la Branche");
click('[data-act="edit"]');
must($$('[data-check^="Evolution"]').length === 3, "V2 : case « a évolué » en édition");
const checkEvolution = (on) => { const el = $('[data-check="Evolution2"]'); el.checked = on; el.dispatchEvent(new window.Event("change", { bubbles: true })); };
must(!$('[data-key="BiologieEvo2"]'), "V2 : évolution masquée tant que la case n'est pas cochée");
checkEvolution(true);
must($('[data-key="BiologieEvo2"]'), "V2 : cocher « évolué » affiche aussitôt le champ d'évolution");
checkEvolution(false);
must(!$('[data-key="BiologieEvo2"]'), "V2 : décocher le masque");
click('[data-act="edit"]');
click('[data-act="tab"][data-tab="growth"]');
must(app().innerHTML.includes("Nœud") && !app().innerHTML.includes("<h2>Branches</h2>"), "V2 : Évolution sans liste de Branches");
must(app().innerHTML.includes("Liée à <strong>CROQUEMITAINE</strong>") && app().innerHTML.includes("+1 Symbiose"), "V2 : Symbiose liée sur la fiche");
must(!app().innerHTML.includes("Concept fusionné"), "V2 : concept caché au rang 1 sur la fiche");
must(!app().innerHTML.includes("Pouvoir de Symbiose"), "V2 : plus de pouvoir de Symbiose");
click('[data-act="edit"]');
must(!!$('[data-bind="SymbiosisBranch2"]') && !!$('select[data-bind="SymbiosisSkill2"]'), "V2 : Branche et compétence liées modifiables");
click('[data-act="edit"]');
click('[data-act="back"]');
must(app().innerHTML.includes("V2 · Initiative"), "V2 : repérée dans le coffre");
const v2card = $$(".sheet-card").find((c) => c.innerHTML.includes("Ronce"));
click(v2card.querySelector('[data-act="sheet-menu"]'));
must($(".menu-panel") && app().innerHTML.includes("Exporter (Foundry)"), "V2 : export vers Foundry");
click('[data-act="menu-close"]');
// Version V2 d'une fiche V1 : une copie, l'originale reste
const v1card = $$(".sheet-card").find((c) => !c.innerHTML.includes("V2 ·"));
click(v1card.querySelector('[data-act="sheet-menu"]'));
const before2 = JSON.parse(store.get("ficherpg.sheets.v1"));
click('[data-act="to-v2"]');
const after2 = JSON.parse(store.get("ficherpg.sheets.v1"));
must(after2.length === before2.length + 1 && after2.at(-1).system === "anthese-v2" && after2.at(-1).name.endsWith("(V2)") && JSON.stringify(after2.slice(0, -1)) === JSON.stringify(before2), "V1 → V2 : copie créée, originale intacte");
after2.pop();
click(`[data-act="sheet-menu"][data-id="${JSON.parse(store.get("ficherpg.sheets.v1")).at(-1).id}"]`);
click('[data-act="delete"]');

// Montée au Nœud 5 depuis la fiche V2 (Nœud 4)
click(($$(".sheet-card").find((c) => c.innerHTML.includes("Ronce"))).querySelector('[data-act="open"]'));
const v2 = () => JSON.parse(store.get("ficherpg.sheets.v1")).find((s) => s.system === "anthese-v2");
const beforeLevel = JSON.stringify(v2().props);
click('[data-act="tab"][data-tab="growth"]');
must($$(".plant .flower").length === 1 && $$(".plant .bud").length === 2, "plante : une Branche en fleur, deux en bouton");
click('[data-act="level-start"]');
await tick(); await tick();
for (const k of ["Savoir", "Chance", "Art"]) click(`[data-act="wiz-skill"][data-k="${k}"]`);
click('[data-act="wiz-next"]');
must($('[data-act="wiz-evolve"][data-i="0"]').hasAttribute("disabled"), "montée : la Branche déjà évoluée est exclue");
click('[data-act="wiz-next"]');
must(!app().innerHTML.includes("level-recap"), "montée : choix de l'évolution exigé");
click('[data-act="wiz-evolve"][data-i="1"]');
type('[data-wiz="trees.1.bio2"]', "Plumes d'acier");
click('[data-act="wiz-next"]');
must(app().innerHTML.includes("level-recap") && JSON.stringify(v2().props) === beforeLevel, "montée : récapitulatif, fiche encore intacte");
click('[data-act="level-apply"]');
must(v2().props.NoeudLevel === "5" && v2().props.Evolution2 === true && v2().props.BiologieEvo2.includes("acier"), "montée : Nœud 5 et évolution enregistrés");
must(v2().journal?.[0].text.includes("Nœud 5"), "montée : notée au journal");
$("#toast button").click();
must(JSON.stringify(v2().props) === beforeLevel && !v2().journal, "montée : annulable");
// Point de Symbiose guidé
const symBefore = JSON.stringify(v2().props);
click('[data-act="tab"][data-tab="growth"]');
const symLevel = Number(v2().props.SymbioseLevel) + 1;
must($('[data-act="sym-start"]').textContent.includes(`Symbiose ${symLevel}`), "Symbiose : bouton dans l'onglet Évolution");
click('[data-act="sym-start"]');
click('[data-act="wiz-next"]');
must($(".sym-picks"), "Symbiose : choix exigé");
$$(".sym-pick").at(-1).click();
click('[data-act="wiz-next"]');
type('[data-wiz$=".name"]', "Veilleuse");
type('[data-wiz$=".branch"]', "lanterne");
type('[data-wiz$=".skill"]', "Chance");
must(app().textContent.includes("Chance 0 → 1") || /Chance \d → \d/.test(app().textContent), "Symbiose : bonus annoncé");
click('[data-act="wiz-next"]');
if ($('[data-wiz*=".powers."]')) click('[data-act="wiz-next"]');
must(app().innerHTML.includes("level-recap") && JSON.stringify(v2().props) === symBefore, "Symbiose : récapitulatif, fiche encore intacte");
click('[data-act="level-apply"]');
must(v2().props.SymbioseLevel === String(symLevel) && Object.values(v2().props).includes("LANTERNE") && v2().journal?.[0].text.includes("Veilleuse : rang 1"), "Symbiose : point, lien et journal enregistrés");
$("#toast button").click();
must(JSON.stringify(v2().props) === symBefore, "Symbiose : annulable");
// Passifs limités et nouvelle séance (Art 2 ou plus : Inspirer le groupe)
click('[data-act="tab"][data-tab="skills"]');
must(!!$(".hero h1"), "bandeau d'identité");
click('[data-act="passive-use"]');
must(Object.values(v2().uses ?? {}).join() === "1", "passif : utilisation comptée");
click('[data-act="reset-open"]');
click('[data-act="reset-ok"][data-per="séance"]');
must(!Object.keys(v2().uses ?? {}).length, "recharge : compteur remis à zéro");
must($$(".passive.tier2").length >= 1 && $$(".skill.tier2").length === $$(".passive.tier2").length && $$(".skill.tier1").length === $$(".passive.tier1").length, "passifs : ornement des compétences et médaillons concordent");
click('[data-act="edit"]');
const plusSavoir = () => click('[data-act="step"][data-key="Savoir"][data-d="1"]');
const was = Number(v2().props.Savoir);
for (let v = was; v < 2; v++) plusSavoir();
must($(".skill.bloom") && $("#toast").textContent.includes("Passif éveillé"), "passif : éclosion à 2");
plusSavoir();
must(!$(".skill.bloom"), "passif : éclosion jouée une seule fois");
plusSavoir();
must($("#toast").textContent.includes("Passif épanoui"), "passif : épanoui à 4");
for (let v = 4; v > was; v--) click('[data-act="step"][data-key="Savoir"][data-d="-1"]');
click('[data-act="edit"]');
click('[data-act="tab"][data-tab="health"]');
must(!app().querySelector("main").innerHTML.includes("Assistance") && app().innerHTML.includes("Endurance"), "V2 : Endurance seule");
const EMOJI = /[\u2600-\u27bf\u2b00-\u2bff\u{1f000}-\u{1faff}]/u;
for (const k of ["skills", "powers", "growth", "perso", "history"]) {
  click(`[data-act="tab"][data-tab="${k}"]`);
  must(!EMOJI.test(app().textContent), `sans emoji : ${k}`);
}
// Journal et couleur
click('[data-act="tab"][data-tab="perso"]');
type("#journal-new", "Rencontre <b>étrange</b>");
click('[data-act="journal-add"]');
must(v2().journal[0].text === "Rencontre <b>étrange</b>" && !$(".journal b"), "journal : note ajoutée, sans HTML interprété");
click('[data-act="color-set"][data-c="#5b82d6"]');
must(v2().color === "#5b82d6" && (app().getAttribute("style") ?? "").includes("--gold"), "couleur de la fiche appliquée");
click('[data-act="back"]');
must(!(app().getAttribute("style") ?? "").includes("--gold"), "coffre : couleurs de l'app");
must(!EMOJI.test(app().textContent), "sans emoji : coffre");
// Vue de groupe
click('[data-act="group-open"]');
must($$(".g-card .g-health").length >= $$(".g-card").length && $$(".g-card").length >= 2, "groupe : état de chaque personnage");
// Écran du MJ : Endurance et Plaies sans ouvrir la fiche
const stored = (id) => JSON.parse(store.get("ficherpg.sheets.v1")).find((s) => s.id === id);
const gmBox = $('[data-act="g-check"]').dataset;
const boxWas = !!stored(gmBox.id).props[gmBox.k];
click('[data-act="g-check"]');
must(!!stored(gmBox.id).props[gmBox.k] === !boxWas && !!$(".group-grid"), "groupe : Endurance cochée depuis la vue de groupe");
click('[data-act="g-check"]');
click('[data-act="g-wounds"]');
const woundField = $$("[data-gbind]").at(-1).dataset;
const woundSel = `[data-gbind="${woundField.gbind}"][data-id="${woundField.id}"]`;
const woundWas = stored(woundField.id).props[woundField.gbind];
type(woundSel, "Côte fêlée", "change");
must(stored(woundField.id).props[woundField.gbind] === "Côte fêlée", "groupe : plaie notée");
type(woundSel, woundWas ?? "", "change");
click('[data-act="group-mode"][data-v="links"]');
must($$(".link").length >= 2 && $$(".g-node").length >= 2, "groupe : carte des Symbioses");
const allNodes = $$(".g-node").length;
must(allNodes && $$(".g-node").every((n) => /translate/.test(n.getAttribute("transform"))), "carte : bulles placées");
click('.map-name[data-act="map-focus"]');
must($(".g-node.center") && $("[data-act='map-depth'].on") && $("#map-focus").value, "carte : personnage au centre");
click('[data-act="map-depth"][data-v="99"]');
must($$(".g-node").length <= allNodes && $(".g-node.center"), "carte : tout son réseau");
click('[data-act="share-open"]');
const names = () => $$(".g-node").map((n) => n.getAttribute("aria-label"));
const hide = $$('[data-share="shown"]').find((x) => names().includes(x.parentElement.textContent.replace("Sans fiche", "").trim()));
const hidden = hide.parentElement.textContent.replace("Sans fiche", "").trim();
hide.checked = false;
hide.dispatchEvent(new window.Event("change", { bubbles: true }));
click('[data-act="share-preview"]');
must($(".preview-note") && !app().querySelector(".links-map")?.innerHTML.includes(hidden), "partage : un personnage non coché est absent de l'aperçu");
click('[data-act="share-preview"]');
click('[data-act="share-open"]');
click('.map-name[data-act="map-focus"]');
click('[data-act="map-zoom"][data-v="0.7"]');
must($(".links-map svg.zoomed"), "carte : agrandie");
click('[data-act="map-fit"]');
must(!$(".links-map svg.zoomed"), "carte : recadrée");
click('[data-act="back"]');
must($(".links-map") && !$(".g-node.center"), "carte : le retour revient au groupe entier");
click('[data-act="group-mode"][data-v="state"]');
click('[data-act="open"]');
click('[data-act="back"]');
must(!!$(".g-card"), "groupe : retour depuis une fiche");
// Groupe temporaire
click('[data-act="group-zone"][data-v="@pick"]');
must($(".pick-zone .empty") && $$(".pick-chip").length >= 2 && !$('[data-v="@combat"]'), "groupe temporaire : vide, personnages proposés, pas de combat hors de Foundry");
const picked = $(".pick-chip span:last-child").textContent;
click('[data-act="pick-add"]');
must($$(".pick-zone .g-card").length === 1 && $(".pick-zone strong").textContent === picked && JSON.parse(store.get("ficherpg.group.pick")).length === 1, "groupe temporaire : ajout");
type("#pick-find", "zzzz");
must(!$(".pick-chip"), "groupe temporaire : recherche");
type("#pick-find", "");
click('[data-act="pick-add"]');
click('[data-act="pick-del"]');
must($$(".pick-zone .g-card").length === 1, "groupe temporaire : retrait");
click('[data-act="pick-clear"]');
must($(".pick-zone .empty"), "groupe temporaire : vidé");
$("#toast button").click();
must($$(".pick-zone .g-card").length === 1, "groupe temporaire : annuler");
must(!EMOJI.test(app().textContent), "sans emoji : groupe temporaire");
click('[data-act="group-zone"][data-v="*"]');
click('[data-act="back"]');
// Thème clair et chronique
click('[data-act="theme-set"][data-v="herbier"]');
must(document.documentElement.dataset.theme === "herbier" && store.get("ficherpg.theme") === "herbier", "thème Herbier");
click('[data-act="theme-set"][data-v="nuit"]');
click('[data-act="open"][data-id="' + v2().id + '"]');
must(!!$(".backdrop svg"), "végétation derrière la fiche");
click('[data-act="tab"][data-tab="perso"]');
type("#journal-date", "2026-03-14");
type("#journal-new", "Traversée des <i>dunes</i>");
click('[data-act="journal-add"]');
must(new Date(v2().journal.at(-1).t).getFullYear() === 2026 && v2().journal.at(-1).text.includes("dunes"), "journal : note à une date passée");
click('[data-act="chronicle-open"]');
must($$(".ch-list li").length >= 3 && $(".chronicle").textContent.includes("mars 2026") && $(".chronicle").textContent.includes("<i>dunes</i>"), "chronique : frise datée");
must(!EMOJI.test(app().textContent), "sans emoji : chronique");
click('[data-act="back"]');
must(!!$('[data-act="chronicle-open"]'), "chronique : retour à la fiche");
click('[data-act="back"]');
// Carte ouverte depuis une fiche : le retour y revient
click('[data-act="open"][data-id="' + v2().id + '"]');
click('[data-act="tab"][data-tab="growth"]');
click('[data-act="map-open"]');
must($("#map-focus option[selected]")?.getAttribute("value") === v2().id, "carte : ouverte sur le personnage de la fiche");
click('[data-act="back"]');
must($('[data-act="map-open"]'), "carte : retour à la fiche");
click('[data-act="back"]');
// Sauvegarde complète puis restauration
let saved = null;
globalThis.File = class { constructor(parts, name) { this.parts = parts; this.name = name; saved = this; } };
click('[data-act="backup"]');
await tick(); await tick();
must(saved?.name.startsWith("coffre-") && !saved.parts[0].includes("sk-"), "sauvegarde : un fichier, sans clé API");
const vaultBefore = JSON.parse(store.get("ficherpg.sheets.v1"));
click('[data-act="sheet-menu"]');
click('[data-act="delete"]');
click('[data-act="paste"]');
type("#paste-text", saved.parts[0]);
click('[data-act="paste-ok"]');
must(app().innerHTML.includes("Ajouter les 1 fiche(s)"), "restauration : fiche manquante repérée");
click('[data-act="restore-all"]');
const ids = (l) => l.map((s) => s.id).join();
must(ids(JSON.parse(store.get("ficherpg.sheets.v1"))) === ids(vaultBefore) && v2().color === "#5b82d6" && v2().journal.length === vaultBefore.find((s) => s.id === v2().id).journal.length, "restauration : coffre identique, journal et couleur compris");

if (process.env.AI) {
  const waitItems = async () => { for (let k = 0; k < 20 && !app().innerHTML.includes("ai-item"); k++) await tick(); };
  must(app().innerHTML.includes("Assistant IA · activé"), "IA : activée dans le coffre");
  click('[data-act="wiz-start"]');
  await tick(); await tick();
  click('[data-act="wiz-model"][data-id="anthese-v2"]');
  await tick(); await tick();
  type('[data-wiz="name"]', "Mâchefer");
  click('[data-act="wiz-next"]');
  for (const [i, n, b, k] of [[0, "Mousse", "Racines", "Volonte"], [1, "Corvin", "Vent", "Savoir"]]) {
    type(`[data-wiz="symbioses.${i}.name"]`, n);
    type(`[data-wiz="symbioses.${i}.branch"]`, b);
    type(`[data-wiz="symbioses.${i}.skill"]`, k);
  }
  click('[data-act="wiz-next"]');
  cycle("Art", 2); cycle("Physique", 1); cycle("Finesse", 1);
  click('[data-act="wiz-next"]');
  click('[data-act="ai-ask"][data-kind="branch"]');
  await waitItems();
  must(app().innerHTML.includes("GUEULE") && app().innerHTML.includes("Dents acérées"), "IA : idées de Branche affichées");
  must(globalThis.__lastReq.messages[0].content.includes("Mâchefer"), "IA : le personnage est dans la demande");
  click('[data-act="ai-pick"][data-n="0"]');
  must($('[data-wiz="trees.0.name"]').value === "GUEULE" && $('[data-wiz="trees.0.bio"]').value === "Dents acérées", "IA : Branche choisie remplie");
  must($$('[data-wiz^="trees.0.powers"]').length === 2 && $('[data-wiz="trees.0.powers.1"]').value === "Avale le feu", "IA : pouvoirs débloqués remplis (Art 2)");
  click('[data-act="ai-ask"][data-kind="rephrase"]');
  await waitItems();
  click('[data-act="ai-pick"][data-n="0"]');
  click('[data-act="ai-close"]');
  must($('[data-wiz="trees.0.powers.0"]').value.includes("importe quel métal"), "IA : pouvoir reformulé");
  click('[data-act="wiz-next"]');
  click('[data-act="ai-ask"][data-kind="look"]');
  await waitItems();
  click('[data-act="ai-pick"][data-n="0"]');
  must($('[data-wiz="appearance"]').value.startsWith("Grand"), "IA : apparence choisie");
  click('[data-act="wiz-create"]');
  click('[data-act="tab"][data-tab="perso"]');
  must(app().innerHTML.includes("Grand, la bouche fendue"), "IA : apparence sur la fiche");
}

// Nef : coque, voilures, arsenal (surcharge), navigateur copié du personnage de test, jet de navigation
if (!$('[data-act="ship-new"]')) click('[data-act="back"]');
click('[data-act="ship-new"]');
must(app().innerHTML.includes("Slots 0 / 6") && app().innerHTML.includes("Type de coque"), "nef : créée, onglet Coque en édition");
must(!$('[data-tab="organs"]') && $('[data-tab="hull"]'), "nef : navigation inchangée");
click('[data-act="step"][data-key="CoqueSlots"][data-d="1"]');
click('[data-act="tab"][data-tab="sails"]');
click('[data-act="ship-add"][data-list="Voilures"]');
click('[data-act="ship-add"][data-list="Voilures"]');
type('[data-bind="Voilures.0.nom"]', "Grand-voile", "change");
click('[data-act="step"][data-key="Voilures.0.slots"][data-d="1"]');
click('[data-act="step"][data-key="Voilures.0.vitesse"][data-d="1"]');
click('[data-act="step"][data-key="Voilures.0.vitesse"][data-d="1"]');
must(app().innerHTML.includes("Voilure · vitesse 4") && app().innerHTML.includes("Slots 3 / 7"), "nef : 2 voiles, vitesse 4, 3 slots");
click('[data-act="tab"][data-tab="arsenal"]');
click('[data-act="ship-add"][data-list="Arsenal"][data-v="Faune"]');
click('[data-act="ship-add"][data-list="Arsenal"][data-v="Faune"]');
click('[data-act="ship-type"][data-i="1"][data-v="Flore"]');
for (let k = 0; k < 3; k++) click('[data-act="step"][data-key="Arsenal.1.slots"][data-d="1"]');
type('[data-bind="Arsenal.1.pouvoir"]', "Agrippe une coque ennemie", "change");
must(app().innerHTML.includes("Surcharge : 1 slot"), "nef : surcharge signalée (8 / 7)");
must($$(".slot.over").length === 1 && $$(".slot.flora").length === 4 && $$(".slot.sail").length === 3, "nef : cases du puzzle colorées");
click('[data-act="tab"][data-tab="nav"]');
const opt = $$("[data-navcopy] option").find((o) => o.textContent.includes("CROQUEMITAINE"));
must(!!opt, "nef : Branches du coffre proposées au navigateur");
type("[data-navcopy]", opt.getAttribute("value"), "change");
must($('[data-bind="NavBranche"]').value === "CROQUEMITAINE" && $$('[data-bind^="NavPouvoirs."]').length === 2, "nef : navigateur copié (Branche et ses 2 pouvoirs écrits)");
click('[data-act="edit"]');
must($$(".power-list li").length === 2, "nef : pouvoirs du navigateur affichés");
click('[data-act="roll"]');
must($(".roll-panel h2").textContent.includes("CROQUEMITAINE") && $(".roll-panel .detail").textContent.includes("Symbiose 3"), "nef : jet de navigation (Symbiose 3)");
click('[data-act="close-roll"]');
must(app().innerHTML.includes("Vitesse 4"), "nef : vitesse en en-tête");
click('[data-act="back"]');
must(app().innerHTML.includes("Nef · 8/7 slots · Vitesse 4"), "nef : résumé dans le coffre");
must(app().innerHTML.includes("Créer un nef"), "nef : au masculin");
// Catégories et dossiers
must($$(".vault-filter button").length === 3, "coffre : filtre Tout / Personnages / Nefs");
click('[data-act="vault-filter"][data-v="ship"]');
must($$(".sheet-card").length === 1 && app().innerHTML.includes("L'Albatros"), "coffre : filtre Nefs");
click('[data-act="vault-filter"][data-v="all"]');
const nCards = $$(".sheet-card").length;
click('[data-act="sheet-menu"]');
click('[data-act="folder-pick"]');
must(!!$("#folder-new"), "dossier : fenêtre de rangement");
$("#folder-new").value = "Flotte";
click('[data-act="folder-create"]');
must($$(".folder").length === 1 && $(".folder-toggle").textContent.includes("Flotte") && $$(".folder .sheet-card").length === 1, "dossier : créé avec 1 fiche");
must($$(".sheet-card").length === nCards, "dossier : aucune fiche perdue");
must(JSON.parse(store.get("ficherpg.sheets.v1")).some((s) => s.folder === "Flotte"), "dossier : enregistré");
click('[data-act="folder-toggle"]');
must($$(".folder .sheet-card").length === 0 && $$(".sheet-card").length === nCards - 1, "dossier : replié");
const folded = $$(".sheet-card").length;
type("#sheet-search", $('[data-act="folder-toggle"]').dataset.f);
must($$(".sheet-card").length === 1, "recherche : trouve une fiche dans un dossier replié");
type("#sheet-search", "");
must($$(".sheet-card").length === folded, "recherche effacée : dossier toujours replié");
click('[data-act="folder-toggle"]');
// Ranger une 2e fiche dans le dossier existant
const second = $$(".sheet-card").find((c) => !c.closest(".folder"));
click(second.querySelector('[data-act="sheet-menu"]'));
click('[data-act="folder-pick"]');
click('[data-act="folder-set"][data-f="Flotte"]');
must($$(".folder .sheet-card").length === 2, "dossier : 2e fiche rangée");
globalThis.prompt = () => "";
click('[data-act="folder-rename"]');
must($$(".folder").length === 0 && $$(".sheet-card").length === nCards, "dossier : retiré, fiches conservées");
globalThis.prompt = () => "L'Albatros";
click('[data-act="wiz-start"]');
await tick(); await tick();
must(!app().innerHTML.includes('data-id="nef-v1"'), "nef : absente du choix de modèle de personnage");

for (const extra of globalThis.__extraChecks ?? []) await extra({ $, $$, click, type, must, app, store, tick });

if (errors.length) {
  console.log("\n" + errors.join("\n"));
  process.exit(1);
}
console.log("\nInterface : OK");
