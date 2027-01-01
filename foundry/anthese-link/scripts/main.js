// Module Foundry « anthese-link » : points d'entrée dans l'interface.
import { ID, systemOfActor, isV1, v1Actors, isShip, archiveOf, templateState, templateStates, installTemplates, importText, convertActor, restoreV1, toApp } from "./actors.js";
import { syncWithApp, syncVault, startBridge } from "./bridge.js";
import { startRequests, reviewRequests, requestCount } from "./requests.js";
import { canLevelUp, levelOf, canSymbiosisUp, symFree, symNext } from "../app/extras.js";
import { registerShare, startShare, shareFor } from "./share.js";
import { currentCombat, combatFor, addCombatButton } from "./combat.js";
import { openPanel, preparePhone, prepareCanvas, startPhone, registerPhoneSettings } from "./panel.js";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const { DialogV2 } = foundry.applications.api;
const confirmBox = (title, text) => DialogV2.confirm({ window: { title }, content: `<p>${text}</p>`, rejectClose: false });

// Toute action : erreur lisible à l'écran, détail dans la console
const run = (fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (e) {
    console.error(`${ID} |`, e);
    ui.notifications.error(`Anthèse : ${e.message}`);
  }
};

const install = run(async () => {
  const states = await templateStates();
  if (states.every((t) => t.state === "current")) return ui.notifications.info("Les modèles Anthèse sont déjà à jour.");
  for (const { local } of states.filter((t) => t.state === "edited"))
    if (!(await confirmBox("Modèle modifié", `Le modèle « ${esc(local.name)} » a été retouché dans Foundry. Le remplacer par celui du module efface ces retouches de mise en page (pas les valeurs des fiches). Continuer ?`))) return;
  const n = await installTemplates();
  ui.notifications.info(`Modèles Anthèse à jour (personnage V2 et nef)${n ? `, ${n} fiche(s) rechargée(s)` : ""}.`);
});

const importFile = run(async () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", run(async () => {
    const text = await input.files[0]?.text();
    if (!text) return;
    const r = await importText(text, (a) => confirmBox("Personnage existant", `« ${esc(a.name)} » existe déjà. Remplacer ses valeurs par celles du fichier ?`));
    if (!r) return;
    ui.notifications.info(`« ${r.actor.name} » ${r.created ? "ajouté" : "mis à jour"}.`);
    r.actor.sheet.render(true);
  }));
  input.click();
});

const exportActor = run(async (actor) => {
  const name = actor.name.normalize("NFD").replace(/[^\w-]+/g, "_");
  foundry.utils.saveDataToFile(JSON.stringify(await toApp(actor), null, 1), "application/json", `fvtt-Actor-${name}.json`);
});

