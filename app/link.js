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

// hooks : { approve(origin) → bool, receive(actor, base, dossier, choix) → { sheet, remote } ou null, open({ id, view }), gone(idActeur), share({ gm, config | map }), combat(combat ou null),
//           systemOf(fiche), state(état), error(texte), vault({ actors, can, asked, gm }), created({ id, asked, error }) }
// choix(idFiche) → "foundry" | "app" | "merge" : quelle version garder quand les deux ont changé ; null = demander
export function startLink(hooks, win = window) {
  const peer = embedded ? win.parent : win.opener;
  if (!peer || (!embedded && !/^#foundry\b/.test(win.location.hash))) return null;
  const home = embedded ? win.origin : null; // dans Foundry, seule sa propre page peut parler à l'app
  const creating = new Set(); // fiches envoyées à Foundry, pas encore confirmées
  const offers = new Map(); // identité Foundry → id de fiche : proposées, réponse attendue
  const linked = new Map(); // id de fiche → { actorId, base }
  let origin = null;
  let world = "";
  let alive = 0;
  let refused = null;
  const send = (type, data, target = origin) => target && peer.postMessage(F.message(type, data), target);
  const baseOf = (id) => [...linked].find(([k]) => k === id)?.[1].base ?? read(baseKey(id));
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

  function receive(actor, folder, choice = null, token = false) {
    // Fiche que l'app vient d'envoyer à Foundry : la sienne fait foi
    const r = hooks.receive(actor, baseOf, folder, (id) => (creating.has(id) ? "app" : choice), token);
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
      hooks.share?.(m.share ?? null);
      hooks.ready?.();
      if (m.open) hooks.open?.(m.open);
      return;
    }
    if (e.origin !== origin) return;
    const was = alive;
    alive = Date.now();
    if (!was) setState(true);
    if (m.type === "actor") receive(m.actor, m.folder, null, embedded && m.token === true);
    else if (m.type === "combat") hooks.combat?.(m.combat);
    else if (m.type === "share") hooks.share?.(m);
    else if (m.type === "open") hooks.open?.({ id: m.id, view: m.view });
    else if (m.type === "vault") hooks.vault?.({ actors: Array.isArray(m.actors) ? m.actors : [], can: m.can ?? {}, asked: Array.isArray(m.asked) ? m.asked : [], gm: m.gm === true });
    else if (m.type === "flush") {
      flush();
      send("flushed"); // arrive après les changements : Foundry peut fermer la fenêtre
    }
    else if (m.type === "gone") {
      for (const [id, l] of linked) if (l.actorId === m.id) linked.delete(id);
      hooks.gone?.(m.id);
    } else if (m.type === "ack") {
      const error = m.error ? String(m.error).slice(0, 300) : "";
      if (offers.has(m.id)) {
        const id = offers.get(m.id);
        offers.delete(m.id);
        if (error) creating.delete(id);
        hooks.created?.({ id, asked: m.asked === true, error });
      } else if (error) hooks.error(error);
    }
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
    baseOf,
    close: () => send("close"),
    share: (config) => send("share", { config }),
    sync: () => send("sync", {}, origin ?? home), // possible avant la fin du chargement
    // Après « vault » : reprend les personnages retenus ([{ actor, choice }]), puis suit leurs changements
    adopt(list) {
      for (const { actor, choice } of list) receive(actor, "", choice);
      send("follow", { ids: list.map((x) => x.actor._id) });
    },
    // Propose une fiche à Foundry ; la réponse arrive par hooks.created
    offer(sheet) {
      creating.add(sheet.id);
      offers.set(sheet.sourceId, sheet.id);
      write(baseKey(sheet.id), F.snapshot(sheet));
      send("create", { id: sheet.sourceId, sheet: structuredClone(sheet) });
    },
    forget(id) {
      linked.delete(id);
      forgetBase(id);
    },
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
