// Dialogue avec l'app (protocole : app/foundry.js). Deux sortes de correspondants :
// - l'app affichée dans Foundry (panel.js) : reçoit tous les personnages Anthèse du joueur ;
// - l'app hors ligne ouverte dans une autre fenêtre : reçoit les personnages choisis, pour synchroniser son coffre.
import * as F from "../app/foundry.js";
import { clamp, num } from "../app/model.js";
import { ID, systemOfActor, toApp, applyPatch, createFromSheet, hasPortrait, isArchived } from "./actors.js";
import { askCreation, askedIds } from "./requests.js";
import { shareFor, setShare, onShare } from "./share.js";
import { combatFor, tokenActors, onCombat } from "./combat.js";

const WINDOW = "ficherpg";
const peers = new Map(); // fenêtre → { origin, all, ids:Set }
let away = null; // fenêtre de l'app hors ligne
const wanted = new Set(); // personnages à synchroniser avec l'app hors ligne
let wantVault = false; // « Synchroniser mon coffre » demandé, liste pas encore envoyée
const timers = new Map();

const appUrl = () => new URL(game.settings.get(ID, "appUrl"));
const mine = (a) => !!a?.isOwner && !!systemOfActor(a);
const follows = (peer, actor) => mine(actor) && (peer.all ? !isArchived(actor) : peer.ids.has(actor.id));
const folderName = (a) => a.folder?.name ?? "";
// Jeton non lié d'un combat : l'app le reçoit sous l'identité et le nom du jeton
const sendToken = async (win, peer, id, { actor, name }) => post(win, peer, "actor", { actor: { ...(await toApp(actor)), _id: id, name }, folder: "", token: true });
const post = (win, peer, type, data) => win.postMessage(F.message(type, data), peer.origin);

// Synchronise ce personnage avec l'app hors ligne (adresse des réglages du module)
export async function syncWithApp(actor) {
  wanted.add(actor.id);
  const peer = away && !away.closed ? peers.get(away) : null;
  if (peer) {
    peer.ids.add(actor.id);
    away.focus();
    return sendActor(actor.id);
  }
  openAway();
}
// Tout le coffre : l'app hors ligne reçoit les personnages du joueur, montre ce qu'il y a à faire, et attend son accord
export async function syncVault() {
  wantVault = true;
  const peer = away && !away.closed ? peers.get(away) : null;
  if (!peer) return openAway();
  away.focus();
  await sendVault(away, peer);
}
async function sendVault(win, peer) {
  wantVault = false;
  const actors = await Promise.all(game.actors.filter((a) => mine(a) && !isArchived(a)).map((a) => toApp(a)));
  post(win, peer, "vault", { actors, can: { create: Actor.canUserCreate(game.user) }, asked: askedIds(), gm: game.user.isGM });
}
function openAway() {
  const url = appUrl();
  url.hash = "foundry";
  away = window.open(url.href, WINDOW);
  if (!away) ui.notifications.warn("Le navigateur a bloqué l'ouverture de l'app : autorise les fenêtres pour ce site.");
}

// L'app affichée dans Foundry : panel.js déclare son iframe et précise le personnage à ouvrir.
// On la reconnaît à son premier message : la fenêtre d'une iframe n'existe qu'une fois dans la page.
const frames = new Map(); // iframe → { open: { id, view }, can }
export const addPanel = (frame, { open = null, can = {} } = {}) => frames.set(frame, { open, can });
// Attend que l'app ait envoyé ses derniers changements avant de retirer l'iframe (3 s au plus)
export async function flushPanel(frame) {
  const win = frame.contentWindow;
  const peer = peers.get(win);
  if (!peer) return;
  await new Promise((done) => {
    peer.flushed = done;
    setTimeout(done, 3000);
    post(win, peer, "flush");
  });
}
export function removePanel(frame) {
  peers.delete(frame.contentWindow);
  frames.delete(frame);
}
export function openInPanel(frame, open) {
  const peer = peers.get(frame.contentWindow);
  if (peer?.greeted) post(frame.contentWindow, peer, "open", open);
  else if (frames.has(frame)) (peer ?? frames.get(frame)).open = open;
}
function panelPeer(e) {
  const found = e.origin === location.origin && [...frames].find(([f]) => f.contentWindow === e.source);
  if (!found) return null;
  const peer = { origin: location.origin, all: true, ids: new Set(), ...found[1] };
  peers.set(e.source, peer);
  return peer;
}