// Conversion sur place d'un ou plusieurs personnages, puis bilan
async function convertAll(actors) {
  if ((await templateState()).state === "missing") await installTemplates();
  const lines = [];
  for (const [i, actor] of actors.entries()) {
    if (actors.length > 1) ui.notifications.info(`Passage en V2 : ${i + 1} / ${actors.length}, ${actor.name}`);
    try {
      const notes = await convertActor(actor);
      lines.push(`<li><strong>${esc(actor.name)}</strong>${notes.length ? `<ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : " : rien à signaler"}</li>`);
    } catch (e) {
      console.error(`${ID} |`, e);
      lines.push(`<li><strong>${esc(actor.name)}</strong> : échec, ${esc(e.message)}</li>`);
    }
  }
  await DialogV2.prompt({
    window: { title: "Passage en V2 terminé" },
    content: `<div class="anthese-link-menu"><p>Les fiches V1 sont gardées dans le dossier « Fiches V1 archivées ». Restent à remplir : les Organes d'Anthèse et les Branches liées des Symbioses.</p><p>Un pouvoir caché garde son texte : il apparaîtra quand la compétence liée atteindra le niveau indiqué.</p><ul class="scroll">${lines.join("")}</ul></div>`,
    rejectClose: false,
  });
}
const convert = run(async (actor) => {
  if (!(await confirmBox("Passer en V2", `Passer « ${esc(actor.name)} » en V2 ? Le personnage garde ses jetons, ses droits et ses objets. Une copie V1 est archivée.`))) return;
  await convertAll([actor]);
});
const convertSome = run(async () => {
  const list = v1Actors().sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return ui.notifications.info("Aucun personnage V1 à convertir.");
  const ids = await DialogV2.prompt({
    window: { title: "Passer des personnages en V2" },
    content: `<div class="anthese-link-menu"><p>Chaque personnage garde ses jetons, ses droits et ses objets ; une copie V1 est archivée. Pense à sauvegarder le monde avant.</p><div class="scroll">${list
      .map((a) => `<label><input type="checkbox" name="actor" value="${a.id}" checked> ${esc(a.name)}</label>`)
      .join("")}</div></div>`,
    ok: { label: "Passer en V2", callback: (_e, button) => [...button.form.querySelectorAll("[name=actor]:checked")].map((x) => x.value) },
    rejectClose: false,
  });
  if (ids?.length) await convertAll(ids.map((id) => game.actors.get(id)));
});
const restore = run(async (actor) => {
  if (!(await confirmBox("Revenir à la V1", `Remettre la fiche V1 archivée de « ${esc(actor.name)} » ? Ce qui a changé sur la fiche depuis son passage en V2 sera perdu.`))) return;
  await restoreV1(actor);
  ui.notifications.info(`« ${actor.name} » est revenu à sa fiche V1.`);
});

const openCombat = run(() => openPanel(null, "combat"));

const menu = run(async () => {
  const gm = game.user.isGM;
  const buttons = [
    { action: "open", label: "Ouvrir FicheRPG", icon: "fas fa-seedling", default: true },
    { action: "group", label: "Vue de groupe et Symbioses", icon: "fas fa-people-group" },
    { action: "vault", label: "Synchroniser mon coffre", icon: "fas fa-rotate" },
    { action: "import", label: "Importer une fiche", icon: "fas fa-file-import" },
  ];
  const shared = !gm && !!shareFor().map;
  if (shared) buttons[1].label = "Carte des Symbioses du groupe";
  if (combatFor()?.members.length) buttons.splice(2, 0, { action: "combat", label: "État des personnages en combat", icon: "fas fa-swords" });
  let content = "<p>Clic droit sur un personnage pour l'ouvrir dans FicheRPG, l'exporter ou le synchroniser avec ton app hors ligne.</p>";
  if (gm) {
    const states = (await templateStates()).map((t) => t.state);
    const state = ["missing", "edited", "outdated"].find((x) => states.includes(x)) ?? "current"; // le plus en retard des deux
    const left = v1Actors().length;
    const labels = { missing: "à installer", current: "à jour", outdated: "mise à jour disponible", edited: "retouchés dans Foundry" };
    content = `<p>Modèles (personnage V2, nef) : <strong>${labels[state]}</strong>. Module : version ${esc(game.modules.get(ID).version)}${update ? `, <strong>version ${esc(update)} disponible</strong> (écran de configuration → Modules → Mettre à jour)` : ""}.</p>${content}`;
    if (state !== "current") buttons.push({ action: "install", label: state === "missing" ? "Installer les modèles" : "Mettre à jour les modèles", icon: "fas fa-download" });
    const asked = requestCount();
    if (asked) buttons.push({ action: "requests", label: `Personnages proposés (${asked})`, icon: "fas fa-user-plus" });
    if (left) buttons.push({ action: "convert", label: `Passer en V2 (${left})`, icon: "fas fa-arrow-up" });
  }
  const choice = await DialogV2.wait({ window: { title: "Anthèse" }, classes: ["anthese-link-dialog"], content: `<div class="anthese-link-menu">${content}</div>`, buttons, rejectClose: false });
  await { open: run(() => openPanel()), group: run(() => openPanel(null, "group")), combat: openCombat, vault: run(syncVault), requests: run(() => reviewRequests({ again: true })), install, import: importFile, convert: convertSome }[choice]?.();
});

