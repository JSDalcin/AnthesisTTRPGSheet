// Carte des Symbioses partagée avec les joueurs.
// Le MJ choisit qui et quoi ; son client écrit un extrait (noms, liens, vignettes) dans un réglage du monde, que tous
// les joueurs peuvent lire. Rien d'autre ne quitte les fiches : ni valeurs, ni textes, ni noms des personnages non choisis.
import * as M from "../app/model.js";
import * as X from "../app/extras.js";
import { ID, systemOfActor, isShip, isArchived, thumbOf } from "./actors.js";

const listeners = new Set();
export const onShare = (fn) => listeners.add(fn);
const changed = () => listeners.forEach((fn) => fn());
let timer = null;

export function registerShare() {
  game.settings.register(ID, "mapShare", { scope: "world", config: false, type: Object, default: {}, onChange: () => (changed(), refresh()) });
  game.settings.register(ID, "mapData", { scope: "world", config: false, type: Object, default: {}, onChange: changed });
}

const characters = () => game.actors.filter((a) => systemOfActor(a) && !isShip(a) && !isArchived(a));
// Premier partage : les personnages des joueurs
const playerIds = () => characters().filter((a) => game.users.some((u) => !u.isGM && a.testUserPermission(u, "OWNER"))).map((a) => a.id);

// Pour le MJ : ses choix. Pour un joueur : l'extrait, s'il est partagé
export function shareFor() {
  if (game.user.isGM) {
    const saved = game.settings.get(ID, "mapShare");
    return { gm: true, config: X.cleanShare(saved.shown ? saved : { ...saved, shown: playerIds() }) };
  }
  const data = game.settings.get(ID, "mapData");
  return { gm: false, map: data.nodes ? data : null };
}
export async function setShare(config) {
  if (!game.user.isGM) throw new Error("Seul le MJ peut partager la carte.");
  await game.settings.set(ID, "mapShare", X.cleanShare(config));
}

// Un seul client écrit l'extrait : celui du MJ principal
function refresh() {
  if (!game.users.activeGM?.isSelf) return;
  clearTimeout(timer);
  timer = setTimeout(() => void publish().catch((e) => console.error(`${ID} |`, e)), 400);
}
async function publish() {
  const config = X.cleanShare(game.settings.get(ID, "mapShare"));
  let data = {};
  if (config.on) {
    const shown = new Set(config.shown);
    const sheets = characters().map((a) => {
      const flag = a.flags?.ficherpg ?? {};
      return { id: a.id, sourceId: a.id, name: a.name, system: systemOfActor(a).id, props: a.system.props, color: M.isColor(flag.color) ? flag.color : undefined };
    });
    if (config.portraits) for (const s of sheets) if (shown.has(s.id)) s.portrait = await thumbOf(game.actors.get(s.id));
    data = X.sharedMap(sheets, config);
  }
  if (JSON.stringify(data) !== JSON.stringify(game.settings.get(ID, "mapData"))) await game.settings.set(ID, "mapData", data);
}

export function startShare() {
  for (const h of ["createActor", "updateActor", "deleteActor"]) Hooks.on(h, (a) => systemOfActor(a) && refresh());
  refresh();
}