async function sendActor(id) {
  const actor = game.actors.get(id);
  const token = actor ? null : tokenActors().get(id);
  for (const [win, peer] of peers) {
    if (win.closed) {
      peers.delete(win);
      continue;
    }
    if (token) {
      if (peer.all && peer.tokens?.has(id)) await sendToken(win, peer, id, token);
    } else if (actor && follows(peer, actor) && systemOfActor(actor)) post(win, peer, "actor", { actor: await toApp(actor), folder: folderName(actor) });
    else if (peer.all) post(win, peer, "gone", { id });
  }
}
// Plusieurs modifications rapprochées = un seul envoi
function queue(id) {
  if (!peers.size) return;
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => void sendActor(id), 120));
}

// Le combat affiché, précédé des jetons qui ont leur propre état et suivi du retrait de ceux qui n'en font plus partie
async function sendCombat(win, peer) {
  if (!peer.all || !peer.greeted) return;
  const tokens = tokenActors();
  const old = peer.tokens ?? new Set();
  peer.tokens = new Set(tokens.keys());
  for (const [id, t] of tokens) if (!old.has(id)) await sendToken(win, peer, id, t);
  const combat = combatFor();
  const text = JSON.stringify(combat);
  if (text !== peer.combat) post(win, peer, "combat", { combat });
  peer.combat = text;
  for (const id of old) if (!tokens.has(id)) post(win, peer, "gone", { id });
}

async function greet(win, peer) {
  // Les portraits demandent de charger chaque image : les fiches partent d'abord, les portraits suivent
  const actors = peer.all ? game.actors.filter((a) => follows(peer, a)) : [...peer.ids].map((id) => game.actors.get(id)).filter(mine);
  const list = await Promise.all(actors.map((a) => toApp(a, !peer.all)));
  post(win, peer, "hello", {
    world: game.world.title,
    actors: list,
    folders: Object.fromEntries(actors.map((a) => [a.id, folderName(a)])),
    can: peer.can ?? {},
    open: peer.open,
    share: peer.all ? shareFor() : null, // carte des Symbioses partagée
  });
  peer.greeted = true;
  peer.open = null;
  peer.tokens = peer.combat = null;
  await sendCombat(win, peer);
  if (peer.all) for (const a of actors) if (!hasPortrait(a) && peers.has(win)) post(win, peer, "actor", { actor: await toApp(a), folder: folderName(a) });
}

// Jet fait dans l'app : vrai jet 4dF de Foundry aux mêmes faces (dés 3D, « Échanger » du pot commun…)
async function postRoll(actor, r) {
  const { FateDie, NumericTerm, OperatorTerm } = foundry.dice.terms;
  const dice = (Array.isArray(r?.dice) ? r.dice : []).slice(0, 8).map((d) => clamp(num(d), -1, 1));
  if (!dice.length) return;
  const die = new FateDie({ number: dice.length, results: dice.map((result) => ({ result, active: true })) });
  die._evaluated = true;
  const terms = [die];
  for (const n of [clamp(num(r?.base), -20, 20), clamp(num(r?.mod), -20, 20)])
    if (n) terms.push(new OperatorTerm({ operator: n < 0 ? "-" : "+" }), new NumericTerm({ number: Math.abs(n) }));
  for (const t of terms) t._evaluated = true;
  const roll = foundry.dice.Roll.fromTerms(terms);
  const label = F.plainText(r?.label || "Jet").slice(0, 120);
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: foundry.utils.escapeHTML(label) });
}