// Nouvelle version du module ou du modèle : un avis au MJ, jamais de mise à jour toute seule
let update = null;
async function checkUpdates() {
  const mod = game.modules.get(ID);
  try {
    const res = await fetch(mod.manifest, { cache: "no-cache", credentials: "omit" });
    const latest = res.ok ? String((await res.json()).version ?? "") : "";
    if (/^[\w.-]{1,20}$/.test(latest) && foundry.utils.isNewerVersion(latest, mod.version)) update = latest;
  } catch {} // hors ligne : on verra la prochaine fois
  if (update) ui.notifications.info(`Anthèse : la version ${update} du module est disponible (écran de configuration → Modules → Mettre à jour).`, { permanent: true });
  const states = (await templateStates()).map((t) => t.state);
  // Le modèle de nef, nouveau, n'est signalé qu'à ceux qui ont déjà installé celui des personnages
  if (states.includes("outdated") || (states[0] !== "missing" && states.includes("missing"))) ui.notifications.info("Anthèse : un modèle de fiche est à installer ou à mettre à jour (bouton « Anthèse » des acteurs).", { permanent: true });
}

// Montées guidées (niveau et Symbiose) : les mêmes que dans l'app
const allows = (test) => (a) => {
  const S = systemOfActor(a);
  return a.isOwner && !!S?.CREATION && test(S, a.system.props);
};
const canLevel = allows(canLevelUp);
const canSymbiosis = allows(canSymbiosisUp);
const levelUp = run((actor) => openPanel(actor, "level"));
const symbiosisUp = run((actor) => openPanel(actor, "symbiosis"));
// Boutons sur la fiche de Foundry : [bloc de la jauge, condition, action, libellé]
const GUIDES = [
  [["SymbioseUnderLevelPanel"], canSymbiosis, symbiosisUp, (S, p) => (symFree(S, p) ? "Placer un point" : `Monter en Symbiose ${symNext(S, p)}`)],
  [["NoeudUnderLevelPanel", "BrancheUnderLevelPanel"], canLevel, levelUp, (S, p) => `Monter ${S.TERMS.level === "Nœud" ? "au Nœud" : "à la Branche"} ${levelOf(S, p) + 1}`],
];

// Actions d'un personnage : [identifiant, libellé, icône, action, condition]
const ACTOR_ACTIONS = [
  ["open", "Ouvrir dans FicheRPG", "fas fa-seedling", run((a) => openPanel(a)), (a) => a.isOwner],
  ["level", "Monter de niveau (guidé)", "fas fa-arrow-up-right-dots", levelUp, canLevel],
  ["symbiosis", "Monter en Symbiose (guidé)", "fas fa-link", symbiosisUp, canSymbiosis],
  ["chronicle", "Voir sa chronique", "fas fa-book-open", run((a) => openPanel(a, "chronicle")), (a) => a.isOwner && !isShip(a)],
  ["map", "Carte de ses Symbioses", "fas fa-diagram-project", run((a) => openPanel(a, "group")), (a) => a.isOwner && !isShip(a)],
  ["sync", "Synchroniser avec l'app hors ligne", "fas fa-rotate", run(syncWithApp), (a) => a.isOwner],
  ["export", "Exporter vers FicheRPG", "fas fa-file-export", exportActor, (a) => a.isOwner],
  ["convert", "Passer en V2", "fas fa-arrow-up", convert, (a) => game.user.isGM && isV1(a)],
  ["restore", "Revenir à la fiche V1", "fas fa-clock-rotate-left", restore, (a) => game.user.isGM && !isV1(a) && !!archiveOf(a)],
];
const actionsFor = (actor) => (systemOfActor(actor) ? ACTOR_ACTIONS.filter(([, , , , when]) => when(actor)) : []);

