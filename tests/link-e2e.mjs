// Lien app ⇄ Foundry dans un vrai Chrome : le module réel tourne dans une page qui imite l'API de Foundry.
// L'app est d'abord affichée dans cette page (iframe), puis ouverte dans une autre fenêtre et une autre origine. Usage : npm run link (CHROME=chemin si besoin)
import { spawn, execFileSync } from "node:child_process";
import http from "node:http";
import { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME ?? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome"].find(existsSync);
const tmp = mkdtempSync(join(tmpdir(), "ficherpg-"));
execFileSync(process.execPath, [join(ROOT, "tools/build-module.mjs"), join(tmp, "m")]);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const vttServer = { s: null };
const serve = async (resolve) => {
  const s = http.createServer((q, r) => {
    try {
      const p = decodeURIComponent(new URL(q.url, "http://x").pathname);
      const b = resolve(p);
      // Comme Foundry : pages .html du module en texte brut, mise en cadre interdite
      const raw = s === vttServer.s && extname(p) === ".html";
      if (s === vttServer.s) r.setHeader("x-frame-options", "DENY");
      r.setHeader("content-type", raw ? "text/plain" : TYPES[extname(p)] ?? "text/html");
      r.end(b);
    } catch {
      r.statusCode = 404;
      r.end();
    }
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  return s;
};
const app = await serve((p) => readFileSync(join(ROOT, "app", p === "/" ? "index.html" : p)));
const vtt = await serve((p) => (p === "/" ? FAKE : readFileSync(join(tmp, "m", p.replace("/modules/", "")))));
vttServer.s = vtt;
const APP = `http://127.0.0.1:${app.address().port}/`;
const VTT = `http://localhost:${vtt.address().port}/`;

// --- Imitation minimale de Foundry : documents, hooks, réglages ---
var FAKE = `<!DOCTYPE html><meta charset="utf-8"><div id="dir"><div class="header-actions"></div></div><script type="module">
const hooks = {}; const log = (window.log = []);
window.Hooks = { on: (n, f) => (hooks[n] ??= []).push(f), once: (n, f) => (hooks[n] ??= []).push(f), call: (n, ...a) => (hooks[n] ?? []).forEach((f) => f(...a)) };
class Forced { constructor(v) { this.v = v } static create(v) { return new Forced(v) } }
const merge = (o, c) => { for (const [k, v] of Object.entries(c)) if (v instanceof Forced) o[k] = structuredClone(v.v); else if (v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k])) merge(o[k], v); else o[k] = structuredClone(v); return o; };
const store = new Map(JSON.parse(sessionStorage.world ?? "[]"));
const folders = JSON.parse(sessionStorage.folders ?? "[]");
const save = () => (sessionStorage.world = JSON.stringify([...store]));
const wrap = (id) => store.has(id) ? Object.assign(Object.create({
  get id() { return id }, get isOwner() { return game.user.isGM || id !== "Cachee0000000001" }, testUserPermission: () => true, get documentName() { return "Actor" }, sheet: { render() {} },
  getFlag(s, k) { return this.flags?.[s]?.[k] }, async setFlag(s, k, v) { await this.update({ flags: { [s]: { [k]: v } } }) }, async unsetFlag(s, k) { delete store.get(id).flags[s][k]; save(); }, toObject() { return structuredClone(store.get(id)) },
  async update(d) { merge(store.get(id), d); save(); Hooks.call("updateActor", wrap(id)); },
  async updateEmbeddedDocuments(t, l) { for (const u of l) merge(store.get(id).items.find((i) => i._id === u._id), u); save(); Hooks.call("updateItem", { parent: wrap(id) }); },
  async reloadTemplate() { log.push("reload " + id); } }), store.get(id), { folder: folders.find((f) => f.id === store.get(id).folder) ?? null }) : undefined;
// Combat : participants { id, actor, name, … } ; un jeton non lié a son propre acteur (isToken), sans passer par la fiche du monde
const tokens = new Map();
window.makeToken = (id, name, base) => { const a = wrap(base); tokens.set(id, Object.assign(a, { isToken: true, token: { id }, toObject: () => structuredClone({ ...store.get(base), ...a.own }), own: { system: structuredClone(store.get(base).system) },
  async update(d) { merge(a.own, d); a.system = a.own.system; Hooks.call("updateActor", a); } })); return { id: "C" + id, name, actor: a, token: { id }, initiative: 1, isDefeated: false }; };
window.Actor = { canUserCreate: () => window.canCreate !== false, async create(d) { const id = d._id ?? "Auto" + String(store.size).padStart(12, "0"); store.set(id, { items: [], flags: {}, img: "icons/svg/mystery-man.svg", ...structuredClone(d), _id: id }); save(); Hooks.call("createActor", wrap(id)); return wrap(id); } };
window.Folder = { async create(d) { const f = { ...d, id: "F" + folders.length }; folders.push(f); sessionStorage.folders = JSON.stringify(folders); return f; } };
window.ChatMessage = { getSpeaker: () => ({}) };
class Term { constructor(d) { Object.assign(this, d) } }
class FateDie extends Term {} class OperatorTerm extends Term {} class NumericTerm extends Term {}
const Roll = { fromTerms: (terms) => ({ toMessage: async (d) => log.push("chat " + d.flavor + " " + JSON.stringify(terms)) }) };
// Fenêtre de Foundry réduite au cycle dont le module se sert
class ApplicationV2 {
  position = { width: 460, left: 0 };
  setPosition(p) { Object.assign(this.position, p) }
  async render() { window.lastPanel = this; this.element ??= Object.assign(document.createElement("div"), { innerHTML: '<div class="window-content"></div>', style: "position:fixed;inset:0" });
    const first = !this.element.isConnected; this._replaceHTML(await this._renderHTML(), this.element.firstChild); if (first) { document.body.append(this.element); this._onFirstRender(); } }
  async close() { await this._preClose(); this.element.remove(); this._onClose(); }
  _onFirstRender() {} async _preClose() {} _onClose() {} bringToFront() {} }
window.ui = { notifications: Object.fromEntries(["info", "warn", "error"].map((k) => [k, (t) => log.push(k + " " + t)])) };
const settings = {};
const options = {};
// Utilisateurs : flags gardés comme les acteurs ; window.answer = réponse donnée aux boîtes de dialogue
const userFlags = {};
function wrapUser(id) {
  return { id, name: id, isGM: id === "MJ", get isSelf() { return game.user.id === id }, getFlag: (s, k) => userFlags[id]?.[s]?.[k],
    async setFlag(s, k, v) { merge((userFlags[id] ??= {}), { [s]: { [k]: v } }); Hooks.call("updateUser", this); },
    async unsetFlag(s, k) { const ks = k.split("."); const last = ks.pop(); delete ks.reduce((o, x) => o[x], userFlags[id][s])[last]; Hooks.call("updateUser", this); } };
}
window.asUser = (id) => { game.user = game.users.find((u) => u.id === id); };
window.answer = null;
const actors = { get: wrap, filter: (f) => [...store.keys()].map(wrap).filter(f) };
Object.assign(Hooks, { callAll: Hooks.call });
window.game = { view: "game", actors, folders, user: wrapUser("MJ"), users: Object.defineProperty(["MJ", "Joueuse"].map(wrapUser), "activeGM", { get: () => (game.user.id === "MJ" ? game.user : null) }), world: { title: "Monde de test" }, system: { id: "custom-system-builder" },
  modules: new Map([["anthese-link", { version: "9.0.0", manifest: "/absent.json" }]]), settings: { register: (m, k, o) => (settings[k] ??= o.default, options[k] = o), get: (m, k) => settings[k], set: async (m, k, v) => { settings[k] = structuredClone(v); options[k]?.onChange?.(v); } } };
window.foundry = { dice: { Roll, terms: { FateDie, OperatorTerm, NumericTerm } }, data: { operators: { ForcedReplacement: Forced } }, utils: { getRoute: (p) => "/" + p, isNewerVersion: () => false, escapeHTML: (s) => s.replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";") }, applications: { api: { ApplicationV2, DialogV2: { confirm: async () => true, wait: async (d) => { log.push("dialog " + d.window.title); return window.answer } } } } };
await import("/modules/anthese-link/scripts/main.js");
Hooks.call("init"); Hooks.call("setup"); settings.appUrl = ${JSON.stringify(APP)};
Hooks.call("ready"); Hooks.call("renderActorDirectory", { element: document.querySelector("#dir") });
window.api = game.modules.get("anthese-link").api; window.loaded = true;
</script>`;

// --- Pilote Chrome ---
const ch = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--disable-popup-blocking", `--user-data-dir=${join(tmp, "p")}`, "about:blank"]);
const end = (code) => {
  ch.kill();
  app.close();
  vtt.close();
  setTimeout(() => {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {}
    process.exit(code);
  }, 400);
};
const guard = setTimeout(() => (console.error("Délai dépassé"), end(1)), 75_000);
const port = await new Promise((r) => { let s = ""; ch.stderr.on("data", (d) => { s += d; const m = s.match(/ws:\/\/[^:]+:(\d+)/); if (m) r(m[1]); }); });
const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
const errors = [];
async function attach(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const wait = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) wait.get(d.id)?.(d);
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
    else if (d.method === "Page.javascriptDialogOpening") { dialogs.push(d.params.message); cdp("Page.handleJavaScriptDialog", { accept: accept }); }
  };
  const cdp = (method, params = {}) => new Promise((r) => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp("Runtime.enable");
  await cdp("Page.enable");
  const ev = async (x) => {
    const r = (await cdp("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result;
    if (r.exceptionDetails) throw new Error(x + "\n" + r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  return { cdp, ev };
}
const dialogs = [];
let accept = true;
const until = async (fn, label, ms = 9000) => {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`${label} : jamais obtenu (dernier : ${JSON.stringify(last)})`);
};
const ok = (label) => console.log("✓", label);

try {
  const V = await attach((await targets())[0]);
  await V.cdp("Page.navigate", { url: VTT });
  await until(() => V.ev("window.loaded"), "module chargé");
  assert.ok(await V.ev(`!!document.querySelector(".anthese-link-open")`));
  assert.equal(await V.ev(`api.templateState().then((x) => x.state)`), "missing");
  await V.ev("api.installTemplates()");
  assert.ok(await V.ev(`!!game.actors.get("AntheseNefModel1")`), "modèle de nef installé");
  assert.equal(await V.ev(`api.templateState().then((x) => x.state)`), "current");
  ok("module chargé, modèle V2 installé");

  // Fiche V1 de test → version V2, avec un objet Foundry
  const v1 = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/anthese-v1.json"), "utf8"));
  await V.ev(`Actor.create({_id:"B8jGWX7IoHFaw5fD",name:"V1",type:"_template",system:{header:{},body:{},hidden:[]}})`);
  await V.ev(`Actor.create(${JSON.stringify({ ...v1, type: "character" })}).then(() => {})`);
  const id = v1._id; // conversion sur place : même identité
  const actor = () => V.ev(`game.actors.get(${JSON.stringify(id)}).toObject()`);
  const convert = () => V.ev(`api.convertActor(game.actors.get(${JSON.stringify(id)}))`);
  const before = await actor();
  assert.ok(Array.isArray(await convert()));
  const a0 = await actor();
  assert.equal(a0.name, before.name);
  assert.equal(a0.system.template, "AntheseV2Modele1");
  assert.ok(!("Branch1" in a0.system.props), "anciens champs retirés");
  const archive = await V.ev(`game.actors.get(${JSON.stringify(a0.flags["anthese-link"].archive)}).toObject()`);
  assert.deepEqual([archive.name, archive.system.template, archive.ownership], [`${before.name} (V1)`, "B8jGWX7IoHFaw5fD", { default: 0 }]);
  assert.deepEqual(archive.system.props, before.system.props);
  await V.ev(`api.restoreV1(game.actors.get(${JSON.stringify(id)})).then(() => {})`);
  assert.deepEqual((await actor()).system.props, before.system.props);
  await convert();
  ok("conversion sur place V1 → V2, archive complète, retour en V1");

  // L'app affichée dans Foundry : aucun accord à demander, rien dans le stockage du navigateur
  await V.ev(`api.openPanel(game.actors.get(${JSON.stringify(id)})).then(() => {})`);
  const D = "document.querySelector('.anthese-link-frame').contentDocument";
  await until(() => V.ev(`${D}.querySelector(".hero h1").textContent === ${JSON.stringify(before.name)}`), "fiche ouverte dans Foundry");
  await V.ev(`${D}.querySelector('.skill-roll').click()`);
  await until(() => V.ev(`log.some((l) => l.startsWith("chat ") && l.includes('"active":true'))`), "vrai jet 4dF");
  await V.ev(`[...${D}.querySelectorAll("button")].find((x) => x.textContent.trim() === "Fermer").click()`);
  await until(() => V.ev(`![...${D}.querySelectorAll("button")].some((x) => x.textContent.trim() === "Fermer")`), "jet fermé");
  await V.ev(`${D}.querySelector('[data-tab="health"]').click(); ${D}.querySelector('.box:not(.locked)').click()`);
  await until(async () => (await actor()).system.props.Stamina1 === true, "case cochée depuis l'app intégrée");
  await V.ev(`${D}.querySelector('.box:not(.locked)').click()`);
  await until(async () => (await actor()).system.props.Stamina1 === false, "case décochée");
  await V.ev(`${D}.querySelector('[data-act="back"]').click()`);
  await until(() => V.ev(`!!${D}.querySelector(".vault")`), "coffre");
  assert.deepEqual(await V.ev(`[...${D}.querySelectorAll(".sheet-card strong")].map((x) => x.textContent)`), [before.name], "archives absentes du coffre");
  assert.ok(await V.ev(`!${D}.querySelector('[data-act="import"], [data-act="backup"]')`));
  assert.deepEqual(await V.ev(`Object.keys(localStorage).filter((k) => /sheets\\.v1|ficherpg\\.(foundry|link)/.test(k))`), []);
  await V.ev(`Actor.create({ name: "Nouveau", type: "character", system: { template: "AntheseV2Modele1", props: {} } }).then(() => {})`);
  await until(() => V.ev(`${D}.querySelectorAll(".sheet-card").length === 2`), "nouveau personnage visible");
  // Saisie puis fermeture aussitôt : rien ne se perd
  await V.ev(`api.openPanel(game.actors.get(${JSON.stringify(id)})).then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector(".hero")`), "fiche rouverte");
  await V.ev(`${D}.querySelector('[data-tab="health"]').click(); ${D}.querySelector('.box:not(.locked)').click(); void lastPanel.close()`);
  await until(async () => (await actor()).system.props.Stamina1 === true, "changement gardé à la fermeture");
  await until(() => V.ev(`!document.querySelector(".anthese-link-frame")`), "fenêtre fermée");
  await V.ev(`game.actors.get(${JSON.stringify(id)}).update({ system: { props: { Stamina1: false } } })`);
  await V.ev("log.length = 0");
  ok("app affichée dans Foundry : fiche, jet, santé, coffre du monde");

  await V.ev(`api.syncWithApp(game.actors.get(${JSON.stringify(id)}))`);
  const t = await until(async () => (await targets()).find((x) => x.url.startsWith(APP)), "fenêtre de l'app");
  const A = await attach(t);
  const sheet = () => A.ev(`(JSON.parse(localStorage.getItem("ficherpg.sheets.v1")) ?? []).find((s) => s.sourceId === ${JSON.stringify(id)}) ?? null`);
  // La demande d'accord a pu s'ouvrir avant l'attache : Chrome la signale à l'activation de Page
  const s0 = await until(sheet, "personnage reçu dans l'app");
  assert.equal(s0.name, a0.name);
  assert.equal(s0.system, "anthese-v2");
  assert.ok(await A.ev(`document.querySelector("#link-bar").textContent.includes("Monde de test")`));
  ok("app hors ligne synchronisée : personnage reçu, lien affiché");

  // App → Foundry
  await A.ev(`document.querySelector('[data-tab="health"]').click(); document.querySelector('.box:not(.locked)').click()`);
  await until(async () => (await actor()).system.props.Stamina1 === true, "case d'Endurance dans Foundry");
  await A.ev(`document.querySelector('[data-tab="skills"]').click(); document.querySelector('.skill-roll').click()`);
  await until(() => V.ev(`log.some((l) => l.startsWith("chat "))`), "jet dans le chat");
  ok("app → Foundry : santé et jet de dés");

  // Foundry → app
  await V.ev(`game.actors.get(${JSON.stringify(id)}).update({ system: { props: { Art: "5", CampaignNotes: "<p>Note <img src=x onerror=alert(1)>du MJ</p>" } } })`);
  await until(async () => (await sheet()).props.Art === "5", "compétence dans l'app");
  ok("Foundry → app : compétence");

  // Modifications des deux côtés pendant une coupure : fusion au retour
  await V.cdp("Page.navigate", { url: "about:blank" });
  await until(() => A.ev(`document.querySelector("#link-bar").className === "off"`), "coupure signalée", 16000);
  await A.ev(`document.querySelector('[data-tab="health"]').click(); document.querySelectorAll('.box:not(.locked)')[1].click()`);
  await V.cdp("Page.navigate", { url: VTT });
  await until(() => V.ev("window.loaded"), "Foundry rechargé");
  await V.ev(`game.actors.get(${JSON.stringify(id)}).update({ system: { props: { Chance: "3" } } })`);
  await until(() => A.ev(`document.querySelector("#link-bar").className === "on"`), "lien repris", 12000);
  await until(async () => (await actor()).system.props.Stamina1_copy1 === true, "changement fait pendant la coupure");
  await until(async () => (await sheet()).props.Chance === "3", "changement de Foundry pendant la coupure");
  assert.equal((await sheet()).props.Stamina1_copy1, true);
  ok("coupure puis retour : les changements des deux côtés sont fusionnés");

  // Tout le coffre : une fiche à proposer au MJ, une nouvelle dans Foundry, une modifiée des deux côtés
  const vault = () => A.ev(`JSON.parse(localStorage.getItem("ficherpg.sheets.v1"))`);
  await A.ev(`(async () => { const l = JSON.parse(localStorage.getItem("ficherpg.sheets.v1")); const s = structuredClone(l[0]);
    localStorage.setItem("ficherpg.sheets.v1", JSON.stringify([...l, { ...s, id: "horsligne", sourceId: "HorsLigne0000001", name: "Hors ligne" }])); location.reload(); })()`);
  await until(() => A.ev(`document.querySelector("#link-bar").className === "on"`), "app rechargée, lien repris", 12000);
  await V.ev(`window.canCreate = false; asUser("Joueuse"); api.syncVault()`);
  await until(() => A.ev(`!!document.querySelector(".sync-panel")`), "plan de synchronisation");
  const plan = await A.ev(`[...document.querySelectorAll(".sync-row")].map((x) => x.querySelector("strong").textContent + "|" + x.querySelector("small").textContent + "|" + x.querySelector("input")?.checked)`);
  assert.ok(plan.some((x) => x.startsWith("Nouveau|Seulement dans Foundry") && x.endsWith("true")) === !(await V.ev("game.user.isGM")), JSON.stringify(plan));
  assert.ok(plan.some((x) => x.startsWith("Hors ligne|Seulement dans l'app : proposer au MJ")), JSON.stringify(plan));
  assert.equal((await vault()).length, 2, "rien n'est changé avant la validation");
  if (process.env.SHOT_SYNC) writeFileSync(process.env.SHOT_SYNC, Buffer.from((await A.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  await A.ev(`document.querySelector('[data-act="sync-ok"]').click()`);
  await until(() => A.ev(`document.querySelector(".sync-panel")?.textContent.includes("Proposée au MJ")`), "demande envoyée au MJ");
  assert.equal(await V.ev(`!!game.actors.get("HorsLigne0000001")`), false, "rien n'est créé sans le MJ");
  await V.ev(`window.canCreate = true; window.answer = "yes"; asUser("MJ"); Hooks.call("updateUser", game.user)`);
  await until(() => V.ev(`game.actors.get("HorsLigne0000001")?.toObject().ownership?.Joueuse === 3`), "personnage créé par le MJ, au nom de la joueuse");
  assert.equal((await vault()).length, 3);
  await V.ev(`game.actors.get("HorsLigne0000001").update({ system: { props: { Art: "6" } } })`);
  await until(async () => (await vault()).find((s) => s.id === "horsligne").props.Art === "6", "fiche acceptée suivie en direct");
  await A.ev(`document.querySelector('[data-act="sync-close"]').click()`);
  await V.ev(`api.syncVault()`);
  await until(() => A.ev(`document.querySelector(".sync-panel")?.textContent.includes("3 fiche(s) déjà à jour")`), "deuxième synchronisation : tout est à jour");
  await A.ev(`document.querySelector('[data-act="sync-close"]').click()`);
  ok("coffre entier : plan, ajout, demande au MJ acceptée, suivi en direct");

  // Vue de groupe et montée guidée, depuis Foundry
  await V.ev(`api.openPanel(null, "group").then(() => {})`);
  await until(() => V.ev(`${D}.querySelectorAll(".g-card").length === 3`), "vue de groupe dans Foundry");
  await V.ev(`api.openPanel(game.actors.get(${JSON.stringify(id)}), "group").then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector("#map-focus")?.value`), "carte des Symbioses d'un personnage dans Foundry");
  await V.ev(`game.actors.get(${JSON.stringify(id)}).update({ system: { props: { NoeudLevel: "2" } } })`);
  await V.ev(`api.openPanel(game.actors.get(${JSON.stringify(id)}), "level").then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector('[data-act="wiz-next"]')`), "montée guidée ouverte depuis Foundry");
  await V.ev("lastPanel.close()");
  // Bouton de la fiche de Foundry, dans un bloc où le style du monde coupe les clics : vrai clic de souris
  const at = await V.ev(`(async () => { const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/modules/anthese-link/styles/link.css" });
    await new Promise((r) => { l.onload = r; document.head.append(l); });
    const el = Object.assign(document.createElement("div"), { innerHTML: '<div><div data-key="SymbioseUnderLevelPanel" style="pointer-events:none"></div><div data-key="NoeudUnderLevelPanel" style="pointer-events:none"></div></div>' });
    document.body.prepend(el); Hooks.call("renderApplicationV2", { element: el, document: game.actors.get(${JSON.stringify(id)}) });
    return [...el.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); })()`);
  assert.equal(at.length, 2);
  for (const [i, sel] of [".sym-picks", '[data-act="wiz-skill"]'].entries()) {
    for (const type of ["mousePressed", "mouseReleased"]) await V.cdp("Input.dispatchMouseEvent", { type, x: at[i][0], y: at[i][1], button: "left", clickCount: 1 });
    await until(() => V.ev(`!!${D}.querySelector('${sel}')`), "bouton de la fiche cliquable à la souris : " + sel);
    await V.ev("lastPanel.close()");
  }
  await V.ev(`api.openPanel(game.actors.get(${JSON.stringify(id)}), "chronicle").then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector("main.chronicle")`), "chronique ouverte depuis Foundry");
  await V.ev("lastPanel.close()");
  ok("vue de groupe, montée guidée et chronique ouvertes depuis Foundry");

  // Nef : créé dans l'app intégrée, listes en tableaux dynamiques, ligne retirée vraiment retirée
  await V.ev(`window.prompt = () => "L'Albatros"; api.openPanel().then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector('[data-act="ship-new"]')`), "bouton du nef dans Foundry");
  await V.ev(`${D}.defaultView.prompt = () => "L'Albatros"; ${D}.querySelector('[data-act="ship-new"]').click()`);
  const nef = () => V.ev(`game.actors.filter((a) => a.name === "L'Albatros")[0]?.toObject() ?? null`);
  const made = await until(nef, "nef créé dans Foundry");
  assert.equal(made.system.template, "AntheseNefModel1");
  await V.ev(`${D}.querySelector('[data-tab="sails"]').click(); for (let i = 0; i < 2; i++) ${D}.querySelector('[data-act="ship-add"]').click()`);
  await until(async () => Object.keys((await nef()).system.props.Voilures ?? {}).length === 2, "deux voiles dans Foundry");
  await V.ev(`game.actors.get(${JSON.stringify(made._id)}).update({ system: { props: { Voilures: { 1: { nom: "Misaine" } } } } })`);
  await until(() => V.ev(`[...${D}.querySelectorAll('[data-bind="Voilures.1.nom"]')].some((x) => x.value === "Misaine")`), "voile renommée dans Foundry, visible dans l'app");
  await V.ev(`${D}.querySelector('[data-act="ship-del"]').click()`);
  await until(async () => { const v = (await nef()).system.props.Voilures; return Object.keys(v).length === 1 && v[0].nom === "Misaine"; }, "voile retirée");
  await V.ev("lastPanel.close()");
  ok("nef : créé, modifié des deux côtés, ligne retirée");

  // Carte partagée : le MJ choisit, la joueuse ne reçoit que les personnages cochés
  await V.ev(`Actor.create({ _id: "Cachee0000000001", name: "Dame Secrète", type: "character", system: { template: "AntheseV2Modele1", props: { SymbiosisName1: ${JSON.stringify(before.name)}, Symbiosis1: "2", CampaignNotes: "complot" } } }).then(() => {})`);
  await V.ev(`api.openPanel(null, "group").then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector('[data-act="group-mode"][data-v="links"]')`), "vue de groupe du MJ");
  await V.ev(`${D}.querySelector('[data-act="group-mode"][data-v="links"]').click(); ${D}.querySelector('[data-act="share-open"]').click()`);
  const tick = (sel) => V.ev(`${D}.querySelector('${sel}').click()`);
  await tick('[data-share="on"]');
  await until(() => V.ev(`game.settings.get("anthese-link", "mapData").nodes?.some((n) => n.name === "Dame Secrète")`), "extrait écrit par le client du MJ");
  assert.ok(!(await V.ev(`JSON.stringify(game.settings.get("anthese-link", "mapData"))`)).includes("complot"), "aucun texte de fiche dans l'extrait");
  await V.ev("lastPanel.close()");
  const asPlayer = async () => {
    await V.ev(`asUser("Joueuse"); api.openPanel(null, "group").then(() => {})`);
    await until(() => V.ev(`!!${D}.querySelector(".links-map")`), "carte de la joueuse");
    const r = await V.ev(`[${D}.querySelector("#app").textContent.includes("Dame Secrète"), !!${D}.querySelector('[data-act="share-open"]'), ${D}.querySelectorAll('[data-act="open"][data-id="Cachee0000000001"]').length]`);
    await V.ev(`lastPanel.close().then(() => asUser("MJ"))`);
    return r;
  };
  assert.deepEqual(await asPlayer(), [true, false, 0]);
  await V.ev(`api.openPanel(null, "group").then(() => {})`);
  await until(() => V.ev(`!!${D}.querySelector('[data-act="group-mode"][data-v="links"]')`), "vue de groupe du MJ");
  await V.ev(`${D}.querySelector('[data-act="group-mode"][data-v="links"]').click(); ${D}.querySelector('[data-act="share-open"]').click()`);
  await tick('[data-share="shown"][value="Cachee0000000001"]');
  await until(() => V.ev(`!JSON.stringify(game.settings.get("anthese-link", "mapData")).includes("Secrète")`), "personnage retiré de l'extrait");
  await V.ev("lastPanel.close()");
  ok("carte partagée : extrait choisi par le MJ, lecture seule pour la joueuse");

  // Combat de Foundry : fiche liée, jeton non lié avec son propre état, participant sans fiche Anthèse
  const inApp = (x) => V.ev(`(() => { const d = ${D}; return ${x}; })()`);
  await V.ev(`(() => { const linked = { id: "C1", name: "Lié", actor: game.actors.get(${JSON.stringify(id)}), initiative: 7, isDefeated: false };
    const turns = [makeToken("JetonNonLie00001", "Sosie", ${JSON.stringify(id)}), linked, { id: "C3", name: "Bandit", actor: null }];
    window.combat = game.combat = { started: true, round: 2, turns, combatant: linked }; })()`);
  await V.ev(`api.openPanel(null, "combat").then(() => {})`);
  const names = await until(async () => { const l = await inApp(`[...d.querySelectorAll(".g-card")].map((c) => c.querySelector("strong").textContent)`); return l.length === 2 && l; }, "participants du combat");
  assert.deepEqual(names, ["Sosie", before.name + "À son tour"]);
  assert.ok(await inApp(`d.querySelector("main").textContent.includes("Tour 2") && d.querySelector("main").textContent.includes("Bandit")`));
  const stamina = async () => [(await actor()).system.props.Stamina1_copy1_copy1, await V.ev(`combat.turns[0].actor.system.props.Stamina1_copy1_copy1`)];
  const s1 = await stamina();
  await inApp(`d.querySelectorAll(".g-card")[0].querySelectorAll('[data-act="g-check"]')[2].click()`);
  await until(async () => (await stamina())[1] === !s1[1], "Endurance cochée sur le jeton");
  assert.equal((await stamina())[0], s1[0], "la fiche du monde n'est pas touchée par le jeton");
  await V.ev(`combat.combatant = combat.turns[0]; combat.round = 3; Hooks.call("updateCombat", combat)`);
  await until(() => inApp(`d.querySelector(".g-card.current strong")?.textContent.startsWith("Sosie") && d.querySelector("main").textContent.includes("Tour 3")`), "tour suivi en direct");
  await inApp(`d.querySelector('[data-act="pick-combat"]').click()`);
  await until(() => inApp(`d.querySelectorAll(".pick-zone .g-card").length === 2`), "combat copié dans le groupe temporaire");
  await V.ev(`game.combat = null; Hooks.call("deleteCombat", combat)`);
  await until(() => inApp(`d.querySelectorAll(".pick-zone .g-card").length === 1 && !d.querySelector('[data-v="@combat"]')`), "fin du combat : le jeton quitte le groupe");
  await V.ev(`(() => { const w = ${D}.defaultView, t = new w.DataTransfer(); t.setData("text/plain", JSON.stringify({ type: "Actor", uuid: "Actor.Cachee0000000001" })); w.dispatchEvent(new w.DragEvent("drop", { dataTransfer: t, cancelable: true })); })()`);
  await until(() => inApp(`[...d.querySelectorAll(".pick-zone .g-card strong")].some((x) => x.textContent === "Dame Secrète")`), "acteur de Foundry déposé dans le groupe");
  await V.ev("lastPanel.close()");
  ok("combat : état des participants, jeton non lié séparé de sa fiche, tours suivis, groupe temporaire");

  // Un message venu d'une autre page est ignoré
  await A.ev(`window.postMessage({ link: "ficherpg-link", v: 1, type: "actor", actor: { _id: ${JSON.stringify(id)}, name: "Pirate", system: { props: {} } } }, "*")`);
  await V.ev(`window.postMessage({ link: "ficherpg-link", v: 1, type: "patch", id: ${JSON.stringify(id)}, patch: { name: "Pirate" } }, "*")`);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok((await sheet()).name !== "Pirate" && (await actor()).name !== "Pirate");
  ok("messages d'une autre origine ignorés");
  assert.equal(dialogs.length, 1, "un seul accord demandé : " + JSON.stringify(dialogs));
  assert.deepEqual(errors, []);
  assert.deepEqual((await V.ev("log")).filter((l) => l.startsWith("error")), []);
  if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from((await A.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  console.log("\nLien Foundry : OK");
  clearTimeout(guard);
  end(0);
} catch (e) {
  console.error("✗", e.message, "\nErreurs JS :", errors, "\nDialogues :", dialogs);
  clearTimeout(guard);
  end(1);
}