async function onMessage(e) {
  if (!F.isMessage(e.data) || !e.source) return;
  const m = e.data;
  let peer = peers.get(e.source) ?? panelPeer(e);
  if (peer ? e.origin !== peer.origin : e.origin !== appUrl().origin) return;
  if (m.type === "ready") {
    if (!peer) {
      // App hors ligne ; après un rechargement de Foundry, elle retrouve sa fenêtre d'origine et reprend le lien
      if (e.origin === location.origin) return;
      peer = { origin: e.origin, all: false, ids: new Set(wanted) };
      peers.set(e.source, peer);
      away = e.source;
    }
    if (!peer.all) for (const id of [...wanted, ...(Array.isArray(m.ids) ? m.ids : [])]) if (game.actors.get(id)?.isOwner) peer.ids.add(id);
    await greet(e.source, peer);
    if (!peer.all && wantVault) await sendVault(e.source, peer);
    return;
  }
  if (!peer) return;
  const send = (type, data) => post(e.source, peer, type, data);
  if (m.type === "ping") return send("pong");
  if (m.type === "flushed") return peer.flushed?.();
  if (m.type === "sync") return peer.all ? syncVault() : undefined;
  if (m.type === "share") {
    try {
      if (peer.all) await setShare(m.config);
    } catch (err) {
      send("ack", { error: err.message });
    }
    return;
  }
  if (m.type === "close") return Hooks.callAll(`${ID}.close`);
  try {
    if (m.type === "create") {
      if (!peer.all) peer.ids.add(String(m.id)); // suivi dès qu'il existe, même si le MJ l'accepte plus tard
      if (!peer.all && !Actor.canUserCreate(game.user)) {
        if (game.actors.get(m.id)) throw new Error("Ce personnage existe déjà dans Foundry : demande au MJ de t'en donner la propriété.");
        await askCreation(m.sheet);
        return send("ack", { id: m.id, asked: true });
      }
      const made = await createFromSheet(m.sheet);
      queue(made.id);
      return send("ack", { id: m.id });
    }
    if (m.type === "follow") {
      if (peer.all || !Array.isArray(m.ids)) return;
      for (const id of m.ids) if (mine(game.actors.get(id))) peer.ids.add(id), queue(id);
      return;
    }
    const token = game.actors.get(m.id) || !peer.all ? null : tokenActors().get(m.id)?.actor;
    const actor = token ?? game.actors.get(m.id);
    if (!actor || (!token && !follows(peer, actor))) return send("ack", { id: m.id, error: "Ce personnage n'existe plus dans Foundry." });
    if (m.type === "patch") {
      await applyPatch(actor, m.patch ?? {});
      queue(String(m.id)); // l'app repart toujours de ce que Foundry a vraiment enregistré
      send("ack", { id: m.id });
    } else if (m.type === "roll" && actor.isOwner) await postRoll(actor, m.roll);
  } catch (err) {
    console.error(`${ID} |`, err);
    send("ack", { id: m.id, error: err.message });
  }
}

export function startBridge() {
  onShare(() => {
    for (const [win, peer] of peers) if (peer.all && peer.greeted && !win.closed) post(win, peer, "share", shareFor());
  });
  window.addEventListener("message", (e) => void onMessage(e));
  onCombat(() => {
    for (const [win, peer] of peers) if (!win.closed) void sendCombat(win, peer);
  });
  // Une fiche du monde qui change se répercute sur ses jetons non liés ; l'inverse est faux
  const touched = (actor) => {
    if (actor?.isToken) return queue(actor.token.id);
    if (!actor?.id) return;
    queue(actor.id);
    for (const [id, t] of tokenActors()) if (t.actor.id === actor.id) queue(id);
  };
  for (const h of ["createActor", "updateActor", "deleteActor"]) Hooks.on(h, touched);
  for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item) => touched(item.parent));
}