const forUs = () => game.system.id === "custom-system-builder" && game.view === "game";

Hooks.once("setup", () => {
  if (forUs()) prepareCanvas();
});

Hooks.once("init", () => {
  game.settings.register(ID, "appUrl", {
    name: "Adresse de FicheRPG",
    hint: "L'app hors ligne ouverte par « Synchroniser ». Seule cette adresse peut échanger avec Foundry.",
    scope: "world",
    config: true,
    type: String,
    default: "https://jsdalcin.github.io/AnthesisTTRPGSheet/",
  });
  registerPhoneSettings();
  registerShare();
  if (forUs()) preparePhone();
});

Hooks.on("getActorContextOptions", (_app, options) => {
  for (const [, label, icon, action, when] of ACTOR_ACTIONS)
    options.push({
      label,
      icon: `<i class="${icon}"></i>`,
      visible: (li) => {
        const a = game.actors.get((li[0] ?? li).dataset.entryId);
        return !!systemOfActor(a) && when(a);
      },
      onClick: (_event, li) => void action(game.actors.get((li[0] ?? li).dataset.entryId)),
    });
});

// Menu « ⋮ » d'une fiche ouverte
Hooks.on("getHeaderControlsApplicationV2", (sheet, controls) => {
  const actor = sheet.document;
  if (actor?.documentName !== "Actor") return;
  for (const [key, label, icon, action] of actionsFor(actor)) controls.push({ label, icon, action: `${ID}-${key}`, onClick: () => void action(actor) });
});

// Boutons de montée guidée sur la fiche de Foundry, sous les jauges de Symbiose et de Nœud (Branche en V1)
Hooks.on("renderApplicationV2", (sheet) => {
  const actor = sheet.document;
  if (actor?.documentName !== "Actor" || !(sheet.element instanceof HTMLElement)) return;
  const S = systemOfActor(actor);
  if (!S?.CREATION) return;
  sheet.element.querySelector(`.${ID}-guides`)?.remove();
  const row = document.createElement("div"); // rangée à part : celle des jauges est mise en forme par le style du monde
  row.className = `${ID}-guides`;
  let gauges = null;
  for (const [i, [keys, when, action, label]] of GUIDES.entries()) {
    const spot = sheet.element.querySelector(keys.map((k) => `[data-key="${k}"]`).join());
    if (!spot || !when(actor)) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${ID}-level`;
    button.innerHTML = `<i class="fas fa-seedling"></i> ${label(S, actor.system.props)}`;
    button.addEventListener("click", () => void action(actor));
    button.style.gridColumn = String(i + 1); // chacun sous sa jauge, même seul
    row.append(button);
    gauges = spot.parentElement;
  }
  gauges?.after(row);
});

Hooks.on("renderCombatTracker", (tracker) => {
  const root = tracker.element;
  if (forUs() && root instanceof HTMLElement) addCombatButton(root, () => void openCombat());
});

Hooks.on("renderActorDirectory", (directory) => {
  const root = directory.element;
  if (root.querySelector(`.${ID}-open`)) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${ID}-open`;
  button.innerHTML = '<i class="fas fa-seedling"></i> Anthèse';
  button.addEventListener("click", () => void menu());
  (root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root).append(button);
});

Hooks.once("ready", () => {
  if (game.system.id !== "custom-system-builder") return;
  startBridge();
  startRequests();
  startShare();
  void run(startPhone)();
  if (currentCombat()) ui.combat?.render(); // l'onglet a pu s'afficher avant que le module soit prêt
  if (game.user.isGM) void run(checkUpdates)();
  game.modules.get(ID).api = { openPanel, syncWithApp, syncVault, importText, convertActor, restoreV1, installTemplates, templateState, toApp };
});
