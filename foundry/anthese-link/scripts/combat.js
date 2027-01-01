// Combat affiché dans Foundry, pour la vue de groupe de l'app.
// Un jeton non lié a son propre état, distinct de la fiche du monde : il est envoyé à part, sous l'identité du jeton.
import { ID, systemOfActor, isShip } from "./actors.js";

// Combat regardé ; sur téléphone, sans carte, celui de la scène active
export const currentCombat = () => game.combat ?? game.combats?.find((c) => c.active && (!c.scene || c.scene.active)) ?? null;

const isOurs = (a) => !!a && !!systemOfActor(a) && !isShip(a);
const memberId = (c) => (c.actor?.isToken ? c.token.id : c.actor.id);
const members = (combat) => (combat?.turns ?? []).filter((c) => isOurs(c.actor) && c.actor.isOwner);

// Jetons non liés du combat : identité du jeton → { actor, name }
export const tokenActors = () => new Map(members(currentCombat()).filter((c) => c.actor.isToken).map((c) => [c.token.id, { actor: c.actor, name: c.name }]));

// Ce que l'app affiche. Un joueur ne reçoit que ses personnages ; « others » (MJ) : participants sans fiche Anthèse.
export function combatFor() {
  const combat = currentCombat();
  if (!combat) return null;
  const turn = combat.started ? combat.combatant?.id : null;
  const list = new Map();
  for (const c of members(combat)) {
    const id = memberId(c);
    const old = list.get(id);
    list.set(id, { id, initiative: old?.initiative ?? c.initiative ?? null, defeated: !!(old?.defeated || c.isDefeated), current: !!old?.current || c.id === turn });
  }
  return {
    round: combat.started ? combat.round : 0,
    members: [...list.values()],
    others: game.user.isGM ? combat.turns.filter((c) => !isOurs(c.actor)).map((c) => c.name) : [],
  };
}

// fn est appelée, une fois pour plusieurs changements rapprochés, quand le combat affiché change
export function onCombat(fn) {
  let timer = null;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(fn, 120);
  };
  for (const d of ["Combat", "Combatant", "Token"]) for (const e of ["create", "update", "delete"]) Hooks.on(`${e}${d}`, later);
  Hooks.on("renderCombatTracker", later); // autre combat ou autre scène regardés
}

// Bouton dans l'onglet Combat, qui ouvre l'état des participants
export function addCombatButton(root, open) {
  root.querySelector(`.${ID}-combat`)?.remove();
  if (!members(currentCombat()).length) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${ID}-combat`;
  button.innerHTML = '<i class="fas fa-seedling"></i> État des personnages';
  button.addEventListener("click", open);
  const head = root.querySelector(".combat-tracker-header");
  head ? head.append(button) : root.prepend(button);
}
