// Lien en direct avec le module Foundry « anthese-link », par postMessage, sans serveur intermédiaire. Deux cas :
// - l'app est affichée DANS Foundry (iframe, voir store.js) : elle reçoit tous les personnages du joueur ;
// - l'app est ouverte à côté, dans sa propre fenêtre, pour synchroniser son coffre hors ligne.
//
// - Foundry choisit quels personnages il envoie ; l'app ne renvoie que des changements de ces fiches-là.
// - La première fois, l'app demande l'accord du joueur pour ce site Foundry.
// - Le dernier état commun est gardé (BASE_KEY) : des changements faits hors lien, d'un côté ou de
//   l'autre, sont fusionnés au retour au lieu de s'écraser.
import * as F from "./foundry.js";
import { store, embedded } from "./store.js";

const ORIGINS_KEY = "ficherpg.link.origins";
const baseKey = (id) => `ficherpg.link.base.${id}`;
const PING = 4000;

const read = (k) => {
  try {
    return JSON.parse(store.getItem(k));
  } catch {
    return null;
  }
};
const write = (k, v) => {
  try {
    store.setItem(k, JSON.stringify(v));
  } catch {} // stockage plein : le lien marche, sans mémoire du dernier état commun
};
export const forgetBase = (id) => store.removeItem(baseKey(id));

// hooks : { approve(origin) → bool, receive(actor, base, dossier) → { sheet, remote } ou null, open(fiche), gone(idActeur),
//           systemOf(fiche), state(état), error(texte) }
export function startLink(hooks, win = window) {
  const peer = embedded ? win.parent : win.opener;
  if (!peer || (!embedded && !/^#foundry\b/.test(win.location.hash))) return null;
  const home = embedded ? win.origin : null; // dans Foundry, seule sa propre page peut parler à l'app
  const creating = new Set(); // fiches envoyées à Foundry, pas encore confirmées
  const linked = new Map(); // id de fiche → { actorId, base }
  let origin = null;
  let world = "";
  let alive = 0;
  let refused = null;
  const send = (type, data, target = origin) => target && peer.postMessage(F.message(type, data), target);
  const setState = (on) => hooks.state({ on, world, origin });

  function push(sheet) {
    const l = linked.get(sheet.id);
    if (!alive) return;
    if (!l) {
      if (!embedded || creating.has(sheet.id)) return;
      creating.add(sheet.id);
      return send("create", { id: sheet.sourceId, sheet: structuredClone(sheet) });
    }
    const patch = F.diff(hooks.systemOf(sheet), l.base, sheet);
    if (!patch) return;
    l.base = F.snapshot(sheet);
    write(baseKey(sheet.id), l.base);
    send("patch", { id: l.actorId, patch });
  }

  function receive(actor, folder) {
    const known = [...linked].find(([, l]) => l.actorId === actor?._id);
    const r = hooks.receive(actor, (id) => known?.[1].base ?? read(baseKey(id)), folder);
    if (!r) return;
    creating.delete(r.sheet.id);
    // base = ce que Foundry a ; la fiche peut contenir des changements locaux en plus : on les envoie
    linked.set(r.sheet.id, { actorId: actor._id, base: F.snapshot(r.remote) });
    write(baseKey(r.sheet.id), F.snapshot(r.remote));
    push(r.sheet);
  }

  const onMessage = (e) => {
    if (e.source !== peer || !F.isMessage(e.data) || (home && e.origin !== home)) return;
    const m = e.data;
    if (m.type === "hello") {
      if (refused === e.origin) return;
      const ok = read(ORIGINS_KEY) ?? [];
      if (!home && !ok.includes(e.origin)) {
        if (!hooks.approve(e.origin, String(m.world ?? ""))) {
          refused = e.origin;
          return;
        }
        write(ORIGINS_KEY, [...ok, e.origin].slice(-10));
      }
      origin = e.origin;
      world = String(m.world ?? "").slice(0, 80);
      alive = Date.now();
      hooks.state({ on: true, world, origin, can: m.can ?? {} });
      for (const a of Array.isArray(m.actors) ? m.actors : []) receive(a, m.folders?.[a?._id]);
      hooks.ready?.();
      if (m.open) hooks.open?.(m.open);
      return;
    }
    if (e.origin !== origin) return;
    const was = alive;
    alive = Date.now();
    if (!was) setState(true);
    if (m.type === "actor") receive(m.actor, m.folder);
    else if (m.type === "open") hooks.open?.(m.id);
    else if (m.type === "flush") {
      flush();
      send("flushed"); // arrive après les changements : Foundry peut fermer la fenêtre
    }
    else if (m.type === "gone") {
      for (const [id, l] of linked) if (l.actorId === m.id) linked.delete(id);
      hooks.gone?.(m.id);
    } else if (m.type === "ack" && m.error) hooks.error(String(m.error).slice(0, 300));
  };
  win.addEventListener("message", onMessage);

  const ids = () => [...linked.values()].map((l) => l.actorId);
  // « * » au premier appel : ce message ne contient rien, l'origine de Foundry n'est connue qu'à sa réponse
  const ready = () => send("ready", { ids: ids() }, origin ?? home ?? "*");
  ready();
  const timer = setInterval(() => {
    if (!origin) return refused ? null : ready();
    if (alive && Date.now() - alive > PING * 2.5) {
      alive = 0;
      setState(false);
    }
    // Foundry rechargé : « ready » lui rappelle les personnages ouverts
    alive ? send("ping") : ready();
  }, PING);

  let pending = null;
  let latest = null;
  const flush = () => {
    clearTimeout(pending);
    const list = latest?.();
    latest = null;
    list?.filter((s) => embedded || linked.has(s.id)).forEach(push);
  };
  win.addEventListener("pagehide", flush); // rien ne se perd si la fenêtre se ferme juste après une saisie
  return {
    flush,
    close: () => send("close"),
    isLinked: (id) => linked.has(id),
    // Après chaque enregistrement : envoie ce qui a changé, regroupé
    changed(sheets) {
      clearTimeout(pending);
      latest = sheets;
      pending = setTimeout(flush, 250);
    },
    roll(sheet, roll) {
      const l = linked.get(sheet.id);
      if (l && alive) send("roll", { id: l.actorId, roll: { label: roll.label, skill: roll.skill, base: roll.base, mod: roll.mod, dice: roll.dice } });
    },
    stop() {
      clearInterval(timer);
      win.removeEventListener("message", onMessage);
    },
  };
}
